// Read-only companion planner for one native class-level transition.
// No public dispatch, no event authorization and no persistent write.
// 2024 rules: https://www.dndbeyond.com/sources/dnd/br-2024/spells
import {nativeSpellClassFacts,checkClassSpell} from "./rules-spells.mjs";
import {checkRuntimeOwned,checkRuntimeSource,exactOwnedRef} from "./source-policy.mjs";
import {collectSpellSourceOptions,spellDiscoveryIssues} from "./spellbook.mjs";
import {nativeValueDigest} from "./native-projection-values.mjs";

const TYPES=Object.freeze({bard:"spell",sorcerer:"spell",warlock:"pact"});
const UUID=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9_-]+$/;
const fail=()=>{throw Error("Native class-level spell delta unverified");};
const exact=item=>{
 const uuid=exactOwnedRef(item);
 return uuid&&exactOwnedRef(item._source)===uuid?uuid:null;
};
const keys=(value,allowed)=>value&&typeof value==="object"&&!Array.isArray(value)&&
 Object.keys(value).every(key=>allowed.includes(key));
const sorted=rows=>rows.sort((a,b)=>a.id.localeCompare(b.id));

export function validateLevelSpellDeltaChoices(value,count){
 if(!Number.isInteger(count)||count<0||!keys(value,["add","replace"])||
    !Array.isArray(value.add)||value.add.length!==count||
    value.add.some(uuid=>typeof uuid!=="string"||!UUID.test(uuid))||
    new Set(value.add).size!==count||!Object.hasOwn(value,"replace"))fail();
 const swap=value.replace;
 if(swap!==null&&(!keys(swap,["item","uuid"])||typeof swap.item!=="string"||!swap.item||
    typeof swap.uuid!=="string"||!UUID.test(swap.uuid)||value.add.includes(swap.uuid)))fail();
 return {add:[...value.add].sort(),replace:swap===null?null:{item:swap.item,uuid:swap.uuid}};
}

