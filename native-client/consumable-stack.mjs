// D&D5e 6.1.0 BaseActorSheet._onDropStackConsumables is the native
// drop helper. It needs inventorySource, not a rendered DOM or an actual drag event.
// Scope to ordinary NPC consumables in the existing protected staging dispatcher.
function canonical(value) {
  if(Array.isArray(value))return value.map(canonical);
  if(value!==null && typeof value==="object")
    return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
function projection(d) {
  const {quantity,...system}=d.system;
  return JSON.stringify(canonical({type:d.type,name:d.name,system,effects:d.effects??[],flags:d.flags??{}}));
}
export async function tryNativeNpcConsumableStack({actor,source,data,user}){
  if(Number(user?.role)!==4 || actor?.type!=="npc" || !actor.isOwner ||
      !actor.canUserModify?.(user,"update") || source?.type!=="consumable" ||
      source.system?.source?.rules!=="2024")throw Error("NPC stack not authorized");
  if(data?.type!=="consumable" || data._stats?.compendiumSource!==source.uuid ||
      !data.system || data.system.container!=null ||
      !Number.isSafeInteger(data.system.quantity) || data.system.quantity<1 ||
      data.flags?.dnd5e?.bastionClaim)throw Error("Native consumable source data unavailable");
  if(typeof actor.sourcedItems?.get!=="function")throw Error("Native sourced item index unavailable");
  const indexed=actor.sourcedItems.get(source.uuid,{legacy:false});
  // Inspect the native index for authorization; the native sheet selects and updates.
  const matches=[...(indexed??[])].filter(i=>i.name===data.name && i.system?.container===null);
  if(!matches.length)return null;
  if(matches.length!==1)throw Error("Ambiguous native consumable stack");
  const target=matches[0];
  if(actor.items.get(target.id)!==target || target.parent!==actor || target.type!=="consumable" ||
      !target.isOwner || !target.canUserModify?.(user,"update") ||
      target._stats?.compendiumSource!==source.uuid ||
      target.system?.source?.rules!=="2024" || typeof target.toObject!=="function" ||
      [...(target.system?.activities??[])].some(a=>a.type==="cast") ||
      projection(target.toObject())!==projection(data))
    throw Error("Native stack target differs or is not authorized");
  const before=target.system.quantity;
  if(!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(before+data.system.quantity))
    throw Error("Native stack quantity unavailable");
  const sheet=actor.sheet;
  if(sheet?.inventorySource!==actor || typeof sheet._onDropStackConsumables!=="function")
    throw Error("Native actor sheet stack helper unavailable");
  if(!actor.canUserModify?.(user,"update") || !target.canUserModify?.(user,"update") ||
      actor.items.get(target.id)!==target || target.system.quantity!==before)
    throw Error("Native stack changed before invocation");
  // Await the native update promise rather than the UI's fire-and-forget call.
  // Never create a duplicate if the selected native operation fails or returns null.
  const result=await sheet._onDropStackConsumables(undefined,data,{container:null});
  const persisted=actor.items.get(target.id);
  if(!result || result.id!==target.id || !persisted ||
      persisted.system.quantity!==before+data.system.quantity ||
      persisted._stats?.compendiumSource!==source.uuid)
    throw Error("Native stack acknowledgement incomplete; inspect Foundry before retrying");
  return persisted;
}
