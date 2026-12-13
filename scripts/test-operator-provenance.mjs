import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {loadNativeCatalogue} from "../src/native-catalogue.mjs";
import {rawItemDigest,liveItemProjection,checkRawItemProof} from "../native-client/workspace-proof-preflight.mjs";
import {setNativeCatalogue,checkRuntimeSource,checkRuntimeOwned,reviewedSpellCandidate} from "../native-client/source-policy.mjs";
import {nativeProjection,qualifyNativeProjection,verifyNativeObservation,readServerItem} from "../native-client/native-projection-proof.mjs";
import {withCompletionProvenance,registerCompletionProof} from "../native-client/native-completion-provenance.mjs";
import {domains,syntheticEntry,attachSyntheticSocket} from "./native-provenance-fixture.mjs";
import {documents,qualificationSourceUuids} from "./character-qualification-core.mjs";
import {canonical as qualificationCanonical} from "./character-qualification-stream.mjs";
const sha=x=>createHash("sha256").update(x).digest("hex");
const id="AAAAAAAAAAAAAAAA",effectId="EEEEEEEEEEEEEEEE",uuid="Compendium.synthetic.items.Item."+id;
const raw={_id:id,type:"spell",name:"Synthetic spell",system:{source:{rules:"2024",book:"Synthetic label"},identifier:"synthetic",level:1,activities:{abc:{type:"damage",damage:{parts:[{formula:"1d4"}]}}}},effects:[{_id:effectId,changes:[{key:"system.foo",value:"1"}]}],flags:{synthetic:{mechanical:true}}};
const exportRaw={...raw,_key:"!items!"+id,effects:raw.effects.map(e=>({...e,_key:"!items.effects!"+id+"."+effectId}))};
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"synthetic-operator-"));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const save=async(file,v)=>{const b=Buffer.from(JSON.stringify(v));await fs.writeFile(path.join(dir,file),b,{mode:0o600});return {file,sha256:sha(b)};};
 const evidence=async(ref)=>({ref,...await save(ref+".json",{synthetic:ref})});
 const world_id="synthetic-world",captureRef="capture",reviewBatchRef="batch";
 const typed={schema:"foundry-item-pack-export-v1",pack:"synthetic.items",documentName:"Item",
  extractedCount:2,itemCount:1,folderCount:1,folderKeys:["!folders!FFFFFFFFFFFFFFFF"],documents:[exportRaw]};
 const packFile=await save("pack.json",typed);
 const installation={schema:1,world_id,captureRef,capturedAt:"2026-01-01T00:00:00Z",foundryVersion:"14.371",systemVersion:"6.1.0",
   packs:[{pack:"synthetic.items",...packFile,complete:true,installationRef:"install",itemCount:1,folderCount:1,extractedCount:2}],evidenceFiles:await Promise.all(["capture","install"].map(evidence))};
 const doc={uuid,pack:"synthetic.items",type:"spell",_source:structuredClone(raw),system:raw.system,testUserPermission:()=>true};
 doc.toObject=()=>structuredClone(doc._source);
 const entry=syntheticEntry(doc,{exportKey:exportRaw._key});
 delete entry.exportKey;
 entry.contentDigest=rawItemDigest(exportRaw);
 entry.evidence.packDigest=packFile.sha256;
 Object.assign(entry.evidence,{exportSchema:typed.schema,itemCount:1,folderCount:1,extractedCount:2});
 entry.evidence.installationEvidenceDigests=Object.fromEntries(installation.evidenceFiles.map(e=>[e.ref,e.sha256]));
 const reviews={schema:1,world_id,captureRef,reviewBatchRef,entries:[{uuid,type:"spell",edition:"2024",book:"XPHB",observedBook:raw.system.source.book,origin:"official",
   reviewRef:"review",reviewer:"synthetic",bookSection:"synthetic",bookEvidenceRef:"book",editionEvidenceRef:"edition",typeEvidenceRef:"type",contentDigest:entry.contentDigest}],
   evidenceFiles:await Promise.all(["batch","review","book","edition","type"].map(evidence))};
 entry.evidence.reviewEvidenceDigests=Object.fromEntries(reviews.evidenceFiles.map(e=>[e.ref,e.sha256]));
 const decisions=[{uuid,status:"verified_offline",reasons:[]}];
 const revision=rawItemDigest({contract:"native-catalogue-bridge-v1",installation,entries:[entry],decisions});
 const metadata={world_id,captureRef,revision,digestAlgorithm:"sha256-canonical-json-v1",qualification:"offline_only",complete:false};
 const projection={qualification:"offline_only",proposedCatalogue:{schemaVersion:1,...metadata,entries:[entry]}};
 const report={...metadata,decisions,packIssues:[],runtimeReleaseBlocked:true};
 const audit={schema:1,findings:[],provenance:{schema:1,documents:[{uuid,type:"spell",edition:"2024",book:raw.system.source.book,plutonium:{source:null,hash:null},replaces:null}],aliases:[],splits:[]}};
 const files={projection:await save("projection.json",projection),report:await save("report.json",report),
  installation:await save("installation.json",installation),reviews:await save("reviews.json",reviews),audit:await save("audit.json",audit)};
 const coverage={};
 for(const domain of domains)coverage[domain]={status:"reviewed_complete",evidence:await save("coverage-"+domain+".json",{
  schema:"native-domain-coverage-v1",domain,world_id,captureRef,revision,reviewer:"synthetic",reviewRef:"coverage",uuids:[uuid],unresolved:[],inventory:[{uuid,disposition:"admit",reason:"synthetic"}]})};
 const projected=nativeProjection(exportRaw,raw,raw,raw);
 const nativeReview=await evidence("synthetic-native");
 files.nativeProjection=await save("native.json",{schema:"native-mechanical-projection-v1",world_id,captureRef,revision,foundryVersion:"14.371",systemVersion:"6.1.0",profileDigest:"a".repeat(64),evidenceFiles:[nativeReview],entries:[{uuid,contentDigest:entry.contentDigest,source:raw,serialized:raw,prepared:raw,mechanicalEquivalenceReviewed:true,reviewer:"synthetic",reviewRef:"synthetic-native",reviewDigest:nativeReview.sha256,reviewedDifferences:projected.differences.map(d=>({...d,reason:"synthetic"}))}]});
 const operator={schema:"native-catalogue-operator-v1",world_id,captureRef,revision,files,coverage};
 const filename=path.join(dir,"operator.json");
 const write=()=>save("operator.json",operator);
 await write();
 const user={id:"synthetic",role:1},pack={documentName:"Item",testUserPermission:()=>true,get:()=>doc};
 const runtime={world:{id:world_id},version:"14.371",system:{version:"6.1.0"},user,packs:new Map([["synthetic.items",pack]])};
 const server=attachSyntheticSocket(runtime,[doc]);
 return {dir,save,operator,write,filename,world_id,doc,user,pack,runtime,server,projection,report,audit,installation,reviews};
}
test("operator loader verifies real file bytes then exact live CLI projection; v1 cannot authorize",async t=>{
 const f=await fixture(t);
 const cat=await loadNativeCatalogue(f.world_id,f.filename);
 assert.equal(cat.version,2);assert.equal(cat.entries[0].exportKey,exportRaw._key);
 assert.equal(cat.entries[0].contentDigest,rawItemDigest(exportRaw));
 setNativeCatalogue(cat,f.world_id,{userId:f.user.id,role:f.user.role,profileDigest:cat.profileDigest});t.after(()=>setNativeCatalogue(null,f.world_id));
 assert.equal((await checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime)).runtimeAdmission,true);
 assert.equal(reviewedSpellCandidate(uuid),true);
 assert.equal((await checkRuntimeSource({...f.doc,_source:{...f.doc._source,name:"Changed"}},uuid,f.user,"spells","spell",f.runtime)).blocking,true);
 assert.equal((await checkRuntimeSource(f.doc,uuid,{}, "spells","spell",f.runtime)).blocking,true);
 f.pack.testUserPermission=()=>false;
 assert.equal((await checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime)).blocking,true);
 f.pack.testUserPermission=()=>true;
 f.doc.testUserPermission=()=>false;
 assert.equal((await checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime)).blocking,true);
 assert.throws(()=>setNativeCatalogue({version:1,world_id:f.world_id,entries:[]},f.world_id),/operator catalogue/);
 await assert.rejects(loadNativeCatalogue("wrong-world",f.filename),/operator_identity/);
 await f.save("legacy.json",{version:1,world_id:f.world_id,revision:"label",entries:[]});
 await assert.rejects(loadNativeCatalogue(f.world_id,path.join(f.dir,"legacy.json")),/Legacy metadata-only/);
});
test("projection changes only the exact root CLI storage key; every mechanical or unknown change blocks",()=>{
 const e={exportKey:exportRaw._key,exportEffectKeys:[effectId]};
 assert.equal(rawItemDigest(liveItemProjection(raw,e)),rawItemDigest(exportRaw));
 assert.equal(rawItemDigest(liveItemProjection(exportRaw,e)),rawItemDigest(exportRaw));
 assert.throws(()=>liveItemProjection({...raw,_key:"unexpected"},e),/Unexplained/);
 assert.throws(()=>liveItemProjection(raw,{exportKey:"!items!BBBBBBBBBBBBBBBB"}),/Unexplained/);
 assert.throws(()=>liveItemProjection(exportRaw,{exportKey:null}),/Unexpected/);
 for(const modify of [
  x=>x.system.activities.abc.damage.parts[0].formula="2d4",
  x=>x.effects[0].changes[0].value="2",
  x=>x.flags.synthetic.mechanical=false,
  x=>x.system._key="unexpected nested",
  x=>x._stats={modifiedTime:1}
 ]){const x=structuredClone(raw);modify(x);assert.notEqual(rawItemDigest(liveItemProjection(x,e)),rawItemDigest(exportRaw));}
});
test("changed or missing evidence, altered installed export, changed projection and missing coverage refuse",async t=>{
 for(const target of ["book.json","capture.json","pack.json","projection.json","coverage-spells.json","native.json","synthetic-native.json"]){
   const f=await fixture(t);await fs.appendFile(path.join(f.dir,target),"tampered");
   await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/artifact_digest/);
 }
 const f=await fixture(t);await fs.rm(path.join(f.dir,"review.json"));await assert.rejects(loadNativeCatalogue(f.world_id,f.filename));
 const g=await fixture(t);delete g.operator.coverage.spells;await g.write();
 await assert.rejects(loadNativeCatalogue(g.world_id,g.filename),/coverage_status/);
});
test("a pending domain cannot authorize even a byte-identical verified offline document",async t=>{
 const f=await fixture(t);f.operator.coverage.spells={status:"pending"};await f.write();
 const cat=await loadNativeCatalogue(f.world_id,f.filename);setNativeCatalogue(cat,f.world_id,{userId:f.user.id,role:f.user.role,profileDigest:cat.profileDigest});t.after(()=>setNativeCatalogue(null,f.world_id));
 assert.equal((await checkRuntimeSource(f.doc,uuid,f.user,"imports","spell",f.runtime)).blocking,true);
 assert.equal(reviewedSpellCandidate(uuid),false);
});
test("owned spell rechecks caller and mechanical content, not source identity alone",async t=>{
 const f=await fixture(t);const cat=await loadNativeCatalogue(f.world_id,f.filename);
 const original=globalThis.game;globalThis.game=f.runtime;setNativeCatalogue(cat,f.world_id,{userId:f.user.id,role:f.user.role,profileDigest:cat.profileDigest});t.after(()=>{globalThis.game=original;setNativeCatalogue(null,f.world_id);});
 const owned={type:"spell",isOwner:true,_stats:{compendiumSource:uuid},system:structuredClone(raw.system),_source:structuredClone(raw)};
 const resolve=async()=>f.doc;
 assert.equal((await checkRuntimeOwned(owned,f.user,resolve,"spells")).blocking,false);
 owned._source.system.activities.abc.damage.parts[0].formula="9d9";
 assert.equal((await checkRuntimeOwned(owned,f.user,resolve,"spells")).blocking,true);
 owned._source=structuredClone(raw);f.doc._source.system.activities.abc.damage.parts[0].formula="2d4";
 assert.equal((await checkRuntimeOwned(owned,f.user,resolve,"spells")).blocking,true);
});

