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
