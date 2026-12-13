// Qualification-only read model. Compare persisted effects, container relationships,
// and current resource state, not just derived maxima. Do not repair documents
// or infer equivalence. Generated identities are normalized only when the exact
// source relationship is unambiguous. Unknown reference forms stay literal.
import {isDeepStrictEqual as equal} from "node:util";
import {canonical} from "../native-client/workspace-proof-preflight.mjs";
import {exactOwnedRef} from "../native-client/source-policy.mjs";
const ID=/^[A-Za-z0-9]{16}$/;
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const fail=()=>{throw Error("Persistent parity evidence incomplete or ambiguous");};
const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]]));
const sorted=rows=>rows.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));

export function persistentCharacterEvidence(raw){
  if(raw?.type!=="character"||!ID.test(raw._id??"")||!Array.isArray(raw.items)||
     !Array.isArray(raw.effects)||!obj(raw.system))fail();
  // These are mandatory persistent character observations, not default values.
  const hp=raw.system.attributes?.hp;
  if(!obj(hp)||!Number.isFinite(hp.value)||!obj(raw.system.currency)||!Object.keys(raw.system.currency).length||
     !obj(raw.system.spells)||!obj(raw.system.resources))fail();
  const byId=new Map(), counts=new Map(), byItem=new Map();
  for(const item of raw.items){
    const ref=exactOwnedRef(item);
    if(!ref||!ID.test(item._id??"")||byId.has(item._id)||!obj(item.system)||!Array.isArray(item.effects))fail();
    byId.set(item._id,ref);byItem.set(item._id,item);counts.set(ref,(counts.get(ref)??0)+1);
  }
  // A dangling or cyclic container relationship cannot count as valid evidence.
  for(const item of raw.items){
    const chain=new Set([item._id]);
    let parent=item.system.container;
    while(parent!=null){
      const container=byItem.get(parent);
      if(!ID.test(parent)||!container||container.type!=="container"||chain.has(parent))fail();
      chain.add(parent);parent=container.system.container;
    }
  }
  function itemRef(id){
    const ref=byId.get(id);
    if(!ref||counts.get(ref)!==1)fail();
    return ref;
  }
  function reference(value){
    if(value===raw._id||value==="Actor."+raw._id)return "@actor";
    if(byId.has(value))return itemRef(value);
    const absolute="Actor."+raw._id+".Item.";
    const prefix=value.startsWith(absolute)?absolute:value.startsWith(".Item.")?".Item.":null;
    if(prefix){
      const tail=value.slice(prefix.length),[id,...rest]=tail.split(".");
      return itemRef(id)+(rest.length?"."+rest.join("."):"");
    }
    // Native advancementOrigin stores embedded Item ID followed by advancement ID.
    const m=/^([A-Za-z0-9]{16})\.([A-Za-z0-9]{16})$/.exec(value);
    if(m&&byId.has(m[1]))return itemRef(m[1])+"."+m[2];
    return value;
  }
  function normalize(value){
    if(typeof value==="string")return reference(value);
    if(Array.isArray(value))return value.map(normalize);
    if(obj(value)){
      const pairs=Object.entries(value).map(([k,v])=>[reference(k),normalize(v)]);
      if(new Set(pairs.map(([k])=>k)).size!==pairs.length)fail();
      return Object.fromEntries(pairs);
    }
    return value;
  }
  function effects(rows){
    const ids=new Set();
    return sorted(rows.map(effect=>{
      if(!obj(effect)||!ID.test(effect._id??"")||ids.has(effect._id))fail();
      ids.add(effect._id);
      // Effect IDs, modification timestamps and editor identity differ between
      // independent native UI and MCP operations. Preserve every other field,
      // including source/duplicate lineage, changes, duration, flags and riders.
      const copy=structuredClone(effect);
      delete copy._id;
      if(Object.hasOwn(copy,"_stats")){
        if(!obj(copy._stats))fail();
        for(const k of ["createdTime","modifiedTime","lastModifiedBy"])delete copy._stats[k];
      }
      return normalize(copy);
    }));
  }
  const items=sorted(raw.items.map(item=>{
    const s=item.system;
    if(s.container!=null&&(!ID.test(s.container)||!byId.has(s.container)))fail();
    // Container relationships are checked, not flattened into a bag of UUIDs.
    // Repeated identical sources are supported if no relationship is ambiguous.
    const container=s.container==null?null:itemRef(s.container);
    return {uuid:byId.get(item._id),type:item.type,container,effects:effects(item.effects),
      state:normalize(pick(s,["uses","activities","quantity","equipped","attuned","attunement","identified","currency","prepared","method",...(item.type==="spell"?["sourceItem","ability"]:[])]))};
  }));
  const s=raw.system;
  // A prepared LocalDocumentField fallback may conceal a missing persistent
  // pointer. Verify each stored link is to an exact owned document of its type.
  const origin_links={};
  for(const [field,type] of [["race","race"],["background","background"],["originalClass","class"]]){
    const owned=raw.items.filter(i=>i.type===type), id=s.details?.[field];
    if(type!=="class"&&owned.length>1)fail();
    if(!owned.length){if(id!=null&&id!=="")fail();origin_links[field]=null;continue;}
    if(!ID.test(id??"")||!owned.some(i=>i._id===id))fail();
    origin_links[field]=itemRef(id);
  }
  return canonical({actor_effects:effects(raw.effects),items,origin_links,actor_state:normalize({
    hp:pick(s.attributes?.hp??{},["value","temp","tempmax","max"]),
    spells:s.spells??null,resources:s.resources??null,currency:s.currency??null,
    exhaustion:s.attributes?.exhaustion??null,death:s.attributes?.death??null
  })});
}
export function comparePersistentCharacterEvidence(actual,reference){
  if(!obj(actual)||!obj(reference)||!Array.isArray(actual.actor_effects)||!Array.isArray(reference.actor_effects)||
     !Array.isArray(actual.items)||!Array.isArray(reference.items)||!obj(actual.actor_state)||!obj(reference.actor_state)||
     !obj(actual.origin_links)||!obj(reference.origin_links))
    return {status:"BLOCKED",reasons:["missing_persistent_parity_evidence"]};
  const reasons=[];
  if(!equal(actual.actor_effects,reference.actor_effects))reasons.push("persistent_actor_effects_differ");
  if(!equal(actual.items,reference.items))reasons.push("persistent_item_effects_containment_or_state_differ");
  if(!equal(actual.actor_state,reference.actor_state))reasons.push("persistent_actor_resources_differ");
  if(!equal(actual.origin_links,reference.origin_links))reasons.push("persistent_origin_links_differ");
  return {status:reasons.length?"FAIL":"PASS",reasons};
}