test("worker-bound identity cannot change role between admissions",async t=>{
 const f=await fixture(t);const cat=await loadNativeCatalogue(f.world_id,f.filename);
 setNativeCatalogue(cat,f.world_id,{userId:f.user.id,role:f.user.role,profileDigest:cat.profileDigest});t.after(()=>setNativeCatalogue(null,f.world_id));
 assert.equal((await checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime)).blocking,false);
 f.user.role=4;
 assert.equal((await checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime)).blocking,true);
});
test("split root/components cannot be admitted even with an otherwise valid projection",async t=>{
 const f=await fixture(t);
 f.audit.provenance.splits=[{original_uuid:uuid,status:"explicit_split_not_alias",component_uuids:["Compendium.synthetic.items.Item.BBBBBBBBBBBBBBBB","Compendium.synthetic.items.Item.CCCCCCCCCCCCCCCC"]}];
 f.operator.files.audit=await f.save("audit.json",f.audit);await f.write();
 await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/split_root/);
});
test("coverage cannot omit or silently admit an unreviewed UUID",async t=>{
 const f=await fixture(t);
 const c=JSON.parse(await fs.readFile(path.join(f.dir,"coverage-spells.json"),"utf8"));
 c.inventory=[];
 f.operator.coverage.spells.evidence=await f.save("coverage-spells.json",c);await f.write();
 await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/coverage_inventory_size/);
});

test("known effect storage locations are reconstructed without dropping any mechanics",()=>{
 const e={exportKey:exportRaw._key,exportEffectKeys:[effectId]};
 assert.deepEqual(liveItemProjection(raw,e),exportRaw);
 assert.throws(()=>liveItemProjection({...raw,effects:[{...raw.effects[0],_key:"!items.effects!BBBBBBBBBBBBBBBB."+effectId}]},e),/Unexplained/);
 assert.throws(()=>liveItemProjection({...raw,effects:[]},e),/missing effect/);
 assert.throws(()=>liveItemProjection({...raw,effects:[raw.effects[0],raw.effects[0]]},e),/identity/);
 assert.throws(()=>liveItemProjection(exportRaw,{exportKey:exportRaw._key,exportEffectKeys:[]}),/Unexplained/);
 const changed=structuredClone(raw);changed.effects[0].changes[0].value="999";
 assert.notEqual(rawItemDigest(liveItemProjection(changed,e)),rawItemDigest(exportRaw));
});
test("native defaults and dropped midi fields need an exact separate review; no blanket path exceptions",()=>{
 const server=structuredClone(exportRaw);
 server.system.activities.abc.midi={special:true};
 const native=structuredClone(raw);
 native.system.activities.abc.defaulted=false;
 const p=nativeProjection(server,native,native,native);
 assert.ok(p.differences.some(d=>d.path.endsWith("/midi")&&d.after===null));
 assert.ok(p.differences.some(d=>d.path.endsWith("/defaulted")&&d.before===null));
 const record={source:native,serialized:native,prepared:native,mechanicalEquivalenceReviewed:true,reviewer:"synthetic",reviewRef:"review",reviewedDifferences:p.differences.map(d=>({...d,reason:"synthetic only"}))};
 assert.equal(qualifyNativeProjection(server,record).nativeDigest,p.nativeDigest);
 assert.throws(()=>qualifyNativeProjection(server,{...record,reviewedDifferences:record.reviewedDifferences.slice(1)}),/review mismatch/);
 assert.throws(()=>qualifyNativeProjection(server,{...record,reviewedDifferences:record.reviewedDifferences.map(d=>({...d,reason:""}))}),/unexplained/);
});
test("authenticated raw read refuses wrong user, wrong pack, duplicate result and lost permission",async t=>{
 const f=await fixture(t);
 assert.deepEqual(await readServerItem(f.runtime,f.user,uuid),raw);
 const emit=f.runtime.socket.emit;
 for(const modify of [r=>({...r,userId:"other"}),r=>({...r,operation:{...r.operation,pack:"other.items"}}),r=>({...r,result:[...r.result,...r.result]})]){
  f.runtime.socket.emit=(event,req,ack)=>emit(event,req,r=>ack(modify(r)));
  await assert.rejects(readServerItem(f.runtime,f.user,uuid),/identity/);
 }
 f.runtime.socket.emit=(event,req,ack)=>emit(event,req,r=>{f.pack.testUserPermission=()=>false;ack(r);});
 await assert.rejects(readServerItem(f.runtime,f.user,uuid),/permission/);
});
test("server raw drift and native object drift between reads are not admitted",async t=>{
 const f=await fixture(t),cat=await loadNativeCatalogue(f.world_id,f.filename),entry=cat.entries[0];
 let calls=0;
 const read=async()=>{const out=structuredClone(raw);if(++calls===2)out.system.activities.abc.damage.parts[0].formula="9d9";return out;};
 await assert.rejects(verifyNativeObservation({runtime:f.runtime,user:f.user,uuid,doc:f.doc,entry,read}),/Concurrent/);
 calls=0;
 const nativeDrift=async()=>{if(++calls===2)f.doc._source.effects[0].changes[0].value="2";return structuredClone(raw);};
 await assert.rejects(verifyNativeObservation({runtime:f.runtime,user:f.user,uuid,doc:f.doc,entry,read:nativeDrift}),/Concurrent/);
});
test("missing independent projection or wrong boot profile cannot admit",async t=>{
 const f=await fixture(t);delete f.operator.files.nativeProjection;await f.write();
 const cat=await loadNativeCatalogue(f.world_id,f.filename);
 setNativeCatalogue(cat,f.world_id,{userId:f.user.id,role:f.user.role,profileDigest:"a".repeat(64)});
 t.after(()=>setNativeCatalogue(null,f.world_id));
 assert.equal((await checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime)).blocking,true);
});
test("completion boundary awaits proof and blocks before native write on concurrent drift",async()=>{
 let writes=0,checks=0;
 const backend=Object.fromEntries(["create","update","delete","modifyDocumentBatch"].map(k=>[k,async()=>++writes]));
 const original=backend.update;
 await withCompletionProvenance(backend,async()=>{
  const token=registerCompletionProof(async()=>{if(++checks===2)throw new Error("changed");});
  assert.equal(await backend.update(),1);assert.equal(token.verified,1);
  await assert.rejects(backend.update(),/changed/);assert.equal(writes,1);
  await assert.rejects(backend.create(),/previously refused/);assert.equal(writes,1);
  token.release();
 });
 assert.equal(backend.update,original);
 assert.throws(()=>registerCompletionProof(async()=>{}),/unavailable/);
});

 // Recompute the outer producer revision and every changed file hash, so failures
 // cannot be attributed merely to a stale digest or revision.
async function rebindPack(f,{mutateExport=()=>{},mutateReceipt=()=>{},mutateProof=()=>{}}={}){
 const data=JSON.parse(await fs.readFile(path.join(f.dir,"pack.json"),"utf8"));
 const changed=mutateExport(data)??data;
 const receipt=f.installation.packs[0],entry=f.projection.proposedCatalogue.entries[0];
 Object.assign(receipt,await f.save("pack.json",changed));
 mutateReceipt(receipt);
 entry.evidence.packDigest=receipt.sha256;
 for(const field of ["itemCount","folderCount","extractedCount"]){if(Object.hasOwn(receipt,field))entry.evidence[field]=receipt[field];else delete entry.evidence[field];}
 mutateProof(entry.evidence);
 const revision=rawItemDigest({contract:"native-catalogue-bridge-v1",installation:f.installation,entries:[entry],decisions:f.report.decisions});
 f.operator.revision=f.report.revision=f.projection.proposedCatalogue.revision=revision;
 for(const [key,data] of [["installation",f.installation],["report",f.report],["projection",f.projection]])
  f.operator.files[key]=await f.save(key+".json",data);
 delete f.operator.files.nativeProjection;
 for(const domain of domains)f.operator.coverage[domain]={status:"pending"};
 await f.write();
}
test("typed envelope rejects legacy, wrong pack/type, unknown or duplicate keys and mixed records even with rebound outer proofs",async t=>{
 for(const [mutateExport,reason] of [
  [d=>d.documents,/typed_pack_export/],
  [d=>({...d,pack:"other.items"}),/typed_pack_export/],
  [d=>({...d,schema:"other"}),/typed_pack_export/],
  [d=>({...d,documentName:"Actor"}),/typed_pack_export/],
  [d=>({...d,documents:[{...d.documents[0],_key:undefined}]}),/pack_item_key/],
  [d=>({...d,documents:[{...d.documents[0],_key:"!items!BBBBBBBBBBBBBBBB"}]}),/pack_item_key/],
  [d=>({...d,documents:[{...d.documents[0],_key:"!folders!"+id}]}),/pack_item_key/],
  [d=>({...d,documents:[{...d.documents[0],_key:"!actors!"+id}]}),/pack_item_key/],
  [d=>({...d,documents:[...d.documents,...d.documents]}),/pack_item_key/],
  [d=>({...d,documents:[{...d.documents[0],system:[]}]}),/pack_item_key/],
  [d=>({...d,folderKeys:["!items!"+id]}),/pack_folder_key/],
  [d=>({...d,folderKeys:[d.folderKeys[0]+"\n"]}),/pack_folder_key/],
  [d=>({...d,folderKeys:[...d.folderKeys,...d.folderKeys]}),/pack_folder_key/],
  [d=>({...d,folderKeys:[]}),/pack_export_count:folderCount/],
  [d=>({...d,itemCount:"1"}),/pack_export_count:itemCount/],
  [d=>({...d,extractedCount:1}),/pack_export_count:extractedCount/],
  [d=>({...d,documents:[],itemCount:0,extractedCount:1}),/pack_receipt_count:itemCount/]
 ]){
  const f=await fixture(t);await rebindPack(f,{mutateExport});
  await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),reason);
 }
});
test("independent receipt and per-entry evidence must each match every recounted field",async t=>{
 for(const key of ["itemCount","folderCount","extractedCount"]){
  for(const value of [undefined,-1,1.5,"1",999]){
   const f=await fixture(t);
   await rebindPack(f,{mutateReceipt:r=>{if(value===undefined)delete r[key];else r[key]=value;}});
   await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),new RegExp("pack_receipt_count:"+key));
  }
  const f=await fixture(t);
  await rebindPack(f,{mutateProof:p=>{p[key]=999;}});
  await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/entry_pack_export_binding/);
 }
 const f=await fixture(t);await rebindPack(f,{mutateProof:p=>{delete p.exportSchema;}});
 await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/entry_pack_export_binding/);
});
test("folder identity namespace is distinct and never produces an installed Item",async t=>{
 const f=await fixture(t);
 await rebindPack(f,{mutateExport:d=>({...d,folderKeys:["!folders!"+id]})});
 const cat=await loadNativeCatalogue(f.world_id,f.filename);
 assert.equal(cat.entries.length,1);assert.equal(cat.decisions.length,1);
 assert.equal(cat.entries[0].uuid,uuid);assert.equal(cat.entries[0].contentDigest,rawItemDigest(exportRaw));
});
test("oversized audit and pack are rejected before reading or hashing",async t=>{
 for(const target of ["audit.json","pack.json"]){
  const f=await fixture(t);
  await fs.truncate(path.join(f.dir,target),128_000_001);
  await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/artifact_size_or_permissions/);
 }
});
test("pack digest binds exact bytes, not canonical JSON equivalence",async t=>{
 const f=await fixture(t);
 await fs.appendFile(path.join(f.dir,"pack.json"),"\n");
 await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/artifact_digest/);
});

