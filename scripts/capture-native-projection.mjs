// Operator-only: consumes an already authenticated staging session on stdin.
// Does not start Foundry, create namespaces, change permissions or write to Foundry.
import {fork} from "node:child_process";
import {open,lstat} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {nativeWorkerOptions,sendNativeRequest} from "../src/native-advancement.mjs";
import {inspectQualificationNamespace,attestQualificationWorker} from "./character-qualification-network.mjs";
import {validateQualificationConnection} from "../native-client/qualification-boundary.mjs";
import {validateCaptureRequest} from "../native-client/projection-capture.mjs";
import {assertRuntimeCompatibility} from "../native-client/runtime-compatibility.mjs";

async function main(){
 if(process.argv.length!==3)throw Error("Supply one new private output path");
 const path=resolve(process.argv[2]),dir=await lstat(dirname(path));
 if(!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077)!==0)
  throw Error("Output directory must be owned by operator and private");
 let input="";
 for await(const chunk of process.stdin){
  input+=chunk;
  if(input.length>65536)throw Error("Input too large");
 }
 const {connection:provided,request}=JSON.parse(input);
 if(!provided||typeof provided.session!=="string"||!provided.session||
    !Array.isArray(provided.modules)||provided.modules.some(x=>typeof x!=="string")||
    provided.coreVersion!=="14.371"||!provided.qualification)
  throw Error("Exact staging session and module profile required");
 const allowed=["url","session","userId","role","worldId","coreVersion","modules","qualification","observeCompletion"];
 if(Object.keys(provided).some(k=>!allowed.includes(k)))throw Error("Unexpected operator connection field");
 const connection={...provided,projectionCapture:true,captureUuids:[request?.uuid],catalogue:null};
 validateQualificationConnection(connection.qualification,connection);
 validateCaptureRequest(request,connection);
 assertRuntimeCompatibility(connection.coreVersion);
 const evidence=inspectQualificationNamespace(connection.url);
 if(evidence.netNamespace!==connection.qualification.netNamespace||
    evidence.initNamespace!==connection.qualification.initNamespace)
  throw Error("Operator namespace mismatch");
 const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions({qualification:true}));
 const worker={child,pending:new Map()};
 child.on("message",m=>{const callback=worker.pending.get(m.id);worker.pending.delete(m.id);callback?.(m);});
 const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exited"});worker.pending.clear();};
 child.once("exit",fail);child.once("error",fail);child.once("disconnect",fail);
 const send=async payload=>{
  const qualificationNetwork=attestQualificationWorker(child,connection.qualification);
  const response=await sendNativeRequest(worker,{connection,qualificationNetwork,...payload},
    {timeoutMs:120000,stopWorker:()=>child.kill("SIGKILL")});
  if(response.error)throw Error("Restricted worker refused or timed out");
  attestQualificationWorker(child,connection.qualification);
  return response.result;
 };
 try{
  const boot=await send({bootOnly:true});
  if(boot?.ready!==true)throw Error("Worker not ready");
  const result=await send({request});
  if(result?.schema!=="private-native-projection-observation-v1"||
     result.runtimeAdmission!==false||result.uuid!==request.uuid||
     result.completion?.database_calls!==0)throw Error("Invalid observation receipt");
  const output=await open(path,"wx",0o600);
  try{await output.writeFile(JSON.stringify({bootMetrics:boot.metrics,observation:result},null,2)+"\n");await output.sync();}
  finally{await output.close();}
  console.log("Private projection observation saved; no source admitted.");
 }finally{child.kill("SIGKILL");}
}
main().catch(()=>{console.error("Private projection capture refused or failed; no admission.");process.exitCode=2;});
