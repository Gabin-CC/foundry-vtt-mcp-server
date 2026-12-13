import test from "node:test";
import assert from "node:assert/strict";
import {createStagingWriteObserver} from "./staging-native-write-observer.mjs";

function fixture(){
 const rows=[],observer=createStagingWriteObserver({worldRoot:"/staging/world",emit:row=>rows.push(row)});
 const binding={db_open:async()=>{},db_close:async()=>{},batch_init:()=>({}),db_put:async()=>42,
   db_del:async()=>{throw Error("native refusal")},db_clear:async()=>{},batch_do:async()=>{},batch_write:async()=>{}};
 observer.installBinding(binding);
 return {rows,observer,binding};
}
test("native binding records attempts and actual outcomes without changing values or exposing data",async()=>{
 const {rows,binding}=fixture(),db={};
 await binding.db_open(db,"/staging/world/data/actors");
 assert.equal(await binding.db_put(db,"PRIVATE_ACTOR_ID",{secret:"PRIVATE_CONTENT"}),42);
 await assert.rejects(binding.db_del(db,"PRIVATE_ACTOR_ID"),/native refusal/);
 const batch=binding.batch_init(db);await binding.batch_write(batch);
 assert.equal(rows.filter(x=>x.event==="db-write-attempt").length,3);
 assert.equal(rows.filter(x=>x.event==="db-write-committed").length,2);
 assert.equal(rows.filter(x=>x.event==="db-write-rejected").length,1);
 assert.ok(rows.filter(x=>x.event.startsWith("db-write-")).every(x=>x.scope==="world"));
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_ACTOR_ID|PRIVATE_CONTENT/);
 assert.deepEqual(rows.map(x=>x.seq),rows.map((_,i)=>i+1));
});
test("socket attempts are observed before validation, backend context reaches native writes",async()=>{
 const {rows,observer,binding}=fixture(),db={};await binding.db_open(db,"/staging/world/settings");
 class Backend {
   socketListeners(socket){socket.on("modifyDocument",request=>{if(!request.authorized)throw Error("refused");return this.modifyDocument(request);});socket.on("modifyDocumentBatch",()=>{});}
   async modifyDocument(request){if(request.action==="get")return [];return this._updateDocuments({documentName:request.type},request.operation);}
   async _createDocuments(){return [];}
   async _updateDocuments(){return binding.db_put(db,"PRIVATE_KEY","PRIVATE_VALUE");}
   async _deleteDocuments(){return [];}
 }
 observer.installBackend(Backend.prototype);
 const handlers={},socket={on(event,handler){handlers[event]=handler;return this;},prependAny(handler){this.ingress=handler;return this;},run(event,callback){callback(event[1]?.blocked?Error("blocked"):undefined);}},old=socket.on;
 new Backend().socketListeners(socket);assert.equal(socket.on,old);
 socket.ingress("modifyDocument",{action:"update",type:"Actor",blocked:true});
 socket.run(["modifyDocument",{action:"update",type:"Actor",blocked:true}],error=>assert.match(error.message,/blocked/));
 assert.equal(rows.filter(x=>x.event==="socket-ingress-attempt").length,1);
 assert.equal(rows.filter(x=>x.event==="socket-middleware-rejected").length,1);
 assert.throws(()=>handlers.modifyDocument({action:"update",type:"Actor",authorized:false}),/refused/);
 assert.equal(rows.filter(x=>x.event==="socket-mutation-handler-rejected").length,1);
 await handlers.modifyDocument({action:"get",type:"Setting",authorized:true});
 assert.equal(await handlers.modifyDocument({action:"update",type:"Setting",operation:{data:"PRIVATE"},authorized:true}),42);
 handlers.modifyDocumentBatch([{action:"create",type:"Item"},{action:"get",type:"Actor"},{action:"delete",type:"ActiveEffect"}]);
 assert.equal(rows.filter(x=>x.event==="socket-mutation-attempt").length,4);
 assert.equal(rows.filter(x=>x.event==="db-write-committed").length,1);
 assert.equal(rows.find(x=>x.event==="db-write-committed").documentType,"Setting");
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_KEY|PRIVATE_VALUE/);
});
test("unknown or unobservable hooks fail closed",()=>{
 const {observer}=fixture();
 assert.throws(()=>observer.installBinding({}),/hook unavailable/);
 assert.throws(()=>observer.installBackend({}),/hook unavailable/);
});

test("native socket acknowledges a mixed batch without falsely asserting commits; preserves callback and exception",async()=>{
 const {rows,observer}=fixture();
 class Backend {
   socketListeners(socket){socket.on("modifyDocumentBatch",async (requests,ack)=>{ack({results:[{result:[]},{error:{message:"PRIVATE_DENIAL"}}]});});}
   async modifyDocument(){throw Error("PRIVATE_BACKEND_DENIAL");}
   async _createDocuments(){}
   async _updateDocuments(){}
   async _deleteDocuments(){}
 }
 observer.installBackend(Backend.prototype);
 const handlers={},socket={on(event,handler){handlers[event]=handler;},prependAny(handler){this.ingress=handler;},run(event,callback){callback();}};
 const backend=new Backend();backend.socketListeners(socket);
 let calls=0;
 const requests=[{action:"update",type:"Actor"},{action:"delete",type:"Item"}];
 socket.ingress("modifyDocumentBatch",requests);
 socket.run(["modifyDocumentBatch",requests],()=>{});
 await handlers.modifyDocumentBatch(requests,value=>{calls++;assert.equal(value.results[1].error.message,"PRIVATE_DENIAL");});
 await assert.rejects(backend.modifyDocument({action:"update",type:"Actor"}),/PRIVATE_BACKEND_DENIAL/);
 assert.equal(calls,1);
 assert.equal(rows.filter(x=>x.event==="socket-mutation-ack-mixed").length,1);
 assert.equal(rows.filter(x=>x.event==="backend-mutation-rejected").length,1);
 assert.equal(rows.filter(x=>x.event==="db-write-committed").length,0);
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_DENIAL|PRIVATE_BACKEND_DENIAL/);
});