test("actual workspace #37 producer outputs interoperate, including its count/digest refusal reports",async t=>{
 const golden=JSON.parse(await fs.readFile(new URL("./fixtures/workspace-37-typed-contract.json",import.meta.url),"utf8"));
 assert.equal(golden.producer.sha,"08e974fb30ca15aa09c4c02f82ffb161d1c5d5d2");
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"synthetic-producer-contract-"));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const [name,bytes] of Object.entries(golden.files))await fs.writeFile(path.join(dir,name),bytes,{mode:0o600});
 const filename=path.join(dir,"operator.json");
 const install=async operator=>{
  await fs.writeFile(filename,JSON.stringify(operator),{mode:0o600});
  return loadNativeCatalogue(operator.world_id,filename);
 };
 const cat=await install(golden.good);
 assert.deepEqual(cat.entries.map(e=>e.uuid),[golden.expected.verified]);
 assert.equal(cat.entries[0].contentDigest,golden.expected.contentDigest);
 assert.equal(cat.entries[0].exportKey,"!items!AAAAAAAAAAAAAAAA");
 assert.deepEqual(cat.entries[0].exportEffectKeys,["EEEEEEEEEEEEEEEE"]);
 assert.equal(cat.entries[0].evidence.itemCount,2);
 assert.equal(cat.entries[0].evidence.folderCount,1);
 assert.equal(cat.entries[0].evidence.extractedCount,3);
 assert.equal(cat.entries[0].nativeProjection,null);
 assert.equal(cat.decisions.find(d=>d.uuid===golden.expected.pending).status,"pending");
 assert.equal(cat.decisions.length,2);
 for(const {code,operator} of golden.refusals){
  assert.ok(JSON.parse(golden.files[operator.files.report.file]).packIssues.some(x=>x.code===code));
  await assert.rejects(install(operator),/pack_issues/);
 }
 // Optional independent regeneration through the real converter CLI in a local
 // checkout. CI never needs credentials for the private workspace.
 const checkout=process.env.WORKSPACE_37_CHECKOUT;
 if(checkout){
  const git=spawnSync("git",["-C",checkout,"rev-parse","HEAD"],{encoding:"utf8"});
  assert.equal(git.status,0);assert.equal(git.stdout.trim(),golden.producer.sha);
  for(const [script,blob] of [["scripts/typed_item_export.mjs",golden.producer.typedBlob],["scripts/native_catalogue_bridge_core.mjs",golden.producer.coreBlob]]){
   const h=spawnSync("git",["-C",checkout,"hash-object",script],{encoding:"utf8"});
   assert.equal(h.status,0);assert.equal(h.stdout.trim(),blob);
  }
  for(const [n,operator] of [golden.good,...golden.refusals.map(x=>x.operator)].entries()){
   const out=path.join(dir,"producer-"+n);
   const p=spawnSync(process.execPath,[path.resolve(checkout,"scripts/convert_native_catalogue.mjs"),"--audit",path.join(dir,operator.files.audit.file),"--installation",path.join(dir,operator.files.installation.file),"--reviews",path.join(dir,operator.files.reviews.file),"--out",out],{encoding:"utf8"});
   assert.equal(p.status,3,p.stderr);
   assert.equal(await fs.readFile(path.join(out,"report.json"),"utf8"),golden.files[operator.files.report.file]);
   assert.equal(await fs.readFile(path.join(out,"reviewed-179.json"),"utf8"),golden.files[operator.files.projection.file]);
  }
 }
});

test("character qualification consumes the actual loaded typed operator contract and XPHB source",async t=>{
 const f=await fixture(t),cat=await loadNativeCatalogue(f.world_id,f.filename);
 const embedded={...structuredClone(raw),_id:"BBBBBBBBBBBBBBBB",_stats:{compendiumSource:uuid}};
 // Explicit embedded native spell state; leave the independently reviewed raw source fixture unchanged.
 Object.assign(embedded.system,{prepared:0,method:"spell",sourceItem:"",ability:""});
 const actor={type:"character",items:[embedded]},sources=new Map([[uuid,structuredClone(raw)]]);
 assert.equal(cat.entries[0].book,"XPHB");
 assert.equal(cat.entries[0].type,"spell");
 assert.deepEqual(qualificationSourceUuids(actor,cat),[uuid]);
 assert.deepEqual(qualificationCanonical(actor,cat,sources),documents(actor,cat,sources));
 assert.equal(documents(actor,cat,sources)[0].uuid,uuid);
 assert.throws(()=>documents(actor,{...cat,coverage:{...cat.coverage,spells:{status:"pending",uuids:[]}}},sources),/coverage/);
 assert.throws(()=>documents(actor,cat,new Map([[uuid,{...raw,name:"tampered"}]])),/digest/);
 assert.throws(()=>documents(actor,{...cat,entries:[{...cat.entries[0],nativeProjection:null}]},sources),/not verified/);
});

import {encodeNativeValue,decodeNativeValue,nativeValueDigest,NATIVE_VALUE_FORMAT} from "../native-client/native-projection-values.mjs";
import {nativeTypedProjection,nativeProjectionMatches} from "../native-client/native-projection-proof.mjs";

test("typed native snapshots preserve undefined, missing, null, negative zero and literal tag-like values",()=>{
 const value={undefinedProperty:undefined,array:[undefined,null,-0],literal:["undefined"],obj:Object.create(null)};
 Object.defineProperty(value.obj,"__proto__",{value:undefined,enumerable:true});
 const encoded=encodeNativeValue(value);
 const restored=decodeNativeValue(JSON.parse(JSON.stringify(encoded)));
 assert.ok(Object.hasOwn(restored,"undefinedProperty"));
 assert.equal(restored.undefinedProperty,undefined);
 assert.ok(Object.is(restored.array[2],-0));
 assert.equal(Object.getPrototypeOf(restored.obj),null);
 assert.ok(Object.hasOwn(restored.obj,"__proto__"));
 assert.deepEqual(restored.literal,["undefined"]);
 assert.equal(nativeValueDigest(restored),nativeValueDigest(value));
 const variants=[{}, {x:undefined},{x:null},{x:0},{x:-0},{x:"undefined"},{x:["undefined"]}];
 assert.equal(new Set(variants.map(nativeValueDigest)).size,variants.length);
});
test("unsupported native runtime objects are refused rather than flattened or silently ignored",()=>{
 const cycle={};cycle.self=cycle;
 const shared={};let accessorCalls=0;
 const getter=Object.defineProperty({},"a",{enumerable:true,get(){accessorCalls++;return 1;}});
 class Color extends Number {}
 const hidden=Object.defineProperty({},"x",{value:1});
 for(const value of [cycle,{a:shared,b:shared},getter,hidden,new Color(123),new Number(123),new Map(),new Set(),new Date(),NaN,Infinity,
  [,,],Object.assign([],{extra:1}),{[Symbol("x")]:1},{fn(){}}])
  assert.throws(()=>encodeNativeValue(value),/Unsupported/);
 assert.equal(accessorCalls,0);
 for(const malformed of [["number","01"],["undefined",null],["object",[["x",["null"]],["x",["undefined"]]]],["object",[["z",["null"]],["a",["null"]]]],["Color",1]])
  assert.throws(()=>decodeNativeValue(malformed),/Unsupported/);
});
test("v2 typed projections require all exact reviewed differences and preserve identity across native activity arrays",()=>{
 const source=structuredClone(raw);
 source.system.activities.abc.optional=undefined;
 const serialized=structuredClone(source);
 const prepared=structuredClone(serialized);
 prepared.system.activities=[{_id:"abc",...prepared.system.activities.abc}];
 const p=nativeTypedProjection(exportRaw,source,serialized,prepared);
 assert.ok(p.differences.some(d=>d.path.endsWith("/optional")&&d.before===null&&typeof d.after==="string"));
 assert.ok(p.differences.some(d=>d.view==="prepared"&&d.path==="/system/activities"));
 const record={valueFormat:p.valueFormat,snapshots:p.snapshots,mechanicalEquivalenceReviewed:true,reviewer:"synthetic",reviewRef:"synthetic",reviewedDifferences:p.differences.map(d=>({...d,reason:"synthetic test only"}))};
 assert.throws(()=>qualifyNativeProjection(exportRaw,record),/evidence missing/);
 const proof=qualifyNativeProjection(exportRaw,record,{typed:true});
 assert.equal(proof.valueFormat,NATIVE_VALUE_FORMAT);
 const doc={_source:source,toObject:fromSource=>fromSource===false?prepared:serialized};
 assert.equal(nativeProjectionMatches(raw,doc,proof),true);
 assert.equal(nativeProjectionMatches(raw,doc,{...proof,valueFormat:"unknown"}),false);
 assert.throws(()=>qualifyNativeProjection(exportRaw,{...record,reviewedDifferences:record.reviewedDifferences.slice(1)},{typed:true}),/review mismatch/);
 delete source.system.activities.abc.optional;
 assert.equal(nativeProjectionMatches(raw,doc,proof),false);
 prepared.system.activities[0]._id="different";
 assert.throws(()=>nativeTypedProjection(raw,source,serialized,prepared),/identity changed/);
 prepared.system.activities[0]._id="abc";
 serialized.system.activities.abc._id="conflict";
 assert.throws(()=>nativeTypedProjection(raw,source,serialized,prepared),/Conflicting activity identity/);
});
test("operator manifest v2 binds typed snapshots and review while refusing version mixing and live drift",async t=>{
 const f=await fixture(t);
 const manifest=JSON.parse(await fs.readFile(path.join(f.dir,"native.json"),"utf8"));
 const old=manifest.entries[0];
 f.doc._source.system.activities.abc.optional=undefined;
 const p=nativeTypedProjection(exportRaw,f.doc._source,f.doc.toObject(),f.doc.toObject(false));
 const {source,serialized,prepared,...rest}=old;
 manifest.entries[0]={...rest,valueFormat:p.valueFormat,snapshots:p.snapshots,
  reviewedDifferences:p.differences.map(d=>({...d,reason:"synthetic only"}))};
 const save=async()=>{f.operator.files.nativeProjection=await f.save("native.json",manifest);await f.write();};
 await save();
 await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/evidence missing/);
 manifest.schema="native-mechanical-projection-v2";
 await save();
 const cat=await loadNativeCatalogue(f.world_id,f.filename);
 assert.equal(cat.entries[0].nativeProjection.valueFormat,NATIVE_VALUE_FORMAT);
 // Synthetic transport should send the unchanged raw server document, not the native view.
 await verifyNativeObservation({runtime:f.runtime,user:f.user,uuid,doc:f.doc,entry:cat.entries[0],read:async()=>structuredClone(raw)});
 f.doc._source.system.activities.abc.optional=null;
 await assert.rejects(verifyNativeObservation({runtime:f.runtime,user:f.user,uuid,doc:f.doc,entry:cat.entries[0],read:async()=>structuredClone(raw)}),/Native projection unqualified/);
 manifest.entries[0].snapshots.source=["object",[["bad",["unknown"]]]];
 await save();
 await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/Unsupported/);
});

