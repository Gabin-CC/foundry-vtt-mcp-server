// Real installed Socket.IO control, entirely synthetic, no Foundry server/session.
// Operator-only, one loopback ephemeral socket; never uses a game listener.
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {once} from "node:events";
import {userInfo} from "node:os";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {createStagingWriteObserver} from "./staging-native-write-observer.mjs";
const app="/opt/foundry-staging/app";
if(process.platform!=="linux"||process.getuid()===0||userInfo().username!=="foundry-staging"||
   process.versions.node!=="24.22.3"||process.argv.length!==2)
 throw Error("Exact non-root staging account and server Node required");
const require=createRequire(app+"/package.json");
assert.equal(require("./node_modules/socket.io/package.json").version,"4.8.4");
assert.equal(createHash("sha256").update(readFileSync(app+"/node_modules/socket.io/dist/socket.js")).digest("hex"),
 "1399d46576c8c9624976d275f2b6f5027ebe9fdc29d36b2c52072315fcfb6093");
const {Server}=require("socket.io");
const {io}=createRequire(import.meta.url)("socket.io-client");
const rows=[],observer=createStagingWriteObserver({worldRoot:"/synthetic/world",emit:row=>rows.push(row)});
let handled=0,denied;
class Backend {
 socketListeners(socket){
   socket.on("modifyDocument",async (request,ack)=>{handled++;ack({result:await this.modifyDocument(request)});});
   socket.on("modifyDocumentBatch",async (requests,ack)=>{handled++;ack({results:[{result:[]},{error:{message:"SYNTHETIC_REFUSAL"}}]});});
 }
 async modifyDocument(request){if(request.action==="get")return [];return this._updateDocuments({documentName:request.type},request.operation);}
 async _createDocuments(){return [];}
 async _updateDocuments(){return [];}
 async _deleteDocuments(){return [];}
}
observer.installBackend(Backend.prototype);
const http=createServer(),server=new Server(http,{serveClient:false});
const backend=new Backend();
let client;
const deniedPromise=new Promise(resolve=>{denied=resolve;});
server.on("connection",socket=>{
 socket.on("error",error=>denied(error));
 socket.use(([event,request],next)=>event==="modifyDocument"&&request?.blocked?next(Error("SYNTHETIC_MIDDLEWARE_REFUSAL")):next());
 backend.socketListeners(socket);
});
try{
 http.listen(0,"127.0.0.1");
 await once(http,"listening");
 const address=http.address();
 assert.equal(address.address,"127.0.0.1");
 assert.notEqual(address.port,30000);assert.notEqual(address.port,30001);
 client=io("http://127.0.0.1:"+address.port,{transports:["websocket"],reconnection:false,forceNew:true,timeout:3000});
 await once(client,"connect");
 const ack=(event,request)=>client.timeout(3000).emitWithAck(event,request);
 const before=rows.length;
 assert.deepEqual(await ack("modifyDocument",{action:"get",type:"Actor"}),{result:[]});
 assert.equal(rows.length,before,"read must not be reported as a mutation");
 const readHandled=handled;
 client.emit("modifyDocument",{action:"update",type:"Setting",blocked:true,operation:{secret:"SYNTHETIC_PAYLOAD"}});
 const rejection=await deniedPromise;
 assert.equal(rejection.message,"SYNTHETIC_MIDDLEWARE_REFUSAL");
 assert.equal(handled,readHandled,"refused ingress must not reach backend handler");
 assert.equal(rows.filter(row=>row.event==="socket-ingress-attempt").length,1);
 assert.equal(rows.filter(row=>row.event==="socket-middleware-rejected").length,1);
 assert.equal(rows.filter(row=>row.event==="socket-mutation-attempt").length,0);
 const accepted=await ack("modifyDocument",{action:"update",type:"Setting",operation:{}});
 assert.deepEqual(accepted,{result:[]});
 const mixed=await ack("modifyDocumentBatch",[{action:"create",type:"Item"},{action:"delete",type:"ActiveEffect"}]);
 assert.equal(mixed.results[1].error.message,"SYNTHETIC_REFUSAL");
 assert.equal(rows.filter(row=>row.event==="socket-mutation-ack-resolved").length,1);
 assert.equal(rows.filter(row=>row.event==="socket-mutation-ack-mixed").length,1);
 assert.equal(rows.filter(row=>row.event==="db-write-committed").length,0);
 assert.doesNotMatch(JSON.stringify(rows),/SYNTHETIC_PAYLOAD|SYNTHETIC_MIDDLEWARE_REFUSAL|SYNTHETIC_REFUSAL/);
 console.log(JSON.stringify({status:"PASS",scope:"actual installed Socket.IO with synthetic handlers",
   node:process.versions.node,ingressAttempts:rows.filter(r=>r.event==="socket-ingress-attempt").length,
   middlewareRefusals:rows.filter(r=>r.event==="socket-middleware-rejected").length,
   backendReachedAfterRefusal:false,readMutationEvents:0,ackResolved:1,ackMixed:1,dbCommitClaims:0}));
}finally{
 client?.close();
 await new Promise(resolve=>server.close(resolve));
}
