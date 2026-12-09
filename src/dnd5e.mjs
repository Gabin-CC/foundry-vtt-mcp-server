// dnd5e helpers on the MCP side: the dice of roll tables, labels, units and French compendium translations.
// Game mechanics (derived data, item use, rests, damage) run in the headless client (native-client/).
import crypto from "node:crypto";
import { FOUNDRY } from "./foundry.mjs";
import { message } from "./i18n.mjs";

// ====================== DÉS ======================
// Formules : 2d6+3, 1d20+5, 2d20kh1+4 (avantage), 2d20kl1 (désavantage), 4d6kh3, d8, 3d6-1, 1d4+1d6+2
export function rollFormula(formula, { flavor } = {}) {
  // les étiquettes de dégâts entre crochets (« 1d6[radiant] », « 2d8[on hit] ») ne font pas partie du jet
  const src = String(formula).replace(/\[[^\]]*\]/g, "").replace(/\s+/g, "");
  if (src.length > 4096) throw new Error(message("Dice formula is too long", "Formule de dés trop longue"));
  if (!/^[0-9dDkhl+\-*/.]+$/.test(src)) throw new Error(message(`Unsupported dice formula: ${formula}`, `Formule non supportée : ${formula}`));
  const tokens = src.match(/[+\-*/]|[^+\-*/]+/g) || [];
  const terms = [];
  const values = [], operators = [];
  const precedence = { "+": 1, "-": 1, "*": 2, "/": 2 };
  const evaluate = () => {
    const right = values.pop(), left = values.pop(), operator = operators.pop();
    if (left == null || right == null) throw new Error(message(`Incomplete dice formula: ${formula}`, `Formule incomplète : ${formula}`));
    if (operator === "/" && right === 0) throw new Error(message("Division by zero in dice formula", "Division par zéro dans la formule de dés"));
    const result = operator === "+" ? left + right : operator === "-" ? left - right
      : operator === "*" ? left * right : Math.floor(left / right);
    if (!Number.isFinite(result)) throw new Error(message("Numeric result is out of range", "Résultat numérique hors limites"));
    values.push(result);
  };
  let expectingValue = true, unarySign = 1;
  const dice = [];
  for (const t of tokens) {
    if (Object.hasOwn(precedence, t)) {
      if (expectingValue) {
        if (t === "+" || t === "-") { if (t === "-") unarySign *= -1; continue; }
        throw new Error(message(`Unexpected operator: ${t}`, `Opérateur inattendu : ${t}`));
      }
      while (operators.length && precedence[operators.at(-1)] >= precedence[t]) evaluate();
      operators.push(t);
      terms.push({ class: "OperatorTerm", options: {}, evaluated: true, operator: t });
      expectingValue = true;
      continue;
    }
    if (!expectingValue) throw new Error(message(`Missing operator in dice formula: ${formula}`, `Opérateur manquant : ${formula}`));
    let val;
    const m = /^(\d*)[dD](\d+)(?:(kh|kl)(\d*))?$/.exec(t);
    if (m) {
      const number = Number(m[1] || 1), faces = Number(m[2]);
      if (number > 100 || faces > 1000 || faces < 1) throw new Error(message(`Dice limits exceeded: ${t}`, `Dés hors limites : ${t}`));
      const results = Array.from({ length: number }, () => ({ result: crypto.randomInt(1, faces + 1), active: true }));
      const modifiers = [];
      if (m[3]) {
        const keep = Number(m[4] || 1);
        modifiers.push(m[3] + (m[4] || ""));
        const order = results.map((r, i) => [r.result, i]).sort((a, b) => m[3] === "kh" ? b[0] - a[0] : a[0] - b[0]);
        order.slice(keep).forEach(([, i]) => { results[i].active = false; results[i].discarded = true; });
      }
      val = results.filter(r => r.active).reduce((s, r) => s + r.result, 0);
      const die = { class: "Die", options: {}, evaluated: true, number, faces, modifiers, results };
      // Unary minus is a real arithmetic term, not just a change to the final total.
      // The serialized terms shown in Foundry chat must produce the same result.
      if (unarySign < 0) {
        terms.push({ class: "NumericTerm", options: {}, evaluated: true, number: -1 });
        terms.push({ class: "OperatorTerm", options: {}, evaluated: true, operator: "*" });
      }
      terms.push(die); dice.push({ formula: t, results: results.map(r => r.active ? r.result : `(${r.result})`) , faces });
    } else if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)) {
      val = Number(t);
      if (!Number.isFinite(val)) throw new Error(message(`Numeric term is out of range: ${t}`, `Terme numérique hors limites : ${t}`));
      terms.push({ class: "NumericTerm", options: {}, evaluated: true, number: unarySign * val });
    } else throw new Error(message(`Unsupported dice term: ${t}`, `Terme non supporté : ${t}`));
    values.push(unarySign * val);
    unarySign = 1;
    expectingValue = false;
  }
  if (expectingValue && tokens.length) throw new Error(message(`Incomplete dice formula: ${formula}`, `Formule incomplète : ${formula}`));
  while (operators.length) evaluate();
  const total = values[0] ?? 0;
  const roll = { class: "Roll", options: flavor ? { flavor } : {}, dice: [], formula: src.replace(/([+\-*/])/g, " $1 ").trim(), terms, total, evaluated: true };
  return { roll, total, dice, formula: roll.formula };
}

