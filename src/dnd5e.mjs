// Logique D&D 5e (système dnd5e 5.x/6.x) calculée côté serveur, sans navigateur :
// dés, stats dérivées, utilisation d'objets/sorts, compendiums FR.
import crypto from "node:crypto";
import { recordedHpMaximum } from "./character-hp.mjs";
import { FOUNDRY } from "./foundry.mjs";
import { evaluateNumericFormula } from "./formula-numeric.mjs";
import { setSafePath } from "./security.mjs";
import { message } from "./i18n.mjs";
import { actorRollData, evaluateRollDataFormula, usesState } from "./uses.mjs";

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

// liste depuis tableau, Set sérialisé, chaîne ou objet {clé: true}
const toList = v => Array.isArray(v) ? v : typeof v === "string" ? [v] : v && typeof v === "object" ? Object.keys(v).filter(k => v[k]) : [];
const sign = n => (n >= 0 ? `+${n}` : `${n}`);
const num = v => { const n = Number(String(v ?? "").replace(/\s/g, "")); return Number.isFinite(n) ? n : 0; };


// ====================== EFFETS ACTIFS ======================
const MODES = { 0: "custom", 1: "multiply", 2: "add", 3: "downgrade", 4: "upgrade", 5: "override" };
const getP = (o, p) => p.split(".").reduce((a, k) => a?.[k], o);
const setP = setSafePath;
const changesOf = e => (e.system?.changes || e.changes || []).map(c => ({ key: c.key, value: c.value, type: c.type || MODES[c.mode] || "add" }));

/** Effets actifs qui s'appliquent : effets de l'acteur + effets transférés des objets (équipés / harmonisés si requis). */
function activeChanges(actor) {
  const out = [];
  for (const e of actor.effects || []) if (!e.disabled) out.push(...changesOf(e));
  for (const i of actor.items || []) {
    const s = i.system || {};
    if (["equipment", "weapon", "consumable", "tool", "loot", "container"].includes(i.type) && s.equipped === false) continue;
    if (s.attunement === "required" && !s.attuned) continue;
    for (const e of i.effects || []) if (!e.disabled && e.transfer !== false && (e.type ?? "base") !== "enchantment") out.push(...changesOf(e));
  }
  return out;
}

/** Copie de l'acteur avec les effets actifs appliqués (approximation des règles de Foundry). */
export function withEffects(actor) {
  if (actor._effectsApplied) return actor;
  const a = structuredClone(actor);
  for (const c of activeChanges(actor)) {
    if (!c.key?.startsWith("system.") && !c.key?.startsWith("flags.")) continue;
    const cur = getP(a, c.key);
    const n = Number(c.value);
    if (c.type === "override") setP(a, c.key, c.value);
    else if (c.type === "upgrade") setP(a, c.key, Math.max(Number(cur) || 0, n));
    else if (c.type === "downgrade") setP(a, c.key, Math.min(Number(cur) ?? n, n));
    else if (c.type === "multiply") setP(a, c.key, (Number(cur) || 0) * n);
    else if (c.type === "add") {
      if (Array.isArray(cur)) cur.push(c.value);
      else if (typeof cur === "number") setP(a, c.key, cur + (Number.isFinite(n) ? n : 0));
      else setP(a, c.key, cur ? `${cur} + ${c.value}` : String(c.value));
    }
  }
  a._effectsApplied = true;
  return a;
}

/** Évalue une formule de bonus simple : nombres, + - * /, max/min/floor/ceil, @abilities.x.mod, @prof, @details.level */
export function evalBonus(v, actor) {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  const abil = actor?.system?.abilities || {};
  const lvl = (actor?.items || []).filter(i => i.type === "class").reduce((s, c) => s + (Number(c.system?.levels) || 0), 0) || 1;
  let f = String(v)
    .replace(/@abilities\.(\w+)\.mod/g, (_, k) => Math.floor(((Number(abil[k]?.value) || 10) - 10) / 2))
    .replace(/@abilities\.(\w+)\.value/g, (_, k) => Number(abil[k]?.value) || 10)
    .replace(/@prof/g, Math.ceil(lvl / 4) + 1)
    .replace(/@(details\.level|classes\.\w+\.levels)/g, lvl);
  const result = evaluateNumericFormula(f);
  return Number.isFinite(result) ? result : 0;
}

// ====================== STATS DÉRIVÉES ======================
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

export function derive(actor) {
  actor = withEffects(actor);
  const s = actor.system || {};
  const items = actor.items || [];
  const classes = items.filter(i => i.type === "class");
  const level = actor.type === "npc" ? Math.max(1, Math.round(num(s.details?.cr) || 1)) : classes.reduce((a, c) => a + num(c.system?.levels), 0) || 1;
  const prof = actor.type === "npc" && s.details?.cr != null ? Math.max(2, Math.floor((num(s.details.cr) + 7) / 4)) : Math.ceil(level / 4) + 1;
  const mod = k => Math.floor((num(s.abilities?.[k]?.value) - 10) / 2);
  const mods = Object.fromEntries(Object.keys(ABIL).map(k => [k, mod(k)]));
  const scClass = classes.find(c => c.system?.spellcasting?.ability && c.system.spellcasting.progression !== "none");
  const scAbility = s.attributes?.spellcasting || scClass?.system?.spellcasting?.ability || "int";
  const scMod = mods[scAbility] ?? 0;
  const spellAttack = prof + scMod + evalBonus(s.bonuses?.rsak?.attack, actor);
  const spellDC = 8 + prof + scMod + evalBonus(s.bonuses?.spell?.dc, actor);
  return { level, prof, mods, scAbility, scMod, spellAttack, spellDC, classes };
}

