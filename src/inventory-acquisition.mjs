import { book2024 } from "./book-sources.mjs";
import { packsOf, packIndex } from "./pack-catalog.mjs";
import { withoutReplacedOlder } from "../native-client/same-name.mjs";
import { translateDoc } from "./dnd5e.mjs";
import { sanitizeItemData } from "./repair.mjs";
import { isStub, GM_ROLE } from "./access.mjs";
import { captureActorState, sameActorState } from "./actor-progress.mjs";
import { saveSnapshot, finalizeActorSnapshot } from "./snapshots.mjs";

const UUID=/^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const GEAR=new Set(["weapon","equipment","consumable","loot","tool","container","backpack"]);
const publisher=pack=>/^dnd5e\.equipment24$/.test(pack)||pack.startsWith("dnd-players-handbook.");
const plain=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);

// No fallback to a different compendium, no arbitrary overrides, no
// class/feat/spell grants. Metadata is book evidence, not a copyright or
// content-integrity attestation. The GM still authorizes the acquisition.
// A 2014 item is acquired only when no 2024 inventory item has the same name (PHB 2024 p. 5): the 2024
// version replaces it. Every installed Item pack is searched by untranslated name; a hit is a refusal, never a swap.
async function olderEvidence(fs,raw){
  const candidates=[raw];
  for(const p of (await packsOf(fs)).filter(p=>p.type==="Item"))
    for(const e of await packIndex(fs,p))
      if(GEAR.has(e.type)&&e.system?.source?.rules==="2024")candidates.push({...e,uuid:`Compendium.${p.id}.Item.${e._id}`});
  const {replaced}=withoutReplacedOlder(candidates,{kindOf:()=>"gear"});
  const by=replaced.find(r=>r.entry===raw)?.by;
  if(by)return {ok:false,reason:`the 2024 item ${by.uuid} of the same name replaces this 2014 item (PHB 2024 p. 5)`};
  const book=String(raw.system.source.book??"").trim();
  if(!book)return {ok:false,reason:"the 2014 item names no source book"};
  return {ok:true,book:`${book} (2014, no 2024 version)`};
}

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
    if(!raw||isStub(raw)||!GEAR.has(raw.type)||!plain(raw.system)||!["2014","2024"].includes(raw.system.source?.rules))
      throw new Error("Exact source is not an accessible D&D inventory item declaring its rules edition.");
    const evidence=raw.system.source.rules==="2014"?await olderEvidence(fs,raw)
      :publisher(pack)?{ok:true,book:"2024 publisher pack"}:book2024(raw);
    if(!evidence.ok)throw new Error("Source refused: "+evidence.reason);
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

export async function acquireInventory(fs,actor,entries,{apply=false,readActor,create}={}) {
  if(typeof apply!=="boolean")throw new Error("apply must be a boolean.");
  const plan=await planInventoryAcquisition(fs,actor,entries);
  const items=plan.map(p=>({uuid:p.source,nom:p.doc.name,type:p.doc.type,quantity:p.quantity,book:p.book}));
  if(!apply)return {simulation:true,pret:true,a:actor.name,articles:items};
  const before=captureActorState(actor);
  if(!sameActorState(before,captureActorState(await readActor(actor._id))))throw new Error("Character changed during acquisition preflight.");
  const snapshot=await saveSnapshot(fs,"give_loot",actor.name+": exact-source inventory",
    [{action:"actor_state",type:"Actor",actor_id:actor._id,before}]);
  let finalized=false;
  try{
    // Created by Foundry and dnd5e in the headless client (fromCompendium, createWithContents), as the caller.
    const made=await create(plan.map(p=>({uuid:p.source,quantity:p.quantity,equipped:false,attuned:false})));
    const ids=(made?.created??[]).map(c=>c.id);
    const fresh=await readActor(actor._id);
    for(const [n,p] of plan.entries()){
      const i=fresh.items.find(i=>i._id===ids[n]);
      p.doc._id=ids[n];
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
