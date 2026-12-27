import {valueDigest as nativeValueDigest,exactOwnedRef,readableDocument} from "./source-ref.mjs";
import {nativeSpellClassFacts} from "./spell-classes.mjs";
// Class spellbook completion with dnd5e's own data: the registered class spell lists, the spellcasting model's slot
// progression (each class counted as single-classed), the class preparation formula and dnd5e's prepared-spell
// count, and native spell creation (SpellData#_preCreate). Decisions that belong to the player (cantrips, prepared
// spells) are returned as `decision_required`, never filled in.
//
// MCP inventory policy, not a rest rule: FULL_LIST imports the list unprepared.
// Copies sharing an identifier are ranked (correctifs > world > other > dnd5e); equal rank stays ambiguous. SRD-only
// spells are left out of lists that have campaign copies (srdOnlyIdentifiers).
import { installAdvancementDriver } from "./advancement-driver.mjs";
import { spellbookRecoverySuggestion, recoverySource } from "./recovery.mjs";

const FULL_LIST = new Set(["cleric", "druid", "paladin", "ranger"]);
const ident = entry => entry.system?.identifier;
export const COPY_KEY = "spellbook:wizard:copy";
const brief = entry => ({ identifier: ident(entry), name: entry.name, level: entry.system?.level, uuid: entry.uuid });

const spellRank=uuid=>uuid.startsWith("Compendium.correctifs-dnd5e-2024.")?0:uuid.startsWith("Compendium.world.")?1:uuid.startsWith("Compendium.dnd5e.")?3:2;
// Only use fully resolved, individually admitted native documents. A shared
// identifier is a UI selection key, not proof of equivalence or correction lineage.
export function indexVerifiedSpellOptions(documents) {
  const candidates=new Map(), ambiguous=new Set();
  for(const entry of documents) {
    const id=ident(entry);
    if(typeof id!=="string"||!id||!entry.uuid||entry.type!=="spell"||!Number.isInteger(entry.system?.level)||entry.system.level<0||entry.system.level>9) continue;
    if(ambiguous.has(id)) continue;
    const previous=candidates.get(id);
    if(previous&&previous.uuid!==entry.uuid) {
      // Same spell in several packs (e.g. dnd5e's SRD list and the world's Plutonium import listed by the
      // correctifs module): the corrected copy wins, then the world's, then the system's. Equal rank is ambiguous.
      const [mine,theirs]=[spellRank(entry.uuid),spellRank(previous.uuid)];
      if(mine===theirs){candidates.delete(id);ambiguous.add(id);}
      else if(mine<theirs)candidates.set(id,entry);
      continue;
    }
    candidates.set(id,entry);
  }
  return {candidates,ambiguous};
}

// The registered class spell list supplies exact UUIDs (dnd5e's list plus the correctifs module's lists); each one is
// resolved as the caller and must be a readable spell of the list. Copies of one identifier are ranked by pack.
export async function collectSpellSourceOptions(list,{runtime=globalThis.game}={}){
  const admitted=[],ids=new Set(list.identifiers);
  let unresolved=0;
  for(const uuid of new Set(list.uuids)){
    const source=await readableDocument(uuid,runtime.user);
    const id=source&&ident(source);
    if(!source||source.type!=="spell"||typeof id!=="string"||!ids.has(id)||
       !Number.isInteger(source.system?.level)||source.system.level<0||source.system.level>9){unresolved++;continue;}
    admitted.push(source);
  }
  const {candidates,ambiguous}=indexVerifiedSpellOptions(admitted);
  const srdOnly=srdOnlyIdentifiers(candidates);
  for(const id of srdOnly)candidates.delete(id);
  const unlinked=[...ids].filter(id=>!candidates.has(id)&&!ambiguous.has(id)&&!srdOnly.includes(id)).length;
  return {candidates,ambiguous,unlinked,unresolved,srdOnly};
}

// dnd5e registers its SRD class lists in its own init hook and has no way to withdraw them; the correctifs module's
// lists add the campaign's books (Plutonium imports). The SRD renamed some book spells (e.g. "Hideous Laughter" for
// "Tasha's Hideous Laughter"), so the merged list holds both under different identifiers. When a list has campaign
// copies, a spell found only in the system's SRD pack is left out: the campaign's book copy is already offered.
export function srdOnlyIdentifiers(candidates){
  const entries=[...candidates.entries()];
  if(!entries.some(([,e])=>spellRank(e.uuid)<3))return [];
  return entries.filter(([,e])=>spellRank(e.uuid)===3).map(([id])=>id);
}

