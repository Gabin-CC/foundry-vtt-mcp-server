// Operator-only diagnostic. Run serially inside the approved staging namespace.
// Does not start Foundry, create fixtures, change permissions, or perform writes.
import {fork} from "node:child_process";
import {lstat,open} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {nativeWorkerOptions,sendNativeRequest} from "../src/native-advancement.mjs";
import {inspectQualificationNamespace,attestQualificationWorker} from "./character-qualification-network.mjs";
import {validateQualificationConnection} from "../native-client/qualification-boundary.mjs";
import {assertRuntimeCompatibility} from "../native-client/runtime-compatibility.mjs";

const origin="http://127.0.0.1:30001",worldId="mcp-test-native-first";
const report={schema:"native-runtime-qualification-v1",status:"BLOCKED",node:process.versions.node,
  samples:[],workerObservation:"NOT RUN",bootWrites:"NOT RUN — independent operator evidence required",realParity:"NOT RUN"};
let child,exit,output,interrupted=false,stage="input";
const stop=()=>{if(child&&child.exitCode===null&&child.signalCode===null)child.kill("SIGKILL");};
function interrupt(){interrupted=true;stop();}
process.on("SIGINT",interrupt);process.on("SIGTERM",interrupt);
function ensureActive(){if(interrupted)throw Error("interrupted");}
async function run(){
 if(process.argv.length!==3||process.getuid()===0)throw Error("Non-root staging account and one new private output path required");
 const path=resolve(process.argv[2]),dir=await lstat(dirname(path));
 if(!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077)!==0)throw Error("Private output directory required");
 output=await open(path,"wx",0o600);
 let input="";
 for await(const chunk of process.stdin){input+=chunk;if(Buffer.byteLength(input)>65536)throw Error("Input too large");ensureActive();}
 const {connection,actorId}=JSON.parse(input);
 const allowed=["url","session","userId","role","worldId","coreVersion","modules","qualification","observeCompletion"];
 if(!connection||Object.keys(connection).some(k=>!allowed.includes(k))||connection.url!==origin||
    connection.worldId!==worldId||connection.coreVersion!=="14.371"||connection.role!==4||
    typeof connection.session!=="string"||!connection.session||
    !Array.isArray(connection.modules)||connection.modules.some(x=>typeof x!=="string")||
    !connection.modules.includes("babele")||!connection.qualification||typeof actorId!=="string"||! /^[A-Za-z0-9]{16}$/.test(actorId))
   throw Error("Exact private staging session, Babele and fixture ID required");
 validateQualificationConnection(connection.qualification,connection);
 if(connection.qualification.worldId!==worldId)throw Error("Wrong staging world");
 stage="compatibility";report.compatibility=assertRuntimeCompatibility(connection.coreVersion);
 if(process.versions.node!=="26.14.0")throw Error("Use exact qualification Node 26.14.0");
 stage="network";
 const pre=inspectQualificationNamespace(origin);
 if(pre.netNamespace!==connection.qualification.netNamespace||pre.initNamespace!==connection.qualification.initNamespace)
   throw Error("Staging namespace mismatch");
 report.network={initSource:pre.initSource,netNamespace:pre.netNamespace,initNamespace:pre.initNamespace};
 // Exactly one fork; external presence/memory monitoring is mandatory.
 ensureActive();stage="fork";
 child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions({qualification:true}));
 const worker={child,pending:new Map()};
 exit=new Promise(resolve=>{
   child.once("exit",(code,signal)=>resolve({code,signal}));
   child.once("error",()=>{if(!child.pid)resolve({error:"spawn"});});
 });
 const fail=()=>{for(const cb of worker.pending.values())cb({error:"worker exited"});worker.pending.clear();};
 child.once("exit",fail);child.once("disconnect",fail);child.once("error",fail);
 child.on("message",m=>{const callback=worker.pending.get(m.id);worker.pending.delete(m.id);callback?.(m);});
 const send=async(label,payload)=>{
   ensureActive();stage=label;
   const qualificationNetwork=attestQualificationWorker(child,connection.qualification);
   const started=performance.now();
   const response=await sendNativeRequest(worker,{connection:{...connection,sourceMode:"native-declared"},qualificationNetwork,...payload},
      {timeoutMs:120000,stopWorker:stop});
   if(response.error)throw Error(response.timeout?"timeout":response.transportFailure?"transport":"worker refusal");
   attestQualificationWorker(child,connection.qualification);
   ensureActive();
   const sample={phase:label,elapsed_ms:Math.round(performance.now()-started),memory:response.memory};
   report.samples.push(sample);
   return response;
 };
 const boot=await send("cold_boot",{bootOnly:true});
 if(boot.result?.ready!==true||boot.result.metrics?.babeleReady!==true||boot.result.metrics.babeleVersion!=="2.9.1")throw Error("Missing exact Babele boot acknowledgement");
 report.bootMetrics=boot.result.metrics;
 for(const label of ["first_sheet","warm_sheet_1","warm_sheet_2","warm_sheet_3"]){
   const sheet=await send(label,{request:{kind:"action",action:"sheet",actorId}});
   if(!sheet.result||sheet.completion?.database_calls!==0||sheet.completion?.requires_reconciliation===true)
     throw Error("Read-only completion not observed");
   report.samples.at(-1).database_calls=sheet.completion.database_calls;
 }
 const shutdown=await send("graceful_shutdown",{shutdownOnly:true});
 if(shutdown.result?.shutdown!==true||shutdown.result.socketDisconnected!==true||shutdown.result.browserClosed!==true)
   throw Error("Graceful shutdown not acknowledged");
 report.shutdownAcknowledged=true;
 stage="graceful_exit";
 if(!child.connected)throw Error("Worker IPC disconnected before parent shutdown");
 child.disconnect();
 let timer;
 try{report.gracefulExit=await Promise.race([exit,new Promise(resolve=>{timer=setTimeout(()=>resolve({status:"BLOCKED",reason:"graceful exit not observed"}),5000);})]);}
 finally{clearTimeout(timer);}
 if(report.gracefulExit.code!==0||report.gracefulExit.signal!==null)throw Error("Graceful worker exit not verified");
 report.workerObservation="PASS"; // Overall remains BLOCKED until independent boot-write evidence and review.
}
try{await run();}
catch(error){report.status="BLOCKED";report.workerObservation=child&&!interrupted?"FAIL":"BLOCKED";report.failure={phase:stage,reason:["timeout","transport","worker refusal","interrupted"].includes(error.message)?error.message:"precondition or verification refused"};process.exitCode=2;}
finally{
 stop();
 if(exit){
   let timer;
   try{report.shutdown=await Promise.race([exit,new Promise(resolve=>{timer=setTimeout(()=>resolve({status:"BLOCKED",reason:"exit not observed"}),5000);})]);}
   finally{clearTimeout(timer);}
   if(report.shutdown.status==="BLOCKED"){report.status="BLOCKED";process.exitCode=2;}
   if(report.workerObservation==="PASS"&&(!report.shutdownAcknowledged||report.shutdown.code!==0||report.shutdown.signal!==null)){
     report.workerObservation="FAIL";process.exitCode=2;
   }
 }
 if(output){try{await output.writeFile(JSON.stringify(report,null,2)+"\n");await output.sync();}finally{await output.close();}}
 process.off("SIGINT",interrupt);process.off("SIGTERM",interrupt);
 console.log("Private runtime diagnostic: "+report.status+"; worker observation "+report.workerObservation+"; no certification or boot-write proof claimed.");
}
