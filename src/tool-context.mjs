import crypto from "node:crypto";
import { GM_ROLE } from "./gm.mjs";
import { message } from "./i18n.mjs";
import { validateActor2024 } from "./actor-validate.mjs";
import { UNITS } from "./dnd5e.mjs";
import { setSafePath } from "./security.mjs";
import { isStub, limitedError } from "./access.mjs";
const ROLES = { 0: "aucun", 1: "joueur", 2: "joueur de confiance", 3: "MJ assistant", 4: "MJ" };
// ---------- helpers ----------
const num0 = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const getPath = (o, p) => p ? p.split(".").reduce((a, k) => a?.[k], o) : o;
// Réponse d'un outil : la mise en forme (et le découpage en pages si elle est trop grosse) se fait dans handleTool.
const OUT = Symbol("out");
const out = (v, scope = null) => ({ [OUT]: true, value: v, scope });
const pick = (doc, fields) => {
  if (!fields?.length) return doc;
  const r = { _id: doc._id };
  for (const f of fields) r[f] = getPath(doc, f);
  return r;
};
const matches = (doc, filter) => Object.entries(filter || {}).every(([k, v]) => {
  const x = getPath(doc, k);
  return Array.isArray(x) ? x.includes(v) : x === v;
});
const parentOpt = (parent, pack) => ({ ...(parent ? { parentUuid: parent } : {}), ...(pack ? { pack } : {}) });
// ---------- helpers D&D / Foundry ----------
async function findActor(fs, ref) {
  if (!ref) throw new Error(message("Actor not specified", "Acteur non précisé"));
  const a = (await fs.doc("get", "Actor", { query: { _id: ref } })).find(x => x._id === ref);
  if (a && isStub(a)) throw limitedError(a.name);
  if (a) return a;
  // fiches réduites au titre (droit LIMITÉ, comptes non MJ) : visibles dans les listes, pas utilisables ici
  const listed = await fs.doc("get", "Actor", { query: {} });
  const all = listed.filter(x => !isStub(x));
  const low = String(ref).toLowerCase();
  const limited = listed.find(x => isStub(x) && (x._id === ref || x.name.toLowerCase() === low));
  if (limited && !all.some(x => x._id === ref || x.name.toLowerCase() === low)) throw limitedError(limited.name);
  const exact = all.filter(x => x.name.toLowerCase() === low);
  if (exact.length === 1) return exact[0];
  const part = exact.length ? exact : all.filter(x => x.name.toLowerCase().includes(low));
  if (part.length === 1) return part[0];
  if (!part.length) throw new Error(message(`No actor matches "${ref}"`, `Aucun acteur ne correspond à « ${ref} »`));
  throw new Error(message(`Multiple actors match "${ref}": ${part.slice(0, 10).map(x => `${x.name} (${x._id})`).join(", ")}`, `Plusieurs acteurs correspondent à « ${ref} » : ${part.slice(0, 10).map(x => `${x.name} (${x._id})`).join(", ")}`));
}
function findItem(actor, ref) {
  const items = actor.items || [];
  const low = String(ref).toLowerCase();
  const hit = items.find(i => i._id === ref) || items.filter(i => i.name.toLowerCase() === low)[0];
  if (hit) return hit;
  const part = items.filter(i => i.name.toLowerCase().includes(low));
  if (part.length === 1) return part[0];
  if (!part.length) throw new Error(message(`"${ref}" was not found on ${actor.name}`, `« ${ref} » introuvable sur ${actor.name}`));
  throw new Error(message(`Multiple items match: ${part.slice(0, 10).map(i => `${i.name} (${i._id})`).join(", ")}`, `Plusieurs objets correspondent : ${part.slice(0, 10).map(i => `${i.name} (${i._id})`).join(", ")}`));
}
async function whisperFor(fs, mode) {
  if (mode == null || mode === "public") return {};
  if (!["mj","aveugle","prive"].includes(mode)) throw new Error("Unknown chat delivery mode.");
  if (mode === "prive") {
    if(!fs.userId)throw new Error("Private chat requires an authenticated recipient.");
    return {whisper:[fs.userId]};
  }
  const users=await fs.doc("get","User",{query:{}});
  const gms=users.filter(u=>u.role>=4&&typeof u._id==="string"&&u._id).map(u=>u._id);
  if(Number(fs.user?.role)>=4&&typeof fs.userId==="string"&&fs.userId&&!gms.includes(fs.userId))gms.push(fs.userId);
  if(!gms.length)throw new Error("No GM recipient available; no private message was sent.");
  if(mode==="mj")return {whisper:[...new Set([...gms,...(fs.userId?[fs.userId]:[])])]};
  return {whisper:gms,blind:true};
}
async function postChat(fs, { actor, flavor, content, rolls = [], mode, extra = {} }) {
  const data = {
    author: fs.userId, content: content ?? (rolls.length === 1 ? String(rolls[0].total) : ""),
    speaker: actor ? { actor: actor._id, alias: actor.name, scene: null, token: null } : { alias: fs.user.name },
    flavor, rolls: rolls.map(r => JSON.stringify(r.roll)), sound: rolls.length ? "sounds/dice.wav" : null,
    ...(await whisperFor(fs, mode)), ...extra,
  };
  const [m] = await fs.doc("create", "ChatMessage", { data: [data], modifiedTime: Date.now() });
  return m?._id;
}
const esc = t => String(t ?? "").replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
/** Surcharges (notation pointée) ; le nom du jeton suit le nom final de l'acteur s'il valait l'ancien nom. */
function applyOverrides(d, overrides) {
  const before = d.name;
  const follows = d.prototypeToken && (!d.prototypeToken.name || d.prototypeToken.name === before);
  for (const [k, v] of Object.entries(overrides || {})) setPath(d, k, v);
  if (follows && !Object.keys(overrides || {}).some(k => k.startsWith("prototypeToken.name") || k === "prototypeToken")) d.prototypeToken.name = d.name;
  return d;
}
/**
 * Poids d'un objet de butin dans l'unité du monde (réglage dnd5e metricWeightUnits : kg, sinon lb).
 * La valeur fournie est dans `unit` (défaut : unité du monde) ; lb → kg divise par 2 comme le module dnd5e_fr-FR
 * (convention des traductions françaises), kg → lb multiplie par 2.
 */
