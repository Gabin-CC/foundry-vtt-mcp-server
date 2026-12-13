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

test("approved spell policy requires operator proof, exact caller and live digest",async t=>{
 const {setNativeCatalogue,reviewedSpellCandidate,checkReviewedSpell,sourceDeclaration}=await import("../native-client/source-policy.mjs");
 const {attachSyntheticPolicy}=await import("./native-provenance-fixture.mjs");
 const uuid="Compendium.world.spells.Item.abcdefghijklmnop", other="Compendium.world.spells.Item.1234567890123456";
 const doc={uuid,pack:"world.spells",type:"spell",testUserPermission:()=>true};
 const runtime={user:{id:"synthetic"}};
 const previous=globalThis.game;globalThis.game=runtime;
 attachSyntheticPolicy(runtime,[doc]);
 t.after(()=>{setNativeCatalogue(null,runtime.world.id);globalThis.game=previous;});
 assert.equal(reviewedSpellCandidate(uuid),true);assert.equal(reviewedSpellCandidate(other),false);
 assert.equal((await checkReviewedSpell(doc,uuid,runtime.user)).status,"CONFORME");
 assert.equal((await checkReviewedSpell({...doc,testUserPermission:()=>false},uuid,runtime.user)).status,"NON_VERIFIABLE");
 assert.equal(sourceDeclaration({...doc,_source:{system:{source:{rules:"2014"}}}},uuid,runtime.user).status,"NON_CONFORME");
 setNativeCatalogue(null,runtime.world.id);assert.equal(reviewedSpellCandidate(uuid),false);
 assert.equal((await checkReviewedSpell(doc,uuid,runtime.user)).status,"NON_VERIFIABLE");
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

test("workspace raw proof matches canonical bytes, checks actual book/type/edition and never authorizes runtime",async()=>{
 const {rawItemDigest,checkRawItemProof}=await import("../native-client/workspace-proof-preflight.mjs");
 const uuid="Compendium.world.synthetic.Item.abcdefghijklmnop",sha="a".repeat(64);
 const raw={_id:"abcdefghijklmnop",type:"spell",system:{source:{rules:"2024",book:"Synthetic source label"}},flags:{plutonium:{source:"XPHB",hash:"synthetic"}}};
 const doc={uuid,pack:"world.synthetic",type:"spell",_source:raw,testUserPermission:()=>true};
 const entry={uuid,type:"spell",kind:"spell",edition:"2024",book:"PHB2024",sourceBook:"XPHB",origin:"official",reviewRef:"review",aliases:[],contentDigest:rawItemDigest(raw),evidence:{captureRef:"capture",installationRef:"install",packDigest:sha,reviewBatchRef:"batch",reviewer:"synthetic",bookSection:"synthetic",bookEvidenceRef:"book",editionEvidenceRef:"edition",typeEvidenceRef:"type",observedBook:"Synthetic source label",plutoniumHash:"synthetic",installationEvidenceDigests:{capture:sha,install:sha},reviewEvidenceDigests:{batch:sha,review:sha,book:sha,edition:sha,type:sha}}};
 const check=(d=doc,e=entry)=>checkRawItemProof({doc:d,entry:e,requestedUuid:uuid,user:{}});
 assert.equal(rawItemDigest({z:1,a:[2,3]}),rawItemDigest({a:[2,3],z:1}));
 assert.notEqual(rawItemDigest({a:[2,3]}),rawItemDigest({a:[3,2]}));
 assert.equal(check().status,"raw_consistent");assert.equal(check().runtimeAdmission,false);
 assert.equal(check({...doc,testUserPermission:()=>false}).reason,"exact_uuid_or_permission");
 assert.equal(check(doc,{...entry,aliases:[uuid]}).reason,"alias_not_allowed");
 assert.equal(check(doc,{...entry,sourceBook:"FRAiF"}).reason,"spell_book_excluded");
 assert.equal(check(doc,{...entry,book:"FR"}).reason,"book_projection_mismatch");
 assert.equal(check(doc,{...entry,evidence:{...entry.evidence,observedBook:"wrong"}}).reason,"book_label_mismatch");
 assert.equal(check({...doc,_source:{...raw,name:"changed"}}).reason,"content_digest_mismatch");
 assert.equal(check(doc,{...entry,evidence:{...entry.evidence,reviewEvidenceDigests:{}}}).status,"pending");
 assert.equal(check(doc,{...entry,origin:"verified_correction"}).reason,"correction_lineage_missing");
 const nonspell={...raw,type:"equipment",flags:{plutonium:{source:"OTHER",hash:"synthetic"}}};
 const nonspellEntry={...entry,type:"equipment",kind:"equipment",sourceBook:"OTHER",book:"OTHER",contentDigest:rawItemDigest(nonspell)};
 assert.equal(check({...doc,type:"equipment",_source:nonspell},nonspellEntry).status,"raw_consistent");
});


test("same-invocation companion checkpoint refuses observed uncertainty before another mutation",async()=>{
 const {assertNativeCompanionCompletion}=await import("../native-client/completion-observer.mjs");
 const f=fixture();let next=0;
 const run=fn=>observeCompletion({...f,mayWrite:true},fn);
 await run(async()=>{await f.backend.create();await assertNativeCompanionCompletion();next++;return {};});
 assert.equal(next,1);
 await assert.rejects(run(async()=>{
   await f.itemPrototype._onCreate();
   await assertNativeCompanionCompletion();next++;return {};
 }),/requires reconciliation/);
 assert.equal(next,1);
 f.backend.create=async()=>{throw Error("native failed");};
 await assert.rejects(run(async()=>{
   await f.backend.create().catch(()=>{});
   await assertNativeCompanionCompletion();next++;return {};
 }),/completion observation failed/);
 assert.equal(next,1);
 // No ambient authorization is returned outside the observer scope.
 assert.equal(await assertNativeCompanionCompletion(),undefined);
});

 test("native completion propagates falsy rejection and restores hooks",async()=>{
 for(const value of [undefined,null,false,0,""]) {
  const f=fixture(),original=f.backend.create; let rejected=false;
  try { await observeCompletion({...f,mayWrite:true},async()=>{throw value;}); }
  catch(error) { rejected=true; assert.equal(error,value); }
  assert.equal(rejected,true); assert.equal(f.backend.create,original);
 }
});
