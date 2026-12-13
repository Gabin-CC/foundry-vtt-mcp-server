import { book2024 } from "./book-sources.mjs";
import { translateDoc } from "./dnd5e.mjs";
import { sanitizeItemData } from "./repair.mjs";
import { isStub, GM_ROLE } from "./access.mjs";
import { randomId } from "./tool-context.mjs";
import { captureActorState, sameActorState } from "./actor-progress.mjs";
import { saveSnapshot, finalizeActorSnapshot } from "./snapshots.mjs";

const UUID=/^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const GEAR=new Set(["weapon","equipment","consumable","loot","tool","container","backpack"]);
const publisher=pack=>/^dnd5e\.equipment24$/.test(pack)||pack.startsWith("dnd-players-handbook.");
const plain=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);

// No fallback to a different compendium, no arbitrary overrides, no
// class/feat/spell grants. Metadata is book evidence, not a copyright or
// content-integrity attestation. The GM still authorizes the acquisition.
export async function planInventoryAcquisition(fs,actor,entries) {
  if(Number(fs.user?.role)<GM_ROLE)throw new Error("Inventory acquisitions require a GM.");
  if(actor?.type!=="character")throw new Error("Inventory acquisition requires an existing character.");
  if(!Array.isArray(entries)||!entries.length||entries.length>50)throw new Error("Provide 1 to 50 compendium entries.");
  const packs=(await fs.worldData()).packs||[];
  const data=[];
  for(const entry of entries){
    if(!plain(entry)||Object.keys(entry).some(k=>!["uuid","quantity"].includes(k)))
      throw new Error("Inventory entries accept only uuid and quantity.");
    const m=UUID.exec(entry.uuid||"");
    const quantity=entry.quantity??1;
    if(!m||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000)
      throw new Error("An exact compendium Item UUID and quantity from 1 to 10000 are required.");
    const [,pack,id]=m;
    if(!packs.some(p=>p.id===pack&&p.type==="Item"))throw new Error("Exact source pack is unavailable.");
    const raw=(await fs.doc("get","Item",{pack,query:{_id:id}})).find(d=>d._id===id);
    if(!raw||isStub(raw)||!GEAR.has(raw.type)||!plain(raw.system)||raw.system.source?.rules!=="2024")
      throw new Error("Exact source is not an accessible D&D 2024 inventory item.");
    const evidence=publisher(pack)?{ok:true,book:"2024 publisher pack"}:book2024(raw);
    if(!evidence.ok)throw new Error("Source book is unverified: "+evidence.reason);
    if(["container","backpack"].includes(raw.type)&&quantity!==1)
      throw new Error("Acquire containers individually.");
    if((raw.items||[]).length||Object.keys(raw.system.advancement||{}).length)
      throw new Error("Bundled items or inventory advancement grants require a separate reviewed workflow.");
    const d=structuredClone(await translateDoc(pack,raw));
    for(const k of ["_id","folder","sort","ownership","_stats","__pack","items"])delete d[k];
    d._stats={compendiumSource:entry.uuid};
    d.flags={...(d.flags||{}),dnd5e:{...(d.flags?.dnd5e||{}),sourceId:entry.uuid}};
    delete d.flags.dnd5e.advancementOrigin;delete d.flags.dnd5e.advancementRoot;
    d.system.quantity=quantity;
    if("equipped" in d.system)d.system.equipped=false;
    if("attuned" in d.system)d.system.attuned=false;
    if("container" in d.system)d.system.container=null;
    sanitizeItemData(d);
    data.push({doc:d,source:entry.uuid,quantity,book:evidence.book});
  }
  return data;
}

