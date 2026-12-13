import { observeNativeRest } from "./rest-observation.mjs";
import { restWithPreparation } from "./rest-spell-preparation.mjs";
import { restEligibility } from "./rules-context.mjs";
import { preparationContext } from "./rules-spells.mjs";
import { refusal } from "./rules-admission.mjs";
import {runtimeOwnedReport as admitOwned,runtimeAdmissionReport as admitDocument,checkRuntimeOwned,assertRuntimeSource,exactOwnedRef} from "./source-policy.mjs";
import { report } from "./rules-compliance.mjs";
import { auditNativeEvidence } from "./rules-evidence.mjs";
// Game actions run by dnd5e inside the headless client, with the caller's own Foundry session: the prepared-data read
// model, rolls and checks, rests, activity use, damage application and item state (equipment, quantities, spell
// preparation). Nothing about the rules is computed here: dnd5e prepares the data, builds and evaluates the rolls,
// consumes resources, records outcomes and applies damage.
//
// Headless discipline (audit U8): every dnd5e entry point is called with its own "no dialog" option (configure: false,
// dialog: false, subsequentActions: false, no template placement), and each action runs under a guard that refuses any
// window a step would wait on, then stops the action with an explicit error, and gives up after ACTION_TIMEOUT_MS
// (below the MCP's 120 s request timeout). The client is recycled after such a failure.

import { selectActivity, activitySupported, activityOption, ownedCachedSpell, withNativeCastChoice, planCastSpell } from "./activity-decisions.mjs";

import { resolveForward, planEnchantment, applyNativeEnchantment, planOrder, planForm, applyNativeForm } from "./complex-activities.mjs";

const ACTION_TIMEOUT_MS = 45_000;
const MESSAGE_MODES = new Set(["public", "gm", "blind", "self"]);
// Activities whose use needs the canvas or a choice window that has no headless answer.
const UNSUPPORTED_ACTIVITIES = {
  enchant: "it needs dnd5e's enchantment drop zone to pick the item to enchant",
  summon: "it places the summoned tokens on the canvas",
  transform: "it replaces the actor through dnd5e's transformation workflow",
  teleport: "it plans token movement on the canvas",
  order: "it drives bastion facilities",
  forward: "it delegates to another activity and its full native decision chain is not yet supported"
};

class ActionError extends Error {
  constructor(message, { recycle = false } = {}) { super(message); this.recycle = recycle; }
}

/**
 * Run one action headless: no window may open (a dialog would wait for a user who is not there), chat messages use the
 * requested visibility mode, dnd5e's notifications are collected and the action is bounded in time.
 */
export async function headless(run, { mode = "public", timeoutMs = ACTION_TIMEOUT_MS } = {}) {
  const notifications = [];
  let refuse;
  const refused = new Promise((_, reject) => { refuse = reject; });
  const restore = [];
  // Opening a new window (a forced render of an application that is not part of the page) is a prompt: dnd5e would
  // wait for its answer. Re-renders of the page's own applications (sidebar, notifications) go through.
  const page = new Set(Object.values(ui).filter(app => app && typeof app === "object"));
  const intercept = original => function(...args) {
    const force = args[0] === true || args[0]?.force === true;
    if (!force || page.has(this)) return original.apply(this, args);
    const name = this.constructor?.name || "Application";
    refuse(new ActionError(`dnd5e opened a window (${name}) that waits for a user: this action cannot run headless with these options.`, { recycle: true }));
    return Promise.resolve(this);
  };
  for (const proto of [foundry.applications.api.ApplicationV2.prototype, foundry.appv1?.api?.Application?.prototype]) {
    if (!proto?.render) continue;
    const original = proto.render;
    proto.render = intercept(original);
    restore.push(() => { proto.render = original; });
  }
  const notify = ui.notifications.notify;
  ui.notifications.notify = function(message, type, options) {
    const text = options?.format ? game.i18n.format(String(message), options.format)
      : options?.localize ? game.i18n.localize(String(message)) : String(message);
    notifications.push({ type, message: text });
    return notify.call(this, message, type, options);
  };
  restore.push(() => { ui.notifications.notify = notify; });
  // Chat visibility for every message the action creates (dnd5e reads the client's message mode); in memory only.
  const get = game.settings.get;
  game.settings.get = function(namespace, key, ...args) {
    if (namespace === "core" && key === "messageMode") return mode;
    return get.call(this, namespace, key, ...args);
  };
  restore.push(() => { game.settings.get = get; });
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ActionError(`No answer from dnd5e within ${timeoutMs / 1000} s: nothing more was done. Inspect the actor before retrying.`, { recycle: true })), timeoutMs);
  });
  const context = {
    notifications,
    registerCleanup: undo => restore.push(undo),
    fail: text => {
      const said = notifications.filter(n => n.type === "error" || n.type === "warning").map(n => n.message);
      throw new ActionError(said.length ? `${text}: ${said.join(" ")}` : text);
    }
  };
  try {
    const result = await Promise.race([run(context), refused, timeout]);
    return notifications.length ? { ...result, notifications } : result;
  } finally {
    clearTimeout(timer);
    for (const undo of restore.reverse()) undo();
  }
}

function ownedActor(actorId) {
  const actor = game.actors.get(actorId);
  if (!actor || !actor.isOwner) throw new ActionError("Actor ownership required");
  return actor;
}

const setList = value => (value instanceof Set ? [...value] : Array.isArray(value) ? value : []);
const diceOf = roll => roll.dice.map(d => ({ formula: d.formula, faces: d.faces,
  results: d.results.map(r => (r.active === false || r.discarded ? `(${r.result})` : r.result)) }));
const rollSummary = roll => roll && ({ total: roll.total, formula: roll.formula, dice: diceOf(roll),
  ...(roll instanceof CONFIG.Dice.D20Roll ? { advantage: roll.hasAdvantage, disadvantage: roll.hasDisadvantage,
    critical: roll.isCritical === true, fumble: roll.isFumble === true } : {}),
  ...(roll.options?.type ? { type: roll.options.type } : {}) });

/* -------------------------------------------- */
/*  Read model                                  */
/* -------------------------------------------- */

const usesOf = uses => (uses?.max ? { value: uses.value, max: uses.max } : null);
function itemUses(item) {
  const own = usesOf(item.system.uses);
  const activities = [...(item.system.activities ?? [])].filter(a => a.uses?.max)
    .map(a => ({ name: a.name || a.type, value: a.uses.value, max: a.uses.max }));
  return { ...(own ? { uses: own } : {}), ...(activities.length ? { activity_uses: activities } : {}) };
}

