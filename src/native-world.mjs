// Explicit staging-only public route; no change to default focused surface.
import {nativeWorldOperation,withActorSnapshot} from "./native-advancement.mjs";
import {findActor} from "./tool-context.mjs";
import {hasWorldTransaction,markTransactionUncertain} from "./world-transaction.mjs";
import {planNativeInventoryCandidate} from "./inventory-acquisition.mjs";
const DOMAINS=new Set(["combat","table","cards","playlist","scene","import"]);
export function stagingWorldEnabled(session,env=process.env) {
  const w=session.world;
  return env.FOUNDRY_NATIVE_WORLD_STAGING==="1" && env.FOUNDRY_NATIVE_ADVANCEMENT==="1" &&
    Number(session.user?.role)===4 && !!env.FOUNDRY_TEST_WORLD_ID && w?.id===env.FOUNDRY_TEST_WORLD_ID &&
    w.title===env.FOUNDRY_TEST_WORLD_TITLE && w.title.startsWith("[MCP TEST]") &&
    w.coreVersion==="14.371" && w.system==="dnd5e" &&
    env.FOUNDRY_TEST_WRITE==="yes" && env.FOUNDRY_TEST_CONFIRM_WORLD_ID===w.id;
}
// One internal transport; no public generic tool and no fallback. Injection is test-only.
export async function dispatchNativeWorld(fs,session,a,{invoke=nativeWorldOperation,guard={hasWorldTransaction,markTransactionUncertain}}={}) {
  if(!guard.hasWorldTransaction())throw new Error("Native world dispatch requires transaction.");
  if(!stagingWorldEnabled(session))throw new Error("Native world staging unavailable.");
  if(!a||Object.keys(a).some(k=>!["domain","request"].includes(k))||!DOMAINS.has(a.domain)||
     !a.request||typeof a.request!=="object"||Array.isArray(a.request))throw new Error("Invalid typed native world request.");
  if(a.request.operation==="inventory_preview"&&(a.domain!=="import"||a.request.actorId===undefined))
    throw new Error("Exact character inventory preview required.");
  const execute=async()=>{
    const result=await invoke(session,a.domain,a.request);
    if(result?.status==="observed_unqualified"){
      guard.markTransactionUncertain();
      throw new Error("Native lifecycle unqualified; receipt retained; reconcile before retrying. Observed: "+JSON.stringify(result.observation));
    }
    if(result?.status!=="read"){guard.markTransactionUncertain();throw new Error("Unrecognized native world outcome; inspect Foundry before retrying");}
    return result;
  };
  if(a.domain==="import"&&a.request.actorId!==undefined){
    if(!/^[A-Za-z0-9]{16}$/.test(a.request.actorId??""))throw new Error("Exact actor ID required.");
    const actor=await findActor(fs,a.request.actorId);
    if(actor._id!==a.request.actorId)throw new Error("Exact actor ID required.");
    if(a.request.operation==="inventory_preview"&&actor.type!=="character")throw new Error("Character inventory preview required.");
    if(actor.type==="character"){
      if(!["inventory","inventory_preview"].includes(a.request.operation))throw new Error("Use exact-source character inventory workflow.");
      const plan=await planNativeInventoryCandidate(fs,actor,[{uuid:a.request.sourceUuid,quantity:1}]);
      if(a.request.operation==="inventory_preview"){
        if(process.env.FOUNDRY_NATIVE_SOURCE_MODE!=="native-declared")throw new Error("Native declared preview unavailable.");
        // This is an exact caller-visible candidate, not an observed native
        // admission, mechanical preview, or approval of the staged fixture.
        return {status:"preview",simulation:true,pret:false,a:actor.name,
          articles:[{uuid:plan.source,nom:plan.name,type:plan.type,quantity:plan.quantity,book:plan.book}],
          scope:plan.source_scope,source_certified:false};
      }
    }
    return withActorSnapshot(fs,actor,"native_public_world",true,execute);
  }
  return execute();
}