import {captureNativeProjectionEvidence} from "../native-client/native-projection-proof.mjs";
test("operator capture reports typed failures and identity differences without creating a review",()=>{
 const source=structuredClone(raw),serialized=structuredClone(raw),prepared=structuredClone(raw);
 source.system.activities.abc.optional=undefined;
 serialized.system.activities.abc.optional=undefined;
 prepared.effects[0].tint=new Number(0x123456);
 const blocked=captureNativeProjectionEvidence(raw,source,serialized,prepared);
 assert.equal(blocked.status,"blocked");
 assert.equal(blocked.runtimeAdmission,false);
 assert.deepEqual(blocked.issues,[{view:"prepared",reason:"non_plain_prototype",path:"/effects/0/tint"}]);
 delete prepared.effects[0].tint;
 prepared.system.activities={changed:{type:"damage"}};
 const identity=captureNativeProjectionEvidence(raw,source,serialized,prepared);
 assert.deepEqual(identity.issues,[{view:"prepared",reason:"mechanics_identity_changed",category:"activities",missing:["abc"],added:["changed"]}]);
 prepared.system.activities=structuredClone(raw.system.activities);
 const pending=captureNativeProjectionEvidence(raw,source,serialized,prepared);
 assert.equal(pending.status,"pending_independent_review");
 assert.equal(pending.mechanicalEquivalenceReviewed,false);
 assert.equal(pending.runtimeAdmission,false);
 assert.ok(pending.snapshots.source);
 assert.throws(()=>qualifyNativeProjection(raw,pending,{typed:true}),/evidence missing/);
});

import {AdvancementSession} from "../native-client/advancement-driver.mjs";
import {checkOwnedSpellMechanics} from "../native-client/source-policy.mjs";
test("unsupported native clone snapshot fails closed in the synchronous completion hook",async()=>{
 const item={id:"synthetic",_source:{unexpected:new Number(1)}};
 const actor={items:[],canUserModify:()=>true};
 const original=globalThis.game;
 globalThis.game={user:{id:"synthetic"}};
 try{
  const session=new AdvancementSession({actor,commit:true});
  assert.equal(session.onPreComplete({actor,clone:{items:[item]}},{}),false);
  assert.deepEqual(await session.done,{status:"invalid_decision",errors:["native_completion_snapshot_unsupported"]});
  assert.equal(session.failed,true);
  assert.equal(session.completionProof,undefined);
 }finally{globalThis.game=original;}
});
test("owned spell v2 comparison preserves undefined and still rejects unsupported mechanics",()=>{
 const a=structuredClone(raw),b=structuredClone(raw);
 a.system.activities.abc.optional=undefined;b.system.activities.abc.optional=undefined;
 const item={_source:a},source={_source:b};
 assert.equal(checkOwnedSpellMechanics(item,source),false);
 assert.equal(checkOwnedSpellMechanics(item,source,{typed:true}),true);
 delete a.system.activities.abc.optional;
 assert.equal(checkOwnedSpellMechanics(item,source,{typed:true}),false);
 a.system.activities.abc.optional=undefined;
 a.effects[0].tint=new Number(0x123456);
 assert.equal(checkOwnedSpellMechanics(item,source,{typed:true}),false);
});

import {captureProjection,validateCaptureRequest} from "../native-client/projection-capture.mjs";
test("private capture accepts only exact operator-selected UUID and refuses production or mutation request",()=>{
 const connection={qualification:{},projectionCapture:true,observeCompletion:true,role:4,catalogue:null,captureUuids:[uuid]};
 const request={kind:"projection_capture",uuid,contentDigest:rawItemDigest(exportRaw),exportKey:exportRaw._key,exportEffectKeys:[effectId]};
 assert.doesNotThrow(()=>validateCaptureRequest(request,connection));
 for(const invalid of [{qualification:null},{projectionCapture:false},{observeCompletion:false},{role:1},{catalogue:{}},{captureUuids:[]},{captureUuids:[uuid,uuid]}])
  assert.throws(()=>validateCaptureRequest(request,{...connection,...invalid}),/refused/);
 for(const invalid of [{kind:"build"},{uuid:"Compendium.synthetic.items.Item.BBBBBBBBBBBBBBBB"},{apply:true},{contentDigest:"bad"},{exportKey:"bad"},{exportEffectKeys:[effectId,effectId]}])
  assert.throws(()=>validateCaptureRequest({...request,...invalid},connection),/refused/);
});
test("private capture brackets exact native views with two caller raw reads and refuses drift",async t=>{
 const f=await fixture(t);
 f.user.role=4;
 const connection={qualification:{},projectionCapture:true,observeCompletion:true,role:4,catalogue:null,captureUuids:[uuid],userId:f.user.id,worldId:f.world_id};
 const request={kind:"projection_capture",uuid,contentDigest:rawItemDigest(exportRaw),exportKey:exportRaw._key,exportEffectKeys:[effectId]};
 const boot={loaded:[],skipped:[]};
 f.doc._source.system.activities.abc.optional=undefined;
 let calls=0;
 const options={request,connection,runtime:f.runtime,boot,read:async()=>{calls++;return structuredClone(raw);},resolve:async()=>f.doc};
 const capture=await captureProjection(options);
 assert.equal(calls,2);
 assert.equal(capture.runtimeAdmission,false);
 assert.equal(capture.capture.status,"pending_independent_review");
 assert.equal(capture.capture.mechanicalEquivalenceReviewed,false);
 calls=0;
 await assert.rejects(captureProjection({...options,read:async()=>{
  if(++calls===2)f.doc._source.system.activities.abc.optional=null;
  return structuredClone(raw);
 }}),/native evidence changed/);
 await assert.rejects(captureProjection({...options,resolve:async()=>({...f.doc,uuid:"wrong"})}),/exact document unavailable/);
 f.doc._source.effects[0].tint=new Number(1);
 const blocked=await captureProjection(options);
 assert.equal(blocked.capture.status,"blocked");
 assert.equal(blocked.observationScope,"diagnostic_only");
 await assert.rejects(captureProjection({...options,request:{...request,contentDigest:"a".repeat(64)}}),/raw export mismatch/);
});

import {observeNativeTint} from "../native-client/projection-color-diagnostic.mjs";
test("diagnostic native Color observation keeps exact numeric value without relaxing admission",()=>{
 class Color extends Number {
  valueOf(){throw Error("must not invoke user method");}
  toJSON(){throw Error("must not serialize native object");}
 }
 const context={Color,foundryVersion:"14.371",systemVersion:"6.1.0"};
 const a=structuredClone(raw),b=structuredClone(raw),c=structuredClone(raw);
 c.effects[0].tint=new Color(0x123456);
 const report=captureNativeProjectionEvidence(raw,a,b,c,{colorContext:context});
 assert.equal(report.status,"blocked");
 assert.equal(report.runtimeAdmission,false);
 assert.equal(report.colorObservations.length,1);
 assert.equal(report.colorObservations[0].rgb24,0x123456);
 assert.equal(report.colorObservations[0].view,"prepared");
 assert.ok(report.partialSnapshots.source);
 assert.ok(report.partialSnapshots.serialized);
 assert.equal(Object.hasOwn(report.partialSnapshots,"prepared"),false);
 assert.throws(()=>qualifyNativeProjection(raw,report,{typed:true}),/Unsupported|evidence missing/);
 assert.throws(()=>encodeNativeValue(c),/Unsupported/);
 c.effects[0].tint=new Color(0);
 assert.equal(observeNativeTint(c,"/effects/0/tint",context).rgb24,0);
 for(const value of [new Number(1),new (class extends Color{})(1),new Color(-1),new Color(-0),new Color(0x1000000),new Color(1.5),Object.assign(new Color(1),{extra:1}),Object.create(Color.prototype)]) {
  c.effects[0].tint=value;
  assert.equal(observeNativeTint(c,"/effects/0/tint",context),null);
 }
 c.effects[0].tint=new Color(1);
 assert.equal(observeNativeTint(c,"/effects/0/tint",{...context,foundryVersion:"14.372"}),null);
 assert.equal(observeNativeTint(c,"/effects/0/tint",{...context,systemVersion:"6.2.0"}),null);
 assert.equal(observeNativeTint(c,"/effects/0/tint",{...context,Color:undefined}),null);
 let called=false;
 Object.defineProperty(c.effects[0],"tint",{get(){called=true;return new Color(1);}});
 assert.equal(observeNativeTint(c,"/effects/0/tint",context),null);
 assert.equal(called,false);
});
test("blocked projection preserves supported view drift instead of comparing only failure categories",()=>{
 const a=structuredClone(raw),b=structuredClone(raw),c=structuredClone(raw);
 c.effects[0].tint=new Number(1);
 const first=captureNativeProjectionEvidence(raw,a,b,c);
 a.system.activities.abc.optional=undefined;
 const second=captureNativeProjectionEvidence(raw,a,b,c);
 assert.deepEqual(first.issues,second.issues);
 assert.notEqual(rawItemDigest(first),rawItemDigest(second));
 assert.equal(second.runtimeAdmission,false);
});