/** Prepared actor data as dnd5e computed it for this user: nothing is recomputed. */
export function readSheet({ actorId }) {
  const actor = game.actors.get(actorId);
  if (!actor || !actor.testUserPermission(game.user, "OBSERVER")) throw new ActionError("Actor not visible to this user");
  const s = actor.system, attr = s.attributes ?? {};
  const NOT_INVENTORY = new Set(["spell", "class", "subclass", "feat", "race", "background", "facility"]);
  return {
    id: actor.id, name: actor.name, type: actor.type,
    level: s.details?.level ?? null, cr: s.details?.cr ?? null, prof: attr.prof ?? null,
    classes: actor.itemTypes.class?.map(c => ({ name: c.name, identifier: c.identifier, levels: c.system.levels,
      subclass: c.subclass?.name ?? null })) ?? [],
    hp: attr.hp ? { value: attr.hp.value, max: attr.hp.max, effective_max: attr.hp.effectiveMax, temp: attr.hp.temp ?? 0,
      tempmax: attr.hp.tempmax ?? 0 } : null,
    ac: attr.ac ? { value: attr.ac.value, calc: attr.ac.calc ?? null, label: attr.ac.label ?? null } : null,
    init: attr.init ? { total: attr.init.total, mod: attr.init.mod } : null,
    abilities: Object.fromEntries(Object.entries(s.abilities ?? {}).map(([k, a]) => [k, { value: a.value, mod: a.mod,
      save: a.save?.value ?? null, save_proficient: (a.save?.prof?.multiplier ?? a.proficient ?? 0) > 0, check: a.check?.value ?? null,
      dc: a.dc ?? null, label: CONFIG.DND5E.abilities[k]?.label ?? k }])),
    skills: Object.fromEntries(Object.entries(s.skills ?? {}).map(([k, sk]) => [k, { ability: sk.ability, total: sk.total,
      passive: sk.passive, proficient: sk.proficient ?? sk.value ?? 0, label: CONFIG.DND5E.skills[k]?.label ?? k }])),
    movement: attr.movement ? { ...Object.fromEntries(Object.keys(CONFIG.DND5E.movementTypes ?? {}).map(k => [k, attr.movement[k] ?? 0])),
      hover: !!attr.movement.hover, units: attr.movement.units ?? null } : null,
    senses: attr.senses ? { ...Object.fromEntries(Object.keys(CONFIG.DND5E.senses ?? {}).map(k => [k, attr.senses.ranges?.[k] ?? attr.senses[k] ?? 0])),
      units: attr.senses.units ?? null, special: attr.senses.special || "" } : null,
    spellcasting: attr.spell && Object.keys(actor.spellcastingClasses ?? {}).length + (attr.spellcasting ? 1 : 0)
      ? { ability: attr.spellcasting || null, attack: attr.spell.attack, dc: attr.spell.dc,
        classes: Object.entries(actor.spellcastingClasses ?? {}).map(([id, c]) => ({ class: c.name, identifier: id,
          ability: c.system.spellcasting.ability, attack: c.system.spellcasting.attack, dc: c.system.spellcasting.save,
          prepared: c.system.spellcasting.preparation ? { value: c.system.spellcasting.preparation.value,
            max: c.system.spellcasting.preparation.max } : null })) }
      : null,
    slots: Object.entries(s.spells ?? {}).filter(([, v]) => v?.max > 0)
      .map(([key, v]) => ({ key, level: v.level, type: v.type, value: v.value, max: v.max, label: v.label })),
    spells: actor.itemTypes.spell?.map(i => ({ id: i.id, name: i.name, level: i.system.level, prepared: i.system.prepared ?? null,
      method: i.system.method ?? null, ...itemUses(i) })) ?? [],
    resources: Object.entries(s.resources ?? {}).filter(([, r]) => r?.max > 0)
      .map(([key, r]) => ({ key, label: r.label || key, value: r.value, max: r.max, sr: !!r.sr, lr: !!r.lr })),
    features: actor.items.filter(i => ["feat", "race", "background", "subclass"].includes(i.type))
      .map(i => ({ id: i.id, name: i.name, type: i.type, ...itemUses(i) })),
    inventory: actor.items.filter(i => !NOT_INVENTORY.has(i.type)).map(i => ({ id: i.id, name: i.name, type: i.type,
      quantity: i.system.quantity ?? 1, equipped: !!i.system.equipped, attuned: !!i.system.attuned, ...itemUses(i) })),
    weapon_proficiencies: s.traits?.weaponProf ? { value: setList(s.traits.weaponProf.value),
      custom: s.traits.weaponProf.custom || "", mastery: setList(s.traits.weaponProf.mastery?.value) } : null,
    defenses: s.traits ? Object.fromEntries(["dr", "di", "dv", "ci"].filter(k => s.traits[k])
      .map(k => [k, [...setList(s.traits[k].value), ...String(s.traits[k].custom || "").split(";").map(x => x.trim()).filter(Boolean)]])) : null,
    exhaustion: attr.exhaustion ?? 0,
    concentration: [...(actor.concentration?.effects ?? [])].map(e => e.name),
    statuses: [...actor.statuses],
    currency: s.currency ?? null, xp: s.details?.xp?.value ?? null,
    warnings: (actor._preparationWarnings ?? []).map(w => w.message ?? String(w))
  };
}

/* -------------------------------------------- */
/*  Rolls and checks                            */
/* -------------------------------------------- */

/** A dice formula rolled by Foundry (dnd5e's BasicRoll), with the actor's roll data when an actor is given. */
async function rollFormula({ formula, flavor, actorId }, { fail }) {
  const actor = actorId ? ownedActor(actorId) : null;
  const data = actor?.getRollData() ?? {};
  if (!Roll.validate(formula)) fail("Foundry cannot parse this dice formula");
  const roll = new CONFIG.Dice.BasicRoll(formula, data);
  for (const die of roll.dice) {
    if (die.number > 100 || die.faces > 1000) fail(`Dice limits exceeded: ${die.formula}`);
  }
  await roll.evaluate();
  const message = await roll.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor }), ...(flavor ? { flavor } : {}) });
  return { ...rollSummary(roll), message: message?.id ?? null };
}

const CHECKS = {
  ability: { config: () => CONFIG.DND5E.abilities, key: "ability", method: "rollAbilityCheck" },
  save: { config: () => CONFIG.DND5E.abilities, key: "ability", method: "rollSavingThrow" },
  skill: { config: () => CONFIG.DND5E.skills, key: "skill", method: "rollSkill" },
  tool: { config: () => ({ ...CONFIG.DND5E.tools, ...CONFIG.DND5E.vehicleTypes }), key: "tool", method: "rollToolCheck" }
};

/** dnd5e's own d20 tests (ability check, saving throw, skill, tool, initiative) without the roll dialog. */
async function rollCheck({ actorId, test: kind, key, ability, advantage = false, disadvantage = false }, context) {
  const actor = ownedActor(actorId);
  if (kind === "initiative") return rollInitiative(actor, { advantage, disadvantage }, context);
  const spec = CHECKS[kind];
  if (!spec) context.fail(`Unknown check kind: ${kind}`);
  if (!(key in spec.config())) context.fail(`dnd5e has no ${kind} "${key}"`);
  if (ability !== undefined && !(ability in CONFIG.DND5E.abilities) && ability !== "spellcasting") context.fail(`dnd5e has no ability "${ability}"`);
  const config = { [spec.key]: key, advantage, disadvantage, ...(ability && ["skill", "tool"].includes(kind) ? { ability } : {}) };
  const rolls = await actor[spec.method](config, { configure: false }, { create: true });
  const roll = rolls?.[0];
  if (!roll) context.fail("dnd5e did not roll this check");
  return { kind, key, label: roll.parent?.flavor ?? null, ...rollSummary(roll), message: roll.parent?.id ?? null };
}

