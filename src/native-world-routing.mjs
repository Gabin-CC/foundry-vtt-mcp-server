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
  // Other operations remain explicitly blocked until their semantics and permission parity are qualified.
  throw new Error("Public world operation not yet qualified in native staging: "+name);
}
