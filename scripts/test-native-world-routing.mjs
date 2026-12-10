import assert from "node:assert/strict";
import { test } from "node:test";
process.env.NO_LISTEN="1";
const {planNativeWorld,executeNativeWorld}=await import("../src/native-world-routing.mjs");
const {handleTool}=await import("../src/server.mjs");
const {observePromises}=await import("../native-client/world-lifecycle-observation.mjs");
const {confirmedEnd}=await import("../native-client/world-combat.mjs");
const {stagedWorldMetadata,TOOL_DEFINITIONS}=await import("../src/tool-definitions.mjs");
const id=c=>c.repeat(16);
const scene={_id:id("s"),name:"Scene",active:true}, token={_id:id("t"),name:"Token"};
const combat={_id:id("c"),scene:scene._id,active:true};
const table={_id:id("r"),name:"Table"};
const fixture=()=>({userId:id("u"),user:{role:4},world:{id:"disposable-fixture"},
  async doc(action,type){assert.equal(action,"get","no raw mutation permitted");
    return ({Scene:[scene],Token:[token],Combat:[combat],RollTable:[table]})[type]??[];}
});
test("public MCP handler selects native staging and refuses incorrect world before raw write",async()=>{
  const old=process.env.FOUNDRY_NATIVE_WORLD_ACTIONS,world=process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID;
  process.env.FOUNDRY_NATIVE_WORLD_ACTIONS="staging";process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID="another-world";
  try{
    for(const [name,args] of [["gm_combat",{action:"next"}],["roll_table",{table:table._id}],["cards",{action:"shuffle",from:id("x")}],["gm_music",{action:"stop_all"}],["add_from_compendium",{entries:[{uuid:"x"}]}],["gm_scene",{action:"activate"}]]){
      const response=await handleTool(fixture(),{name,arguments:args},{profile:"legacy"});
      assert.equal(response.isError,true,name);
      assert.match(response.content[0].text,/disposable world ID/,name);
    }
  }finally{
    if(old===undefined)delete process.env.FOUNDRY_NATIVE_WORLD_ACTIONS;else process.env.FOUNDRY_NATIVE_WORLD_ACTIONS=old;
    if(world===undefined)delete process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID;else process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID=world;
  }
});
test("public planner resolves combat selection, keeps create and begin distinct, and refuses public chat",async()=>{
  const fs=fixture();
  assert.deepEqual(await planNativeWorld(fs,"gm_combat",{action:"start"}),{domain:"combat",payload:{operation:"create",sceneId:scene._id,tokenIds:[token._id],activate:true}});
  assert.deepEqual(await planNativeWorld(fs,"gm_combat",{action:"next"}),{domain:"combat",payload:{operation:"next",combatId:combat._id}});
  await assert.rejects(planNativeWorld(fs,"gm_combat",{action:"end"}),/confirm/);
  await assert.rejects(planNativeWorld(fs,"roll_table",{table:table._id,mode:"public"}),/private/);
  assert.deepEqual(await planNativeWorld(fs,"roll_table",{table:table._id,action:"roll"}),{domain:"table",payload:{operation:"roll",tableUuid:"RollTable."+table._id}});
});
test("guarded native transport receives original user, no retries, retains uncertainty",async()=>{
  const old=process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID;process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID="disposable-fixture";
  try{
    const fs=fixture();let sent=0,marked=0;
    const guard={hasWorldTransaction:()=>true,markTransactionUncertain:()=>{marked++;}};
    await assert.rejects(executeNativeWorld(fs,fs,"gm_combat",{action:"next"},{guard,invoke:async(session,request)=>{
      sent++;assert.equal(session,fs);assert.deepEqual(request,{action:"world",mode:"self",domain:"combat",payload:{operation:"next",combatId:combat._id}});
      return {status:"observed_unqualified",observation:{combatId:combat._id}};
    }}),/reconcile retained receipt/);
    assert.equal(sent,1);assert.equal(marked,1);
    guard.hasWorldTransaction=()=>false;
    await assert.rejects(executeNativeWorld(fs,fs,"gm_combat",{action:"next"},{guard,invoke:()=>{sent++;}}),/active guarded/);
    assert.equal(sent,1);
  }finally{if(old===undefined)delete process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID;else process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID=old;}
});
test("local observer drains known detached child promise without arbitrary delay and restores original method",async()=>{
  let release,done=false;
  const gate=new Promise(r=>{release=r;});
  const obj={async child(){await gate;done=true;}},original=obj.child;
  const observed=observePromises(async()=>{obj.child();return 5;},[[obj,"child",()=>true]]);
  await Promise.resolve();assert.equal(done,false);release();
  const result=await observed;assert.equal(done,true);assert.equal(result.result,5);
  assert.equal(result.lifecycle.events.child.fulfilled,1);
  assert.equal(result.lifecycle.externalCompletionProven,false);assert.equal(obj.child,original);
  obj.child=async()=>{throw new Error("lost");};
  await assert.rejects(observePromises(async()=>{obj.child();return 1;},[[obj,"child",()=>true]]),/child mutation rejected/);
});
test("end confirmation adapter accepts exact known dialog once and refuses unrelated dialogs",async()=>{
  const original=async()=>{throw Error("must not render");},Dialog={confirm:original};
  const runtime={version:"14.371",system:{version:"6.1.0"},i18n:{localize:k=>k}};
  let yes=0;
  const encounter={async endCombat(){await Dialog.confirm({window:{title:"COMBAT.EndTitle"},content:"<p>COMBAT.EndConfirmation</p>",yes:{callback:()=>{yes++;}}});}};
  await confirmedEnd(encounter,runtime,Dialog);assert.equal(yes,1);assert.equal(Dialog.confirm,original);
  encounter.endCombat=async()=>Dialog.confirm({window:{title:"OTHER"},yes:{callback:()=>{yes++;}}});
  await assert.rejects(confirmedEnd(encounter,runtime,Dialog),/Unexpected/);assert.equal(yes,1);assert.equal(Dialog.confirm,original);
});
test("staging schema describes only explicit native options, legacy schema unchanged",()=>{
  const original=TOOL_DEFINITIONS.find(t=>t.name==="gm_combat"),staged=stagedWorldMetadata(original);
  assert.ok(staged.inputSchema.properties.action.enum.includes("begin"));
  assert.ok(staged.inputSchema.properties.confirm);
  assert.ok(!original.inputSchema.properties.action.enum.includes("begin"));
});
