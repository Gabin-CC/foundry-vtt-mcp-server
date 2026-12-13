// Workspace #34 raw-document consistency preflight, not runtime admission.
// A matching digest does not prove installation, independent review or coverage.
import {createHash} from "node:crypto";
const UUID=/^Compendium\.([^.]+)\.([^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const SHA=/^[a-f0-9]{64}$/;
const BOOKS=new Set(["XPHB","FRHoF","AU","EFA"]);
const text=v=>typeof v==="string"&&v.trim().length>0;
export function canonical(value){
 if(Array.isArray(value))return value.map(canonical);
 if(value!==null&&typeof value==="object"){
   if(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw new Error("Raw JSON object required");
   return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
 }
 if(value===null||typeof value==="string"||typeof value==="boolean"||(typeof value==="number"&&Number.isFinite(value)))return value;
 throw new Error("Non-JSON raw document value");
}
export function rawItemDigest(value){
 return createHash("sha256").update(JSON.stringify(canonical(value)),"utf8").digest("hex");
}
// Only the two storage locations observed in the real CLI export are reconstructed.
// The descriptor is derived from the verified export, not inferred from a live document.
const ID=/^[A-Za-z0-9]{16}$/;
function effects(raw){
 if(!Object.hasOwn(raw,"effects"))return [];
 if(!Array.isArray(raw.effects))throw new Error("Unexplained effects shape");
 const ids=new Set();
 for(const effect of raw.effects){
   if(!effect||typeof effect!=="object"||typeof effect._id!=="string"||!effect._id||ids.has(effect._id))throw new Error("Unexplained effect identity");
   ids.add(effect._id);
 }
 return raw.effects;
}
function effectKey(raw,effect){
 if(!ID.test(raw._id)||!ID.test(effect._id))throw new Error("Unexplained storage identity");
 return "!items.effects!"+raw._id+"."+effect._id;
}
export function storageDescriptor(raw){
 if(!raw||!ID.test(raw._id))throw new Error("Unexplained Item identity");
 const exportKey=Object.hasOwn(raw,"_key")?raw._key:null;
 if(Object.hasOwn(raw,"_key")&&exportKey!=="!items!"+raw._id)throw new Error("Unexplained Item storage key");
 const exportEffectKeys=[];
 for(const effect of effects(raw))if(Object.hasOwn(effect,"_key")){
   if(effect._key!==effectKey(raw,effect))throw new Error("Unexplained effect storage key");
   exportEffectKeys.push(effect._id);
 }
 return {exportKey,exportEffectKeys};
}
export function liveItemProjection(raw,entry){
 if(!raw||typeof raw!=="object")throw new Error("Missing raw server Item");
 const key=entry.exportKey;
 if(key===undefined)return raw; // offline proof of the export itself
 const observed=storageDescriptor(raw);
 if(key!==null&&key!=="!items!"+raw._id)throw new Error("Unexplained Item storage key");
 if(observed.exportKey!==null&&observed.exportKey!==key)throw new Error(key===null?"Unexpected native storage key":"Unexplained Item storage key");
 const expected=entry.exportEffectKeys??[];
 if(!Array.isArray(expected)||new Set(expected).size!==expected.length||expected.some(id=>!ID.test(id)))throw new Error("Unexplained effect storage descriptor");
 if(observed.exportEffectKeys.some(id=>!expected.includes(id)))throw new Error("Unexplained effect storage key");
 const found=new Set();
 const result={...raw};
 if(key!==null)result._key=key;
 if(Object.hasOwn(raw,"effects"))result.effects=effects(raw).map(effect=>{
   if(!expected.includes(effect._id))return effect;
   found.add(effect._id);
   return {...effect,_key:effectKey(raw,effect)};
 });
 if(found.size!==expected.length)throw new Error("Unexplained missing effect");
 return result;
}
// For native comparison only; never used for the installed content digest.
export function withoutStorageKeys(raw){
 storageDescriptor(raw);
 const out={...raw};delete out._key;
 if(Object.hasOwn(raw,"effects"))out.effects=effects(raw).map(effect=>{const e={...effect};delete e._key;return e;});
 return out;
}
export function checkRawItemProof({doc,entry,requestedUuid,user,serverRaw}){
 const fail=reason=>({status:"refused",reason,runtimeAdmission:false});
 const pending=reason=>({status:"pending",reason,runtimeAdmission:false});
 const m=UUID.exec(requestedUuid??"");
 if(!m||entry?.uuid!==requestedUuid||doc?.uuid!==requestedUuid||doc.pack!==m[1]+"."+m[2]||!doc.testUserPermission?.(user,"OBSERVER"))
   return fail("exact_uuid_or_permission");
 if(!Array.isArray(entry.aliases)||entry.aliases.length)return fail("alias_not_allowed");
 const raw=serverRaw??doc._source,proof=entry.evidence,type=entry.type,book=entry.sourceBook??entry.book;
 if(!raw||!proof||!SHA.test(entry.contentDigest??""))return pending("raw_or_evidence_missing");
 if(raw._id!==m[3]||doc.type!==type||raw.type!==type||(entry.kind!==undefined&&entry.kind!==type))return fail("type_or_id_mismatch");
 if(entry.edition!=="2024"||raw.system?.source?.rules!=="2024")return fail("edition_mismatch");
 if(!text(book)||!text(proof.observedBook)||raw.system?.source?.book!==proof.observedBook)return fail("book_label_mismatch");
 const legacyMap={XPHB:"PHB2024",FRHoF:"FR",AU:"AU",EFA:"EFA"};
 if(type==="spell"){
   if(!BOOKS.has(book))return fail("spell_book_excluded");
   if(entry.sourceBook!==undefined&&entry.book!==legacyMap[book])return fail("book_projection_mismatch");
 }
 const plutonium=raw.flags?.plutonium??{};
 if(plutonium.source&&plutonium.source!==book)return fail("import_source_mismatch");
 if((plutonium.source||plutonium.hash)&&(!text(plutonium.source)||!text(plutonium.hash)||proof.plutoniumHash!==plutonium.hash))return pending("import_identity_unverified");
 let digest;try{digest=rawItemDigest(liveItemProjection(raw,entry));}catch{return pending("live_raw_projection_unavailable");}
 if(digest!==entry.contentDigest)return fail("content_digest_mismatch");
 if(!["official","verified_correction"].includes(entry.origin))return pending("review_origin_unverified");
 const reviewRefs=[proof.reviewBatchRef,entry.reviewRef,proof.bookEvidenceRef,proof.editionEvidenceRef,proof.typeEvidenceRef];
 if(entry.origin==="verified_correction"){
   if(!UUID.test(entry.replaces??"")||entry.replaces===requestedUuid||!SHA.test(entry.originalContentDigest??""))return pending("correction_lineage_missing");
   reviewRefs.push(entry.correctionReviewRef);
 }else if(entry.replaces!==undefined)return fail("unexpected_replacement");
 const installRefs=[proof.captureRef,proof.installationRef];
 const has=(map,ref)=>text(ref)&&map&&Object.hasOwn(map,ref)&&SHA.test(map[ref]);
 if(!SHA.test(proof.packDigest??"")||!text(proof.reviewer)||!text(proof.bookSection)||
    !installRefs.every(ref=>has(proof.installationEvidenceDigests,ref))||
    !reviewRefs.every(ref=>has(proof.reviewEvidenceDigests,ref)))return pending("evidence_references_incomplete");
 // Original correction must still be resolved and independently checked against live installation.
 // File bytes and operator qualification also still need verification. Never return admitted.
 return {status:"raw_consistent",runtimeAdmission:false,requires:["installation_and_review_file_bytes","world_capture_and_revision","coverage_and_operator_qualification",...(entry.origin==="verified_correction"?["original_document_and_correction_review"]:[])]};
}
