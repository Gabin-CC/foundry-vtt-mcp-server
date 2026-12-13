import {assertRuntimeSource,exactOwnedRef} from "./source-policy.mjs";
import {nativeValueDigest} from "./native-projection-values.mjs";
import { tryNativeNpcConsumableStack } from "./consumable-stack.mjs";
// Native import candidates; not wired to public tools until lifecycle/transaction parity is demonstrated.
const UUID = /^Compendium\.([^.]+)\.([^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const ID = /^[A-Za-z0-9]{16}$/;
export async function exactCompendiumItem(uuid, { runtime = globalThis.game, resolve = globalThis.fromUuid } = {}) {
  const match = typeof uuid === "string" && UUID.exec(uuid);
  if (!match) throw new Error("Exact compendium Item UUID required");
  const pack = runtime.packs.get(match[1] + "." + match[2]);
  if (!pack || pack.documentName !== "Item" || !pack.testUserPermission?.(runtime.user, "OBSERVER"))
    throw new Error("Compendium unavailable or not authorized");
  if (typeof resolve !== "function") throw new Error("Native UUID resolver unavailable");
  const item = await resolve(uuid);
  if (!item || item.uuid !== uuid || item.documentName !== "Item" || !item.testUserPermission?.(runtime.user, "OBSERVER")) throw new Error("Exact compendium item unavailable");
  await assertRuntimeSource(item,uuid,runtime.user,"imports",item.type,runtime);
  return item;
}

// Native 6.1.0 factory resolves its configured scroll template, then generates
// a Cast activity for the exact compendium spell. Validate the observed link,
// not a substitute scroll implementation or a name-based inference.
const scrollRefused=()=>{throw Error("Native scroll source or Cast link unverified");};
const scrollLevel=doc=>doc?.system?.level;
function exactScrollLink(doc,data,{spellUuid,templateUuid,level,identifier,usesDigest,quantity}){
  if(doc?.type!=="consumable"||data?.type!=="consumable"||
     data.system?.type?.value!=="scroll"||doc.system?.type?.value!=="scroll"||
     data.system?.source?.rules!=="2024"||doc.system?.source?.rules!=="2024"||
     data.system?.identifier!==identifier||doc.system?.identifier!==identifier||
     exactOwnedRef(data)!==templateUuid||exactOwnedRef(doc)!==templateUuid||
     data.flags?.dnd5e?.spellLevel?.base!==level||data.flags?.dnd5e?.spellLevel?.value!==level||
     doc.flags?.dnd5e?.spellLevel?.base!==level||doc.flags?.dnd5e?.spellLevel?.value!==level||
     data.system?.quantity!==quantity||doc.system?.quantity!==quantity||
     nativeValueDigest(data.system?.uses)!==usesDigest)
    scrollRefused();
  const raw=data.system?.activities;
  if(!raw||typeof raw!=="object"||Array.isArray(raw))scrollRefused();
  const entries=Object.entries(raw);
  if(entries.length!==1)scrollRefused();
  const [id,activity]=entries[0],native=doc.system?.activities?.get?.(id);
  if(!ID.test(id)||activity?._id!==id||activity.type!=="cast"||
     doc.system?.activities?.size!==1||native?.id!==id||native.type!=="cast"||
     activity.spell?.uuid!==spellUuid||native.spell?.uuid!==spellUuid||
     activity.spell?.level!==level||native.spell?.level!==level||
     activity.spell?.challenge?.override!==true||native.spell?.challenge?.override!==true)
    scrollRefused();
  // Native factory creates one item-use consumption. Never synthesize a
  // replacement target or a cache if the returned activity differs.
  const consumes=targets=>{
    if(!Array.isArray(targets)||targets.length!==1)return false;
    const target=targets[0];
    return target?.type==="itemUses"&&target.value==="1"&&!(target.target??"")&&
      !(target.scaling?.mode??"")&&!(target.scaling?.formula??"");
  };
  if(!consumes(activity.consumption?.targets)||!consumes(native.consumption?.targets)||
     activity.consumption?.scaling?.allowed===true||native.consumption?.scaling?.allowed===true)
    scrollRefused();
  return id;
}
async function prepareNativeScrollPlan({spellUuid},env={}){
  const runtime=env.runtime??globalThis.game,config=env.config??globalThis.CONFIG;
  const user=runtime?.user,role=user?.role,world=runtime?.world?.id;
  const principal=()=>!!user&&runtime.user===user&&user.role===role&&runtime.world?.id===world;
  const spell=await exactCompendiumItem(spellUuid,{...env,runtime});
  if(spell.type!=="spell")throw Error("Source is not a spell");
  const Item=config?.Item?.documentClass;
  if(typeof Item?.createScrollFromCompendiumSpell!=="function")throw Error("Native scroll creation unavailable");
  const level=scrollLevel(spell),templateUuid=config?.DND5E?.spellScrollIds?.[level];
  // Modern configuration supplies a complete UUID. Legacy short IDs and
  // unqualified factory variants are not substitutes.
  if(runtime.system?.version!=="6.1.0"||!principal()||
     !Number.isInteger(level)||level<0||level>9||spell._source?.system?.level!==level||
     typeof templateUuid!=="string"||!UUID.test(templateUuid))scrollRefused();
  const spellDigest=nativeValueDigest(spell._source);
  const template=await exactCompendiumItem(templateUuid,{...env,runtime});
  const identifier=template.system?.identifier;
  if(template.type!=="consumable"||template.system?.type?.value!=="scroll"||
     template._source?.system?.type?.value!=="scroll"||
     template.system?.source?.rules!=="2024"||template._source?.system?.source?.rules!=="2024"||
     typeof identifier!=="string"||!identifier||template._source?.system?.identifier!==identifier||
     template._source?.flags?.dnd5e?.spellLevel?.base!==level||
     template._source?.flags?.dnd5e?.spellLevel?.value!==level||
     template.flags?.dnd5e?.spellLevel?.base!==level||template.flags?.dnd5e?.spellLevel?.value!==level||
     !template._source?.system?.uses||typeof template._source.system.uses!=="object"||
     !Number.isInteger(template._source?.system?.quantity)||template._source.system.quantity<1||
     template.system?.quantity!==template._source.system.quantity||
     Object.keys(template._source?.system?.activities??{}).length!==0||
     template.system?.activities?.size!==0)scrollRefused();
  const templateDigest=nativeValueDigest(template._source);
  const context={spellUuid,templateUuid,level,identifier,
    usesDigest:nativeValueDigest(template._source.system.uses),quantity:template._source.system.quantity};
  const sourceCurrent=(doc,uuid,digest)=>principal()&&doc.uuid===uuid&&
    doc.testUserPermission?.(user,"OBSERVER")&&
    runtime.packs.get(uuid.split(".").slice(1,3).join("."))?.testUserPermission?.(user,"OBSERVER")&&
    nativeValueDigest(doc._source)===digest;
  const spellCurrent=doc=>sourceCurrent(doc,spellUuid,spellDigest)&&doc.type==="spell"&&scrollLevel(doc)===level;
  const templateCurrent=doc=>sourceCurrent(doc,templateUuid,templateDigest)&&doc.type==="consumable"&&
    doc.system?.identifier===identifier&&doc.system?.type?.value==="scroll"&&
    doc.system?.source?.rules==="2024"&&doc.system?.quantity===context.quantity&&
    doc.flags?.dnd5e?.spellLevel?.base===level&&doc.flags?.dnd5e?.spellLevel?.value===level&&
    doc.system?.activities?.size===0;
  const basis=()=>spellCurrent(spell)&&templateCurrent(template)&&config.DND5E.spellScrollIds[level]===templateUuid;
  if(!basis())scrollRefused();
  const scroll=await Item.createScrollFromCompendiumSpell(spellUuid,{dialog:false,explanation:"reference"});
  if(!scroll||typeof scroll.toObject!=="function"||scroll.type!=="consumable")
    throw Error("Native scroll creation refused or unavailable");
  const data=scroll.toObject(),activityId=exactScrollLink(scroll,data,context),digest=nativeValueDigest(data);
  const current=()=>basis()&&exactScrollLink(scroll,data,context)===activityId&&nativeValueDigest(data)===digest;
  async function recheck(){
    if(!current())scrollRefused();
    const currentSpell=await exactCompendiumItem(spellUuid,{...env,runtime});
    if(!current()||!spellCurrent(currentSpell))scrollRefused();
    const currentTemplate=await exactCompendiumItem(templateUuid,{...env,runtime});
    if(!current()||!spellCurrent(currentSpell)||!templateCurrent(currentTemplate))scrollRefused();
  }
  await recheck();
  return {data,recheck,current,context,activityId};
}
export async function prepareNativeScroll(args,env={}){
  return (await prepareNativeScrollPlan(args,env)).data;
}

export async function prepareNativeItem({ sourceUuid }, env = {}) {
  const runtime = env.runtime ?? globalThis.game;
  const item = await exactCompendiumItem(sourceUuid, { ...env, runtime });
  if (typeof runtime.items?.fromCompendium !== "function") throw new Error("Native compendium conversion unavailable");
  const data = runtime.items.fromCompendium(item);
  if (!data || typeof data !== "object") throw new Error("Native compendium conversion refused");
  return data;
}

// Narrow acquisition candidate: ordinary non-character-grant items. Cast sources fail before write
// because dnd5e 6.1.0 onCreateActivities launches an unawaited embedded creation. No fallback or polling.
export async function importOrdinaryItem({ actorId, sourceUuid }, env = {}) {
  const runtime = env.runtime ?? globalThis.game;
  if (typeof actorId !== "string" || !ID.test(actorId)) throw new Error("Invalid actor ID");
  const actor = runtime.actors.get(actorId);
  // Preserve the existing MCP character-write boundary conservatively: this candidate is GM only.
  if (![3, 4].includes(Number(runtime.user?.role)) || !actor?.isOwner || !actor.canUserModify?.(runtime.user, "update"))
    throw new Error("GM and actor ownership required");
  const item = await exactCompendiumItem(sourceUuid, { ...env, runtime });
  if (item.system?.source?.rules !== "2024") throw new Error("D&D 2024 source metadata required; outer MCP provenance policy still required");
  if (!["weapon", "equipment", "consumable", "tool", "loot"].includes(item.type))
    throw new Error("Import requires another native workflow");
  if ((item.system?.advancement?.size ?? Object.keys(item.system?.advancement ?? {}).length) || item.items?.length)
    throw new Error("Bundled item or advancement requires another workflow");
  const acts = [...(item.system?.activities ?? [])];
  if (acts.some(a => a.type === "cast")) throw new Error("Cast lifecycle pending transaction qualification");
  if (item.system?.container) throw new Error("Container reference requires native drop workflow");
  if (typeof runtime.items?.fromCompendium !== "function" || typeof actor.createEmbeddedDocuments !== "function")
    throw new Error("Native item acquisition unavailable");
  const data = runtime.items.fromCompendium(item);
  if (!data || typeof data !== "object") throw new Error("Native compendium conversion refused");
  if(actor.type==="character"){
    data.system.quantity=1;
    if("equipped" in data.system)data.system.equipped=false;
    if("attuned" in data.system)data.system.attuned=false;
    if("container" in data.system)data.system.container=null;
    if(data.flags?.dnd5e){delete data.flags.dnd5e.advancementOrigin;delete data.flags.dnd5e.advancementRoot;}
  }
  await exactCompendiumItem(sourceUuid,{...env,runtime});
  if(!actor.canUserModify(runtime.user,"update"))throw new Error("Actor permission changed");
  const result = await actor.createEmbeddedDocuments("Item", [data]);
  if (!Array.isArray(result) || result.length !== 1 || !result[0]?.id)
    throw new Error("Item creation acknowledgement incomplete; inspect Foundry before retrying");
  if(actor.type==="character"&&(result[0].system?.quantity!==1||result[0]._stats?.compendiumSource!==sourceUuid||result[0].system?.equipped===true||result[0].system?.attuned===true))throw new Error("Inventory acknowledgement incomplete; inspect Foundry before retrying");
  return { status: "committed", id: result[0].id, sourceUuid };
}

// Staging-only import route; no cache construction. The parent retains its mutation receipt after
// every mutation. Returned cache observations are not proof that detached hooks have finished.
export async function executeNativeImport(a,env={}){
  if(!a||Object.keys(a).some(k=>!["operation","sourceUuid","actorId"].includes(k))||!["import","inventory","scroll","world_actor"].includes(a.operation))throw new Error("Invalid native import operation");
  const runtime=env.runtime??globalThis.game, config=env.config??globalThis.CONFIG;
  const principal=runtime.user,role=principal?.role;
  if(![3,4].includes(Number(role)))throw new Error("GM required");
  if(a.operation==="world_actor")throw new Error("Actor compendium provenance is outside Item proof scope; import refused");
  const source=await exactCompendiumItem(a.sourceUuid,{...env,runtime});
  if(source.system?.source?.rules!=="2024")throw new Error("D&D 2024 metadata required");
  const actor=a.actorId===undefined?null:runtime.actors.get(a.actorId);
  if(a.actorId!==undefined&&(!ID.test(a.actorId)||!actor?.isOwner||!actor.canUserModify?.(runtime.user,"update")))throw new Error("Actor ownership required");
  if(actor?.type==="character"&&a.operation!=="inventory")throw new Error("Character imports require specialized acquisition");
  if(a.operation==="inventory"&&actor?.type!=="character")throw new Error("Character inventory required");
  if(a.operation!=="scroll"&&!["weapon","equipment","consumable","tool","loot","spell","container"].includes(source.type))throw new Error("Native grant/container/actor import requires a dedicated workflow");
  if(a.operation==="inventory"&&source.type==="spell")throw new Error("Inventory cannot grant spells");
  if((source.system?.advancement?.size??Object.keys(source.system?.advancement??{}).length)||source.items?.length||source.system?.container)throw new Error("Bundled item, container or advancement requires a dedicated workflow");
  await authorizeCastReferences(source,{...env,runtime});
  if(source.type==="container"&&a.operation!=="scroll")return importNativeContainer(a,source,actor,{...env,runtime,config});
  const scrollPlan=a.operation==="scroll"?await prepareNativeScrollPlan({spellUuid:a.sourceUuid},{...env,runtime,config}):null;
  const data=scrollPlan?scrollPlan.data:await prepareNativeItem({sourceUuid:a.sourceUuid},{...env,runtime});
  if(a.operation==="inventory"){
    data.system.quantity=1;
    if("equipped" in data.system)data.system.equipped=false;
    if("attuned" in data.system)data.system.attuned=false;
    if("container" in data.system)data.system.container=null;
    if(data.flags?.dnd5e){delete data.flags.dnd5e.advancementOrigin;delete data.flags.dnd5e.advancementRoot;}
  }
  // Only a narrow, ordinary NPC consumable drop is eligible. Character inventory,
  // scrolls, containers and grant paths retain their existing policy.
  if(a.operation==="import" && actor?.type==="npc" && source.type==="consumable" &&
     ![...(source.system?.activities??[])].some(x=>x.type==="cast")){
    const stack=await tryNativeNpcConsumableStack({actor,source,data,user:runtime.user});
    if(stack)return {status:"committed",id:stack.id,sourceUuid:a.sourceUuid,actorId:actor.id,cached:[],stacked:true};
  }
  const Item=config?.Item?.documentClass;
  if(!actor&&!Item?.canUserCreate?.(runtime.user))throw new Error("World Item creation not authorized");
  const current=await exactCompendiumItem(a.sourceUuid,{...env,runtime});
  await authorizeCastReferences(current,{...env,runtime});
  if(scrollPlan){
    await scrollPlan.recheck();
    if(runtime.user!==principal||principal.role!==role||!scrollPlan.current()||
       (actor&&(runtime.actors.get(a.actorId)!==actor||!actor.isOwner||!actor.canUserModify(principal,"update"))))
      scrollRefused();
    // This marker is descriptive only, never source or cache authorization.
    data.flags??={};data.flags.mcp??={};data.flags.mcp.spellScroll=a.sourceUuid;
  }
  if(actor?!actor.canUserModify(runtime.user,"update"):!Item?.canUserCreate?.(runtime.user))throw new Error("Import permission changed");
  const result=actor?await actor.createEmbeddedDocuments("Item",[data]):await Item.createDocuments([data]);
  if(!Array.isArray(result)||result.length!==1||!result[0]?.id)throw new Error("Native import acknowledgement incomplete; inspect Foundry before retrying");
  const item=result[0];
  if(scrollPlan){
    // A native creation acknowledgement is not proof of detached Cast cache
    // completion. Verify the actual scroll's exact link and identity only.
    const collection=actor?.items??runtime.items;
    try{
      if(runtime.user!==principal||principal.role!==role||
         (actor&&(runtime.actors.get(a.actorId)!==actor||!actor.isOwner||!actor.canUserModify(principal,"update")))||
         collection?.get?.(item.id)!==item||!item.isOwner||!item.testUserPermission?.(principal,"OWNER")||
         typeof item.toObject!=="function"||
         exactScrollLink(item,item.toObject(),scrollPlan.context)!==scrollPlan.activityId)scrollRefused();
    }catch{throw Error("Native scroll creation acknowledgement unverified; inspect Foundry before retrying");}
  }
  if(a.operation==="inventory"&&(item.system?.quantity!==1||item._stats?.compendiumSource!==a.sourceUuid||item.system?.equipped===true||item.system?.attuned===true))throw new Error("Inventory acknowledgement incomplete; inspect Foundry before retrying");
  const cached=actor?[...(item.system?.activities??[])].filter(x=>x.type==="cast").map(x=>({activityId:x.id??x._id,observedCacheId:x.cachedSpell?.id??null})):[];
  return {status:"committed",id:item.id,sourceUuid:a.sourceUuid,actorId:actor?.id??null,cached};
}

async function authorizeCastReferences(item,env){
  for(const activity of item.system?.activities??[]){
    if(activity.type!=="cast")continue;
    const spell=await exactCompendiumItem(activity.spell?.uuid,env);
    if(spell.type!=="spell"||spell.system?.source?.rules!=="2024")throw new Error("Invalid or unverified Cast spell reference");
  }
}
async function importWorldActor(a,env){
  const {runtime,config}=env;
  if(a.actorId!==undefined)throw new Error("Actor source can only be imported into world");
  const m=typeof a.sourceUuid==="string"&&/^Compendium\.([^.]+)\.([^.]+)\.Actor\.([A-Za-z0-9]{16})$/.exec(a.sourceUuid);
  if(!m)throw new Error("Exact Actor compendium UUID required");
  const pack=runtime.packs.get(m[1]+"."+m[2]);
  if(!pack||pack.documentName!=="Actor"||!pack.testUserPermission?.(runtime.user,"OBSERVER"))throw new Error("Actor source not available");
  const resolve=env.resolve??globalThis.fromUuid;
  const source=await resolve(a.sourceUuid);
  if(!source||source.uuid!==a.sourceUuid||source.documentName!=="Actor"||!source.testUserPermission?.(runtime.user,"OBSERVER"))throw new Error("Exact Actor unavailable");
  if(!["npc","vehicle","group"].includes(source.type)||source.system?.source?.rules!=="2024")throw new Error("Only explicit 2024 non-character actor imports are qualified for staging");
  // Native Actor import owns embedded data migration. No same-ID replacement or synthetic grant.
  for(const item of source.items??[])await authorizeCastReferences(item,env);
  const Actor=config?.Actor?.documentClass;
  if(!Actor?.canUserCreate?.(runtime.user)||typeof runtime.actors.fromCompendium!=="function")throw new Error("Actor creation not authorized or unavailable");
  const data=runtime.actors.fromCompendium(source,{keepId:false});
  if(!data||typeof data!=="object")throw new Error("Native actor conversion unavailable");
  const result=await Actor.createDocuments([data],{keepId:false});
  if(!Array.isArray(result)||result.length!==1||!result[0]?.id)throw new Error("Native Actor import acknowledgement incomplete");
  return {status:"committed",id:result[0].id,sourceUuid:a.sourceUuid,documentName:"Actor"};
}
async function importNativeContainer(a,source,actor,env){
  const {runtime,config}=env;
  const Item=config?.Item?.documentClass;
  if(typeof Item?.createWithContents!=="function")throw new Error("Native container preparation unavailable");
  // Exact inventory policy forbids bundled acquisitions. A non-character/world import may use
  // native recursive container preparation with each encountered child checked before writes.
  const contents=await source.system.contents;
  if(a.operation==="inventory"&&contents&&[...contents].length)throw new Error("Bundled inventory acquisition requires separate reviewed workflow");
  if(!actor&&!Item.canUserCreate?.(runtime.user))throw new Error("World Item creation not authorized");
  let seen=0;const sources=new Set();
  const data=await Item.createWithContents([source],{transformAll:async doc=>{
    if(++seen>50)throw new Error("Container import exceeds staged size limit");
    if(!doc?.uuid||!doc.testUserPermission?.(runtime.user,"OBSERVER")||doc.system?.source?.rules!=="2024")throw new Error("Container child unavailable or unverified");
    if(doc.pack&&!runtime.packs.get(doc.pack)?.testUserPermission?.(runtime.user,"OBSERVER"))throw new Error("Container child pack unavailable");
    await assertRuntimeSource(doc,doc.uuid,runtime.user,"imports",doc.type,runtime);sources.add(doc.uuid);
    if(!["weapon","equipment","consumable","tool","loot","container"].includes(doc.type)||doc.system?.advancement?.size)throw new Error("Container child requires separate workflow");
    await authorizeCastReferences(doc,env);
    const converted=runtime.items.fromCompendium(doc,{keepId:true,clearSort:false});
    if(!converted)throw new Error("Native container child conversion unavailable");
    if(a.operation==="inventory"){
      converted.system.quantity=1;
      if("equipped" in converted.system)converted.system.equipped=false;
      if("attuned" in converted.system)converted.system.attuned=false;
      if(converted.flags?.dnd5e){delete converted.flags.dnd5e.advancementOrigin;delete converted.flags.dnd5e.advancementRoot;}
    }
    return converted;
  }});
  if(!Array.isArray(data)||!data.length||data.length!==seen||data.some(d=>!ID.test(d._id)))throw new Error("Native container preparation incomplete");
  const ids=data.map(d=>d._id);
  if(new Set(ids).size!==ids.length||ids.some(id=>(actor?.items??runtime.items).get(id)))throw new Error("Container ID collision; no write sent");
  for(const uuid of sources){const current=await exactCompendiumItem(uuid,env);await authorizeCastReferences(current,env);}
  if(actor?!actor.canUserModify(runtime.user,"update"):!Item.canUserCreate?.(runtime.user))throw new Error("Container permission changed");
  const result=actor?await actor.createEmbeddedDocuments("Item",data,{keepId:true}):await Item.createDocuments(data,{keepId:true});
  if(!Array.isArray(result)||result.length!==ids.length||ids.some(id=>!result.some(d=>d.id===id)))throw new Error("Native container creation acknowledgement incomplete");
  return {status:"committed",id:ids[0],ids,actorId:actor?.id??null,sourceUuid:a.sourceUuid};
}
