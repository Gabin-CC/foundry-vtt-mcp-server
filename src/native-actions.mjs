// MCP side of the native game actions (the actions run in native-client/actions.mjs):
// - strict argument validation, before any worker starts;
// - target resolution with the player targeting and visibility rules of targets.mjs (#156);
// - recovery snapshots before rest writes, application proposals bound to their creator, output shaping.
// No game rule is computed here: every number comes from dnd5e in the headless client.
import crypto from "node:crypto";
import { mutationNeedsReconciliation } from "./mutation-outcome.mjs";
import { nativeOperation, assertNativeEnabled } from "./native-advancement.mjs";
import { message } from "./i18n.mjs";
import { ABIL, SKILLS, SKILLS_EN } from "./dnd5e.mjs";

const ID = /^[A-Za-z0-9]{16}$/;
// Legacy chat modes of the MCP → Foundry v14 message modes (CONFIG.ChatMessage.modes).
export const MESSAGE_MODES = Object.freeze({ public: "public", mj: "gm", aveugle: "blind", prive: "self" });
const KEY = /^[a-z][a-z0-9_-]{0,39}$/i;
const PROPOSAL_TTL = 60 * 60 * 1000;
const proposals = new Map();
// Never serialize the authentication cookie in a proposal or its output.
const sessionBinding = session => crypto.createHash("sha256").update(String(session.session ?? "")).digest("hex");
const proposalRole = session => session.user?.role == null ? null : Number(session.user.role);
const uncertainResult = mutationNeedsReconciliation;
function proposalBelongsTo(stored, session) {
  return stored?.owner === session.userId && (stored.world ?? null) === (session.world?.id ?? null) &&
    stored.sessionBinding === sessionBinding(session) && stored.role === proposalRole(session);
}

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
function only(args, allowed, label) {
  const extra = Object.keys(args).filter(k => !allowed.includes(k));
  if (extra.length) throw new Error(`Unsupported option for the native ${label}: ${extra.join(", ")}`);
}
function boolean(args, ...keys) {
  for (const key of keys) if (args[key] !== undefined && typeof args[key] !== "boolean") throw new Error(`${key} must be a boolean`);
}
function mode(value) {
  if (value === undefined) return "public";
  if (!Object.hasOwn(MESSAGE_MODES, value)) throw new Error(`mode must be one of ${Object.keys(MESSAGE_MODES).join(", ")}`);
  return MESSAGE_MODES[value];
}
function text(value, key, max) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`${key} must be a non-empty string (at most ${max} characters)`);
  return value.trim();
}

/** Dice formula limits of the MCP (input bounds, not rules): Foundry parses and rolls the formula. */
export function checkFormula(formula) {
  if (typeof formula !== "string" || !formula.trim() || formula.length > 500) throw new Error("formula must be a dice formula of at most 500 characters");
  if (!/^[\w@.+\-*/%(),[\]{} <>=!]+$/.test(formula)) throw new Error("formula contains characters Foundry dice formulas do not use");
  if (/(\)|@[\w.-]+)\s*d\s*\d/i.test(formula)) throw new Error("formula: dice counts must be written as numbers");
  for (const [, count, faces] of formula.matchAll(/(\d*)\s*d\s*(\d+)/gi)) {
    if (Number(count || 1) > 100 || Number(faces) > 1000 || Number(faces) < 1) throw new Error("formula: at most 100 dice of at most 1000 faces per term");
  }
  return formula.trim();
}

export function validateNativeRoll(a) {
  only(a, ["formula", "flavor", "actor", "mode"], "roll");
  return { action: "roll", formula: checkFormula(a.formula), flavor: text(a.flavor, "flavor", 200), mode: mode(a.mode) };
}