export function checkBonus(actor, kind, key) {
  actor = withEffects(actor);
  const d = derive(actor), s = actor.system, ev = v => evalBonus(v, actor);
  if (kind === "ability") return { bonus: d.mods[key] + ev(s.bonuses?.abilities?.check) + ev(s.abilities?.[key]?.bonuses?.check) + ev(s.abilities?.[key]?.check?.roll?.bonus), label: message(`${ABIL_EN[key]} check`, `Test de ${ABIL[key]}`) };
  if (kind === "save") {
    const p = num(s.abilities?.[key]?.proficient);
    return { bonus: d.mods[key] + Math.floor(p * d.prof) + ev(s.abilities?.[key]?.bonuses?.save) + ev(s.abilities?.[key]?.save?.roll?.bonus) + ev(s.bonuses?.abilities?.save), label: message(`${ABIL_EN[key]} saving throw`, `Sauvegarde de ${ABIL[key]}`) };
  }
  if (kind === "skill") {
    const sk = s.skills?.[key]; const [ab, name] = SKILLS[key] || [];
    if (!ab) throw new Error(message(`Unknown skill: ${key}`, `Compétence inconnue : ${key}`));
    const abil = sk?.ability || ab;
    return { bonus: d.mods[abil] + Math.floor(num(sk?.value) * d.prof) + ev(sk?.bonuses?.check) + ev(sk?.roll?.bonus) + ev(s.bonuses?.abilities?.skill) + ev(s.bonuses?.abilities?.check), label: message(`${SKILLS_EN[key]} check (${ABIL_EN[abil]})`, `Test de ${name} (${ABIL[abil]})`) };
  }
  if (kind === "initiative") {
    const alert = s.attributes?.init?.prof || actor.flags?.dnd5e?.initiativeAlert;
    return { bonus: d.mods[s.attributes?.init?.ability || "dex"] + ev(s.attributes?.init?.bonus) + (alert ? d.prof : 0) + ev(s.bonuses?.abilities?.check), label: "Initiative" };
  }
  throw new Error(message(`Unknown check type: ${kind}`, `Type de test inconnu : ${kind}`));
}

function armorClass(actor, d) {
  const s = actor.system, items = actor.items || [];
  const ac = s.attributes?.ac || {};
  if (ac.calc === "flat" && ac.flat != null) return num(ac.flat);
  const eq = items.filter(i => i.type === "equipment" && i.system?.equipped);
  const armor = eq.find(i => ["light", "medium", "heavy"].includes(i.system?.type?.value));
  const shield = eq.find(i => i.system?.type?.value === "shield");
  let base = 10 + d.mods.dex;
  if (ac.calc === "unarmoredMonk") base = 10 + d.mods.dex + d.mods.wis;
  if (ac.calc === "unarmoredBarb") base = 10 + d.mods.dex + d.mods.con;
  if (ac.calc === "natural" && ac.flat != null) base = num(ac.flat);
  if (armor) {
    const t = armor.system.type.value, a = armor.system.armor || {};
    const dexCap = t === "heavy" ? 0 : t === "medium" ? (a.dex ?? 2) : Infinity;
    base = num(a.value) + num(a.magicalBonus) + Math.min(d.mods.dex, dexCap);
  }
  if (shield) base += num(shield.system.armor?.value) + num(shield.system.armor?.magicalBonus);
  return base + evalBonus(ac.bonus, actor);
}

const SLOTS = [[], [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]];
/** Max d'emplacements : { spell1..spell9, pact, pactLevel } (override de la fiche prioritaire) */
export function slotMax(actor) {
  const classes = (actor.items || []).filter(i => i.type === "class" || i.type === "subclass");
  const cls = classes.filter(i => i.type === "class");
  // The 2014 Paladin/Ranger Spellcasting feature only arrives at class level
  // 2. In 2024 it arrives at level 1. Do not count an unacquired 2014 feature
  // as a caster class or grant slots through the single-class half table.
  const inactive2014HalfCaster = (c, progression) => progression === "half" &&
    c.system?.source?.rules === "2014" &&
    ["paladin", "ranger"].includes(String(c.system?.identifier || "").toLowerCase()) &&
    num(c.system?.levels) < 2;
  // The multiclass Spellcasting table applies only when MORE THAN ONE class
  // grants Spellcasting. Pact Magic is separate and must not cause a lone
  // Eldritch Knight/Arcane Trickster or half-caster to round its class
  // progression down. Third-casters get Spellcasting via their subclass.
  const singleSpellcaster = cls.filter(c => {
    const sub = classes.find(s => s.type === "subclass" && s.system?.classIdentifier === c.system?.identifier);
    const progression = c.system?.spellcasting?.progression || "none";
    const effective = progression !== "none" ? progression : sub?.system?.spellcasting?.progression || "none";
    return effective !== "none" && effective !== "pact" && !inactive2014HalfCaster(c, effective);
  }).length === 1;
  let lvl = 0, pactLvl = 0;
  for (const c of cls) {
    let prog = c.system?.spellcasting?.progression || "none";
    const sub = classes.find(x => x.type === "subclass" && x.system?.classIdentifier === c.system?.identifier);
    if (prog === "none" && sub?.system?.spellcasting?.progression) prog = sub.system.spellcasting.progression;
    const L = num(c.system.levels);
    if (prog === "full") lvl += L;
    // PHB 2024: Paladin/Ranger round UP for multiclass spell slots. The 2014
    // multiclass table instead rounds their contribution down.
    else if (prog === "half") {
      if (inactive2014HalfCaster(c, prog)) continue;
      lvl += c.system?.source?.rules === "2024" || singleSpellcaster ? Math.ceil(L / 2) : Math.floor(L / 2);
    }
    else if (prog === "third") lvl += singleSpellcaster ? Math.ceil(L / 3) : Math.floor(L / 3);
    else if (prog === "artificer") lvl += Math.ceil(L / 2);
    else if (prog === "pact") pactLvl += L;
  }
  const r = {};
  const row = SLOTS[Math.min(20, lvl)] || [];
  for (let i = 1; i <= 9; i++) {
    // Foundry may persist a blank override input as "". This means the
    // automatic class table, not an intentional zero-slot override.
    const rawOverride = actor.system?.spells?.[`spell${i}`]?.override;
    const ov = rawOverride === "" ? null : rawOverride;
    const m = ov ?? row[i - 1] ?? 0;
    if (m) r[`spell${i}`] = m;
  }
  const rawPactOverride = actor.system?.spells?.pact?.override;
  const pactOverride = rawPactOverride === "" ? null : rawPactOverride;
  if (pactLvl || pactOverride) {
    r.pact = pactOverride ?? (pactLvl >= 17 ? 4 : pactLvl >= 11 ? 3 : pactLvl >= 2 ? 2 : 1);
    r.pactLevel = Math.min(5, Math.ceil(pactLvl / 2)) || 1;
  }
  return r;
}

