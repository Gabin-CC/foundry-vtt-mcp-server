// Fixed typed worker entry; only invoked through existing nativeOperation, no arbitrary code.
import { executeWorldCombat } from "./world-combat.mjs";
import { executeWorldTable, executeWorldCards, executeWorldPlaylist } from "./world-misc.mjs";
import { executeNativeImport } from "./document-imports.mjs";

export async function runWorldAction(request){
  if(!request||typeof request!=="object"||Object.keys(request).some(k=>!["kind","action","mode","domain","payload"].includes(k)))throw new Error("Invalid native world request");
  const a=request.payload;
  if(!a||typeof a!=="object"||Array.isArray(a))throw new Error("Native world payload required");
  const runtime=globalThis.game;
  let result;
  switch(request.domain){
    case "combat":result=await executeWorldCombat(a);break;
    case "table":result=await executeWorldTable(a);break;
    case "cards":result=await executeWorldCards(a);break;
    case "playlist":result=await executeWorldPlaylist(a);break;
    case "import":result=await executeNativeImport(a);break;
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
  if(["read","evaluated"].includes(result?.status))return result;
  // No completion barrier proved yet. Do not return an apparent successful commit to MCP.
  if(result?.status!=="committed")throw new Error("Native action outcome unrecognized");
  const {status,...observation}=result;
  return {status:"observed_unqualified",observation};
}