export function validateNativeCheck(a) {
  only(a, ["actor", "kind", "key", "ability", "advantage", "disadvantage", "mode"], "check");
  if (!["ability", "save", "skill", "tool", "initiative"].includes(a.kind)) throw new Error("kind must be ability, save, skill, tool or initiative");
  if (a.kind === "initiative" ? a.key !== undefined : typeof a.key !== "string" || !KEY.test(a.key)) {
    throw new Error(a.kind === "initiative" ? "initiative takes no key" : "key must be a dnd5e ability, skill or tool key");
  }
  if (a.ability !== undefined && (!["skill", "tool"].includes(a.kind) || typeof a.ability !== "string" || !KEY.test(a.ability))) {
    throw new Error("ability only overrides the ability of a skill or tool check");
  }
  boolean(a, "advantage", "disadvantage");
  return { action: "check", test: a.kind, ...(a.key !== undefined ? { key: a.key } : {}), ...(a.ability ? { ability: a.ability } : {}),
    advantage: a.advantage === true, disadvantage: a.disadvantage === true, mode: mode(a.mode) };
}

export function validateNativeRest(a) {
  only(a, ["actor", "type", "hit_dice", "apply", "mode"], "rest");
  const type = { long: "long", court: "short" }[a.type];
  if (!type) throw new Error("type must be long or court");
  if (a.hit_dice !== undefined) {
    if (type !== "short") throw new Error("Hit Point Dice can be spent only during a Short Rest.");
    if (!Array.isArray(a.hit_dice) || !a.hit_dice.length || a.hit_dice.length > 20 || a.hit_dice.some(id => typeof id !== "string" || !ID.test(id))) {
      throw new Error("hit_dice must list 1 to 20 owned class IDs");
    }
  }
  boolean(a, "apply");
  if (a.apply === false && a.hit_dice !== undefined) throw new Error("dnd5e applies each Hit Point Die when it is rolled: preview the rest without hit_dice.");
  return { action: "rest", type, hitDice: a.hit_dice ?? [], apply: a.apply !== false, mode: mode(a.mode) };
}

export function validateNativeUse(a) {
  only(a, ["actor", "item", "activity", "cast_activity", "enchantment_profile", "enchantment_item", "order_size", "order_quote", "transform_profile", "slot_level", "slot", "advantage", "disadvantage", "versatile", "consume", "targets", "mode"], "use_item");
  boolean(a, "advantage", "disadvantage", "versatile", "consume");
  if (a.slot_level !== undefined && (!Number.isInteger(a.slot_level) || a.slot_level < 1 || a.slot_level > 9)) throw new Error("slot_level must be an integer from 1 to 9");
  if (a.slot !== undefined && (typeof a.slot !== "string" || !/^[a-z]+\d?$/.test(a.slot) || a.slot.length > 20)) throw new Error("slot must be a dnd5e spell slot key (spell1…spell9, pact)");
  if (a.slot !== undefined && a.slot_level !== undefined) throw new Error("Give slot_level or slot, not both");
  if (a.activity !== undefined) text(a.activity, "activity", 100);
  if (a.cast_activity !== undefined) text(a.cast_activity, "cast_activity", 100);
  for (const key of ["enchantment_profile","enchantment_item","order_size","transform_profile"]) if (a[key] !== undefined) text(a[key],key,100);
  if (a.order_quote!==undefined && (!a.order_quote || typeof a.order_quote!=="object" || Array.isArray(a.order_quote) || Object.keys(a.order_quote).length!==2 || !["days","gold"].every(k=>Number.isSafeInteger(a.order_quote[k]) && a.order_quote[k]>=0))) throw new Error("order_quote must confirm native days and gold");
  if (a.targets !== undefined && (!Array.isArray(a.targets) || a.targets.length > 20 || a.targets.some(t => typeof t !== "string" || !t.trim() || t.length > 200))) {
    throw new Error("targets must list at most 20 token or actor references");
  }
  return { action: "use", activityRef: a.activity, ...(a.cast_activity !== undefined ? { castActivityRef: a.cast_activity } : {}), ...(a.enchantment_profile !== undefined ? {enchantmentProfile:a.enchantment_profile} : {}), ...(a.enchantment_item !== undefined ? {enchantmentItem:a.enchantment_item} : {}), ...(a.order_size!==undefined ? {orderSize:a.order_size}:{}), ...(a.order_quote!==undefined ? {orderQuote:a.order_quote}:{}), ...(a.transform_profile!==undefined ? {transformProfile:a.transform_profile}:{}), ...(a.slot ? { slot: a.slot } : {}), ...(a.slot_level ? { slotLevel: a.slot_level } : {}),
    consume: a.consume !== false, advantage: a.advantage === true, disadvantage: a.disadvantage === true, versatile: a.versatile === true,
    mode: mode(a.mode) };
}