/**
 * Initiative as the sheet's initiative button does it (Actor5e#rollInitiativeDialog), minus its dialog and without
 * creating combatants (tokens need the canvas): dnd5e configures the roll, then Actor5e#rollInitiative rolls it for the
 * actor's combatants that have no initiative yet. Foundry rolls in the combat of the viewed scene; a headless client
 * views no scene, so each active combat holding the actor is designated in turn. Unlinked tokens roll with their own
 * (synthetic) actor, as in Foundry.
 */
async function rollInitiative(actor, { advantage, disadvantage }, { fail }) {
  const combats = game.combats.filter(c => c.active && c.combatants.some(cb => cb.actorId === actor.id && cb.actor));
  if (!combats.length) fail("The actor has no combatant in an active combat (dnd5e rolls initiative for combatants)");
  const rolled = [];
  for (const combat of combats) {
    const mine = combat.combatants.filter(c => c.actorId === actor.id && c.actor);
    const pending = mine.filter(c => c.initiative === null);
    if (!pending.length) continue;
    Object.defineProperty(game, "combat", { configurable: true, get: () => combat });
    try {
      for (const subject of new Set(pending.map(c => c.actor))) {
        const config = { evaluate: false, hookNames: ["initiativeDialog", "abilityCheck", "d20Test"], advantage, disadvantage,
          rolls: [subject.getInitiativeRollConfig({ advantage, disadvantage })], subject };
        if (!config.rolls[0]) fail("dnd5e has no initiative roll for this actor");
        if (config.rolls[0].options?.fixed === undefined) {
          const rolls = await CONFIG.Dice.D20Roll.build(config, { configure: false }, {});
          if (!rolls.length) fail("dnd5e did not configure the initiative roll");
          subject._cachedInitiativeRoll = rolls[0];
        } else {
          const { data, options } = config.rolls[0];
          subject._cachedInitiativeRoll = new CONFIG.Dice.BasicRoll(String(options.fixed), data, options);
        }
        try {
          if (!await subject.rollInitiative({ createCombatants: false, rerollInitiative: false })) fail("dnd5e did not roll initiative");
        } finally { delete subject._cachedInitiativeRoll; }
      }
    } finally { delete game.combat; }
    for (const c of pending) rolled.push({ combat: combat.id, id: c.id, name: c.name, initiative: combat.combatants.get(c.id)?.initiative ?? null });
  }
  if (!rolled.length) {
    fail(`Initiative already rolled (${combats.flatMap(c => c.combatants.filter(cb => cb.actorId === actor.id).map(cb => cb.initiative)).join(", ")}); the combat tracker resets it`);
  }
  if (rolled.every(c => c.initiative === null)) fail("dnd5e rolled no initiative for these combatants");
  return { kind: "initiative", combatants: rolled, total: rolled[0].initiative };
}

/* -------------------------------------------- */
/*  Rest                                        */
/* -------------------------------------------- */

/**
 * Actor5e#shortRest / #longRest with dnd5e's own recovery. Without Hit Point Dice the rest dialog is disabled
 * (dialog: false). With Hit Point Dice, the dialog is replaced by a headless configuration step (dnd5e's
 * RestConfiguration.dialogClass option) that rolls them like the dialog's "Roll" button (Actor5e#rollHitDie), so that
 * dnd5e counts them in the rest result. apply=false previews: dnd5e computes the rest and the preRestCompleted hook
 * stops it before any update.
 */
async function rest({ actorId, type, hitDice = [], apply = true, preparedSpells }, { fail }) {
  const actor = ownedActor(actorId);
  if (!["short", "long"].includes(type)) fail(`Unknown rest type: ${type}`);
  const eligibility=restEligibility(actor,{type,hitDice,gm:game.user.isGM});
  if(eligibility.diagnostics.some(d=>d.blocking && (apply || d.code!=="rest_context_unverified"))) return refusal(eligibility);
  const denominations = hitDice.map(id => {
    const cls = actor.items.get(id);
    if (cls?.type !== "class") fail(`Not a class of this actor: ${id}`);
    return { id, name: cls.name, denomination: cls.system.hd?.denomination };
  });
  if (denominations.length && type !== "short") fail("Hit Point Dice are spent during a Short Rest");
  if (denominations.length && !apply) fail("dnd5e applies each Hit Point Die when it is rolled: preview the rest without hit_dice");
  const hp = () => ({ value: actor.system.attributes?.hp?.value ?? null, max: actor.system.attributes?.hp?.effectiveMax ?? null,
    temp: actor.system.attributes?.hp?.temp ?? 0 });
  const before = { hp: hp(), hit_dice: actor.system.attributes?.hd?.value ?? null, exhaustion: actor.system.attributes?.exhaustion ?? 0 };
  const spent = [];
  const config = { dialog: false };
  if (denominations.length) {
    config.dialog = true;
    config.dialogClass = { configure: async (subject, restConfig) => {
      for (const d of denominations) {
        const { value, effectiveMax } = subject.system.attributes.hp;
        if (value >= effectiveMax) { spent.push({ class: d.name, skipped: "hit points already at maximum" }); continue; }
        const rolls = await subject.rollHitDie({ denomination: d.denomination }, { configure: false });
        if (!rolls?.length) { spent.push({ class: d.name, skipped: "no Hit Point Die of this class left" }); continue; }
        spent.push({ class: d.name, die: d.denomination, ...rollSummary(rolls[0]) });
      }
      return restConfig;
    } };
  }
  if(preparedSpells!==undefined&&(type!=="long"||denominations.length))fail("Spell replacement requires a Long Rest");
  const {result,preparation} = preparedSpells===undefined
    ? {result:await observeNativeRest(actor,type,apply,config)}
    : await restWithPreparation(actor,type,apply,config,preparedSpells);
  const data = foundry.utils.flattenObject(result.updateData ?? {});
  const slots = Object.entries(data).filter(([k, v]) => /^system\.spells\.[^.]+\.value$/.test(k) && v !== undefined)
    .map(([k, v]) => ({ key: k.split(".")[2], value: v }));
  const name = id => actor.items.get(id)?.name ?? id;
  return {
    status: apply ? "rested" : "preview", compliance:eligibility, rest: type, new_day: !!result.newDay,
    ...(preparation?{spell_preparation:preparation}:{}),
    hp: { before: before.hp, after: apply ? hp() : { ...before.hp, value: data["system.attributes.hp.value"] ?? before.hp.value,
      temp: data["system.attributes.hp.temp"] ?? before.hp.temp } },
    hit_dice: { before: before.hit_dice, after: apply ? actor.system.attributes?.hd?.value ?? null : null,
      recovered: type === "long" ? result.deltas?.hitDice ?? 0 : 0, spent },
    exhaustion: { before: before.exhaustion, after: data["system.attributes.exhaustion"] ?? before.exhaustion },
    slots_restored: slots,
    resources_restored: Object.entries(data).filter(([k]) => /^system\.resources\./.test(k)).map(([k, v]) => ({ key: k.split(".")[2], value: v })),
    items_recovered: (result.updateItems ?? []).map(u => name(u._id)),
    items_deleted: (result.deleteItems ?? []).map(name),
    rolls: (result.rolls ?? []).map(rollSummary),
    message: result.message?.id ?? null
  };
}

/* -------------------------------------------- */
/*  Activity use                                */
/* -------------------------------------------- */