export function sheet(actor, { defaultUnits } = {}) {
  actor = withEffects(actor);
  const d = derive(actor), s = actor.system, items = actor.items || [];
  const hp = s.attributes?.hp || {};
  let hpMax, hpMaxSource;
  try {
    hpMax=recordedHpMaximum(actor);
    hpMaxSource=Number.isSafeInteger(hp.max)&&hp.max>0?"stored":"recorded_advancement";
  } catch {
    // Preserve legacy read-only sheet display, but never silently claim a
    // missing advancement or unsupported bonus has been verified.
    hpMax=estimateHpMax(actor,d);
    hpMaxSource="estimated";
  }
  const spells = {};
  const rd = actorRollData(actor);
  for (const i of items.filter(i => i.type === "spell")) (spells[i.system.level] ??= []).push(`${i.name}${usesLabel(i, rd)}`);
  return {
    _id: actor._id, nom: actor.name, type: actor.type,
    classes: d.classes.map(c => `${c.name} ${c.system.levels}`).join(" / ") || null,
    niveau: d.level, bonus_maitrise: d.prof,
    pv: { actuels: hp.value, max: hpMax, temp: hp.temp || 0 },
    pv_max_source: hpMaxSource,
    ca_estimee: armorClass(actor, d),
    caracs: Object.fromEntries(Object.entries(ABIL).map(([k, l]) => [l, `${s.abilities?.[k]?.value} (${sign(d.mods[k])})${num(s.abilities?.[k]?.proficient) ? message(" ★save", " ★sauv") : ""}`])),
    sauvegardes: Object.fromEntries(Object.entries(ABIL).map(([k, l]) => [l, sign(checkBonus(actor, "save", k).bonus)])),
    initiative: sign(checkBonus(actor, "initiative").bonus),
    perception_passive: 10 + checkBonus(actor, "skill", "prc").bonus,
    competences_maitrisees: Object.entries(s.skills || {}).filter(([, v]) => num(v.value) > 0).map(([k, v]) => `${message(SKILLS_EN[k], SKILLS[k]?.[1]) || k} ${sign(checkBonus(actor, "skill", k).bonus)}${num(v.value) >= 2 ? " (expertise)" : ""}`),
    incantation: d.classes.some(c => c.system?.spellcasting?.progression && c.system.spellcasting.progression !== "none")
      ? { carac: ABIL[d.scAbility], attaque: sign(d.spellAttack), dd: d.spellDC } : null,
    emplacements: (() => { const mx = slotMax(actor); return Object.fromEntries(Object.entries(mx).filter(([k]) => k !== "pactLevel").map(([k, m]) => [k === "pact" ? `pacte (niv. ${mx.pactLevel})` : k.replace("spell", "niv. "), `${num(s.spells?.[k]?.value)}/${m}`])); })(),
    sorts_par_niveau: spells,
    vitesse: speedSummary(actor, defaultUnits),
    maitrises_armes: weaponProficiencies(s),
    objets: items.filter(i => !["spell", "class", "subclass", "feat", "race", "background"].includes(i.type))
      .map(i => `${i.name}${num(i.system?.quantity) > 1 ? " ×" + i.system.quantity : ""}${i.system?.equipped ? message(" [equipped]", " [équipé]") : ""}${i.system?.attuned ? message(" [attuned]", " [harmonisé]") : ""}${usesLabel(i, rd)} (${i._id})`),
    aptitudes: items.filter(i => ["feat", "race", "background", "subclass"].includes(i.type)).map(i => `${i.name}${usesLabel(i, rd)}`),
    monnaie: s.currency,
    xp: s.details?.xp?.value,
  };
}

/** « [2/3] » : utilisations restantes/max de l'objet et de ses activités à utilisations propres. */
function usesLabel(item, rd) {
  const parts = [];
  const st = usesState(item.system?.uses, rd);
  if (st) parts.push(`${st.value}/${st.max}`);
  for (const act of Object.values(item.system?.activities || {})) {
    const a = usesState(act?.uses, rd);
    if (a) parts.push(`${act.name || act.type} ${a.value}/${a.max}`);
  }
  return parts.length ? ` [${parts.join(", ")}]` : "";
}

