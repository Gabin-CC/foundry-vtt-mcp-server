// Recorded choices of an existing character, given back to dnd5e's own steps. The source is read as dnd5e stores
// it: the `value` of each advancement on the source's items (traits chosen, items added per level, hit points per
// level, ability score improvements, size), the items and spells it has and its sheet's proficiencies. A step is
// answered only when the source designates options that the step offers; the answer then goes through the same checks
// as a player's decision. Otherwise the step stays a decision for the player. Nothing is invented.
//
// Where the evidence lives elsewhere than in the new character's documents:
// - a step of an item granted by another (e.g. a species' feat) uses the records of the granting item when the granted
//   item has none of its own (the source may model the same choice on the species itself);
// - a trait choice without a record takes what the source's sheet has (skills, expertise, tools, languages, weapon
//   masteries…) when exactly as many of the offered options are on it; a group with a single possible answer is filled;
// - an ability score improvement without a record is inferred only if a unique offered feat matches;
// - surplus item choices and recorded replacements are left to the player, never assigned by listing order.
//   The existing recovered marker does not itself certify the historical provenance of an inferred choice.

import {exactOwnedRef} from "./source-policy.mjs";

const slug = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// dnd5e drops "of"/"the" from some identifiers (circle-land vs circle-of-the-land): compare without them, and without
// a trailing edition marker ("Chantelame (2024)", bladesinger-2024).
export const loose = s => {
  const words = slug(s).split("-").filter(w => w && !["of", "the"].includes(w));
  if (["2014", "2024"].includes(words.at(-1))) words.pop();
  return words.join("-");
};
// Every name a document is known by: dnd5e identifier, original (untranslated) name, displayed name.
const namesOf = doc => new Set([doc?.system?.identifier, doc?.flags?.babele?.originalName, doc?.name]
  .filter(Boolean).map(loose).filter(Boolean));
// A source document may carry its family in its name ("Fighting Style: Archery", "Elf; High Elf Lineage",
// "Elven Lineage (High Elf)"): it is also known by the part after the last separator and by the part in parentheses.
const sourceNamesOf = doc => {
  const names = namesOf(doc);
  for (const n of [doc?.name, doc?.flags?.babele?.originalName].filter(Boolean).map(String)) {
    const parts = [n.split(/[:;]/).at(-1), n.match(/\(([^()]+)\)\s*$/)?.[1]];
    for (const part of parts) if (part && part !== n && loose(part)) names.add(loose(part));
  }
  return names;
};
const SINGLETONS = new Set(["race", "background"]);

// Trait keys on the source's sheet, by degree (the advancement's mode) and category, as dnd5e keys them
// ("skills:acr", "tool:art:calligrapher", "languages:standard:elvish", "weapon:mar:longbow"...): the last segment.
function sheetTraits(source) {
  const sys = source.system ?? {}, t = sys.traits ?? {};
  const proficient = {}, expertise = {}, mastery = {};
  const add = (map, category, id) => { if (id) (map[category] ??= new Set()).add(String(id)); };
  for (const [k, s] of Object.entries(sys.skills ?? {})) { if (s?.value >= 1) add(proficient, "skills", k); if (s?.value >= 2) add(expertise, "skills", k); }
  for (const [k, s] of Object.entries(sys.tools ?? {})) { if (s?.value >= 1) add(proficient, "tool", k); if (s?.value >= 2) add(expertise, "tool", k); }
  for (const [k, a] of Object.entries(sys.abilities ?? {})) if (a?.proficient >= 1) add(proficient, "saves", k);
  for (const id of t.languages?.value ?? []) add(proficient, "languages", id);
  for (const id of t.weaponProf?.value ?? []) add(proficient, "weapon", id);
  for (const id of t.weaponProf?.mastery?.value ?? []) add(mastery, "weapon", id);
  for (const id of t.armorProf?.value ?? []) add(proficient, "armor", id);
  for (const category of ["dr", "di", "dv", "ci"]) for (const id of t[category]?.value ?? []) add(proficient, category, id);
  return { default: proficient, expertise, forcedExpertise: expertise, mastery };
}