// Discovery gaps are reported as notes; they never block the options that resolved.
export function spellDiscoveryIssues({ambiguous,unlinked,unresolved,srdOnly=[]}){
  const notes=[];
  if(srdOnly.length)notes.push(`${srdOnly.length} spell(s) found only in dnd5e's SRD pack left out: the campaign list offers the book copies (${srdOnly.join(", ")})`);
  if(ambiguous.size)notes.push(`${ambiguous.size} spell identifier(s) have several different documents in the native list; left out`);
  if(unlinked)notes.push(`${unlinked} spell identifier(s) of the native list have no readable document`);
  if(unresolved)notes.push(`${unresolved} native list reference(s) could not be resolved for this user`);
  return {notes};
}

// A missing native option never reduces a required number of choices.
export function exactSpellDecision(plan, decision, picked) {
  const {key,count,options}=decision;
  if (new Set(options.map(o=>o.identifier)).size!==options.length) {
    plan.incomplete.push({key,required:count,reason:"native_spell_options_ambiguous"});
    return null;
  }
  if (options.length < count) {
    plan.incomplete.push({key,required:count,available:options.length,reason:"native_spell_options_missing"});
    return null;
  }
  if (picked === undefined) { plan.required.push(decision); return null; }
  if (!Array.isArray(picked) || new Set(picked).size !== picked.length || picked.length !== count ||
      picked.some(id=>!options.some(o=>o.identifier===id))) {
    plan.errors.push(`${key}: choose exactly ${count} different spell identifier(s) among the options.`);
    return null;
  }
  return picked.map(id=>options.find(o=>o.identifier===id));
}
// Only the registered, accessible spells are offered. Copying time and costs
// depend on play and features that this system does not report.
export function spellbookCopies(wanted, { accessible, taken, maxLevel }) {
  if (!Array.isArray(wanted) || !wanted.length || wanted.some(x => typeof x !== "string" || !x) || new Set(wanted).size !== wanted.length)
    return { copied: [], errors: [`${COPY_KEY}: a list of distinct spell identifiers`] };
  const pool = new Map(accessible.map(e => [ident(e), e]));
  const copied = [], errors = [];
  for (const id of wanted) {
    if (taken(id)) { errors.push(`${COPY_KEY}: ${id} is already in the spellbook or always prepared`); continue; }
    const e = pool.get(id);
    if (!e) { errors.push(`${COPY_KEY}: ${id} is not a Wizard spell of a level this Wizard can prepare (1-${maxLevel})`); continue; }
    copied.push(brief(e));
  }
  return { copied, errors, note: "Copying time and cost require table confirmation. No charge applied." };
}

// A ScaleValue belongs to the class content. Absent scale is unknown, never
// a reason to synthesize an entitlement from a final level or copied spells.
export function wizardBookDecision(plan, { scale, current, options, picked }) {
  const key = "spellbook:wizard:spellbook";
  const target = scale?.["spellbook-size"]?.value;
  const known = Number.isSafeInteger(target) && target >= 0;
  const count = known ? Math.max(0, target - current) : null;
  if (count === 0 && picked === undefined) return [];
  const decision = { key, kind: "spellbook", class: "wizard", count, size: current, options };
  if (known) return exactSpellDecision(plan, { ...decision, target }, picked);
  const note = "No spellbook-size scale. Confirm the additions with the player and GM, or use [] to confirm none.";
  plan.notes.push(note);
  if (picked === undefined) {
    plan.required.push({ ...decision, unverified: true, note });
    return null;
  }
  if (!Array.isArray(picked)) {
    plan.errors.push(key + ": expected an explicit list of spell identifiers");
    return null;
  }
  return exactSpellDecision(plan, { ...decision, count: picked.length }, picked);
}