const MOVES = { walk: ["walk", "marche"], fly: ["fly", "vol"], swim: ["swim", "nage"], climb: ["climb", "escalade"], burrow: ["burrow", "creusement"] };
/** Vitesses avec unités (mouvement de l'acteur, sinon celui de l'espèce, + bonus de déplacement). */
export function speedSummary(actor, defaultUnits = "ft") {
  const mv = actor.system?.attributes?.movement || {};
  const race = (actor.items || []).find(i => i.type === "race")?.system?.movement || {};
  // dnd5e 6 : vitesses de l'espèce dans movement.speeds ; acteur : clés à plat (ou speeds)
  const speedOf = (m, k) => num(m.speeds?.[k] ?? m[k]);
  const units = mv.units || race.units || defaultUnits;
  const bonus = evalBonus(mv.bonus, actor);
  const out = [];
  for (const [k, [en, fr]] of Object.entries(MOVES)) {
    const base = speedOf(mv, k) || speedOf(race, k);
    if (!base) continue;
    out.push(`${message(en, fr)} ${base + bonus} ${units}`);
  }
  if (mv.hover || (!mv.walk && race.hover)) out.push(message("hover", "vol stationnaire"));
  return out.join(", ") || null;
}

/** Maîtrises d'armes (codes dnd5e) et bottes d'armes (mastery) s'il y en a. */
function weaponProficiencies(s) {
  const wp = s.traits?.weaponProf || {};
  const list = [...toList(wp.value), ...String(wp.custom || "").split(";").map(x => x.trim()).filter(Boolean)];
  const mastery = toList(wp.mastery?.value);
  if (!list.length && !mastery.length) return null;
  return mastery.length ? { armes: list, bottes: mastery } : list;
}

function estimateHpMax(actor, d) {
  // Approximation : 1er niveau au max puis moyenne, + CON × niveau
  let hp = 0, first = true;
  for (const c of d.classes) {
    const die = num(String(c.system?.hd?.denomination || c.system?.hitDice || "d8").replace("d", "")) || 8;
    for (let l = 0; l < num(c.system.levels); l++) { hp += first ? die : die / 2 + 1; first = false; }
  }
  return hp + d.mods.con * d.level;
}

// ====================== UTILISATION D'OBJETS / SORTS ======================
function resolveFormulaVars(f, actor, d, item, castLevel = null) {
  return String(f ?? "").replace(/@mod/g, item?.type === "spell" ? d.scMod : d.mods[weaponAbility(item, d)] ?? 0)
    .replace(/@prof/g, d.prof).replace(/@abilities\.(\w+)\.mod/g, (_, k) => d.mods[k] ?? 0)
    .replace(/@details\.level|@classes\.\w+\.levels/g, d.level)
    .replace(/@attributes\.spell\.level/g, castLevel ?? 0)
    .replace(/@attributes\.spell\.dc/g, d.spellDC)
    .replace(/\s+/g, "");
}

function weaponAbility(item, d) {
  const s = item?.system || {};
  if (s.ability) return s.ability;
  const props = new Set(s.properties || []);
  const ranged = ["simpleR", "martialR"].includes(s.type?.value) || s.range?.long;
  if (props.has("fin")) return d.mods.dex >= d.mods.str ? "dex" : "str";
  return ranged && !props.has("thr") ? "dex" : "str";
}

/** Arme équipée qui servira de base à une attaque de sort classée « weapon » (True Strike, Shillelagh…). */
function mainWeapon(actor, kind) {
  const weapons = (actor.items || []).filter(i => i.type === "weapon" && i.system?.equipped !== false && i.system?.damage?.base);
  if (!weapons.length) return null;
  const wantRanged = kind === "ranged";
  const score = w => {
    const ranged = ["simpleR", "martialR"].includes(w.system?.type?.value) || !!w.system?.range?.long;
    const off = w.system?.weaponType === "offhand" || w.system?.properties?.includes?.("off");
    return (ranged === wantRanged ? 4 : 0) + (off ? 0 : 2) + (w.system?.type?.value === "martialM" ? 1 : 0);
  };
  return weapons.slice().sort((a, b) => score(b) - score(a))[0];
}

/** Formule de dégâts/soins utilisable par rollFormula : « max(…) », floor/ceil et divisions ramenés à ses termes. */
export function toRollFormula(f) {
  const closeOf = (t, i) => { let d = 0; for (let j = i; j < t.length; j++) { if (t[j] === "(") d++; else if (t[j] === ")" && --d === 0) return j; } return -1; };
  let s = String(f ?? "").trim().replace(/\s+/g, "");
  // Evaluate only entirely numeric subexpressions; preserve any dice for rollFormula.
  for (let pass = 0; pass < 24 && s.includes("("); pass++) {
    let hit = null;
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== "(") continue;
      const close = closeOf(s, i);
      if (close < 0) break;
      const fm = /(floor|ceil|round|abs|max|min)$/.exec(s.slice(0, i));
      const start = fm ? i - fm[1].length : i;
      const inner = s.slice(i + 1, close);
      const v = evaluateNumericFormula(fm ? `${fm[1]}(${inner})` : inner);
      // floor(dice) and floor(dice / positiveInteger) are already handled
      // exactly by rollFormula. Keep the dice intact for chat serialization.
      if (!Number.isFinite(v) && fm?.[1] === "floor" &&
          /^\d*d\d+(?:(?:kh|kl)\d*)?(?:\/[1-9]\d*)?$/i.test(inner)) {
        hit = { start, end: close + 1, rep: inner };
        break;
      }
      if (!Number.isFinite(v)) continue;
      hit = { start, end: close + 1, rep: String(v) };
      break;
    }
    if (!hit) break;
    s = s.slice(0, hit.start) + hit.rep + s.slice(hit.end);
  }
  return s;
}