/** Index of what the source character recorded. */
export function recordFrom(source) {
  const advancements = [];
  const items = new Map(), itemRefs = new Map();
  for (const item of source.items) {
    const names = sourceNamesOf(item);
    items.set(item.id, names); itemRefs.set(item.id, exactOwnedRef(item));
    for (const adv of item.system?.advancement?.values?.() ?? []) {
      advancements.push({ sourceUuid:exactOwnedRef(item), advancementId:adv.id??adv._id??null, itemType: item.type, names, classId: item.system?.classIdentifier ?? null,
        type: adv.constructor.typeName, level: adv.level ?? null, mode: adv.configuration?.mode ?? null,
        value: adv.value?.toObject?.() ?? adv.value ?? {} });
    }
  }
  // Names of the source's documents per document type (a feat and a spell may share a translated name), and those
  // of its feats proper (not class features).
  const ownedByType = new Map();
  for (const item of source.items) {
    const set = ownedByType.get(item.type) ?? new Set();
    for (const n of items.get(item.id)) set.add(n);
    ownedByType.set(item.type, set);
  }
  const featItems = source.items.filter(i => i.type === "feat" && i.system?.type?.value === "feat");
  const feats = new Set(featItems.flatMap(i => [...items.get(i.id)]));
  // Origin feats normally come from a background or a species: an improvement step takes the other feats first.
  const originFeats = new Set(featItems.filter(i => i.system?.type?.subtype === "origin").flatMap(i => [...items.get(i.id)]));
  // kind: what granted the spell, from dnd5e's sourceItem ("class:wizard", "race:elf", "feat:magic-initiate"...).
  const spells = source.itemTypes.spell.map(s => ({ names: namesOf(s), level: s.system.level,
    prepared: s.system.prepared, classId: s.system.classIdentifier ?? null, ability: s.system.ability || null,
    kind: String(s.system.sourceItem ?? "").split(":")[0] }));
  const subclasses = source.itemTypes.subclass.map(s => ({ classId: s.system.classIdentifier, names: sourceNamesOf(s) }));
  return { id: source.id, name: source.name, advancements, items, itemRefs, ownedByType, feats, originFeats, spells, subclasses, sheet: sheetTraits(source) };
}

const optionNames = option => {
  const names = namesOf(fromUuidSync(option.uuid));
  if (option.name) names.add(loose(option.name));
  return names;
};
const meets = (names, wanted) => [...names].some(n => wanted?.has(n));
const CLASS_KINDS = new Set(["class", "subclass"]);
// Spells the source has that a step may designate: those of its classes for a class step, the others otherwise (a
// species' or a feat's spell choice is not answered with the source's class spells).
const spellsFor = (step, record) => record.spells.filter(s => CLASS_KINDS.has(step.item?.type) || !CLASS_KINDS.has(s.kind));
// Whether the source has a document of the option's type known by one of the option's names.
const ownedOption = (record, option, step) => {
  const type = fromUuidSync(option.uuid)?.type;
  if (type === "spell") return spellsFor(step, record).some(s => meets(optionNames(option), s.names));
  return meets(optionNames(option), type ? record.ownedByType.get(type)
    : new Set([...record.ownedByType.values()].flatMap(set => [...set])));
};

// Spellcasting ability for granted spells: the one the source records for the step's spells, else the single one
// of the source's spells granted by the same kind of item (e.g. its species' spells); never a guess between several.
function spellAbility(step, record, recorded, candidates) {
  const recordedAbilities = new Set(recorded.map(a => a.value?.ability).filter(Boolean));
  if (recordedAbilities.size) return recordedAbilities.size === 1 ? [...recordedAbilities][0] : undefined;
  const granted = spellsFor(step, record).filter(s => s.ability && !CLASS_KINDS.has(s.kind));
  let abilities = new Set(granted.filter(s => candidates.some(c => meets(optionNames(c), s.names))).map(s => s.ability));
  if (!abilities.size) {
    const kind = step.origin?.type ?? step.item?.type;
    abilities = new Set(granted.filter(s => s.kind === kind).map(s => s.ability));
  }
  return abilities.size === 1 ? [...abilities][0] : undefined;
}

// Advancements recorded on the source item that plays the same role as the step's item: the same species or
// background (one per character), the same class, a subclass of the same class, the same feat.
function recordedFor(step, record) {
  const sameRole = item => a => {
    if (a.type !== step.type || a.itemType !== item.type) return false;
    if (SINGLETONS.has(item.type)) return true;
    if (item.type === "subclass" && item.classIdentifier) return a.classId === item.classIdentifier;
    return meets(a.names, new Set([item.identifier, item.name].filter(Boolean).map(loose)));
  };
  const own = record.advancements.filter(sameRole(step.item ?? {}));
  return own.length || !step.origin ? own : record.advancements.filter(sameRole(step.origin));
}

