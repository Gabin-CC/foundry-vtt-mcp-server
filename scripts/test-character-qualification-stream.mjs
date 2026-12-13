import test from "node:test";
import assert from "node:assert/strict";
import {template,validate,assertReceipt,verifyCheckpoint,fixtureName} from "./character-qualification-stream.mjs";
import {validateQualificationConnection,installQualificationSocket,qualificationOrigin} from "../native-client/qualification-boundary.mjs";
test("template contains 260 + 8 without fake evidence",()=>{
  const m=template();assert.equal(m.paths.length,21);assert.equal(m.paths.reduce((n,p)=>n+p.levels.length,0),268);
  assert.throws(()=>validate(m));assert.equal(m.paths[0].levels[0].scenario,null);
});
test("no receipt or uncertain completion cannot continue",()=>{
  const id="operation-123";const r={_meta:{"foundry/operation":{id,status:"acknowledged"}}};
  assert.throws(()=>assertReceipt({}, {},id));assert.throws(()=>assertReceipt(r,{status:"committed",native_completion:{requires_reconciliation:true}},id));
  assert.doesNotThrow(()=>assertReceipt(r,{status:"committed",native_completion:{requires_reconciliation:false}},id));
  assert.equal(verifyCheckpoint({key:"x"},{}).status,"BLOCKED");
});
test("worker connection rejects port, user, world and missing staging consent",()=>{
  const p={version:1,origin:"http://127.0.0.1:30001",worldId:"test",title:"[MCP TEST] staged",userId:"u",names:["[MCP TEST] a"]};
  const c={url:p.origin,worldId:p.worldId,userId:p.userId,role:4,observeCompletion:true};
  assert.doesNotThrow(()=>validateQualificationConnection(p,c));
  for(const bad of [{url:"http://127.0.0.1:30000"},{userId:"bad"},{worldId:"prod"},{observeCompletion:false}])assert.throws(()=>validateQualificationConnection(p,{...c,...bad}));
});
test("persistent socket fence denies campaign, compendium and unsupported actions",()=>{
  const p={worldId:"test",title:"[MCP TEST] staged",userId:"u",names:["[MCP TEST] a"]};
  const a={id:"aaaaaaaaaaaaaaaa",type:"character",name:p.names[0]},b={id:"bbbbbbbbbbbbbbbb",type:"character",name:"Other"};
  const actors=new Map([[a.id,a],[b.id,b]]);actors[Symbol.iterator]=actors.values;
  const writes=[];const g={world:{id:p.worldId,title:p.title},user:{id:"u",role:4},version:"14.371",system:{id:"dnd5e",version:"6.1.0"},actors,socket:{connected:true,emit:(...a)=>writes.push(a)}};
  const fence=installQualificationSocket(p,g);fence.scope(a.name);
  const send=(type,action,operation)=>g.socket.emit("modifyDocument",{type,action,operation});
  send("Item","update",{parentUuid:"Actor."+a.id,updates:[{_id:"x"}]});
  fence.scope(null);assert.throws(()=>send("Item","update",{parentUuid:"Actor."+a.id,updates:[{_id:"x"}]}));
  assert.throws(()=>send("Item","update",{parentUuid:"Actor."+b.id,updates:[{_id:"x"}]}));
  assert.throws(()=>send("Actor","delete",{ids:[a.id]}));assert.throws(()=>send("Item","create",{pack:"world.test",data:[{}]}));
  assert.throws(()=>g.socket.emit("modifyDocumentBatch",{}));assert.throws(()=>send("Actor","update",{updates:[{_id:a.id,name:"Other"}]}));
  g.user.role=3;assert.throws(()=>send("Actor","get",{}));assert.equal(writes.length,1);
});
test("worker web endpoint pins host and port",()=>{
  const origin="http://127.0.0.1:30001";
  assert.equal(qualificationOrigin(origin,"/game"),origin+"/game");
  assert.equal(qualificationOrigin(origin,"ws://127.0.0.1:30001/socket.io/?EIO=4",true),"ws://127.0.0.1:30001/socket.io/?EIO=4");
  assert.throws(()=>qualificationOrigin(origin,"http://127.0.0.1:30000/game"));
  assert.throws(()=>qualificationOrigin(origin,"ws://127.0.0.1:30000/socket.io/",true));
});
import {compilePrivatePlan} from "./character-qualification-prepare.mjs";
import {keys} from "./character-qualification-stream.mjs";
test("offline compiler expands 13 paths, historical comparisons, reusable UI and exact public calls without claiming results",()=>{
  const uid=n=>"Compendium.synthetic.sources.Item."+String(n).padStart(16,"0");
  const manifest={candidate_sha:"a".repeat(40),checkout_sha:"b".repeat(40),world_id:"disposable",title:"[MCP TEST] staged",origin:"http://127.0.0.1:30001",
    ui_user_id:"u".repeat(16),mcp_user_id:"m".repeat(16),catalogue_revision:"synthetic",run_id:"synthetic-run",approved_items:[uid(5)]};
  const scenario={decisions:{advancements:[{uuid:uid(1),advancements:[{id:"synthetic",type:"HitPoints",level:1,value:{1:"max"}}]}]},spells:[],equipment:[]};
  const plan={format:"character-stream-input-v1",manifest,macros:{open:[{action:"fill",selector:"#test",value:"${fixture}"},{action:"click",selector:"[data-level='${level}']"}]},paths:keys.map((key,i)=>({
    key,build:{class_source:uid(1),species_source:uid(2),background_source:uid(3),abilities:{str:10,dex:10,con:10,int:10,wis:10,cha:10},hp:"avg"},
    ...(i>=13?{history:{actor_id:String(i).padStart(16,"0"),evidence:[{key:"synthetic",status:"MISSING"}]}}:{}),
    levels:Array.from({length:i<13?20:1},(_,j)=>({level:j+1,scenario,choices:{},ui:[{macro:"open"}],...(j===0?{acquire:[uid(5)]}:{})}))
  }))};
  const m=compilePrivatePlan(plan);
  assert.equal(m.paths.reduce((n,p)=>n+p.levels.length,0),268);
  assert.equal(m.paths[0].levels[1].mcp[0].tool,"progress_actor");
  assert.equal(m.paths[0].levels[0].mcp[1].tool,"give_loot");
  assert.equal(m.paths[0].levels[0].ui[0].value,"[MCP TEST] synthetic-run artificer ui");
  assert.equal(m.paths[0].levels[1].ui[1].selector,"[data-level='2']");
  assert.equal(Object.hasOwn(m,"results"),false);
  const partial=structuredClone(plan);
  partial.manifest={...partial.manifest,selected_paths:["fighter"],level_limits:{fighter:3},source_mode:"native-declared",catalogue_revision:null};
  partial.paths=partial.paths.filter(p=>p.key==="fighter");
  partial.paths[0].levels=partial.paths[0].levels.slice(0,3);
  assert.deepEqual(compilePrivatePlan(partial).paths[0].levels.map(l=>l.level),[1,2,3]);
  const invalid=structuredClone(partial);invalid.manifest.level_limits={fighter:21};assert.throws(()=>compilePrivatePlan(invalid),/limit/);
  const missing=structuredClone(partial);missing.paths[0].levels.pop();assert.throws(()=>compilePrivatePlan(missing));
  const noMode=structuredClone(partial);delete noMode.manifest.source_mode;assert.throws(()=>compilePrivatePlan(noMode),/policy/);
  const wizard=structuredClone(partial);
  wizard.manifest.selected_paths=["wizard"];wizard.manifest.level_limits={wizard:3};
  wizard.paths[0].key="wizard";wizard.paths[0].levels[1].learn_spells=[uid(20),uid(21)];
  const compiled=compilePrivatePlan(wizard);
  assert.deepEqual(compiled.paths[0].levels[1].mcp[0].args.learn_spells,[uid(20),uid(21)]);
  for(const refs of [[],[uid(20)],[uid(20),uid(20)],["name",uid(21)]]){
    const bad=structuredClone(wizard);bad.paths[0].levels[1].learn_spells=refs;
    assert.throws(()=>compilePrivatePlan(bad),/Wizard learning/);
  }
  const first=structuredClone(wizard);first.paths[0].levels[0].learn_spells=[uid(20),uid(21)];
  assert.throws(()=>compilePrivatePlan(first),/Wizard learning/);
  const wrongClass=structuredClone(partial);wrongClass.paths[0].levels[1].learn_spells=[uid(20),uid(21)];
  assert.throws(()=>compilePrivatePlan(wrongClass),/Wizard learning/);
  const wrongTool=structuredClone(compiled);wrongTool.paths[0].levels[0].mcp[0].args.learn_spells=[uid(20),uid(21)];
  assert.throws(()=>validate(wrongTool),/Wizard learning/);
  plan.paths[0].levels[0].acquire=[uid(99)];assert.throws(()=>compilePrivatePlan(plan));
});