function partFormula(p, { actor, d, item, spellLevel, castLevel }) {
  const rv = v => resolveFormulaVars(v, actor, d, item, castLevel);
  if (p.custom?.enabled && p.custom.formula) return rv(p.custom.formula);
  let n = num(p.number);
  if (!n || !p.denomination) return rv(p.bonus) || "0";
  if (item.type === "spell" && spellLevel === 0) n *= 1 + (d.level >= 5) + (d.level >= 11) + (d.level >= 17);
  if (item.type === "spell" && castLevel > spellLevel && p.scaling?.number) {
    const steps = p.scaling.mode === "half" ? Math.floor((castLevel - spellLevel) / 2) : castLevel - spellLevel;
    n += num(p.scaling.number) * steps;
  }
  let f = `${n}d${p.denomination}`;
  const b = rv(p.bonus);
  if (b && b !== "0") f += (/^[+-]/.test(b) ? "" : "+") + b;
  return f;
}

const DMG_FR = { acid: "acide", bludgeoning: "contondant", cold: "froid", fire: "feu", force: "force", lightning: "foudre",
  necrotic: "nécrotique", piercing: "perforant", poison: "poison", psychic: "psychique", radiant: "radiant",
  slashing: "tranchant", thunder: "tonnerre", healing: "soins", temphp: "PV temporaires" };
const damageLabel = type => message(type === "temphp" ? "temporary HP" : type === "healing" ? "healing" : type, DMG_FR[type] || type);

/** Activité ciblée sur soi (portée « soi » ou cible « soi »), en tenant compte de l'héritage de l'objet. */
export function isSelfActivity(act, item) {
  const range = act?.range?.override || act?.range?.units ? act.range : item?.system?.range;
  const affects = act?.target?.override || act?.target?.affects?.type ? act.target?.affects : item?.system?.target?.affects;
  return range?.units === "self" || affects?.type === "self";
}

/**
 * Cibles de consommation d'une activité (dnd5e 4+) : itemUses, activityUses, spellSlots, material, attribute.
 * Coût = formule `value` (négative : restaure), augmenté du scaling (montée en puissance) si autorisé.
 * Tout est vérifié avant écriture : une erreur interrompt l'utilisation sans rien modifier.
 */
