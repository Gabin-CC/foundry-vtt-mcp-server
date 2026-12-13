// Same-invocation preparation; no transferable or persistent rest authorization.
// 2024 timing/number of replacements: https://www.dndbeyond.com/sources/dnd/br-2024/spells
import {observeNativeRest} from "./rest-observation.mjs";
import {checkClassSpell,nativeSpellClassFacts} from "./rules-spells.mjs";
import {checkRuntimeOwned,exactOwnedRef} from "./source-policy.mjs";
import {nativeValueDigest} from "./native-projection-values.mjs";
const LIMIT=Object.freeze({cleric:Infinity,druid:Infinity,wizard:Infinity,paladin:1,ranger:1});
const ID=/^[A-Za-z0-9]{16}$/;
const refuse=()=>{throw Error("Native long-rest spell preparation context unverified");};
const lineage=item=>[item.flags?.dnd5e,item._source?.flags?.dnd5e].some(f=>f?.advancementOrigin!==undefined||f?.cachedFor!==undefined);
export async function planRestPreparation(actor,requested,{runtime=globalThis.game,config=globalThis.CONFIG,
 registry=globalThis.dnd5e?.registry?.spellLists,resolve=globalThis.fromUuid,check=checkRuntimeOwned}={}){
 const user=runtime?.user,role=user?.role,states=config?.DND5E?.spellPreparationStates;
 const prepared=states?.prepared?.value,unprepared=states?.unprepared?.value;
 if(runtime?.system?.version!=="6.1.0"||actor?.type!=="character"||
    !user||typeof actor.id!=="string"||!actor.id||runtime.actors?.get?.(actor.id)!==actor||
    !actor.canUserModify?.(user,"update")||!Number.isInteger(prepared)||!Number.isInteger(unprepared)||
    prepared===unprepared||!requested||typeof requested!=="object"||Array.isArray(requested))refuse();
 const pairs=Object.entries(requested);
 if(!pairs.length||pairs.length>50||pairs.some(([id,on])=>!ID.test(id)||typeof on!=="boolean"))refuse();
 const groups=new Map(),rows=[],targets=[],classes=[];
 const actorId=actor.id;
 const permission=()=>runtime.user===user&&user.role===role&&actor.id===actorId&&
   runtime.actors?.get?.(actorId)===actor&&actor.canUserModify(user,"update");
 const owner=item=>item?.isOwner&&item.parent===actor&&
   (typeof item.testUserPermission!=="function"||item.testUserPermission(user,"OWNER"));
 const spellContext=item=>nativeValueDigest({
   ref:exactOwnedRef(item),identifier:item.system?.identifier,level:item.system?.level,sourceItem:item.system?.sourceItem,
   classIdentifier:item.system?.classIdentifier,method:item.system?.method,prepared:item.system?.prepared,
   countsPrepared:item.system?.countsPrepared,canPrepare:item.system?.canPrepare,lineage:lineage(item)
 });
 const counts=()=>Object.entries(actor.spellcastingClasses??{}).map(([id,c])=>({
   id,document:c.id,uuid:exactOwnedRef(c),levels:c.system?.levels,
   max:c.system?.spellcasting?.preparation?.max,value:c.system?.spellcasting?.preparation?.value
 })).sort((a,b)=>a.id.localeCompare(b.id));
 const before=nativeValueDigest(counts());
 const ordinaryPeers=(classId,item)=>Array.from(actor.items).map(row=>Array.isArray(row)?row[1]:row).filter(other=>
   other.type==="spell"&&!lineage(other)&&other.system?.sourceItem==="class:"+classId&&
   (exactOwnedRef(other)===exactOwnedRef(item)||other.system?.identifier===item.system?.identifier));
 const unique=(classId,item)=>{const peers=ordinaryPeers(classId,item);return peers.length===1&&peers[0]===item;};
 const facts=(id,cls)=>nativeSpellClassFacts(actor,id,cls,{registry,models:config.DND5E.spellcasting});
 const factKey=fact=>nativeValueDigest({
   listType:fact.listType,listId:fact.listId,maxLevel:fact.maxLevel,type:fact.sc?.type,
   refs:[...new Set(fact.list?.uuids??[])].sort()
 });
 const current=()=>permission()&&nativeValueDigest(counts())===before&&
   targets.every(({item,raw,context,classId})=>actor.items.get(item.id)===item&&owner(item)&&
     unique(classId,item)&&spellContext(item)===context&&nativeValueDigest(item._source)===raw)&&
   classes.every(({cls,raw,id,uuid,fingerprint})=>actor.items.get(cls.id)===cls&&
     actor.spellcastingClasses?.[id]===cls&&owner(cls)&&exactOwnedRef(cls)===uuid&&nativeValueDigest(cls._source)===raw&&
     cls._source?.system?.source?.rules==="2024"&&cls.system?.source?.rules==="2024"&&
     factKey(facts(id,cls))===fingerprint);
 for(const [id,on] of pairs.sort(([a],[b])=>a.localeCompare(b))){
   const item=actor.items.get(id),s=item?.system,raw=item?._source?.system;
   if(!item||item.type!=="spell"||!owner(item)||!s||!raw||lineage(item)||
      typeof s.identifier!=="string"||!s.identifier||s.identifier!==raw.identifier||
      !Number.isInteger(s.level)||s.level<1||s.level>9||s.level!==raw.level||
      s.sourceItem!==raw.sourceItem||s.method!==raw.method||s.prepared!==raw.prepared||
      s.canPrepare!==true||![prepared,unprepared].includes(s.prepared)||
      s.countsPrepared!==(s.prepared===prepared))refuse();
   const classId=s.classIdentifier;
   if(!Object.hasOwn(LIMIT,classId)||s.sourceItem!=="class:"+classId)refuse();
   const cls=actor.spellcastingClasses?.[classId];
   if(!cls||cls.type!=="class"||!owner(cls)||actor.items.get(cls.id)!==cls||
      cls.system?.identifier!==classId||cls._source?.system?.identifier!==classId||
      cls._source?.system?.source?.rules!=="2024"||cls.system?.source?.rules!=="2024"||
      !Number.isInteger(cls.system?.levels)||cls.system.levels<1||cls._source?.system?.levels!==cls.system.levels)refuse();
   // Capture this target before the first awaited class admission.
   const uuid=exactOwnedRef(item);
   if(!uuid)refuse();
   if(!unique(classId,item))refuse();
   targets.push({item,raw:nativeValueDigest(item._source),context:spellContext(item),classId});
   let group=groups.get(classId);
   if(!group){
     const fact=facts(classId,cls);
     const count=cls.system.spellcasting?.preparation;
     if(fact.listType!=="class"||fact.listId!==classId||fact.sc?.type!=="spell"||
        !Number.isInteger(fact.maxLevel)||!Number.isInteger(count?.max)||!Number.isInteger(count?.value)||
        count.max<1||count.value!==count.max)refuse();
     classes.push({cls,raw:nativeValueDigest(cls._source),id:classId,uuid:exactOwnedRef(cls),fingerprint:factKey(fact)});
     const proof=await check(cls,user,resolve,"sources");
     if(proof.blocking||!current())refuse();
     group={class:classId,classItem:cls.id,classUuid:exactOwnedRef(cls),levels:cls.system.levels,
       maxLevel:fact.maxLevel,max:count.max,count:count.value,list:fact.list,
       registryFingerprint:factKey(fact),add:0,remove:0};
     if(!group.classUuid)refuse();
     groups.set(classId,group);
   }
   if(s.method!=="spell"||checkClassSpell({uuid,level:s.level,list:group.list,maxLevel:group.maxLevel}).blocking)refuse();
   // Multiple copies or aliases of one ordinary class spell are ambiguous.
   if(!unique(classId,item))refuse();
   const proof=await check(item,user,resolve,"spells");
   if(proof.blocking||!current())refuse();
   const after=on?prepared:unprepared;
   if(s.prepared===after)continue;
   if(on)group.add++;else group.remove++;
   rows.push({id,uuid,identifier:s.identifier,class:classId,level:s.level,before:s.prepared,after});
 }
 if(!rows.length)refuse();
 const changedGroups=[...groups.values()].filter(g=>g.add||g.remove);
 if(changedGroups.some(g=>g.add!==g.remove||g.add>LIMIT[g.class]))refuse();
 const updates=rows.map(row=>({_id:row.id,"system.prepared":row.after}));
 const clone=actor.clone({}, {keepId:true});
 for(const {_id,...data} of updates)clone.items.get(_id).updateSource(data);
 clone.reset();
 for(const g of changedGroups){
   const c=clone.spellcastingClasses?.[g.class]?.system?.spellcasting?.preparation;
   if(c?.value!==g.count||c?.max!==g.max)refuse();
 }
 if(!current())refuse();
 const summary=changedGroups.map(({list,...g})=>g).sort((a,b)=>a.class.localeCompare(b.class));
 const fingerprint=nativeValueDigest({rows,summary});
 return {rows,updates,summary,fingerprint,current};
}
export async function restWithPreparation(actor,type,apply,options,requested,dependencies={}){
 if(type!=="long"||typeof apply!=="boolean")refuse();
 const runtime=dependencies.runtime??globalThis.game,user=runtime?.user,role=user?.role;
 const actorId=actor.id;
 const stillCaller=()=>runtime.user===user&&user?.role===role&&actor.id===actorId&&
   runtime.actors?.get?.(actorId)===actor&&actor.canUserModify?.(user,"update");
 const pre=await planRestPreparation(actor,requested,dependencies);
 if(!stillCaller()||!pre.current())refuse();
 const result=await observeNativeRest(actor,type,apply,options,dependencies.hooks??globalThis.Hooks);
 if(!stillCaller())refuse();
 if(!apply){
   if(!pre.current())refuse();
   return {result,preparation:{status:"preview",changes:pre.rows,classes:pre.summary}};
 }
 // Rest is already executed: later failure is uncertain, not a no-change result.
 const post=await planRestPreparation(actor,requested,dependencies);
 if(!stillCaller()||post.fingerprint!==pre.fingerprint||!post.current())
   throw Error("Native rest completed; spell preparation plan changed. Inspect Foundry before retrying");
 const updated=await actor.updateEmbeddedDocuments("Item",post.updates);
 if(!Array.isArray(updated)||updated.length!==post.updates.length||
    new Set(updated.map(item=>item.id)).size!==post.updates.length||
    post.rows.some(row=>!updated.some(item=>item.id===row.id)))
   throw Error("Native rest completed; spell preparation acknowledgement incomplete. Inspect Foundry before retrying");
 if(!stillCaller()||post.rows.some(row=>{
     const item=actor.items.get(row.id);
     return !item||item.parent!==actor||!item.isOwner||
       (typeof item.testUserPermission==="function"&&!item.testUserPermission(user,"OWNER"))||exactOwnedRef(item)!==row.uuid||
       item.system?.identifier!==row.identifier||item.system?.sourceItem!=="class:"+row.class||
       item.system?.prepared!==row.after||item._source?.system?.prepared!==row.after;
   })||
    post.summary.some(g=>{const c=actor.spellcastingClasses?.[g.class]?.system?.spellcasting?.preparation;return c?.value!==g.count||c?.max!==g.max;}))
   throw Error("Native rest completed; spell preparation result unverified. Inspect Foundry before retrying");
 return {result,preparation:{status:"committed",changes:post.rows,classes:post.summary}};
}