function lootWeight(value, unit, metric = UNITS.weight) {
  const units = metric ? "kg" : "lb";
  let v = Number(value) || 0;
  const from = unit === "kg" || unit === "lb" ? unit : units;
  if (from === "lb" && units === "kg") v = v / 2;
  if (from === "kg" && units === "lb") v = v * 2;
  return { value: Math.round(v * 100) / 100, units };
}
const randomId = () => { const c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; return Array.from(crypto.randomBytes(16), b => c[b % c.length]).join(""); };
const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const setPath = setSafePath;

// A shared GM account may answer player rules questions, never act as a GM
// on a player's behalf. Other operations require actual player credentials.
const sharedRulesOnly = (fs, audience) => audience === "player" && (Number(fs.user?.role) || 0) >= GM_ROLE;
const rulesOnlyTool = name => ["rules_list_sources", "rules_search", "rules_read_page", "next_page"].includes(name);
const pageOwner = (fs, audience) => JSON.stringify([fs.world?.id ?? null, fs.userId, Number(fs.user?.role) || 0, audience === "player" ? "player" : "default"]);

// Distinguish structural completion from evidence of rules compliance.
async function scopedBuildValidation(fs, actor) {
  try {
    const audit = await validateActor2024(fs, actor);
    return { status: audit.status, summary: audit.summary,
      limits: audit.limits, full_legality_certified: false };
  } catch {
    return { status: "unavailable", full_legality_certified: false };
  }
}


export { ROLES, num0, getPath, OUT, out, pick, matches, parentOpt, findActor, findItem, whisperFor, postChat, esc, applyOverrides, lootWeight, randomId, norm, setPath, sharedRulesOnly, rulesOnlyTool, pageOwner, scopedBuildValidation };
