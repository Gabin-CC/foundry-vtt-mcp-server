/**
 * Prévisualisation avant/après et instantanés de restauration des modifications par lot.
 *
 * Avant chaque modification (update_documents, localize_actor, delete_documents), les valeurs actuelles des champs
 * touchés sont enregistrées côté serveur (fichiers JSON dans SNAPSHOT_DIR, défaut data/snapshots du dépôt). L'outil
 * snapshots permet de les lister, de les voir et de les restaurer (la restauration crée elle-même un instantané).
 */
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { levelFor, LEVEL, isStub } from "./access.mjs";
import { message } from "./i18n.mjs";
import { restoreActorState } from "./actor-progress.mjs";
import { noteSnapshot, withWorldTransaction } from "./world-transaction.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Read at call time: a test that sets SNAPSHOT_DIR after a static import must
// never fall back to the production folder (prune() would empty it).
const snapshotDir = () => process.env.SNAPSHOT_DIR || path.join(ROOT, "data", "snapshots");
const KEEP = Number(process.env.SNAPSHOT_KEEP) || 500;
const KEEP_DAYS = Number(process.env.SNAPSHOT_DAYS) || 90;

const getPath = (o, p) => p.split(".").reduce((a, k) => a?.[k], o);
const isObj = v => v && typeof v === "object" && !Array.isArray(v);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

/** Update Foundry (objets imbriqués ou notation pointée) → { "chemin.pointé": valeur } aux feuilles. */
export function flattenUpdate(u, prefix = "", res = {}) {
  for (const [k, v] of Object.entries(u || {})) {
    if (!prefix && k === "_id") continue;
    const p = prefix ? `${prefix}.${k}` : k;
    const last = k.split(".").at(-1);
    if (isObj(v) && Object.keys(v).length && !last.startsWith("==") && !last.startsWith("-=")) flattenUpdate(v, p, res);
    else res[p] = v;
  }
  return res;
}
/** Chemin réel d'une clé d'update (« a.-=b » → suppression de a.b, « a.==b » → remplacement de a.b). */
const realPath = p => p.split(".").map(k => k.replace(/^(-=|==)/, "")).join(".");
const isDeletion = p => p.split(".").at(-1).startsWith("-=");

export const excerpt = (v, n = 300) => {
  if (typeof v !== "string") return v;
  return v.length > n ? v.slice(0, n) + `… (${v.length} car.)` : v;
};

/**
 * Compare des updates aux documents actuels.
 * @returns {{entries: object[], preview: object[]}} entries = pour l'instantané (valeurs complètes), preview = affichage
 */
export function diffUpdates(docs, updates) {
  const byId = new Map(docs.map(d => [d._id, d]));
  const entries = [], preview = [];
  for (const u of updates) {
    const d = byId.get(u._id);
    if (!d) { preview.push({ _id: u._id, erreur: "document introuvable" }); continue; }
    const avant = {}, apres = {}, absents = [], after_absent = [], changes = [];
    for (const [k, v] of Object.entries(flattenUpdate(u))) {
      const p = realPath(k);
      const before = getPath(d, p);
      const after = isDeletion(k) ? undefined : v;
      if (same(before, after)) continue;
      if (before === undefined) absents.push(p); else avant[p] = before;
      apres[p] = after === undefined ? null : after;
      if (after === undefined) after_absent.push(p);
      changes.push({ champ: p, avant: before === undefined ? "(absent)" : excerpt(before), apres: isDeletion(k) ? "(supprimé)" : excerpt(after) });
    }
    if (!changes.length) { preview.push({ _id: u._id, nom: d.name, changements: "aucun (valeurs identiques)" }); continue; }
    entries.push({ _id: u._id, nom: d.name, avant, absents, apres, after_absent });
    preview.push({ _id: u._id, nom: d.name, changements: changes });
  }
  return { entries, preview };
}

