// Public compatibility route for isolated native world qualification. No transport fallback.
const ID=/^[A-Za-z0-9]{16}$/;
const exact=(xs,ref,label)=>{
  const byId=xs.filter(x=>x._id===ref);
  const hits=byId.length?byId:xs.filter(x=>typeof ref==="string"&&x.name===ref);
  if(hits.length!==1||!ID.test(hits[0]._id??""))throw new Error("Missing or ambiguous "+label);
  return hits[0];
};
const only=(a,keys)=>{if(Object.keys(a).some(k=>!keys.includes(k)))throw new Error("Unsupported arguments in native staging");};
const docs=(fs,type,extra={})=>fs.doc("get",type,{query:{},...extra});
export function selectsNativePublicWorld(name,a,env=process.env){
  if(env.FOUNDRY_NATIVE_WORLD_STAGING!=="1")return false;
  return ["gm_combat","gm_music","roll_table","cards","add_from_compendium","give_loot","gm_scene"].includes(name)
    && !(name==="gm_music"&&a.action==="list")
    && !(name==="gm_scene"&&a.action==="list")
    && !(name==="roll_table"&&a.action==="show")
    && !(name==="cards"&&a.action==="list")
    && !(name==="give_loot"&&a.compendium_items!==undefined&&(a.apply===false||a.apply===undefined));
}
export async function planNativePublicWorld(fs,name,a){
  if(name==="gm_combat"){
    only(a,["action","scene","tokens"]);
    const op=a.action;
    if(!["start","status","next","previous"].includes(op))throw new Error("Combat action not qualified");
    if(op==="start"){
      const scenes=await docs(fs,"Scene");
      const scene=a.scene?exact(scenes,a.scene,"scene"):exact(scenes.filter(s=>s.active),scenes.find(s=>s.active)?._id,"active scene");
      const tokens=await docs(fs,"Token",{parentUuid:"Scene."+scene._id});
      const tokenIds=a.tokens===undefined?tokens.filter(t=>t.actorId).map(t=>t._id):a.tokens.map(t=>exact(tokens,t,"token")._id);
      return {domain:"combat",request:{operation:"create",sceneId:scene._id,...(tokenIds.length?{tokenIds}:{}),activate:true}};
    }
    if(a.tokens!==undefined)throw new Error("Tokens only accepted for start");
    const combats=await docs(fs,"Combat");
    const scene=a.scene?exact(await docs(fs,"Scene"),a.scene,"scene"):null;
    const active=combats.filter(c=>c.active&&(!scene||c.scene===scene._id));
    const combat=exact(active,active[0]?._id,"active combat");
    if(active.length!==1)throw new Error("Ambiguous active combat");
    return {domain:"combat",request:{operation:op,combatId:combat._id}};
  }
  if(name==="gm_music"){
    only(a,["action","playlist","sound"]);
    if(!["play","stop"].includes(a.action))throw new Error("Playlist action not qualified");
    const p=exact(await docs(fs,"Playlist"),a.playlist,"playlist");
    return {domain:"playlist",request:{operation:a.action,playlistId:p._id,...(a.sound!==undefined?{soundId:exact(p.sounds??[],a.sound,"sound")._id}:{})}};
  }
  if(name==="roll_table"){
    only(a,["table","action","count","chat","mode"]);
    const op=a.action??"draw";
    if(!["draw","reset"].includes(op))throw new Error("Table operation not qualified");
    if(typeof a.table!=="string"||a.table.startsWith("Compendium."))throw new Error("World table required in staging");
    const table=exact(await docs(fs,"RollTable"),a.table.replace(/^RollTable\./,""),"table");
    if(op==="reset"){
      if(a.count!==undefined||a.chat!==undefined||a.mode!==undefined)throw new Error("Unexpected reset options");
      return {domain:"table",request:{operation:op,tableId:table._id}};
    }
    if(a.chat!==undefined&&typeof a.chat!=="boolean")throw new Error("Invalid chat");
    if(a.chat===true&&!["mj","prive"].includes(a.mode))throw new Error("Only explicit private table chat is qualified");
    if(a.mode!==undefined&&!["mj","prive"].includes(a.mode))throw new Error("Public table chat not qualified");
    return {domain:"table",request:{operation:op,tableId:table._id,count:a.count??1,chat:a.chat===true,mode:a.mode==="mj"?"gm":"self"}};
  }
  if(name==="cards"){
    only(a,["action","from","to","number","how","cards","chat"]);
    const op=a.action;
    if(!["shuffle","recall","draw","deal","pass","discard"].includes(op))throw new Error("Card operation not qualified");
    if(a.chat!==undefined&&a.chat!==false)throw new Error("Card chat not qualified");
    const stacks=await docs(fs,"Cards"),from=exact(stacks,a.from,"source stack");
    const request={operation:op,fromId:from._id};
    if(["shuffle","recall"].includes(op)){
      only(a,["action","from","chat"]);return {domain:"cards",request};
    }
    if(!Array.isArray(a.to)||!a.to.length)throw new Error("Explicit card destinations required");
    request.toIds=a.to.map(x=>exact(stacks,x,"destination stack")._id);
    if(["draw","deal"].includes(op)){
      only(a,["action","from","to","number","how","chat"]);
      request.number=a.number??1;request.how=a.how??"top";
    }else{
      only(a,["action","from","to","cards","chat"]);
      if(!Array.isArray(a.cards)||!a.cards.length||a.cards.some(x=>typeof x!=="string"||!ID.test(x)))throw new Error("Exact card IDs required");
      request.cardIds=a.cards;
    }
    return {domain:"cards",request};
  }
  if(name==="add_from_compendium"){
    only(a,["actor","entries"]);
    if(typeof a.actor!=="string"||!Array.isArray(a.entries)||a.entries.length!==1)throw new Error("One ordinary item import into an existing NPC required");
    const e=a.entries[0];only(e,["uuid"]);
    if(typeof e.uuid!=="string"||!/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/.test(e.uuid))throw new Error("Exact Item UUID required");
    const actor=exact(await docs(fs,"Actor"),a.actor,"actor");
    if(actor.type==="character")throw new Error("Use exact-source give_loot");
    return {domain:"import_item",request:{actorId:actor._id,sourceUuid:e.uuid}};
  }
  if(name==="give_loot"){
    only(a,["actor","compendium_items","apply"]);
    if(a.apply!==true||!Array.isArray(a.compendium_items)||a.compendium_items.length!==1)throw new Error("Explicit single inventory acquisition required");
    const e=a.compendium_items[0];only(e,["uuid","quantity"]);
    if(e.quantity!==undefined&&e.quantity!==1)throw new Error("Only quantity 1 qualified");
    const actor=exact(await docs(fs,"Actor"),a.actor,"actor");
    if(actor.type!=="character")throw new Error("Character inventory required");
    return {domain:"import_item",request:{actorId:actor._id,sourceUuid:e.uuid}};
  }
  // Other operations remain explicitly blocked until their semantics and permission parity are qualified.
  throw new Error("Public world operation not yet qualified in native staging: "+name);
}
