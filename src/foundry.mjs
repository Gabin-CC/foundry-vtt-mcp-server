// Client Foundry VTT "headless" : login comme un navigateur, puis socket.io
import { createRequire } from "node:module";
import { ChatHistory } from "./chat-history.mjs";
import { message } from "./i18n.mjs";
import { withMutationTransport, notStarted, hasWorldTransaction, markTransactionUncertain } from "./world-transaction.mjs";
const require = createRequire(import.meta.url);
const { io } = require("socket.io-client");

export const FOUNDRY = process.env.FOUNDRY_URL || "http://127.0.0.1:30000";
// Recheck the authoritative history even when Foundry broadcasts are arriving.
const requestedChatCacheAge = Number(process.env.CHAT_CACHE_MAX_AGE_MS);
const CHAT_CACHE_MAX_AGE_MS = Number.isFinite(requestedChatCacheAge) && requestedChatCacheAge >= 1000
  ? Math.min(requestedChatCacheAge, 120000) : 15000;

const requestedWorldCache = Number(process.env.WORLD_CACHE_MS);
const WORLD_CACHE_MS = Number.isFinite(requestedWorldCache) && requestedWorldCache >= 0 ? requestedWorldCache : 60000;

function cookieFrom(res) {
  const sc = res.headers.getSetCookie?.() || [];
  const m = sc.map(c => c.match(/^session=([^;]+)/)).find(Boolean);
  return m ? m[1] : null;
}

function connectSocket(session) {
  return new Promise((resolve, reject) => {
    const s = io(FOUNDRY, { path: "/socket.io", transports: ["websocket"], extraHeaders: { cookie: `session=${session}` }, reconnection: false, timeout: 10000 });
    const t = setTimeout(() => { s.close(); reject(new Error(message("Foundry socket connection timed out", "Timeout connexion socket Foundry"))); }, 15000);
    s.once("session", info => { clearTimeout(t); resolve({ socket: s, info }); });
    s.once("connect_error", e => { clearTimeout(t); reject(e); });
  });
}

const emit = (socket, ev, ...args) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`Timeout ${ev}`)), 30000);
  try { socket.emit(ev, ...args, r => { clearTimeout(t); resolve(r); }); }
  catch (error) { clearTimeout(t); reject(error); }
});