// Fill each group of a trait step with the keys `has` designates: exactly the group's count (exact), at least the
// count (otherwise), or every option when the group offers no alternative.
function fillGroups(step, has, { exact }) {
  const chosen = [];
  for (const group of step.choices ?? []) {
    const keys = group.options.map(o => o.key).filter(k => !chosen.includes(k));
    if (keys.length === group.count) { chosen.push(...keys); continue; }
    const picks = keys.filter(has);
    if (exact ? picks.length !== group.count : picks.length < group.count) return undefined;
    chosen.push(...picks.slice(0, group.count));
  }
  return chosen.length ? { chosen } : undefined;
}

function trait(step, recorded, record) {
  const fromRecord = list => {
    const keys = new Set(list.flatMap(a => a.value?.chosen ?? []));
    return list.length ? fillGroups(step, k => keys.has(k), { exact: true }) : undefined;
  };
  // Same kind of trait advancement (proficiency, expertise, mastery…); this level's own record first; then the sheet.
  const same = recorded.filter(a => !step.mode || !a.mode || a.mode === step.mode);
  const sheet = record.sheet?.[step.mode ?? "default"];
  const onSheet = k => { const [category, ...rest] = k.split(":"); return !!sheet?.[category]?.has(rest.at(-1)); };
  const atLevel = same.filter(a => a.level === step.level);
  if (atLevel.length) return fromRecord(atLevel);
  return fromRecord(same) ?? (sheet ? fillGroups(step, onSheet, { exact: true }) : undefined);
}

function itemChoice(step, recorded, record) {
  // Replaying a historical replacement requires the original and new selection, not just the final sheet.
  if (recorded.some(a => a.value?.replaced?.[step.level])) return undefined;
  if (step.replacement_allowed && !recorded.some(a => Object.hasOwn(a.value?.added ?? {}, step.level))) return undefined;
  const options = [...(step.pool ?? []), ...(step.compendium ?? [])].filter(o => !o.unavailable && (!o.owned || o.repeatable === true));
  const pick = test => [...new Set(options.filter(test).map(o => o.uuid))];
  // The items the source added at this very level (dnd5e records them per level), else any item it has.
  const atLevel = new Set(recorded.flatMap(a => Object.keys(a.value?.added?.[step.level] ?? {}))
    .flatMap(id => [...(record.items.get(id) ?? [])]));
  let selected = pick(o => meets(optionNames(o), atLevel));
  if (atLevel.size && selected.length !== step.count) return undefined;
  if (selected.length !== step.count) {
    // A surplus is ambiguous even if later levels offer the same advancement. The final sheet
    // cannot establish at which level each option was acquired.
    const owned = pick(o => ownedOption(record, o, step));
    if (owned.length !== step.count) return undefined;
    selected = owned;
  }
  if (selected.length < step.count) return undefined;
  const decision = { selected };
  if (step.spell_abilities?.length > 1) {
    const ability = spellAbility(step, record, recorded, options.filter(o => selected.includes(o.uuid)));
    if (!step.spell_abilities.includes(ability)) return undefined;
    decision.ability = ability;
  }
  return decision;
}

function itemGrant(step, recorded, record) {
  const decision = { selected: step.items.filter(i => !i.optional || ownedOption(record, i, step)).map(i => i.uuid) };
  if (step.spell_abilities?.length > 1) {
    const ability = spellAbility(step, record, recorded, step.items);
    if (!step.spell_abilities.includes(ability)) return undefined;
    decision.ability = ability;
  }
  return decision;
}

function asi(step, recorded, record) {
  const atLevel = recorded.filter(a => a.level === step.level);
  if (atLevel.length > 1) return undefined;
  const value = atLevel[0]?.value;
  if (value?.type === "asi") {
    // dnd5e stores the whole increase, fixed part included; the decision carries the chosen part only. A record
    // without its increases (an improvement was taken, its values are lost) is left to the player.
    const assignments = {};
    for (const [k, n] of Object.entries(value.assignments ?? {})) {
      const chosen = Number(n) - Number(step.fixed?.[k] ?? 0);
      if (chosen > 0) assignments[k] = chosen;
    }
    return Object.keys(assignments).length ? { type: "asi", assignments } : undefined;
  }
  if (value?.type !== "feat") {
    // No usable record: a feat the source has and the new character does not, among those offered.
    if (!step.allow_feat) return undefined;
    const candidates = (step.feats ?? []).filter(o => (!o.owned || o.repeatable === true) && meets(optionNames(o), record.feats));
    return candidates.length === 1 ? { type: "feat", uuid: candidates[0].uuid } : undefined;
  }
  // value.feat: { <item id on the source>: <compendium source> }.
  const wanted = new Set();
  for (const [id, uuid] of Object.entries(value.feat ?? {})) {
    for (const n of record.items.get(id) ?? []) wanted.add(n);
    for (const n of namesOf(uuid ? fromUuidSync(uuid) : null)) wanted.add(n);
  }
  const options = (step.feats ?? []).filter(o => meets(optionNames(o), wanted));
  return options.length === 1 ? { type: "feat", uuid: options[0].uuid } : undefined;
}

