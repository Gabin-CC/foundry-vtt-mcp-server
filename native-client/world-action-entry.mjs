import { observePromises, localLifecycleTargets } from "./world-lifecycle-observation.mjs";
// Fixed typed worker entry; only invoked through existing nativeOperation, no arbitrary code.
import { executeWorldCombat } from "./world-combat.mjs";
import { executeWorldTable, executeWorldCards, executeWorldPlaylist } from "./world-misc.mjs";
import { executeNativeImport } from "./document-imports.mjs";

export async function runWorldAction(request,{runtime=globalThis.game,config=globalThis.CONFIG}={}){
  if(!request||typeof request!=="object"||Object.keys(request).some(k=>!["kind","action","mode","domain","payload"].includes(k)))throw new Error("Invalid native world request");
  const a=request.payload;
  if(!a||typeof a!=="object"||Array.isArray(a))throw new Error("Native world payload required");
  const targets=localLifecycleTargets(runtime,config,request.domain,a);
  const dispatch=async()=>{
  let result;
  switch(request.domain){
    case "combat":result=await executeWorldCombat(a,{runtime,config});break;
    case "table":result=await executeWorldTable(a,runtime);break;
    case "cards":result=await executeWorldCards(a,runtime);break;
    case "playlist":result=await executeWorldPlaylist(a,runtime);break;
    case "import":result=await executeNativeImport(a,{runtime,config});break;
    case "scene":{
      if(Object.keys(a).length!==1||typeof a.sceneId!=="string"||!/^[A-Za-z0-9]{16}$/.test(a.sceneId)||![3,4].includes(Number(runtime.user?.role)))throw new Error("Invalid or unauthorized scene activation");
      const scene=runtime.scenes.get(a.sceneId);
      if(!scene?.canUserModify?.(runtime.user,"update")||typeof scene.activate!=="function")throw new Error("Native scene activation unavailable");
      await scene.activate();
      if(!scene.active)throw new Error("Scene activation not observed; inspect Foundry before retrying");
      result={status:"committed",sceneId:scene.id};
      break;
    }
    default:throw new Error("Unknown native world domain");
  }
  return result;
  };
  const {result,lifecycle}=await observePromises(dispatch,targets);
  // Re-read the native cachedSpell getter after tracked local promises have settled.
  if(request.domain==="import"&&a.actorId&&result?.id){
    const actor=runtime.actors.get(a.actorId);
    result.cached=(result.ids??[result.id]).flatMap(id=>{
      const item=actor?.items.get(id);
      if(!item)throw new Error("Native imported item no longer observed");
      return [...(item.system?.activities??[])].filter(x=>x.type==="cast").map(x=>{
        const matches=[...actor.items].filter(i=>i.getFlag?.("dnd5e","cachedFor")===x.relativeUUID);
        return {itemId:id,activityId:x.id??x._id,observedCacheId:x.cachedSpell?.id??null,matchingCaches:matches.length};
      });
    });
  }
  if(result?.status==="read" || (request.domain==="combat"&&a.operation==="status"))return {...result,status:"read"};
  // Native recursive evaluation can normalize a referenced table; keep it guarded until live no-write evidence.
  if(result?.status==="evaluated"&&request.domain==="table")return {status:"observed_unqualified",observation:{...result,lifecycle}};
  // No completion barrier proved yet. Do not return an apparent successful commit to MCP.
  if(result?.status!=="committed")throw new Error("Native action outcome unrecognized");
  const {status,...observation}=result;
  return {status:"observed_unqualified",observation:{...observation,lifecycle}};
}
