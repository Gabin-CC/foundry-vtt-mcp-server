import {refusal} from "./rules-admission.mjs";
import {nativeValueDigest} from "./native-projection-values.mjs";
import {spellPlanAdmission,preparationContext,nativeSpellClassFacts,checkWizardAcquisition,checkClassSpell} from "./rules-spells.mjs";
import {report,STATUS} from "./rules-compliance.mjs";
// Class spellbook completion with dnd5e's own data: the registered class spell lists, the spellcasting model's slot
// progression (each class counted as single-classed), the class preparation formula and dnd5e's prepared-spell
// count, and native spell creation (SpellData#_preCreate). Decisions that belong to the player (cantrips, prepared
// spells) are returned as `decision_required`, never filled in.
//
// MCP inventory policy, not a rest rule: FULL_LIST imports the list unprepared.
// Distinct exact sources sharing an identifier are not interchangeable. No pack ranking.
import { installAdvancementDriver } from "./advancement-driver.mjs";
import { spellbookRecoverySuggestion, recoverySource } from "./recovery.mjs";
import {runtimeSpellCandidate,spellCatalogueRequired,checkSpellDiscovery,checkReviewedSpell,nativeCatalogueRevision,sourceRefusal,checkRuntimeOwned,assertRuntimeSource,exactOwnedRef} from "./source-policy.mjs";

const FULL_LIST = new Set(["cleric", "druid", "paladin", "ranger"]);
const ident = entry => entry.system?.identifier;
const brief = entry => ({ identifier: ident(entry), name: entry.name, level: entry.system?.level, uuid: entry.uuid });

// Only use fully resolved, individually admitted native documents. A shared
// identifier is a UI selection key, not proof of equivalence or correction lineage.
export function indexVerifiedSpellOptions(documents) {
  const candidates=new Map(), ambiguous=new Set();
  for(const entry of documents) {
    const id=ident(entry);
    if(typeof id!=="string"||!id||!entry.uuid||entry.type!=="spell"||!Number.isInteger(entry.system?.level)||entry.system.level<0||entry.system.level>9) continue;
    if(ambiguous.has(id)) continue;
    const previous=candidates.get(id);
    if(previous&&(previous.uuid!==entry.uuid||previous.system.level!==entry.system.level)) {
      candidates.delete(id);ambiguous.add(id);continue;
    }
    candidates.set(id,entry);
  }
  return {candidates,ambiguous};
}

// Registry membership supplies the UUID, the caller-visible full document supplies
// identity, edition and book. In declared mode no pack-index or catalogue proof is
// necessary. A visible unresolved duplicate never silently becomes an alias.
export async function collectSpellSourceOptions(list,{runtime=globalThis.game,resolve=globalThis.fromUuid,resolveIndex=globalThis.fromUuidSync}={}){
  const certified=spellCatalogueRequired();
  const admitted=[],excluded=new Set(),pending=new Set(),gaps=[];
  const ids=new Set(list.identifiers),packs=new Map();
  let disagreement=0,unresolved=0;
  for(const uuid of new Set(list.uuids)){
    if(!runtimeSpellCandidate(uuid))continue;
    const pack=runtime.packs.get(uuid.split(".").slice(1,3).join("."));
    if(pack?.documentName!=="Item"||!pack.testUserPermission?.(runtime.user,"OBSERVER"))continue;
    if(certified&&!packs.has(pack)){
      await pack.getIndex?.({fields:["system.level","system.identifier","system.school","system.source","flags.plutonium.source"]});
      packs.set(pack,true);
    }
    const entry=certified?resolveIndex?.(uuid):null;
    if(certified&&(!entry||entry.uuid!==uuid||entry.type!=="spell"||!ident(entry)))continue;
    let source;
    try{source=await resolve(uuid);}catch{}
    if(!source||source.uuid!==uuid||!source.testUserPermission?.(runtime.user,"OBSERVER")){
      if(!certified){unresolved++;gaps.push({kind:"unresolved",level:null});}
      continue;
    }
    const id=ident(source);
    if(source.type!=="spell"||typeof id!=="string"||!id||!ids.has(id)||
       !Number.isInteger(source.system?.level)||source.system.level<0||source.system.level>9||
       (!certified&&(source._source?.system?.level!==source.system.level||source._source?.system?.identifier!==id))||
       (certified&&(id!==ident(entry)||source.system.level!==entry.system?.level))){
      disagreement++;gaps.push({kind:"disagreement",level:null});
      // If either observed identifier names a registry member, that member
      // is not independently resolved until this contradiction is reconciled.
      if(!certified)for(const claimed of [id,source._source?.system?.identifier])
        if(typeof claimed==="string"&&ids.has(claimed))pending.add(claimed);
      continue;
    }
    const proof=await checkSpellDiscovery(source,uuid,runtime.user,runtime);
    if(proof.blocking){
      if(!certified&&["spell_book_not_allowed","source_legacy_edition"].includes(proof.code)&&!proof.contradictory)excluded.add(id);
      else if(!certified){pending.add(id);gaps.push({kind:"pending",identifier:id,level:source.system.level});}
      continue;
    }
    admitted.push(source);
  }
  const {candidates,ambiguous}=indexVerifiedSpellOptions(admitted);
  // A known contradictory or duplicate occurrence of the same identifier
  // cannot be hidden behind a good candidate. Other exact choices are independent.
  for(const entry of admitted){
    const id=ident(entry);
    if(ambiguous.has(id)||pending.has(id))
      gaps.push({kind:"ambiguous",identifier:id,level:entry.system.level});
  }
  if(!certified)for(const id of pending)candidates.delete(id);
  const missing=[...ids].filter(id=>!candidates.has(id)&&(!excluded.has(id)||pending.has(id)));
  for(const id of missing)if(!ambiguous.has(id)&&!pending.has(id))
    gaps.push({kind:"unlinked",identifier:id,level:null});
  const unlinked=missing.length;
  unresolved+=pending.size;
  return {candidates,ambiguous,unlinked,disagreement,unresolved,gaps,certified};
}