test("preview must have observed zero native persistent database calls",async()=>{
  const {assertZeroPreviewWrites}=await import("./character-qualification-stream.mjs");
  assert.doesNotThrow(()=>assertZeroPreviewWrites({native_completion:{database_calls:0,requires_reconciliation:false}}));
  for(const v of [{},{native_completion:{database_calls:1,requires_reconciliation:false}},{native_completion:{database_calls:0,requires_reconciliation:true}}])
    assert.throws(()=>assertZeroPreviewWrites(v),/zero-write/);
});


import {persistentCharacterEvidence,comparePersistentCharacterEvidence} from "./character-qualification-persistent.mjs";
const persistentFixture=(side)=>{
  const id=c=>side.repeat(15)+c;
  const actor=id("A"), bag=id("B"), gear=id("G"), feat=id("F");
  const source=c=>"Compendium.synthetic.items.Item."+c.repeat(16);
  return {_id:actor,type:"character",effects:[{_id:id("E"),origin:"Actor."+actor+".Item."+feat,disabled:false,changes:[{key:"system.attributes.ac.bonus",mode:2,value:"1"}],_stats:{createdTime:side==="a"?1:2,compendiumSource:source("Z")}}],
    system:{attributes:{hp:{value:12,temp:0,max:12}},currency:{gp:5},spells:{spell1:{value:1,max:2}},resources:{primary:{value:1,max:2}}},
    items:[{_id:bag,type:"container",_stats:{compendiumSource:source("B")},effects:[],system:{quantity:1,container:null}},
      {_id:gear,type:"consumable",_stats:{compendiumSource:source("G")},effects:[],system:{quantity:2,container:bag,uses:{max:"2",spent:1}}},
      {_id:feat,type:"feat",_stats:{compendiumSource:source("F")},system:{activities:{stable:{uses:{spent:0,max:"1"}}}},effects:[{_id:id("H"),origin:"Actor."+actor+".Item."+feat,disabled:false,transfer:true,flags:{dnd5e:{advancementOrigin:feat+"."+"X".repeat(16)}},changes:[{key:"system.attributes.hp.bonuses.level",value:"1",mode:2}]}]}]};
};
test("persistent parity ignores only generated identity and editor metadata with unambiguous references",()=>{
  const a=persistentCharacterEvidence(persistentFixture("a")), b=persistentCharacterEvidence(persistentFixture("b"));
  assert.deepEqual(a,b);assert.equal(comparePersistentCharacterEvidence(a,b).status,"PASS");
  for(const mutate of [x=>x.effects[0].disabled=true,x=>x.items[2].effects[0].changes[0].value="2",x=>x.items[1].system.container=null,x=>x.items[1].system.uses.spent=2,x=>x.system.attributes.hp.value=11,x=>x.system.spells.spell1.value=0,x=>x.items[2].system.activities.stable.uses.spent=1]){
    const bad=persistentFixture("b");mutate(bad);assert.equal(comparePersistentCharacterEvidence(a,persistentCharacterEvidence(bad)).status,"FAIL");
  }
});
test("missing effect observations and ambiguous container identities never count as parity",()=>{
  const a=persistentFixture("a");delete a.effects;assert.throws(()=>persistentCharacterEvidence(a),/incomplete/);
  const b=persistentFixture("b");delete b.items[0].effects;assert.throws(()=>persistentCharacterEvidence(b),/incomplete/);
  const c=persistentFixture("b");c.items.push({...structuredClone(c.items[0]),_id:"D".repeat(16)});assert.throws(()=>persistentCharacterEvidence(c),/ambiguous/);
  const d=persistentFixture("b");d.items[1].system.container="Z".repeat(16);assert.throws(()=>persistentCharacterEvidence(d),/incomplete/);
  const e=persistentFixture("b");e.items[0].system.container=e.items[0]._id;assert.throws(()=>persistentCharacterEvidence(e),/incomplete/);
  const f=persistentFixture("b");f.items[1].system.container=f.items[2]._id;assert.throws(()=>persistentCharacterEvidence(f),/incomplete/);
  for(const k of ["currency","resources","spells"]){const raw=persistentFixture("a");delete raw.system[k];assert.throws(()=>persistentCharacterEvidence(raw),/incomplete/);}
  const g=persistentFixture("b");delete g.system.attributes.hp.value;assert.throws(()=>persistentCharacterEvidence(g),/incomplete/);
  assert.equal(comparePersistentCharacterEvidence({},{}).status,"BLOCKED");
});


