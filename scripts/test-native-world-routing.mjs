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
  for(const name of ["roll_table","cards","add_from_compendium","give_loot","gm_scene"])await assert.rejects(planNativePublicWorld({},name,{}),/not yet qualified/);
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