export function validateNativeApply(a) {
  only(a, ["proposal", "targets", "overrides", "manual", "force"], "apply_damage");
  boolean(a, "force");
  if (a.proposal !== undefined && (typeof a.proposal !== "string" || !/^n[0-9a-f]{10}$/.test(a.proposal))) throw new Error("proposal must be a native proposal ID from use_item");
  if (a.targets !== undefined && (!a.proposal || !Array.isArray(a.targets) || !a.targets.length || a.targets.some(t => typeof t !== "string" || !t.trim()))) {
    throw new Error("targets selects proposal targets by UUID or name");
  }
  if (a.overrides !== undefined) {
    if (!a.proposal || !Array.isArray(a.overrides) || a.overrides.length > 20) throw new Error("overrides adjust targets of a proposal");
    for (const o of a.overrides) {
      if (!isObject(o) || typeof o.target !== "string" || !o.target.trim()) throw new Error("Each override needs a target");
      const extra = Object.keys(o).filter(k => !["target", "multiplier", "effects"].includes(k));
      if (extra.length) throw new Error(`Native overrides only set the damage tray's multiplier and effects (use manual for other values): ${extra.join(", ")}`);
      if (o.multiplier !== undefined && (typeof o.multiplier !== "number" || !Number.isFinite(o.multiplier) || o.multiplier < 0 || o.multiplier > 4)) {
        throw new Error("multiplier must be a number from 0 to 4");
      }
      boolean(o, "effects");
    }
  }
  const manual = a.manual ?? [];
  if (!Array.isArray(manual) || manual.length > 20) throw new Error("manual must list at most 20 entries");
  for (const m of manual) {
    if (!isObject(m) || typeof m.target !== "string" || !m.target.trim()) throw new Error("Each manual entry needs a target");
    const extra = Object.keys(m).filter(k => !["target", "damage", "healing", "temp", "damage_type"].includes(k));
    if (extra.length) throw new Error(`Unsupported manual field: ${extra.join(", ")}`);
    const values = ["damage", "healing", "temp"].filter(k => m[k] !== undefined);
    if (!values.length || values.some(k => !Number.isInteger(m[k]) || m[k] < 0 || m[k] > 10000) || values.every(k => m[k] === 0)) {
      throw new Error("A manual entry gives damage, healing or temp as non-negative integers");
    }
    if (m.damage_type !== undefined && (typeof m.damage_type !== "string" || !KEY.test(m.damage_type) || m.damage === undefined)) {
      throw new Error("damage_type is the dnd5e damage type of manual damage");
    }
  }
  if (!a.proposal && !manual.length) throw new Error("Nothing to apply: give a native proposal from use_item or manual values");
  return { proposal: a.proposal, targets: a.targets, overrides: a.overrides ?? [], manual, force: a.force === true };
}

/** edit_actor: item IDs mapped to the requested state; dnd5e's own documents are updated in the worker. */
export function validateNativeEdit(a) {
  only(a, ["actor", "equipment", "attunement", "prepared_spells", "quantities", "apply"], "edit_actor");
  boolean(a, "apply");
  const map = (key, check, what) => {
    const value = a[key] ?? {};
    if (!isObject(value) || Object.keys(value).length > 50) throw new Error(`${key} must map at most 50 owned item IDs to ${what}`);
    for (const [id, v] of Object.entries(value)) {
      if (!ID.test(id)) throw new Error(`${key}: ${id} is not an item ID`);
      if (!check(v)) throw new Error(`${key}.${id} must be ${what}`);
    }
    return value;
  };
  const equipment = map("equipment", v => typeof v === "boolean", "a boolean");
  const attunement = map("attunement", v => typeof v === "boolean", "a boolean");
  const prepared = map("prepared_spells", v => typeof v === "boolean", "a boolean");
  const quantities = map("quantities", v => Number.isInteger(v) && v >= 1 && v <= 100000, "an integer from 1 to 100000");
  if (![equipment, attunement, prepared, quantities].some(m => Object.keys(m).length)) throw new Error("Nothing to edit: give equipment, attunement, prepared_spells or quantities");
  return { action: "edit", equipment, attunement, prepared, quantities, apply: a.apply === true };
}