async function syncDirectory() {
  const dir = await fsp.open(snapshotDir(), "r");
  try { await dir.sync(); } finally { await dir.close(); }
}
async function atomicSnapshotWrite(id, value) {
  const tmp = file(id) + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
  try {
    const handle = await fsp.open(tmp, "wx", 0o600);
    try { await handle.writeFile(JSON.stringify(value)); await handle.sync(); }
    finally { await handle.close(); }
    await fsp.rename(tmp, file(id));
    await syncDirectory();
  } finally { await fsp.unlink(tmp).catch(() => {}); }
}

async function ensureDir() { await fsp.mkdir(snapshotDir(), { recursive: true, mode: 0o700 }); }
const file = id => path.join(snapshotDir(), `${id}.json`);

async function prune(protectedId) {
  try {
    const dir = snapshotDir();
    const all = await fsp.readdir(dir);
    // Do not discard recovery evidence while any interrupted mutation still needs reconciliation.
    if (all.some(n => n.startsWith(".mutation-") && n.endsWith(".pending"))) return;
    const names = all.filter(n => n.endsWith(".json")).sort();   // id = horodatage en tête
    const old = Date.now() - KEEP_DAYS * 86400000;
    const drop = names.slice(0, Math.max(0, names.length - KEEP));
    for (const n of names) if (Number(n.slice(0, 13)) < old && !drop.includes(n)) drop.push(n);
    for (const n of drop) {
      if (n === protectedId + ".json") continue;
      // Preserve unfinished actor snapshots (including uncertain outcomes) for manual investigation.
      try {
        const saved = JSON.parse(await fsp.readFile(path.join(dir, n), "utf8"));
        if (saved.ops?.some(o => o.action === "actor_state" && !o.after)) continue;
        await fsp.unlink(path.join(dir, n));
      } catch { /* unreadable evidence is not discarded automatically */ }
    }
  } catch { /* dossier absent */ }
}

/**
 * Enregistre un instantané. ops : [{ action: "update", type, pack?, parent?, entries }]
 *                                 [{ action: "delete", type, pack?, parent?, docs }]
 *                                 [{ action: "actor_state", type: "Actor", actor_id, before, after? }]
 */
export async function saveSnapshot(fs, tool, label, ops) {
  ops = ops.filter(o => (o.entries?.length || o.docs?.length || (o.action === "actor_state" && o.before)));
  if (!ops.length) return null;
  await ensureDir();
  const id = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const snap = { id, date: new Date().toISOString(), user: fs.userId, user_name: fs.user?.name, world_id: fs.world?.id ?? null, tool, label, ops };
  const handle = await fsp.open(file(id), "wx", 0o600);
  try { await handle.writeFile(JSON.stringify(snap)); await handle.sync(); }
  finally { await handle.close(); }
  await syncDirectory();
  noteSnapshot(id);
  await prune(id);
  return id;
}

/** Record the precise post-write state for optimistic, conflict-safe actor restoration. */
export async function finalizeActorSnapshot(id, actorId, after) {
  const s = await load(id);
  const o = s.ops.find(o => o.action === "actor_state" && o.actor_id === actorId);
  if (!o || o.after) throw new Error("Invalid or already finalized character progression snapshot.");
  if (after.actor_id !== actorId) throw new Error("Character snapshot actor ID mismatch.");
  o.after = after;
  o.post_state = "observed"; // no atomic attribution to our write, no safe online restore
  await atomicSnapshotWrite(id, s);
}