import {auditOriginExports,auditPrivateManifest} from "./audit-character-origins.mjs";
import {mkdtemp,writeFile,readFile,stat,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
const exportFixture=()=>{
  const id=c=>c.repeat(16), uuid=(pack,c)=>"Compendium."+pack+".Item."+id(c);
  const item=(c,type,system,flags={})=>({_id:id(c),_key:"!items!"+id(c),type,system:{source:{rules:"2024"},...system},flags});
  const adv=(c,type,configuration)=>({_id:id(c),type,level:0,configuration});
  const pack=(name,docs)=>({schema:"foundry-item-pack-export-v1",pack:name,documentName:"Item",itemCount:docs.length,folderCount:0,extractedCount:docs.length,folderKeys:[],documents:docs});
  const p="synthetic.items", target=uuid(p,"T"), missing=uuid(p,"M");
  const origins=pack(p,[item("A","race",{advancement:[]},{plutonium:{hash:"unverified"}}),item("B","background",{advancement:[adv("S","Size",{})]}),
    item("C","class",{advancement:[adv("G","ItemGrant",{items:[{uuid:target},{uuid:missing,optional:true}]}),adv("H","ItemChoice",{pool:[{uuid:missing}]})],startingEquipment:[{_id:id("E"),type:"linked",key:uuid("dnd-players-handbook.equipment","W")}]},{vecna:{custom:{remplace:uuid(p,"A")}}}),item("T","feat",{}),item("D","subclass",{advancement:[adv("U","Unknown",{})]})]);
  const equipment=pack("dnd5e.equipment24",[item("W","weapon",{})]);
  return [origins,equipment];
};
test("offline origin inventory observes raw models and exact reference gaps without claiming importer or correction evidence",()=>{
  const r=auditOriginExports(exportFixture());assert.equal(r.aggregate.origins,4);assert.equal(r.aggregate.items,6);assert.equal(r.aggregate.packs,2);
  assert.equal(r.aggregate.byModel.RAW_ADVANCEMENTS_EMPTY,1);assert.equal(r.aggregate.byModel.RAW_ADVANCEMENTS_LIMITED,1);assert.equal(r.aggregate.byModel.RAW_ADVANCEMENTS_PRESENT,1);assert.equal(r.aggregate.byModel.RAW_ADVANCEMENTS_REQUIRE_REVIEW,1);
  assert.equal(r.aggregate.byDependency.EXACT_TARGET_IN_EXPORT,1);assert.equal(r.aggregate.byDependency.NOT_IN_SUPPLIED_EXPORTS,2);assert.equal(r.aggregate.byDependency.REDIRECT_CANDIDATE_NOT_VERIFIED_LIVE,1);
  assert.equal(r.aggregate.importerMetadata,1);assert.equal(r.aggregate.correctionClaims,1);assert.ok(r.private_rows.every(x=>x.importer_dependency==="UNVERIFIED"&&x.correction_equivalence==="UNVERIFIED"&&x.live_native_model==="NOT_RUN"));
  const bad=exportFixture();bad[0].documents[0]._key="!items!wrong";assert.throws(()=>auditOriginExports(bad),/storage/);
  assert.throws(()=>auditOriginExports([...exportFixture(),exportFixture()[0]]),/typed_export/);
});
test("private origin inventory checks file hashes and never overwrites or publishes exact references in the aggregate",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"synthetic-origins-"));
  try{
    const packs=exportFixture();const manifest={format:"native-character-origin-audit-input-v1",packs:[]};
    for(const [i,p] of packs.entries()){
      const bytes=JSON.stringify(p),file="p"+i+".json";await writeFile(join(dir,file),bytes,{mode:0o600});
      manifest.packs.push({pack:p.pack,path:file,sha256:createHash("sha256").update(bytes).digest("hex")});
    }
    const m=join(dir,"manifest.json"),out=join(dir,"report.json");await writeFile(m,JSON.stringify(manifest),{mode:0o600});
    const summary=await auditPrivateManifest(m,out);assert.equal(summary.aggregate.origins,4);assert.ok(!JSON.stringify(summary).includes("Compendium."));
    assert.equal((await stat(out)).mode&0o077,0);assert.equal(JSON.parse(await readFile(out,"utf8")).private_rows.length,4);
    await assert.rejects(auditPrivateManifest(m,out));
    await writeFile(join(dir,"p0.json"),"{}");await assert.rejects(auditPrivateManifest(m,join(dir,"wrong.json")),/hash_mismatch/);
  }finally{await rm(dir,{recursive:true,force:true});}
});