export function validateNativeSheet(a) {
  only(a, ["actor"], "actor_sheet");
  return { action: "sheet" };
}

/* -------------------------------------------- */

export async function nativeRoll(session, a, actor) {
  return nativeOperation(session, { ...validateNativeRoll(a), actorId: actor?._id });
}

export async function nativeCheck(session, a, actor) {
  return nativeOperation(session, { ...validateNativeCheck(a), actorId: actor._id });
}

export async function nativeRest(session, a, actor) {
  return nativeOperation(session, { ...validateNativeRest(a), actorId: actor._id });
}

/** Rest arguments and service checks before the recovery snapshot is taken. */
export function prepareNativeRest(session, a) {
  const request = validateNativeRest(a);
  assertNativeEnabled(session);
  return request;
}

/**
 * Activity use. Targets are resolved here with the caller's targeting rules (#156: a player targets visible tokens of
 * the active or combat scene, or actors they observe); the worker re-checks hidden tokens. The application proposal
 * stays server-side, bound to its creator, for one hour.
 */
export async function nativeUse(session, a, actor, item, resolveTarget) {
  const request = validateNativeUse(a);
  assertNativeEnabled(session);
  const targets = [];
  for (const ref of a.targets ?? []) {
    const t = await resolveTarget(ref);
    targets.push({ uuid: t.uuid, label: t.label });
  }
  const result = await nativeOperation(session, { ...request, actorId: actor._id, itemId: item._id, targets });
  const { proposal, ...rest } = result;
  if (!proposal?.entries?.length || uncertainResult(result)) return rest;
  const id = `n${crypto.randomBytes(5).toString("hex")}`;
  const now = Date.now();
  for (const [key, p] of proposals) if (now - p.at > PROPOSAL_TTL) proposals.delete(key);
  proposals.set(id, { ...proposal, owner: session.userId, world: session.world?.id ?? null,
    sessionBinding: sessionBinding(session), role: proposalRole(session), at: now });
  return { ...rest, proposal: id,
    validation: proposal.self
      ? message(`Self effects not applied yet: apply_damage {proposal: "${id}"} applies them.`,
        `Effets sur soi pas encore appliqués : apply_damage {proposal: "${id}"} les applique.`)
      : message(`Nothing has been applied to targets yet: apply_damage {proposal: "${id}"} (targets for a subset, overrides for the multiplier or effects).`,
        `Rien n'est encore appliqué aux cibles : apply_damage {proposal: "${id}"} (targets pour un sous-ensemble, overrides pour le multiplicateur ou les effets).`) };
}