function consumeTargets(out, { actor, item, act, d, slotLevel, spellLevel, castLevel }) {
  const rd = actorRollData(actor);
  rd.item = { ...(item.system || {}), level: spellLevel ?? undefined };
  const targets = act?.consumption?.targets || [];
  const scalingAllowed = item.type === "spell" || !!act?.consumption?.scaling?.allowed;
  // Montée en puissance : sort lancé plus haut, ou activité qui dépense un emplacement d'un niveau choisi.
  const slotTarget = targets.find(t => t.type === "spellSlots" && /^\d+$/.test(String(t.target ?? "")));
  const baseSlot = slotTarget ? Math.max(1, num(slotTarget.target)) : null;
  let steps = 0;
  if (item.type === "spell") steps = Math.max(0, (castLevel ?? 0) - (spellLevel ?? 0));
  else if (scalingAllowed && baseSlot && num(slotLevel) > baseSlot) steps = num(slotLevel) - baseSlot;
  const scaleMax = act?.consumption?.scaling?.max ? evaluateRollDataFormula(act.consumption.scaling.max, rd) : NaN;
  if (item.type !== "spell" && Number.isFinite(scaleMax)) steps = Math.min(steps, Math.max(0, scaleMax));
  const costOf = t => {
    const raw = t.value === undefined || t.value === null || String(t.value).trim() === "" ? "1" : t.value;
    let cost = evaluateRollDataFormula(raw, rd);
    if (!Number.isFinite(cost)) {
      const f = toRollFormula(String(raw).replace(/@([a-z.0-9_-]+)/gi, m => String(evaluateRollDataFormula(m, rd))));
      cost = rollFormula(f, { flavor: `${item.name} — ${message("consumption", "consommation")}` }).total;
    }
    if (steps && scalingAllowed && t.scaling?.mode === "amount") {
      const per = t.scaling.formula ? evaluateRollDataFormula(t.scaling.formula, rd) : 1;
      const extra = steps * (Number.isFinite(per) ? per : 0);
      cost = t.scaling.formula ? cost + extra : cost < 0 ? cost - extra : cost + extra;
    }
    return Math.trunc(cost);
  };
  const pending = new Map();   // _id -> mise à jour d'un autre objet de l'acteur
  const updateFor = it => it === item ? out.itemUpdate : (pending.get(it._id) ?? pending.set(it._id, { _id: it._id }).get(it._id));
  const findItem = ref => {
    const it = (actor.items || []).find(i => i._id === ref || String(ref).endsWith(`.Item.${i._id}`)
      || (i.system?.identifier && i.system.identifier === ref));
    return it && it._id === item._id ? item : it;   // `actor` est une copie avec effets : garder l'objet utilisé
  };
  const fmt = st => `${st.value}/${st.max}`;
  let selfUses = false;

  const applyUses = (owner, uses, path, label, cost, upd) => {
    const st = usesState(uses, rd);
    if (!st) return false;
    const spent = upd[path] ?? st.spent;
    const left = st.max - spent;
    if (cost > 0 && left < cost) throw new Error(cost === 1 || left <= 0
      ? message(`${label} has no uses remaining.`, `${label} n'a plus d'utilisation disponible.`)
      : message(`${label}: ${cost} uses required, ${left} remaining.`, `${label} : ${cost} utilisations requises, ${left} restante(s).`));
    // une valeur négative restaure : jamais au-delà du maximum (dépensé ≥ 0)
    const next = Math.min(Math.max(spent, st.max), Math.max(0, spent + cost));
    upd[path] = next;
    // l'objet utilisé lui-même : format historique « Utilisations : x/y »
    const own = owner === item && path === "system.uses.spent";
    const en = `Uses: ${st.max - next}/${st.max}${cost < 0 ? ` (${spent - next} regained)` : ""}`;
    const fr = `Utilisations : ${st.max - next}/${st.max}${cost < 0 ? ` (${spent - next} récupérée(s))` : ""}`;
    out.lignes.push(own ? message(en, fr) : message(`${label} — ${en}`, `${label} — ${fr}`));
    return { st, next };
  };
  const slotValue = key => out.actorUpdate[`system.spells.${key}.value`] ?? num(actor.system?.spells?.[key]?.value);

  for (const t of targets) {
    const cost = costOf(t);
    if (t.type === "itemUses") {
      const it = t.target ? findItem(t.target) : item;
      if (!it) { out.lignes.push(message(`Consumption target not found: ${t.target}`, `Cible de consommation introuvable : ${t.target}`)); continue; }
      const upd = updateFor(it);
      const r = applyUses(it, it.system?.uses, "system.uses.spent", it.name, cost, upd);
      if (r) {
        if (it === item) selfUses = true;
        if (cost > 0 && r.st.max - r.next <= 0 && it.system?.uses?.autoDestroy && it.type === "consumable") {
          if (num(it.system.quantity) > 1) { upd["system.quantity"] = num(it.system.quantity) - 1; upd["system.uses.spent"] = 0; }
          else if (it === item) out.deleteItem = true;
          else (out.deleteItems ??= []).push(it._id);
        }
      } else if (it.type === "consumable" && cost) {
        // consommable sans utilisations : la quantité sert de compteur
        const q = num(upd["system.quantity"] ?? it.system?.quantity);
        if (cost > 0 && q < cost) throw new Error(message(`${it.name}: not enough quantity (${q}).`, `${it.name} : quantité insuffisante (${q}).`));
        const nq = Math.max(0, q - cost);
        if (nq <= 0 && it === item) out.deleteItem = true; else upd["system.quantity"] = nq;
        if (it === item) selfUses = true;
        out.lignes.push(message(`${it.name} — quantity remaining: ${nq}`, `${it.name} — quantité restante : ${nq}`));
      }
    } else if (t.type === "activityUses") {
      applyUses(item, act.uses, `system.activities.${act._id}.uses.spent`, `${item.name} (${act.name || act.type})`, cost, out.itemUpdate);
    } else if (t.type === "spellSlots") {
      if (!cost) continue;
      const pact = String(t.target) === "pact";
      let level = pact ? null : Math.max(1, num(t.target) || 1);
      if (!pact) {
        if (scalingAllowed && t.scaling?.mode === "level") level = Math.min(9, level + steps);
        else if (num(slotLevel) > level && item.type !== "spell") level = Math.min(9, num(slotLevel));
      }
      const key = pact ? "pact" : `spell${level}`;
      const have = slotValue(key);
      if (cost > 0 && have < cost) throw new Error(message(
        `No ${pact ? "pact" : `level ${level}`} spell slot available (${key}: ${have}). Specify another slot_level or consume=false.`,
        `Plus d'emplacement ${pact ? "de pacte" : `de niveau ${level}`} disponible (${key} : ${have}). Précise un autre slot_level ou consume=false.`));
      const max = slotMax(actor)[key] ?? have;
      const next = cost > 0 ? have - cost : Math.min(Math.max(max, have), have - cost);
      out.actorUpdate[`system.spells.${key}.value`] = next;
      out.lignes.push(message(`${pact ? "Pact slot" : `Level ${level} slot`} ${cost > 0 ? "used" : "regained"} (${next} remaining)`,
        `Emplacement ${pact ? "de pacte" : `niv. ${level}`} ${cost > 0 ? "utilisé" : "récupéré"} (${next} restant(s))`));
    } else if (t.type === "material") {
      const it = t.target ? findItem(t.target) : null;
      if (!it) { out.lignes.push(message(`Material not found: ${t.target}`, `Composante introuvable : ${t.target}`)); continue; }
      const upd = updateFor(it);
      const q = num(upd["system.quantity"] ?? it.system?.quantity);
      if (cost > 0 && q < cost) throw new Error(message(`${it.name}: not enough quantity (${q}).`, `${it.name} : quantité insuffisante (${q}).`));
      upd["system.quantity"] = Math.max(0, q - cost);
      out.lignes.push(message(`${it.name} — quantity remaining: ${upd["system.quantity"]}`, `${it.name} — quantité restante : ${upd["system.quantity"]}`));
    } else if (t.type === "attribute" && t.target) {
      const path = `system.${String(t.target).replace(/^system\./, "")}`;
      if (!/^system\.[\w.-]+$/.test(path)) continue;
      const cur = num(out.actorUpdate[path] ?? getP(actor, path));
      if (cost > 0 && cur < cost) throw new Error(message(`Not enough ${t.target} (${cur}).`, `${t.target} insuffisant (${cur}).`));
      out.actorUpdate[path] = cur - cost;
      out.lignes.push(`${t.target} : ${cur} → ${cur - cost}`);
    } else if (t.type) out.lignes.push(message(`Consumption "${t.type}" not handled: adjust it manually.`, `Consommation « ${t.type} » non gérée : à ajuster à la main.`));
  }
  if (pending.size) out.extraItemUpdates = [...pending.values()].filter(u => Object.keys(u).length > 1);

  // objet consommable sans cible de consommation sur lui-même : une utilisation, sinon une unité
  if (!selfUses && item.type === "consumable" && !targets.some(t => t.type === "itemUses" && !t.target)) {
    const st = usesState(item.system?.uses, rd);
    if (st && st.max > 0) {
      const r = applyUses(item, item.system.uses, "system.uses.spent", item.name, 1, out.itemUpdate);
      if (r && r.st.max - r.next <= 0 && item.system.uses.autoDestroy) {
        if (num(item.system.quantity) > 1) { out.itemUpdate["system.quantity"] = num(item.system.quantity) - 1; out.itemUpdate["system.uses.spent"] = 0; }
        else out.deleteItem = true;
      }
    } else if (num(item.system.quantity) > 0) {
      const q = num(item.system.quantity) - 1;
      if (q <= 0) out.deleteItem = true; else out.itemUpdate["system.quantity"] = q;
      out.lignes.push(message(`Quantity remaining: ${q}`, `Quantité restante : ${q}`));
    }
  }
}

