// Existing public tools -> typed native action via the existing worker transport.
// Staging only: #178 must be installed, and a complete MCP world transaction must already be active.
// No raw write fallback after selecting native. No independent transaction queue.
import { findActor } from "./tool-context.mjs";
import { planNativeInventoryCandidate } from "./inventory-acquisition.mjs";
const ID = /^[A-Za-z0-9]{16}$/;
const modes = { public: "public", mj: "gm", aveugle: "blind", prive: "self" };
const isGM = fs => Number(fs.user?.role)===4;
export function selectsNativePublicWorld(name,a,env=process.env){
  if(env.FOUNDRY_NATIVE_WORLD_STAGING!=="1")return false;
  return ["gm_combat","gm_music","roll_table","cards","add_from_compendium","give_loot","gm_scene"].includes(name)
    && !(name==="gm_scene"&&a.action==="list")
    && !(name==="give_loot"&&a.compendium_items!==undefined&&(a.apply===false||a.apply===undefined)&&env.FOUNDRY_NATIVE_SOURCE_MODE!=="native-declared");
}
function only(a, keys) {
  if (!a || typeof a !== "object" || Array.isArray(a) || Object.keys(a).some(k => !keys.includes(k))) throw new Error("Unsupported native world arguments");
}
function refs(rows, ref, label) {
  if (typeof ref !== "string" || !ref.trim()) throw new Error(label + " reference required");
  const direct = rows.filter(d => d._id === ref);
  const norm = s => String(s ?? "").normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
  const exact = direct.length ? direct : rows.filter(d => norm(d.name) === norm(ref));
  if (exact.length !== 1) throw new Error(label + " unavailable or ambiguous; use exact ID");
  if (!ID.test(exact[0]._id)) throw new Error("Invalid resolved document ID");
  return exact[0];
}
const rows = (fs,type,options={}) => fs.doc("get",type,{query:{},...options});
function gm(fs) { if (!isGM(fs)) throw new Error("Native world staging operation requires full GM"); }
function messageMode(mode) {
  if (mode === undefined) return "self"; // intentionally private staging
  if (typeof mode !== "string" || !Object.hasOwn(modes, mode)) throw new Error("Invalid chat mode");
  return modes[mode];
}
function list(value, label) {
  if (!Array.isArray(value) || !value.length || value.length > 200 || value.some(v=>typeof v!=="string"||!v.trim())) throw new Error("Invalid "+label);
  return value;
}
export async function planNativeWorld(fs, name, a) {
  if (name === "gm_combat") {
    gm(fs); only(a,["action","scene","tokens","combat","combatants","combatant","initiative","confirm"]);
    const op = a.action;
    if (!["start","create","activate","status","add","remove","begin","next","previous","next_round","previous_round","initiative","initiative_all","set_initiative","end","delete"].includes(op)) throw new Error("Unknown combat action");
    if (op === "start" || op === "create") {
      only(a,["action","scene","tokens"]);
      const scenes = await rows(fs,"Scene");
      const scene = a.scene ? refs(scenes,a.scene,"Scene") : refs(scenes.filter(s=>s.active),scenes.filter(s=>s.active).length===1?scenes.find(s=>s.active)._id:null,"Active scene");
      if (!scene || !ID.test(scene._id)) throw new Error("Explicit accessible scene required");
      const tokens = await rows(fs,"Token",{parentUuid:"Scene."+scene._id});
      const ids = a.tokens === undefined ? tokens.filter(t=>t.actorId).map(t=>t._id) : list(a.tokens,"tokens").map(ref=>refs(tokens,ref,"Token")._id);
      return { domain:"combat", payload:{ operation:"create", sceneId:scene._id, ...(ids.length?{tokenIds:ids}:{}), activate:op==="start" } };
    }
    const encounters = await rows(fs,"Combat");
    let selected = encounters;
    if (a.scene) {
      const scene = refs(await rows(fs,"Scene"),a.scene,"Scene");
      selected = selected.filter(c=>c.scene===scene._id);
    }
    const c = a.combat ? refs(selected,a.combat,"Combat") : (()=>{const active=selected.filter(c=>c.active);return active.length===1?active[0]:selected.length===1?selected[0]:null;})();
    if (!c || !ID.test(c._id)) throw new Error("No unique combat; specify combat ID");
    const opKeys=["action","scene","combat",...(op==="add"?["tokens"]:["remove","initiative"].includes(op)?["combatants"]:op==="set_initiative"?["combatant","initiative"]:op==="end"?["confirm"]:[])];
    only(a,opKeys);
    const payload={operation:op,combatId:c._id};
    if(op==="add") {
      if(!c.scene)throw new Error("Scene-linked combat required");
      const ts=await rows(fs,"Token",{parentUuid:"Scene."+c.scene});
      payload.tokenIds=list(a.tokens,"tokens").map(ref=>refs(ts,ref,"Token")._id);
    }
    if(["remove","initiative"].includes(op))payload.combatantIds=list(a.combatants,"combatant IDs");
    if(op==="set_initiative"){payload.combatantId=a.combatant;payload.value=a.initiative;}
    if(op==="end"){if(a.confirm!==true)throw new Error("Explicit confirm=true required to end combat");payload.confirm=true;}
    return {domain:"combat",payload};
  }
  if(name==="roll_table") {
    only(a,["table","action","count","chat","mode"]);
    const op=a.action??"draw";
    if(!["draw","roll","show","reset"].includes(op))throw new Error("Unknown table action");
    const ref=a.table;
    if(typeof ref!=="string"||!ref.trim())throw new Error("Table required");
    let uuid;
    const match=/^Compendium\.([^.]+)\.([^.]+)\.(?:RollTable\.)?([A-Za-z0-9]{16})$/.exec(ref);
    if(match){const pack=match[1]+"."+match[2];const row=refs(await rows(fs,"RollTable",{pack}),match[3],"Table");uuid="Compendium."+pack+".RollTable."+row._id;}
    else uuid="RollTable."+refs(await rows(fs,"RollTable"),ref.replace(/^RollTable\./,""),"Table")._id;
    const payload={operation:op,tableUuid:uuid};
    if(op==="draw"){if(a.chat===true&&a.mode===undefined)throw new Error("Explicit private table chat mode required");payload.count=a.count??1;payload.chat=a.chat??false;payload.mode=messageMode(a.mode);if(!["gm","self"].includes(payload.mode))throw new Error("Native staging permits private table chat only");}
    else if(op==="roll" && (a.count!==undefined||a.chat!==undefined||a.mode!==undefined))throw new Error("Roll evaluation takes no draw options");
    else if(["show","reset"].includes(op)&&(a.count!==undefined||a.chat!==undefined||a.mode!==undefined))throw new Error("Unexpected table options");
    return {domain:"table",payload};
  }
  if(name==="cards"){
    only(a,["action","from","to","number","how","cards","face_down","chat","face"]);
    const op=a.action;
    if(!["list","draw","deal","pass","discard","shuffle","recall","flip"].includes(op))throw new Error("Unknown card action");
    const stacks=await rows(fs,"Cards");
    if(op==="list"&&!a.from)return {domain:"cards",payload:{operation:"list"}};
    const from=refs(stacks,a.from,"Card stack");
    const payload={operation:op,fromId:from._id};
    if(["draw","deal","pass","discard"].includes(op)){
      const dest=a.to===undefined&&op==="discard"?stacks.filter(s=>s.type==="pile").map(s=>s._id):list(a.to,"destinations");
      if(op==="discard"&&a.to===undefined&&dest.length!==1)throw new Error("Explicit discard destination required");
      payload.toIds=dest.map(ref=>refs(stacks,ref,"Card stack")._id);
    }
    if(["draw","deal"].includes(op)){payload.number=a.number??1;payload.how=a.how??"top";}
    if(["pass","discard","flip"].includes(op))payload.cardIds=list(a.cards,"card IDs").map(ref=>{if(!ID.test(ref))throw new Error("Exact card IDs required in native staging");return ref;});
    if(a.face_down!==undefined)payload.faceDown=a.face_down;
    if(a.face!==undefined)payload.face=a.face;
    if(a.chat!==undefined&&typeof a.chat!=="boolean")throw new Error("Invalid chat option");
    if(a.chat===true)throw new Error("Card chat notifications not yet qualified; use chat=false");
    return {domain:"cards",payload};
  }
  if(name==="gm_music"){
    gm(fs);only(a,["action","playlist","sound","volume","repeat"]);
    const op=a.action;
    if(!["list","play","stop","stop_all","next","previous","volume","repeat","cycle_mode"].includes(op))throw new Error("Unknown playlist action");
    if(["list","stop_all"].includes(op))return {domain:"playlist",payload:{operation:op}};
    const p=refs(await rows(fs,"Playlist"),a.playlist,"Playlist");
    const payload={operation:op,playlistId:p._id};
    if(a.sound)payload.soundId=refs(p.sounds??[],a.sound,"Sound")._id;
    if(op==="volume")payload.volume=a.volume;
    if(op==="repeat")payload.repeat=a.repeat;
    return {domain:"playlist",payload};
  }
  if(name==="gm_scene"){
    gm(fs);only(a,["action","scene"]);
    if(a.action!=="activate")throw new Error("Native scene staging supports activation only");
    const scenes=await rows(fs,"Scene");const scene=a.scene?refs(scenes,a.scene,"Scene"):refs(scenes.filter(s=>s.active),scenes.filter(s=>s.active).length===1?scenes.find(s=>s.active)._id:null,"Active scene");
    if(!scene||!ID.test(scene._id))throw new Error("Scene unavailable");
    return {domain:"scene",payload:{sceneId:scene._id}};
  }
  if(name==="add_from_compendium"){
    gm(fs);only(a,["actor","entries"]);
    if(!Array.isArray(a.entries)||a.entries.length!==1)throw new Error("Native staging accepts exactly one explicit import");
    const e=a.entries[0];only(e,["uuid","scroll","quantity","equipped"]);
    if(Boolean(e.uuid)===Boolean(e.scroll))throw new Error("Exactly one source UUID or scroll UUID required");
    if(e.quantity!==undefined&&e.quantity!==1)throw new Error("Native staging imports one item at a time");
    if(e.equipped!==undefined&&e.equipped!==false)throw new Error("Equip separately");
    const actor=a.actor?await findActor(fs,a.actor):null;
    if(actor?.type==="character")throw new Error("Use exact-source give_loot for character acquisitions; native scroll on character requires separate qualification");
    const sourceUuid=e.scroll??e.uuid;
    if(typeof sourceUuid!=="string"||!/^Compendium\.[^.]+\.[^.]+\.(Item|Actor)\.[A-Za-z0-9]{16}$/.test(sourceUuid))throw new Error("Exact Item or Actor compendium UUID required");
    if((actor||e.scroll)&&sourceUuid.includes(".Actor."))throw new Error("Actor source can only be imported into world");
    return {domain:"import",payload:{operation:e.scroll?"scroll":sourceUuid.includes(".Actor.")?"world_actor":"import",sourceUuid,...(actor?{actorId:actor._id}:{})}};
  }
  if(name==="give_loot"){
    only(a,["actor","compendium_items","apply"]);
    if(a.apply!==undefined&&typeof a.apply!=="boolean")throw new Error("apply must be a boolean.");
    if(a.apply!==true&&process.env.FOUNDRY_NATIVE_SOURCE_MODE!=="native-declared")
      throw new Error("Use the existing read-only exact-source preview before native commit");
    const actor=await findActor(fs,a.actor);
    const plan=await planNativeInventoryCandidate(fs,actor,a.compendium_items);
    return {domain:"import",payload:{operation:a.apply===true?"inventory":"inventory_preview",sourceUuid:plan.source,actorId:actor._id}};
  }
  throw new Error("Unknown native world tool");
}
export async function planNativePublicWorld(fs,name,args){
  const plan=await planNativeWorld(fs,name,args);
  return {domain:plan.domain,request:plan.payload};
}