const TargetsField = () => dnd5e.dataModels.chatMessage.fields.TargetsField;

/** Reauthorize the exact target in the worker, not only in the parent resolver.
 * Active/combat-scene membership is a conservative document boundary, not a
 * claim that this headless runtime implements canvas sight or line of effect.
 */
export async function targetDocuments(targets, runtime=globalThis.game, resolve=globalThis.fromUuid) {
  const docs = [], user = runtime?.user;
  if (!user || ![1,2,3,4].includes(Number(user.role))) throw new ActionError("Authenticated target viewer required");
  for (const { uuid } of targets) {
    const doc = await resolve(uuid);
    const token = doc?.documentName === "Token" ? doc : null;
    const actor = token ? token.actor : doc?.documentName === "Actor" ? doc : null;
    if (!actor || doc.uuid !== uuid) throw new ActionError("Target unavailable");
    if (!user.isGM) {
      if (!token && !actor.testUserPermission?.(user,"OBSERVER")) throw new ActionError("Target unavailable");
      if (token) {
        const scene = token.parent;
        const combatScene = scene && [...(runtime.combats ?? [])].some(c =>
          (typeof c.scene === "string" ? c.scene : c.scene?.id) === scene.id &&
          c.testUserPermission?.(user,"OBSERVER"));
        if (token.hidden || !scene || !(scene.active || (combatScene && scene.testUserPermission?.(user,"OBSERVER"))))
          throw new ActionError("Target unavailable");
      }
    }
    docs.push({ uuid, token, actor, name: token?.name ?? actor.name });
  }
  return docs;
}

/** Descriptors stored on dnd5e's cards (TargetsField.getDescriptors: AC, total cover) for tokens or bare actors. */
function descriptorsOf(docs) {
  return docs.map(d => {
    if (d.token) return TargetsField().getDescriptors([d.token])[0];
    const [descriptor] = TargetsField().getDescriptors([{ actor: d.actor, uuid: d.actor.uuid, name: d.actor.name, texture: { src: d.actor.img } }]);
    delete descriptor.token;
    return descriptor;
  });
}

/** Spell slots the activity usage dialog would offer (its own scaling context), without rendering it. */
async function slotOptions(activity, usage) {
  const config = activity._prepareUsageConfig(usage);
  const app = new activity.metadata.usage.dialog({ activity, config });
  const context = await app._prepareContext({});
  const part = await app._preparePartContext("scaling", context, {});
  return (part.spellSlots?.options ?? []).filter(o => !o.disabled).map(o => o.value);
}

/** dnd5e's damage tray for a damage or healing card, not rendered: its damages, default options and calculations. */
function damageTray(message) {
  const tray = document.createElement("damage-application");
  tray.chatMessage = message;
  tray.damages = dnd5e.dice.aggregateDamageRolls(message.rolls.filter(r => r instanceof CONFIG.Dice.DamageRoll), { respectProperties: true })
    .map(roll => ({ properties: new Set(roll.options.properties ?? []), type: roll.options.type, value: Math.max(0, roll.total) }));
  return tray;
}

function effectTray(message) {
  const tray = document.createElement("effect-application");
  tray.chatMessage = message;
  return tray;
}