/** Prépare l'utilisation : jets + mises à jour de consommation. Ne touche pas Foundry. */
export function useItem(rawActor, item, { activityId, slotLevel, advantage, disadvantage, consume = true, versatile }) {
  const actor = withEffects(rawActor);
  const d = derive(actor);
  const acts = Object.values(item.system?.activities || {}).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const act = activityId ? acts.find(a => a._id === activityId || (a.name || "").toLowerCase() === String(activityId).toLowerCase()) : acts[0];
  const spellLevel = item.type === "spell" ? num(item.system.level) : null;
  const castLevel = item.type === "spell" ? Math.max(num(slotLevel) || spellLevel, spellLevel) : null;
  const out = { lignes: [], rolls: [], actorUpdate: {}, itemUpdate: {}, deleteItem: false, crit: false };

  // --- consommation ---
  if (consume) {
    if (item.type === "spell" && spellLevel > 0 && (act?.consumption?.spellSlot ?? true) && !["innate", "atwill", "ritual"].includes(item.system.method || item.system.preparation?.mode)) {
      const method = item.system.method || item.system.preparation?.mode;
      const key = method === "pact" ? "pact" : `spell${castLevel}`;
      if (method === "pact") { const pl = slotMax(actor).pactLevel || castLevel; if (castLevel < pl) out.lignes.push(message(`Cast using a level ${pl} pact slot`, `Lancé au niveau de pacte ${pl}`)); }
      const slot = actor.system.spells?.[key];
      if (!slot || num(slot.value) <= 0) throw new Error(message(`No level ${castLevel} spell slot available (${key}: ${slot?.value ?? 0}). Specify another slot_level or consume=false.`, `Plus d'emplacement de niveau ${castLevel} disponible (${key} : ${slot?.value ?? 0}). Précise un autre slot_level ou consume=false.`));
      out.actorUpdate[`system.spells.${key}.value`] = num(slot.value) - 1;
      out.lignes.push(message(`${method === "pact" ? "Pact slot" : "Level " + castLevel + " slot"} used (${num(slot.value) - 1} remaining)`, `Emplacement ${method === "pact" ? "de pacte" : "niv. " + castLevel} utilisé (${num(slot.value) - 1} restant(s))`));
    }
    consumeTargets(out, { actor, item, act, d, slotLevel, spellLevel, castLevel });
  }

  if (!act) { out.lignes.push(message("(No activity: nothing to execute)", "(Aucune activité : rien à lancer)")); return out; }
  out.activity = { _id: act._id, type: act.type, effects: (act.effects || []).map(e => e._id).filter(Boolean), self: isSelfActivity(act, item) };
  const ctx = { actor, d, item, spellLevel, castLevel };

  // --- attaque ---
  const weaponClassified = act.type === "attack"
    && (act.attack?.type?.classification === "weapon" || act.attack?.classification === "weapon");
  const weapon = weaponClassified ? mainWeapon(actor, act.attack?.type?.value) : null;
  if (act.type === "attack") {
    // classification « weapon » (dnd5e 5/6 : True Strike, Shillelagh, Booming Blade…) : jet et dégâts de l'arme
    let bonus;
    if (weaponClassified) {
      const ab = act.attack?.ability && act.attack.ability !== "none" ? act.attack.ability : (weapon ? weaponAbility(weapon, d) : (d.scAbility || "dex"));
      const prof = weapon ? weapon.system?.proficient !== 0 : true;
      bonus = d.mods[ab] + (prof ? d.prof : 0) + num(act.attack?.bonus)
        + (weapon ? num(weapon.system?.magicalBonus) : 0)
        + evalBonus(actor.system.bonuses?.[(act.attack?.type?.value === "ranged" ? "r" : "m") + "wak"]?.attack, actor);
      if (weapon) out.lignes.push(message(`Weapon: ${weapon.name}${num(weapon.system?.magicalBonus) ? ` (+${weapon.system.magicalBonus})` : ""}`, `Arme : ${weapon.name}${num(weapon.system?.magicalBonus) ? ` (+${weapon.system.magicalBonus})` : ""}`));
    } else if (item.type === "spell") bonus = d.prof + d.scMod + evalBonus(actor.system.bonuses?.[(act.attack?.type?.value === "melee" ? "m" : "r") + "sak"]?.attack, actor);
    else {
      const ab = act.attack?.ability && act.attack.ability !== "none" ? act.attack.ability : weaponAbility(item, d);
      const proficient = item.system?.proficient !== 0;
      bonus = d.mods[ab] + (proficient ? d.prof : 0) + num(item.system?.magicalBonus) + num(item.system?.attack?.bonus) + num(act.attack?.bonus)
        + evalBonus(actor.system.bonuses?.[(act.attack?.type?.value === "ranged" ? "r" : "m") + "wak"]?.attack, actor);
    }
    const dice = advantage && !disadvantage ? "2d20kh1" : disadvantage && !advantage ? "2d20kl1" : "1d20";
    const r = rollFormula(`${dice}${sign(bonus)}`, { flavor: `${item.name} — ${message("attack", "attaque")}` });
    const nat = r.roll.terms[0].results.filter(x => x.active)[0].result;
    out.crit = nat >= num(act.attack?.critical?.threshold || 20);
    out.attack = { total: r.total, nat, crit: out.crit, arme: weapon?.name || null };
    out.rolls.push(r);
    out.lignes.push(message(`Attack: ${r.total} (d20=${nat}${sign(bonus)})${out.crit ? " — CRITICAL HIT!" : nat === 1 ? " — critical miss" : ""}`, `Attaque : ${r.total} (d20=${nat}${sign(bonus)})${out.crit ? " — CRITIQUE !" : nat === 1 ? " — échec critique" : ""}`));
  }

  // --- sauvegarde ---
  if (act.type === "save") {
    const dc = act.save?.dc?.calculation === "spellcasting" || (!act.save?.dc?.formula && item.type === "spell") ? d.spellDC
      : act.save?.dc?.calculation && ABIL[act.save.dc.calculation] ? 8 + d.prof + d.mods[act.save.dc.calculation]
      : num(resolveFormulaVars(act.save?.dc?.formula, actor, d, item)) || d.spellDC;
    out.save = { abilities: toList(act.save?.ability), dc, onSave: act.damage?.onSave || "none" };
    out.lignes.push(message(`Saving throw ${toList(act.save?.ability).map(a => ABIL_EN[a] || a).join("/")} DC ${dc}${act.damage?.onSave === "half" ? " (half damage on a successful save)" : ""}`, `Jet de sauvegarde de ${toList(act.save?.ability).map(a => ABIL[a] || a).join("/")} DD ${dc}${act.damage?.onSave === "half" ? " (moitié des dégâts si réussi)" : ""}`));
  }

  // --- dégâts ---
  const parts = [...(act.damage?.parts || [])];
  if (act.damage?.includeBase) {
    // arme (dnd5e 5/6 : True Strike, Booming Blade) ou base de l'objet (arme/objet avec dégâts propres)
    const holder = weapon || (item.system?.damage?.base ? item : null);
    if (holder) {
      const base = { ...holder.system.damage.base };
      if (holder === item && versatile && item.system.damage.versatile?.denomination) Object.assign(base, item.system.damage.versatile, { number: item.system.damage.versatile.number || base.number });
      const ab = weaponAbility(holder, d);
      const extra = (holder.type === "spell" ? 0 : d.mods[ab]) + num(holder.system?.magicalBonus);
      parts.unshift({ ...base, bonus: [base.bonus, extra ? String(extra) : ""].filter(Boolean).join("+") });
    }
  }
  if (weapon && !parts.length) {
    const base = { ...weapon.system.damage.base };
    const ab = weaponAbility(weapon, d);
    const extra = d.mods[ab] + num(weapon.system?.magicalBonus);
    parts.push({ ...base, bonus: [base.bonus, extra ? String(extra) : ""].filter(Boolean).join("+") });
  }
  for (const p of parts) {
    let f = toRollFormula(partFormula(p, ctx));
    f = toRollFormula(f.replace(/\[[^\]]*\]/g, ""));
    if (out.crit) f = f.replace(/(\d+)d(\d+)/g, (_, n, fa) => `${2 * n}d${fa}`);
    if (f === "0") continue;
    const types = (p.types || []).map(damageLabel).join("/");
    const r = rollFormula(f, { flavor: `${item.name} — ${message("damage", "dégâts")} ${types}` });
    out.rolls.push(r);
    (out.damage ??= []).push({ total: r.total, types: p.types || [], formula: r.formula });
    out.lignes.push(message(`Damage: ${r.total} ${types} (${r.formula})`, `Dégâts : ${r.total} ${types} (${r.formula})`));
  }

  // --- soins ---
  if (act.type === "heal" && act.healing) {
    const f = toRollFormula(partFormula(act.healing, ctx));
    const healingType = act.healing.types?.[0];
    const r = rollFormula(f, { flavor: `${item.name} — ${healingType && DMG_FR[healingType] ? damageLabel(healingType) : message("healing", "soins")}` });
    out.rolls.push(r);
    out.healing = { total: r.total, temp: (act.healing.types || []).includes("temphp"), formula: r.formula };
    out.lignes.push(message(`Healing: ${r.total} (${r.formula})`, `Soins : ${r.total} (${r.formula})`));
  }

  // --- jet libre (activité utility avec formule) ---
  if (act.type === "utility" && act.roll?.formula) {
    const f = toRollFormula(resolveFormulaVars(act.roll.formula, actor, d, item));
    const r = rollFormula(f, { flavor: `${item.name} — ${act.roll.name || message("roll", "jet")}` });
    out.rolls.push(r);
    out.lignes.push(`${act.roll.name || message("Roll", "Jet")} : ${r.total} (${r.formula})`);
  }
  if (act.duration?.concentration) out.lignes.push("⚠ Concentration");
  return out;
}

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