import {assertReadReceipt} from "./character-qualification-stream.mjs";
test("stream accepts only explicitly correlated acknowledged native boot-only read receipts",()=>{
  const id="char-synthetic-read-1",receipt={id,status:"acknowledged",scope:"native_boot"},response=r=>({_meta:{"foundry/operation":r}}),read={tool:"actor_sheet",args:{actor:"fixture",operation_id:id},id};
  assert.deepEqual(assertReadReceipt(response(receipt),{},read),receipt);
  assert.equal(assertReadReceipt({}, {},read),null);
  assert.deepEqual(assertReadReceipt(response(receipt),{status:"preview"},{...read,tool:"build_actor",args:{apply:false,operation_id:id}}),receipt);
  for(const bad of [{id,status:"acknowledged"},{...receipt,id:"other-id"},{...receipt,status:"uncertain"},{...receipt,status:"not_started"},{...receipt,scope:"mutation"},{...receipt,extra:true},null])assert.throws(()=>assertReadReceipt(response(bad),{},read),/read receipt/);
  for(const tool of ["world_info","get_document","give_loot","unknown"])assert.throws(()=>assertReadReceipt(response(receipt),{},{...read,tool,args:{apply:false}}));
  for(const args of [{apply:true,operation_id:id},{operation_id:id},{apply:false,operation_id:"other-id"}])assert.throws(()=>assertReadReceipt(response(receipt),{},{...read,tool:"build_actor",args}));
  assert.throws(()=>assertReadReceipt(response(receipt),{},{...read,args:{actor:"fixture",operation_id:"other-id"}}));
  for(const value of [{outcome:"uncertain"},{status:"partial"},{native_completion:{requires_reconciliation:true}}])assert.throws(()=>assertReadReceipt({},value,read));
  assert.throws(()=>assertReceipt(response(receipt),{status:"committed",native_completion:{requires_reconciliation:false}},id));
});


