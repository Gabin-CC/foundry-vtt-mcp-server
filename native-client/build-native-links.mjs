// Build only: preserve the identities of the native source, newly owned
// Item and the two LocalDocumentFields. No derivation of origin mechanics.
import {exactOwnedRef} from "./source-policy.mjs";
const fieldFor=Object.freeze({race:"race",background:"background"});
const ID=/^[A-Za-z0-9]{16}$/;
const refuse=message=>{throw Error(message);};

export function exactBuildItem(actor,source){
  if(!actor||!source?.uuid||!["race","background","class"].includes(source.type)||!actor.items||!actor.itemTypes)
    refuse("Native build item identity unavailable");
  const typed=actor.itemTypes[source.type], all=Array.from(actor.items.values());
  if(!Array.isArray(typed))refuse("Native build item collection unavailable");
  const matches=all.filter(i=>i.type===source.type);
  // A build starts from a blank, single-class actor; do not identify
  // a class by a translated name or identifier, nor select one duplicate.
  if(matches.length!==1||typed.length!==1||typed[0]!==matches[0])
    refuse("Native build item missing or ambiguous");
  const item=matches[0];
  if(!ID.test(item.id??"")||actor.items.get(item.id)!==item||item.actor!==actor||
     item._source?.type!==source.type||exactOwnedRef(item)!==source.uuid)
    refuse("Native build exact owned item mismatch");
  return item;
}

export function exactBuildClass(actor,source,previousLevel){
  const item=exactBuildItem(actor,source);
  if(source.type!=="class"||!Number.isInteger(previousLevel)||previousLevel<1||
     item.system?.levels!==previousLevel||item._source?.system?.levels!==previousLevel)
    refuse("Native build class level mismatch");
  return item;
}

export async function synchronizeBuildOrigin(actor,source,{persisted=false,user,actors,currentUser=()=>user}={}){
  const field=fieldFor[source?.type];
  if(!field)refuse("Unsupported native origin link");
  const item=exactBuildItem(actor,source), id=item.id, role=user?.role;
  const guard=()=>{
    if(exactBuildItem(actor,source)!==item)refuse("Native build origin identity changed");
    if(persisted&&(actors?.get(actor.id)!==actor||currentUser()!==user||user?.role!==role||!actor.canUserModify?.(user,"update")))
      refuse("Native build origin ownership changed");
    const raw=actor._source?.system?.details?.[field],prepared=actor.system?.details?.[field];
    if(raw!==undefined&&raw!==null&&raw!==""&&raw!==id)refuse("Native build origin link conflicts");
    // A prepared LocalDocumentField may fall back to the exact owned Item
    // even while its raw pointer is empty. A different resolved object is drift.
    if(prepared!==undefined&&prepared!==null&&prepared!==""&&prepared!==item&&prepared!==id)
      refuse("Native build prepared origin link conflicts");
    return raw;
  };
  if(guard()!==id){
    const patch={["system.details."+field]:id};
    if(persisted){
      // The exact pointer is set by RaceData/BackgroundData._onCreate via an
      // unawaited actor.update. Await the same pointer only when absent, as
      // the previous race-only bridge did. No new mechanical content.
      const ack=await actor.update(patch);
      if(ack!==actor)refuse("Native build origin update not acknowledged");
    }else{
      // Temporary manager clones do not run the persisted create lifecycle.
      // Mirror only its LocalDocumentField link so native preparation runs.
      actor.updateSource(patch);
      actor.reset();
    }
  }
  if(guard()!==id||actor.system?.details?.[field]!==item)
    refuse("Native build origin link not observed");
  return {type:source.type,source:source.uuid,field};
}

export async function requireBuildManagerSteps(manager,stage){
  if(!Array.isArray(manager?.steps)||!manager.steps.length){
    await manager?.close?.({skipConfirmation:true});
    // Native sheet would take the ordinary document lifecycle path rather
    // than render an empty manager. That path needs actual qualification.
    throw Object.assign(Error("Native build manager has no applicable advancement steps"),{buildStage:stage,buildCode:"native_direct_drop_path_not_qualified"});
  }
  return manager;
}