export async function acquireInventory(fs,actor,entries,{apply=false,readActor}={}) {
  if(typeof apply!=="boolean")throw new Error("apply must be a boolean.");
  const plan=await planInventoryAcquisition(fs,actor,entries);
  const items=plan.map(p=>({uuid:p.source,nom:p.doc.name,type:p.doc.type,quantity:p.quantity,book:p.book}));
  if(!apply)return {simulation:true,pret:true,a:actor.name,articles:items};
  const before=captureActorState(actor);
  if(!sameActorState(before,captureActorState(await readActor(actor._id))))throw new Error("Character changed during acquisition preflight.");
  const used=new Set(before.items.map(i=>i._id));
  for(const p of plan){let id;do{id=randomId();}while(used.has(id));used.add(id);p.doc._id=id;}
  const snapshot=await saveSnapshot(fs,"give_loot",actor.name+": exact-source inventory",
    [{action:"actor_state",type:"Actor",actor_id:actor._id,before}]);
  let finalized=false;
  try{
    await fs.doc("create","Item",{parentUuid:"Actor."+actor._id,data:plan.map(p=>p.doc),keepId:true,modifiedTime:Date.now()});
    const fresh=await readActor(actor._id);
    for(const p of plan){
      const i=fresh.items.find(i=>i._id===p.doc._id);
      if(!i||i.type!==p.doc.type||i.system?.quantity!==p.quantity||
        i._stats?.compendiumSource!==p.source||i.system?.equipped===true||i.system?.attuned===true)
        throw new Error("Created inventory item failed post-write verification: "+p.source);
    }
    await finalizeActorSnapshot(snapshot,actor._id,captureActorState(fresh));finalized=true;
    return {simulation:false,pret:true,a:actor.name,articles:items.map((i,n)=>({...i,id:plan[n].doc._id})),instantane:snapshot,automatic_restore:false};
  }catch(e){
    return {erreur:e.message,a:actor.name,instantane:snapshot,restauration_disponible:false,outcome:"uncertain",snapshot_status:finalized?"observed":"not_finalized"};
  }
}

// Parent-only preflight for the staged native route. No translated/sanitized
// creation payload, no legacy book whitelist for declared non-spell gear.
// The native worker must still re-resolve and authorize the exact document,
// including any linked spell, against the server-selected source policy.
export async function planNativeInventoryCandidate(fs,actor,entries) {
  const mode=process.env.FOUNDRY_NATIVE_SOURCE_MODE??"certified";
  if(!["certified","native-declared"].includes(mode))throw new Error("Invalid server native source mode");
  if(Number(fs.user?.role)!==4||actor?.type!=="character"||isStub(actor))
    throw new Error("Full GM and existing character required for native staging.");
  if(!Array.isArray(entries)||entries.length!==1)throw new Error("Native staging accepts exactly one approved item with quantity 1");
  const entry=entries[0];
  if(!plain(entry)||Object.keys(entry).some(k=>!["uuid","quantity"].includes(k))||
     (entry.quantity!==undefined&&entry.quantity!==1))
    throw new Error("Native staging accepts exactly one approved item with quantity 1");
  const m=typeof entry.uuid==="string"&&UUID.exec(entry.uuid);
  if(!m)throw new Error("Exact compendium Item UUID required.");
  const [,pack,id]=m;
  if(["dnd5e.items","dnd5e.classes","dnd5e.subclasses","dnd5e.races","dnd5e.backgrounds","dnd5e.classfeatures","dnd5e.spells","dnd5e.monsterfeatures"].includes(pack))
    throw new Error("Legacy source pack refused.");
  const packs=(await fs.worldData()).packs||[];
  if(!packs.some(p=>p.id===pack&&p.type==="Item"))throw new Error("Exact source pack is unavailable.");
  const raw=(await fs.doc("get","Item",{pack,query:{_id:id}})).find(d=>d._id===id);
  if(!raw||isStub(raw)||!GEAR.has(raw.type)||raw.type==="backpack"||!plain(raw.system)||raw.system.source?.rules!=="2024")
    throw new Error("Exact source is not an accessible D&D 2024 inventory item.");
  if((raw.items||[]).length||Object.keys(raw.system.advancement||{}).length||raw.system.container)
    throw new Error("Bundled items, container links or inventory advancement require a separate native workflow.");
  const evidence=mode==="certified"?(publisher(pack)?{ok:true,book:"2024 publisher pack"}:book2024(raw)):
    {ok:true,book:typeof raw.system.source.book==="string"?raw.system.source.book:null};
  if(!evidence.ok)throw new Error("Source book is unverified: "+evidence.reason);
  return {source:entry.uuid,quantity:1,name:raw.name,type:raw.type,book:evidence.book,
    source_scope:"parent_metadata_only_native_admission_required"};
}