import {validateSourceMode,runtimeSpellCandidate,spellCatalogueRequired} from "../native-client/source-policy.mjs";
test("ordinary native mode accepts only exact visible non-spell 2024 sources without claiming certification",async t=>{
 const user={id:"u",role:1},pack={documentName:"Item",testUserPermission:()=>true};
 const runtime={user,world:{id:"world"},packs:new Map([["synthetic.items",pack]])};
 const identity={userId:"u",role:1,worldId:"world",profileDigest:"a".repeat(64)};
 const doc={uuid,pack:"synthetic.items",type:"class",system:{identifier:"synthetic"},
  _source:{_id:id,type:"class",system:{source:{rules:"2024"}}},testUserPermission:()=>true};
 attachSyntheticSocket(runtime,[doc]);
 t.after(()=>setNativeCatalogue(null,"world"));
 setNativeCatalogue(null,"world",identity);
 assert.equal((await checkRuntimeSource(doc,uuid,user,"sources","class",runtime)).blocking,true);
 setNativeCatalogue(null,"world",identity,"native-declared");
 for(const domain of ["sources","grants","equipment","imports"]){
  const result=await checkRuntimeSource(doc,uuid,user,domain,"class",runtime);
  assert.equal(result.blocking,false);
  assert.equal(result.runtimeAdmission,false);
  assert.equal(result.certified,false);
 }
 for(const changed of [
  {...doc,uuid:"wrong"},{...doc,pack:"other.items"},{...doc,testUserPermission:()=>false},
  {...doc,_source:{system:{source:{rules:"2014"}}}},{...doc,_source:{system:{source:{}}}},
  {...doc,type:"spell"}
 ])assert.equal((await checkRuntimeSource(changed,uuid,user,"sources","class",runtime)).blocking,true);
 for(const domain of ["spells","unknown"])
  assert.equal((await checkRuntimeSource(doc,uuid,user,domain,"class",runtime)).blocking,true);
 assert.equal((await checkRuntimeSource({...doc,type:"spell"},uuid,user,"grants","spell",runtime)).blocking,true);
 assert.equal((await checkRuntimeSource(doc,uuid,user,"sources","race",runtime)).blocking,true);
 assert.equal((await checkRuntimeSource(doc,uuid,{...user},"sources","class",runtime)).blocking,true);
 pack.testUserPermission=()=>false;
 assert.equal((await checkRuntimeSource(doc,uuid,user,"sources","class",runtime)).blocking,true);
 pack.testUserPermission=()=>true;
 runtime.world.id="other";
 assert.equal((await checkRuntimeSource(doc,uuid,user,"sources","class",runtime)).blocking,true);
 runtime.world.id="world";user.role=4;
 assert.equal((await checkRuntimeSource(doc,uuid,user,"sources","class",runtime)).blocking,true);
 user.role=1;
 const owned={type:"class",isOwner:true,_stats:{compendiumSource:uuid},system:{identifier:"synthetic"}};
 const saved=globalThis.game;globalThis.game=runtime;
 try{
  assert.equal((await checkRuntimeOwned(owned,user,async()=>doc)).blocking,false);
  assert.equal((await checkRuntimeOwned({...owned,isOwner:false},user,async()=>doc)).blocking,true);
  assert.equal((await checkRuntimeOwned({...owned,_stats:{}},user,async()=>doc)).blocking,true);
  assert.equal((await checkRuntimeOwned({...owned,system:{identifier:"other"}},user,async()=>doc)).blocking,true);
 }finally{globalThis.game=saved;}
 assert.throws(()=>validateSourceMode("anything"),/Invalid/);
 assert.throws(()=>setNativeCatalogue(null,"world",identity,"anything"),/Invalid/);
 assert.equal((await checkRuntimeSource(doc,uuid,user,"sources","class",runtime)).blocking,true);
});

test("declared spells use the exact installed source, not a catalogue or an inferred book",async t=>{
 const user={id:"u",role:1},pack={documentName:"Item",testUserPermission:()=>true};
 const runtime={user,world:{id:"world"},packs:new Map([["synthetic.items",pack]])};
 const identity={userId:"u",role:1,worldId:"world",profileDigest:"a".repeat(64)};
 const doc={uuid,pack:"synthetic.items",id,type:"spell",system:{identifier:"synthetic",level:1},
  _source:{_id:id,type:"spell",system:{source:{rules:"2024",book:"XPHB"},identifier:"synthetic",level:1}},testUserPermission:()=>true};
 const server=attachSyntheticSocket(runtime,[doc]);
 const original=globalThis.game;globalThis.game=runtime;
 t.after(()=>{globalThis.game=original;setNativeCatalogue(null,"world");});
 const check=(d=doc,domain="spells",type="spell")=>checkRuntimeSource(d,uuid,user,domain,type,runtime);
 setNativeCatalogue(null,"world",identity);
 assert.equal(spellCatalogueRequired(),true);assert.equal(runtimeSpellCandidate(uuid),false);
 assert.equal((await check()).blocking,true);
 setNativeCatalogue(null,"world",identity,"native-declared");
 assert.equal(spellCatalogueRequired(),false);assert.equal(runtimeSpellCandidate(uuid),true);
 assert.equal(runtimeSpellCandidate("Actor.x.Item.y"),false);
 for(const book of ["XPHB","FRHoF","AU","EFA"]){
  const d={...doc,_source:{...doc._source,system:{...doc._source.system,source:{rules:"2024",book}}}};
  server.set(uuid,structuredClone(d._source));
  for(const domain of ["sources","grants","equipment","imports","spells"]){
   const evidence=await check(d,domain);
   assert.equal(evidence.blocking,false);assert.equal(evidence.declaredBook,book);
   assert.equal(evidence.certified,false);assert.equal(evidence.runtimeAdmission,false);
  }
 }
 server.set(uuid,structuredClone(doc._source));
 for(const book of ["FRAiF","WoW","SRD 5.2","unknown",""]){
  const d={...doc,_source:{...doc._source,system:{...doc._source.system,source:{rules:"2024",book}}}};
  assert.equal((await check(d)).blocking,true);
 }
 for(const d of [
  {...doc,flags:{plutonium:{source:"FRAiF"}}},
  {...doc,_source:{...doc._source,flags:{plutonium:{source:"AU"}}}},
  {...doc,system:{...doc.system,source:{rules:"2014"}}},
  {...doc,uuid:"wrong"},{...doc,id:"BBBBBBBBBBBBBBBB"},{...doc,testUserPermission:()=>false},
  {...doc,pack:"other.items"}
 ])assert.equal((await check(d)).blocking,true);
 pack.testUserPermission=()=>false;assert.equal((await check()).blocking,true);
 pack.testUserPermission=()=>true;
 runtime.world.id="wrong";assert.equal((await check()).blocking,true);runtime.world.id="world";
 assert.equal((await check(doc,"spells","feat")).blocking,true);
 const owned={type:"spell",isOwner:true,_stats:{compendiumSource:uuid},system:doc.system,_source:structuredClone(doc._source)};
 assert.equal((await checkRuntimeOwned(owned,user,async()=>doc,"spells")).blocking,false);
 owned._source.system.level=2;
 assert.equal((await checkRuntimeOwned(owned,user,async()=>doc,"spells")).blocking,true);
 setNativeCatalogue(null,"world",identity,"certified");
 assert.equal((await check()).blocking,true,"no automatic fallback after certified refusal");
});

