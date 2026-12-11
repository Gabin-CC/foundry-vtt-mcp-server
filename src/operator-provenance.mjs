// Server-owned operator contract. Producer projections are never directly admissible.
// Evidence bodies and paths stay in the parent; only checked references reach the worker.
import fs from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";
import {rawItemDigest,checkRawItemProof,storageDescriptor} from "../native-client/workspace-proof-preflight.mjs";
import {qualifyNativeProjection} from "../native-client/native-projection-proof.mjs";
const HASH=/^[a-f0-9]{64}$/;
const UUID=/^Compendium\.([^.]+)\.([^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const PACK=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const ITEM_ID=/^[A-Za-z0-9]{16}$/;
const FOLDER_KEY=/^!folders![A-Za-z0-9]{16}$/;
const EXPORT_SCHEMA="foundry-item-pack-export-v1";
// Decimal byte ceilings, per artifact (not a claim about actual capture sizes).
const ARTIFACT_MAX=128_000_000;
const AUDIT_MAX=128_000_000;
const PACK_MAX=128_000_000;
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const DOMAINS=["sources","grants","equipment","spells","imports"];
const text=x=>typeof x==="string"&&x.trim().length>0;
const sha=x=>createHash("sha256").update(x).digest("hex");
const need=(ok,code)=>{if(!ok)throw new Error("Operator provenance: "+code);};
const equal=(a,b)=>rawItemDigest(a)===rawItemDigest(b);
function index(rows,key,code){
 need(Array.isArray(rows),code);const m=new Map();
 for(const x of rows){need(x&&text(x[key])&&!m.has(x[key]),code);m.set(x[key],x);}
 return m;
}
// Every artifact is confined to the private operator directory, including symlinks.
async function bytes(root,base,ref,max=ARTIFACT_MAX){
 need(ref&&text(ref.file)&&!path.isAbsolute(ref.file)&&HASH.test(ref.sha256??""),"artifact_reference");
 const p=await fs.realpath(path.resolve(base,ref.file));
 need(p.startsWith(root+path.sep),"artifact_outside_private_root");
 const f=await fs.open(p,"r");try{
  const s=await f.stat();need(s.isFile()&&s.size>0&&s.size<=max&&(s.mode&0o022)===0,"artifact_size_or_permissions");
  // Bound allocation and reads even if the file grows after stat. Refuse size drift.
  const buffer=Buffer.allocUnsafe(s.size+1);
  let length=0;
  while(length<buffer.length){
   const {bytesRead}=await f.read(buffer,length,buffer.length-length,length);
   if(bytesRead===0)break;
   length+=bytesRead;
  }
  need(length===s.size&&length<=max,"artifact_size_or_permissions");
  const b=buffer.subarray(0,length);
  need(sha(b)===ref.sha256,"artifact_digest");return {b,p};
 }finally{await f.close();}
}
async function json(root,base,ref,max){const {b,p}=await bytes(root,base,ref,max);return {data:JSON.parse(b.toString("utf8")),base:path.dirname(p)};}
// Workspace #37: never classify by Item.type or silently filter a mixed array.
function typedPack(data,pack,receipt){
 need(typeof pack==="string"&&PACK.test(pack)&&!pack.endsWith("\n"),"pack_identity");
 need(object(data)&&data.schema===EXPORT_SCHEMA&&data.pack===pack&&data.documentName==="Item"&&
   Array.isArray(data.documents)&&Array.isArray(data.folderKeys),"typed_pack_export");
 const keys=new Set();
 for(const raw of data.documents){
  need(object(raw)&&typeof raw._id==="string"&&raw._id.length===16&&ITEM_ID.test(raw._id)&&
    raw._key==="!items!"+raw._id&&text(raw.type)&&object(raw.system)&&!keys.has(raw._key),"pack_item_key");
  keys.add(raw._key);
 }
 for(const key of data.folderKeys){
  need(typeof key==="string"&&key.length===25&&FOLDER_KEY.test(key)&&!keys.has(key),"pack_folder_key");
  keys.add(key);
 }
 for(const [field,count] of [["itemCount",data.documents.length],["folderCount",data.folderKeys.length],["extractedCount",keys.size]]){
  need(Number.isSafeInteger(data[field])&&data[field]===count,"pack_export_count:"+field);
  need(Number.isSafeInteger(receipt[field])&&receipt[field]===count,"pack_receipt_count:"+field);
 }
 return data.documents;
}
async function evidence(root,manifest){
 const rows=index(manifest.data.evidenceFiles,"ref","evidence_refs");const result=new Map();
 for(const [id,ref] of rows){await bytes(root,manifest.base,ref);result.set(id,ref.sha256);}
 return result;
}
function verifyRefs(map,refs,declared){
 need(declared&&Object.keys(declared).length===new Set(refs).size,"evidence_ref_set");
 for(const ref of refs)need(text(ref)&&map.has(ref)&&map.get(ref)===declared[ref],"evidence_ref_digest");
}
export async function loadOperatorProvenance(world,filename,operator){
 need(operator?.schema==="native-catalogue-operator-v1"&&operator.world_id===world&&HASH.test(operator.revision??"")&&text(operator.captureRef),"operator_identity");
 const root=await fs.realpath(path.dirname(filename));
 // Avoid holding five simultaneous large byte buffers during startup.
 const projection=await json(root,root,operator.files?.projection);
 const report=await json(root,root,operator.files?.report);
 const installation=await json(root,root,operator.files?.installation);
 const reviews=await json(root,root,operator.files?.reviews);
 const audit=await json(root,root,operator.files?.audit,AUDIT_MAX);
 const p=projection.data.proposedCatalogue,r=report.data,i=installation.data,v=reviews.data;
 need(projection.data.qualification==="offline_only"&&p?.schemaVersion===1&&p.qualification==="offline_only"&&p.complete===false&&p.digestAlgorithm==="sha256-canonical-json-v1","offline_projection_shape");
 for(const x of [p,r,i,v])need(x?.world_id===world&&x.captureRef===operator.captureRef,"world_capture_binding");
 need(p.revision===operator.revision&&r.revision===operator.revision&&r.runtimeReleaseBlocked===true&&r.qualification==="offline_only"&&r.complete===false,"revision_binding");
 need(i.schema===1&&v.schema===1&&text(i.foundryVersion)&&text(i.systemVersion)&&text(i.capturedAt)&&text(v.reviewBatchRef),"manifest_shape");
 need(Array.isArray(r.packIssues)&&r.packIssues.length===0,"pack_issues");
 const entries=index(p.entries,"uuid","entries"),decisions=index(r.decisions,"uuid","decisions"),reviewed=index(v.entries,"uuid","reviews");
 const provenance=audit.data?.provenance;
 need(audit.data?.schema===1&&provenance?.schema===1,"audit_shape");
 const audited=index(provenance.documents,"uuid","audit_documents"),splits=index(provenance.splits,"original_uuid","audit_splits"),aliases=index(provenance.aliases,"corrected_uuid","audit_aliases");
 need(Array.isArray(audit.data.findings),"audit_findings");
 for(const row of [...audited.values(),...reviewed.values()])need(decisions.has(row.uuid),"decision_inventory_missing");
 for(const f of audit.data.findings)need(decisions.has(f.uuid)&&!entries.has(f.uuid),"unresolved_audit_finding");
 for(const [u,a] of aliases)need(decisions.has(u)&&UUID.test(a.original_uuid??""),"alias_inventory");
 const splitMembers=new Set();
 for(const [root,split] of splits){
  need(UUID.test(root)&&split.status==="explicit_split_not_alias"&&Array.isArray(split.component_uuids)&&split.component_uuids.length>=2&&decisions.has(root)&&!entries.has(root),"split_root");
  for(const u of split.component_uuids){need(UUID.test(u)&&u!==root&&!splitMembers.has(u)&&decisions.has(u)&&!entries.has(u),"split_component");splitMembers.add(u);}
 }
 need(entries.size>0&&entries.size<=10000,"entries_size");
 need(rawItemDigest({contract:"native-catalogue-bridge-v1",installation:i,entries:p.entries,decisions:r.decisions})===operator.revision,"producer_revision_digest");
 const [installEvidence,reviewEvidence]=await Promise.all([evidence(root,installation),evidence(root,reviews)]);
 const packs=index(i.packs,"pack","packs"),installed=new Map();
 for(const [pack,receipt] of packs){
  need(receipt.complete===true&&installEvidence.has(receipt.installationRef)&&installEvidence.has(i.captureRef),"pack_installation");
  need(PACK.test(pack)&&!pack.endsWith("\n"),"pack_identity");
  const {data}=await json(root,installation.base,receipt,PACK_MAX);
  for(const raw of typedPack(data,pack,receipt)){
   const uuid="Compendium."+pack+".Item."+raw?._id;
   need(UUID.test(uuid)&&!installed.has(uuid)&&decisions.has(uuid),"installed_inventory");
   const storage=storageDescriptor(raw);
   installed.set(uuid,{raw,receipt,storage});
  }
 }
 for(const [uuid,d] of decisions){
  need(UUID.test(uuid)&&["verified_offline","refused","pending"].includes(d.status)&&Array.isArray(d.reasons),"decision_shape");
  need((d.status==="verified_offline")===entries.has(uuid),"decision_entry_binding");
 }
 // Independent, private native projection review. Optional while qualifying, never
 // implicitly certified by the offline book review. No capture is generated here.
 let nativeRecords=new Map(), nativeEvidence=new Map(), profileDigest=null, typedNative=false;
 if(operator.files.nativeProjection){
   const nativeManifest=await json(root,root,operator.files.nativeProjection);
   const n=nativeManifest.data;
   typedNative=n.schema==="native-mechanical-projection-v2";
   need((typedNative||n.schema==="native-mechanical-projection-v1")&&n.world_id===world&&n.captureRef===i.captureRef&&n.revision===operator.revision&&
     n.foundryVersion===i.foundryVersion&&n.systemVersion===i.systemVersion&&HASH.test(n.profileDigest??""),"native_projection_binding");
   profileDigest=n.profileDigest;
   nativeRecords=index(n.entries,"uuid","native_projection_entries");
   nativeEvidence=await evidence(root,nativeManifest);
   for(const u of nativeRecords.keys())need(entries.has(u),"native_projection_unknown_entry");
 }
 const result=[];
 for(const [uuid,e] of entries){
  const found=installed.get(uuid),review=reviewed.get(uuid),proof=e.evidence,declared=audited.get(uuid);
  need(declared&&found&&declared.type===found.raw.type&&declared.edition===found.raw.system?.source?.rules&&declared.book===found.raw.system?.source?.book&&
    (declared.plutonium?.source??null)===(found.raw.flags?.plutonium?.source??null)&&(declared.plutonium?.hash??null)===(found.raw.flags?.plutonium?.hash??null)&&
    (declared.replaces??null)===(found.raw.flags?.vecna?.custom?.remplace??null),"audit_installed_binding");
  need(found&&review&&proof&&review.uuid===uuid&&proof.captureRef===i.captureRef&&proof.installationRef===found.receipt.installationRef&&proof.packDigest===found.receipt.sha256&&proof.reviewBatchRef===v.reviewBatchRef,"entry_manifest_binding");
  need(proof.exportSchema===EXPORT_SCHEMA&&["itemCount","folderCount","extractedCount"].every(k=>proof[k]===found.receipt[k]),"entry_pack_export_binding");
  for(const k of ["type","edition","book","origin","reviewRef","contentDigest"])need(e[k]===review[k],"review_field:"+k);
  for(const k of ["reviewer","bookSection","bookEvidenceRef","editionEvidenceRef","typeEvidenceRef","observedBook"])need(proof[k]===review[k],"review_evidence_field:"+k);
  need((proof.plutoniumHash??null)===(review.plutoniumHash??null),"plutonium_review");
  const refs=[v.reviewBatchRef,e.reviewRef,proof.bookEvidenceRef,proof.editionEvidenceRef,proof.typeEvidenceRef];
  const replaces=found.raw.flags?.vecna?.custom?.remplace??null;
  if(e.origin==="verified_correction"){
   need(["structurally_corroborated","historically_corroborated"].includes(aliases.get(uuid)?.status)&&aliases.get(uuid).original_uuid===e.replaces&&replaces===e.replaces&&review.replaces===e.replaces&&review.equivalenceReviewed===true&&review.correctionReviewRef===e.correctionReviewRef&&review.originalContentDigest===e.originalContentDigest,"correction_binding");
   const old=entries.get(e.replaces);
   need(old?.origin==="official"&&old.type===e.type&&old.book===e.book&&old.edition===e.edition&&old.contentDigest===e.originalContentDigest,"original_review");
   need([...installed.values()].filter(x=>x.raw.flags?.vecna?.custom?.remplace===e.replaces).length===1,"ambiguous_correction");
   refs.push(e.correctionReviewRef);
  }else need(replaces===null&&e.replaces===undefined&&!aliases.has(uuid),"unexpected_replacement");
  verifyRefs(installEvidence,[i.captureRef,found.receipt.installationRef],proof.installationEvidenceDigests);
  verifyRefs(reviewEvidence,refs,proof.reviewEvidenceDigests);
  const m=UUID.exec(uuid);
  const doc={uuid,pack:m[1]+"."+m[2],type:found.raw.type,_source:found.raw,testUserPermission:()=>true};
  need(checkRawItemProof({doc,entry:e,requestedUuid:uuid,user:{}}).status==="raw_consistent","installed_raw_proof");
  const record=nativeRecords.get(uuid);
  let nativeProjection=null;
  if(record){
    need(record.contentDigest===e.contentDigest,"native_projection_raw_binding");
    need(nativeEvidence.has(record.reviewRef)&&nativeEvidence.get(record.reviewRef)===record.reviewDigest,"native_projection_review_evidence");
    nativeProjection=qualifyNativeProjection(found.raw,record,{typed:typedNative});
  }
  result.push({...e,...found.storage,nativeProjection});
 }
 // Coverage is a separate operator attestation, not derived from the count of verified entries.
 // Incomplete domains stay explicit, and no unknown/refused UUID can be in an admitted scope.
 const coverage={};
 for(const domain of DOMAINS){
  const row=operator.coverage?.[domain];
  need(row&&["pending","reviewed_complete"].includes(row.status),"coverage_status:"+domain);
  if(row.status==="pending"){coverage[domain]={status:"pending",uuids:[]};continue;}
  const {data:c}=await json(root,root,row.evidence);
  need(c.schema==="native-domain-coverage-v1"&&c.domain===domain&&c.world_id===world&&c.captureRef===i.captureRef&&c.revision===operator.revision&&text(c.reviewer)&&text(c.reviewRef),"coverage_binding:"+domain);
  need(Array.isArray(c.uuids)&&c.uuids.length>0&&new Set(c.uuids).size===c.uuids.length&&c.uuids.every(u=>entries.has(u)),"coverage_entries:"+domain);
  // Retain every unresolved decision and require explicit acknowledgement in the coverage evidence.
  const unresolved=[...decisions.values()].filter(d=>d.status!=="verified_offline").map(d=>d.uuid).sort();
  need(Array.isArray(c.unresolved)&&equal([...c.unresolved].sort(),unresolved),"coverage_unresolved:"+domain);
  // Every producer decision is classified; omissions or pending in-scope sources
  // cannot silently become absence of a legal option. This remains operator attestation.
  const inventory=index(c.inventory,"uuid","coverage_inventory:"+domain);
  need(inventory.size===decisions.size,"coverage_inventory_size:"+domain);
  for(const [u,d] of decisions){
   const rec=inventory.get(u);
   need(rec&&["admit","outside_scope","excluded_policy"].includes(rec.disposition)&&text(rec.reason),"coverage_disposition:"+domain);
   need((rec.disposition==="admit")===c.uuids.includes(u),"coverage_admit_binding:"+domain);
   if(rec.disposition==="excluded_policy")need(d.reasons.some(x=>["spell_book_excluded","legacy_edition"].includes(x.code)),"coverage_policy_exclusion:"+domain);
  }
  coverage[domain]={status:"reviewed_complete",uuids:c.uuids,reviewRef:c.reviewRef,evidenceDigest:row.evidence.sha256,inventory:c.inventory};
 }
 return {version:2,world_id:world,revision:operator.revision,captureRef:i.captureRef,foundryVersion:i.foundryVersion,systemVersion:i.systemVersion,entries:result,profileDigest,coverage,decisions:r.decisions,splits:[...splits.values()]};
}
