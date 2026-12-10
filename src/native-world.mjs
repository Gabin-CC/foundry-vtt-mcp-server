// Explicit staging-only public route; no change to default focused surface.
import {nativeWorldOperation,withActorSnapshot} from "./native-advancement.mjs";
import {findActor} from "./tool-context.mjs";
import {hasWorldTransaction} from "./world-transaction.mjs";
import {planInventoryAcquisition} from "./inventory-acquisition.mjs";
const ID={type:"string",pattern:"^[A-Za-z0-9]{16}$"}, ids={type:"array",items:ID,maxItems:200};
const UUID={type:"string",pattern:"^Compendium\\.[^.]+\\.[^.]+\\.Item\\.[A-Za-z0-9]{16}$"};
const domain=(name,properties,required)=>({type:"object",properties:{domain:{const:name},request:{type:"object",properties,required,additionalProperties:false}},required:["domain","request"]});
export const STAGING_WORLD_TOOL={name:"gm_native_world",description:"STAGING ONLY / recette isolée. Typed native world actions; no fallback or online restore. Explicit exact IDs. Completion may require operator reconciliation.",inputSchema:{type:"object",properties:{domain:{type:"string",enum:["combat","table","cards","playlist","prepare_item","prepare_scroll","import_item"]},request:{type:"object"},operation_id:{type:"string",minLength:8,maxLength:128}},required:["domain","request"],additionalProperties:false,oneOf:[
  domain("combat",{operation:{enum:["status","create","activate","add","remove","begin","next","previous","next_round","previous_round","initiative","initiative_all","set_initiative","delete","end"]},combatId:ID,sceneId:ID,tokenIds:ids,activate:{type:"boolean"},combatantIds:ids,combatantId:ID,value:{type:"number"}},["operation"]),
  domain("table",{operation:{enum:["roll","draw","reset"]},tableId:ID,count:{type:"integer",minimum:1,maximum:100},chat:{type:"boolean"},mode:{enum:["gm","self"]}},["operation","tableId"]),
  domain("cards",{operation:{enum:["shuffle","recall","draw","deal","pass","discard"]},fromId:ID,toIds:ids,number:{type:"integer",minimum:1,maximum:100},how:{enum:["top","bottom","random"]},cardIds:ids},["operation","fromId"]),
  domain("playlist",{operation:{enum:["play","stop","next","previous"]},playlistId:ID,soundId:ID},["operation","playlistId"]),
  domain("prepare_item",{sourceUuid:UUID},["sourceUuid"]),domain("prepare_scroll",{spellUuid:UUID},["spellUuid"]),domain("import_item",{actorId:ID,sourceUuid:UUID},["actorId","sourceUuid"])
]}};
export function stagingWorldEnabled(session,env=process.env) {
  const w=session.world;
  return env.FOUNDRY_NATIVE_WORLD_STAGING==="1" && env.FOUNDRY_NATIVE_ADVANCEMENT==="1" &&
    Number(session.user?.role)===4 && !!env.FOUNDRY_TEST_WORLD_ID && w?.id===env.FOUNDRY_TEST_WORLD_ID &&
    w.title===env.FOUNDRY_TEST_WORLD_TITLE && w.title.startsWith("[MCP TEST]") &&
    w.coreVersion==="14.371" && w.system==="dnd5e" &&
    env.FOUNDRY_TEST_WRITE==="yes" && env.FOUNDRY_TEST_CONFIRM_WORLD_ID===w.id;
}
export async function dispatchNativeWorld(fs,session,a) {
  if(!hasWorldTransaction())throw new Error("Native world dispatch requires transaction.");
  if(!stagingWorldEnabled(session))throw new Error("Native world staging unavailable.");
  if(!a||Object.keys(a).some(k=>!["domain","request"].includes(k))||!STAGING_WORLD_TOOL.inputSchema.properties.domain.enum.includes(a.domain)||
     !a.request||typeof a.request!=="object"||Array.isArray(a.request))throw new Error("Invalid typed native world request.");
  const execute=()=>nativeWorldOperation(session,a.domain,a.request);
  if(a.domain==="import_item"){
    if(!/^[A-Za-z0-9]{16}$/.test(a.request.actorId??""))throw new Error("Exact actor ID required.");
    const actor=await findActor(fs,a.request.actorId);
    if(actor.type==="character")await planInventoryAcquisition(fs,actor,[{uuid:a.request.sourceUuid,quantity:1}]);
    if(actor._id!==a.request.actorId)throw new Error("Exact actor ID required.");
    return withActorSnapshot(fs,actor,"gm_native_world",true,execute);
  }
  return execute();
}
