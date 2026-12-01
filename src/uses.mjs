// Données de jet d'un acteur (équivalent simplifié de actor.getRollData() de dnd5e) et évaluation
// des formules d'utilisations (system.uses.max, activités, coûts de consommation), sans exécuter de code :
// les références @chemin sont remplacées par leur valeur puis l'expression passe par l'évaluateur
// numérique sûr du dépôt.
import { evaluateNumericFormula } from "./formula-numeric.mjs";

const num = v => { const n = Number(String(v ?? "").replace(/\s/g, "")); return Number.isFinite(n) ? n : 0; };
const advancementList = item => Array.isArray(item.system?.advancement)
  ? item.system.advancement : Object.values(item.system?.advancement || {});
const slug = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const identifierOf = item => item.system?.identifier || slug(item.name);

/** Valeur d'une échelle (ScaleValue) au niveau donné : dernière entrée définie à ce niveau ou avant. */
function scaleValue(adv, level) {
  let entry = null;
  for (const [n, e] of Object.entries(adv.configuration?.scale || {}).sort((a, b) => Number(a[0]) - Number(b[0])))
    if (Number(n) <= level) entry = e;
  if (!entry) return null;
  const type = adv.configuration?.type || "string";
  if (type === "dice") {
    const number = entry.number ?? null, faces = num(entry.faces);
    const formula = faces ? `${number ?? ""}d${faces}` : "";
    return { value: formula, formula, number, faces, die: faces ? `d${faces}` : "", toString: () => formula };
  }
  const value = ["number", "cr", "distance"].includes(type) ? num(entry.value) : entry.value;
  return { value, ...(type === "distance" ? { units: adv.configuration?.distance?.units || "" } : {}), toString: () => String(value ?? "") };
}

/**
 * Données de jet : @abilities.<c>.mod/value, @prof, @attributes.prof, @details.level, @classes.<id>.levels,
 * @subclasses.<id>, @scale.<classe ou sous-classe>.<échelle>, plus le reste de system tel quel.
 * `actor` doit déjà avoir ses effets actifs appliqués si on veut en tenir compte.
 */
export function actorRollData(actor) {
  const s = actor?.system || {};
  const items = actor?.items || [];
  const classes = items.filter(i => i.type === "class");
  const level = actor?.type === "npc" ? Math.max(1, Math.round(num(s.details?.cr) || 1))
    : classes.reduce((a, c) => a + num(c.system?.levels), 0) || 1;
  const prof = actor?.type === "npc" && s.details?.cr != null ? Math.max(2, Math.floor((num(s.details.cr) + 7) / 4)) : Math.ceil(level / 4) + 1;
  const data = structuredClone({ ...s, abilities: undefined, attributes: undefined, details: undefined });
  data.abilities = {};
  for (const [k, a] of Object.entries(s.abilities || {})) {
    const value = num(a?.value) || 10;
    data.abilities[k] = { ...a, value, mod: Math.floor((value - 10) / 2) };
  }
  for (const k of ["str", "dex", "con", "int", "wis", "cha"]) data.abilities[k] ??= { value: 10, mod: 0 };
  data.attributes = { ...(s.attributes || {}), prof };
  data.details = { ...(s.details || {}), level };
  data.prof = prof;
  data.classes = {};
  data.subclasses = {};
  data.scale = {};
  const classLevel = {};
  for (const c of classes) {
    const id = identifierOf(c), levels = num(c.system?.levels);
    classLevel[id] = levels;
    data.classes[id] = { ...(c.system || {}), levels, name: c.name };
  }
  for (const item of items) {
    const id = identifierOf(item);
    let lvl = level;
    if (item.type === "class") lvl = classLevel[id] ?? 0;
    else if (item.type === "subclass") {
      lvl = classLevel[item.system?.classIdentifier] ?? 0;
      data.subclasses[id] = { ...(item.system || {}), levels: lvl, name: item.name };
      if (data.classes[item.system?.classIdentifier]) data.classes[item.system.classIdentifier].subclass = data.subclasses[id];
    }
    for (const adv of advancementList(item)) {
      if (adv?.type !== "ScaleValue") continue;
      // identifiant vide : dnd5e le déduit du titre (« Rages » → @scale.barbarian.rages)
      const key = adv.configuration?.identifier || slug(adv.title || adv.name);
      if (!key) continue;
      const v = scaleValue(adv, lvl);
      if (v) (data.scale[id] ??= {})[key] = v;
    }
  }
  return data;
}

const getPath = (o, p) => p.split(".").reduce((a, k) => (a == null ? undefined : a[k]), o);

/** Remplace les références @chemin (même syntaxe que Roll.replaceFormulaData de Foundry). Inconnue → 0. */
export function replaceFormulaData(formula, rollData) {
  return String(formula ?? "").replace(/@([a-z.0-9_-]+)/gi, (_, path) => {
    let v = getPath(rollData, path);
    if (v && typeof v === "object") v = "value" in v ? v.value : v.toString === Object.prototype.toString ? undefined : String(v);
    if (v === undefined || v === null || v === "") return "0";
    if (typeof v === "number" || typeof v === "boolean") return String(Number(v));
    const str = String(v).trim();
    return /^[\d.]+$/.test(str) ? str : `(${str})`;
  });
}

/** Évalue une formule numérique de dnd5e avec les données de jet. NaN si elle n'est pas déterministe. */
export function evaluateRollDataFormula(formula, rollData) {
  if (typeof formula === "number") return formula;
  return evaluateNumericFormula(replaceFormulaData(formula, rollData));
}

/**
 * Maximum d'utilisations d'un bloc uses (objet ou activité). null si aucun maximum n'est défini
 * (champ vide : pas de limite), sinon un entier ≥ 0 (formule non évaluable → 0, comme dnd5e).
 */
export function usesMax(uses, rollData) {
  const raw = uses?.max;
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const v = evaluateRollDataFormula(raw, rollData);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

/** { max, spent, value } d'un bloc uses, ou null s'il n'a pas de maximum. */
export function usesState(uses, rollData) {
  const max = usesMax(uses, rollData);
  if (max === null) return null;
  const spent = Math.max(0, num(uses?.spent));
  return { max, spent, value: Math.max(0, max - spent) };
}

/**
 * Utilisations dépensées après un repos : période parmi `periods` ; recoverAll → 0, loseAll → max,
 * formula → spent − formule (jamais sous 0). Renvoie null si rien ne change.
 */
export function spentAfterRest(uses, rollData, periods) {
  const st = usesState(uses, rollData);
  if (!st) return null;
  const rules = (uses.recovery || []).filter(r => periods.includes(r.period));
  if (!rules.length) return null;
  let spent = st.spent;
  if (rules.some(r => r.type === "recoverAll" || !r.type)) spent = 0;
  else if (rules.some(r => r.type === "loseAll")) spent = st.max;
  else for (const r of rules.filter(r => r.type === "formula")) {
    const n = evaluateRollDataFormula(r.formula, rollData);
    spent = Math.max(0, spent - (Number.isFinite(n) ? Math.floor(n) : 0));
  }
  spent = Math.min(spent, Math.max(st.max, st.spent));
  return spent === num(uses.spent) ? null : spent;
}