const changesOf = calc => Object.fromEntries(Object.entries(calc.active ?? {})
  .map(([k, v]) => [k, v instanceof Set ? [...v] : v]).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
const targetKey = d => d.token?.uuid ?? d.actor.uuid;

/** Saving throws or checks requested by the card, rolled for the targets the caller owns (as the card's buttons do). */
async function rollTargetTests(used, usageMessage, docs, kind) {
  const button = (usageMessage.system.buttons ?? []).find(b => b.action === (kind === "save" ? "rollSave" : "rollCheck"));
  const dataset = button?.dataset ?? {};
  const field = kind === "save" ? used.save : used.check;
  const dc = Number.isFinite(Number(dataset.dc)) && dataset.dc !== undefined ? Number(dataset.dc) : field?.dc?.value;
  const ownerData = used.getRollData();
  if (kind === "check" && used.ability === "spellcasting") ownerData.mod = used.actor?.system.abilities?.[used.spellcastingAbility]?.mod ?? 0;
  const bonus = CONFIG.Dice.BasicRoll.replaceFormulaData(field?.bonus ?? "", ownerData, { missing: 0 });
  const bonusData = CONFIG.Dice.BasicRoll.constructParts({ activityBonus: bonus });
  const ability = kind === "save" ? (dataset.ability ?? field.ability.first()) : dataset.ability;
  const results = new Map();
  for (const d of docs) {
    if (!d.actor.isOwner) { results.set(d.uuid, { pending: true }); continue; }
    const speaker = ChatMessage.implementation.getSpeaker({ actor: d.actor, scene: d.token?.parent, token: d.token });
    const messageConfig = { data: { speaker, system: { ...used.messageSources, origin: usageMessage.id } } };
    const rollData = { target: Number.isFinite(dc) ? dc : undefined, ...(bonusData.parts.length ? { rolls: [bonusData] } : {}) };
    let rolls;
    if (kind === "save") rolls = await d.actor.rollSavingThrow({ ...rollData, ability }, { configure: false }, messageConfig);
    else {
      if (ability in CONFIG.DND5E.abilities || ability === "spellcasting") rollData.ability = ability;
      if (dataset.skill) rolls = await d.actor.rollSkill({ ...rollData, skill: dataset.skill }, { configure: false }, messageConfig);
      else if (dataset.tool) {
        rollData.tool = dataset.tool;
        if (used.item.type === "tool" && (!used.item.system.type.baseItem || dataset.tool === used.item.system.type.baseItem)) {
          Object.assign(rollData, { bonus: used.item.system.bonus, prof: used.item.system.prof, item: used.item });
        }
        rolls = await d.actor.rollToolCheck(rollData, { configure: false }, messageConfig);
      } else rolls = await d.actor.rollAbilityCheck(rollData, { configure: false }, messageConfig);
    }
    const roll = rolls?.[0];
    results.set(d.uuid, roll ? { total: roll.total, dc: Number.isFinite(dc) ? dc : null,
      success: Number.isFinite(dc) ? roll.isSuccess === true : null } : { error: "not rolled" });
  }
  return { ability: ability ?? null, skill: dataset.skill ?? null, tool: dataset.tool ?? null, dc: Number.isFinite(dc) ? dc : null, results };
}

/**
 * Activity#use with dnd5e's usage dialog disabled, then the rolls of the activity through its own methods (no roll
 * dialog). Targets: dnd5e records them on the cards; hit or miss comes from the attack card, saving throws are rolled
 * for the targets the caller owns (others are rolled by their owner, as on the card), and the damage tray gives the
 * default damage application per target. Nothing is applied to targets: the MCP stores a proposal.
 */
async function useActivity({ actorId, itemId, activityRef, castActivityRef, enchantmentProfile, enchantmentItem, orderSize, orderQuote, transformProfile, slot, slotLevel, consume = true, advantage = false,
  disadvantage = false, versatile = false, targets = [] }, { fail, registerCleanup }) {
  const actor = ownedActor(actorId);
  const item = actor.items.get(itemId);
  if (!item) fail("Item not found on this actor");
  const itemDomain=item.type==="spell"?"spells":["weapon","equipment","consumable","tool","loot","container"].includes(item.type)?"equipment":"grants";
  const verifyItem=async current=>{
    const d=await checkRuntimeOwned(current,game.user,fromUuid,itemDomain);
    if(d.blocking)throw new Error("Runtime provenance: "+d.code);
  };
  await verifyItem(item);
  if(!consume&&!game.user.isGM)fail("Only the GM may adjudicate use without consumption");
  const notes = [];
  if (!item.system.activities?.size) {
    if (targets.length || slot || slotLevel || activityRef !== undefined || castActivityRef !== undefined || enchantmentProfile !== undefined || enchantmentItem !== undefined || orderSize !== undefined || orderQuote !== undefined || transformProfile !== undefined) fail("This item has no activity: dnd5e only posts its card");
    await verifyItem(item);
    const card = await item.displayCard({});
    return { status: "card", item: item.name, message: card?.id ?? null };
  }
  const selection = selectActivity(item, activityRef);
  if (selection.result) return selection.result;
  const activity = selection.activity;
  if (!activitySupported(activity)) fail(`The ${activity.type} activity is not headless-safe: ${UNSUPPORTED_ACTIVITIES[activity.type] ?? "unsupported native type"}`);
  let effective = activity, spell, castPlan, enchantPlan, formPlan;
  if ((enchantmentProfile !== undefined || enchantmentItem !== undefined) && activity.type !== "enchant") fail("Enchantment decisions require an Enchant activity");
  if (["enchant","forward","order","transform"].includes(activity.type) && game.system.version !== "6.1.0") fail("Complex activity adapter requires dnd5e 6.1.0");
  if ((orderSize!==undefined || orderQuote!==undefined) && activity.type!=="order") fail("Order decisions require a native facility order");
  if (transformProfile!==undefined && activity.type!=="transform") fail("Transform profile requires a native Transform activity");
  if (activity.type!=="cast" && castActivityRef!==undefined) fail("cast_activity requires a Cast activity");
  if (activity.type==="transform") {
    if(targets.length || slot || slotLevel || advantage || disadvantage || versatile || activity.canScale || activity.requiresSpellSlot) fail("Only unscaled self-form transformation is supported");
    formPlan=await planForm(activity,actor,transformProfile,game.user);
    if(formPlan.result) return formPlan.result;
  }
  if (activity.type==="order") {
    if (targets.length || slot || slotLevel || advantage || disadvantage || versatile || !consume) fail("Facility order accepts only its native order decisions");
    const plan=await planOrder(activity,orderSize,orderQuote);
    if(plan.result) return plan.result;
    if(!actor.isOwner || !item.isOwner || !activity.canUse) fail("Facility order changed before use");
    const usage={...plan.usage,subsequentActions:false,create:{measuredTemplate:false}};
    await verifyItem(item);
    const outcome=await activity.use(usage,{configure:false},{create:true});
    const message=outcome?.message;
    if(!message?.id || message.system.order!==activity.order || message.system.costs?.days!==plan.usage.costs.days || message.system.costs?.gold!==plan.usage.costs.gold) fail("Native order outcome uncertain; inspect Foundry before retrying");
    const current=actor.items.get(item.id);
    if(!current || (plan.usage.costs.days && (current.system.progress?.max!==plan.usage.costs.days || current.system.progress?.order!==activity.order))) fail("Native facility update uncertain; inspect Foundry before retrying");
    return {status:"used",item:item.name,activity:activityOption(activity),message:message.id,order:activity.order,costs:plan.usage.costs,progress:current.system.progress?.toObject?.() ?? current.system.progress,notes:["Native order issued; payment and bastion turn remain separate native workflows."]};
  }
  if (activity.type === "enchant") {
    if (targets.length || slot || slotLevel || advantage || disadvantage || versatile) fail("Enchant accepts only the native profile and owned item decisions");
    enchantPlan = await planEnchantment(activity,actor,enchantmentProfile,enchantmentItem,game.user);
    if (enchantPlan.result) return enchantPlan.result;
  }
  if (activity.type === "forward") {
    if (slot || slotLevel) fail("Forward uses its own native consumption configuration");
    effective = resolveForward(activity);
  }
  if (activity.type === "cast") {
    if (game.system.version !== "6.1.0") fail("Linked activity adapter requires dnd5e 6.1.0");
    const admission = await admitDocument(await fromUuid(activity.spell.uuid), activity.spell.uuid, game.user, "spell","spells");
    if (admission.blocking) return refusal(admission);
    castPlan = await planCastSpell(activity, actor);
    spell = castPlan.spell;
    const linkedProof=await checkRuntimeOwned(spell,game.user,fromUuid,"spells",{nativeCastActivity:activity});
    if(linkedProof.blocking||exactOwnedRef(spell)!==activity.spell.uuid||spell.flags?.dnd5e?.cachedFor!==activity.relativeUUID)fail("Linked spell mechanics or source unverified: "+linkedProof.code);
    const linked = selectActivity(spell, castActivityRef, { parent: activity, cached: castPlan.cached });
    if (linked.result) return linked.result;
    effective = linked.activity;
    if (!activitySupported(effective, { linked: true })) fail("Unsupported linked activity type: " + effective.type);
  } else if (castActivityRef !== undefined) fail("cast_activity requires a Cast activity");
  const docs = await targetDocuments(targets);
  const descriptors = descriptorsOf(docs);

  // Usage configuration: no template placement (it needs the canvas), no automatic follow-up rolls (they would open
  // the roll dialogs); dnd5e's own defaults for consumption and concentration.
  const usage = { create: { measuredTemplate: false }, subsequentActions: false, ...(consume ? {} : { consume: false }) };
  if (slot || slotLevel) {
    if (!effective.requiresSpellSlot) fail("This activity does not use a spell slot");
    const key = slot ?? CONFIG.DND5E.spellcasting[(spell ?? item).system.method]?.getSpellSlotKey(slotLevel) ?? `spell${slotLevel}`;
    if (slotLevel && actor.system.spells?.[key]?.level !== slotLevel) fail(`No spell slot of level ${slotLevel} for this spell's casting method (${key})`);
    const offered = await slotOptions(effective, { ...usage, spell: { slot: key } });
    if (!offered.includes(key)) fail(`dnd5e does not offer the slot "${key}" for this spell: ${offered.join(", ") || "no slot available"}`);
    usage.spell = { slot: key };
  }
  if (effective.target?.template?.type) notes.push("Area template not placed (no canvas headless): list the affected tokens in targets.");
  if (versatile && !(spell ?? item).system.attackModes?.some(m => m.value === "twoHanded")) fail("This weapon has no two-handed (versatile) attack mode");

  // Force the native choice callback even if exactly one linked activity is currently usable.
  if (spell) usage.chooseActivity = true;
  if (enchantPlan) usage.enchantmentProfile = enchantPlan.profile;
  if (formPlan) usage.transform={profile:formPlan.nativeProfile ?? formPlan.profile};
  if (!actor.isOwner || !item.isOwner || !activity.canUse) fail("Native activity permission or availability changed");
  if (activity.type === "forward" && resolveForward(activity) !== effective) fail("Native forwarding changed before use");
  if (enchantPlan) {
    const current = await planEnchantment(activity,actor,enchantmentProfile,enchantmentItem,game.user);
    if (current.result || current.target !== enchantPlan.target) fail("Native enchantment changed before use");
  }
  if(formPlan){
    const current=await planForm(activity,actor,transformProfile,game.user);
    if(current.result || JSON.stringify(current.effectIds)!==JSON.stringify(formPlan.effectIds)) fail("Native form changed before use");
  }
  const verifyCast=async current=>{
    const uuid=activity.spell.uuid;
    await assertRuntimeSource(await fromUuid(uuid),uuid,game.user,"spells","spell");
    const proof=await checkRuntimeOwned(current,game.user,fromUuid,"spells",{nativeCastActivity:activity});
    if(proof.blocking||exactOwnedRef(current)!==uuid||current.flags?.dnd5e?.cachedFor!==activity.relativeUUID)fail("Linked spell proof changed: "+proof.code);
  };
  const invoke = async () => {
    await verifyItem(item);
    if(spell)await verifyCast(spell);
    if (!actor.isOwner||!item.isOwner||!activity.canUse)fail("Native activity permission changed");
    return activity.use(usage, { configure: false }, { create: true, data: { system: { targets: descriptors } } });
  };
  if (spell && (castPlan.cached ? ownedCachedSpell(activity, actor) !== spell : !!activity.cachedSpell)) fail("Native cached spell changed before use");
  const actual = () => ownedCachedSpell(activity, actor);
  const results = spell ? await withNativeCastChoice(dnd5e.applications.activity.ActivityChoiceDialog, spell, effective, invoke, registerCleanup, {
    resolveActual: actual, validate: async current => {
      if (!actor.isOwner || !item.isOwner || !activity.canUse) fail("Native Cast permission or availability changed");
      await verifyCast(current.item);
      if (usage.spell?.slot && (!current.requiresSpellSlot || !(await slotOptions(current, usage)).includes(usage.spell.slot))) fail("Native linked spell slot changed before use");
    }
  }) : await invoke();
  if (spell) { spell = actual(); if (!spell) fail("Native linked cache outcome uncertain; inspect Foundry before retrying"); }
  if (!results?.message) fail("dnd5e did not use the activity");
  const usageMessage = results.message;
  // The card's buttons roll with the activity rebuilt from the card (Activity#onChatAction): scaling (upcast spells)
  // and consumed Hit Point Dice are flags of an item clone. Same construction here, from dnd5e's public helpers.
  const associated = usageMessage.getAssociatedActivity?.();
  const cardActivity = associated ?? effective;
  if (spell && (!associated || cardActivity.item?.id !== spell.id || cardActivity.id !== effective.id || cardActivity.type !== effective.type)) fail("Unexpected linked activity result; inspect Foundry before retrying");
  if ((activity.type === "forward" || enchantPlan || formPlan) && (!associated || cardActivity.item?.id !== item.id || cardActivity.id !== effective.id || cardActivity.type !== effective.type)) fail("Unexpected native activity result; inspect Foundry before retrying");
  const { deltas, scaling } = usageMessage.system;
  const consumedFlag = cardActivity.createConsumedFlag?.(actor, deltas);
  const used = consumedFlag || scaling
    ? cardActivity.item.clone({ "flags.dnd5e": { consumed: consumedFlag, scaling } }, { keepId: true }).system.activities.get(cardActivity.id)
    : cardActivity;
  // Fresh message data for each card: its origin (the usage card, as when its buttons are clicked) and the targets.
  const origin = () => ({ system: { origin: usageMessage.id, targets: foundry.utils.deepClone(descriptors) } });
  const out = { status: "used", item: item.name, activity: { id: used.id, name: used.name || used.type, type: used.type },
    message: usageMessage.id, slot: usage.spell?.slot ?? null, scaling: usageMessage.system.scaling ?? 0,
    consumed: describeDeltas(actor, usageMessage.system.deltas),
    concentration: concentrationOf(results.effects, usageMessage),
    ...(spell ? { source_activity: activityOption(activity), linked_spell: { id: spell.id, name: spell.name } } : {}),
    rolls: {}, notes };
  if (activity.type === "forward") out.source_activity = activityOption(activity);
  if (enchantPlan) {
    out.enchantment = await applyNativeEnchantment(cardActivity,actor,enchantPlan,usageMessage,game.user);
    return { ...out, targets: [], proposal: null };
  }

  if(formPlan) {
    out.transformation=await applyNativeForm(cardActivity,actor,formPlan,usageMessage,game.user);
    return {...out,targets:[],proposal:null};
  }

  // The activity's own rolls, as its card buttons trigger them, without dialogs.
  let attackMessage = null, damageMessage = null, tests = null;
  if (used.type === "attack") {
    const attackMode = versatile ? "twoHanded" : undefined;
    const rolls = await used.rollAttack({ advantage, disadvantage, ...(attackMode ? { attackMode } : {}),
      ...(descriptors.length === 1 ? { target: descriptors[0].ac ?? undefined } : {}) }, { configure: false }, { data: origin() });
    attackMessage = rolls?.[0]?.parent ?? null;
    if (!rolls?.length) fail("dnd5e did not roll the attack");
    out.rolls.attack = rollSummary(rolls[0]);
    const system = attackMessage?.system ?? {};
    const damage = await used.rollDamage({ isCritical: rolls[0].isCritical === true, attackMode: system.mode ?? attackMode,
      ammunition: system.ammunitionItem ?? undefined, ability: system.ability ?? undefined }, { configure: false }, { data: origin() });
    damageMessage = damage?.[0]?.parent ?? null;
    if (damage?.length) out.rolls.damage = damage.map(rollSummary);
  } else if (["save", "check"].includes(used.type)) {
    if (docs.some(d => !d.token)) notes.push("Bare actor targets: dnd5e records saving-throw and check outcomes per token only.");
    tests = await rollTargetTests(used, usageMessage, docs, used.type);
    out.rolls[used.type] = Object.fromEntries(Object.entries({ ability: tests.ability, skill: tests.skill, tool: tests.tool, dc: tests.dc })
      .filter(([, v]) => v !== null && v !== undefined));
  }
  if (["damage", "heal", "save"].includes(used.type)) {
    const damage = await used.rollDamage({}, { configure: false }, { data: origin() });
    damageMessage = damage?.[0]?.parent ?? null;
    if (damage?.length) out.rolls[used.type === "heal" ? "healing" : "damage"] = damage.map(rollSummary);
  }
  if (used.type === "utility" && used.roll?.formula) {
    const rolls = await used.rollFormula({}, { configure: false }, { data: origin() });
    if (rolls?.length) out.rolls.formula = rollSummary(rolls[0]);
  }

  // Per-target outcome and the damage tray's default application. Nothing is applied here.
  const effects = await usageMessage.system.getEffects?.() ?? [];
  const self = !docs.length && effects.length && (used.target?.affects?.type === "self" || used.range?.units === "self");
  const rowsFor = self ? [{ uuid: actor.uuid, token: null, actor, name: actor.name }] : docs;
  if (!rowsFor.length) return { ...out, targets: [], proposal: null };
  const tray = damageMessage ? damageTray(damageMessage) : null;
  const evaluated = attackMessage?.system.evaluatedTargets ?? [];
  const attackVisibility = dnd5e.settings?.attackRollVisibility ?? game.settings.get("dnd5e", "attackRollVisibility");
  const challengeVisibility = dnd5e.settings?.challengeVisibility ?? game.settings.get("dnd5e", "challengeVisibility");
  const rows = [], entries = [];
  for (const d of rowsFor) {
    const observed = game.user.isGM || d.actor.testUserPermission(game.user, "OBSERVER");
    const full = { target: d.name, uuid: d.uuid };
    let landed = true;
    const hit = evaluated.find(t => (d.token ? t.token === d.token.uuid : t.actor === d.actor.uuid));
    if (attackMessage && hit) {
      landed = !hit.isMiss;
      full.attack = { total: out.rolls.attack.total, ac: hit.ac, hit: !hit.isMiss, critical: out.rolls.attack.critical };
    }
    const test = tests?.results.get(d.uuid);
    if (test) {
      full[used.type] = { ability: tests.ability, ...(tests.skill ? { skill: tests.skill } : {}), dc: tests.dc, ...test };
      if (test.success === false || test.success === true) landed = !test.success;
    }
    let multiplier;
    if (tray) {
      const options = tray.getMergedOptions(targetKey(d));
      multiplier = options.multiplier;
      const calc = tray.calculateDamage(d.actor, options);
      const healing = damageMessage.system.isHealing;
      full[healing ? "healing" : "damage"] = { rolled: tray.damages.reduce((t, x) => t + x.value, 0),
        applied: healing ? -calc.total : calc.total, temp: calc.temp, ...(multiplier !== 1 ? { multiplier } : {}),
        changes: changesOf(calc) };
    }
    if (effects.length) full.effects = effects.map(e => e.name);
    if (observed) full.hp = `${d.actor.system.attributes?.hp?.value}/${d.actor.system.attributes?.hp?.effectiveMax}`;
    const healingCard = !!damageMessage?.system.isHealing;
    const applyDamage = !!tray && (healingCard || landed || !attackMessage);
    const applyEffects = effects.length > 0 && (landed || !(attackMessage || tests));
    full.apply = { damage: applyDamage, effects: applyEffects };
    entries.push({ uuid: d.uuid, target: d.name, damage: applyDamage, effects: applyEffects });
    rows.push(observed ? full : redact(full, { attackVisibility, challengeVisibility }));
  }
  // A proposal exists when there is something dnd5e could apply (a damage or healing card, effects), even if every
  // default says "do not apply" (e.g. all attacks missed): the caller may still override.
  return { ...out, targets: rows,
    proposal: tray || effects.length ? { usage: usageMessage.id, damage: damageMessage?.id ?? null, item: item.name, entries, self: !!self } : null };
}

/**
 * What a player reads about a target they cannot observe, following dnd5e's chat cards: hit or miss only if attack
 * results are shown (AttackMessageData: AC only with "all"), saving-throw results only with challenge visibility "all",
 * never the target's hit points or the damage adjusted by its defences.
 */
function redact(row, { attackVisibility, challengeVisibility }) {
  const r = { target: row.target, uuid: row.uuid };
  if (row.attack) {
    r.attack = { total: row.attack.total, critical: row.attack.critical };
    if (attackVisibility !== "none") r.attack.hit = row.attack.hit;
    if (attackVisibility === "all") r.attack.ac = row.attack.ac;
  }
  for (const k of ["save", "check"]) {
    if (!row[k]) continue;
    r[k] = row[k].pending ? row[k] : { ability: row[k].ability, dc: row[k].dc, ...(challengeVisibility === "all" ? { total: row[k].total, success: row[k].success } : {}) };
  }
  if (row.damage) r.damage = { rolled: row.damage.rolled };
  if (row.healing) r.healing = { rolled: row.healing.rolled };
  if (row.effects) r.effects = row.effects;
  return r;
}

/** Concentration begun by the use (recorded on the card) and the concentration dnd5e ended to make room for it. */
function concentrationOf(effects = [], message) {
  const begun = message.system.concentration;
  const concentrating = (effects ?? []).filter(e => e.statuses?.has?.(CONFIG.specialStatusEffects.CONCENTRATING));
  if (!concentrating.length) return null;
  return { started: concentrating.find(e => e.id === begun)?.name ?? null, ended: concentrating.filter(e => e.id !== begun).map(e => e.name) };
}

/** Consumption recorded by dnd5e on the usage card (ActorDeltasField), with item names. */
function describeDeltas(actor, deltas) {
  if (!deltas) return [];
  const out = (deltas.actor ?? []).map(({ keyPath, delta }) => ({ target: actor.name, path: keyPath, delta }));
  for (const [id, changes] of Object.entries(deltas.item ?? {})) {
    for (const { keyPath, delta } of changes) out.push({ target: actor.items.get(id)?.name ?? id, path: keyPath, delta });
  }
  return out;
}

/* -------------------------------------------- */
/*  Damage application                          */
/* -------------------------------------------- */

/**
 * Apply a proposal (dnd5e's damage tray: Actor5e#applyDamage with the card's damages and options, effects through the
 * effect tray) or explicit values (Actor5e#applyDamage). Foundry decides who may update each target.
 */
async function applyDamage({ usage, damage, entries = [], manual = [] }) {
  const usageMessage = usage ? game.messages.get(usage) : null;
  if (usage && !usageMessage) throw new ActionError("The chat card of this proposal no longer exists");
  const damageMessage = damage ? game.messages.get(damage) : null;
  if (damage && !damageMessage) throw new ActionError("The damage card of this proposal no longer exists");
  const tray = damageMessage ? damageTray(damageMessage) : null;
  const effects = usageMessage ? (await usageMessage.system.getEffects?.() ?? []) : [];
  const effectApplier = effects.length ? effectTray(usageMessage) : null;
  const report = [];
  const hpOf = actor => ({ value: actor.system.attributes?.hp?.value, temp: actor.system.attributes?.hp?.temp ?? 0,
    max: actor.system.attributes?.hp?.effectiveMax });
  const apply = async (entry, change) => {
    try {
      const [d] = await targetDocuments([{ uuid: entry.uuid, label: entry.target }]);
      if (!d.actor.canUserModify(game.user, "update")) throw new ActionError("Foundry does not let this user update the target");
      const before = hpOf(d.actor);
      const done = await change(d);
      const after = hpOf(d.actor);
      report.push({ target: d.name, uuid: d.uuid, hp: { before, after }, ...done });
    } catch (e) { report.push({ target: entry.target ?? entry.uuid, uuid: entry.uuid, error: e.message }); }
  };
  for (const entry of entries) {
    await apply(entry, async d => {
      const done = {};
      if (entry.damage && tray) {
        const options = tray.getMergedOptions(targetKey(d));
        if (entry.multiplier !== undefined) options.multiplier = entry.multiplier;
        await d.actor.applyDamage(tray.damages, { ...options, isDelta: true, origin: damageMessage });
        done.multiplier = options.multiplier;
      }
      if (entry.effects && effectApplier) {
        done.effects = [];
        for (const effect of effects) { await effectApplier._applyEffectToActor(effect, d.actor); done.effects.push(effect.name); }
      }
      return done;
    });
  }
  for (const entry of manual) {
    await apply(entry, async d => {
      const damages = [];
      if (entry.damage) damages.push({ value: entry.damage, ...(entry.damage_type ? { type: entry.damage_type } : {}) });
      if (entry.healing) damages.push({ value: entry.healing, type: "healing" });
      if (entry.temp) damages.push({ value: entry.temp, type: "temphp" });
      // Untyped damage is applied as is (dnd5e's own numeric damage ignores defences); a damage type lets dnd5e apply them.
      await d.actor.applyDamage(damages, { isDelta: true, ...(entry.damage && !entry.damage_type ? { ignore: true } : {}) });
      return { manual: true };
    });
  }
  return { status: "applied", applied: report };
}

/* -------------------------------------------- */
/*  Item state (edit_actor)                     */
/* -------------------------------------------- */

const preparationOf = actor => Object.entries(actor.spellcastingClasses ?? {}).map(([id, c]) => ({ class: id,
  prepared: c.system.spellcasting?.preparation?.value ?? null, max: c.system.spellcasting?.preparation?.max ?? null }));

/**
 * Equipped state, inventory quantities and spell preparation, written through the item documents so that dnd5e's
 * document lifecycle runs. The preview applies the same changes to an in-memory actor clone and reads dnd5e's
 * prepared-spell counts from it; a change that raises a class above dnd5e's preparation maximum is refused.
 */
// Validate the observed edit basis after asynchronous source/permission checks.
// This catches local drift; it is not a Foundry database CAS or server lock.
export function assertNativeEditBasis({runtime,actor,principal,observed}) {
  const user=runtime.user;
  if(!user||user.id!==principal.id||user.role!==principal.role||
     user.isGM!==principal.isGM||runtime.actors.get(actor.id)!==actor||
     !actor.isOwner||!actor.canUserModify(user,"update"))
    throw new ActionError("Actor identity or permission changed during native edit");
  for(const entry of observed){
    const current=actor.items.get(entry.item.id);
    if(current!==entry.item||!current.isOwner||current.type!==entry.type||
       current.system?.[entry.field]!==entry.rawBefore||
       (entry.field==="prepared"&&(current.system?.method!==entry.method||current.system?.level!==entry.level)))
      throw new ActionError("Item state or ownership changed during native edit");
  }
}

async function editItems({ actorId, equipment = {}, prepared = {}, quantities = {}, apply = false }, { fail }) {
  const actor = ownedActor(actorId);
  const principal={id:game.user.id,role:game.user.role,isGM:game.user.isGM};
  const updates = new Map(), changes = [], observed=[];
  const observe=(item,field)=>observed.push({item,type:item.type,field,rawBefore:item.system[field],
    ...(field==="prepared"?{method:item.system.method,level:item.system.level}:{})});
  const assertBasis=()=>assertNativeEditBasis({runtime:game,actor,principal,observed});
  const set = (item, field, before, after) => {
    if (before === after) return;
    updates.set(item.id, { ...(updates.get(item.id) ?? { _id: item.id }), [`system.${field}`]: after });
    changes.push({ item: item.id, name: item.name, field, before, after });
  };
  const get = id => actor.items.get(id) ?? fail(`No item ${id} on this actor`);
  for (const [id, on] of Object.entries(equipment)) {
    const item = get(id);
    if (!("equipped" in (item.system ?? {}))) fail(`${item.name} cannot be equipped`);
    observe(item,"equipped");
    set(item, "equipped", Boolean(item.system.equipped), on);
  }
  for (const [id, quantity] of Object.entries(quantities)) {
    const item = get(id);
    if (!("quantity" in (item.system ?? {}))) fail(`${item.name} has no quantity`);
    if (quantity > item.system.quantity && !game.user.isGM) fail(`Only a Gamemaster may increase the quantity of ${item.name}`);
    observe(item,"quantity");
    set(item, "quantity", item.system.quantity, quantity);
  }
  const ALWAYS = CONFIG.DND5E.spellPreparationStates?.always?.value ?? 2;
  for (const [id, on] of Object.entries(prepared)) {
    const item = get(id);
    if (item.type !== "spell") fail(`${item.name} is not a spell`);
    observe(item,"prepared");
    const proof=await checkRuntimeOwned(item,game.user,fromUuid,"spells");if(proof.blocking)fail(proof.code);
    assertBasis();
    if (item.system.prepared === ALWAYS) fail(`${item.name} is always prepared`);
    if (!(item.system.level > 0) || !CONFIG.DND5E.spellcasting?.[item.system.method]?.prepares) {
      fail(`${item.name} is not prepared through its spellcasting method`);
    }
    set(item, "prepared", Number(item.system.prepared) || 0, on ? 1 : 0);
  }
  const list = [...updates.values()];
  assertBasis();
  if (!list.length) return { status: "no_change", changes, preparation: preparationOf(actor) };
  // Preview and commit use the same exact admission checks. After every
  // await, detect drift in all touched values, not just the current item.
  for(const u of list){
    const current=actor.items.get(u._id);
    const domain=current?.type==="spell"?"spells":"equipment";
    const proof=await checkRuntimeOwned(current,game.user,fromUuid,domain);
    if(proof.blocking)fail(proof.code);
    assertBasis();
  }
  // Compute preparation on the current native clone after the last await.
  const clone = actor.clone({}, { keepId: true });
  for (const { _id, ...data } of list) clone.items.get(_id).updateSource(data);
  clone.reset();
  const before = preparationOf(actor), after = preparationOf(clone);
  const over = after.filter(c => c.max !== null && c.prepared > c.max && c.prepared > (before.find(b => b.class === c.class)?.prepared ?? 0));
  if (over.length) fail(`More spells prepared than dnd5e's maximum: ${over.map(c => `${c.class} ${c.prepared}/${c.max}`).join(", ")}`);
  const context=preparationContext({changes:changes.some(c=>c.field==="prepared")});
  if(apply&&context.blocking)return refusal(report([context]));
  if (!apply) return { status: "preview", changes, preparation: after, compliance:report([context]) };
  assertBasis();
  await actor.updateEmbeddedDocuments("Item", list);
  return { status: "committed", changes, preparation: preparationOf(actor) };
}

/* -------------------------------------------- */

const ACTIONS = { sheet: readSheet, roll: rollFormula, check: rollCheck, rest, use: useActivity, damage: applyDamage, edit: editItems };

export async function runAction(request) {
  const action = Object.hasOwn(ACTIONS, request.action) ? ACTIONS[request.action] : null;
  if (!action) throw new ActionError(`Unknown native action: ${request.action}`);
  if (request.action === "sheet") {
    const sheet = action(request);
    if (request.compliance === true) {
      // Internal typed read, never a new public action or permission. readSheet already checked OBSERVER.
      const actor = game.actors.get(request.actorId);
      try {
        sheet.compliance_evidence = await auditNativeEvidence(actor, { user: game.user, resolve: fromUuid });
      } catch {
        // Do not leak source resolution errors or turn an incomplete audit into a pass.
        sheet.compliance_evidence = { status: "NON_VERIFIABLE", diagnostics: [{
          code: "native_evidence_unavailable", status: "NON_VERIFIABLE", severity: "unverified",
          rule: "Native caller-scoped evidence", blocking: true
        }] };
      }
    }
    return sheet;
  }
  const mode = request.mode ?? "public";
  if (!MESSAGE_MODES.has(mode)) throw new ActionError(`Unknown message mode: ${mode}`);
  return headless(context => action(request, context), { mode });
}