// ====================== LABELS ======================
export const ABIL = { str: "FOR", dex: "DEX", con: "CON", int: "INT", wis: "SAG", cha: "CHA" };
export const ABIL_EN = { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" };
export const SKILLS = { acr: ["dex", "Acrobaties"], ani: ["wis", "Dressage"], arc: ["int", "Arcanes"], ath: ["str", "Athlétisme"],
  dec: ["cha", "Tromperie"], his: ["int", "Histoire"], ins: ["wis", "Perspicacité"], itm: ["cha", "Intimidation"],
  inv: ["int", "Investigation"], med: ["wis", "Médecine"], nat: ["int", "Nature"], prc: ["wis", "Perception"],
  prf: ["cha", "Représentation"], per: ["cha", "Persuasion"], rel: ["int", "Religion"], slt: ["dex", "Escamotage"],
  ste: ["dex", "Discrétion"], sur: ["wis", "Survie"] };
export const SKILLS_EN = { acr: "Acrobatics", ani: "Animal Handling", arc: "Arcana", ath: "Athletics", dec: "Deception",
  his: "History", ins: "Insight", itm: "Intimidation", inv: "Investigation", med: "Medicine", nat: "Nature",
  prc: "Perception", prf: "Performance", per: "Persuasion", rel: "Religion", slt: "Sleight of Hand", ste: "Stealth", sur: "Survival" };

// ====================== COMPENDIUMS + TRADUCTION FR ======================
const trCache = new Map(); // packId -> {entries} | null
// Sources de traduction Babele, par ordre de priorité : "module/dossier,module/dossier"
// (défaut : le module FR officiel du système). Chaque dossier contient <packId>.json.
const TR_SOURCES = (process.env.TRANSLATION_SOURCES
  || `${process.env.TRANSLATION_MODULE || "dnd5e_fr-FR"}/${process.env.TRANSLATION_DIR || "compendium_fr"}`)
  .split(",").map(s => s.trim()).filter(Boolean);
const TR_TTL = 10 * 60 * 1000;
/** Entrées Babele : objet {clé: entrée} ou ancien format tableau [{id: nom d'origine, name, …}]. */
export function normalizeEntries(entries) {
  if (!Array.isArray(entries)) return entries && typeof entries === "object" ? entries : {};
  const out = {};
  for (const e of entries) if (e && typeof e === "object" && (e.id ?? e._id) != null) out[e.id ?? e._id] = e;
  return out;
}
/** Fichiers de traduction d'un compendium, un par source qui en fournit un : [{ source, entries, mapping }]. */
export async function translationFiles(packId) {
  const c = trCache.get(packId);
  if (c && Date.now() - c.at < TR_TTL) return c.files;
  const files = [];
  for (const src of TR_SOURCES) {
    try {
      const r = await fetch(`${FOUNDRY}/modules/${src}/${encodeURIComponent(packId)}.json`);
      if (!r.ok) continue;
      const j = await r.json();
      files.push({ source: src, entries: normalizeEntries(j.entries), mapping: j.mapping || {} });
    } catch { /* source absente */ }
  }
  // la première source gagne (entrées comme correspondances de champs)
  const file = files.length ? files.reduceRight((merged, f) => ({ entries: { ...merged.entries, ...f.entries },
    mapping: { ...merged.mapping, ...f.mapping } }), { entries: {}, mapping: {} }) : null;
  trCache.set(packId, { file, files, at: Date.now() });
  return files;
}
/** Fichier de traduction d'un compendium : { entries, mapping } (null si aucune source n'en fournit). */
export async function translationFile(packId) {
  const c = trCache.get(packId);
  if (c && Date.now() - c.at < TR_TTL) return c.file;
  await translationFiles(packId);
  return trCache.get(packId).file;
}
export async function translations(packId) {
  return (await translationFile(packId))?.entries || null;
}
/** Entrée de traduction d'un document : clé _id d'abord, puis nom (même ordre que Babele). */
export const trFor = (tr, doc) => tr?.[doc?._id] ?? tr?.[doc?.name];

// ---- unités métriques (réglages dnd5e « metric*Units ») : même conversion que le module dnd5e_fr-FR ----
export const UNITS = { length: false, weight: false, volume: false, at: 0 };
/** Relit les réglages métriques du monde (cache 1 min). */
export async function refreshUnits(fs) {
  if (Date.now() - UNITS.at < 60000) return UNITS;
  try {
    for (const [k, key] of [["length", "dnd5e.metricLengthUnits"], ["weight", "dnd5e.metricWeightUnits"], ["volume", "dnd5e.metricVolumeUnits"]]) {
      const d = (await fs.doc("get", "Setting", { query: { key } })).find(x => x.key === key);
      UNITS[k] = d ? JSON.parse(d.value) === true : false;
    }
    UNITS.at = Date.now();
  } catch { /* réglages illisibles : on garde les précédents */ }
  return UNITS;
}
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const ftToM = v => (!UNITS.length || !v || isNaN(parseInt(v))) ? v : round2(parseInt(v) * 0.3);
const miToKm = v => (!UNITS.length || !v || isNaN(parseInt(v))) ? v : round2(parseInt(v) * 1.5);
const lbToKg = v => (!UNITS.weight || !v) ? v : parseInt(v) / 2;
const cfToL = v => (!UNITS.volume || !v) ? v : round2(parseFloat(v) * 28.3);
const CONV = () => ({ ft: [ftToM, UNITS.length ? "m" : "ft"], mi: [miToKm, UNITS.length ? "km" : "mi"], mph: [miToKm, UNITS.length ? "kph" : "mph"],
  lb: [lbToKg, UNITS.weight ? "kg" : "lb"], cubicFoot: [cfToL, UNITS.volume ? "liter" : "cubicFoot"] });
/** Convertit un bloc d'unités dnd5e (portée, gabarit, vitesses, sens, poids…) ; renvoie null si rien à changer. */
export function toMetric(value) {
  if (!value || typeof value !== "object") return null;
  const u = value.units ?? value.template?.units ?? "ft";
  const c = CONV()[u];
  if (!c || c[1] === u) return null;   // déjà converti, ou réglage métrique inactif
  const [f, unit] = c, out = structuredClone(value);
  for (const k of ["value", "long", "reach", "distance", "bright", "dim", "range"]) if (out[k]) out[k] = f(out[k]);
  if (out.units !== undefined) out.units = unit;
  if (out.template) { for (const k of ["size", "height", "width"]) if (out.template[k]) out.template[k] = f(out.template[k]); out.template.units = unit; }
  for (const grp of ["ranges", "paces", "speeds"]) if (out[grp]) for (const k of Object.keys(out[grp])) if (typeof out[grp][k] !== "object") out[grp][k] = f(out[grp][k]);
  for (const k of ["walk", "fly", "swim", "climb", "burrow", "darkvision", "blindsight", "tremorsense", "truesight"]) if (typeof out[k] === "number" || (typeof out[k] === "string" && out[k])) out[k] = f(out[k]);
  if (out.template && !value.template?.units && !["size", "height", "width"].some(k => value.template?.[k])) out.template.units = value.template.units;
  return JSON.stringify(out) === JSON.stringify(value) ? null : out;   // rien à convertir
}
/** Champs d'unités d'un objet (et de ses activités), convertis ; renvoie un objet d'updates en notation pointée. */
export function itemMetricUpdates(it) {
  const up = {};
  for (const path of ["system.movement", "system.weight", "system.range", "system.capacity.weight", "system.senses", "system.target", "system.capacity.volume"]) {
    const v = path.split(".").reduce((o, k) => o?.[k], it);
    const c = toMetric(v); if (c) up[path] = c;
  }
  for (const [id, act] of Object.entries(it.system?.activities || {})) for (const k of ["range", "target"]) {
    const c = toMetric(act?.[k]); if (c) up[`system.activities.${id}.${k}`] = c;
  }
  return up;
}
/** Champs d'unités d'un acteur (déplacement, sens, vision du jeton). */
export function actorMetricUpdates(a) {
  const up = {};
  for (const path of ["system.attributes.movement", "system.attributes.senses", "system.attributes.travel", "system.traits.languages.communication.telepathy"]) {
    const v = path.split(".").reduce((o, k) => o?.[k], a);
    const c = toMetric(v); if (c) up[path] = c;
  }
  const sight = a.prototypeToken?.sight;
  if (sight?.range && UNITS.length && !a.flags?.dnd5e?.metricToken) { up["prototypeToken.sight.range"] = ftToM(sight.range); up["flags.dnd5e.metricToken"] = true; }
  return up;
}

export async function translateDoc(packId, doc) {
  const file = await translationFile(packId);
  const t = trFor(file?.entries, doc);
  if (!t) return withMetric(doc);
  return withMetric(applyTr(doc, t, file.mapping));
}
function withMetric(doc) {
  const up = doc?.system ? itemMetricUpdates(doc) : {};
  if (!Object.keys(up).length) return doc;
  const c = structuredClone(doc);
  for (const [p, v] of Object.entries(up)) { const ks = p.split("."); let o = c; ks.slice(0, -1).forEach(k => { o = o[k] ??= {}; }); o[ks.at(-1)] = v; }
  return c;
}
// Correspondances de champs Babele : chemin (« system.details.biography.value ») ou { path, converter }.
// Les convertisseurs propres à un module (unités, portées…) ne sont pas rejoués : seuls les textes simples,
// les objets intégrés (items), les effets et les activités sont appliqués.
const mapPath = spec => typeof spec === "string" ? spec : spec && typeof spec === "object" ? spec.path : null;
const SKIP_KEYS = new Set(["name", "description", "materials", "effects", "items", "activities"]);
const isActorDoc = doc => !!(doc && (doc.prototypeToken || Array.isArray(doc.items)) && !doc.system?.description);
/** Champ de description d'un document : correspondance du compendium, sinon défaut du type (comme Babele). */
function descriptionPath(doc, mapping) {
  const m = mapPath(mapping?.description);
  if (m) return m;
  if (doc.text) return "text.content";   // page de journal
  if (isActorDoc(doc)) return "system.details.biography.value";
  return "system.description.value";
}
const getAt = (o, p) => p.split(".").reduce((a, k) => a?.[k], o);
function setAt(o, p, v) {
  const ks = p.split(".");
  let x = o;
  for (const k of ks.slice(0, -1)) { if (x[k] == null || typeof x[k] !== "object") return false; x = x[k]; }
  x[ks.at(-1)] = v;
  return true;
}
/** Entrée de traduction d'un sous-document (objet intégré, effet, activité) : clé _id d'abord, puis nom d'origine. */
export const subEntry = (map, doc) => map && doc ? (map[doc._id] ?? map[doc.name] ?? null) : null;
function applyEffects(effects, map) {
  if (!map || !Array.isArray(effects)) return;
  for (const e of effects) { const te = subEntry(map, e); if (te?.name) e.name = te.name; if (te?.description) e.description = te.description; }
}
const ACTIVITY_FIELDS = [["name", "name"], ["condition", "activation.condition"], ["chatFlavor", "description.chatFlavor"],
  ["description", "description.value"], ["duration", "duration.special"], ["roll", "roll.name"]];
function applyActivities(activities, map) {
  if (!map || !activities || typeof activities !== "object") return;
  for (const act of Object.values(activities)) {
    const ta = subEntry(map, act);
    if (typeof ta === "string") { act.name = ta; continue; }
    if (!ta || typeof ta !== "object") continue;
    // mêmes champs que le convertisseur « structured » de dnd5e_fr-FR (Babele)
    for (const [key, path] of ACTIVITY_FIELDS) if (typeof ta[key] === "string" && ta[key]) setAt(act, path, ta[key]);
  }
}
function applyTr(doc, t, mapping = {}) {
  const c = structuredClone(doc);
  if (t.name) {
    // nom du jeton : suit le nom de l'acteur s'il était identique (comme Babele)
    if (c.prototypeToken && (!c.prototypeToken.name || c.prototypeToken.name === doc.name)) c.prototypeToken.name = t.name;
    c.name = t.name;
  }
  if (t.description) setAt(c, descriptionPath(c, mapping), t.description);
  if (t.materials && c.system?.materials) c.system.materials.value = t.materials;   // composantes matérielles
  applyEffects(c.effects, t.effects);   // effets : clé = _id ou nom anglais de l'effet (comme Babele)
  applyActivities(c.system?.activities, t.activities);
  // objets intégrés d'un acteur : clé = _id ou nom anglais de l'objet
  const itemsKey = Object.entries(mapping || {}).find(([k, v]) => k === "items" || mapPath(v) === "items")?.[0] || "items";
  if (t[itemsKey] && typeof t[itemsKey] === "object" && Array.isArray(c.items))
    c.items = c.items.map(it => { const ti = subEntry(t[itemsKey], it); return ti && typeof ti === "object" ? applyTr(it, ti) : it; });
  // autres champs textuels simples prévus par le fichier (sans convertisseur)
  for (const [key, spec] of Object.entries(mapping || {})) {
    if (SKIP_KEYS.has(key) || key === itemsKey || typeof t[key] !== "string") continue;
    const path = mapPath(spec);
    if (!path || (typeof spec === "object" && spec.converter)) continue;
    if (typeof getAt(c, path) === "string") setAt(c, path, t[key]);
  }
  return c;
}
/** Traduction d'un objet d'acteur d'après sa source de compendium (comme la traduction à la demande de Babele). */
// Objets importés par Plutonium sans lien de compendium : Plutonium garde sa propre référence
// (flags.plutonium.hash + source, ex. « bless_xphb » / « XPHB »), présente aussi sur les entrées des
// compendiums importés par Plutonium. Index hash|source|type -> UUID de compendium (cache 30 min).
// Le type d'objet fait partie de la clé : le sort « Shield » et l'armure « Shield » ont le même hash Plutonium.
// Caches partagés par le processus : un compte non MJ (lectures filtrées) a sa propre entrée.
const cacheScope = fs => fs?.restricted ? `user:${fs.userId}` : "gm";
const PLUTS = new Map();   // portée -> { map, at }
async function plutoniumSource(fs, it) {
  const p = it.flags?.plutonium;
  if (!p?.hash || !fs) return null;
  const PLUT = PLUTS.get(cacheScope(fs)) || PLUTS.set(cacheScope(fs), { map: new Map(), at: 0 }).get(cacheScope(fs));
  if (!PLUT.map.size || Date.now() - PLUT.at > 30 * 60 * 1000) {
    const map = new Map();
    const packs = ((await fs.worldData()).packs || []).filter(x => x.type === "Item");
    for (const pk of packs) {
      let idx = [];
      try { idx = await fs.doc("get", "Item", { pack: pk.id, query: {}, index: true, indexFields: ["_id", "name", "type", "flags.plutonium.hash", "flags.plutonium.source"] }); } catch { /* */ }
      for (const x of idx) {
        const h = x.flags?.plutonium?.hash;
        if (!h) continue;
        const k = `${h}|${x.flags.plutonium.source || ""}|${x.type || ""}`;
        if (!map.has(k)) map.set(k, `Compendium.${pk.id}.Item.${x._id}`);
      }
    }
    Object.assign(PLUT, { map, at: Date.now() });
  }
  return PLUT.map.get(`${p.hash}|${p.source || ""}|${it.type || ""}`) || null;
}

/**
 * Parchemin de sort (scrollFromSpell, ou « Créer un parchemin » de dnd5e) : activité « Lancer un sort » qui
 * pointe vers le sort. Son compendium d'origine est le parchemin générique du niveau : le retraduire écraserait
 * le nom (« Parchemin : <sort> ») et la description qui embarque le sort.
 */
export function isSpellScroll(it) {
  if (it?.type !== "consumable") return false;
  if (it.flags?.mcp?.spellScroll) return true;
  return Object.values(it.system?.activities || {}).some(a => a?.type === "cast" && (a._id === "dnd5escrollspell" || a.spell?.uuid));
}

// Index (_id → nom anglais, type, identifiant) des compendiums sources, partagé par le processus (10 min).
const SRC_IDX = new Map();   // portée|packId -> { at, p: Promise<Map> }
async function sourceEntry(fs, packId, id) {
  const key = `${cacheScope(fs)}|${packId}`;
  let c = SRC_IDX.get(key);
  if (!c || Date.now() - c.at > 10 * 60 * 1000) {
    c = { at: Date.now(), p: fs.doc("get", "Item", { pack: packId, query: {}, index: true, indexFields: ["_id", "name", "type", "system.identifier"] })
      .then(list => new Map((list || []).map(x => [x._id, x]))).catch(() => null) };
    SRC_IDX.set(key, c);
  }
  const map = await c.p;
  if (!map) { SRC_IDX.delete(key); return undefined; }   // compendium absent ou illisible
  return map.get(id) || null;
}

/**
 * Traduction applicable à un objet d'acteur : entrée Babele du compendium source, en exigeant le même type
 * d'objet (une armure « Shield » ne reçoit pas la traduction du sort « Shield »).
 * @returns {{ t, pack, id } | null}
 */
async function itemTranslation(it, fs) {
  const src = it._stats?.compendiumSource || it.flags?.core?.sourceId || it.flags?.dnd5e?.sourceId || await plutoniumSource(fs, it);
  const m = /^Compendium\.([^.]+\.[^.]+)\.(?:Item\.)?([A-Za-z0-9]{16})$/.exec(src || "");
  if (!m) return null;
  const tr = await translations(m[1]);
  if (!tr) return null;
  const entry = fs ? await sourceEntry(fs, m[1], m[2]) : undefined;
  if (entry === undefined) return { t: tr[m[2]] ?? tr[it.name] ?? null, pack: m[1], id: m[2] };   // source illisible : comportement historique
  if (entry === null) return { t: tr[m[2]] ?? null, pack: m[1], id: m[2] };   // _id absent du compendium : pas de repli par nom
  if (entry.type && it.type && entry.type !== it.type) return null;
  if (entry.system?.identifier && it.system?.identifier && entry.system.identifier !== it.system.identifier) return null;
  return { t: tr[m[2]] ?? tr[entry.name] ?? tr[it.name] ?? null, pack: m[1], id: m[2] };
}

/**
 * Mise à jour de traduction d'un objet d'acteur (comme la traduction à la demande de Babele).
 * `opts.entry` : entrée de traduction imposée (objet intégré d'un acteur venu d'un compendium d'acteurs) ;
 * `opts.sourceEffects` : effets de l'objet source correspondant (pour retrouver leurs noms anglais).
 */
export async function localizeItem(it, fs, opts = {}) {
  const up = {};
  if (isSpellScroll(it)) return Object.assign(up, itemMetricUpdates(it));   // jamais de retraduction d'un parchemin de sort
  let t = null, pack = null, id = null;
  if (opts.entry) t = opts.entry;
  else { const r = await itemTranslation(it, fs); if (r) ({ t, pack, id } = r); }
  if (t && typeof t === "object") {
    if (t.name && t.name !== it.name) up.name = t.name;
    // comparaison sur le texte seul : Foundry réécrit le HTML à l'enregistrement (guillemets, entités, attributs)
    // un « < » littéral (ex. jet [[/r 1d100cs<26]]) n'est pas une balise : Foundry l'enregistre en &lt;
    const txt = x => String(x || "").replace(/<(?![A-Za-z\/!])/g, "&lt;").replace(/<[^>]+>/g, " ")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&(amp|#x27|#39|quot|apos|nbsp);/g, "").replace(/['’"&]/g, "").replace(/\s+/g, " ").trim();
    const same = (x, y) => txt(x) === txt(y);
    if (t.description && it.system?.description && !same(t.description, it.system.description.value)) up["system.description.value"] = t.description;
    if (t.materials && it.system?.materials && !same(t.materials, it.system.materials.value)) up["system.materials.value"] = t.materials;
    // activités : clé _id ou nom anglais
    if (t.activities && typeof t.activities === "object") for (const [aid, act] of Object.entries(it.system?.activities || {})) {
      const ta = subEntry(t.activities, act) ?? t.activities[aid];
      const name = typeof ta === "string" ? ta : ta?.name;
      if (name && name !== act.name) up[`system.activities.${aid}.name`] = name;
    }
    // effets de l'objet : nom anglais retrouvé dans la source (l'effet sur la fiche peut déjà être renommé)
    if (t.effects && (it.effects || []).length) {
      let srcEff = opts.sourceEffects || null;
      if (!srcEff && pack) {
        try { srcEff = (await fs.doc("get", "Item", { pack, query: { _id: id } })).find(x => x._id === id)?.effects || []; } catch { srcEff = []; }
      }
      srcEff ||= [];
      const effUp = [];
      for (const e of it.effects) {
        const se = srcEff.find(x => x._id === e._id) || srcEff.find(x => x.name === e.name);
        const te = t.effects[e._id] ?? t.effects[se?.name ?? e.name] ?? t.effects[e.name];
        if (!te) continue;
        const u = { _id: e._id };
        if (te.name && te.name !== e.name) u.name = te.name;
        if (te.description && !same(te.description, e.description)) u.description = te.description;
        if (Object.keys(u).length > 1) effUp.push(u);
      }
      if (effUp.length) Object.defineProperty(up, "__effects", { value: effUp, enumerable: false });
    }
  }
  return Object.assign(up, itemMetricUpdates(it));
}

/**
 * Contexte de traduction d'un acteur venu d'un compendium d'acteurs (ex. monstre importé) : entrée Babele de
 * l'acteur source et ses objets intégrés. Ses objets se traduisent par cette entrée (clés _id ou nom anglais),
 * pas par les compendiums d'objets. null si l'acteur n'a pas de source d'acteur traduite.
 */
export async function actorTranslationContext(actor, fs) {
  const src = actor?._stats?.compendiumSource || actor?.flags?.core?.sourceId;
  const m = /^Compendium\.([^.]+\.[^.]+)\.(?:Actor\.)?([A-Za-z0-9]{16})$/.exec(src || "");
  if (!m) return null;
  const file = await translationFile(m[1]);
  if (!file) return null;
  let source = null;
  try { source = (await fs.doc("get", "Actor", { pack: m[1], query: { _id: m[2] } })).find(x => x._id === m[2]) || null; } catch { source = null; }
  const entry = file.entries[m[2]] ?? (source && file.entries[source.name]) ?? file.entries[actor.name] ?? null;
  if (!entry) return null;
  const itemsKey = Object.entries(file.mapping || {}).find(([k, v]) => k === "items" || mapPath(v) === "items")?.[0] || "items";
  const items = entry[itemsKey] && typeof entry[itemsKey] === "object" ? entry[itemsKey] : null;
  /** Entrée et objet source d'un objet de la fiche (même _id, sinon même nom d'origine et même type). */
  const forItem = it => {
    if (!items) return null;
    const srcIt = (source?.items || []).find(x => x._id === it._id && x.type === it.type)
      || (source?.items || []).find(x => x.name === it.name && x.type === it.type) || null;
    if (srcIt?.type && srcIt.type !== it.type) return null;
    const e = items[it._id] ?? (srcIt && (items[srcIt._id] ?? items[srcIt.name])) ?? items[it.name] ?? null;
    return e && typeof e === "object" ? { entry: e, sourceEffects: srcIt?.effects || [] } : null;
  };
  return { pack: m[1], id: m[2], entry, forItem };
}
