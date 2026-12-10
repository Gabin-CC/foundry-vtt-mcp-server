import {executeWorldCombat} from "./world-combat.mjs";
import {executeWorldTable,executeWorldCards,executeWorldPlaylist} from "./world-misc.mjs";
import {prepareNativeItem,prepareNativeScroll,importOrdinaryItem} from "./document-imports.mjs";

const exact=(a,keys)=>{if(!a||typeof a!=="object"||Array.isArray(a)||Object.keys(a).some(k=>!keys.includes(k)))throw new Error("Unexpected native world arguments.");};
export async function runWorld(request,{runtime=globalThis.game,config=globalThis.CONFIG,approvedItems=[]}={}) {
  exact(request,["kind","domain","request"]);
  if(Number(runtime?.user?.role)!==4)throw new Error("Full GM required for native staging.");
  const a=request.request;
  switch(request.domain){
    case "combat":return executeWorldCombat(a,{runtime,config});
    case "table":return executeWorldTable(a,runtime);
    case "cards":return executeWorldCards(a,runtime);
    case "playlist":return executeWorldPlaylist(a,runtime);
    case "prepare_item":exact(a,["sourceUuid"]);return {status:"prepared",data:await prepareNativeItem(a,{runtime,config})};
    case "prepare_scroll":exact(a,["spellUuid"]);return {status:"prepared",data:await prepareNativeScroll(a,{runtime,config})};
    case "import_item":
      exact(a,["actorId","sourceUuid"]);
      if(!approvedItems.includes(a.sourceUuid))throw new Error("Exact item fixture not approved by staging operator; canonical 2024 catalogue pending.");
      return importOrdinaryItem(a,{runtime,config});
    default:throw new Error("Unknown native world domain.");
  }
}