/** Decision for a dnd5e step (driver description) from the record, or undefined. */
export function recoverDecision(step, record, { hp } = {}) {
  const recorded = record ? recordedFor(step, record) : [];
  switch (step.type) {
    case "Trait": return record ? trait(step, recorded, record) : undefined;
    case "ItemChoice": return record ? itemChoice(step, recorded, record) : undefined;
    case "ItemGrant": return record ? itemGrant(step, recorded, record) : undefined;
    case "Subclass": {
      if (!record) return undefined;
      const mine = record.subclasses.filter(s => !s.classId || s.classId === step.item?.identifier);
      const options = (step.options ?? []).filter(o => mine.some(s => meets(optionNames(o), s.names)));
      return options.length === 1 ? { uuid: options[0].uuid } : undefined;
    }
    case "HitPoints": {
      // The value the source recorded for this class level; else the requested mode (average or maximum).
      const values = new Set(recorded.map(a => a.value?.[step.level]).filter(v => v !== undefined && v !== null));
      if (values.size > 1) return undefined;
      const v = [...values][0] ?? hp;
      if (v === "max") return { [step.level]: step.faces };
      if (v === "avg") return { [step.level]: "avg" };
      return Number.isInteger(v) ? { [step.level]: v } : undefined;
    }
    case "AbilityScoreImprovement": return record ? asi(step, recorded, record) : undefined;
    case "Size": {
      const sizes = new Set(recorded.map(a => a.value?.size).filter(Boolean));
      const size = [...sizes][0];
      return sizes.size === 1 && step.sizes?.includes(size) ? { size } : undefined;
    }
    default: return undefined;
  }
}

/**
 * Spellbook decision (native spellbook) from the source's spells of the same class, or undefined. Answered only
 * when the source designates exactly as many of the offered spells as the decision asks: picking among more, or
 * completing fewer, is the player's choice.
 */
export function recoverSpellbook(decision, record) {
  if (!record) return undefined;
  const mine = record.spells.filter(s => s.classId === decision.class);
  const wanted = decision.kind === "cantrips" ? mine.filter(s => s.level === 0)
    : decision.kind === "prepared" ? mine.filter(s => s.level > 0 && s.prepared === 1)
    : mine.filter(s => s.level > 0);
  const names = new Set(wanted.flatMap(s => [...s.names]));
  const picks = [...new Set(decision.options.filter(o => names.has(loose(o.identifier)) || names.has(loose(o.name)))
    .map(o => o.identifier))];
  return picks.length === decision.count ? picks : undefined;
}

