// Offline, no Foundry authentication, no server writes. Run from the candidate checkout.
import { fork } from "node:child_process";
import {runtimeCompatibility} from "../native-client/runtime-compatibility.mjs";
import {nativeWorkerOptions,sendNativeRequest} from "../src/native-advancement.mjs";
const report=runtimeCompatibility("14.371");
console.log(JSON.stringify({parent:report,memory:process.memoryUsage()}));
if (!process.allowedNodeEnvironmentFlags.has("--permission")) process.exit(2);
const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions({qualification:true}));
const worker={child,pending:new Map()};
child.on("message",message=>{const cb=worker.pending.get(message.id);worker.pending.delete(message.id);cb?.(message);});
const fail=()=>{for(const cb of worker.pending.values())cb({error:"worker exited"});worker.pending.clear();};
child.once("exit",fail);child.once("error",fail);
try {
  const result=await sendNativeRequest(worker,{probeOnly:true,connection:{coreVersion:"14.371"}},{timeoutMs:20000,stopWorker:()=>child.kill("SIGKILL")});
  console.log(JSON.stringify(result.result ?? {error:result.error}));
  process.exitCode=result.result?.after.compatible===true ? 0 : 2;
} finally {child.kill("SIGKILL");}