export class FoundrySession {
  static async login(username, password, { adminPassword } = {}) {
    let r = await fetch(`${FOUNDRY}/join`, { redirect: "manual" });
    let session = cookieFrom(r);
    if (!session) throw new Error(message("No session cookie (is a world active?)", "Pas de cookie de session (aucun monde actif ?)"));
    const headers = { cookie: `session=${session}`, "content-type": "application/json", "sec-fetch-site": "same-origin" };
    // Foundry ≥ 14.371 régénère la session (et pose des cookies « device-… ») à chaque authentification réussie :
    // reprendre les cookies renvoyés, sinon le socket reste lié à l'ancienne session, non connectée.
    const extra = new Map();
    const track = res => {
      for (const c of res.headers.getSetCookie?.() || []) {
        const m = c.match(/^([^=;\s]+)=([^;]*)/);
        if (!m) continue;
        if (m[1] === "session") { if (m[2]) session = m[2]; }
        else extra.set(m[1], m[2]);
      }
      headers.cookie = [`session=${session}`, ...[...extra].map(([k, v]) => `${k}=${v}`)].join("; ");
    };
    // Trouver l'ID du user depuis son nom
    const pre = await connectSocket(session);
    const join = await emit(pre.socket, "getJoinData");
    pre.socket.close();
    if (!join?.world) throw new Error(message("No active world", "Aucun monde actif"));
    const user = join.users.find(u => u.name.toLowerCase() === String(username).toLowerCase());
    if (!user) return null;
    if (adminPassword) { // chemin de test : session admin + loginAs
      track(await fetch(`${FOUNDRY}/setup`, { method: "POST", headers, body: JSON.stringify({ action: "noop", adminPassword }) }));
      r = await fetch(`${FOUNDRY}/join`, { method: "POST", headers, body: JSON.stringify({ action: "loginAs", userId: user._id }) });
    } else {
      if (!password) return null;
      r = await fetch(`${FOUNDRY}/join`, { method: "POST", headers, body: JSON.stringify({ action: "join", userId: user._id, password }) });
    }
    track(r);
    if (r.status !== 200) return null;
    const j = await r.json().catch(() => ({}));
    if (j.status !== "success") return null;
    const { socket, info } = await connectSocket(session);
    if (info?.userId !== user._id) { socket.close(); return null; }
    const s = new FoundrySession();
    Object.assign(s, { socket, session, userId: info.userId, user: { id: user._id, name: user.name, role: user.role }, world: join.world });
    return s;
  }
  get alive() { return this.socket?.connected; }
  /** Événement socket relayé par le serveur Foundry aux autres clients (shareImage, showEntry, pause, pullToScene…). */
  broadcast(ev, ...args) {
    return withMutationTransport(this, "broadcast:" + ev, () => new Promise((resolve, reject) => {
      const t = setTimeout(() => hasWorldTransaction() ? reject(new Error("Foundry broadcast acknowledgement lost")) : resolve(null), 3000);
      try { this.socket.emit(ev, ...args, r => { clearTimeout(t); resolve(r ?? true); }); }
      catch (error) { clearTimeout(t); reject(error); }
    }));
  }
  close() {
    if (this._chatSocket) {
      this._chatSocket.off("modifyDocument", this._chatOnChange);
      this._chatSocket.off("disconnect", this._chatOnDisconnect);
      this._chatSocket = null;
    }
    this._chatHistory?.clear();
    this.socket?.close();
  }
  _watchChat() {
    if (this._chatSocket === this.socket) return;
    this._chatHistory = new ChatHistory();
    this._chatSocket = this.socket;
    this._chatOnChange = event => this._chatHistory.observe(event);
    this._chatOnDisconnect = () => this._chatHistory.clear();
    this.socket.on("modifyDocument", this._chatOnChange);
    this.socket.on("disconnect", this._chatOnDisconnect);
  }
  async _refreshChat() {
    if (this._chatRefresh) return this._chatRefresh;
    this._chatHistory.beginRefresh();
    const pending = (async () => {
      const documents = await emit(this.socket, "modifyDocument", {
        type: "ChatMessage", action: "get", operation: { query: {} }
      });
      if (documents?.error) throw new Error(documents.error.message || JSON.stringify(documents.error));
      const result = documents?.result ?? documents?.results;
      this._chatHistory.completeRefresh(result);
      return result;
    })();
    this._chatRefresh = pending;
    try { return await pending; }
    catch (error) { this._chatHistory.failRefresh(); throw error; }
    finally { this._chatRefresh = null; }
  }
  async doc(action, type, operation = {}) {
    if (action === "get" && type === "ChatMessage" && !operation.pack && !operation.parentUuid) {
      const query = operation.query || {};
      const keys = Object.keys(query);
      const threshold = query.timestamp?.$gte;
      const onlySince = keys.length === 1 && keys[0] === "timestamp" &&
        query.timestamp && Object.keys(query.timestamp).length === 1 &&
        typeof threshold === "number" && Number.isFinite(threshold) && threshold >= 0;
      if (!keys.length || onlySince) {
        this._watchChat();
        if (!onlySince) return this._refreshChat();
        if (!this._chatHistory.isFresh(CHAT_CACHE_MAX_AGE_MS)) await this._refreshChat();
        return this._chatHistory.since(threshold);
      }
    }
    const request = async () => {
      const r = await emit(this.socket, "modifyDocument", { type, action, operation });
      if (r?.error) throw new Error(r.error.message || JSON.stringify(r.error));
      const result = r?.result ?? r?.results;
      if (hasWorldTransaction() && action !== "get") {
        if (!Array.isArray(result)) throw new Error("Foundry document mutation acknowledgement incomplete.");
        const requested = action === "create" ? operation.data : action === "update" ? operation.updates : action === "delete" ? operation.ids : null;
        if (Array.isArray(requested) && requested.length !== result.length) {
          markTransactionUncertain();
          throw new Error("Foundry document mutation acknowledgement count differs from request; inspect possible partial write.");
        }
        // A matching count alone does not establish which documents were
        // acknowledged. For explicit update/delete IDs (and preserved create
        // IDs), compare the exact set, accepting native deletion ID strings.
        const checkIds = action === "update" || action === "delete" ||
          (action === "create" && operation.keepId === true);
        if (checkIds && Array.isArray(requested)) {
          const idOf = row => typeof row === "string" ? row : row?._id;
          const expected = requested.map(idOf), observed = result.map(idOf);
          const valid = ids => ids.every(id => typeof id === "string" && id.length > 0) &&
            new Set(ids).size === ids.length;
          // A create with keepId may still include documents without supplied
          // IDs; the native backend allocates them. Only compare explicit IDs.
          const explicit = action === "create" ? expected.filter(id => id !== undefined) : expected;
          if (!valid(explicit) || !valid(observed) || explicit.some(id => !observed.includes(id))) {
            markTransactionUncertain();
            throw new Error("Foundry document mutation acknowledgement identity differs from request; inspect possible partial write.");
          }
        }
      }
      if (type === "ChatMessage" && ["create", "update", "delete"].includes(action)) {
        this._chatHistory?.observe({ type, action, result });
      }
      return result;
    };
    return action === "get" ? request() : withMutationTransport(this, "document:" + action + ":" + type, request);
  }
  /**
   * Données du monde (liste des compendiums…). Foundry ≥ 14.371 limite la fréquence de la requête « world » :
   * un appel trop rapproché reçoit `{ retryAfter: <ms> }` au lieu des données, ce qui faisait croire qu'aucun
   * compendium n'était installé. Réponse gardée en cache (WORLD_CACHE_MS) et requête rejouée après le délai demandé.
   */
  async worldData({ fresh = false, requireFresh = false } = {}) {
    const now = Date.now();
    if (!fresh && !requireFresh && this._world && now - this._worldAt < WORLD_CACHE_MS) return this._world;
    for (let retry = 0; retry < (requireFresh ? 3 : 1); retry++) {
    this._worldP ??= (async () => {
      try {
        for (let attempt = 0; attempt < 4; attempt++) {
          const w = await emit(this.socket, "world");
          const wait = Number(w?.retryAfter);
          if (w && typeof w === "object" && !(Number.isFinite(wait) && wait > 0 && !w.packs)) {
            this._world = w; this._worldAt = Date.now();
            return { world: w, stale: false };
          }
          if (this._world) return { world: this._world, stale: true, retryAfter: wait };
          await new Promise(r => setTimeout(r, Math.min(Math.max(wait || 1000, 250), 15000)));
        }
        throw new Error(message("Foundry world data unavailable (rate limited)", "Données du monde Foundry indisponibles (limitation de fréquence)"));
      } finally { this._worldP = null; }
    })();
    const result = await this._worldP;
    if (!requireFresh || (!result.stale && Array.isArray(result.world?.packs))) return result.world;
    if (!result.stale) throw new Error("Fresh Foundry pack authorization unavailable");
    if (retry < 2) await new Promise(r => setTimeout(r, Math.min(Math.max(result.retryAfter || 1000, 250), 5000)));
    }
    throw new Error("Fresh Foundry pack authorization unavailable (rate limited)");
  }
  async files(data, options = {}) {
    const request = async () => {
      const r = await emit(this.socket, "manageFiles", data, options);
      if (r?.error) {
        if (data.action === "createDirectory" && /exists/i.test(String(r.error))) throw notStarted(String(r.error));
        throw new Error(r.error);
      }
      if (hasWorldTransaction() && r == null) throw new Error("Foundry file operation acknowledgement incomplete.");
      return r;
    };
    return data.action === "browse" ? request() : withMutationTransport(this, "files:" + data.action, request);
  }
  async upload(target, filename, buffer, mime) {
    try { await this.files({ action: "createDirectory", storage: "data", target }); } catch (e) { if (!/exists/i.test(e.message)) throw e; }
    const fd = new FormData();
    fd.append("source", "data"); fd.append("target", target);
    fd.append("upload", new Blob([buffer], { type: mime || "application/octet-stream" }), filename);
    return withMutationTransport(this, "upload", async () => {
    const r = await fetch(`${FOUNDRY}/upload`, { method: "POST", headers: { cookie: `session=${this.session}`, "sec-fetch-site": "same-origin" }, body: fd });
    const j = await r.json().catch(() => ({}));
    if (j.error || !j.path) throw new Error(j.error || j.message || message(`Upload failed (${r.status})`, `Upload échoué (${r.status})`));
    return j.path;
    });
  }
}