async function load(id) {
  if (!/^\d{13}-[0-9a-f]{6}$/.test(String(id))) throw new Error(message(`Invalid snapshot ID: ${id}`, `Identifiant d'instantané invalide : ${id}`));
  try { return JSON.parse(await fsp.readFile(file(id), "utf8")); } catch { throw new Error(message(`Snapshot not found: ${id}`, `Instantané introuvable : ${id}`)); }
}
async function canSee(fs,s,isGM,{strict=false}={}) {
  if(s.world_id!=null && s.world_id!==fs.world?.id)return false;
  if((strict||!isGM)&&(!s.world_id||s.world_id!==fs.world?.id))return false;
  if(isGM)return true;
  if(s.user!==fs.userId||!s.ops.every(o=>o.action==="actor_state"))return false;
  // Do not expose a player's historical snapshot after ownership is revoked.
  for(const o of s.ops){
    const actor=(await fs.doc("get","Actor",{query:{_id:o.actor_id}})).find(d=>d._id===o.actor_id);
    if(!actor||isStub(actor)||levelFor(actor,{_id:fs.userId,role:fs.user?.role})<LEVEL.OWNER)return false;
  }
  return true;
}
const deniedSnapshot=()=>new Error(message("Snapshot unavailable for this account, world or profile.", "Instantané inaccessible pour ce compte, monde ou profil."));
function inverseUpdates(o) {
  return o.entries.map(e=>{
    const u={_id:e._id,...e.avant};
    for(const p of e.absents){const ks=p.split(".");u[[...ks.slice(0,-1),`-=${ks.at(-1)}`].join(".")]=null;}
    return u;
  });
}
const summary = s => ({ automatic_restore: false, id: s.id, date: s.date, utilisateur: s.user_name, outil: s.tool, libelle: s.label,
  operations: s.ops.map(o => o.action === "actor_state"
    ? message(`Character state: ${o.actor_id} (${o.after ? "observed; automatic restore unavailable" : "not finalized"})`, `État du personnage : ${o.actor_id} (${o.after ? "observé ; restauration automatique indisponible" : "non finalisé"})`)
    : message(`${o.action} ${o.type}${o.parent ? ` (in ${o.parent})` : ""}${o.pack ? ` [${o.pack}]` : ""}: ${(o.entries || o.docs).length} document(s)`, `${o.action} ${o.type}${o.parent ? ` (dans ${o.parent})` : ""}${o.pack ? ` [${o.pack}]` : ""} : ${(o.entries || o.docs).length} document(s)`)),
  restaure: s.restored || undefined });

export async function listSnapshots(fs, isGM, { limit = 30, tool, strict = false } = {}) {
  let names = [];
  const dir = snapshotDir();
  try { names = (await fsp.readdir(dir)).filter(n => n.endsWith(".json")).sort().reverse(); } catch { return []; }
  const res = [];
  for (const n of names) {
    if (res.length >= limit) break;
    try {
      const s = JSON.parse(await fsp.readFile(path.join(dir, n), "utf8"));
      if ((tool && s.tool !== tool) || !(await canSee(fs,s,isGM,{strict}))) continue;
      res.push(summary(s));
    } catch { /* fichier illisible */ }
  }
  return res;
}

export async function showSnapshot(fs, isGM, id, {strict=false}={}) {
  const s = await load(id);
  if (!(await canSee(fs,s,isGM,{strict}))) throw deniedSnapshot();
  return { ...summary(s), detail: s.ops.map(o => o.action === "actor_state"
    ? { action: "actor_state", type: "Actor", acteur: o.actor_id, restaurable: false, post_state: o.after ? "observed" : "not_finalized",
      objets_avant: o.before.items.length, objets_apres: o.after?.items.length }
    : ({ action: o.action, type: o.type, parent: o.parent, pack: o.pack,
    documents: o.action === "update"
      ? o.entries.map(e => ({ _id: e._id, nom: e.nom, champs: [...Object.entries(e.avant).map(([k, v]) => ({ champ: k, valeur_sauvegardee: excerpt(v), valeur_apres: excerpt(e.apres?.[k]) })),
          ...e.absents.map(k => ({ champ: k, valeur_sauvegardee: message("(missing)", "(absent)"), valeur_apres: excerpt(e.apres?.[k]) }))] }))
      : o.docs.map(d => ({ _id: d._id, nom: d.name })) })) };
}

