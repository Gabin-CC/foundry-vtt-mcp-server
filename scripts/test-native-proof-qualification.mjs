import test from "node:test";
import assert from "node:assert/strict";
import {installQualificationSocket} from "../native-client/qualification-boundary.mjs";
import {readServerItem} from "../native-client/native-projection-proof.mjs";
import {withCompletionProvenance,registerCompletionProof} from "../native-client/native-completion-provenance.mjs";
import {observeCompletion} from "../native-client/completion-observer.mjs";

test("qualification socket allows exact caller raw provenance reads but not unscoped writes",async()=>{
 const id="abcdefghijklmnop", user={id:"gm",role:4};
 const raw={_id:id,type:"spell",system:{activities:{}}};
 const g={world:{id:"stage",title:"[MCP TEST] stage"},user,version:"14.371",system:{id:"dnd5e",version:"6.1.0"},actors:new Map(),packs:new Map([["book.spells",{documentName:"Item",testUserPermission:(u,p)=>u===user&&p==="OBSERVER"}]])};
 g.socket={id:"socket",connected:true,emit(event,envelope,reply){
   assert.equal(event,"modifyDocument");assert.equal(envelope.action,"get");
   assert.deepEqual(envelope.operation.query,{_id:id});assert.equal(envelope.operation.index,false);
   reply({...envelope,result:[raw]});
 }};
 const fence=installQualificationSocket({worldId:"stage",title:g.world.title,userId:user.id,names:["[MCP TEST] fixture"]},g);
 assert.deepEqual(await readServerItem(g,user,"Compendium.book.spells.Item."+id),raw);
 assert.equal(fence.check().writes,0);
 assert.throws(()=>g.socket.emit("modifyDocument",{type:"Actor",action:"create",operation:{data:[{type:"character",name:"[MCP TEST] fixture"}]}}),/outside active fixture/);
 assert.throws(()=>fence.check(),/fence lost or violated/);
});

function backendFixture(){
 const calls=[];
 const backend=Object.fromEntries(["create","update","delete","modifyDocumentBatch"].map(k=>[k,async()=>{calls.push(k);return k;}]));
 const combatPrototype={async _recoverUses(){}},itemPrototype={async _onCreate(){}};
 return {backend,calls,combatPrototype,itemPrototype};
}
test("completion observer retains asynchronous provenance verification and restores both wrappers",async()=>{
 const f=backendFixture(),original=f.backend.create;
 const observed=await withCompletionProvenance(f.backend,()=>observeCompletion({...f,mayWrite:true},async()=>{
   const token=registerCompletionProof(async()=>{f.calls.push("proof");});
   assert.equal(await f.backend.create(),"create");assert.equal(token.verified,1);token.release();
   return "native";
 }));
 assert.deepEqual(f.calls,["proof","create"]);assert.equal(observed.result,"native");
 assert.equal(observed.completion.database_calls,1);assert.equal(f.backend.create,original);
});
test("provenance refusal blocks the native write even inside completion observation",async()=>{
 const f=backendFixture(),original=f.backend.create;
 await assert.rejects(withCompletionProvenance(f.backend,()=>observeCompletion({...f,mayWrite:true},async()=>{
   registerCompletionProof(async()=>{throw Error("unverified");});await f.backend.create();
 })),/observation failed|unverified/);
 assert.deepEqual(f.calls,[]);assert.equal(f.backend.create,original);
});
test("native preview write fails before reaching provenance or backend",async()=>{
 const f=backendFixture(),original=f.backend.create;
 await assert.rejects(withCompletionProvenance(f.backend,()=>observeCompletion({...f,mayWrite:false},async()=>{
   registerCompletionProof(async()=>{f.calls.push("proof");});await f.backend.create();
 })),/observation failed|forbidden/);
 assert.deepEqual(f.calls,[]);assert.equal(f.backend.create,original);
});
