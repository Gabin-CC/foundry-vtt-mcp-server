// SYNTHETIC TEST-ONLY fixtures. Never imported by the worker or server.
import {rawItemDigest} from "../native-client/workspace-proof-preflight.mjs";
import {setNativeCatalogue} from "../native-client/source-policy.mjs";
const hash="a".repeat(64);
export const domains=["sources","grants","equipment","spells","imports"];
export function syntheticEntry(doc,{book=doc.type==="spell"?"XPHB":"SYNTHETIC",exportKey=null}={}){
 const raw=doc._source;
 return {uuid:doc.uuid,type:doc.type,edition:"2024",book,origin:"official",reviewRef:"review",aliases:[],
   contentDigest:rawItemDigest(exportKey===null?raw:{...raw,_key:exportKey}),exportKey,evidence:{
   captureRef:"capture",installationRef:"install",packDigest:hash,reviewBatchRef:"batch",reviewer:"synthetic",bookSection:"synthetic",
   bookEvidenceRef:"book",editionEvidenceRef:"edition",typeEvidenceRef:"type",observedBook:raw.system.source.book,
   plutoniumHash:raw.flags?.plutonium?.hash??null,installationEvidenceDigests:{capture:hash,install:hash},
   reviewEvidenceDigests:{batch:hash,review:hash,book:hash,edition:hash,type:hash}}};
}
export function attachSyntheticPolicy(runtime,docs){
 runtime.world={id:"synthetic-test"};runtime.version="14.371";runtime.system={version:"6.1.0"};
 runtime.packs??=new Map();
 for(const doc of docs){
   const parts=doc.uuid.split(".");
   doc.pack=parts.slice(1,3).join(".");
   doc._source??={_id:parts[4],type:doc.type,system:{source:{rules:"2024",book:"Synthetic source"}}};
   const pack=runtime.packs.get(doc.pack)??{documentName:"Item",testUserPermission:()=>true};
   const previous=pack.get?.bind(pack);
   pack.get=id=>id===parts[4]?doc:previous?.(id);
   runtime.packs.set(doc.pack,pack);
 }
 const entries=docs.map(d=>syntheticEntry(d));
 const catalogue={version:2,world_id:runtime.world.id,revision:hash,captureRef:"capture",foundryVersion:runtime.version,systemVersion:runtime.system.version,entries,
   coverage:Object.fromEntries(domains.map(d=>[d,{status:"reviewed_complete",uuids:entries.map(e=>e.uuid)}]))};
 setNativeCatalogue(catalogue,runtime.world.id);
 return catalogue;
}