test("declared native registry discovery is exact, permission-scoped, and independent of indexes",async t=>{
 const user={id:"u",role:1},pack={documentName:"Item",testUserPermission:()=>true,getIndex:()=>{throw Error("no index required");}};
 const hidden={documentName:"Item",testUserPermission:()=>false,getIndex:()=>{throw Error("private index");}};
 const runtime={user,world:{id:"world"},packs:new Map([["synthetic.items",pack],["hidden.items",hidden]])};
 const identity={userId:"u",role:1,worldId:"world",profileDigest:"a".repeat(64)};
 setNativeCatalogue(null,"world",identity,"native-declared");t.after(()=>setNativeCatalogue(null,"world"));
 const {collectSpellSourceOptions,spellDiscoveryIssues,exactSpellDecision}=await import("../native-client/spellbook.mjs");
 const make=(key,identifier,book,pack="synthetic.items")=>{
  const id=key.repeat(16);
  return {uuid:"Compendium."+pack+".Item."+id,pack,id,type:"spell",system:{identifier,level:1},
   _source:{_id:id,type:"spell",system:{source:{rules:"2024",book},identifier,level:1}},testUserPermission:()=>true};
 };
 const a=make("A","allowed","XPHB"), b=make("B","blocked","FRAiF"), duplicate=make("C","allowed","AU"),
  unknown=make("D","allowed","unrecognized"), privateDoc=make("E","allowed","XPHB","hidden.items");
 const rows=new Map([a,b,duplicate,unknown,privateDoc].map(d=>[d.uuid,d]));
 const resolve=async uuid=>{if(uuid===privateDoc.uuid)throw Error("must not resolve private pack");return rows.get(uuid);};
 const check=(docs,ids)=>collectSpellSourceOptions({uuids:new Set(docs.map(d=>d.uuid)),identifiers:new Set(ids)},{runtime,resolve,resolveIndex:()=>{throw Error("index unavailable");}});
 let result=await check([a,b,privateDoc],["allowed","blocked"]);
 assert.equal(result.candidates.get("allowed").uuid,a.uuid);assert.equal(result.candidates.has("blocked"),false);
 assert.equal(result.unlinked,0);assert.equal(result.unresolved,0);assert.equal(result.disagreement,0);
 result=await check([a,duplicate],["allowed"]);
 assert.equal(result.ambiguous.has("allowed"),true);assert.equal(result.candidates.has("allowed"),false);
 result=await check([a,unknown],["allowed"]);assert.equal(result.unresolved,1);assert.equal(result.candidates.has("allowed"),false);
 result=await check([a],["wrong"]);assert.equal(result.disagreement,1);
 result=await check([a],["allowed","missing"]);assert.equal(result.unlinked,1);
 const high=make("F","high","unknown");high.system.level=9;high._source.system.level=9;rows.set(high.uuid,high);
 const highDuplicate1=make("G","high-duplicate","XPHB"),highDuplicate2=make("H","high-duplicate","AU");
 highDuplicate1.system.level=9;highDuplicate1._source.system.level=9;highDuplicate2.system.level=9;highDuplicate2._source.system.level=9;
 rows.set(highDuplicate1.uuid,highDuplicate1);rows.set(highDuplicate2.uuid,highDuplicate2);
 result=await check([a,high,highDuplicate1,highDuplicate2],["allowed","high","high-duplicate"]);
 assert.equal(result.candidates.get("allowed").uuid,a.uuid);
 assert.equal(spellDiscoveryIssues(result,{maxLevel:1}).blocking,false);
 assert.equal(spellDiscoveryIssues(result,{exhaustive:true,maxLevel:1}).blocking,false);
 assert.equal(spellDiscoveryIssues(result,{exhaustive:true,maxLevel:9}).blocking,true);
 high._source.system.level=1;
 const inconsistent=await check([a,high],["allowed","high"]);
 assert.equal(inconsistent.disagreement,1);
 assert.equal(spellDiscoveryIssues(inconsistent,{exhaustive:true,maxLevel:1}).blocking,true);
 high._source.system.level=9;
 const contradictory=make("I","allowed","AU");rows.set(contradictory.uuid,contradictory);
 contradictory._source.system.identifier="high";
 const independent=make("J","independent","EFA");rows.set(independent.uuid,independent);
 const contradicted=await check([a,contradictory,independent],["allowed","high","independent"]);
 assert.equal(contradicted.candidates.has("allowed"),false);
 assert.equal(contradicted.candidates.has("high"),false);
 assert.equal(contradicted.candidates.get("independent").uuid,independent.uuid);
 assert.equal(spellDiscoveryIssues(contradicted,{maxLevel:1}).blocking,false);
 assert.equal(spellDiscoveryIssues(contradicted,{exhaustive:true,maxLevel:1}).blocking,true);
 const plan={incomplete:[],required:[],errors:[]};
 const options=[...result.candidates.values()].map(d=>({identifier:d.system.identifier,uuid:d.uuid}));
 assert.deepEqual(exactSpellDecision(plan,{key:"wizard",count:1,options},["allowed"]),options);
 assert.equal(exactSpellDecision(plan,{key:"wizard",count:1,options},["high"]),null);
 assert.equal(exactSpellDecision(plan,{key:"wizard",count:2,options},["allowed"]),null);
 assert.equal(plan.incomplete.at(-1).required,2);
 rows.delete(high.uuid);
 result=await check([a,high],["allowed","high"]);
 assert.equal(spellDiscoveryIssues(result,{maxLevel:1}).blocking,false);
 assert.equal(spellDiscoveryIssues(result,{exhaustive:true,maxLevel:1}).blocking,true);
 assert.equal(spellDiscoveryIssues({...result,certified:true},{maxLevel:1}).blocking,true);
 rows.set(a.uuid,duplicate);result=await check([a],["allowed"]);assert.equal(result.unresolved,1);assert.equal(result.candidates.size,0);
});

test("declared use observes a fresh authenticated raw source and refuses identity, metadata or ownership drift",async t=>{
 const user={id:"u",role:1},pack={documentName:"Item",testUserPermission:()=>true};
 const runtime={user,world:{id:"world"},packs:new Map([["synthetic.items",pack]])};
 const identity={userId:"u",role:1,worldId:"world",profileDigest:"a".repeat(64)};
 const doc={uuid,pack:"synthetic.items",id,type:"spell",system:{identifier:"synthetic",level:1},
  _source:{_id:id,type:"spell",_stats:{modifiedTime:1},system:{source:{rules:"2024",book:"XPHB"},identifier:"synthetic",level:1}},testUserPermission:()=>true};
 const original=globalThis.game;globalThis.game=runtime;
 t.after(()=>{globalThis.game=original;setNativeCatalogue(null,"world");});
 const server=attachSyntheticSocket(runtime,[doc]), socket=runtime.socket, emit=socket.emit;
 let reads=0;
 socket.emit=function(...args){reads++;return emit.apply(this,args);};
 setNativeCatalogue(null,"world",identity,"native-declared");
 const {checkSpellDiscovery}=await import("../native-client/source-policy.mjs");
 const check=()=>checkRuntimeSource(doc,uuid,user,"spells","spell",runtime);
 assert.equal((await checkSpellDiscovery(doc,uuid,user,runtime)).scope,"candidate_discovery_only");
 assert.equal(reads,0);
 assert.equal((await check()).scope,"caller_raw_identity_and_declared_metadata_observed_not_cas");
 assert.equal(reads,1);
 for(const modify of [
  x=>x.system.source.rules="2014",x=>x.system.source.book="EFA",x=>x.system.source.book="WoW",
  x=>x.system.level=2,x=>x.type="feat",x=>x._stats.modifiedTime=2,x=>x.system.identifier="other"
 ]){
  const raw=structuredClone(doc._source);modify(raw);server.set(uuid,raw);
  assert.equal((await check()).blocking,true);
 }
 server.delete(uuid);assert.equal((await check()).blocking,true);server.set(uuid,structuredClone(doc._source));
 socket.emit=function(event,request,ack){return emit.call(this,event,request,response=>{pack.testUserPermission=()=>false;ack(response);});};
 assert.equal((await check()).blocking,true);pack.testUserPermission=()=>true;
 socket.emit=function(event,request,ack){return emit.call(this,event,request,response=>{doc.testUserPermission=()=>false;ack(response);});};
 assert.equal((await check()).blocking,true);doc.testUserPermission=()=>true;
 socket.emit=emit;
 const owned={type:"spell",isOwner:true,_stats:{compendiumSource:uuid},system:doc.system,_source:structuredClone(doc._source)};
 assert.equal((await checkRuntimeOwned(owned,user,async()=>doc,"spells")).blocking,false);
 assert.equal((await checkRuntimeOwned(owned,user,async()=>{owned.isOwner=false;return doc;},"spells")).blocking,true);
 owned.isOwner=true;
 assert.equal((await checkRuntimeOwned(owned,user,async()=>{owned._stats.compendiumSource="Compendium.synthetic.items.Item.BBBBBBBBBBBBBBBB";return doc;},"spells")).blocking,true);
 owned._stats.compendiumSource=uuid;
 socket.emit=function(event,request,ack){return emit.call(this,event,request,response=>{owned.isOwner=false;ack(response);});};
 assert.equal((await checkRuntimeOwned(owned,user,async()=>doc,"spells")).blocking,true);
 owned.isOwner=true;socket.emit=emit;
 setNativeCatalogue(null,"world",identity,"certified");
 assert.equal((await check()).blocking,true);
});

test("declared import and scroll adapters enforce spell-only books before native conversion",async t=>{
 const user={id:"u",role:4},pack={documentName:"Item",testUserPermission:()=>true};
 const runtime={user,world:{id:"world"},packs:new Map([["synthetic.items",pack]])};
 const identity={userId:"u",role:4,worldId:"world",profileDigest:"a".repeat(64)};
 const make=(key,type,book)=>{
  const id=key.repeat(16);
  return {uuid:"Compendium.synthetic.items.Item."+id,pack:"synthetic.items",id,type,documentName:"Item",
   system:{identifier:key,level:1},_source:{_id:id,type,system:{source:{rules:"2024",book},identifier:key,level:1}},
   testUserPermission:()=>true};
 };
 const docs=[make("A","spell","XPHB"),make("B","spell","FRAiF"),make("C","spell","WoW"),
  make("D","weapon","WoW"),make("E","equipment","FRAiF"),make("F","feat","other non-spell source")];
 const template=make("G","consumable","WoW");
 template.system={identifier:"spell-scroll",source:{rules:"2024"},type:{value:"scroll"},quantity:1,activities:new Map()};
 template._source.system={identifier:"spell-scroll",source:{rules:"2024",book:"WoW"},type:{value:"scroll"},
   quantity:1,uses:{max:"1",spent:0,recovery:[],autoDestroy:true},activities:{}};
 template._source.flags={dnd5e:{spellLevel:{base:1,value:1}}};
 template.flags=structuredClone(template._source.flags);
 runtime.system={version:"6.1.0"};
 const byUuid=new Map([...docs,template].map(d=>[d.uuid,d]));
 attachSyntheticSocket(runtime,[...docs,template]);
 setNativeCatalogue(null,"world",identity,"native-declared");t.after(()=>setNativeCatalogue(null,"world"));
 const {nativeSourcePolicyMetadata}=await import("../native-client/source-policy.mjs");
 assert.deepEqual(nativeSourcePolicyMetadata(),{mode:"native-declared",spell_policy:"native-declared",
  spell_books:["XPHB","FRHoF","AU","EFA"],spell_certification:"not_claimed",non_spell_certification:"not_claimed",
  scope:"server_policy_configuration_not_operation_certification"});
 const {prepareNativeItem,prepareNativeScroll}=await import("../native-client/document-imports.mjs");
 let converted=0,scrolls=0;
 runtime.items={fromCompendium:item=>{converted++;return {type:item.type};}};
 const env={runtime,resolve:async uuid=>byUuid.get(uuid),config:{DND5E:{spellScrollIds:{1:template.uuid}},
  Item:{documentClass:{createScrollFromCompendiumSpell:async()=>{
    scrolls++;const castId="H".repeat(16);
    const activity={_id:castId,type:"cast",spell:{uuid:docs[0].uuid,level:1,challenge:{override:true}},
      consumption:{targets:[{type:"itemUses",value:"1"}]}};
    const raw={type:"consumable",_stats:{compendiumSource:template.uuid},flags:{dnd5e:{spellLevel:{base:1,value:1}}},
      system:{identifier:"spell-scroll",type:{value:"scroll"},source:{rules:"2024"},quantity:1,
        uses:structuredClone(template._source.system.uses),activities:{[castId]:activity}}};
    return {type:raw.type,_stats:raw._stats,flags:raw.flags,system:{...raw.system,activities:new Map([[castId,{...activity,id:castId}]])},
      toObject:()=>raw};
 }}}}};
 for(const d of [docs[0],...docs.slice(3)])assert.equal((await prepareNativeItem({sourceUuid:d.uuid},env)).type,d.type);
 for(const d of docs.slice(1,3)){
  await assert.rejects(prepareNativeItem({sourceUuid:d.uuid},env),/spell_book_not_allowed/);
  await assert.rejects(prepareNativeScroll({spellUuid:d.uuid},env),/spell_book_not_allowed/);
 }
 assert.equal(converted,4);assert.equal(scrolls,0);
 assert.equal((await prepareNativeScroll({spellUuid:docs[0].uuid},env)).type,"consumable");assert.equal(scrolls,1);
 setNativeCatalogue(null,"world",identity,"certified");
 assert.equal(nativeSourcePolicyMetadata().spell_certification,"required");
 await assert.rejects(prepareNativeItem({sourceUuid:docs[0].uuid},env),/operator_catalogue_context_unverified/);
 assert.equal(converted,4);
});

