#!/usr/bin/env node
// Offline observations of typed Item exports only. No Foundry login, no
// admission, no installer detection by name, no private document publication.
import {readFile,stat,open} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve,dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {rawAdvancementShape} from "../native-client/raw-advancement-shape.mjs";
const ID=/^[A-Za-z0-9]{16}$/;
const PACK=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID=/^Compendium\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.Item\.[A-Za-z0-9]{16}$/;
const SHA=/^[a-f0-9]{64}$/;
const TYPES=new Set(["AbilityScoreImprovement","HitPoints","ItemChoice","ItemGrant","ModifyItem","ScaleValue","Size","Subclass","Trait"]);
const ORIGINS=new Set(["race","background","class","subclass"]);
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const fail=code=>{throw Error(code);};
const add=(counts,key,n=1)=>counts[key]=(Object.hasOwn(counts,key)?counts[key]:0)+n;
const counter=()=>Object.create(null);

// Same storage identity contract as workspace typed_item_export.mjs, used
// here only to reject malformed input, never to assign provenance.
function indexExports(exports){
  if(!Array.isArray(exports)||!exports.length)fail("typed_exports_required");
  const index=new Map(),packs=new Set();
  for(const p of exports){
    if(!obj(p)||p.schema!=="foundry-item-pack-export-v1"||p.documentName!=="Item"||
       !PACK.test(p.pack??"")||packs.has(p.pack)||!Array.isArray(p.documents)||!Array.isArray(p.folderKeys)||
       p.itemCount!==p.documents.length||p.folderCount!==p.folderKeys.length||
       p.extractedCount!==p.itemCount+p.folderCount)fail("invalid_typed_export");
    packs.add(p.pack);
    if(new Set(p.folderKeys).size!==p.folderKeys.length||p.folderKeys.some(k=>typeof k!=="string"||!/^!folders![A-Za-z0-9]{16}$/.test(k)))fail("invalid_folder_inventory");
    for(const d of p.documents){
      if(!obj(d)||!ID.test(d._id??"")||d._key!=="!items!"+d._id||typeof d.type!=="string"||!d.type||!obj(d.system))fail("invalid_item_storage_identity");
      const uuid="Compendium."+p.pack+".Item."+d._id;
      if(index.has(uuid))fail("duplicate_exact_source");
      index.set(uuid,d);
    }
  }
  return {index,packs};
}
const edition=d=>d?.system?.source?.rules==="2024"?"2024":d?.system?.source?.rules==="2014"?"2014":"UNVERIFIED";
function observation(ref,index,kind,optional=false){
  if(typeof ref!=="string"||!UUID.test(ref))return {kind,optional,status:"UNSUPPORTED_REFERENCE_FORM"};
  const doc=index.get(ref);
  if(doc)return {kind,optional,uuid:ref,status:"EXACT_TARGET_IN_EXPORT",target_type:doc.type,target_edition:edition(doc)};
  // Only an offline *candidate* for the particular native equipment mapping
  // investigated in #221. Actual configured mapping/resolver and permission
  // must be checked by the existing runtime path. Never apply it here.
  const prefix="Compendium.dnd-players-handbook.equipment.Item.";
  if(kind==="equipment_link"&&ref.startsWith(prefix)){
    const candidate="Compendium.dnd5e.equipment24.Item."+ref.slice(prefix.length),target=index.get(candidate);
    if(target&&edition(target)==="2024")return {kind,optional,uuid:ref,status:"REDIRECT_CANDIDATE_NOT_VERIFIED_LIVE",candidate,target_type:target.type,target_edition:edition(target)};
  }
  return {kind,optional,uuid:ref,status:"NOT_IN_SUPPLIED_EXPORTS"};
}
function origin(uuid,d,index){
  const raw=rawAdvancementShape(d.system.advancement), entries=raw.entries;
  const types=counter(),dependencies=[],problems=counter();
  let model;
  if(raw.shape==="absent")model="RAW_ADVANCEMENTS_ABSENT";
  else if(!entries){model="RAW_ADVANCEMENTS_MALFORMED";add(problems,"malformed_advancement_index");}
  else if(!entries.length)model="RAW_ADVANCEMENTS_EMPTY";
  else{
    const ids=new Set();
    for(const a of entries){
      if(!obj(a)||!ID.test(a._id??"")||ids.has(a._id)||!obj(a.configuration)||typeof a.type!=="string"){
        add(problems,"malformed_advancement");continue;
      }
      ids.add(a._id);
      if(!TYPES.has(a.type)){add(problems,"unknown_advancement_type");continue;}
      add(types,a.type);
      if(a.type==="ItemGrant"||a.type==="ItemChoice"){
        const config=a.configuration,kind=a.type==="ItemGrant"?"mandatory_or_optional_grant":"choice_pool";
        const refs=a.type==="ItemGrant"?config.items:config.pool;
        if(!Array.isArray(refs)){add(problems,"missing_raw_reference_array");continue;}
        for(const v of refs){
          // String entries are a native migration input, not a proven live model.
          const ref=typeof v==="string"?v:v?.uuid;
          const optional=a.type==="ItemChoice"||config.optional===true||v?.optional===true;
          const info=observation(ref,index,kind,optional);
          dependencies.push({...info,advancement_id:a._id,level:a.level??null,legacy_string_shape:typeof v==="string"});
        }
      }
      if(a.type==="ModifyItem"){
        if(!Array.isArray(a.configuration.changes)){add(problems,"missing_modify_item_changes");continue;}
        for(const c of a.configuration.changes){
          if(c?.uuid)dependencies.push({kind:"modify_item_effect",status:"EFFECT_REFERENCE_REQUIRES_SEPARATE_EVIDENCE",advancement_id:a._id});
          else if(!Array.isArray(d.effects)||!d.effects.some(e=>e._id===c?._id))add(problems,"local_modify_effect_not_observed");
        }
      }
    }
    model=Object.keys(problems).length?"RAW_ADVANCEMENTS_REQUIRE_REVIEW":
      Object.keys(types).every(t=>t==="Size"||t==="ScaleValue")?"RAW_ADVANCEMENTS_LIMITED":"RAW_ADVANCEMENTS_PRESENT";
  }
  const eq=d.system.startingEquipment,equipmentTypes=counter();
  if(Array.isArray(eq))for(const e of eq){
    if(!obj(e)||!ID.test(e._id??"")||!["AND","OR","armor","tool","weapon","focus","currency","linked"].includes(e.type)){add(problems,"malformed_equipment_entry");continue;}
    add(equipmentTypes,e.type);
    if(e.type==="linked")dependencies.push(observation(e.key,index,"equipment_link",false));
  }
  const hasImporterMetadata=obj(d.flags?.plutonium)&&Object.keys(d.flags.plutonium).length>0;
  const correction=d.flags?.vecna?.custom?.remplace;
  return {uuid,type:d.type,edition:edition(d),raw_model:model,raw_advancement_shape:raw.shape,raw_advancement_count:raw.count,
    advancement_types:types,raw_equipment_count:Array.isArray(eq)?eq.length:null,equipment_types:equipmentTypes,problems,
    importer_metadata_present:hasImporterMetadata,correction_claim_present:typeof correction==="string"&&correction.length>0,
    importer_dependency:"UNVERIFIED",mechanical_completeness:"UNVERIFIED",correction_equivalence:"UNVERIFIED",
    live_native_model:"NOT_RUN",dependencies};
}
export function auditOriginExports(exports){
  const {index,packs}=indexExports(exports), rows=[];
  const byType=counter(),byEdition=counter(),byModel=counter(),byDependency=counter(),byAdvancement=counter(),byProblem=counter(),byShape=counter();
  let importerMetadata=0,correctionClaims=0;
  for(const [uuid,d] of index){
    if(!ORIGINS.has(d.type))continue;
    const r=origin(uuid,d,index);rows.push(r);
    add(byType,r.type);add(byEdition,r.edition);add(byModel,r.raw_model);add(byShape,r.raw_advancement_shape);
    if(r.importer_metadata_present)importerMetadata++;
    if(r.correction_claim_present)correctionClaims++;
    for(const dep of r.dependencies)add(byDependency,dep.status);
    for(const [k,n] of Object.entries(r.advancement_types))add(byAdvancement,k,n);
    for(const [k,n] of Object.entries(r.problems))add(byProblem,k,n);
  }
  rows.sort((a,b)=>a.uuid.localeCompare(b.uuid));
  return {format:"native-character-origin-audit-result-v1",scope:"OPERATOR_SUPPLIED_TYPED_EXPORTS_ONLY",certification:"NOT_CLAIMED",
    aggregate:{packs:packs.size,items:index.size,origins:rows.length,byType,byEdition,byModel,byDependency,byAdvancement,byProblem,byShape,importerMetadata,correctionClaims},
    private_rows:rows};
}
export async function auditPrivateManifest(manifestPath,outputPath){
  const file=resolve(manifestPath);
  const metadata=await stat(file);
  if(!metadata.isFile()||(metadata.mode&0o077)!==0)fail("private_manifest_required");
  const m=JSON.parse(await readFile(file,"utf8"));
  if(m?.format!=="native-character-origin-audit-input-v1"||!Array.isArray(m.packs)||!m.packs.length||
     m.packs.some(p=>!obj(p)||!PACK.test(p.pack??"")||typeof p.path!=="string"||!p.path||!SHA.test(p.sha256??""))||
     new Set(m.packs.map(p=>p.pack)).size!==m.packs.length)fail("invalid_private_manifest");
  const exports=[];
  for(const p of m.packs){
    const bytes=await readFile(resolve(dirname(file),p.path));
    if(createHash("sha256").update(bytes).digest("hex")!==p.sha256)fail("export_hash_mismatch");
    const value=JSON.parse(bytes.toString("utf8"));
    if(value.pack!==p.pack)fail("export_pack_mismatch");
    exports.push(value);
  }
  const report=auditOriginExports(exports);
  const fd=await open(resolve(outputPath),"wx",0o600);
  try{await fd.writeFile(JSON.stringify(report,null,2)+"\n");await fd.sync();}finally{await fd.close();}
  return {format:report.format,scope:report.scope,certification:report.certification,aggregate:report.aggregate};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const a=process.argv.slice(2);
  if(a.length!==4||a[0]!=="--manifest"||a[2]!=="--output")throw Error("Use --manifest <private JSON> --output <new private JSON>");
  try{console.log(JSON.stringify(await auditPrivateManifest(a[1],a[3]),null,2));}
  catch(e){console.error("Offline origin audit refused: "+(typeof e.message==="string"&&/^[a-z_]+$/.test(e.message)?e.message:"private_input_or_output_error"));process.exitCode=1;}
}
