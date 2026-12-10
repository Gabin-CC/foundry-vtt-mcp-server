// Integration glue for Agent 2's read-only provenance predicates; no rule calculator.
import {checkProvenance,STATUS} from "./rules-compliance.mjs";
const OLD=new Set(["dnd5e.classes","dnd5e.subclasses","dnd5e.races","dnd5e.backgrounds","dnd5e.classfeatures","dnd5e.spells","dnd5e.items","dnd5e.monsterfeatures"]);
let catalogue=null, approved=new Map();
export function setNativeCatalogue(value,worldId){
  if(value!==null && (value?.version!==1||value.world_id!==worldId||!Array.isArray(value.entries)))throw new Error("Native catalogue world mismatch.");
  catalogue=value;approved=new Map((value?.entries??[]).map(e=>[e.uuid,e]));
}
export function nativeCatalogueRevision(){return catalogue?.revision??null;}
export function sourceDeclaration(doc,uuid,user){
  if(!doc?.pack||doc.uuid!==uuid||!doc.testUserPermission?.(user,"OBSERVER"))return {code:"exact_source_unavailable",status:STATUS.UNKNOWN,blocking:true};
  const edition=doc._source?.system?.source?.rules;
  if(edition==="2014"||OLD.has(typeof doc.pack==="string"?doc.pack:doc.pack?.collection))return {code:"source_legacy_edition",status:STATUS.FAIL,blocking:true};
  if(edition!=="2024")return {code:"source_edition_unverified",status:STATUS.UNKNOWN,blocking:true};
  return {code:"source_edition_declared",status:STATUS.OK,blocking:false,scope:"declared_native_metadata_only"};
}
export function reviewedSpellCandidate(uuid){
  const e=approved.get(uuid);
  return !!e&&checkProvenance({requestedUuid:uuid,resolvedUuid:uuid,edition:e.edition,kind:"spell",evidence:e,book:e.book}).status===STATUS.OK;
}
export function checkReviewedSpell(doc,uuid,user){
  const declared=sourceDeclaration(doc,uuid,user);
  if(declared.blocking)return declared;
  const e=approved.get(uuid);
  if(doc.type!=="spell")return {code:"source_type_mismatch",status:STATUS.FAIL,blocking:true};
  return checkProvenance({requestedUuid:uuid,resolvedUuid:doc.uuid,edition:doc._source?.system?.source?.rules,kind:"spell",evidence:e,book:e?.book});
}
export function sourceRefusal(diagnostic){
  return {status:"invalid_decision",compliance:{status:diagnostic.status,blocking:true,scope:"evaluated_constraints_only",diagnostics:[diagnostic]},errors:[diagnostic.code]};
}
