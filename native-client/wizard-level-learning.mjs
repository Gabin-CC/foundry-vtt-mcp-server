// One Wizard class-level learning event, not historical spellbook repair.
// D&D 2024 Wizard: https://www.dndbeyond.com/sources/dnd/br-2024/character-classes
// Exactly two levelled spells on a new Wizard level after 1. Native class
// model, spell registry, document creation and source policy remain authoritative.
import {nativeSpellClassFacts,checkClassSpell} from "./rules-spells.mjs";
import {checkRuntimeSource,checkRuntimeOwned,exactOwnedRef} from "./source-policy.mjs";
import {nativeValueDigest} from "./native-projection-values.mjs";
import {collectSpellSourceOptions,spellDiscoveryIssues} from "./spellbook.mjs";

const UUID=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9_-]+$/;
const fail=()=>{throw Error("Native Wizard level learning context unverified");};
const lineage=item=>[item.flags?.dnd5e,item._source?.flags?.dnd5e].some(f=>f?.advancementOrigin!==undefined||f?.cachedFor!==undefined);
const exactLineage=item=>{
 const uuid=exactOwnedRef(item);
 return uuid&&exactOwnedRef(item._source)===uuid?uuid:null;
};
export function wizardLearningDecision(plan,level){
 if(!["decision_required","incomplete"].includes(plan.status))fail();
 return {status:plan.status,level,max_spell_level:plan.maxLevel,count:2,options:plan.options,notes:plan.notes,
   decision:{argument:"learn_spells",type:"array",items:"exact_compendium_item_uuid",count:2,
     retain_native_advancement_choices:true}};
}

export function validateWizardLearningChoices(choices){
 if(!Array.isArray(choices)||choices.length!==2||new Set(choices).size!==2||
    choices.some(uuid=>typeof uuid!=="string"||!UUID.test(uuid)))
   throw Error("learn_spells requires exactly two distinct compendium Item UUIDs");
 return [...choices].sort();
}