const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Apply a native proposal (dnd5e's damage and effect trays) and/or manual values (Actor5e#applyDamage). */
export async function nativeApplyDamage(session, a, resolveTarget) {
  const request = validateNativeApply(a);
  assertNativeEnabled(session);
  let stored = null, entries = [];
  if (request.proposal) {
    stored = proposals.get(request.proposal);
    if (!proposalBelongsTo(stored, session) || Date.now() - stored.at > PROPOSAL_TTL) {
      throw new Error(message("Unknown or expired native proposal (1 hour): run use_item with targets again",
        "Proposition native inconnue ou expirée (1 h) : relancer use_item avec targets"));
    }
    if (stored.uncertain || stored.inFlight) throw new Error("Proposal outcome uncertain or in flight; inspect Foundry. This proposal cannot be replayed, even with force.");
    if (stored.applied && !request.force) throw new Error(message("Proposal already applied (use force=true to apply again)", "Proposition déjà appliquée (force=true pour recommencer)"));
    entries = stored.entries.map(e => ({ ...e }));
    if (request.targets) entries = entries.filter(e => request.targets.some(t => t === e.uuid || norm(t) === norm(e.target)));
    for (const o of request.overrides) {
      const entry = entries.find(e => e.uuid === o.target) ?? entries.find(e => norm(e.target) === norm(o.target));
      if (!entry) throw new Error(message(`Unknown override target: ${o.target}`, `Cible de correction inconnue : ${o.target}`));
      if (o.multiplier !== undefined) { entry.multiplier = o.multiplier; entry.damage = o.multiplier > 0 && Boolean(stored.damage); }
      if (o.effects !== undefined) entry.effects = o.effects;
    }
    if (!entries.length && !request.manual.length) throw new Error(message("No proposal target matches", "Aucune cible de la proposition ne correspond"));
  }
  // Proposal targets are historical references, not an authorization grant.
  // Resolve each exact UUID again using the caller's current targeting policy.
  for (const entry of entries) {
    const current = await resolveTarget(entry.uuid);
    if (current?.uuid !== entry.uuid) throw new Error("Proposal target unavailable or changed; no write started.");
    entry.target = current.label;
  }
  const manual = [];
  for (const m of request.manual) {
    const t = await resolveTarget(m.target);
    manual.push({ ...m, uuid: t.uuid, target: t.label });
  }
  if (stored) {
    // Recheck after asynchronous target resolution, also for internal/direct callers.
    if (!proposalBelongsTo(stored, session) || Date.now() - stored.at > PROPOSAL_TTL || stored.uncertain || stored.inFlight || (stored.applied && !request.force))
      throw new Error("Proposal already applied, uncertain or in flight; no write started.");
    stored.inFlight = true;
  }
  try {
    const result = await nativeOperation(session, { action: "damage", usage: stored?.usage ?? null, damage: stored?.damage ?? null,
      entries, manual, mode: "public" });
    if (stored) {
      if (uncertainResult(result)) stored.uncertain = true;
      else stored.applied = true;
    }
    return result;
  } catch (error) {
    if (stored && error.outcome !== "not_started") stored.uncertain = true;
    throw error;
  } finally { if (stored) stored.inFlight = false; }
}

/* -------------------------------------------- */
/*  Read model: dnd5e's prepared data in the actor_sheet shape            */
/* -------------------------------------------- */

const sign = n => (typeof n === "number" ? (n >= 0 ? `+${n}` : `${n}`) : n);
// actor_sheet keys abilities by their French abbreviations in every locale (stable response contract).
const abilityLabel = (k, raw) => ABIL[k] ?? raw?.label ?? k;
const usesLabel = x => {
  const parts = [];
  if (x.uses) parts.push(`${x.uses.value}/${x.uses.max}`);
  for (const u of x.activity_uses ?? []) parts.push(`${u.name} ${u.value}/${u.max}`);
  return parts.length ? ` [${parts.join(", ")}]` : "";
};

export function formatNativeSheet(s) {
  const abilities = s.abilities ?? {};
  const skills = s.skills ?? {};
  const units = s.movement?.units ?? "";
  const MOVES = { walk: ["walk", "marche"], fly: ["fly", "vol"], swim: ["swim", "nage"], climb: ["climb", "escalade"], burrow: ["burrow", "creusement"] };
  const speeds = Object.entries(MOVES).filter(([k]) => s.movement?.[k] > 0).map(([k, [en, fr]]) => `${message(en, fr)} ${s.movement[k]} ${units}`.trim());
  if (s.movement?.hover) speeds.push(message("hover", "vol stationnaire"));
  const senses = Object.entries(s.senses ?? {}).filter(([k, v]) => typeof v === "number" && v > 0 && k !== "units")
    .map(([k, v]) => `${k} ${v} ${s.senses.units ?? ""}`.trim());
  if (s.senses?.special) senses.push(s.senses.special);
  const byLevel = {};
  for (const sp of s.spells ?? []) (byLevel[sp.level] ??= []).push(`${sp.name}${usesLabel(sp)}`);
  const wp = s.weapon_proficiencies;
  const weapons = wp ? [...wp.value, ...String(wp.custom || "").split(";").map(x => x.trim()).filter(Boolean)] : [];
  return {
    _id: s.id, nom: s.name, type: s.type, engine: "native",
    classes: s.classes.map(c => `${c.name} ${c.levels}`).join(" / ") || null,
    niveau: s.level ?? s.cr, bonus_maitrise: s.prof,
    pv: s.hp ? { actuels: s.hp.value, max: s.hp.max, temp: s.hp.temp, ...(s.hp.tempmax ? { max_temporaire: s.hp.tempmax } : {}) } : null,
    pv_max_source: "dnd5e",
    ca: s.ac?.value ?? null, ca_calcul: s.ac?.label ?? s.ac?.calc ?? null,
    caracs: Object.fromEntries(Object.entries(abilities).map(([k, v]) => [abilityLabel(k, v),
      `${v.value} (${sign(v.mod)})${v.save_proficient ? message(" ★save", " ★sauv") : ""}`])),
    sauvegardes: Object.fromEntries(Object.entries(abilities).map(([k, v]) => [abilityLabel(k, v), sign(v.save)])),
    initiative: sign(s.init?.total ?? null),
    perception_passive: skills.prc?.passive ?? null,
    competences_maitrisees: Object.entries(skills).filter(([, v]) => v.proficient > 0)
      .map(([k, v]) => `${message(SKILLS_EN[k], SKILLS[k]?.[1]) || v.label || k} ${sign(v.total)}${v.proficient >= 2 ? " (expertise)" : ""}`),
    competences: Object.fromEntries(Object.entries(skills).map(([k, v]) => [k, { total: v.total, passive: v.passive, ability: v.ability,
      ...(v.proficient ? { proficient: v.proficient } : {}) }])),
    incantation: s.spellcasting ? { carac: s.spellcasting.ability ? abilityLabel(s.spellcasting.ability) : null,
      attaque: sign(s.spellcasting.attack), dd: s.spellcasting.dc,
      ...(s.spellcasting.classes.length ? { classes: s.spellcasting.classes.map(c => ({ classe: c.class, carac: abilityLabel(c.ability),
        attaque: sign(c.attack), dd: c.dc, ...(c.prepared ? { prepares: `${c.prepared.value}/${c.prepared.max}` } : {}) })) } : {}) } : null,
    emplacements: Object.fromEntries((s.slots ?? []).map(slot => [slot.key === "pact"
      ? message(`pact (lvl. ${slot.level})`, `pacte (niv. ${slot.level})`) : message(`lvl. ${slot.level}`, `niv. ${slot.level}`), `${slot.value}/${slot.max}`])),
    sorts_par_niveau: byLevel,
    vitesse: speeds.join(", ") || null,
    sens: senses.join(", ") || null,
    maitrises_armes: wp ? (wp.mastery.length ? { armes: weapons, bottes: wp.mastery } : weapons) : null,
    objets: (s.inventory ?? []).map(i => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}${i.equipped ? message(" [equipped]", " [équipé]") : ""}${i.attuned ? message(" [attuned]", " [harmonisé]") : ""}${usesLabel(i)} (${i.id})`),
    aptitudes: (s.features ?? []).map(f => `${f.name}${usesLabel(f)}`),
    ressources: (s.resources ?? []).map(r => `${r.label} ${r.value}/${r.max}`),
    defenses: s.defenses && Object.values(s.defenses).some(v => v.length) ? s.defenses : null,
    epuisement: s.exhaustion || 0,
    concentration: s.concentration?.length ? s.concentration : null,
    etats: s.statuses?.length ? s.statuses : null,
    monnaie: s.currency, xp: s.xp,
    ...(s.invalidItems ? { incomplete: true, invalid_items: s.invalidItems } : {}),
    ...(s.warnings?.length ? { avertissements: s.warnings } : {})
  };
}

export async function nativeSheet(session, a, actor) {
  const request = validateNativeSheet(a);
  return formatNativeSheet(await nativeOperation(session, { ...request, actorId: actor._id }));
}

/** Equipment, quantities and spell preparation through dnd5e's item documents; preview by default. */
export async function nativeEdit(session, a, actor) {
  const request = validateNativeEdit(a);
  return nativeOperation(session, { ...request, actorId: actor._id });
}

/** Raw prepared actor data (read model) for the audit tools. */
export async function nativeSheetData(session, actor) {
  return nativeOperation(session, { action: "sheet", actorId: actor._id });
}

/** Test hook: proposals are kept in memory only. */
export const _proposals = proposals;

/* -------------------------------------------- */
// World actions (combat, roll tables, cards, playlists, pause) run by Foundry's own client code
// (native-client/world.mjs), as the calling user: Foundry decides what that user may change.
const ref = (value, key) => value === undefined ? undefined : text(value, key, 200);
const refs = (value, key) => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 100) throw new Error(`${key} must be an array of at most 100 names or IDs`);
  return value.map(v => text(v, key, 200));
};
const choice = (value, key, allowed, fallback) => {
  const v = value ?? fallback;
  if (!allowed.includes(v)) throw new Error(`${key} must be one of ${allowed.join(", ")}`);
  return v;
};

export function validateNativeWorld(tool, a = {}) {
  if (!isObject(a)) throw new Error("Arguments must be an object");
  switch (tool) {
    case "gm_combat":
      only(a, ["action", "scene", "tokens", "combat", "which", "combatants", "mode"], tool);
      return { action: "combat", operation: choice(a.action, "action", ["start", "status", "roll_initiative", "next", "previous", "next_round", "previous_round", "end"]),
        scene: ref(a.scene, "scene"), tokens: refs(a.tokens, "tokens"), combat: ref(a.combat, "combat"),
        which: a.which === undefined ? undefined : choice(a.which, "which", ["all", "npc", "listed"]), combatants: refs(a.combatants, "combatants") ?? [], mode: mode(a.mode) };
    case "roll_table":
      only(a, ["table", "action", "count", "chat", "mode"], tool); boolean(a, "chat");
      if (a.count !== undefined && (!Number.isInteger(a.count) || a.count < 1 || a.count > 100)) throw new Error("count must be an integer from 1 to 100");
      return { action: "table", table: text(a.table, "table", 300), operation: choice(a.action, "action", ["draw", "reset", "show"], "draw"),
        count: a.count, chat: a.chat, mode: mode(a.mode) };
    case "cards":
      only(a, ["action", "from", "to", "number", "how", "cards", "face_down", "chat", "mode"], tool); boolean(a, "face_down", "chat");
      if (a.number !== undefined && (!Number.isInteger(a.number) || a.number < 1 || a.number > 200)) throw new Error("number must be an integer from 1 to 200");
      return { action: "cards", operation: choice(a.action, "action", ["list", "draw", "deal", "pass", "discard", "shuffle", "recall"]),
        from: ref(a.from, "from"), to: refs(a.to, "to"), number: a.number, how: a.how === undefined ? undefined : choice(a.how, "how", ["top", "bottom", "random"]),
        cards: refs(a.cards, "cards"), face_down: a.face_down, chat: a.chat, mode: mode(a.mode) };
    case "gm_music":
      only(a, ["action", "playlist", "sound", "volume"], tool);
      if (a.action === "volume" && (typeof a.volume !== "number" || a.volume < 0 || a.volume > 1)) throw new Error("volume must be a number from 0 to 1");
      return { action: "music", operation: choice(a.action, "action", ["list", "play", "stop", "stop_all", "volume"]),
        playlist: ref(a.playlist, "playlist"), sound: ref(a.sound, "sound"), volume: a.volume };
    case "gm_token": {
      only(a, ["action", "scene", "actor", "token", "x", "y", "hidden"], tool); boolean(a, "hidden");
      for (const key of ["x", "y"]) if (a[key] !== undefined && (typeof a[key] !== "number" || !Number.isFinite(a[key]) || Math.abs(a[key]) > 10000)) throw new Error(`${key} must be a grid coordinate`);
      return { action: "token", operation: choice(a.action, "action", ["list", "place", "move", "remove", "hide", "show"]),
        scene: ref(a.scene, "scene"), actor: ref(a.actor, "actor"), token: ref(a.token, "token"), x: a.x, y: a.y, hidden: a.hidden };
    }
    case "gm_scene":
      only(a, ["action", "scene", "darkness"], tool);
      if (a.action === "darkness" && (typeof a.darkness !== "number" || a.darkness < 0 || a.darkness > 1)) throw new Error("darkness must be a number from 0 to 1");
      return { action: "scene", operation: choice(a.action, "action", ["list", "activate", "pull", "darkness"]), scene: ref(a.scene, "scene"), darkness: a.darkness };
    case "gm_tile": {
      only(a, ["image", "scene", "x", "y", "width", "height", "hidden"], tool); boolean(a, "hidden");
      for (const key of ["x", "y"]) if (a[key] !== undefined && (typeof a[key] !== "number" || !Number.isFinite(a[key]) || Math.abs(a[key]) > 10000)) throw new Error(`${key} must be a grid coordinate`);
      for (const key of ["width", "height"]) if (a[key] !== undefined && (typeof a[key] !== "number" || !(a[key] > 0) || a[key] > 1000)) throw new Error(`${key} must be a positive number of grid squares`);
      return { action: "scene", operation: "tile", image: text(a.image, "image", 1000), scene: ref(a.scene, "scene"), x: a.x, y: a.y, width: a.width, height: a.height, hidden: a.hidden };
    }
    case "gm_show":
      only(a, ["image", "title", "journal", "scene", "users", "force"], tool); boolean(a, "force");
      if (a.image === undefined && a.journal === undefined && a.scene === undefined) throw new Error("Specify 'image', 'journal', or 'scene'");
      return { action: "show", image: a.image === undefined ? undefined : text(a.image, "image", 1000), title: a.title === undefined ? undefined : text(a.title, "title", 300),
        journal: ref(a.journal, "journal"), scene: ref(a.scene, "scene"), users: refs(a.users, "users"), force: a.force };
    case "gm_pause":
      only(a, ["paused"], tool);
      if (typeof a.paused !== "boolean") throw new Error("paused must be a boolean");
      return { action: "pause", paused: a.paused };
    default: throw new Error(`Not a native world tool: ${tool}`);
  }
}
export const NATIVE_WORLD_TOOLS = new Set(["gm_combat", "roll_table", "cards", "gm_music", "gm_pause", "gm_token", "gm_scene", "gm_tile", "gm_show"]);
// gm_show with preview=true only reads (access and content) and stays in src/gm.mjs.
export const isNativeWorldCall = (tool, a = {}) => NATIVE_WORLD_TOOLS.has(tool) && !(tool === "gm_show" && a?.preview === true);

export async function nativeWorld(session, tool, a) {
  const request = validateNativeWorld(tool, a);
  assertNativeEnabled(session);
  return nativeOperation(session, request);
}

/** add_from_compendium: entries already resolved to exact documents by the MCP; Foundry and dnd5e create them. */
export async function nativeAcquire(session, { actorId, entries, folder }) {
  if (actorId !== null && typeof actorId !== "string") throw new Error("Invalid actor");
  const clean = entries.map(e => {
    if (!isObject(e)) throw new Error("Each entry must be an object");
    if (!!e.uuid === !!e.scroll) throw new Error("Each entry needs exactly one of uuid or scroll");
    if (e.quantity !== undefined && (!Number.isInteger(e.quantity) || e.quantity < 0 || e.quantity > 100000)) throw new Error("quantity must be a non-negative integer");
    if (e.equipped !== undefined && typeof e.equipped !== "boolean") throw new Error("equipped must be a boolean");
    if (e.attuned !== undefined && typeof e.attuned !== "boolean") throw new Error("attuned must be a boolean");
    if (e.overrides !== undefined && !isObject(e.overrides)) throw new Error("overrides must be an object of dotted paths");
    if (e.enchant !== undefined && (!isObject(e.enchant) || typeof e.enchant.uuid !== "string")) throw new Error("enchant needs {uuid, effect}");
    return { uuid: text(e.uuid, "uuid", 300), scroll: text(e.scroll, "scroll", 300), quantity: e.quantity, equipped: e.equipped, attuned: e.attuned,
      overrides: e.overrides, enchant: e.enchant && { uuid: e.enchant.uuid, effect: e.enchant.effect } };
  });
  assertNativeEnabled(session);
  return nativeOperation(session, { action: "acquire", actorId, entries: clean, folder: text(folder, "folder", 64) });
}

/** create_documents / update_documents / delete_documents: Foundry's Document API in the headless client, as the caller. */
// Offline tests replace the transport with a simulated native client (never used as a production fallback).
let documentsTransport = null;
export function setNativeDocumentsTransportForTests(transport) { documentsTransport = transport; }
export async function nativeDocuments(session, request) {
  if (!["create", "update", "delete"].includes(request.operation)) throw new Error("Unknown documents operation");
  if (typeof request.type !== "string" || !/^[A-Za-z]+$/.test(request.type)) throw new Error("Invalid document type");
  if (documentsTransport) return documentsTransport(session, request);
  assertNativeEnabled(session);
  return nativeOperation(session, { action: "documents", ...request });
}
