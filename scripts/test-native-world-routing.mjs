import assert from "node:assert/strict";
import { test } from "node:test";
process.env.NO_LISTEN="1";
const {planNativeWorld,planNativePublicWorld,selectsNativePublicWorld}=await import("../src/native-world-routing.mjs");
const {dispatchNativeWorld}=await import("../src/native-world.mjs");
const {handleTool}=await import("../src/server.mjs");
const {observePromises}=await import("../native-client/world-lifecycle-observation.mjs");
const {confirmedEnd}=await import("../native-client/world-combat.mjs");
const {stagedWorldMetadata,TOOL_DEFINITIONS}=await import("../src/tool-definitions.mjs");
const id=c=>c.repeat(16);
const scene={_id:id("s"),name:"Scene",active:true}, token={_id:id("t"),name:"Token",actorId:id("a")};
const combat={_id:id("c"),scene:scene._id,active:true};
const table={_id:id("r"),name:"Table"};
const fixture=()=>({userId:id("u"),user:{role:4},world:{id:"disposable-fixture",title:"[MCP TEST] Fixture",coreVersion:"14.371",system:"dnd5e"},
  async doc(action,type){assert.equal(action,"get","no raw mutation permitted");
    return ({Scene:[scene],Token:[token],Combat:[combat],RollTable:[table]})[type]??[];}
});
function enableStaging(){
 const env={FOUNDRY_NATIVE_WORLD_STAGING:"1",FOUNDRY_NATIVE_ADVANCEMENT:"1",FOUNDRY_TEST_WORLD_ID:"disposable-fixture",FOUNDRY_TEST_WORLD_TITLE:"[MCP TEST] Fixture",FOUNDRY_TEST_WRITE:"yes",FOUNDRY_TEST_CONFIRM_WORLD_ID:"disposable-fixture"};
 const prev=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 return ()=>{for(const [k,v] of Object.entries(prev))if(v===undefined)delete process.env[k];else process.env[k]=v;};
}
test("public MCP handler selects native staging and refuses incorrect world before raw write",async()=>{
  const old=process.env.FOUNDRY_NATIVE_WORLD_STAGING,world=process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID;
  process.env.FOUNDRY_NATIVE_WORLD_STAGING="1";process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID="another-world";
  try{
    for(const [name,args] of [["gm_combat",{action:"next"}],["roll_table",{table:table._id}],["cards",{action:"shuffle",from:id("x")}],["gm_music",{action:"stop_all"}],["add_from_compendium",{entries:[{uuid:"x"}]}],["gm_scene",{action:"activate"}]]){
      const response=await handleTool(fixture(),{name,arguments:args},{profile:"legacy"});
      assert.equal(response.isError,true,name);
      assert.match(response.content[0].text,/staging unavailable/i,name);
    }
  }finally{
    if(old===undefined)delete process.env.FOUNDRY_NATIVE_WORLD_STAGING;else process.env.FOUNDRY_NATIVE_WORLD_STAGING=old;
    if(world===undefined)delete process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID;else process.env.FOUNDRY_NATIVE_WORLD_STAGING_WORLD_ID=world;
  }
});
test("public planner resolves combat selection, keeps create and begin distinct, and refuses public chat",async()=>{
  const fs=fixture();
  assert.deepEqual(await planNativeWorld(fs,"gm_combat",{action:"start"}),{domain:"combat",payload:{operation:"create",sceneId:scene._id,tokenIds:[token._id],activate:true}});
  assert.deepEqual(await planNativeWorld(fs,"gm_combat",{action:"next"}),{domain:"combat",payload:{operation:"next",combatId:combat._id}});
  await assert.rejects(planNativeWorld(fs,"gm_combat",{action:"end"}),/confirm/);
  await assert.rejects(planNativeWorld(fs,"roll_table",{table:table._id,mode:"public"}),/private/);
  await assert.rejects(planNativeWorld(fs,"roll_table",{table:table._id,chat:true}),/private/);
  assert.deepEqual(await planNativeWorld(fs,"roll_table",{table:table._id,action:"roll"}),{domain:"table",payload:{operation:"roll",tableUuid:"RollTable."+table._id}});
});
test("guarded native transport receives original user, no retries, retains uncertainty",async()=>{
  const restore=enableStaging();
  try{
    const fs=fixture();let sent=0,marked=0;
    const guard={hasWorldTransaction:()=>true,markTransactionUncertain:()=>{marked++;}};
    await assert.rejects(dispatchNativeWorld(fs,fs,await planNativePublicWorld(fs,"gm_combat",{action:"next"}),{guard,invoke:async(session,domain,request)=>{
      sent++;assert.equal(session,fs);assert.equal(domain,"combat");assert.deepEqual(request,{operation:"next",combatId:combat._id});
      return {status:"observed_unqualified",observation:{combatId:combat._id}};
    }}),/receipt retained/);
    assert.equal(sent,1);assert.equal(marked,1);
    guard.hasWorldTransaction=()=>false;
    await assert.rejects(dispatchNativeWorld(fs,fs,{domain:"combat",request:{operation:"next",combatId:combat._id}},{guard,invoke:()=>{sent++;}}),/requires transaction/);
    assert.equal(sent,1);
  }finally{restore();}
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

test("typed action is registered in the real native action dispatcher; mutations remain unqualified",async()=>{
  const {runAction}=await import("../native-client/actions.mjs");
  const {runWorld}=await import("../native-client/world-dispatch.mjs");
  const old={game:globalThis.game,ui:globalThis.ui,foundry:globalThis.foundry,CONFIG:globalThis.CONFIG};
  let plays=0;
  const p={id:id("p"),testUserPermission:()=>true,canUserModify:()=>true,async playAll(){plays++;return this;}};
  globalThis.game={version:"14.371",system:{version:"6.1.0"},user:{role:4},playlists:new Map([[p.id,p]]),settings:{get(){return null;}}};
  globalThis.ui={notifications:{notify(){}}};
  globalThis.foundry={applications:{api:{ApplicationV2:class{render(){}}}}};
  globalThis.CONFIG={};
  try{
    const request={kind:"world",domain:"playlist",request:{operation:"play",playlistId:p.id}};
    const result=await runWorld(request);
    assert.equal(result.status,"observed_unqualified");
    assert.equal(result.observation.playlistId,p.id);assert.equal(result.observation.lifecycle.externalCompletionProven,false);
    assert.equal(plays,1);
    await assert.rejects(runWorld({...request,domain:"arbitrary"}),/Unknown native world domain/);
    await assert.rejects(runAction({action:"world"}),/Unknown native action/);
    assert.equal(plays,1);
  }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}
});
test("combined #178 transport retains actual durable receipt and rejects replay",async t=>{
  let tx;
  try{tx=await import("../src/world-transaction.mjs");}
  catch(e){if(e.code==="ERR_MODULE_NOT_FOUND"){t.skip("Transaction branch #178 not present; run on combined qualification branch");return;}throw e;}
  const fsPromises=await import("node:fs/promises"),os=await import("node:os"),path=await import("node:path");
  const dir=await fsPromises.mkdtemp(path.join(os.tmpdir(),"world-staging-receipt-"));
  const oldDir=process.env.SNAPSHOT_DIR,restore=enableStaging();
  process.env.SNAPSHOT_DIR=dir;
  try{
    const fs=fixture();let calls=0;
    const invoke=(session,domain,req)=>tx.withMutationTransport(session,"native-world-mock",async()=>{
      calls++;assert.equal(domain,"combat");assert.equal(req.operation,"next");return {status:"observed_unqualified",observation:{combatId:combat._id}};
    });
    const once=()=>tx.withWorldTransaction(async()=>dispatchNativeWorld(fs,fs,await planNativePublicWorld(fs,"gm_combat",{action:"next"}),{guard:tx,invoke}));
    await assert.rejects(once(),/receipt retained/);
    assert.equal((await fsPromises.readdir(dir)).filter(n=>n.endsWith(".pending")).length,1);
    await assert.rejects(once(),/Unresolved MCP mutation receipt/);assert.equal(calls,1);
  }finally{
    if(oldDir===undefined)delete process.env.SNAPSHOT_DIR;else process.env.SNAPSHOT_DIR=oldDir;
    restore();
    await fsPromises.rm(dir,{recursive:true,force:true});
  }
});

test("public world selection has one staging flag and preserves read-only loot preview",()=>{
 const env={FOUNDRY_NATIVE_WORLD_STAGING:"1"};
 for(const name of ["gm_combat","gm_music","roll_table","cards","add_from_compendium","give_loot","gm_scene"])assert.equal(selectsNativePublicWorld(name,{},env),true);
 assert.equal(selectsNativePublicWorld("give_loot",{compendium_items:[],apply:false},env),false);
 assert.equal(selectsNativePublicWorld("gm_combat",{},{}),false);
 assert.equal(selectsNativePublicWorld("gm_native_world",{},env),false);
});

test("retired generic world mutation tool is absent from discovery and refuses direct calls",async()=>{
 const restore=enableStaging();
 try{
   const {TOOLS}=await import("../src/tool-definitions.mjs");
   assert.equal(TOOLS.some(t=>t.name==="gm_native_world"),false);
   const fs=fixture();let calls=0;
   fs.doc=async()=>{calls++;throw Error("unexpected access");};
   for(const profile of ["focused","legacy"]){
     const result=await handleTool(fs,{name:"gm_native_world",arguments:{domain:"combat",request:{operation:"next"}}},{profile});
     assert.equal(result.isError,true);assert.match(result.content[0].text,/retired/i);
   }
   assert.equal(calls,0);
 }finally{restore();}
});
test("extended public routes resolve exact references without sending writes",async()=>{
 const fs=fixture(),npc={_id:id("n"),name:"NPC",type:"npc"},playlist={_id:id("p"),name:"Playlist",sounds:[{_id:id("m"),name:"Track"}]},deck={_id:id("d"),name:"Deck"},hand={_id:id("h"),name:"Hand"};
 fs.doc=async(action,type)=>{
   assert.equal(action,"get");
   return ({Scene:[scene],Token:[token],Combat:[combat],RollTable:[table],Playlist:[playlist],Cards:[deck,hand],Actor:[npc]})[type]??[];
 };
 const plan=(name,args)=>planNativePublicWorld(fs,name,args);
 assert.deepEqual(await plan("gm_combat",{action:"end",combat:combat._id,confirm:true}),{domain:"combat",request:{operation:"end",combatId:combat._id,confirm:true}});
 assert.deepEqual(await plan("gm_combat",{action:"begin"}),{domain:"combat",request:{operation:"begin",combatId:combat._id}});
 assert.deepEqual(await plan("gm_scene",{action:"activate",scene:scene._id}),{domain:"scene",request:{sceneId:scene._id}});
 assert.deepEqual(await plan("gm_music",{action:"repeat",playlist:playlist._id,sound:playlist.sounds[0]._id,repeat:true}),{domain:"playlist",request:{operation:"repeat",playlistId:playlist._id,soundId:playlist.sounds[0]._id,repeat:true}});
 assert.deepEqual(await plan("cards",{action:"flip",from:deck._id,cards:[id("x")],face:0}),{domain:"cards",request:{operation:"flip",fromId:deck._id,cardIds:[id("x")],face:0}});
 const itemUuid="Compendium.world.items.Item."+id("i"),actorUuid="Compendium.world.actors.Actor."+id("a");
 assert.deepEqual(await plan("add_from_compendium",{actor:npc._id,entries:[{uuid:itemUuid}]}),{domain:"import",request:{operation:"import",sourceUuid:itemUuid,actorId:npc._id}});
 assert.deepEqual(await plan("add_from_compendium",{entries:[{uuid:actorUuid}]}),{domain:"import",request:{operation:"world_actor",sourceUuid:actorUuid}});
 assert.deepEqual(await plan("add_from_compendium",{entries:[{scroll:itemUuid}]}),{domain:"import",request:{operation:"scroll",sourceUuid:itemUuid}});
 await assert.rejects(plan("add_from_compendium",{entries:[{uuid:itemUuid,quantity:2}]}),/one item/);
 await assert.rejects(plan("gm_combat",{action:"end",confirm:false}),/confirm/);
});
test("world request mutation classification never classifies recursive roll/import as read",async()=>{
 const {nativeRequestMayWrite}=await import("../src/world-transaction.mjs");
 for(const [domain,operation] of [["combat","status"],["table","show"],["cards","list"],["playlist","list"]])
   assert.equal(nativeRequestMayWrite({kind:"world",domain,request:{operation}}),false);
 for(const [domain,operation] of [["combat","end"],["table","roll"],["table","draw"],["cards","flip"],["playlist","repeat"],["scene","activate"],["import","world_actor"],["import","scroll"]])
   assert.equal(nativeRequestMayWrite({kind:"world",domain,request:{operation}}),true);
 assert.equal(nativeRequestMayWrite({kind:"world",domain:"unknown",request:{}}),true);
});

test("declared inventory candidate and preview omit legacy book gate without granting worker admission",async()=>{
 const restore=enableStaging(),prior=process.env.FOUNDRY_NATIVE_SOURCE_MODE;
 process.env.FOUNDRY_NATIVE_SOURCE_MODE="native-declared";
 try{
   const {planNativeInventoryCandidate,planInventoryAcquisition}=await import("../src/inventory-acquisition.mjs");
   const fs=fixture(),actor={_id:id("a"),name:"Character",type:"character",items:[]};
   const pack="world.warcraft",uuid="Compendium."+pack+".Item."+id("i");
   let raw={_id:id("i"),name:"Synthetic gear",type:"equipment",system:{source:{rules:"2024",book:"World of Warcraft"}}},packs=[{id:pack,type:"Item"}];
   fs.worldData=async()=>({packs});
   fs.doc=async(action,type,opts)=>{assert.equal(action,"get");return type==="Actor"?[actor]:type==="Item"&&opts.pack===pack?[raw]:[];};
   const args={actor:actor._id,compendium_items:[{uuid}],apply:false};
   assert.equal(selectsNativePublicWorld("give_loot",args),true);
   const preview=await planNativePublicWorld(fs,"give_loot",args);
   assert.deepEqual(preview,{domain:"import",request:{operation:"inventory_preview",sourceUuid:uuid,actorId:actor._id}});
   const guard={hasWorldTransaction:()=>true,markTransactionUncertain:()=>assert.fail("no mutation")};
   const result=await dispatchNativeWorld(fs,fs,preview,{guard,invoke:()=>assert.fail("preview must not invoke worker")});
   assert.equal(result.status,"preview");assert.equal(result.source_certified,false);assert.equal(result.pret,false);
   assert.equal(result.articles[0].uuid,uuid);assert.equal(result.scope,"parent_metadata_only_native_admission_required");
   const response=await handleTool(fs,{name:"give_loot",arguments:args},{profile:"legacy"});
   assert.notEqual(response.isError,true,response.content?.[0]?.text);
   assert.match(response.content[0].text,/parent_metadata_only_native_admission_required/);
   const otherWorld={...fs,world:{...fs.world,id:"other-world"}};
   const denied=await handleTool(otherWorld,{name:"give_loot",arguments:args},{profile:"legacy"});
   assert.equal(denied.isError,true);assert.match(denied.content[0].text,/staging unavailable/);
   assert.deepEqual(await planNativePublicWorld(fs,"give_loot",{...args,apply:true}),
     {domain:"import",request:{operation:"inventory",sourceUuid:uuid,actorId:actor._id}});
   await assert.rejects(planInventoryAcquisition(fs,actor,[{uuid}]),/Source book is unverified/);
   await assert.rejects(planNativeInventoryCandidate({...fs,user:{role:1}},actor,[{uuid}]),/Full GM/);
   await assert.rejects(planNativeInventoryCandidate(fs,actor,[{uuid,quantity:2}]),/quantity 1/);
   const original=raw;
   for(const altered of [{...raw,type:"spell"},{...raw,system:{source:{rules:"2014"}}},{...raw,system:{...raw.system,advancement:{x:{}}}},{...raw,system:{...raw.system,container:"x"}}]){
     raw=altered;await assert.rejects(planNativeInventoryCandidate(fs,actor,[{uuid}]));
   }
   raw=original;packs=[];await assert.rejects(planNativeInventoryCandidate(fs,actor,[{uuid}]),/pack is unavailable/);
   packs=[{id:pack,type:"Item"}];
   process.env.FOUNDRY_NATIVE_SOURCE_MODE="certified";
   await assert.rejects(planNativeInventoryCandidate(fs,actor,[{uuid}]),/Source book is unverified/);
   assert.equal(selectsNativePublicWorld("give_loot",args),false);
 }finally{
   if(prior===undefined)delete process.env.FOUNDRY_NATIVE_SOURCE_MODE;else process.env.FOUNDRY_NATIVE_SOURCE_MODE=prior;
   restore();
 }
});
