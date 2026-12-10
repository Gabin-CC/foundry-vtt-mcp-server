import test from "node:test";
import assert from "node:assert/strict";
import {selectsNativePublicWorld,planNativePublicWorld} from "../src/native-world-routing.mjs";
const env={FOUNDRY_NATIVE_WORLD_STAGING:"1"};
test("staging selects mutating public world tools, not safe read-only exceptions",()=>{
  for(const name of ["gm_combat","gm_music","roll_table","cards","add_from_compendium","give_loot","gm_scene"])assert.equal(selectsNativePublicWorld(name,{},env),true);
  assert.equal(selectsNativePublicWorld("gm_music",{action:"list"},env),false);
  assert.equal(selectsNativePublicWorld("give_loot",{compendium_items:[],apply:false},env),false);
  assert.equal(selectsNativePublicWorld("gm_combat",{},{}),false);
});
test("unsupported staging actions fail without transport",async()=>{
  await assert.rejects(planNativePublicWorld({},"gm_scene",{}),/not yet qualified/);
  for(const name of ["roll_table","cards","add_from_compendium","give_loot"])await assert.rejects(planNativePublicWorld({},name,{}));
});
test("public combat start becomes one typed request",async()=>{
  const sid="1234567890123456",tid="abcdefghijklmnop";
  const fs={doc:async(op,type)=>{assert.equal(op,"get");return type==="Scene"?[{_id:sid,active:true}]:[{_id:tid,actorId:"actor"}]}};
  assert.deepEqual(await planNativePublicWorld(fs,"gm_combat",{action:"start"}),{domain:"combat",request:{operation:"create",sceneId:sid,tokenIds:[tid],activate:true}});
});
test("ambiguous references refuse to choose a target",async()=>{
  const fs={doc:async()=>[{_id:"1234567890123456",name:"music"},{_id:"abcdefghijklmnop",name:"music"}]};
  await assert.rejects(planNativePublicWorld(fs,"gm_music",{action:"play",playlist:"music"}),/ambiguous/);
});

test("public table and cards map to the existing native domains; no public chat",async()=>{
 const id="1234567890123456",other="abcdefghijklmnop";
 const fs={doc:async(op,type)=>{assert.equal(op,"get");return [{_id:id,name:"source"},{_id:other,name:"target"}]}};
 assert.deepEqual(await planNativePublicWorld(fs,"roll_table",{table:"source",chat:false}),{domain:"table",request:{operation:"draw",tableId:id,count:1,chat:false,mode:"self"}});
 await assert.rejects(planNativePublicWorld(fs,"roll_table",{table:"source",chat:true}),/private/);
 assert.deepEqual(await planNativePublicWorld(fs,"cards",{action:"deal",from:"source",to:["target"],chat:false}),{domain:"cards",request:{operation:"deal",fromId:id,toIds:[other],number:1,how:"top"}});
});
test("dispatcher refuses staged public mutations outside matching isolated world",async()=>{
 const prev=process.env.FOUNDRY_NATIVE_WORLD_STAGING;
 process.env.FOUNDRY_NATIVE_WORLD_STAGING="1";process.env.NO_LISTEN="1";
 try{
   const {handleTool}=await import("../src/server.mjs");
   const fs={userId:"gm",user:{role:4},world:{id:"not-qualified"},doc:async(op)=>{assert.equal(op,"get");return []}};
   for(const [name,args] of [["gm_combat",{action:"start"}],["gm_music",{action:"play"}],["roll_table",{table:"source"}],["cards",{action:"shuffle",from:"source"}]]){
     const result=await handleTool(fs,{name,arguments:args},{profile:"focused"});
     assert.equal(result.isError,true);assert.match(result.content[0].text,/staging unavailable/i);
   }
 }finally{if(prev===undefined)delete process.env.FOUNDRY_NATIVE_WORLD_STAGING;else process.env.FOUNDRY_NATIVE_WORLD_STAGING=prev;}
});
