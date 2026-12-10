import test from "node:test";
import assert from "node:assert/strict";
import {observeCompletion} from "../native-client/completion-observer.mjs";
import {stagingWorldEnabled} from "../src/native-world.mjs";
import {runWorld} from "../native-client/world-dispatch.mjs";
const gate=()=>{let open;const wait=new Promise(r=>open=r);return {open,wait};};
function fixture(){
 const entered=gate(),release=gate();
 let written=false;
 const backend={create:async()=>[],update:async()=>{entered.open();await release.wait;written=true;return [];},delete:async()=>[],modifyDocumentBatch:async()=>[]};
 const combat={async _recoverUses(){await backend.update();}};
 const item={async _onCreate(){await Promise.resolve();backend.create();}};
 return {backend,combatPrototype:combat,itemPrototype:item,entered,release,written:()=>written};
}
test("native completion waits for unawaited recoverUses and nested database promise, not elapsed time",async()=>{
 const f=fixture(),original=f.backend.update;let finished=false;
 const p=observeCompletion({...f,mayWrite:true},async()=>{f.combatPrototype._recoverUses();return {status:"committed"};}).then(r=>{finished=true;return r;});
 await f.entered.wait;assert.equal(finished,false);assert.equal(f.written(),false);
 f.release.open();const r=await p;
 assert.equal(r.completion.database_calls,1);assert.equal(r.completion.combat_recoveries,1);
 assert.equal(r.completion.requires_reconciliation,true);assert.equal(r.completion.external_completion_verified,false);
 assert.equal(f.written(),true);assert.equal(f.backend.update,original);
});
test("item hook launching detached creation is drained and reported as unqualified",async()=>{
 const f=fixture(),g=gate();let done=false;
 f.backend.create=async()=>{await g.wait;done=true;return [];};
 const p=observeCompletion({...f,mayWrite:true},async()=>{f.itemPrototype._onCreate();return {};});
 await Promise.resolve();assert.equal(done,false);g.open();
 const r=await p;assert.equal(done,true);assert.equal(r.completion.item_create_hooks,1);assert.equal(r.completion.requires_reconciliation,true);
});
test("read-only observer refuses a persistent backend write before calling it",async()=>{
 const f=fixture();let calls=0;f.backend.create=async()=>{calls++;return [];};
 await assert.rejects(observeCompletion({...f,mayWrite:false},()=>f.backend.create()),/completion observation failed/);
 assert.equal(calls,0);
});
test("rejected detached hook is not silently swallowed",async()=>{
 const f=fixture();f.backend.update=async()=>{throw Error("late failure");};
 await assert.rejects(observeCompletion({...f,mayWrite:true},async()=>{f.combatPrototype._recoverUses();return {}; }),/completion observation failed/);
});
test("staging route requires exact disposable world, explicit consent and full GM",async()=>{
 const world={id:"test",title:"[MCP TEST] Fixture",coreVersion:"14.371",system:"dnd5e"};
 const env={FOUNDRY_NATIVE_WORLD_STAGING:"1",FOUNDRY_NATIVE_ADVANCEMENT:"1",FOUNDRY_TEST_WORLD_ID:"test",FOUNDRY_TEST_WORLD_TITLE:world.title,FOUNDRY_TEST_WRITE:"yes",FOUNDRY_TEST_CONFIRM_WORLD_ID:"test"};
 assert.equal(stagingWorldEnabled({world,user:{role:4}},env),true);
 assert.equal(stagingWorldEnabled({world,user:{role:1}},env),false);
 assert.equal(stagingWorldEnabled({world:{...world,id:"production"},user:{role:4}},env),false);
 assert.equal(stagingWorldEnabled({world,user:{role:4}},{...env,FOUNDRY_TEST_WRITE:"no"}),false);
 await assert.rejects(runWorld({kind:"world",domain:"combat",request:{}},{runtime:{user:{role:1}}}),/Full GM/);
 await assert.rejects(runWorld({kind:"world",domain:"import",request:{actorId:"x",sourceUuid:"x"}},{runtime:{user:{role:4}}}),/not approved/);
 await assert.rejects(runWorld({kind:"world",domain:"arbitrary",request:{}},{runtime:{user:{role:4}}}),/Unknown native world/);
});

test("approved spell policy uses exact caller-visible native document and reviewed four-book evidence",async()=>{
 const {setNativeCatalogue,reviewedSpellCandidate,checkReviewedSpell,sourceDeclaration}=await import("../native-client/source-policy.mjs");
 const uuid="Compendium.world.spells.Item.abcdefghijklmnop", other="Compendium.world.spells.Item.1234567890123456";
 const e={uuid,kind:"spell",edition:"2024",origin:"verified_import",book:"PHB2024"};
 setNativeCatalogue({version:1,world_id:"test",revision:"fixture",entries:[e,{...e,uuid:other,book:"WOW"}]},"test");
 const doc={uuid,pack:"world.spells",type:"spell",_source:{system:{source:{rules:"2024"}}},testUserPermission:()=>true};
 assert.equal(reviewedSpellCandidate(uuid),true);assert.equal(reviewedSpellCandidate(other),false);
 assert.equal(checkReviewedSpell(doc,uuid,{}).status,"CONFORME");
 assert.equal(checkReviewedSpell({...doc,testUserPermission:()=>false},uuid,{}).status,"NON_VERIFIABLE");
 assert.equal(sourceDeclaration({...doc,_source:{system:{source:{rules:"2014"}}}},uuid,{}).status,"NON_CONFORME");
 setNativeCatalogue(null,"test");assert.equal(reviewedSpellCandidate(uuid),false);
 assert.equal(checkReviewedSpell(doc,uuid,{}).status,"NON_VERIFIABLE");
});

test("workspace #34 offline preview is rejected even when proposedCatalogue is extracted",async()=>{
 const {loadNativeCatalogue}=await import("../src/native-catalogue.mjs");
 const fs=await import("node:fs/promises"),os=await import("node:os"),path=await import("node:path");
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"native-catalogue-preview-"));
 const file=path.join(dir,"catalogue.json");
 const v1={version:1,world_id:"test",revision:"synthetic",entries:[{uuid:"Compendium.world.spells.Item.abcdefghijklmnop",kind:"spell",edition:"2024",origin:"official",book:"PHB2024"}]};
 try{
   const nested={...v1,complete:false,qualification:"offline_only"};
   for(const data of [{qualification:"offline_only",proposedCatalogue:nested},nested,{...v1,complete:false},{...v1,qualification:"offline_only"}]){
     await fs.writeFile(file,JSON.stringify(data));
     await assert.rejects(loadNativeCatalogue("test",file),/Offline or incomplete catalogue/);
   }
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
