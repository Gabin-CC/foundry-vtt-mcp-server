// Native admission needs two independent proofs: exact server bytes and a reviewed
// projection of the native object that will actually be passed to dnd5e.
import {rawItemDigest,withoutStorageKeys,liveItemProjection,canonical} from "./workspace-proof-preflight.mjs";
import {observeNativeTint} from "./projection-color-diagnostic.mjs";
import {NATIVE_VALUE_FORMAT,encodeNativeValue,decodeNativeValue,nativeValueDigest} from "./native-projection-values.mjs";
const UUID=/^Compendium\.([^.]+)\.([^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const SHA=/^[a-f0-9]{64}$/;
const own=(x,k)=>x!==null&&typeof x==="object"&&Object.hasOwn(x,k);
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const pointer=k=>String(k).replaceAll("~","~0").replaceAll("/","~1");
const valueHash=(present,value)=>present?rawItemDigest(value):null;
// Include all fields, including module flags, activity fields, effect changes, arrays
// and order. A missing value is distinct from null. No wildcard allowlists.
export function exactDifferences(before,after,path=""){
 const out=[];
 function walk(a,b,p,ha=true,hb=true){
  if(ha&&hb&&rawItemDigest(a)===rawItemDigest(b))return;
  if(ha&&hb&&plain(a)&&plain(b)){
   for(const k of [...new Set([...Object.keys(a),...Object.keys(b)])].sort())
    walk(a[k],b[k],p+"/"+pointer(k),own(a,k),own(b,k));
  }else if(ha&&hb&&Array.isArray(a)&&Array.isArray(b)&&a.length===b.length){
   for(let i=0;i<a.length;i++)walk(a[i],b[i],p+"/"+i);
  }else out.push({path:p,before:valueHash(ha,a),after:valueHash(hb,b)});
 }
 walk(canonical(before),canonical(after),path);return out;
}
function mechanicsIdentity(value){
 const effectIds=(value.effects??[]).map(e=>e._id);
 const activities=value.system?.activities??{};
 const activityIds=Array.isArray(activities)?activities.map(a=>a._id):Object.keys(activities);
 for(const ids of [effectIds,activityIds])if(ids.some(id=>typeof id!=="string"||!id)||new Set(ids).size!==ids.length)throw new Error("Ambiguous native mechanics identity");
 return {effects:[...effectIds].sort(),activities:[...activityIds].sort()};
}
export function nativeProjection(raw,source,serialized,prepared){
 // Storage keys are allowed only at the two proven positions in the CLI export.
 // Native snapshots themselves are hashed without any exclusions.
 const original=withoutStorageKeys(raw);
 const identity=rawItemDigest(mechanicsIdentity(original));
 for(const view of [source,serialized,prepared])if(rawItemDigest(mechanicsIdentity(view))!==identity)throw new Error("Native activity or effect identity changed");
 const differences=[
  ...exactDifferences(original,source).map(d=>({view:"source",...d})),
  ...exactDifferences(original,serialized).map(d=>({view:"serialized",...d})),
  ...exactDifferences(original,prepared).map(d=>({view:"prepared",...d}))
 ];
 return {sourceDigest:rawItemDigest(source),nativeDigest:rawItemDigest(serialized),preparedDigest:rawItemDigest(prepared),
  differences,differenceDigest:rawItemDigest(differences)};
}
// v2 accepts only the explicitly encoded plain-data subset. Native types
// outside that subset remain refused; there is no JSON fallback or coercion.
function typedDifferences(before,after,path=""){
 const out=[];
 function walk(a,b,p,ha=true,hb=true){
  if(ha&&hb&&nativeValueDigest(a)===nativeValueDigest(b))return;
  if(ha&&hb&&plain(a)&&plain(b)&&Object.getPrototypeOf(a)===Object.getPrototypeOf(b)){
   for(const k of [...new Set([...Object.keys(a),...Object.keys(b)])].sort())
    walk(a[k],b[k],p+"/"+pointer(k),own(a,k),own(b,k));
  }else if(ha&&hb&&Array.isArray(a)&&Array.isArray(b)&&a.length===b.length){
   for(let i=0;i<a.length;i++)walk(a[i],b[i],p+"/"+i);
  }else out.push({path:p,before:ha?nativeValueDigest(a):null,after:hb?nativeValueDigest(b):null});
 }
 walk(before,after,path);return out;
}
function strictIdentity(value){
 const activities=value.system?.activities??{};
 if(!Array.isArray(activities)){
  if(!plain(activities))throw Error("Unsupported activity identity");
  for(const [id,a] of Object.entries(activities)){
   if(!plain(a)||a._id!==undefined&&a._id!==id)throw Error("Conflicting activity identity");
  }
 }
 return mechanicsIdentity(value);
}
export function nativeTypedProjection(raw,source,serialized,prepared){
 const original=withoutStorageKeys(raw);
 const views=[source,serialized,prepared];
 // Validate and capture before inspecting identities; never invoke accessors.
 const snapshots=Object.fromEntries(["source","serialized","prepared"].map((k,i)=>[k,encodeNativeValue(views[i])]));
 const values=Object.values(snapshots).map(decodeNativeValue);
 const identity=rawItemDigest(strictIdentity(original));
 for(const view of values){
  if(view?._id!==raw._id||view.type!==raw.type||rawItemDigest(strictIdentity(view))!==identity)
   throw Error("Native activity, effect or Item identity changed");
 }
 const differences=values.flatMap((view,i)=>typedDifferences(original,view).map(d=>({view:["source","serialized","prepared"][i],...d})));
 return {valueFormat:NATIVE_VALUE_FORMAT,snapshots,sourceDigest:nativeValueDigest(values[0]),nativeDigest:nativeValueDigest(values[1]),
  preparedDigest:nativeValueDigest(values[2]),differences,differenceDigest:rawItemDigest(differences)};
}
// Operator-only capture from an already authenticated native runtime. It is
// intentionally not an admission manifest and never fabricates review fields.
// A refusal includes the first typed-value blocker in each view for triage.
export function captureNativeProjectionEvidence(raw,source,serialized,prepared,{colorContext}={}){
 const views={source,serialized,prepared}, issues=[], snapshots={}, colorObservations=[];
 const original=withoutStorageKeys(raw);
 const identity=strictIdentity(original);
 for(const [view,value] of Object.entries(views)){
  try{
   snapshots[view]=encodeNativeValue(value);
   const v=decodeNativeValue(snapshots[view]);
   if(v?._id!==raw._id||v.type!==raw.type){
    issues.push({view,reason:"item_identity_changed",path:""});
   }else{
    const observed=strictIdentity(v);
    for(const category of ["effects","activities"]){
     const missing=identity[category].filter(id=>!observed[category].includes(id));
     const added=observed[category].filter(id=>!identity[category].includes(id));
     if(missing.length||added.length)issues.push({view,reason:"mechanics_identity_changed",category,missing,added});
    }
   }
  }catch(error){
   const path=error.projectionPath??"";
   issues.push({view,reason:error.projectionReason??"identity_or_shape_unverified",path});
   if(error.projectionReason==="non_plain_prototype"&&colorContext){
    const color=observeNativeTint(value,path,colorContext);
    if(color)colorObservations.push({view,...color});
   }
  }
 }
 const base={schema:"native-projection-capture-v2",valueFormat:NATIVE_VALUE_FORMAT,runtimeAdmission:false,mechanicalEquivalenceReviewed:false};
 if(issues.length)return {...base,status:"blocked",issues,
  // These are partial, exact snapshots of views that encoded successfully.
  // Never label the incomplete report as an admission or whole-view proof.
  partialSnapshots:snapshots,colorObservations};
 return {...base,status:"pending_independent_review",issues:[],...nativeTypedProjection(raw,source,serialized,prepared)};
}
export function qualifyNativeProjection(raw,record,{typed=false}={}){
 const views=typed?["source","serialized","prepared"].map(k=>decodeNativeValue(record?.snapshots?.[k])):[record?.source,record?.serialized,record?.prepared];
 const [source,serialized,prepared]=views;
 if(!record||!source||!serialized||!prepared||
    (typed?record.valueFormat!==NATIVE_VALUE_FORMAT||["source","serialized","prepared"].some(k=>Object.hasOwn(record,k)):Object.hasOwn(record,"valueFormat")||Object.hasOwn(record,"snapshots"))||record.mechanicalEquivalenceReviewed!==true||!Array.isArray(record.reviewedDifferences)||
    typeof record.reviewer!=="string"||!record.reviewer.trim()||
    typeof record.reviewRef!=="string"||!record.reviewRef.trim()||
    source._id!==raw._id||serialized._id!==raw._id||prepared._id!==raw._id||
    source.type!==raw.type||serialized.type!==raw.type||prepared.type!==raw.type)throw new Error("Native projection evidence missing");
 const p=(typed?nativeTypedProjection:nativeProjection)(raw,source,serialized,prepared);
 const expected=record.reviewedDifferences.map(({reason,...d})=>{
  if(typeof reason!=="string"||!reason.trim())throw new Error("Native difference unexplained");
  return d;
 });
 if(rawItemDigest(expected)!==p.differenceDigest)throw new Error("Native difference review mismatch");
 return {...(typed?{valueFormat:NATIVE_VALUE_FORMAT}:{}),sourceDigest:p.sourceDigest,nativeDigest:p.nativeDigest,preparedDigest:p.preparedDigest,differenceDigest:p.differenceDigest,reviewRef:record.reviewRef};
}
export function nativeProjectionMatches(raw,doc,qualification){
 try{
  if(!qualification||typeof doc?.toObject!=="function")return false;
  if(qualification.valueFormat!==undefined&&qualification.valueFormat!==NATIVE_VALUE_FORMAT)return false;
  const p=(qualification.valueFormat===NATIVE_VALUE_FORMAT?nativeTypedProjection:nativeProjection)(raw,doc._source,doc.toObject(),doc.toObject(false));
  return ["sourceDigest","nativeDigest","preparedDigest","differenceDigest"].every(k=>SHA.test(qualification[k]??"")&&qualification[k]===p[k]);
 }catch{return false;}
}
export function nativeProfileDigest(runtime,boot){
 const modules=[...(runtime.modules?.values?.()??[])].filter(m=>m.active).map(m=>({id:m.id,version:m.version})).sort((a,b)=>a.id.localeCompare(b.id));
 boot.checkAdapters?.();
 return rawItemDigest({foundry:runtime.version??runtime.release?.version,system:runtime.system.version,modules,loaded:boot.loaded,skipped:[...boot.skipped].sort(),...(boot.adapters?.length?{adapters:[...boot.adapters].sort()}:{})});
}
// Same socket that booted the caller's native client. Never elevate or use a
// different session. No broad list query, no cache, no alternate API fallback.
export async function readServerItem(runtime,user,uuid,{timeoutMs=10000}={}){
 const m=UUID.exec(uuid??"");
 const socket=runtime?.socket, socketId=socket?.id, role=user?.role, userId=user?.id,world=runtime?.world?.id;
 const packId=m&&m[1]+"."+m[2], pack=packId&&runtime.packs?.get(packId);
 const valid=()=>m&&userId&&runtime.user===user&&user.id===userId&&user.role===role&&runtime.world?.id===world&&
  runtime.socket===socket&&socket?.connected&&socketId&&socket.id===socketId&&
  runtime.packs?.get(packId)===pack&&pack?.documentName==="Item"&&pack.testUserPermission?.(user,"OBSERVER");
 if(!valid())throw new Error("Raw server caller or pack unavailable");
 const operation={action:"get",documentName:"Item",broadcast:false,pack:packId,query:{_id:m[3]},index:false};
 let timer;
 const response=await new Promise((resolve,reject)=>{
  timer=setTimeout(()=>reject(new Error("Raw server read timeout")),timeoutMs);
  try{socket.emit("modifyDocument",{type:"Item",action:"get",broadcast:false,userId,operation},resolve);}catch(e){reject(e);}
 }).finally(()=>clearTimeout(timer));
 if(!valid()||response?.error||response?.action!=="get"||response?.type!=="Item"||response?.userId!==userId||
    response.operation?.pack!==packId||response.operation?.index===true||
    !Array.isArray(response.result)||response.result.length!==1||response.result[0]?._id!==m[3])
  throw new Error("Raw server response identity or permission unverified");
 return canonical(response.result[0]);
}
// Bracket the exact object with two authenticated server reads. Detect observed
// drift; this is not CAS and cannot exclude an external mutation after the read.
export async function verifyNativeObservation({runtime,user,uuid,doc,entry,read=readServerItem}){
 const initial=await read(runtime,user,uuid);
 if(rawItemDigest(liveItemProjection(initial,entry))!==entry.contentDigest)throw Object.assign(new Error("Server raw digest mismatch"),{proofCode:"server_raw_digest_mismatch"});
 if(!nativeProjectionMatches(initial,doc,entry.nativeProjection))throw Object.assign(new Error("Native projection unqualified"),{proofCode:"native_projection_mismatch"});
 const final=await read(runtime,user,uuid);
 if(rawItemDigest(initial)!==rawItemDigest(final)||!nativeProjectionMatches(final,doc,entry.nativeProjection))
  throw Object.assign(new Error("Concurrent raw or native change"),{proofCode:"concurrent_raw_or_native_change"});
 return final;
}
