import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {createHash} from "node:crypto";
import {loadNativeCatalogue} from "../src/native-catalogue.mjs";
import {rawItemDigest,liveItemProjection,checkRawItemProof} from "../native-client/workspace-proof-preflight.mjs";
import {setNativeCatalogue,checkRuntimeSource,checkRuntimeOwned,reviewedSpellCandidate} from "../native-client/source-policy.mjs";
import {domains,syntheticEntry} from "./native-provenance-fixture.mjs";
const sha=x=>createHash("sha256").update(x).digest("hex");
const id="AAAAAAAAAAAAAAAA",uuid="Compendium.synthetic.items.Item."+id;
const raw={_id:id,type:"spell",name:"Synthetic spell",system:{source:{rules:"2024",book:"Synthetic label"},identifier:"synthetic",level:1,activities:{abc:{type:"damage",damage:{parts:[{formula:"1d4"}]}}}},effects:[{_id:"effect",changes:[{key:"system.foo",value:"1"}]}],flags:{synthetic:{mechanical:true}}};
const exportRaw={...raw,_key:"!items!"+id};
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"synthetic-operator-"));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const save=async(file,v)=>{const b=Buffer.from(JSON.stringify(v));await fs.writeFile(path.join(dir,file),b,{mode:0o600});return {file,sha256:sha(b)};};
 const evidence=async(ref)=>({ref,...await save(ref+".json",{synthetic:ref})});
 const world_id="synthetic-world",captureRef="capture",reviewBatchRef="batch";
 const packFile=await save("pack.json",[exportRaw]);
 const installation={schema:1,world_id,captureRef,capturedAt:"2026-01-01T00:00:00Z",foundryVersion:"14.371",systemVersion:"6.1.0",
   packs:[{pack:"synthetic.items",...packFile,complete:true,installationRef:"install"}],evidenceFiles:await Promise.all(["capture","install"].map(evidence))};
 const doc={uuid,pack:"synthetic.items",type:"spell",_source:structuredClone(raw),system:raw.system,testUserPermission:()=>true};
 const entry=syntheticEntry(doc,{exportKey:exportRaw._key});
 delete entry.exportKey;
 entry.evidence.packDigest=packFile.sha256;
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
 const operator={schema:"native-catalogue-operator-v1",world_id,captureRef,revision,files,coverage};
 const filename=path.join(dir,"operator.json");
 const write=()=>save("operator.json",operator);
 await write();
 const user={id:"synthetic",role:1},pack={testUserPermission:()=>true,get:()=>doc};
 const runtime={world:{id:world_id},version:"14.371",system:{version:"6.1.0"},user,packs:new Map([["synthetic.items",pack]])};
 return {dir,save,operator,write,filename,world_id,doc,user,pack,runtime,projection,report,audit,installation,reviews};
}
test("operator loader verifies real file bytes then exact live CLI projection; v1 cannot authorize",async t=>{
 const f=await fixture(t);
 const cat=await loadNativeCatalogue(f.world_id,f.filename);
 assert.equal(cat.version,2);assert.equal(cat.entries[0].exportKey,exportRaw._key);
 assert.equal(cat.entries[0].contentDigest,rawItemDigest(exportRaw));
 setNativeCatalogue(cat,f.world_id);t.after(()=>setNativeCatalogue(null,f.world_id));
 assert.equal(checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime).runtimeAdmission,true);
 assert.equal(reviewedSpellCandidate(uuid),true);
 assert.equal(checkRuntimeSource({...f.doc,_source:{...f.doc._source,name:"Changed"}},uuid,f.user,"spells","spell",f.runtime).blocking,true);
 assert.equal(checkRuntimeSource(f.doc,uuid,{}, "spells","spell",f.runtime).blocking,true);
 f.pack.testUserPermission=()=>false;
 assert.equal(checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime).blocking,true);
 f.pack.testUserPermission=()=>true;
 f.doc.testUserPermission=()=>false;
 assert.equal(checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime).blocking,true);
 assert.throws(()=>setNativeCatalogue({version:1,world_id:f.world_id,entries:[]},f.world_id),/operator catalogue/);
 await assert.rejects(loadNativeCatalogue("wrong-world",f.filename),/operator_identity/);
 await f.save("legacy.json",{version:1,world_id:f.world_id,revision:"label",entries:[]});
 await assert.rejects(loadNativeCatalogue(f.world_id,path.join(f.dir,"legacy.json")),/Legacy metadata-only/);
});
test("projection changes only the exact root CLI storage key; every mechanical or unknown change blocks",()=>{
 const e={exportKey:exportRaw._key};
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
 for(const target of ["book.json","capture.json","pack.json","projection.json","coverage-spells.json"]){
   const f=await fixture(t);await fs.appendFile(path.join(f.dir,target),"tampered");
   await assert.rejects(loadNativeCatalogue(f.world_id,f.filename),/artifact_digest/);
 }
 const f=await fixture(t);await fs.rm(path.join(f.dir,"review.json"));await assert.rejects(loadNativeCatalogue(f.world_id,f.filename));
 const g=await fixture(t);delete g.operator.coverage.spells;await g.write();
 await assert.rejects(loadNativeCatalogue(g.world_id,g.filename),/coverage_status/);
});
test("a pending domain cannot authorize even a byte-identical verified offline document",async t=>{
 const f=await fixture(t);f.operator.coverage.spells={status:"pending"};await f.write();
 const cat=await loadNativeCatalogue(f.world_id,f.filename);setNativeCatalogue(cat,f.world_id);t.after(()=>setNativeCatalogue(null,f.world_id));
 assert.equal(checkRuntimeSource(f.doc,uuid,f.user,"imports","spell",f.runtime).blocking,true);
 assert.equal(reviewedSpellCandidate(uuid),false);
});
test("owned spell rechecks caller and mechanical content, not source identity alone",async t=>{
 const f=await fixture(t);const cat=await loadNativeCatalogue(f.world_id,f.filename);
 const original=globalThis.game;globalThis.game=f.runtime;setNativeCatalogue(cat,f.world_id);t.after(()=>{globalThis.game=original;setNativeCatalogue(null,f.world_id);});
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
 setNativeCatalogue(cat,f.world_id,{userId:f.user.id,role:f.user.role});t.after(()=>setNativeCatalogue(null,f.world_id));
 assert.equal(checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime).blocking,false);
 f.user.role=4;
 assert.equal(checkRuntimeSource(f.doc,uuid,f.user,"spells","spell",f.runtime).blocking,true);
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