const opt = o => ({ ...(o.parent ? { parentUuid: o.parent } : {}), ...(o.pack ? { pack: o.pack } : {}) });
export async function currentDocs(fs, o, ids) {
  if (!o.parent && ids.length <= 20) {
    const res = [];
    for (const id of ids) res.push(...(await fs.doc("get", o.type, { query: { _id: id }, ...opt(o) })).filter(x => x._id === id));
    return res;
  }
  const want = new Set(ids);
  return (await fs.doc("get", o.type, { query: {}, ...opt(o) })).filter(x => want.has(x._id));
}

/** Restaure un instantané (ou le simule avec dryRun). La restauration est elle-même enregistrée comme instantané. */
export async function restoreSnapshot(fs, isGM, id, options = {}) {
  return withWorldTransaction(() => previewSnapshotRestore(fs, isGM, id, options));
}
async function previewSnapshotRestore(fs, isGM, id, { dryRun = false, strict = false, requireGenericAuthorization = false, authorizeGeneric } = {}) {
  const s = await load(id);
  if (!(await canSee(fs,s,isGM,{strict}))) throw deniedSnapshot();
  // Authorize every inverse operation before the first write.
  if(strict||requireGenericAuthorization){
    for(const o of s.ops){
      if(o.action==="actor_state")continue;
      if(!authorizeGeneric)throw deniedSnapshot();
      const args={type:o.type,pack:o.pack,parent:o.parent};
      if(o.action==="update")await authorizeGeneric("update_documents",{...args,updates:inverseUpdates(o)});
      else if(o.action==="delete")await authorizeGeneric("create_documents",{...args,data:o.docs});
      else throw deniedSnapshot();
    }
  }
  // A read/check followed by a write is not compare-and-swap. Neither the MCP lock nor modifiedTime
  // excludes a human or another service writing between them. No verified atomic server primitive exists here.
  if (!dryRun) throw new Error("Automatic online snapshot restoration unavailable: atomic Foundry conflict protection not verified. Use dry_run=true and an isolated offline recovery procedure.");
  const report = [];
  for (const o of [...s.ops].reverse()) {
    if (o.action === "actor_state") {
      if (!o.after) throw new Error("Character snapshot not finalized; inspect offline.");
      report.push({ action: "actor_state", type: "Actor", ...await restoreActorState(fs, o.after, o.before, { dryRun: true }) });
    } else if (o.action === "update") {
      const updates = inverseUpdates(o);
      const docs = await currentDocs(fs, o, updates.map(u => u._id));
      for (const e of o.entries) {
        const doc = docs.find(d => d._id === e._id);
        if (!doc) throw new Error("Snapshot document missing or unavailable; restore preview refused.");
        for (const [p, expected] of Object.entries(e.apres ?? {})) {
          // Historical snapshots cannot distinguish deletion from null. Refuse ambiguous checks.
          if (expected === null && !Array.isArray(e.after_absent)) throw new Error("Snapshot has ambiguous post-state; inspect offline.");
          if (!same(getPath(doc, p), e.after_absent?.includes(p) ? undefined : expected))
            throw new Error("Document changed since snapshot; restore preview refused.");
        }
      }
      report.push({ action: "update", type: o.type, parent: o.parent, documents: diffUpdates(docs, updates).preview });
    } else if (o.action === "delete") {
      const existing = await currentDocs(fs, o, o.docs.map(d => d._id));
      if (existing.length) throw new Error("A deleted document ID is now present; restore preview refused.");
      report.push({ action: "recréation", type: o.type, parent: o.parent, documents: o.docs.map(d => ({ _id: d._id, nom: d.name })) });
    } else throw deniedSnapshot();
  }
  return { instantane: id, simulation: true, operations: report, automatic_restore: false,
    note: "Advisory preview only. No atomic external-writer protection; no write performed." };
}