async function planClass(actor, identifier, cls, choices) {
  // dnd5e's own view of the class's spellcasting (Item5e#spellcasting): the subclass's when the subclass casts
  // (Eldritch Knight, Arcane Trickster). Its spell list and cantrip scale are then the subclass's.
  const fact=nativeSpellClassFacts(actor,identifier,cls,{registry:dnd5e.registry.spellLists,models:CONFIG.DND5E.spellcasting});
  const {sc,listType,listId,list,maxLevel}=fact;
  const plan={class:identifier,...(listType==="subclass"?{subclass:listId}:{}),name:cls.name,type:sc?.type,add:[],prepare:[],required:[],errors:[],incomplete:[],notes:[]};
  if(!list||maxLevel===null){plan.errors.push("Native spell list or class-specific progression unavailable: "+identifier);return plan;}
  plan.max_spell_level=maxLevel;

  const discovery=await collectSpellSourceOptions(list);
  const {candidates}=discovery;
  plan.notes.push(...spellDiscoveryIssues(discovery).notes);
  const ordinaryClassSpells = actor.itemTypes.spell.filter(s => s.system.sourceItem === `class:${identifier}` && !s.flags?.dnd5e?.advancementOrigin);
  // A grant (including always-prepared spells) does not satisfy an ordinary class selection.
  const owned=new Map();
  for(const s of ordinaryClassSpells) if(ident(s)&&!owned.has(ident(s))) owned.set(ident(s),s);
  const states = CONFIG.DND5E.spellPreparationStates;
  // Spells the actor already has always prepared (subclass or feature grants, e.g. Light Domain's Daylight) are
  // neither added again unprepared nor offered as a preparation: dnd5e already counts them as prepared for free.
  const alwaysPrepared = new Set(actor.itemTypes.spell.filter(s => s.system.prepared === states.always?.value).map(ident).filter(Boolean));
  const accessible = [...candidates.values()].filter(e => e.system?.level >= 1 && e.system.level <= maxLevel && !alwaysPrepared.has(ident(e)));
  const addIds = new Set();

  if (FULL_LIST.has(identifier)) {
    for (const e of accessible) if (!owned.has(ident(e))) { plan.add.push(brief(e)); addIds.add(ident(e)); }
  }

  // Cantrips: the "cantrips-known" scale value of the item that casts (the class, or its casting subclass).
  const scale = actor.getRollData().scale?.[listId];
  const rawCantrips = scale?.["cantrips-known"]?.value;
  const cantripsTarget=Number.isInteger(rawCantrips)?rawCantrips:0;
  if(rawCantrips===undefined)plan.notes.push("Native cantrip scale absent; entitlement not verified.");
  const cantripsOwned = new Set(ordinaryClassSpells.filter(s => s.system.level === 0).map(s=>s.system.identifier)).size;
  const missingCantrips = cantripsTarget - cantripsOwned;
  if (missingCantrips > 0) {
    const key = `spellbook:${identifier}:cantrips`;
    const options = [...candidates.values()].filter(e => e.system?.level === 0 && !owned.has(ident(e))).map(brief);
    const selected = exactSpellDecision(plan,{key,kind:"cantrips",class:identifier,count:missingCantrips,options},choices[key]);
    for (const e of selected ?? []) {plan.add.push(e);addIds.add(e.identifier);}
  }

  if (identifier === "wizard") {
    const current = new Set(ordinaryClassSpells.filter(s => s.system.level >= 1).map(ident)).size;
    const options = accessible.filter(e => !owned.has(ident(e))).map(brief);
    const selected = wizardBookDecision(plan, { scale, current, options, picked: choices["spellbook:wizard:spellbook"] });
    if (!selected) return plan;
    for (const e of selected) { plan.add.push(e); addIds.add(e.identifier); }
    // Spells copied into the spellbook beyond the level-up ones (spellbookCopies).
    if (choices[COPY_KEY] !== undefined) {
      const { copied, errors, note } = spellbookCopies(choices[COPY_KEY], { accessible, taken: id => owned.has(id) || addIds.has(id) || alwaysPrepared.has(id), maxLevel });
      if (errors.length) { plan.errors.push(...errors); return plan; }
      for (const b of copied) { plan.add.push(b); addIds.add(b.identifier); }
      plan.notes.push(note);
    }
  }

  // Prepared spells: dnd5e's own count against the class preparation formula.
  const max = Number(sc.preparation?.max ?? 0), value = Number(sc.preparation?.value ?? 0);
  if (max > value) {
    const key = `spellbook:${identifier}:prepared`;
    const ownedOptions = [...new Map(ordinaryClassSpells.map(s=>[s.system.identifier,s])).values()].filter(s => s.system.level >= 1 && s.system.level <= maxLevel && s.system.prepared === states.unprepared.value && s.system.canPrepare)
      .map(s => ({ identifier: s.system.identifier, name: s.name, level: s.system.level, item: s.id }));
    const listOptions = identifier === "wizard" ? plan.add.filter(s => s.level >= 1)
      : accessible.filter(e => !owned.has(ident(e))).map(brief);
    const options = [...ownedOptions, ...listOptions];
    const selected = exactSpellDecision(plan,{key,kind:"prepared",class:identifier,count:max-value,prepared:value,max,options},choices[key]);
    for (const option of selected ?? []) {
      plan.prepare.push(option);
      if (!option.item && !addIds.has(option.identifier)) {plan.add.push(option);addIds.add(option.identifier);}
    }
  }
  return plan;
}