test("offline origin inventory distinguishes indexed and empty export forms without fabricating IDs",()=>{
  const input=exportFixture();
  const [,b,c]=input[0].documents;
  b.system.advancement=Object.fromEntries(b.system.advancement.map(a=>[a._id,a]));
  c.system.advancement=Object.fromEntries(c.system.advancement.map((a,i)=>[String(i),a]));
  input[0].documents[0].system.advancement={};
  const result=auditOriginExports(input);
  assert.equal(result.aggregate.byShape.id_index,1);assert.equal(result.aggregate.byShape.numeric_index,1);
  assert.equal(result.aggregate.byShape.empty_object,1);assert.equal(result.aggregate.byShape.array,1);
  assert.equal(result.aggregate.byModel.RAW_ADVANCEMENTS_PRESENT,1);assert.equal(result.aggregate.byModel.RAW_ADVANCEMENTS_LIMITED,1);
  assert.equal(result.aggregate.byDependency.EXACT_TARGET_IN_EXPORT,1);assert.equal(result.aggregate.byDependency.NOT_IN_SUPPLIED_EXPORTS,2);
  const key=Object.keys(b.system.advancement)[0];b.system.advancement[key]._id="Z".repeat(16);
  const wrong=auditOriginExports(input);assert.equal(wrong.aggregate.byShape.id_index_identity_mismatch,1);
  assert.equal(wrong.aggregate.byModel.RAW_ADVANCEMENTS_MALFORMED,1);
  c.system.advancement={"1":c.system.advancement["0"]};
  const sparse=auditOriginExports(input);assert.equal(sparse.aggregate.byShape.malformed_index,1);
  assert.ok(sparse.private_rows.every(row=>row.live_native_model==="NOT_RUN"&&row.correction_equivalence==="UNVERIFIED"));
});


