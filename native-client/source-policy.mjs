// Server-owned proof catalogue is checked in the caller's native client at each use.
import {STATUS,report} from "./rules-compliance.mjs";
import {spellBookDeclaration,ALLOWED_SPELL_BOOKS} from "./rules-admission.mjs";
import {checkRawItemProof,rawItemDigest} from "./workspace-proof-preflight.mjs";
import {nativeValueDigest,NATIVE_VALUE_FORMAT} from "./native-projection-values.mjs";
import {verifyNativeObservation,readServerItem} from "./native-projection-proof.mjs";
const OLD=new Set(["dnd5e.classes","dnd5e.subclasses","dnd5e.races","dnd5e.backgrounds","dnd5e.classfeatures","dnd5e.spells","dnd5e.items","dnd5e.monsterfeatures"]);
const UUID=/^Compendium\.([^.]+)\.([^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const SHA=/^[a-f0-9]{64}$/;
let catalogue=null, approved=new Map(),boundIdentity=null,sourceMode="certified";
export const SOURCE_MODES=Object.freeze(["certified","native-declared"]);
export function validateSourceMode(mode){
 if(!SOURCE_MODES.includes(mode))throw Error("Invalid server native source mode");
 return mode;
}
const diagnostic=(code,status=STATUS.UNKNOWN,extra={})=>({code,status,blocking:status!==STATUS.OK,...extra});
export function setNativeCatalogue(value,worldId,identity=null,mode="certified"){
  catalogue=null;approved.clear();boundIdentity=null;sourceMode="certified";
  validateSourceMode(mode);
  if(value!==null && (value?.version!==2||value.world_id!==worldId||!SHA.test(value.revision??"")||!Array.isArray(value.entries)||!value.coverage))throw new Error("Native operator catalogue required for this world.");
  catalogue=value;boundIdentity=identity;approved=new Map((value?.entries??[]).map(e=>[e.uuid,e]));
  if(value&&approved.size!==value.entries.length){catalogue=null;approved.clear();throw new Error("Duplicate operator catalogue UUID.");}
  sourceMode=mode;
}
export function nativeCatalogueRevision(){return catalogue?.revision??null;}
export function spellCatalogueRequired(){return sourceMode==="certified";}
 // Configuration only; does not certify any operation or document.
export function nativeSourcePolicyMetadata(){
 const certification=spellCatalogueRequired()?"required":"not_claimed";
 return {mode:sourceMode,spell_policy:sourceMode,spell_books:[...ALLOWED_SPELL_BOOKS],
  spell_certification:certification,non_spell_certification:certification,
  scope:"server_policy_configuration_not_operation_certification"};
}
// Discovery only: never authorizes an index row or a mutation.
export function runtimeSpellCandidate(uuid){return sourceMode==="native-declared"?UUID.test(uuid??""):reviewedSpellCandidate(uuid);}
export function sourceDeclaration(doc,uuid,user){
  if(!doc?.pack||doc.uuid!==uuid||!doc.testUserPermission?.(user,"OBSERVER"))return diagnostic("exact_source_unavailable");
  const edition=doc._source?.system?.source?.rules;
  if(edition==="2014"||OLD.has(typeof doc.pack==="string"?doc.pack:doc.pack?.collection))return diagnostic("source_legacy_edition",STATUS.FAIL);
  if(edition!=="2024")return diagnostic("source_edition_unverified");
  return diagnostic("source_edition_declared",STATUS.OK,{scope:"declared_native_metadata_only"});
}
export function covered(uuid,domain){
  const c=catalogue?.coverage?.[domain];
  return c?.status==="reviewed_complete"&&c.uuids.includes(uuid);
}
export function reviewedSpellCandidate(uuid){
  return approved.get(uuid)?.type==="spell"&&covered(uuid,"spells");
}
async function checkOne(doc,uuid,user,domain,runtime,expectedType){
  const declared=sourceDeclaration(doc,uuid,user);
  if(declared.blocking)return declared;
  const m=UUID.exec(uuid??"");
  if(!catalogue||runtime?.world?.id!==catalogue.world_id||runtime.user!==user||
     (!boundIdentity||user?.id!==boundIdentity.userId||Number(user.role)!==Number(boundIdentity.role)||!SHA.test(boundIdentity.profileDigest??"")||boundIdentity.profileDigest!==catalogue.profileDigest)||
     (runtime.version??runtime.release?.version)!==catalogue.foundryVersion||runtime.system?.version!==catalogue.systemVersion)
     return diagnostic("operator_catalogue_context_unverified");
  if(!m||!runtime.packs?.get(m[1]+"."+m[2])?.testUserPermission?.(user,"OBSERVER"))
     return diagnostic("source_pack_permission");
  if(expectedType&&doc.type!==expectedType)return diagnostic("source_type_mismatch",STATUS.FAIL);
  const e=approved.get(uuid);
  if(!e||!Object.hasOwn(e,"exportKey")||!covered(uuid,domain)||(doc.type==="spell"&&!covered(uuid,"spells")))
     return diagnostic("source_not_reviewed_in_domain");
  if(!e.nativeProjection||!Array.isArray(e.exportEffectKeys))return diagnostic("native_projection_unqualified");
  const revision=catalogue,identity=boundIdentity;
  let serverRaw;
  try{serverRaw=await verifyNativeObservation({runtime,user,uuid,doc,entry:e});}
  catch(error){return diagnostic(error.proofCode??"server_raw_read_unverified");}
  if(catalogue!==revision||boundIdentity!==identity||runtime.user!==user||Number(user.role)!==Number(identity.role)||
     !runtime.packs?.get(m[1]+"."+m[2])?.testUserPermission?.(user,"OBSERVER"))
    return diagnostic("source_context_changed");
  const proof=checkRawItemProof({doc,entry:e,requestedUuid:uuid,user,serverRaw});
  if(proof.status!=="raw_consistent")return diagnostic(proof.reason,proof.status==="refused"?STATUS.FAIL:STATUS.UNKNOWN);
  return diagnostic("runtime_source_verified",STATUS.OK,{scope:"server_raw_and_reviewed_native_projection_observed_not_cas",runtimeAdmission:true,revision:catalogue.revision});
}
// Ordinary use accepts an exact caller-visible installed 2024 document,
// not an assertion of publisher authenticity or independently reviewed mechanics.
// The four-book restriction applies to every spell, regardless of operation domain.
function checkDeclaredNative(doc,uuid,user,domain,runtime,expectedType){
 const identity=boundIdentity,m=UUID.exec(uuid??"");
 if(!identity||!user?.id||user.id!==identity.userId||Number(user.role)!==Number(identity.role)||
    runtime?.user!==user||runtime.world?.id!==identity.worldId||!SHA.test(identity.profileDigest??""))
  return diagnostic("native_source_context_unverified");
 if(!m||doc?.pack!==m[1]+"."+m[2]||runtime.packs?.get(doc.pack)?.documentName!=="Item"||!runtime.packs?.get(doc.pack)?.testUserPermission?.(user,"OBSERVER"))
  return diagnostic("source_pack_permission");
 if(!["sources","grants","equipment","imports","spells"].includes(domain)||!doc.type||(domain==="spells"&&doc.type!=="spell"))
  return diagnostic("native_source_domain_unverified");
 if((doc.id!==undefined&&doc.id!==m[3])||doc._source?._id!==m[3]||doc._source?.type!==doc.type)
  return diagnostic("source_type_or_id_mismatch",STATUS.FAIL);
 if(expectedType&&doc.type!==expectedType)return diagnostic("source_type_mismatch",STATUS.FAIL);
 const declared=sourceDeclaration(doc,uuid,user);
 if(declared.blocking)return declared;
 const preparedEdition=doc.system?.source?.rules;
 if(preparedEdition && preparedEdition!=="2024")return diagnostic("source_edition_contradiction",STATUS.FAIL);
 const book=doc.type==="spell"?spellBookDeclaration(doc):null;
 if(book?.blocking)return book;
 return diagnostic("native_source_declared",STATUS.OK,{scope:"exact_installed_identity_and_declared_metadata_only",
  ...(book?{declaredBook:book.observed}:{}),runtimeAdmission:false,certified:false,sourceMode:"native-declared"});
}
// One authenticated caller read at the operation boundary; no catalogue, digest,
// triple projection or publisher equivalence is required in declared mode.
// The server read detects observed identity/metadata drift, not an external
// concurrent update after the read (there is no compare-and-swap).
async function checkDeclaredAtUse(doc,uuid,user,domain,runtime,expectedType){
 const initial=checkDeclaredNative(doc,uuid,user,domain,runtime,expectedType);
 if(initial.blocking)return initial;
 const identity=boundIdentity, m=UUID.exec(uuid), type=doc.type;
 let raw;
 try{raw=await readServerItem(runtime,user,uuid);}catch{return diagnostic("native_source_current_read_unverified");}
 if(sourceMode!=="native-declared"||boundIdentity!==identity)return diagnostic("source_context_changed");
 const after=checkDeclaredNative(doc,uuid,user,domain,runtime,expectedType);
 if(after.blocking)return after;
 const local=doc._source;
 if(raw?._id!==m[3]||raw.type!==type||doc.type!==type||raw.system?.source?.rules!=="2024"||
    (raw._stats?.modifiedTime??null)!==(local._stats?.modifiedTime??null)||
    (raw.system?.identifier??null)!==(local.system?.identifier??null)||
    (type==="spell"&&raw.system?.level!==local.system?.level))
  return diagnostic("native_source_current_metadata_changed",STATUS.FAIL);
 if(type==="spell"){
  const declared=spellBookDeclaration({_source:raw});
  if(declared.blocking)return declared;
  if(declared.observed!==after.declaredBook||initial.declaredBook!==after.declaredBook)
   return diagnostic("native_source_current_book_changed",STATUS.FAIL);
 }
 return {...after,scope:"caller_raw_identity_and_declared_metadata_observed_not_cas"};
}
// Discovery can inspect a resolved native document without multiplying raw
// socket reads across the entire spell registry. No discovered option is
// sufficient to mutate; actual use always goes through checkRuntimeSource.
export function checkSpellDiscovery(doc,uuid,user,runtime=globalThis.game){
 if(sourceMode==="certified")return checkRuntimeSource(doc,uuid,user,"spells","spell",runtime);
 const result=checkDeclaredNative(doc,uuid,user,"spells",runtime,"spell");
 return result.blocking?result:{...result,scope:"candidate_discovery_only"};
}
// Each admission reads the server using the caller session. Index-only data cannot qualify.
export async function checkRuntimeSource(doc,uuid,user,domain="sources",expectedType,runtime=globalThis.game){
  if(sourceMode==="native-declared")
    return checkDeclaredAtUse(doc,uuid,user,domain,runtime,expectedType);
  const result=await checkOne(doc,uuid,user,domain,runtime,expectedType);
  if(result.blocking)return result;
  const e=approved.get(uuid);
  if(!e)return diagnostic("source_context_changed");
  if(e.origin==="verified_correction"){
    const old=approved.get(e.replaces),m=UUID.exec(e.replaces??"");
    const pack=m&&runtime.packs?.get(m[1]+"."+m[2]);
    let original;try{original=await pack?.getDocument?.(m[3])??pack?.get?.(m[3]);}catch{}
    if(old?.origin!=="official"||old.contentDigest!==e.originalContentDigest||old.type!==e.type||old.edition!==e.edition||old.book!==e.book||
       (await checkOne(original,e.replaces,user,domain,runtime,e.type)).blocking)
       return diagnostic("correction_original_live_unverified");
  }
  return result;
}
export function checkReviewedSpell(doc,uuid,user,runtime=globalThis.game){return checkRuntimeSource(doc,uuid,user,"spells","spell",runtime);}
export async function assertRuntimeSource(doc,uuid,user,domain,expectedType,runtime){
 const d=await checkRuntimeSource(doc,uuid,user,domain,expectedType,runtime);
 if(d.blocking)throw new Error("Runtime provenance: "+d.code);
 return doc;
}
export function exactOwnedRef(item){
 const refs=[...new Set([item?._stats?.compendiumSource,item?.flags?.dnd5e?.sourceId].filter(Boolean))];
 return refs.length===1&&UUID.test(refs[0])?refs[0]:null;
}
// D&D5e 6.1.0 UsesField stores spent separately from the formula max and
// recovery. ActivitiesTemplate._resetData explicitly resets these two paths.
// Native spending/recovery is state, not publisher mechanics or a claim that
// a particular historical expenditure occurred. Never omit max/recovery,
// consumption targets, formulas, IDs, effects or arbitrary nested fields.
function mutableSpellSystem(rawSystem){
 const system={...rawSystem};
 const usesState=uses=>{
   if(!uses||typeof uses!=="object"||Array.isArray(uses)||!Object.hasOwn(uses,"spent"))return uses;
   if(!Number.isInteger(uses.spent)||uses.spent<0)throw Error("Invalid native spent state");
   const {spent,...mechanics}=uses;return mechanics;
 };
 if(Object.hasOwn(system,"uses"))system.uses=usesState(system.uses);
 if(system.activities&&typeof system.activities==="object"&&!Array.isArray(system.activities)){
   system.activities=Object.fromEntries(Object.entries(system.activities).map(([id,a])=>
     [id,a&&typeof a==="object"&&Object.hasOwn(a,"uses")?{...a,uses:usesState(a.uses)}:a]));
 }
 return system;
}
// Explicit class-spell acquisition state from spellbook.mjs. Preserve the
// raw mechanics and effects; only native-declared 6.1.0 spending state differs.
function spellMechanics(raw,{nativeSpent=false}={}){
 const system=nativeSpent?mutableSpellSystem(raw?.system):{...raw?.system};
 for(const k of ["sourceItem","method","prepared"])delete system[k];
 const flags={...raw?.flags};
 if(flags.dnd5e){
   flags.dnd5e={...flags.dnd5e};
   for(const k of ["sourceId","advancementOrigin","advancementRoot","cachedFor"])delete flags.dnd5e[k];
   if(!Object.keys(flags.dnd5e).length)delete flags.dnd5e;
 }
 return {type:raw?.type,system,effects:raw?.effects??[],flags};
}
export function checkOwnedSpellMechanics(item,source,{typed=false,nativeSpent=false}={}){
 try{
   if(typed){nativeValueDigest(item._source);nativeValueDigest(source._source);}
   const a=item._source.system,b=source._source.system;
   // Method/sourceItem changes affect consumption and are not an unrestricted exception.
   // Only the explicit native class acquisition workflow may change these two fields.
   if(a.method!==b.method||a.sourceItem!==b.sourceItem){
     const m=/^class:([^:]+)$/.exec(a.sourceItem??"");
     const cls=m&&item.parent?.spellcastingClasses?.[m[1]];
     const sc=cls?.spellcasting??cls?.system?.spellcasting;
     if(!cls||a.method!==sc?.type)return false;
   }
   if(a.prepared!==b.prepared&&!Object.values(globalThis.CONFIG?.DND5E?.spellPreparationStates??{}).some(s=>s.value===a.prepared))return false;
   const digest=typed?nativeValueDigest:rawItemDigest;
   return digest(spellMechanics(item._source,{nativeSpent}))===digest(spellMechanics(source._source,{nativeSpent}));
 }
 catch{return false;}
}
// A native Cast spell is not a copy of the unmodified compendium Item:
// CastActivity#getCachedSpellData adds an enchantment and a sourceItem.
// Prove the exact native link and compare the actual generated mechanical
// payload. Never infer equivalence from cachedFor, a name or an alias.
function linkedCastContext(item,activity,uuid,user){
 try{
   if(globalThis.game?.system?.version!=="6.1.0"||!activity||activity.type!=="cast"||
      activity.spell?.uuid!==uuid)return null;
   const linked=item.system?.linkedActivity, parent=item.parent;
   if(!linked||linked.type!=="cast"||linked.spell?.uuid!==uuid||
      !linked.relativeUUID||linked.relativeUUID!==activity.relativeUUID||
      linked.relativeUUID!==item._source?.flags?.dnd5e?.cachedFor||
      linked.relativeUUID!==item.flags?.dnd5e?.cachedFor)return null;
   const owner=linked.item,original=activity.item,actor=original?.parent;
   const authorized=(doc,container,act)=>doc&&container&&doc.type!=="spell"&&doc.isOwner&&
     (typeof doc.testUserPermission!=="function"||doc.testUserPermission(user,"OWNER"))&&
     doc.parent===container&&container.items?.get?.(doc.id)===doc&&
     doc.system?.activities?.get?.(act.id)===act&&act.item===doc;
   if(!authorized(owner,parent,linked)||!authorized(original,actor,activity)||
      owner.id!==original.id||!actor.id||actor.id!==parent.id||
      linked.id!==activity.id||!exactOwnedRef(owner)||exactOwnedRef(owner)!==exactOwnedRef(original)||
      typeof linked.getCachedSpellData!=="function"||
      nativeValueDigest(linked.toObject())!==nativeValueDigest(activity.toObject()))return null;
   return linked;
 }catch{return null;}
}
function castCacheMechanics(raw){
 nativeValueDigest(raw);
 // Top-level document identity/stats are separately checked as exact lineage.
 // Retain every effect (including its identity), flag, method, preparation
 // and sourceItem; only the two native spent counters are mutable.
 return {type:raw.type,system:mutableSpellSystem(raw.system),effects:raw.effects??[],flags:raw.flags??{}};
}
async function checkNativeCastCache(item,source,user,resolve,domain,activity,stillOwned){
 const uuid=source.uuid,linked=linkedCastContext(item,activity,uuid,user);
 if(!linked)return diagnostic("embedded_cast_context_unverified");
 try{
   const snapshot=nativeValueDigest(item._source),configuration=nativeValueDigest(linked.toObject());
   const unchanged=()=>stillOwned()&&linkedCastContext(item,activity,uuid,user)===linked&&
     nativeValueDigest(item._source)===snapshot&&nativeValueDigest(linked.toObject())===configuration;
   const owner=activity.item;
   const parentDomain=["weapon","equipment","consumable","tool","loot","container"].includes(owner.type)?"equipment":"grants";
   const parentProof=await checkRuntimeOwned(owner,user,resolve,parentDomain);
   if(parentProof.blocking)return parentProof;
   if(!unchanged())return diagnostic("embedded_cast_context_changed");
   const expected=await linked.getCachedSpellData();
   if(!unchanged())return diagnostic("embedded_cast_context_changed");
   if(expected?.type!=="spell"||expected._stats?.compendiumSource!==uuid||
      expected.flags?.dnd5e?.cachedFor!==linked.relativeUUID||
      nativeValueDigest(castCacheMechanics(item._source))!==nativeValueDigest(castCacheMechanics(expected)))
     return diagnostic("embedded_cast_mechanics_unverified");
   const fresh=await checkRuntimeSource(source,uuid,user,domain,"spell");
   if(fresh.blocking)return fresh;
   if(!unchanged())return diagnostic("embedded_cast_context_changed");
   return {...fresh,scope:"exact_native_cast_cache_observed_not_cas"};
 }catch{return diagnostic("embedded_cast_mechanics_unverified");}
}
// Native grant projection, not a reconstruction of rules or historical eligibility.
// The current exact owned advancement record must agree with the exact installed
// parent configuration. Delegate the transformation to SpellConfigurationData.
function grantContext(item,uuid,user){
 try{
   const actor=item.parent, origin=item.flags?.dnd5e?.advancementOrigin;
   if(!actor||!item.id||typeof origin!=="string"||origin!==item._source?.flags?.dnd5e?.advancementOrigin)return null;
   const parts=origin.split(".");
   if(parts.length!==2||parts.some(v=>!v))return null;
   const [parentId,advId]=parts,parent=actor.items?.get?.(parentId);
   if(!parent||parent.type==="spell"||!parent.isOwner||parent.parent!==actor||
      (typeof parent.testUserPermission==="function"&&!parent.testUserPermission(user,"OWNER")))return null;
   const parentUuid=exactOwnedRef(parent),adv=parent.system?.advancement?.get?.(advId);
   const root=parent.flags?.dnd5e?.advancementRoot??origin;
   if((parent.flags?.dnd5e?.advancementRoot??null)!==(parent._source?.flags?.dnd5e?.advancementRoot??null)||
      item.flags?.dnd5e?.advancementRoot!==root||item._source?.flags?.dnd5e?.advancementRoot!==root||
      item.flags?.dnd5e?.sourceId!==uuid||item._source?.flags?.dnd5e?.sourceId!==uuid)return null;
   const kind=adv?.constructor?.typeName,config=adv?.configuration?.spell;
   if(!parentUuid||adv?.id!==advId||adv.item!==parent||
      !["ItemGrant","ItemChoice"].includes(kind)||config?.item!==parent||
      typeof config.applySpellChanges!=="function")return null;
   const value=adv.value?.toObject?.()??adv.value;
   if(kind==="ItemGrant"){
     if(value?.added?.[item.id]!==uuid||
       !Array.from(adv.configuration.items??[]).some(e=>e.uuid===uuid))return null;
   }else{
     const rows=Object.entries(value?.added??{}).filter(([,m])=>m&&Object.hasOwn(m,item.id));
     if(rows.length!==1||!/^[0-9]+$/.test(rows[0][0])||rows[0][1][item.id]!==uuid)return null;
   }
   const abilities=Array.from(config.ability??[]);
   if(value?.ability!=null&&value.ability!==""&&!abilities.includes(value.ability))return null;
   if(abilities.length>1&&!abilities.includes(value?.ability))return null;
   const configuration=adv.toObject()?.configuration;
   if(!configuration)return null;
   return {actor,parent,parentUuid,adv,config,configuration,kind,origin,root,ability:value?.ability};
 }catch{return null;}
}
// Only identifiers generated by the native transformation may be re-bound.
// Each must be a new Forward activity to an exact original activity ID and
// match exactly one new owned Forward. No matching by name, no omitted
// mechanical fields, no changes to original activity/effect identifiers.
// This establishes current structure, not historical identity or certification.
function bindNativeForwardIds(original,generated,owned){
 const before=original.system?.activities??{},after=generated.system?.activities??{},actual=owned.system?.activities??{};
 const valid=id=>typeof id==="string"&&/^[A-Za-z0-9]{16}$/.test(id);
 const added=Object.keys(after).filter(id=>!Object.hasOwn(before,id));
 const actualAdded=Object.keys(actual).filter(id=>!Object.hasOwn(before,id));
 if(added.length!==actualAdded.length)throw Error("native grant activity count changed");
 const bindings=new Map(),claimed=new Set();
 for(const id of added){
   const row=after[id],target=row?.activity?.id;
   if(!valid(id)||row._id!==id||row.type!=="forward"||!valid(target)||!Object.hasOwn(before,target))
     throw Error("unsupported native generated activity");
   const matches=actualAdded.filter(key=>valid(key)&&actual[key]?._id===key&&actual[key]?.type==="forward"&&actual[key]?.activity?.id===target);
   if(matches.length!==1||claimed.has(matches[0]))throw Error("native grant activity identity ambiguous");
   claimed.add(matches[0]);bindings.set(id,matches[0]);
 }
 // Re-key the newly generated rows on a detached payload before native schema
 // construction. References to anything other than the original target are
 // not rewritten; the complete normalized payload must still match.
 generated.system.activities=Object.fromEntries(Object.entries(after).map(([id,row])=>{
   const bound=bindings.get(id);
   return bound?[bound,{...row,_id:bound}]:[id,row];
 }));
}
async function checkNativeGrantSpell(item,source,user,resolve,domain,stillOwned){
 const uuid=source.uuid,ctx=grantContext(item,uuid,user);
 if(!ctx)return diagnostic("embedded_grant_context_unverified");
 try{
   const {parent,parentUuid,adv,config,origin,root,kind,ability}=ctx;
   const ownedDigest=nativeValueDigest(item._source);
   const advDigest=nativeValueDigest(adv.toObject()),sourceDigest=nativeValueDigest(source._source);
   const parentIdentifier=parent.system?.identifier,parentType=parent.type;
   // Only the grant context is a dependency of this spell projection. An
   // unrelated parent effect, resource or unserializable prepared field
   // is not a mechanical comparison of the spell; the exact parent source
   // admission and its native advancement configuration are still required.
   const unchanged=()=>{
     const now=grantContext(item,uuid,user);
     return stillOwned()&&now?.parent===parent&&now.parentUuid===parentUuid&&now.root===root&&
       now.adv===adv&&now.config===config&&parent.system?.identifier===parentIdentifier&&parent.type===parentType&&
       nativeValueDigest(item._source)===ownedDigest&&nativeValueDigest(adv.toObject())===advDigest&&
       nativeValueDigest(source._source)===sourceDigest;
   };
   const parentSource=await resolve(parentUuid);
   if(!unchanged())return diagnostic("embedded_grant_context_changed");
   const parentDomain=["class","race","background"].includes(parent.type)?"sources":"grants";
   const parentProof=await checkRuntimeSource(parentSource,parentUuid,user,parentDomain,parent.type);
   if(parentProof.blocking)return parentProof;
   if(!unchanged())return diagnostic("embedded_grant_context_changed");
   const sourceAdv=parentSource.system?.advancement?.get?.(adv.id);
   const configurationDigest=nativeValueDigest(ctx.configuration);
   const sourceUnchanged=()=>parentSource.uuid===parentUuid&&parentSource.type===parentType&&
     parentSource.system?.identifier===parentIdentifier&&parentSource.system?.advancement?.get?.(adv.id)===sourceAdv&&
     sourceAdv?.constructor?.typeName===kind&&
     nativeValueDigest(sourceAdv?.toObject()?.configuration)===configurationDigest;
   if(!sourceUnchanged())return diagnostic("embedded_grant_configuration_unverified");
   if(kind==="ItemChoice"&&(typeof adv._validateItemType!=="function"||adv._validateItemType(source,{strict:false})!==true))
     return diagnostic("embedded_grant_choice_unverified");
   if(!unchanged())return diagnostic("embedded_grant_context_changed");
   // Same native clone/flag contract as Advancement#createItemData, but do
   // not invoke its lifecycle hook or execute an advancement on a live actor.
   const stats=game.items.fromCompendium(source)?._stats;
   if(!stats||stats.compendiumSource!==uuid||typeof source.clone!=="function")
     return diagnostic("embedded_grant_projection_unavailable");
   const expected=source.clone({_id:item.id,_stats:stats,
     "flags.dnd5e.sourceId":uuid,"flags.dnd5e.advancementOrigin":origin,
     "flags.dnd5e.advancementRoot":root},{keepId:true}).toObject();
   if(expected._id!==item.id||expected.type!=="spell"||
      expected.flags?.dnd5e?.sourceId!==uuid||expected.flags?.dnd5e?.advancementOrigin!==origin)
     return diagnostic("embedded_grant_projection_unavailable");
   const original=structuredClone(expected);
   config.applySpellChanges(expected,{ability});
   bindNativeForwardIds(original,expected,item._source);
   const ItemClass=globalThis.CONFIG?.Item?.documentClass;
   if(typeof ItemClass!=="function")return diagnostic("embedded_grant_projection_unavailable");
   const projected=new ItemClass(expected);
   if(projected.id!==item.id||projected.type!=="spell"||
      nativeValueDigest(castCacheMechanics(projected._source))!==nativeValueDigest(castCacheMechanics(item._source)))
     return diagnostic("embedded_grant_mechanics_unverified");
   if(!unchanged()||!sourceUnchanged())return diagnostic("embedded_grant_context_changed");
   const freshParent=await checkRuntimeSource(parentSource,parentUuid,user,parentDomain,parent.type);
   if(freshParent.blocking)return freshParent;
   const fresh=await checkRuntimeSource(source,uuid,user,domain,"spell");
   if(fresh.blocking)return fresh;
   if(!unchanged()||!sourceUnchanged())return diagnostic("embedded_grant_context_changed");
   return {...fresh,scope:"current_native_grant_projection_observed_not_historical_or_cas"};
 }catch{return diagnostic("embedded_grant_mechanics_unverified");}
}
export async function checkRuntimeOwned(item,user,resolve,domain="sources",{nativeCastActivity}={}){
 const uuid=exactOwnedRef(item),type=item?.type,id=item?.id,parent=item?.parent;
 const stillOwned=()=>uuid&&item?.isOwner&&item.type===type&&item.id===id&&item.parent===parent&&exactOwnedRef(item)===uuid&&
  (typeof item.testUserPermission!=="function"||item.testUserPermission(user,"OWNER"))&&
  (!id||typeof parent?.items?.get!=="function"||parent.items.get(id)===item);
 if(!stillOwned())return diagnostic("embedded_source_or_permission_unverified");
 let doc;try{doc=await resolve(uuid);}catch{}
 if(!stillOwned())return diagnostic("embedded_source_or_permission_changed");
 const d=await checkRuntimeSource(doc,uuid,user,domain,type);
 if(d.blocking)return d;
 if(!stillOwned())return diagnostic("embedded_source_or_permission_changed");
 if(item.system?.identifier!==doc.system?.identifier||
    (item.type==="spell"&&item.system?.level!==doc.system?.level))
   return diagnostic("embedded_mechanics_unverified",STATUS.UNKNOWN);
 if(item.type==="spell"){
   const cached=item.flags?.dnd5e?.cachedFor!==undefined||item._source?.flags?.dnd5e?.cachedFor!==undefined;
   // Direct use of a cached spell must not bypass the parent Cast activity's
   // consumption. A caller cannot provide this internal native object.
   if(cached){
     if(sourceMode!=="native-declared"||!nativeCastActivity)return diagnostic("embedded_cast_context_unverified");
     return checkNativeCastCache(item,doc,user,resolve,domain,nativeCastActivity,stillOwned);
   }
   const granted=item.flags?.dnd5e?.advancementOrigin!==undefined||item._source?.flags?.dnd5e?.advancementOrigin!==undefined;
   if(granted&&sourceMode==="native-declared"&&globalThis.game?.system?.version==="6.1.0")
     return checkNativeGrantSpell(item,doc,user,resolve,domain,stillOwned);
   if(!checkOwnedSpellMechanics(item,doc,{typed:sourceMode==="native-declared"||approved.get(uuid)?.nativeProjection?.valueFormat===NATIVE_VALUE_FORMAT,nativeSpent:sourceMode==="native-declared"&&globalThis.game?.system?.version==="6.1.0"}))
     return diagnostic("embedded_mechanics_unverified",STATUS.UNKNOWN);
 }
 return d;
}
export function sourceRefusal(d){
 return {status:"invalid_decision",compliance:{status:d.status,blocking:true,scope:"evaluated_constraints_only",diagnostics:[d]},errors:[d.code]};
}
export async function runtimeAdmissionReport(doc,uuid,user,type,domain="sources"){
 return report([await checkRuntimeSource(doc,uuid,user,domain,type)]);
}
export async function runtimeOwnedReport(item,user,resolve,domain="sources"){
 return report([await checkRuntimeOwned(item,user,resolve,domain)]);
}