// Exact semantic plan, independent of newly generated embedded IDs or native
// registry ordering. This is a replay guard, not content certification.
export function spellPlanFingerprint(actor, plans) {
  const reference = (row, preparation=false) => {
    const uuid=row.item?exactOwnedRef(actor.items.get(row.item)):row.uuid;
    if(!uuid||typeof row.identifier!=="string"||!Number.isInteger(row.level))
      throw new Error("Native spell plan lacks an exact source");
    return {uuid,identifier:row.identifier,level:row.level,...(preparation?{owned:!!row.item}:{})};
  };
  const ordered = rows => rows.sort((a,b)=>a.uuid.localeCompare(b.uuid)||a.identifier.localeCompare(b.identifier)||a.level-b.level);
  return nativeValueDigest(plans.map(p=>({class:p.class,subclass:p.subclass??null,type:p.type??null,max:p.max_spell_level,
    add:ordered(p.add.map(s=>reference(s))),prepare:ordered(p.prepare.map(s=>reference(s,true)))
  })).sort((a,b)=>a.class.localeCompare(b.class)));
}

export async function runSpellbook({ actorId, choices = {}, apply = false, recover }) {
  const actor = game.actors.get(actorId);
  if (!actor || !actor.canUserModify(game.user, "update")) throw new Error("Actor ownership required");
  if (recover === actorId) throw new Error("choices_from must be another character");
  const preview=await spellbookFor(actor,choices,false,recoverySource(recover));
  if(!apply||preview.status!=="preview")return preview;
  return spellbookFor(actor,choices,true,null,{expectedPlan:preview.plan_fingerprint});
}

/**
 * Spellbook for an actor document: a persisted actor, or an in-memory clone for a preview (never applied).
 * record: another character's recorded spells (native-client/recovery.mjs), offered as suggestions.
 * expectedPlan: fingerprint of the preview being applied; a different plan is refused.
 */
