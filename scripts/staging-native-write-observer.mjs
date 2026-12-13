// Candidate operator preload, NOT part of the MCP worker and never enabled by default.
// Only the exact isolated staging server may activate it. Logs metadata, not payloads.
// Successful native binding resolution is an observed DB write, not proof of durable fsync.
import {AsyncLocalStorage} from "node:async_hooks";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync} from "node:fs";
import {userInfo} from "node:os";
import * as moduleApi from "node:module";
import {resolve,sep} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";

const types=new Set(["Actor","Item","ActiveEffect","Setting","Adventure","AmbientLight","AmbientSound","Card","Cards","ChatMessage","Combat","Combatant","CombatantGroup","Drawing","FogExploration","Folder","JournalEntry","JournalEntryCategory","JournalEntryPage","Note","Playlist","PlaylistSound","Scene","Level","Macro","RollTable","Region","RegionBehavior","TableResult","Tile","Token","ActorDelta","User","Wall"]);
const docType=type=>types.has(type)?type:"Other";
const actionOf=action=>["get","create","update","delete"].includes(action)?action:"unknown";
const isThenable=value=>value!==null&&value!==undefined&&typeof value.then==="function";

export function createStagingWriteObserver({emit,worldRoot}){
 if(typeof emit!=="function"||typeof worldRoot!=="string"||resolve(worldRoot)!==worldRoot)throw Error("Exact observer world root required");
 const storage=new AsyncLocalStorage(),dbScope=new WeakMap(),batchScope=new WeakMap();
 let sequence=0,operation=0,socketSequence=0,ingressSequence=0;
 const record=(event,fields={})=>emit({schema:"native-first-staging-write-observer-v1",seq:++sequence,monotonic_ns:process.hrtime.bigint().toString(),event,...fields});
 const scope=location=>typeof location==="string"&&(resolve(location)===worldRoot||resolve(location).startsWith(worldRoot+sep))?"world":"other-or-unknown";
 const meta=(request)=>({action:actionOf(request?.action),documentType:docType(request?.type),dryRun:request?.operation?.dryRun===true});
 const replace=(target,key,wrap)=>{
   const original=target[key],descriptor=Object.getOwnPropertyDescriptor(target,key);
   if(typeof original!=="function"||!descriptor||!descriptor.configurable||!descriptor.writable)throw Error("Observer hook unavailable: "+key);
   Object.defineProperty(target,key,{...descriptor,value:wrap(original)});
 };
 const observeWrite=(original,receiver,args,name,where)=>{
   const id=++operation,context=storage.getStore()??{action:"unknown",documentType:"Other",dryRun:false};
   const fields={operation:id,binding:name,scope:where??"other-or-unknown",...context};
   record("db-write-attempt",fields);
   let result;
   try{result=Reflect.apply(original,receiver,args);}
   catch(error){record("db-write-rejected",fields);throw error;}
   if(!isThenable(result)){record("db-write-unverified",fields);return result;}
   return result.then(value=>{record("db-write-committed",fields);return value;},
     error=>{record("db-write-rejected",fields);throw error;});
 };
 function installBinding(binding){
   replace(binding,"db_open",original=>function(...args){
     const result=Reflect.apply(original,this,args);
     dbScope.set(args[0],scope(args[1]));
     if(isThenable(result))return result.then(value=>value,error=>{dbScope.delete(args[0]);throw error;});
     return result;
   });
   replace(binding,"db_close",original=>function(...args){
     const result=Reflect.apply(original,this,args);
     if(isThenable(result))return result.then(value=>{dbScope.delete(args[0]);return value;});
     dbScope.delete(args[0]);return result;
   });
   replace(binding,"batch_init",original=>function(...args){
     const result=Reflect.apply(original,this,args);
     batchScope.set(result,dbScope.get(args[0]));return result;
   });
   for(const name of ["db_put","db_del","db_clear","batch_do","batch_write"]){
     replace(binding,name,original=>function(...args){
       const where=name==="batch_write"?batchScope.get(args[0]):dbScope.get(args[0]);
       return observeWrite(original,this,args,name,where);
     });
   }
   record("binding-ready");
 }
 function observedBackend(original,receiver,args,request){
   const context=meta(request);
   if(context.action==="get")return storage.run(context,()=>Reflect.apply(original,receiver,args));
   const fields={backendOperation:++operation,...context};
   record("backend-mutation-attempt",fields);
   let result;
   try{result=storage.run(context,()=>Reflect.apply(original,receiver,args));}
   catch(error){record("backend-mutation-rejected",fields);throw error;}
   if(!isThenable(result)){record("backend-mutation-unverified",fields);return result;}
   return result.then(value=>{record("backend-mutation-resolved",fields);return value;},
     error=>{record("backend-mutation-rejected",fields);throw error;});
 }
 const mutationContexts=(event,payload)=>{
   if(!["modifyDocument","modifyDocumentBatch"].includes(event))return [];
   const requests=event==="modifyDocumentBatch"?(Array.isArray(payload)&&payload.length?payload:[null]):[payload];
   return requests.map(meta).filter(context=>context.action!=="get");
 };
 // Acknowledgements are native response observations, NOT database commit evidence.
 const classifyResponse=value=>{
   const results=Array.isArray(value)?value:Array.isArray(value?.results)?value.results:[value];
   if(!results.length)return "unverified";
   let rejected=0,resolved=0,unknown=0;
   for(const result of results){
     if(!result||typeof result!=="object"){unknown++;continue;}
     if(result.error){rejected++;continue;}
     if(Object.hasOwn(result,"result")&&result.result!==undefined){resolved++;continue;}
     unknown++;
   }
   if(unknown)return "unverified";
   return rejected?(resolved?"mixed":"rejected"):"resolved";
 };
 function wrapSocket(event,handler,socketOrdinal){
   return function(...args){
     const contexts=mutationContexts(event,args[0]);
     if(!contexts.length)return Reflect.apply(handler,this,args);
     const fields={channel:event,socketOrdinal,envelope:++operation};
     for(const context of contexts)record("socket-mutation-attempt",{...fields,...context});
     let acknowledged=false;
     const last=args.length-1,ack=args[last];
     if(typeof ack==="function"&&last>0)args[last]=function(...values){
       acknowledged=true;
       record("socket-mutation-ack-"+classifyResponse(values[0]),fields);
       return Reflect.apply(ack,this,values);
     };
     const outcome=value=>{
       if(!acknowledged)record("socket-mutation-return-"+classifyResponse(value),fields);
       else record("socket-mutation-handler-resolved",fields);
       return value;
     };
     let result;
     try{result=Reflect.apply(handler,this,args);}
     catch(error){record("socket-mutation-handler-rejected",fields);throw error;}
     return isThenable(result)?result.then(outcome,error=>{
       record("socket-mutation-handler-rejected",fields);throw error;
     }):outcome(result);
   };
 }
 // Socket.IO 4.8.4 invokes prependAny before dispatch and run before middleware.
 // Ingress is intentionally separate from handler/ack observation: no invented
 // correlation or response if a packet never reaches the native listener.
 function installIngress(socket,socketOrdinal){
   if(typeof socket.prependAny!=="function"||typeof socket.run!=="function")
     throw Error("Socket ingress observation unavailable");
   socket.prependAny(function(event,payload){
     const contexts=mutationContexts(event,payload);
     if(!contexts.length)return;
     const ingress=++ingressSequence;
     for(const context of contexts)record("socket-ingress-attempt",{socketOrdinal,channel:event,ingress,...context});
   });
   const original=socket.run,own=Object.getOwnPropertyDescriptor(socket,"run");
   if(own&&!own.configurable)throw Error("Socket middleware observation unavailable");
   Object.defineProperty(socket,"run",{configurable:true,writable:true,value:function(event,callback){
     const contexts=Array.isArray(event)?mutationContexts(event[0],event[1]):[];
     if(!contexts.length)return Reflect.apply(original,this,arguments);
     const fields={socketOrdinal,channel:event[0],middleware:++operation};
     record("socket-middleware-attempt",fields);
     if(typeof callback!=="function")throw Error("Unknown socket middleware callback");
     let called=false;
     try{return Reflect.apply(original,this,[event,function(error,...rest){
       called=true;
       record(error?"socket-middleware-rejected":"socket-middleware-resolved",fields);
       return Reflect.apply(callback,this,[error,...rest]);
     }]);}catch(error){
       record(called?"socket-middleware-callback-threw":"socket-middleware-threw",fields);
       throw error;
     }
   }});
   record("socket-ingress-ready",{socketOrdinal});
 }
 function installBackend(prototype){
   replace(prototype,"socketListeners",original=>function(socket,...args){
     const own=Object.getOwnPropertyDescriptor(socket,"on"),on=socket.on,socketOrdinal=++socketSequence;
     if(typeof on!=="function"||own&&!own.configurable)throw Error("Cannot observe native socket registration");
     installIngress(socket,socketOrdinal);
     Object.defineProperty(socket,"on",{configurable:true,writable:true,value:function(event,handler,...rest){
       if(["modifyDocument","modifyDocumentBatch"].includes(event)){
         if(typeof handler!=="function")throw Error("Unexpected native socket handler");
         handler=wrapSocket(event,handler,socketOrdinal);
         record("socket-hook-ready",{channel:event,socketOrdinal});
       }
       return Reflect.apply(on,this,[event,handler,...rest]);
     }});
     try{return Reflect.apply(original,this,[socket,...args]);}
     finally{if(own)Object.defineProperty(socket,"on",own);else delete socket.on;}
   });
   replace(prototype,"modifyDocument",original=>function(...args){return observedBackend(original,this,args,args[0]);});
   for(const [name,action] of [["_createDocuments","create"],["_updateDocuments","update"],["_deleteDocuments","delete"]]){
     replace(prototype,name,original=>function(...args){
       return observedBackend(original,this,args,{action,type:args[0]?.documentName,operation:args[1]});
     });
   }
   record("backend-ready");
 }
 return {installBinding,installBackend,record};
}