export function createWizardLearningContext(actor,itemId,level,choices,{runtime=globalThis.game,config=globalThis.CONFIG,
 registry=globalThis.dnd5e?.registry?.spellLists,resolve=globalThis.fromUuid,
 checkSource=checkRuntimeSource,checkOwned=checkRuntimeOwned,discover=collectSpellSourceOptions}={}){
 const selected=Array.isArray(choices)&&choices.length===0?[]:validateWizardLearningChoices(choices),
   user=runtime?.user,role=user?.role,actorId=actor?.id;
 const unprepared=config?.DND5E?.spellPreparationStates?.unprepared?.value;
 const permitted=()=>!!user&&runtime.user===user&&user.role===role&&actor?.id===actorId&&
   runtime.actors?.get?.(actorId)===actor&&actor.canUserModify?.(user,"update");
 const classAt=(subject,wanted)=>{
   const cls=subject?.items?.get?.(itemId);
   if(!cls||cls.type!=="class"||cls.parent!==subject||subject.spellcastingClasses?.wizard!==cls||
      cls.system?.identifier!=="wizard"||cls._source?.system?.identifier!=="wizard"||
      cls.system?.source?.rules!=="2024"||cls._source?.system?.source?.rules!=="2024"||
      cls.system?.levels!==wanted||cls._source?.system?.levels!==wanted||!exactLineage(cls))fail();
   return cls;
 };
 const inventory=subject=>{
   const rows=[];
   for(const item of subject?.itemTypes?.spell??[]){
     const s=item.system,r=item._source?.system;
     if(s?.sourceItem!=="class:wizard"&&r?.sourceItem!=="class:wizard")continue;
     if(item.type!=="spell"||item._source?.type!=="spell"||item.parent!==subject||subject.items.get(item.id)!==item||
        s?.sourceItem!==r?.sourceItem)fail();
     // Granted spells have their own native entitlement, not ordinary learning.
     // Do not hide contradictory raw/prepared lineage or a conflicting claim.
     if(lineage(item)){
       const grant=item.flags?.dnd5e?.advancementOrigin,cache=item.flags?.dnd5e?.cachedFor;
       if(grant!==item._source?.flags?.dnd5e?.advancementOrigin||cache!==item._source?.flags?.dnd5e?.cachedFor||
          (grant!==undefined&&(typeof grant!=="string"||grant.split(".").length!==2||grant.split(".").some(v=>!v)))||
          (cache!==undefined&&(typeof cache!=="string"||!cache))||
          (grant!==undefined&&cache!==undefined)||!exactLineage(item))fail();
       continue;
     }
     if(s.method!=="spell"||r.method!==s.method||
        !s.identifier||s.identifier!==r.identifier||!Number.isInteger(s.level)||s.level!==r.level||
        s.level<0||s.level>9||!exactLineage(item))fail();
     rows.push({id:item.id,uuid:exactLineage(item),identifier:s.identifier,level:s.level});
   }
   if(new Set(rows.map(r=>r.id)).size!==rows.length||
      new Set(rows.map(r=>r.uuid)).size!==rows.length||
      new Set(rows.map(r=>r.identifier)).size!==rows.length)fail();
   return rows.sort((a,b)=>a.id.localeCompare(b.id));
 };
 if(runtime?.system?.version!=="6.1.0"||actor?.type!=="character"||!actorId||!permitted()||
    !Number.isInteger(level)||level<2||level>20||!Number.isInteger(unprepared))fail();
 const original=classAt(actor,level-1),classUuid=exactLineage(original);
 if(!original.isOwner||!original.testUserPermission?.(user,"OWNER"))fail();
 const initial=inventory(actor),initialDigest=nativeValueDigest(initial);
 let used=false,previewed=null;
 // Authorization is an operation-local closure; even internal callers cannot
 // write merely by presenting a fingerprint from a previous invocation.
 const facts=subject=>{
   const cls=classAt(subject,level),fact=nativeSpellClassFacts(subject,"wizard",cls,{registry,models:config.DND5E.spellcasting});
   if(exactLineage(cls)!==classUuid||fact.listType!=="class"||fact.listId!=="wizard"||
      fact.sc?.type!=="spell"||!Number.isInteger(fact.maxLevel)||fact.maxLevel<1||fact.maxLevel>9||
      !fact.list?.uuids)fail();
   return {cls,fact,fingerprint:nativeValueDigest({classUuid,level,maxLevel:fact.maxLevel,
     refs:[...new Set(fact.list.uuids)].sort(),identifiers:[...new Set(fact.list.identifiers??[])].sort()})};
 };
 async function plan(target,{after=false}={}){
   if(!permitted()||after!==(target===actor))fail();
   const basis=classAt(actor,after?level:level-1);
   if(!basis.isOwner||!basis.testUserPermission?.(user,"OWNER")||exactLineage(basis)!==classUuid)fail();
   const state=facts(target),rows=[],sources=[];
   const unchanged=()=>permitted()&&classAt(actor,after?level:level-1)===basis&&
     basis.isOwner&&basis.testUserPermission(user,"OWNER")&&exactLineage(basis)===classUuid&&
     nativeValueDigest(inventory(actor))===initialDigest&&nativeValueDigest(inventory(target))===initialDigest&&
     facts(target).cls===state.cls&&facts(target).fingerprint===state.fingerprint&&
     sources.every(({doc,digest,uuid,identifier,spellLevel})=>doc.uuid===uuid&&doc.type==="spell"&&
       doc.system?.identifier===identifier&&doc.system?.level===spellLevel&&doc.testUserPermission(user,"OBSERVER")&&
       nativeValueDigest(doc._source)===digest);
   if(!unchanged())fail();
   const classProof=await checkOwned(basis,user,resolve,"sources");
   if(classProof.blocking||!unchanged())fail();
   // Reuse the native spellbook discovery rules for BOTH options and direct
   // exact choices. A contradictory occurrence cannot be bypassed by UUID.
   const discovery=await discover(state.fact.list,{runtime,resolve});
   if(!unchanged())fail();
   const issues=spellDiscoveryIssues(discovery,{maxLevel:state.fact.maxLevel});
   if(issues.blocking)fail();
   const options=[...discovery.candidates.values()].filter(doc=>
     doc.system?.level>=1&&doc.system.level<=state.fact.maxLevel&&
     !initial.some(row=>row.uuid===doc.uuid||row.identifier===doc.system.identifier))
     .map(doc=>({uuid:doc.uuid,identifier:doc.system.identifier,name:doc.name,level:doc.system.level}))
     .sort((a,b)=>a.level-b.level||a.identifier.localeCompare(b.identifier));
   if(selected.length===0){
     if(after)fail();
     return {status:options.length<2?"incomplete":"decision_required",options,count:2,
       notes:issues.notes??[],maxLevel:state.fact.maxLevel,current:unchanged};
   }
   if(selected.some(uuid=>!options.some(option=>option.uuid===uuid)))fail();
   for(const uuid of selected){
     const doc=await resolve(uuid);
     if(!unchanged()||!doc||doc.uuid!==uuid||doc.type!=="spell"||!doc.testUserPermission?.(user,"OBSERVER")||
        typeof doc.system?.identifier!=="string"||!doc.system.identifier||
        doc.system.identifier!==doc._source?.system?.identifier||doc.system.level!==doc._source?.system?.level||
        !Number.isInteger(doc.system.level)||doc.system.level<1||
        checkClassSpell({uuid,level:doc.system.level,list:state.fact.list,maxLevel:state.fact.maxLevel}).blocking)fail();
     if([...initial,...rows].some(row=>row.uuid===uuid||row.identifier===doc.system.identifier))fail();
     const digest=nativeValueDigest(doc._source);
     sources.push({doc,digest,uuid,identifier:doc.system.identifier,spellLevel:doc.system.level});
     const proof=await checkSource(doc,uuid,user,"spells","spell");
     if(proof.blocking||!unchanged())fail();
     rows.push({uuid,identifier:doc.system.identifier,level:doc.system.level});
   }
   if(!unchanged())fail();
   const result={rows,sources,current:unchanged,fingerprint:nativeValueDigest({classUuid,level,
     facts:state.fingerprint,initial,rows,sourceDigests:sources.map(s=>s.digest)}),maxLevel:state.fact.maxLevel};
   if(!after)previewed=result.fingerprint;
   return {...result,classItem:state.cls,classFacts:state.fingerprint,
     classDigest:nativeValueDigest(state.cls._source)};
 }
 async function applyAfterCompletion(expected){
   // No externally supplied event or token. Called only by the advancement
   // orchestrator after its exact native session reports committed.
   if(used||selected.length!==2||typeof expected!=="string"||!expected||previewed!==expected)fail();used=true;
   const post=await plan(actor,{after:true});
   if(post.fingerprint!==expected||!post.current())fail();
   const finalClassCurrent=()=>{
     const state=facts(actor);
     return permitted()&&state.cls===post.classItem&&state.cls.isOwner&&
       state.cls.testUserPermission?.(user,"OWNER")&&state.fingerprint===post.classFacts&&
       nativeValueDigest(state.cls._source)===post.classDigest;
   };
   const data=post.sources.map(({doc,uuid})=>{
     const raw=runtime.items.fromCompendium(doc);
     if(raw?.type!=="spell"||raw._stats?.compendiumSource!==uuid)fail();
     raw.system={...raw.system,sourceItem:"class:wizard",method:"spell",prepared:unprepared};
     return raw;
   });
   if(!post.current()||!finalClassCurrent())fail();
   const docs=await actor.createEmbeddedDocuments("Item",data);
   if(!finalClassCurrent()||!Array.isArray(docs)||docs.length!==2||new Set(docs.map(i=>i.id)).size!==2||
      docs.some(i=>initial.some(r=>r.id===i.id)))fail();
   const verifyCreated=row=>{
     const found=docs.filter(i=>exactLineage(i)===row.uuid);
     const item=found[0],s=item?.system,r=item?._source?.system;
     if(found.length!==1||actor.items.get(item.id)!==item||item.parent!==actor||!item.isOwner||
        !item.testUserPermission?.(user,"OWNER")||
        item.type!=="spell"||s?.identifier!==row.identifier||r?.identifier!==row.identifier||
        s?.level!==row.level||r?.level!==row.level||s?.sourceItem!=="class:wizard"||r?.sourceItem!==s.sourceItem||
        s?.method!=="spell"||r?.method!==s.method||s?.prepared!==unprepared||r?.prepared!==unprepared||lineage(item))fail();
     return item;
   };
   const observedRaw=new Map(post.rows.map(row=>{
     const item=verifyCreated(row);return [item.id,nativeValueDigest(item._source)];
   }));
   const createdUnchanged=()=>finalClassCurrent()&&post.rows.every(row=>{
     const item=verifyCreated(row);return observedRaw.get(item.id)===nativeValueDigest(item._source);
   });
   for(const row of post.rows){
     const item=verifyCreated(row);
     const proof=await checkOwned(item,user,resolve,"spells");
     if(proof.blocking||!createdUnchanged())fail();
   }
   if(!createdUnchanged())fail();
   const observed=inventory(actor);
   if(observed.length!==initial.length+2||!initial.every(row=>observed.some(now=>nativeValueDigest(now)===nativeValueDigest(row)))||
      !post.rows.every(row=>observed.some(now=>now.uuid===row.uuid&&now.identifier===row.identifier&&now.level===row.level))||
      !finalClassCurrent())fail();
   return {status:"committed",class:"wizard",level,learned:post.rows,prepared:false};
 }
 return {plan,applyAfterCompletion};
}
