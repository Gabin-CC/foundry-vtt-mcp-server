// Regulatory checks at the actual native choice point, not at final-sheet reconstruction.
import { STATUS as S, report } from "./rules-compliance.mjs";
import { admitDocument, canonicalRef, embeddedSource, issue } from "./rules-admission.mjs";
const RULE = "https://www.dndbeyond.com/sources/dnd/br-2024/feats";
const CAT = new Set(["origin","general","fightingStyle","epicBoon"]);
// Minimal independently reviewed Basic Rules predicates. More official predicates must be provided
// by the reviewed content catalogue, not inferred from absence of native prereq fields.
const ABILITY = Object.freeze({grappler:["str","dex"], "great-weapon-master":["str"]});
function score(actor,k) {
  const base=actor?._source?.system?.abilities?.[k]?.value, value=actor?.system?.abilities?.[k]?.value;
  return Number.isInteger(base)&&Number.isInteger(value)&&(base>=13)===(value>=13)?value:null;
}
export function featAcquisition(doc,actor,{level,category,context="choice",added=[]}={}) {
  const ds=[], subtype=doc.system?.type?.subtype, id=doc.system?.identifier;
  const add=(code,status,extra={})=>ds.push(issue(code,status,RULE,extra));
  if(!CAT.has(subtype)) add("feat_category_unverified",S.UNKNOWN);
  else {
    if(category && subtype!==category) add("feat_category_mismatch",S.FAIL,{observed:subtype,constraint:category});
    const minimum=subtype==="general"?4:subtype==="epicBoon"?19:0;
    if(minimum) add("feat_category_level",!Number.isInteger(level)?S.UNKNOWN:level>=minimum?S.OK:S.FAIL,{observed:level,constraint:minimum});
  }
  // Native Map is the authority for declared item and level constraints; compare canonical UUIDs
  // for nonrepeatability, including only native publisher aliases. Do not equate name/identifier.
  const validator=doc.system?.validatePrerequisites;
  if(typeof validator!=="function") add("feat_native_prerequisites_unavailable",S.UNKNOWN);
  else {
    let native;
    try { native=validator.call(doc.system,{actor,level,added}); } catch { /* explicit unknown */ }
    if(!(native instanceof Map)) add("feat_native_prerequisites_unavailable",S.UNKNOWN);
    else for(const [key,value] of native) add("feat_native_"+key,value?.valid===true?S.OK:value?.valid===false?S.FAIL:S.UNKNOWN);
  }
  const ref=canonicalRef(doc.uuid);
  const count=Array.from(actor?.items??[]).filter(i=>i.type==="feat"&&embeddedSource(i)===ref).length;
  if(count && doc.system?.prerequisites?.repeatable===false) add("feat_repeatability",S.FAIL,{observed:count});
  else if(count && doc.system?.prerequisites?.repeatable!==true) add("feat_repeatability_unverified",S.UNKNOWN);
  // A grant can confer a feature by its own rule. Never invent a requirement by category alone
  // for a mandatory grant; native choices already define the grant/selection context.
  if(subtype==="fightingStyle" && context==="choice" && !doc.system?.prerequisites?.items?.size)
    add("fighting_style_feature_unverified",S.UNKNOWN);
  if(Object.hasOwn(ABILITY,id)&&ABILITY[id]) {
    const keys=ABILITY[id], scores=keys.map(k=>score(actor,k));
    add("feat_ability_prerequisite",scores.some(v=>v!==null&&v>=13)?S.OK:scores.some(v=>v===null)?S.UNKNOWN:S.FAIL,
      {observed:Object.fromEntries(keys.map((k,i)=>[k,scores[i]])),constraint:{any:keys,minimum:13}});
  }
  // Native metadata does not represent every official ability/context prerequisite. The catalogue
  // adapter must eventually provide reviewed coverage; no self-declared flag can assert it.
  if(subtype==="general" && !Object.hasOwn(ABILITY,id) && id!=="ability-score-improvement")
    add("feat_official_ability_coverage_unverified",S.UNKNOWN,{scope:"official_coverage_pending",blocking:false});
  if(count && doc.system?.prerequisites?.repeatable===true)
    add("feat_conditional_repeatability_unverified",S.UNKNOWN,{scope:"official_coverage_pending",blocking:false});
  return report(ds.length?ds:[issue("feat_category_unverified",S.UNKNOWN,RULE)]);
}
export async function choiceAdmission(step,value,description,{user,resolve}={}) {
  const type=description.type, flow=step.flow, adv=flow.advancement;
  const refs=type==="ItemChoice"||type==="ItemGrant" ? value?.selected??[] :
    type==="Subclass"||type==="AbilityScoreImprovement"&&value?.type==="feat" ? [value?.uuid] : [];
  if(!Array.isArray(refs)||!refs.length) return [];
  const docs=[], ds=[];
  for(const uuid of refs) {
    let doc;
    try {doc=await resolve(uuid);}catch{}
    const admission=admitDocument(doc,uuid,user,type==="Subclass"?"subclass":type==="AbilityScoreImprovement"?"feat":undefined);
    ds.push(...admission.diagnostics.filter(d=>d.blocking));
    if(!admission.blocking) {
      if(type==="ItemChoice" && typeof adv._validateItemType==="function") {
        try { if(adv._validateItemType(doc,{strict:true})===false) ds.push(issue("native_choice_restriction_refused",S.FAIL)); }
        catch {ds.push(issue("native_choice_restriction_refused",S.FAIL));}
      }
      docs.push(doc);
    }
  }
  const distinct=new Set();
  for(const doc of docs) {
    const canonical=canonicalRef(doc.uuid);
    if(distinct.has(canonical)) {
      if(!(doc.type==="feat"&&doc.system?.prerequisites?.repeatable===true)) ds.push(issue("duplicate_canonical_choice",S.FAIL));
      else ds.push(issue("feat_same_step_repeatability_unverified",S.UNKNOWN,RULE,
        {scope:"official_coverage_pending",blocking:false}));
    }
    distinct.add(canonical);
    if(doc.type!=="feat"||doc.system?.type?.value!=="feat") continue;
    // The native actor clone is the current acquisition state. Do not substitute class level for
    // character level, particularly in multiclass and subclass choices.
    const actor=adv.actor, level=actor?.system?.details?.level;
    const context=type==="ItemGrant"?"grant":"choice";
    const restriction=type==="ItemChoice"&&adv.configuration?.restriction?.type==="feat"?adv.configuration.restriction.subtype:undefined;
    // A simultaneous selection is not a chronology. In particular a feat must not
    // satisfy its own prerequisite, nor may two selected feats certify each other.
    // Later choices can use documents actually applied to the native actor clone.
    const result=featAcquisition(doc,actor,{level,context,category:restriction||undefined,added:[]});
    ds.push(...result.diagnostics.filter(d=>d.status!==S.OK));
  }
  return ds;
}