import {prepareCompletionItemChecks} from "../native-client/completion-item-integrity.mjs";
function completionFixture(){
 const user={id:"synthetic",role:1};
 const embedded=(id,level,ref)=>({
  id,type:"class",_stats:ref?{compendiumSource:ref}:{},
  _source:{unserializable:new Number(1)},
  serialized:{_id:id,type:"class",system:{levels:level}},
  toObject(){return structuredClone(this.serialized);}
 });
 const old=embedded("old",1,null),unchanged=embedded("old",1,null),created=embedded("new",1,uuid);
 const actor={items:[old]},clone={items:[unchanged,created]};
 const changes={toCreate:[created.toObject()],toUpdate:[unchanged.toObject()],toDelete:[]};
 const doc={uuid,type:"class",testUserPermission:()=>true};
 let reads=0;
 const options={actor,clone,changes,ordinary:true,user,currentUser:()=>user,visiblePack:()=>true,
  resolve:async ref=>{assert.equal(ref,uuid);return doc;},
  check:async()=>{reads++;return {blocking:false};}};
 return {options,actor,clone,changes,doc,created,unchanged,reads:()=>reads};
}
test("ordinary completion uses exact native serialized change set, and resolves changed sources asynchronously",async()=>{
 const f=completionFixture();
 const verify=prepareCompletionItemChecks(f.options);
 assert.equal(f.reads(),0);
 await verify();
 assert.equal(f.reads(),1);
 assert.throws(()=>prepareCompletionItemChecks({...f.options,ordinary:false}),/Unsupported native projection/);
});
test("ordinary completion rejects mismatched payload, duplicate IDs and omitted deletes before source reads",()=>{
 for(const change of [
  f=>f.changes.toCreate[0].system.levels=2,
  f=>f.changes.toCreate.push(f.created.toObject()),
  f=>f.changes.toUpdate=[],
  f=>f.changes.toDelete=["old"],
  f=>f.actor.items.push({id:"gone",toObject:()=>({_id:"gone"})})
 ]){
  const f=completionFixture();change(f);
  assert.throws(()=>prepareCompletionItemChecks(f.options),/Native completion/);
  assert.equal(f.reads(),0);
 }
});
test("completion rejects clone and permission drift across awaited source checks",async()=>{
 for(const change of [
  f=>f.created.serialized.system.levels=2,
  f=>f.unchanged.serialized.system.levels=2,
  f=>f.clone.items.push({id:"extra"}),
  f=>f.doc.testUserPermission=()=>false,
  f=>f.options.user.role=4,
  f=>f.created._stats.compendiumSource="other",
  f=>f.options.currentUser=()=>({id:"other"})
 ]){
  const f=completionFixture();
  let active=true;
  const verify=prepareCompletionItemChecks({...f.options,canContinue:()=>active,check:async()=>{
   change(f);
   if(f.options.currentUser().id==="other")active=false;
   return {blocking:false};
  }});
  await assert.rejects(verify(),/Native completion/);
 }
 const f=completionFixture();
 const verify=prepareCompletionItemChecks({...f.options,resolve:async()=>({...f.doc,uuid:"other"})});
 await assert.rejects(verify(),/exact document unavailable/);
});
test("first native database boundary refuses change-set drift during source reads",async()=>{
 const f=completionFixture();
 let writes=0;
 const backend=Object.fromEntries(["create","update","delete","modifyDocumentBatch"].map(k=>[k,async()=>++writes]));
 await withCompletionProvenance(backend,async()=>{
  registerCompletionProof(prepareCompletionItemChecks({...f.options,check:async()=>{
   f.changes.toCreate[0].system.levels=9;return {blocking:false};
  }}));
  await assert.rejects(backend.update(),/Native completion change set changed/);
  assert.equal(writes,0);
 });
});
test("completion rechecks pack visibility after asynchronous source proof",async()=>{
 const f=completionFixture();
 let visible=true;
 const verify=prepareCompletionItemChecks({...f.options,visiblePack:()=>visible,check:async()=>{
  visible=false;return {blocking:false};
 }});
 await assert.rejects(verify(),/Native completion source permission changed/);
});


test("native-declared spell spending state is separate from unchanged mechanics",()=>{
 const a=structuredClone(raw),b=structuredClone(raw);
 a.system.uses={max:"2",recovery:[{period:"lr",type:"recoverAll"}],spent:1};
 b.system.uses={...structuredClone(a.system.uses),spent:0};
 a.system.activities.abc.uses={max:"1",recovery:[],spent:1};
 b.system.activities.abc.uses={max:"1",recovery:[],spent:0};
 const item={_source:a},source={_source:b},options={typed:true,nativeSpent:true};
 assert.equal(checkOwnedSpellMechanics(item,source,{typed:true}),false);
 assert.equal(checkOwnedSpellMechanics(item,source,options),true);
 a.system.uses.spent=-1;assert.equal(checkOwnedSpellMechanics(item,source,options),false);
 a.system.uses.spent=1.5;assert.equal(checkOwnedSpellMechanics(item,source,options),false);
 a.system.uses.spent=1;a.system.uses.max="3";assert.equal(checkOwnedSpellMechanics(item,source,options),false);
 a.system.uses.max="2";a.system.uses.recovery[0].period="sr";assert.equal(checkOwnedSpellMechanics(item,source,options),false);
 a.system.uses.recovery[0].period="lr";a.system.activities.abc.damage.parts[0].formula="2d4";
 assert.equal(checkOwnedSpellMechanics(item,source,options),false);
});


test("ordinary Cast cache requires the exact native parent and generated mechanical payload",async t=>{
 const user={id:"u",role:1},pack={documentName:"Item",testUserPermission:()=>true};
 const runtime={user,world:{id:"world"},system:{version:"6.1.0"},packs:new Map([["synthetic.items",pack]])};
 const identity={userId:"u",role:1,worldId:"world",profileDigest:"a".repeat(64)};
 const spellRaw={_id:id,type:"spell",system:{source:{rules:"2024",book:"XPHB"},identifier:"synthetic",level:1,method:"spell",prepared:0,uses:{max:"1",spent:0,recovery:[]}},effects:[],flags:{}};
 const spell={uuid,id,type:"spell",pack:"synthetic.items",_source:spellRaw,system:spellRaw.system,testUserPermission:()=>true};
 const featId="FFFFFFFFFFFFFFFF",featUuid="Compendium.synthetic.items.Item."+featId;
 const featRaw={_id:featId,type:"feat",system:{identifier:"synthetic-feat",source:{rules:"2024",book:"WoW"}}};
 const feat={uuid:featUuid,id:featId,type:"feat",pack:"synthetic.items",_source:featRaw,system:featRaw.system,testUserPermission:()=>true};
 const docs=new Map([[uuid,spell],[featUuid,feat]]),resolve=async ref=>docs.get(ref);
 const server=attachSyntheticSocket(runtime,[spell,feat]);
 const previous=globalThis.game;globalThis.game=runtime;
 setNativeCatalogue(null,"world",identity,"native-declared");t.after(()=>{globalThis.game=previous;setNativeCatalogue(null,"world");});
 const actor={id:"actor",items:new Map()};
 const owner={id:"parent",type:"feat",isOwner:true,parent:actor,_stats:{compendiumSource:featUuid},system:{identifier:"synthetic-feat",activities:new Map()}};
 actor.items.set(owner.id,owner);
 const relativeUUID=".Item.parent.Activity.cast";
 const activity={id:"cast",type:"cast",item:owner,relativeUUID,spell:{uuid},toObject(){return {id:this.id,type:this.type,spell:this.spell};}};
 owner.system.activities.set(activity.id,activity);
 const expected=structuredClone(spellRaw);expected._stats={compendiumSource:uuid};expected.flags.dnd5e={cachedFor:relativeUUID};
 expected.system.sourceItem="feat:synthetic-feat";expected.effects.push({_id:"native-enchantment",type:"enchantment",system:{changes:[{key:"system.method",type:"override",value:"spell"}]}});
 activity.getCachedSpellData=async()=>structuredClone(expected);
 const cache={id:"cache",type:"spell",parent:actor,isOwner:true,_stats:{compendiumSource:uuid},flags:structuredClone(expected.flags),_source:structuredClone(expected),system:{...expected.system,linkedActivity:activity}};
 actor.items.set(cache.id,cache);
 const check=(options={nativeCastActivity:activity})=>checkRuntimeOwned(cache,user,resolve,"spells",options);
 assert.equal((await check()).blocking,false);
 assert.equal((await check({})).code,"embedded_cast_context_unverified","direct cache use must refuse");
 cache._source.system.uses.spent=1;assert.equal((await check()).blocking,false);
 cache._source.effects[0].system.changes[0].value="innate";assert.equal((await check()).code,"embedded_cast_mechanics_unverified");
 cache._source.effects[0].system.changes[0].value="spell";
 cache._source.system.sourceItem="feat:wrong";assert.equal((await check()).blocking,true);cache._source.system.sourceItem="feat:synthetic-feat";
 owner.isOwner=false;assert.equal((await check()).blocking,true);owner.isOwner=true;
 activity.spell.uuid=featUuid;assert.equal((await check()).blocking,true);activity.spell.uuid=uuid;
 activity.getCachedSpellData=async()=>{owner.isOwner=false;return structuredClone(expected);};
 assert.equal((await check()).code,"embedded_cast_context_changed");owner.isOwner=true;
 activity.getCachedSpellData=async()=>structuredClone(expected);
 spellRaw.system.source.book="WoW";server.set(uuid,structuredClone(spellRaw));
 assert.equal((await check()).code,"spell_book_not_allowed");spellRaw.system.source.book="XPHB";server.set(uuid,structuredClone(spellRaw));
 setNativeCatalogue(null,"world",identity,"certified");assert.equal((await check()).blocking,true);
});