export async function planNativeLevelSpellDelta(actor,clone,classItemId,targetLevel,choices,
 {runtime=globalThis.game,config=globalThis.CONFIG,registry=globalThis.dnd5e?.registry?.spellLists,
 resolve=globalThis.fromUuid,checkOwned=checkRuntimeOwned,checkSource=checkRuntimeSource,
 discover=collectSpellSourceOptions}={}){
 const user=runtime?.user,role=user?.role,actorId=actor?.id;
 const states=config?.DND5E?.spellPreparationStates;
 const prepared=states?.prepared?.value,unprepared=states?.unprepared?.value,always=states?.always?.value;
 const permitted=()=>!!user&&runtime.user===user&&user.role===role&&actor?.id===actorId&&
   runtime.actors?.get?.(actorId)===actor&&actor.canUserModify?.(user,"update");
 if(runtime?.system?.version!=="6.1.0"||!actorId||actor.type!=="character"||clone===actor||
    !clone||clone.type!=="character"||!permitted()||
    !Number.isInteger(targetLevel)||targetLevel<2||targetLevel>20||
    ![prepared,unprepared,always].every(Number.isInteger)||new Set([prepared,unprepared,always]).size!==3)fail();
 const original=actor.items.get(classItemId),kind=original?.system?.identifier;
 if(!Object.hasOwn(TYPES,kind))fail();
 // Magical Secrets changes list entitlement; do not infer it from ordinary
 // Bard membership. Mystic Arcanum and cantrips are distinct native choices.
 if(kind==="bard"&&targetLevel>=10)fail();
 const method=TYPES[kind],classUuid=exact(original);
 if(!classUuid)fail();
 const classFacts=(subject,level)=>{
   const cls=subject.items.get(classItemId);
   if(!cls||cls.type!=="class"||cls._source?.type!=="class"||cls.parent!==subject||
      subject.spellcastingClasses?.[kind]!==cls||
      cls.system?.identifier!==kind||cls._source?.system?.identifier!==kind||
      cls.system?.source?.rules!=="2024"||cls._source?.system?.source?.rules!=="2024"||
      cls.system?.levels!==level||cls._source?.system?.levels!==level||exact(cls)!==classUuid)fail();
   const fact=nativeSpellClassFacts(subject,kind,cls,{registry,models:config.DND5E.spellcasting});
   const max=fact.sc?.preparation?.max,value=fact.sc?.preparation?.value;
   if(fact.listType!=="class"||fact.listId!==kind||fact.sc?.type!==method||
      !Number.isInteger(fact.maxLevel)||fact.maxLevel<1||fact.maxLevel>9||
      !Number.isInteger(max)||!Number.isInteger(value)||max<1||value<0||value>max||
      !fact.list?.uuids||!fact.list?.identifiers)fail();
   return {cls,fact,max,value,digest:nativeValueDigest({level,max,value,method,maxLevel:fact.maxLevel,
     uuids:[...new Set(fact.list.uuids)].sort(),identifiers:[...new Set(fact.list.identifiers)].sort(),
     raw:cls._source})};
 };
 const inventory=subject=>{
   const rows=[],preparedRows=[];
   for(const item of subject.itemTypes?.spell??[]){
     const s=item.system,r=item._source?.system;
     if(s?.sourceItem!=="class:"+kind&&r?.sourceItem!=="class:"+kind)continue;
     if(item.type!=="spell"||item._source?.type!=="spell"||item.parent!==subject||
        subject.items.get(item.id)!==item||s?.sourceItem!==r?.sourceItem)fail();
     const g=item.flags?.dnd5e?.advancementOrigin,c=item.flags?.dnd5e?.cachedFor;
     if(g!==item._source?.flags?.dnd5e?.advancementOrigin||c!==item._source?.flags?.dnd5e?.cachedFor)fail();
     if(g!==undefined||c!==undefined){
       if((g!==undefined&&(typeof g!=="string"||g.split(".").length!==2||g.split(".").some(v=>!v)))||
          (c!==undefined&&(typeof c!=="string"||!c))||(g!==undefined&&c!==undefined)||
          s.countsPrepared!==false)fail();
       continue; // independently granted/cache spells are not this ordinary entitlement.
     }
     if(!exact(item)||typeof s.identifier!=="string"||!s.identifier||s.identifier!==r.identifier||
        !Number.isInteger(s.level)||s.level<0||s.level>9||s.level!==r.level||
        s.method!==method||s.method!==r.method||s.prepared!==r.prepared||
        ![prepared,unprepared].includes(s.prepared)||
        s.countsPrepared!==(s.level>0&&s.prepared===prepared))fail();
     const row={id:item.id,uuid:exact(item),identifier:s.identifier,level:s.level,prepared:s.prepared};
     rows.push(row);
     // The lossless native digest deliberately rejects shared object
     // references. Represent the prepared subset by independent plain rows.
     if(s.countsPrepared)preparedRows.push({...row});
   }
   for(const key of ["id","uuid","identifier"])if(new Set(rows.map(r=>r[key])).size!==rows.length)fail();
   return {rows:sorted(rows),prepared:sorted(preparedRows)};
 };
 const before=classFacts(actor,targetLevel-1),after=classFacts(clone,targetLevel);
 if(before.cls!==original||!original.isOwner||!original.testUserPermission?.(user,"OWNER"))fail();
 const old=inventory(actor),next=inventory(clone),oldDigest=nativeValueDigest(old);
 // Count only the increase in native capacity, not the current shortfall.
 // Native grants must not silently satisfy or duplicate an ordinary choice.
 if(nativeValueDigest(next)!==oldDigest||old.prepared.length!==before.value||
    next.prepared.length!==after.value||after.value!==before.value||after.max<before.max)fail();
 const count=after.max-before.max,deficit=before.max-before.value;
 const admitted=[];
 let removedItem=null,removedRaw=null;
 const removalCurrent=()=>!removedItem||(actor.items.get(removedItem.id)===removedItem&&
   removedItem.parent===actor&&removedItem.isOwner&&removedItem.testUserPermission?.(user,"OWNER")&&
   nativeValueDigest(removedItem._source)===removedRaw);
 const current=()=>removalCurrent()&&permitted()&&classFacts(actor,targetLevel-1).cls===before.cls&&
   before.cls.isOwner&&before.cls.testUserPermission(user,"OWNER")&&
   classFacts(actor,targetLevel-1).digest===before.digest&&classFacts(clone,targetLevel).cls===after.cls&&
   classFacts(clone,targetLevel).digest===after.digest&&nativeValueDigest(inventory(actor))===oldDigest&&
   nativeValueDigest(inventory(clone))===oldDigest&&admitted.every(x=>
     x.doc.uuid===x.uuid&&x.doc.type==="spell"&&x.doc.system?.identifier===x.identifier&&
     x.doc.system?.level===x.level&&x.doc.testUserPermission(user,"OBSERVER")&&
     nativeValueDigest(x.doc._source)===x.digest);
 const classProof=await checkOwned(original,user,resolve,"sources");
 if(classProof.blocking||!current())fail();
 const discovery=await discover(after.fact.list,{runtime,resolve});
 if(!current())fail();
 const issues=spellDiscoveryIssues(discovery,{maxLevel:after.fact.maxLevel});
 if(issues.blocking)fail();
 const options=[...discovery.candidates.values()].filter(doc=>
   Number.isInteger(doc.system?.level)&&doc.system.level>=1&&doc.system.level<=after.fact.maxLevel&&
   !old.rows.some(row=>row.uuid===doc.uuid||row.identifier===doc.system.identifier))
   .map(doc=>({uuid:doc.uuid,identifier:doc.system.identifier,level:doc.system.level,name:doc.name}))
   .sort((a,b)=>a.level-b.level||a.identifier.localeCompare(b.identifier));
 const replacementCandidates=old.prepared.filter(row=>!checkClassSpell({uuid:row.uuid,level:row.level,
   list:before.fact.list,maxLevel:before.fact.maxLevel}).blocking);
 const replacementBasis=row=>{
   const item=actor.items.get(row.id);
   return item?.parent===actor&&item.isOwner&&item.testUserPermission?.(user,"OWNER")?
     {item,raw:nativeValueDigest(item._source)}:null;
 };
 const sameReplacement=basis=>basis&&actor.items.get(basis.item.id)===basis.item&&
   basis.item.parent===actor&&basis.item.isOwner&&basis.item.testUserPermission?.(user,"OWNER")&&
   nativeValueDigest(basis.item._source)===basis.raw;
 // Only verify the requested removal on an explicit plan; menu discovery
 // may omit unrelated unverified removal candidates without blocking learning.
 const offered=[];
 if(choices===undefined)for(const row of replacementCandidates){
   const basis=replacementBasis(row);
   if(!basis)continue;
   const proof=await checkOwned(basis.item,user,resolve,"spells");
   if(!current())fail();
   if(!proof.blocking&&sameReplacement(basis))offered.push({row,basis});
 }
 const replaceable=offered.filter(x=>sameReplacement(x.basis)).map(x=>x.row);
 if(!current())fail();
 const summary={class:kind,method,level:targetLevel,max_spell_level:after.fact.maxLevel,
   native_preparation:{before:before.max,after:after.max,existing:before.value,
     historical_deficit: deficit,expected_after:before.value+count},
   additions_required:count,replacements_allowed:1,scope:"read_only_plan_not_event_authorization",
   notes:issues.notes??[]};
 if(choices===undefined)return {...summary,status:options.length<count?"incomplete":"decision_required",
   options,replaceable,decision:{add:{count,items:"exact_compendium_item_uuid"},replace:{optional:true,maximum:1,
     item:"owned_ordinary_prepared_item_id",uuid:"exact_compendium_item_uuid",none:null}}};
 const picked=validateLevelSpellDeltaChoices(choices,count);
 if(options.length<count||picked.add.some(uuid=>!options.some(o=>o.uuid===uuid)))fail();
 let remove=null;
 if(picked.replace){
   remove=replacementCandidates.find(row=>row.id===picked.replace.item);
   if(!remove||!options.some(o=>o.uuid===picked.replace.uuid))fail();
   const basis=replacementBasis(remove);
   if(!basis)fail();
   removedItem=basis.item;removedRaw=basis.raw;
   const proof=await checkOwned(removedItem,user,resolve,"spells");
   if(proof.blocking||!current())fail();
   remove={...remove,raw:removedRaw};
 }
 const add=[];
 for(const uuid of [...picked.add,...(picked.replace?[picked.replace.uuid]:[])]){
   const doc=await resolve(uuid),option=options.find(o=>o.uuid===uuid);
   if(!current()||!doc||doc.uuid!==uuid||doc.type!=="spell"||!doc.testUserPermission?.(user,"OBSERVER")||
      doc.system?.identifier!==option.identifier||doc._source?.system?.identifier!==option.identifier||
      doc.system?.level!==option.level||doc._source?.system?.level!==option.level||
      add.some(row=>row.identifier===option.identifier)||
      checkClassSpell({uuid,level:option.level,list:after.fact.list,maxLevel:after.fact.maxLevel}).blocking)fail();
   admitted.push({doc,uuid,identifier:option.identifier,level:option.level,digest:nativeValueDigest(doc._source)});
   const proof=await checkSource(doc,uuid,user,"spells","spell");
   if(proof.blocking||!current())fail();
   add.push({uuid,identifier:option.identifier,level:option.level,kind:picked.replace?.uuid===uuid?"replacement":"increase"});
 }
 if(!current())fail();
 return {...summary,status:"preview",add,remove:remove?{id:remove.id,uuid:remove.uuid,identifier:remove.identifier}:null,
   fingerprint:nativeValueDigest({classUuid,kind,method,level:targetLevel,
     before:before.digest,after:after.digest,initial:old,add,remove,
     sourceDigests:admitted.map(x=>x.digest)})};
}