let activeObserver;
export function installObservedStagingBackend(prototype){
 if(!activeObserver)throw Error("Staging observer was not initialized");
 activeObserver.installBackend(prototype);
}

function assertRootControlledPreload(){
 const file=fileURLToPath(import.meta.url),parts=file.split("/").filter(Boolean);
 for(let i=0;i<=parts.length;i++){
   const path="/"+parts.slice(0,i).join("/"),stat=lstatSync(path);
   if(stat.uid!==0||(stat.mode&0o022)!==0||(i===parts.length?!stat.isFile():!stat.isDirectory()))
     throw Error("Observer preload must be in a root-controlled path");
 }
}
function activate(){
 const app="/opt/foundry-staging/app",data="/opt/foundry-staging/data";
 const expectedBackend=process.env.FOUNDRY_NATIVE_SERVER_BACKEND_SHA256;
 if(process.platform!=="linux"||process.getuid()===0||userInfo().username!=="foundry-staging"||process.versions.node!=="24.22.3"||
    resolve(process.argv[1]??"")!==app+"/main.js"||
    JSON.stringify(process.argv.slice(2))!==JSON.stringify(["--dataPath="+data,"--port=30001","--noupdate"])||
    !/^[a-f0-9]{64}$/.test(expectedBackend??"")||typeof moduleApi.registerHooks!=="function")
   throw Error("Observer activation requires the exact unprivileged isolated staging server and reviewed hash");
 assertRootControlledPreload();
 const options=JSON.parse(readFileSync(data+"/Config/options.json","utf8"));
 if(options.world!=="mcp-test-native-first")throw Error("Observer refuses any other world");
 const require=moduleApi.createRequire(app+"/package.json");
 if(require("./node_modules/classic-level/package.json").version!=="3.0.0"||
    require("./node_modules/abstract-level/package.json").version!=="3.1.1"||
    require("./node_modules/socket.io/package.json").version!=="4.8.4"||
    createHash("sha256").update(readFileSync(app+"/node_modules/socket.io/dist/socket.js")).digest("hex")!=="1399d46576c8c9624976d275f2b6f5027ebe9fdc29d36b2c52072315fcfb6093")
   throw Error("Unknown native database binding version");
 const backend=pathToFileURL(app+"/dist/database/backend/server-backend.mjs").href;
 const binding=require("./node_modules/classic-level/binding.js");
 activeObserver=createStagingWriteObserver({worldRoot:data+"/Data/worlds/mcp-test-native-first",
   emit:row=>console.log("NATIVE_FIRST_OBSERVER "+JSON.stringify(row))});
 activeObserver.installBinding(binding);
 let transformed=false;
 moduleApi.registerHooks({load(url,context,nextLoad){
   const result=nextLoad(url,context);
   if(url!==backend)return result;
   if(transformed)throw Error("Staging backend observer loaded twice");
   const source=typeof result.source==="string"?result.source:Buffer.from(result.source).toString("utf8");
   if(createHash("sha256").update(source).digest("hex")!==expectedBackend)throw Error("Reviewed staging backend source changed");
   transformed=true;
   // Append only an observer installation after the native class declaration.
   return {...result,source:source+"\nimport {installObservedStagingBackend as __nativeFirstInstallObserver} from "+
     JSON.stringify(import.meta.url)+";\n__nativeFirstInstallObserver(ServerDatabaseBackend.prototype);\n"};
 }});
}
if(process.env.FOUNDRY_NATIVE_SERVER_OBSERVER==="1")activate();
