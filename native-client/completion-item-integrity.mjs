// Operation-scoped integrity of the native AdvancementManager's own change set.
// No publisher certification, no replacement of the native writer, no CAS.
import {nativeValueDigest} from "./native-projection-values.mjs";
import {exactOwnedRef,checkRuntimeSource} from "./source-policy.mjs";

const idOf=item=>item?.id;
function index(items){
 const result=new Map();
 for(const item of items){
  const id=idOf(item);
  if(typeof id!=="string"||!id||result.has(id))throw Error("Native completion item identity unavailable");
  result.set(id,item);
 }
 return result;
}
const digest=(item,ordinary)=>nativeValueDigest(ordinary?item.toObject():item._source);

export function captureCompletionItems(actor,clone,{ordinary=false}={}){
 const original=index(actor.items), final=index(clone.items), snapshots=[], records=[];
 for(const [id,item] of final){
  const fingerprint=digest(item,ordinary),old=original.get(id);
  snapshots.push({id,item,fingerprint,ref:exactOwnedRef(item)});
  if(old&&digest(old,ordinary)===fingerprint)continue;
  const uuid=exactOwnedRef(item);
  if(!uuid)throw Error("native_completion_exact_document_unavailable");
  records.push({item,uuid,type:item.type,domain:["class","race","background"].includes(item.type)?"sources":"grants"});
 }
 return {clone,ordinary,original,final,snapshots,changed:records};
}

export function assertCompletionItems(capture,clone){
 if(clone!==capture.clone)throw Error("Native completion clone changed");
 const now=index(clone.items);
 if(now.size!==capture.final.size||capture.snapshots.some(({id,item,fingerprint,ref})=>
   now.get(id)!==item||exactOwnedRef(item)!==ref||digest(item,capture.ordinary)!==fingerprint))
  throw Error("Native completion clone changed");
}

export function prepareCompletionItemChecks({actor,clone,changes,ordinary=false,user,
  currentUser=()=>game.user,resolve=uuid=>fromUuid(uuid),check=checkRuntimeSource,canContinue=()=>true,
  visiblePack=(doc,user)=>game.packs.get(doc.pack)?.testUserPermission?.(user,"OBSERVER")}){
 const role=user?.role, userId=user?.id;
 const capture=captureCompletionItems(actor,clone,{ordinary});
 const {original,final,snapshots,changed:records}=capture;
 // D&D5e 6.1.0 #complete constructs these arrays from clone.toObject().items.
 // Ordinary mode compares that actual serialized payload, not prepared DataModels.
 // Preserve every field: unsupported representations still fail closed.
 let payload,changeSetDigest;
 if(ordinary){
  if(!Array.isArray(changes?.toCreate)||!Array.isArray(changes.toUpdate)||!Array.isArray(changes.toDelete))
   throw Error("Native completion change set unavailable");
  changeSetDigest=nativeValueDigest(changes);
  payload=new Map();
  for(const [kind,rows] of [["create",changes.toCreate],["update",changes.toUpdate]]){
   for(const row of rows){
    if(typeof row?._id!=="string"||payload.has(row._id)||!final.has(row._id)||
       original.has(row._id)!==(kind==="update"))throw Error("Native completion change set identity mismatch");
    payload.set(row._id,nativeValueDigest(row));
   }
  }
  const deleted=new Set(changes.toDelete);
  if(payload.size!==final.size||deleted.size!==changes.toDelete.length||
     [...deleted].some(id=>!original.has(id)||final.has(id))||
     [...original.keys()].some(id=>!final.has(id)&&!deleted.has(id)))
   throw Error("Native completion change set identity mismatch");
 }
 if(ordinary&&snapshots.some(({id,fingerprint})=>payload.get(id)!==fingerprint))
  throw Error("Native completion serialized item mismatch");
 // A new/removed/replaced clone item is also drift, including a previously unchanged item.
 function recheck(){
  if(!canContinue()||currentUser()!==user||user?.id!==userId||user?.role!==role)throw Error("Native completion permission or session changed");
  assertCompletionItems(capture,clone);
 }
 // At the first database boundary the original hook payload must still match.
 // Subsequent native database calls may consume or mutate those argument objects;
 // continue guarding the clone and source identities, not an already used payload.
 let first=true;
 function recheckPayload(){
  if(ordinary&&first&&nativeValueDigest(changes)!==changeSetDigest)
   throw Error("Native completion change set changed");
 }
 return async()=>{
  recheck();
  recheckPayload();
  const sources=[];
  for(const {item,uuid,type,domain} of records){
   const doc=await resolve(uuid);
   recheck();
   if(!doc||doc.uuid!==uuid||doc.type!==type||exactOwnedRef(item)!==uuid||!doc.testUserPermission?.(user,"OBSERVER")||!visiblePack(doc,user))
    throw Error("Native completion exact document unavailable");
   const proof=await check(doc,uuid,user,domain,type);
   if(proof.blocking)throw Error("native_completion_"+proof.code);
   recheck();
   sources.push({doc,uuid,type});
  }
  // Previous rows may have changed while a later source read was pending.
  recheck();
  recheckPayload();
  for(const {doc,uuid,type} of sources)
   if(doc.uuid!==uuid||doc.type!==type||!doc.testUserPermission?.(user,"OBSERVER")||!visiblePack(doc,user))
    throw Error("Native completion source permission changed");
  first=false;
 };
}