export async function spellbookFor(actor, choices = {}, apply = false, record = null, {expectedPlan=null}={}) {
  if (actor.type !== "character") throw new Error("The native spellbook applies to characters");
  await installAdvancementDriver();   // waits for dnd5e's registries (spell lists) to be ready
  const known = new Set(Object.entries(actor.spellcastingClasses).map(([id]) => `spellbook:${id}:`));
  const stray = Object.keys(choices).filter(k => ![...known].some(prefix => k.startsWith(prefix)) || !(/:(cantrips|prepared|spellbook)$/.test(k) || k === COPY_KEY));
  if (stray.length) return { status: "invalid_decision", errors: [`Unknown decision key(s): ${stray.join(", ")}`] };

  const planAll = async current => {
    const list = [];
    for (const [id, cls] of Object.entries(actor.spellcastingClasses)) list.push(await planClass(actor, id, cls, current));
    return list;
  };
  const plans = await planAll(choices);
  // A final spell inventory does not establish historical acquisition or
  // preparation chronology. Offer matching candidates, never apply them.
  const suggestions = record ? plans.flatMap(p=>p.required).flatMap(d=>{
    const suggestion=spellbookRecoverySuggestion(d,record);
    return suggestion?[{key:d.key,...suggestion}]:[];
  }):[];
  const extra = suggestions.length?{recovery_suggestions:suggestions}:{};
  const summary = plans.map(p => ({ class: p.class, max_spell_level: p.max_spell_level, add: p.add.length,
    prepare: p.prepare.map(s => s.name), incomplete:p.incomplete, notes: p.notes }));
  const errors = plans.flatMap(p => p.errors);
  if (errors.length) return { status: "invalid_decision", errors, plan: summary, ...extra };
  const incomplete = plans.flatMap(p=>p.incomplete.map(i=>({...i,class:p.class})));
  if (incomplete.length) return {status:"incomplete",incomplete,plan:summary,...extra};
  const required = plans.flatMap(p => p.required);
  if (required.length) return { status: "decision_required", decisions: required, plan: summary, ...extra };
  let fingerprint;
  try { fingerprint=spellPlanFingerprint(actor,plans); }
  catch { return {status:"invalid_decision",errors:["native_spell_plan_exact_source_unavailable"],plan:summary,...extra}; }
  if(expectedPlan!==null&&fingerprint!==expectedPlan)
    return {status:"invalid_decision",errors:["native_spell_plan_changed_since_preview"],plan:summary,...extra};
  if (!apply) return { status: "preview", plan_fingerprint:fingerprint, plan: plans.map(p => ({ class: p.class, max_spell_level: p.max_spell_level,
    add: p.add.map(s => `${s.name} (${s.level})`), prepare: p.prepare.map(s => s.name), notes: p.notes })), ...extra };

  // Commit with dnd5e's own document workflow.
  const created = [], prepared = [], sources = new Map();
  // Revalidate all sources and preparation targets before the first spell write.
  for (const p of plans) {
    for (const s of p.add) {
      const source = await readableDocument(s.uuid);
      if (!source || source.type !== "spell" || source.system.level !== s.level || ident(source) !== s.identifier)
        throw new Error("Native spell source changed before apply");
      sources.set(s.uuid,source);
    }
    for (const s of p.prepare.filter(s=>s.item)) {
      const owned=actor.items.get(s.item);
      if (!owned?.isOwner || owned.system.sourceItem !== `class:${p.class}` || owned.system.identifier !== s.identifier || !owned.system.canPrepare || owned.system.prepared !== CONFIG.DND5E.spellPreparationStates.unprepared.value)
        throw new Error("Native spell preparation target changed before apply");
    }
  }
  if (!actor.canUserModify(game.user,"update")) throw new Error("Actor ownership changed before apply");
  const states=CONFIG.DND5E.spellPreparationStates;
  for (const p of plans) {
    const toPrepare = new Set(p.prepare.map(s => s.identifier));
    const data = [];
    for (const s of p.add) {
      const source=sources.get(s.uuid);
      const item = game.items.fromCompendium(source);
      // Compendium copies may store another preparation state (Plutonium imports: "always"): a class cantrip is
      // prepared (dnd5e's own default for a creature's cantrip), a list spell is prepared only if chosen.
      item.system = { ...item.system, sourceItem: `class:${p.class}`, method: p.type,
        prepared: s.level >= 1 && !toPrepare.has(s.identifier) ? states.unprepared.value : states.prepared.value };
      data.push(item);
    }
    if (data.length) {
      if(!actor.canUserModify(game.user,"update"))throw new Error("Actor permission changed");
      const docs=await actor.createEmbeddedDocuments("Item",data);
      if (docs.length!==data.length) throw new Error("Native spell creation incomplete; inspect Foundry before retrying");
      created.push(...docs.map(i=>i.name));
    }
    const updates = p.prepare.filter(s => s.item).map(s => ({ _id: s.item, "system.prepared": states.prepared.value }));
    if (updates.length) {
      if(!actor.canUserModify(game.user,"update"))throw new Error("Actor permission changed");
      const docs=await actor.updateEmbeddedDocuments("Item",updates);
      if (docs.length!==updates.length || updates.some(u=>actor.items.get(u._id)?.system.prepared!==states.prepared.value)) throw new Error("Native spell preparation incomplete; inspect Foundry before retrying");
      prepared.push(...docs.map(i=>i.name));
    }
  }
  const check = Object.entries(actor.spellcastingClasses).map(([id, cls]) => ({ class: id,
    prepared: cls.system.spellcasting.preparation.value, max: cls.system.spellcasting.preparation.max }));
  return { status: "committed", created: created.length, prepared_now: prepared, preparation: check,
    notes: plans.flatMap(p => p.notes), ...extra };
}