// Exact historical evidence is deliberately narrower than a plausible
// reconstruction. No name, translated label, edition-stripped identifier,
// sheet proficiency, or final spell inventory may silently become a choice.
function exactRecordedChoice(step, record) {
  if (!record || !step.item?.source || !step.advancement_id) return undefined;
  const matches = record.advancements.filter(a=>a.sourceUuid===step.item.source &&
    a.advancementId===step.advancement_id && a.type===step.type && a.itemType===step.item.type);
  if(matches.length!==1)return undefined;
  const a=matches[0], v=a.value??{};
  const sameLevel=a.level===step.level;
  const refs = (mapping, options) => {
    if(!mapping || typeof mapping!=="object" || Array.isArray(mapping))return undefined;
    const pairs=Object.entries(mapping);
    if(pairs.some(([id,uuid])=>typeof uuid!=="string" || record.itemRefs?.get(id)!==uuid ||
      !options.some(o=>o.uuid===uuid&&!o.unavailable)))return undefined;
    return pairs.map(([,uuid])=>uuid);
  };
  const ability = decision => {
    if((step.spell_abilities??[]).length>1){
      if(!step.spell_abilities.includes(v.ability))return undefined;
      decision.ability=v.ability;
    }
    return decision;
  };
  switch(step.type){
    case "HitPoints": {
      if(!Object.hasOwn(v,step.level))return undefined;
      const n=v[step.level];
      return n==="avg"?{[step.level]:"avg"}:n==="max"?{[step.level]:step.faces}:
        Number.isInteger(n)?{[step.level]:n}:undefined;
    }
    case "Trait": {
      if(!sameLevel||a.mode!==step.mode||!Array.isArray(v.chosen))return undefined;
      if(step.native_ui===true){
        const prior=step.native_prior_chosen,initial=step.native_initial_chosen;
        if(!Array.isArray(prior)||!Array.isArray(initial)||v.chosen.some(k=>typeof k!=="string"||!k)||new Set(v.chosen).size!==v.chosen.length||
           [...prior,...initial].some(k=>!v.chosen.includes(k)))return undefined;
        // Preserve recorded native order. Detached replay, not historical slot
        // matching, determines whether every choice is still offered.
        return {chosen:v.chosen.filter(k=>!prior.includes(k))};
      }
      const result=fillGroups(step,k=>v.chosen.includes(k),{exact:true});
      return result?.chosen.every(k=>v.chosen.includes(k))?result:undefined;
    }
    case "Size": return sameLevel&&step.sizes?.includes(v.size)?{size:v.size}:undefined;
    case "ItemChoice": {
      if(v.replaced?.[step.level]||!Object.hasOwn(v.added??{},step.level))return undefined;
      const selected=refs(v.added[step.level],[...(step.pool??[]),...(step.compendium??[])].filter(o=>!o.owned || o.repeatable === true));
      return selected?.length===step.count?ability({selected}):undefined;
    }
    case "ItemGrant": {
      if(!sameLevel)return undefined;
      const selected=refs(v.added,step.items??[]);
      return selected&&(step.items??[]).every(o=>o.optional||selected.includes(o.uuid))?ability({selected}):undefined;
    }
    case "AbilityScoreImprovement": {
      if(!sameLevel)return undefined;
      if(v.type==="asi"&&v.assignments&&typeof v.assignments==="object"){
        const assignments={};
        for(const [k,n] of Object.entries(v.assignments)){
          if(!Number.isInteger(n))return undefined;
          const chosen=n-(step.fixed?.[k]??0);
          if(chosen>0)assignments[k]=chosen;
        }
        return Object.keys(assignments).length?{type:"asi",assignments}:undefined;
      }
      if(v.type==="feat"){
        const selected=refs(v.feat,(step.feats??[]).filter(o=>!o.owned || o.repeatable === true));
        return selected?.length===1?{type:"feat",uuid:selected[0]}:undefined;
      }
      return undefined;
    }
    default:return undefined;
  }
}

// Only exact recorded choices or a caller-selected current HP policy may
// be applied automatically. Inference is returned to the user for confirmation.
export function recoveryAssessment(step, record, {hp}={}) {
  const exact=exactRecordedChoice(step,record);
  if(exact!==undefined)return {value:exact,auto:true,history:{provenance:"RECORDED",scope:"exact_source_advancement_level_choice",historical_fidelity:"UNPROVEN"}};
  if(step.type==="HitPoints" && ["avg","max"].includes(hp))
    return {value:{[step.level]:hp==="avg"?"avg":step.faces},auto:true,
      history:{provenance:"USER_SELECTED",scope:"current_hp_policy",historical_fidelity:"UNPROVEN"}};
  const candidate=record?recoverDecision(step,record):undefined;
  return candidate===undefined?undefined:{value:candidate,auto:false,
    history:{provenance:"INFERRED",scope:"historical_candidate_requires_confirmation",historical_fidelity:"UNPROVEN"}};
}

export function spellbookRecoverySuggestion(decision,record) {
  const candidate=recoverSpellbook(decision,record);
  return candidate===undefined?undefined:{decision:candidate,
    history:{provenance:"INFERRED",scope:"final_inventory_requires_confirmation",historical_fidelity:"UNPROVEN"}};
}

/** Source actor for recovery: readable by the requesting user. */
export function recoverySource(actorId) {
  if (!actorId) return null;
  const source = game.actors.get(actorId);
  if (!source || !source.testUserPermission(game.user, "OBSERVER")) throw new Error("choices_from: source actor unavailable");
  return recordFrom(source);
}