test("native grant projection uses exact current parent config and native spell transformation",async t=>{
 const user={id:"u",role:1},pack={documentName:"Item",testUserPermission:()=>true};
 const runtime={user,world:{id:"world"},system:{version:"6.1.0"},packs:new Map([["synthetic.items",pack]])};
 const identity={userId:"u",role:1,worldId:"world",profileDigest:"a".repeat(64)};
 const attackId="AAAAAAAAAAAAAAAA",generatedId="GGGGGGGGGGGGGGGG",ownedForwardId="HHHHHHHHHHHHHHHH";
 const spellRaw={_id:id,type:"spell",system:{source:{rules:"2024",book:"XPHB"},identifier:"synthetic",level:1,method:"spell",prepared:0,activities:{[attackId]:{_id:attackId,type:"attack",damage:{formula:"1d4"}}}},effects:[],flags:{}};
 const spell={uuid,id,type:"spell",pack:"synthetic.items",_source:spellRaw,system:spellRaw.system,testUserPermission:()=>true,
  clone(changes){const raw=structuredClone(this._source);raw._id=changes._id;raw._stats=structuredClone(changes._stats);raw.flags.dnd5e={sourceId:changes["flags.dnd5e.sourceId"],advancementOrigin:changes["flags.dnd5e.advancementOrigin"],advancementRoot:changes["flags.dnd5e.advancementRoot"]};return {toObject:()=>raw};}};
 const featId="FFFFFFFFFFFFFFFF",featUuid="Compendium.synthetic.items.Item."+featId;
 const featRaw={_id:featId,type:"feat",system:{identifier:"synthetic-feat",source:{rules:"2024",book:"WoW"}}};
 const configRaw={items:[{uuid}],spell:{ability:["int"],method:"innate",prepared:2}};
 const actor={items:new Map()};
 const parent={id:"parent",type:"feat",isOwner:true,parent:actor,_stats:{compendiumSource:featUuid},_source:structuredClone(featRaw),system:{identifier:"synthetic-feat",advancement:new Map()}};
 const origin="parent.grant",ownedId="owned";
 const value={added:{[ownedId]:uuid},ability:"int"};
 let calls=0;
 const transform=(data,{ability})=>{calls++;data.system.ability=ability;data.system.method="innate";data.system.prepared=2;data.system.sourceItem="feat:synthetic-feat";data.system.uses={max:"1",spent:0,recovery:[{period:"lr",type:"recoverAll"}]};data.system.activities[generatedId]={_id:generatedId,type:"forward",activity:{id:attackId},consumption:{targets:[{type:"itemUses",value:"1"}]}};};
 const spellConfig={item:parent,ability:new Set(["int"]),applySpellChanges:transform};
 const adv={id:"grant",item:parent,constructor:{typeName:"ItemGrant"},configuration:{items:[{uuid}],spell:spellConfig},value,toObject:()=>({configuration:structuredClone(configRaw),value:structuredClone(value)})};
 parent.system.advancement.set("grant",adv);actor.items.set(parent.id,parent);
 const sourceConfig=structuredClone(configRaw);
 const feat={uuid:featUuid,id:featId,type:"feat",pack:"synthetic.items",_source:featRaw,system:{...featRaw.system,advancement:new Map([["grant",{constructor:{typeName:"ItemGrant"},toObject:()=>({configuration:structuredClone(sourceConfig)})}]])},testUserPermission:()=>true};
 const docs=new Map([[uuid,spell],[featUuid,feat]]),resolve=async ref=>docs.get(ref);
 const server=attachSyntheticSocket(runtime,[spell,feat]);
 runtime.items={fromCompendium:doc=>({_stats:{compendiumSource:doc.uuid}})};
 const previous=globalThis.game,previousConfig=globalThis.CONFIG;globalThis.game=runtime;
 globalThis.CONFIG={Item:{documentClass:class {constructor(raw){this._source=structuredClone(raw);this.id=raw._id;this.type=raw.type;}}}};
 setNativeCatalogue(null,"world",identity,"native-declared");t.after(()=>{globalThis.game=previous;globalThis.CONFIG=previousConfig;setNativeCatalogue(null,"world");});
 const raw=spell.clone({_id:ownedId,_stats:{compendiumSource:uuid},"flags.dnd5e.sourceId":uuid,"flags.dnd5e.advancementOrigin":origin,"flags.dnd5e.advancementRoot":origin}).toObject();
 transform(raw,{ability:"int"});raw.system.activities[ownedForwardId]={...raw.system.activities[generatedId],_id:ownedForwardId};delete raw.system.activities[generatedId];
 raw.system.uses.spent=1;
 const owned={id:ownedId,parent:actor,type:"spell",isOwner:true,_stats:{compendiumSource:uuid},flags:structuredClone(raw.flags),_source:raw,system:{identifier:"synthetic",level:1}};
 actor.items.set(ownedId,owned);
 const check=()=>checkRuntimeOwned(owned,user,resolve,"spells");
 const proof=await check();assert.equal(proof.blocking,false);assert.equal(proof.scope,"current_native_grant_projection_observed_not_historical_or_cas");assert.equal(proof.certified,false);
 assert.equal(raw.system.activities[ownedForwardId]._id,ownedForwardId);assert.equal(raw.system.uses.spent,1);
 parent._source.unrelated=new Number(1);assert.equal((await check()).blocking,false,"unrelated parent serialization is not a grant mechanic");
 delete parent._source.unrelated;
 owned.flags.dnd5e.advancementRoot="wrong";assert.equal((await check()).code,"embedded_grant_context_unverified");owned.flags.dnd5e.advancementRoot=origin;
 raw.system.activities[ownedForwardId].consumption.targets[0].value="0";assert.equal((await check()).blocking,true);raw.system.activities[ownedForwardId].consumption.targets[0].value="1";
 raw.system.activities[attackId].damage.formula="9d4";assert.equal((await check()).blocking,true);raw.system.activities[attackId].damage.formula="1d4";
 const extra="IIIIIIIIIIIIIIII";raw.system.activities[extra]={...structuredClone(raw.system.activities[ownedForwardId]),_id:extra};assert.equal((await check()).blocking,true);delete raw.system.activities[extra];
 value.added[ownedId]=featUuid;assert.equal((await check()).code,"embedded_grant_context_unverified");value.added[ownedId]=uuid;
 value.ability="cha";assert.equal((await check()).blocking,true);value.ability="int";
 sourceConfig.spell.method="pact";assert.equal((await check()).code,"embedded_grant_configuration_unverified");sourceConfig.spell.method="innate";
 parent.isOwner=false;assert.equal((await check()).blocking,true);parent.isOwner=true;
 const originalParentRef=parent._stats.compendiumSource;
 spellConfig.applySpellChanges=(data,options)=>{transform(data,options);parent._stats.compendiumSource=uuid;};assert.equal((await check()).blocking,true);
 parent._stats.compendiumSource=originalParentRef;spellConfig.applySpellChanges=transform;
 spellConfig.applySpellChanges=(data,options)=>{transform(data,options);sourceConfig.spell.method="pact";};assert.equal((await check()).code,"embedded_grant_context_changed");
 sourceConfig.spell.method="innate";spellConfig.applySpellChanges=transform;
 const before=calls;spellRaw.system.source.book="WoW";server.set(uuid,structuredClone(spellRaw));assert.equal((await check()).code,"spell_book_not_allowed");assert.equal(calls,before);spellRaw.system.source.book="XPHB";server.set(uuid,structuredClone(spellRaw));
 spellConfig.applySpellChanges=(data,options)=>{transform(data,options);parent.isOwner=false;};assert.equal((await check()).blocking,true);parent.isOwner=true;spellConfig.applySpellChanges=transform;
 // Native ItemChoice uses its level-keyed record and native type restriction.
 adv.constructor={typeName:"ItemChoice"};feat.system.advancement.get("grant").constructor={typeName:"ItemChoice"};
 delete value.added[ownedId];value.added["1"]={[ownedId]:uuid};adv._validateItemType=()=>true;
 assert.equal((await check()).blocking,false);
 adv._validateItemType=()=>false;assert.equal((await check()).code,"embedded_grant_choice_unverified");
 adv._validateItemType=()=>true;value.added["2"]={[ownedId]:uuid};assert.equal((await check()).blocking,true);delete value.added["2"];
 setNativeCatalogue(null,"world",identity,"certified");assert.equal((await check()).blocking,true);
});


test("existing declared spellbook only skips non-counting independent grants and caches",async()=>{
 const {ownedSpellPlanDependency,ownedSpellPlanScopeCurrent}=await import("../native-client/spellbook.mjs");
 const mode={certified:false,systemVersion:"6.1.0"};
 const make=(sourceItem,countsPrepared,flags={})=>({type:"spell",flags:{dnd5e:structuredClone(flags)},system:{sourceItem,countsPrepared,classIdentifier:sourceItem.startsWith("class:")?sourceItem.slice(6):""},_source:{system:{sourceItem},flags:{dnd5e:structuredClone(flags)}}});
 const grant=make("feat:synthetic",false,{advancementOrigin:"parent.grant"});
 assert.equal(ownedSpellPlanDependency(grant,mode),false);
 const always=make("class:wizard",false,{advancementOrigin:"parent.grant"});
 assert.equal(ownedSpellPlanDependency(always,mode),false);
 assert.equal(ownedSpellPlanDependency(make("class:wizard",true,{advancementOrigin:"parent.grant"}),mode),true);
 assert.equal(ownedSpellPlanDependency(make("class:wizard",false),mode),true);
 assert.equal(ownedSpellPlanDependency(make("feat:synthetic",false),mode),true);
 const cached=make("feat:synthetic",false,{cachedFor:".Item.parent.Activity.cast"});
 assert.equal(ownedSpellPlanDependency(cached,mode),false);
 assert.equal(ownedSpellPlanDependency(make("class:wizard",false,{cachedFor:".Item.parent.Activity.cast"}),mode),true);
 assert.equal(ownedSpellPlanDependency(make("feat:synthetic",false,{cachedFor:".Item.parent.Activity.cast",advancementOrigin:"parent.grant"}),mode),true);
 assert.equal(ownedSpellPlanDependency(grant,{...mode,initialBuild:true}),true);
 assert.equal(ownedSpellPlanDependency(grant,{...mode,certified:true}),true);
 assert.equal(ownedSpellPlanDependency(grant,{...mode,systemVersion:"6.2.0"}),true);
 grant.system.countsPrepared=undefined;assert.equal(ownedSpellPlanDependency(grant,mode),true);
 grant.system.countsPrepared=false;grant._source.flags.dnd5e.advancementOrigin="wrong.grant";
 assert.equal(ownedSpellPlanDependency(grant,mode),true);
 grant._source.flags.dnd5e.advancementOrigin="parent.grant";grant._source.system.sourceItem="class:wizard";
 assert.equal(ownedSpellPlanDependency(grant,mode),true);
 grant._source.system.sourceItem="feat:synthetic";
 const actor={itemTypes:{spell:[grant,cached]}},initial=new Set(actor.itemTypes.spell),skipped=new Set([grant,cached]);
 assert.equal(ownedSpellPlanScopeCurrent(actor,initial,skipped,mode),true);
 grant.system.countsPrepared=true;
 assert.equal(ownedSpellPlanScopeCurrent(actor,initial,skipped,mode),false);
 grant.system.countsPrepared=false;
 actor.itemTypes.spell.push(make("class:wizard",false));
 assert.equal(ownedSpellPlanScopeCurrent(actor,initial,skipped,mode),false);
 actor.itemTypes.spell.pop();
 assert.equal(ownedSpellPlanScopeCurrent(actor,initial,skipped,{...mode,certified:true}),false);
});
