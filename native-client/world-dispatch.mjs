// One worker entry for staged native world operations. Never callable as an ordinary action.
import {runWorldAction} from "./world-action-entry.mjs";
export async function runWorld(request,{runtime=globalThis.game,config=globalThis.CONFIG,approvedItems=[]}={}) {
  if(!request||Object.keys(request).some(k=>!["kind","domain","request"].includes(k))||request.kind!=="world")throw new Error("Unexpected native world arguments.");
  if(Number(runtime?.user?.role)!==4)throw new Error("Full GM required for native staging.");
  if(request.domain==="import"&&!approvedItems.includes(request.request?.sourceUuid))throw new Error("Exact item fixture not approved by staging operator.");
  if(!["combat","table","cards","playlist","import","scene"].includes(request.domain))throw new Error("Unknown native world domain.");
  return runWorldAction({kind:"world",domain:request.domain,payload:request.request},{runtime,config});
}