test("persistent parity binds stored race/background/original class links to exact owned sources",()=>{
  function withOrigins(side){
    const raw=persistentFixture(side),add=(type,c)=>{const id=side.repeat(15)+c;raw.items.push({_id:id,type,_stats:{compendiumSource:"Compendium.synthetic.origins.Item."+c.repeat(16)},effects:[],system:{}});return id;};
    raw.system.details={race:add("race","R"),background:add("background","D"),originalClass:add("class","C")};return raw;
  }
  const a=withOrigins("a"),b=withOrigins("b");assert.equal(comparePersistentCharacterEvidence(persistentCharacterEvidence(a),persistentCharacterEvidence(b)).status,"PASS");
  const missing=structuredClone(b);delete missing.system.details.background;assert.throws(()=>persistentCharacterEvidence(missing),/incomplete/);
  const bad=structuredClone(b);bad.system.details.race=bad.system.details.background;assert.throws(()=>persistentCharacterEvidence(bad),/incomplete/);
  const other=structuredClone(b);const id="Q".repeat(16);other.items.push({_id:id,type:"class",_stats:{compendiumSource:"Compendium.synthetic.origins.Item."+"Q".repeat(16)},effects:[],system:{}});other.system.details.originalClass=id;
  const a2=structuredClone(a);a2.items.push({...structuredClone(other.items.at(-1)),_id:"P".repeat(16)});
  assert.ok(comparePersistentCharacterEvidence(persistentCharacterEvidence(a2),persistentCharacterEvidence(other)).reasons.includes("persistent_origin_links_differ"));
});

test("native prepared spell parity rejects missing or mismatched per-item class attribution",async()=>{
 const {compareNativePreparedSpells}=await import("./character-qualification-stream.mjs");
 const raw={uuid:"Compendium.synthetic.items.Item."+ "S".repeat(16),level:1,prepared:1,method:"spell",
   source_item:"class:wizard",source_target:"Compendium.synthetic.items.Item."+"W".repeat(16),ability:"int",grant_origin:null,grant_root:null,cached_for:null};
 const item={raw,class_identifier:"wizard",counts_prepared:true,source_item:"class:wizard",source_target:raw.source_target,ability:"int",level:1,prepared:1,method:"spell"};
 const a={spells:[raw],prepared_spells:[item]};
 assert.equal(compareNativePreparedSpells(a,structuredClone(a)).status,"PASS");
 for(const mutation of [b=>b.prepared_spells[0].class_identifier="cleric",b=>b.prepared_spells[0].counts_prepared=false,
   b=>b.prepared_spells[0].ability="wis"]){
   const b=structuredClone(a);mutation(b);assert.equal(compareNativePreparedSpells(a,b).status,"FAIL");
 }
 const old={spells:[raw]};assert.equal(compareNativePreparedSpells(a,old).status,"BLOCKED");
 const changedTarget=structuredClone(a);changedTarget.prepared_spells[0].source_target="Compendium.synthetic.items.Item."+"F".repeat(16);
 assert.equal(compareNativePreparedSpells(a,changedTarget).status,"FAIL");
 for(const key of ["feat:missing","missing"]){
   const invalid=structuredClone(a);
   invalid.spells[0].source_item=key;invalid.spells[0].source_target=null;
   invalid.prepared_spells[0].source_item=key;invalid.prepared_spells[0].source_target=null;
   assert.equal(compareNativePreparedSpells(invalid,structuredClone(invalid)).status,"BLOCKED");
 }
 const noTarget=structuredClone(a);delete noTarget.prepared_spells[0].source_target;
 assert.equal(compareNativePreparedSpells(noTarget,noTarget).status,"BLOCKED");
 const oldBoth=structuredClone(a);delete oldBoth.spells[0].source_item;
 assert.equal(compareNativePreparedSpells(oldBoth,oldBoth).status,"BLOCKED");
 const reordered=structuredClone(a);
 reordered.spells[0]=Object.fromEntries(Object.entries(reordered.spells[0]).reverse());
 reordered.prepared_spells[0]=Object.fromEntries(Object.entries(reordered.prepared_spells[0]).reverse());
 assert.equal(compareNativePreparedSpells(a,reordered).status,"PASS");
 const wrong=structuredClone(a);wrong.prepared_spells[0].raw.source_item="class:cleric";wrong.spells=[raw];
 assert.equal(compareNativePreparedSpells(a,wrong).status,"BLOCKED");
 assert.equal(compareNativePreparedSpells({spells:[]},{spells:[]}).status,"PASS");
});