// An exhaustive accessible leveled-spell import requires coverage of its
// entire scope. Unknown levels cannot establish that an omission is outside it.
// Selective decisions use only independently admitted exact candidates and
// retain their original counts; an unrelated gap is a note, not authorization.
export function spellDiscoveryIssues(discovery,{exhaustive=false,maxLevel}={}){
  const {ambiguous,unlinked,disagreement,unresolved,gaps,certified}=discovery;
  const messages=[];
  if(ambiguous.size)messages.push(`${ambiguous.size} spell identifiers have multiple exact admitted sources; operator must reconcile native list membership`);
  if(unlinked)messages.push(`${unlinked} native spell list identifiers lack verified and visible options; source coverage incomplete`);
  if(disagreement)messages.push("Native spell list/index and resolved document disagree");
  if(unresolved)messages.push("A visible native spell source remains unresolved; exact selection is not established for that occurrence");
  const inScope=gaps.some(g=>g.level===null||!Number.isInteger(maxLevel)||(g.level>=1&&g.level<=maxLevel));
  const blocking=certified?messages.length>0:exhaustive&&inScope;
  return {blocking, messages, ...(blocking?{}:{notes:messages.map(m=>"Discovery limitation (not an admitted option): "+m)})};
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
async function planClass(actor, identifier, cls, choices) {
  // dnd5e's own view of the class's spellcasting (Item5e#spellcasting): the subclass's when the subclass casts
  // (Eldritch Knight, Arcane Trickster). Its spell list and cantrip scale are then the subclass's.
  const fact=nativeSpellClassFacts(actor,identifier,cls,{registry:dnd5e.registry.spellLists,models:CONFIG.DND5E.spellcasting});
  const {sc,listType,listId,list,maxLevel}=fact;
  const plan={class:identifier,...(listType==="subclass"?{subclass:listId}:{}),name:cls.name,type:sc?.type,add:[],prepare:[],required:[],errors:[],incomplete:[],unverified:[],notes:[]};
  if(!list||maxLevel===null){plan.errors.push("Native spell list or class-specific progression unavailable: "+identifier);return plan;}
  plan.max_spell_level=maxLevel;

  const discovery=await collectSpellSourceOptions(list);
  const {candidates}=discovery;
  const limitations=spellDiscoveryIssues(discovery,{exhaustive:FULL_LIST.has(identifier),maxLevel});
  if(limitations.blocking)plan.unverified.push(...limitations.messages);
  else plan.notes.push(...limitations.notes);
  const ordinaryClassSpells = actor.itemTypes.spell.filter(s => s.system.sourceItem === `class:${identifier}` && !s.flags?.dnd5e?.advancementOrigin);
  // A grant (including always-prepared spells) must not silently satisfy an ordinary
  // class selection. Do not equate an owned item to a new source by identifier alone.
  const owned=new Map();
  for(const s of ordinaryClassSpells) {
    const id=ident(s), candidate=candidates.get(id);
    if(!id||owned.has(id)||(candidate&&exactOwnedRef(s)!==candidate.uuid)||
       checkClassSpell({uuid:exactOwnedRef(s),level:s.system?.level,list,maxLevel}).blocking)
      plan.unverified.push("Ordinary class spell ownership cannot be reconciled to an exact source");
    else owned.set(id,s);
  }
  const states = CONFIG.DND5E.spellPreparationStates;
  const accessible = [...candidates.values()].filter(e => e.system?.level >= 1 && e.system.level <= maxLevel);
  const addIds = new Set();

  if (FULL_LIST.has(identifier)) {
    for (const e of accessible) if (!owned.has(ident(e))) { plan.add.push(brief(e)); addIds.add(ident(e)); }
  }

  // Cantrips: the "cantrips-known" scale value of the item that casts (the class, or its casting subclass).
  const rawCantrips=actor.getRollData().scale?.[listId]?.["cantrips-known"]?.value;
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

  // Wizard: spellbook entries are player choices. Its size (six spells at level 1, two more per Wizard level) is a
  // PHB rule that dnd5e does not track: MCP rule, documented. Spells to prepare come from the spellbook.
  if (identifier === "wizard") {
    const target = 6 + 2 * (Number(cls.system.levels) - 1);
    // Spellbook entries are the class's own spells; spells granted by a subclass or a feat do not count.
    const current = new Set(ordinaryClassSpells.filter(s => s.system.level >= 1).map(s=>s.system.identifier)).size;
    if (target > current) {
      const key = "spellbook:wizard:spellbook";
      const options = accessible.filter(e => !owned.has(ident(e))).map(brief);
      const selected = exactSpellDecision(plan,{key,kind:"spellbook",class:identifier,count:target-current,size:current,target,options},choices[key]);
      if (!selected) return plan;
      for (const e of selected) {plan.add.push(e);addIds.add(e.identifier);}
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
  if(preview.compliance?.blocking)return {...refusal(preview.compliance),plan:preview.plan,apply_possible:false};
  return spellbookFor(actor,choices,true,null,{expectedPlan:preview.plan_fingerprint});
}

/**
 * Spellbook for an actor document: a persisted actor, or an in-memory clone for a preview (never applied).
 * record: another character's recorded spells (native-client/recovery.mjs) answering the decisions it designates.
 */
// The native preparation count increments only if SpellData.countsPrepared
// and classIdentifier resolve a class. A non-counting native grant/cache is
// not an ordinary class selection (planClass excludes advancement grants).
// Only narrow the existing-character declared plan; initial build, certified
// mode and unobservable/contradictory data retain the complete preflight.
export function ownedSpellPlanDependency(spell,{initialBuild=false,certified=true,systemVersion}={}){
  if(initialBuild||certified||systemVersion!=="6.1.0")return true;
  const raw=spell?._source,system=spell?.system;
  if(spell?.type!=="spell"||!raw||!system||typeof system.sourceItem!=="string"||
     raw.system?.sourceItem!==system.sourceItem||typeof system.classIdentifier!=="string"||
     system.countsPrepared!==false)return true;
  const flags=spell.flags?.dnd5e??{},rawFlags=raw.flags?.dnd5e??{};
  const grant=flags.advancementOrigin,cache=flags.cachedFor;
  if(grant!==rawFlags.advancementOrigin||cache!==rawFlags.cachedFor)return true;
  const validGrant=typeof grant==="string"&&grant.split(".").length===2&&grant.split(".").every(Boolean);
  const validCache=typeof cache==="string"&&cache.length>0;
  if(validGrant===validCache)return true; // absent or conflicting provenance
  // A cache with class sourceItem would still enter planClass's ordinary
  // ownership set, even if it is not prepared; do not skip it.
  if(!validGrant&&system.sourceItem.startsWith("class:"))return true;
  return false;
}

// Scope observation, not a transaction lock: no new spell can enter the
// plan unexamined and no skipped spell can become a counting dependency
// while asynchronous source discovery or pre-create checks are pending.
export function ownedSpellPlanScopeCurrent(actor,initial,skipped,options){
  const current=new Set(actor.itemTypes?.spell??[]);
  return current.size===initial.size&&[...initial].every(spell=>current.has(spell))&&
    [...skipped].every(spell=>!ownedSpellPlanDependency(spell,options));
}

export async function spellbookFor(actor, choices = {}, apply = false, record = null, {initialBuild=false,wizardCeilings=null,expectedPlan=null}={}) {
  if (actor.type !== "character") throw new Error("The native spellbook applies to characters");
  await installAdvancementDriver();   // waits for dnd5e's registries (spell lists) to be ready
  if(Object.keys(actor.spellcastingClasses).length&&spellCatalogueRequired()&&!nativeCatalogueRevision())return sourceRefusal({code:"approved_spell_catalogue_missing",status:"NON_VERIFIABLE",blocking:true});
  const ownedScopeOptions={initialBuild,certified:spellCatalogueRequired(),systemVersion:game.system?.version};
  const initialOwned=new Set(actor.itemTypes.spell??[]),skippedOwned=new Set();
  const scopeCurrent=()=>ownedSpellPlanScopeCurrent(actor,initialOwned,skippedOwned,{
    initialBuild,certified:spellCatalogueRequired(),systemVersion:game.system?.version});
  let checkedOwned=0;
  for(const owned of initialOwned){
    if(!ownedSpellPlanDependency(owned,ownedScopeOptions)){
      skippedOwned.add(owned);continue;
    }
    const proof=await checkRuntimeOwned(owned,game.user,fromUuid,"spells",{nativeCastActivity:owned.system?.linkedActivity});
    if(proof.blocking)return sourceRefusal(proof);
    checkedOwned++;
  }
  const known = new Set(Object.entries(actor.spellcastingClasses).map(([id]) => `spellbook:${id}:`));
  const stray = Object.keys(choices).filter(k => ![...known].some(prefix => k.startsWith(prefix)) || !/:(cantrips|prepared|spellbook)$/.test(k));
  if (stray.length) return { status: "invalid_decision", errors: [`Unknown decision key(s): ${stray.join(", ")}`] };

  const planAll = async current => {
    const list = [];
    for (const [id, cls] of Object.entries(actor.spellcastingClasses)) list.push(await planClass(actor, id, cls, current));
    return list;
  };
  const plans = await planAll(choices);
  if(!scopeCurrent())return {status:"invalid_decision",errors:["native_spell_plan_owned_scope_changed"]};
  // A final spell inventory does not establish historical acquisition or
  // preparation chronology. Offer matching candidates, never apply them.
  const suggestions = record ? plans.flatMap(p=>p.required).flatMap(d=>{
    const suggestion=spellbookRecoverySuggestion(d,record);
    return suggestion?[{key:d.key,...suggestion}]:[];
  }):[];
  const extra = {
    ...(suggestions.length?{recovery_suggestions:suggestions}:{}),
    ...(skippedOwned.size?{owned_spell_scope:{checked:checkedOwned,not_in_plan:skippedOwned.size,
      scope:"non_counting_grants_or_cache_not_audited_not_authorized_for_use"}}:{})
  };
  const summary = plans.map(p => ({ class: p.class, max_spell_level: p.max_spell_level, add: p.add.length,
    prepare: p.prepare.map(s => s.name), incomplete:p.incomplete, notes: p.notes }));
  const unverified = plans.flatMap(p => p.unverified);
  if (unverified.length) return {...sourceRefusal({code:"approved_spell_options_incomplete",status:"NON_VERIFIABLE",blocking:true}), errors:unverified, plan:summary, ...extra};
  const errors = plans.flatMap(p => p.errors);
  if (errors.length) return { status: "invalid_decision", errors, plan: summary, ...extra };
  const incomplete = plans.flatMap(p=>p.incomplete.map(i=>({...i,class:p.class})));
  if (incomplete.length) return {status:"incomplete",incomplete,plan:summary,...extra};
  const required = plans.flatMap(p => p.required);
  if (required.length) return { status: "decision_required", decisions: required, plan: summary, ...extra };
  const checked=await spellPlanAdmission(actor,plans,{user:game.user,resolve:fromUuid,listFor:p=>dnd5e.registry.spellLists.forType(p.subclass?"subclass":"class",p.subclass??p.class)});
  if(checked.diagnostics.some(d=>d.blocking))return {...refusal(report(checked.diagnostics)),plan:summary,...extra};
  if(initialBuild){const wizard=plans.find(p=>p.class==="wizard");if(wizard){const existing=Array.from(actor.itemTypes.spell??[]).filter(s=>s.system.sourceItem==="class:wizard"&&s.system.level>0&&!s.flags?.dnd5e?.advancementOrigin).map(s=>s.system.level);const check=checkWizardAcquisition({levels:[...existing,...wizard.add.filter(s=>s.level>0).map(s=>s.level)],ceilings:wizardCeilings});if(check.blocking)return {...refusal(check),plan:summary,...extra};}}
  const selective=plans.some(p=>p.prepare.length||p.add.some(s=>s.level===0||!FULL_LIST.has(p.class)));
  const context=preparationContext({changes:selective,initialBuild});
  if(apply&&context.blocking)return {...refusal(report([context])),plan:summary,apply_possible:false,...extra};
  let fingerprint;
  try { fingerprint=spellPlanFingerprint(actor,plans); }
  catch { return {status:"invalid_decision",errors:["native_spell_plan_exact_source_unavailable"],plan:summary,...extra}; }
  if(expectedPlan!==null&&fingerprint!==expectedPlan)
    return {status:"invalid_decision",errors:["native_spell_plan_changed_since_preview"],plan:summary,...extra};
  for(const p of plans)for(const e of p.add){const evidence=await checkReviewedSpell(checked.sources.get(e.uuid),e.uuid,game.user);if(evidence.blocking)return sourceRefusal(evidence);}
  if(!scopeCurrent())return {status:"invalid_decision",errors:["native_spell_plan_owned_scope_changed"]};
  if (!apply) return { status: "preview", compliance:report([context]), apply_possible:!context.blocking,plan_fingerprint:fingerprint, plan: plans.map(p => ({ class: p.class, max_spell_level: p.max_spell_level,
    add: p.add.map(s => `${s.name} (${s.level})`), prepare: p.prepare.map(s => s.name), notes: p.notes })), ...extra };

  // Commit with dnd5e's own document workflow.
  const created = [], prepared = [], sources = new Map();
  // Revalidate all sources and mutable preparation targets before the first spell write.
  for (const p of plans) {
    for (const s of p.add) {
      const source = await fromUuid(s.uuid);
      if (!source || source.uuid !== s.uuid || source.type !== "spell" || !source.testUserPermission(game.user,"OBSERVER") || source.system.level !== s.level || ident(source) !== s.identifier)
        throw new Error("Native spell source changed before apply");
      const evidence=await checkReviewedSpell(source,s.uuid,game.user);
      if(evidence.blocking)return sourceRefusal(evidence);
      sources.set(s.uuid,source);
    }
    for (const s of p.prepare.filter(s=>s.item)) {
      const owned=actor.items.get(s.item);
      if (!owned?.isOwner || owned.system.sourceItem !== `class:${p.class}` || owned.system.identifier !== s.identifier || !owned.system.canPrepare || owned.system.prepared !== CONFIG.DND5E.spellPreparationStates.unprepared.value)
        throw new Error("Native spell preparation target changed before apply");
      const proof=await checkRuntimeOwned(owned,game.user,fromUuid,"spells");
      if(proof.blocking)return sourceRefusal(proof);
    }
  }
  if(!scopeCurrent())return {status:"invalid_decision",errors:["native_spell_plan_owned_scope_changed"]};
  if (!actor.canUserModify(game.user,"update")) throw new Error("Actor ownership changed before apply");
  const states=CONFIG.DND5E.spellPreparationStates;
  for (const p of plans) {
    const toPrepare = new Set(p.prepare.map(s => s.identifier));
    const data = [];
    for (const s of p.add) {
      const source=await fromUuid(s.uuid);
      await assertRuntimeSource(source,s.uuid,game.user,"spells","spell");
      if(source.system.level!==s.level||ident(source)!==s.identifier)throw new Error("Native spell changed before creation");
      const item = game.items.fromCompendium(source);
      // Compendium copies may store another preparation state (Plutonium imports: "always"): a class cantrip is
      // prepared (dnd5e's own default for a creature's cantrip), a list spell is prepared only if chosen.
      item.system = { ...item.system, sourceItem: `class:${p.class}`, method: p.type,
        prepared: s.level >= 1 && !toPrepare.has(s.identifier) ? states.unprepared.value : states.prepared.value };
      data.push(item);
    }
    if (data.length) {
      for(const s of p.add)await assertRuntimeSource(await fromUuid(s.uuid),s.uuid,game.user,"spells","spell");
      if(!actor.canUserModify(game.user,"update"))throw new Error("Actor permission changed");
      const docs=await actor.createEmbeddedDocuments("Item",data);
      if (docs.length!==data.length) throw new Error("Native spell creation incomplete; inspect Foundry before retrying");
      created.push(...docs.map(i=>i.name));
    }
    const updates = p.prepare.filter(s => s.item).map(s => ({ _id: s.item, "system.prepared": states.prepared.value }));
    if (updates.length) {
      for(const u of updates){const proof=await checkRuntimeOwned(actor.items.get(u._id),game.user,fromUuid,"spells");if(proof.blocking)throw new Error(proof.code);}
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
