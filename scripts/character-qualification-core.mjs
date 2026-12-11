// Qualification only. No Foundry mutation, no names/IDs in reports.
import {isDeepStrictEqual as equal} from "node:util";
import {checkProvenance} from "../native-client/rules-compliance.mjs";
export const CLASSES=["artificer","barbarian","bard","cleric","druid","fighter","monk","paladin","ranger","rogue","sorcerer","warlock","wizard"];
export const ABILITIES=["str","dex","con","int","wis","cha"];
export const SKILLS=["acr","ani","arc","ath","dec","his","ins","itm","inv","med","nat","prc","prf","per","rel","slt","ste","sur"];
export const ID=/^[A-Za-z0-9]{16}$/;
const UUID=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const sorted=x=>[...x].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
export function template(){
  return {version:1,world_id:null,core:"14.371",system:"6.1.0",candidate_sha:null,catalogue_revision:null,
    checkpoints:CLASSES.flatMap(cls=>Array.from({length:20},(_,i)=>({key:cls+"-"+String(i+1).padStart(2,"0"),class:cls,level:i+1,target_id:null,reference_id:null,scenario:null,oracle:null}))),
    comparisons:Array.from({length:8},(_,i)=>({key:"R"+String(i+1).padStart(2,"0"),historical_id:null,target_id:null,reference_id:null,history:null,scenario:null,oracle:null}))};
}
export function validateManifest(m){
  if(m?.version!==1||m.core!=="14.371"||m.system!=="6.1.0"||!Array.isArray(m.checkpoints)||!Array.isArray(m.comparisons))throw Error("Invalid manifest version/runtime");
  const t=template();
  for(const [field,rows] of [["checkpoints",t.checkpoints],["comparisons",t.comparisons]]){
    if(m[field].length!==rows.length)throw Error("Invalid matrix cardinality");
    const keys=new Set();
    for(const row of m[field]){
      const e=rows.find(x=>x.key===row?.key);
      if(!e||keys.has(row.key)||row.class!==e.class||row.level!==e.level)throw Error("Missing, duplicate or invalid matrix row");
      keys.add(row.key);
      for(const k of ["target_id","reference_id","historical_id"])if(row[k]!=null&&!ID.test(row[k]))throw Error("Invalid local actor ID");
      if(row.target_id&&(row.target_id===row.reference_id||row.target_id===row.historical_id)||row.reference_id&&row.reference_id===row.historical_id)throw Error("Actors must be distinct");
    }
  }
  const ids=m.checkpoints.flatMap(r=>[r.target_id,r.reference_id]).filter(Boolean);
  if(new Set(ids).size!==ids.length)throw Error("Each level requires its own preserved checkpoint actors");
  return m;
}
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const select=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o?.[k]]));
const map=(o,keys)=>Object.fromEntries(Object.entries(o??{}).map(([k,v])=>[k,select(v,keys)]));
export function prepared(s,raw){
  if(!s||s.type!=="character"||!Array.isArray(s.classes)||!s.classes.length||
    !["level","prof"].every(k=>finite(s[k]))||!finite(s.hp?.max)||!finite(s.ac?.value)||
    !ABILITIES.every(k=>["value","mod","save"].every(f=>finite(s.abilities?.[k]?.[f]))&&typeof s.abilities[k].save_proficient==="boolean")||
    !SKILLS.every(k=>["total","passive","proficient"].every(f=>finite(s.skills?.[k]?.[f])))||
    !["slots","resources","spells","features","inventory"].every(k=>Array.isArray(s[k]))||
    !s.weapon_proficiencies||!Array.isArray(s.weapon_proficiencies.mastery)||!Array.isArray(s.weapon_proficiencies.value)||
    !s.movement||!s.defenses||!s.currency||!finite(s.init?.total))throw Error("Incomplete native prepared model");
  if(s.classes.some(c=>typeof c.identifier!=="string"||!finite(c.levels))||s.slots.some(v=>!finite(v.max)||typeof v.key!=="string")||
     s.resources.some(v=>!finite(v.max)||typeof v.key!=="string"))throw Error("Incomplete class/slot/resource data");
  if(s.spellcasting!==null&&(!s.spellcasting||!Array.isArray(s.spellcasting.classes)||s.spellcasting.classes.some(c=>typeof c.identifier!=="string"||!finite(c.dc)||!finite(c.attack)||c.prepared!==null&&(!finite(c.prepared?.max)||!finite(c.prepared?.value)))))throw Error("Incomplete spellcasting data");
  const ids=new Map((raw?.items??[]).map(i=>[i._id,i._stats?.compendiumSource]));
  const itemUses=sorted([...s.features,...s.spells,...s.inventory].map(i=>{
    const uuid=ids.get(i.id);if(!UUID.test(uuid??""))throw Error("Prepared item missing source");
    const uses=i.uses?.max??null,activities=sorted((i.activity_uses??[]).map(a=>a.max));
    if(uses!==null&&!finite(uses)||activities.some(v=>!finite(v)))throw Error("Incomplete prepared resource maximum");
    return {uuid,uses,activities};
  }));
  return {level:s.level,prof:s.prof,hp_max:s.hp.max,ac:s.ac.value,initiative:s.init.total,item_uses:itemUses,
    classes:sorted(s.classes.map(c=>select(c,["identifier","levels"]))),
    abilities:map(s.abilities,["value","mod","save","save_proficient"]),
    skills:map(s.skills,["total","passive","proficient"]),
    slots:sorted(s.slots.map(v=>select(v,["key","level","max"]))),
    spellcasting:s.spellcasting===null?null:sorted(s.spellcasting.classes.map(c=>({identifier:c.identifier,ability:c.ability,dc:c.dc,attack:c.attack,prepared:c.prepared}))),
    resources:sorted(s.resources.map(v=>select(v,["key","max","sr","lr"]))),
    weapon_proficiencies:{value:sorted(s.weapon_proficiencies.value),mastery:sorted(s.weapon_proficiencies.mastery),custom:s.weapon_proficiencies.custom},
    movement:s.movement,defenses:Object.fromEntries(Object.entries(s.defenses).map(([k,v])=>[k,sorted(v)])),currency:s.currency};
}
// Exact source and advancement evidence, not localized item names. Embedded item IDs
// are resolved to canonical sources; ambiguous duplicate references block rather than guess.
export function documents(raw,catalogue){
  if(raw?.type!=="character"||!Array.isArray(raw.items)||!raw.items.length)throw Error("No embedded document evidence");
  const counts=new Map(), byId=new Map(), entries=new Map(catalogue.entries.map(e=>[e.uuid,e]));
  for(const i of raw.items){
    const u=i._stats?.compendiumSource;
    if(!UUID.test(u??"")||!ID.test(i._id??""))throw Error("Missing exact item provenance");
    counts.set(u,(counts.get(u)||0)+1);byId.set(i._id,u);
    const e=entries.get(u);
    const d=checkProvenance({requestedUuid:u,resolvedUuid:u,edition:i.system?.source?.rules,kind:i.type,evidence:e,book:e?.book});
    if(d.status!=="CONFORME")throw Object.assign(Error("Source not verified"),{failure:d.status==="NON_CONFORME"});
  }
  const ref=x=>{
    if(typeof x!=="string")return x;
    const id=x.match(/^Actor\.[A-Za-z0-9]{16}\.Item\.([A-Za-z0-9]{16})$/)?.[1]??x;
    if(!byId.has(id))return x;
    const u=byId.get(id);if(counts.get(u)!==1)throw Error("Ambiguous embedded advancement reference");return u;
  };
  const normalize=x=>Array.isArray(x)?x.map(normalize):obj(x)?Object.fromEntries(Object.entries(x).map(([k,v])=>[ref(k),normalize(v)])):ref(x);
  const items=raw.items.map(i=>{
    const s=i.system??{}, a=s.advancement??[];
    if(!Array.isArray(a)||a.some(v=>!v._id||!v.type||!Object.hasOwn(v,"value")))throw Error("Advancement evidence incomplete");
    if(["class","race","background","subclass"].includes(i.type)&&!Array.isArray(s.advancement))throw Error("Origin advancement evidence missing");
    return {uuid:byId.get(i._id),type:i.type,edition:s.source.rules,
      ...(i.type==="class"?{identifier:s.identifier,levels:s.levels}:{}),
      ...(i.type==="spell"?{level:s.level,prepared:s.prepared,method:s.method}:{}),
      ...(!["class","subclass","race","background","feat","spell"].includes(i.type)?{quantity:s.quantity,equipped:s.equipped??false,attuned:s.attuned??false}:{}),
      advancements:sorted(a.map(v=>({id:v._id,type:v.type,level:v.level??null,value:normalize(v.value)})))};
  });
  return sorted(items);
}
export function scenarioEvidence(docs){
  return {decisions:{advancements:sorted(docs.filter(i=>i.advancements.length).map(i=>({uuid:i.uuid,advancements:i.advancements})))},
    spells:sorted(docs.filter(i=>i.type==="spell").map(i=>select(i,["uuid","level","prepared","method"]))),
    equipment:sorted(docs.filter(i=>!["class","subclass","race","background","feat","spell"].includes(i.type)).map(i=>select(i,["uuid","quantity","equipped","attuned"])))};
}
export function checkRow(row,{actual,reference,actualDocs,referenceDocs,audit,comparison,unchanged,historyDocs,historyObserved=false}={}){
  const out={key:row.key,status:"BLOCKED",reasons:[],historical_fidelity:row.historical_id?"NOT_CERTIFIED":"NOT_APPLICABLE"};
  const block=reason=>out.reasons.push(reason);
  const fail=reason=>{out.status="FAIL";block(reason);};
  if(!row.target_id||!row.reference_id||!row.scenario||!row.oracle){block("missing_fixture_scenario_or_native_oracle");return out;}
  if(!obj(row.scenario.decisions)||!Object.keys(row.scenario.decisions).length||!Array.isArray(row.scenario.spells)||!Array.isArray(row.scenario.equipment)||
     !["manual-native-ui","automated-native-ui"].includes(row.oracle.method)||row.oracle.actor_id!==row.reference_id||!obj(row.oracle.prepared)||!obj(row.oracle.decisions)||
     !Array.isArray(row.oracle.spells)||!Array.isArray(row.oracle.equipment)){block("missing_independent_decision_evidence");return out;}
  if(!actual||!reference||!actualDocs||!referenceDocs||!audit||!comparison||unchanged!==true){block("missing_live_comparison_or_stability");return out;}
  if(!equal(row.scenario.decisions,row.oracle.decisions)||!equal(sorted(row.scenario.spells),sorted(row.oracle.spells))||!equal(sorted(row.scenario.equipment),sorted(row.oracle.equipment)))fail("scenario_and_native_decisions_differ");
  if(!equal(actual,row.oracle.prepared)||!equal(reference,row.oracle.prepared))fail("prepared_values_differ_from_independent_oracle");
  if(row.class&&(actual.level!==row.level||actual.classes.length!==1||actual.classes[0].identifier!==row.class||actual.classes[0].levels!==row.level))fail("class_level_mismatch");
  if(!equal(actualDocs,referenceDocs))fail("sources_advancements_spells_or_equipment_differ");
  for(const [which,docs,declared] of [["scenario",actualDocs,row.scenario],["oracle",referenceDocs,row.oracle]]){
    const actualEvidence=scenarioEvidence(docs);
    if(!equal(actualEvidence.decisions,declared.decisions)||!equal(actualEvidence.spells,sorted(declared.spells))||!equal(actualEvidence.equipment,sorted(declared.equipment)))fail(which+"_decisions_not_observed");
  }
  if(!actualDocs.some(i=>i.type==="class"&&i.advancements.length))block("no_class_advancement_evidence");
  if(comparison.engine!=="native"||typeof comparison.identical!=="boolean"||!obj(comparison.value_differences)||!obj(comparison.content_differences))block("missing_native_compare_result");
  else if(!comparison.identical||Object.keys(comparison.value_differences).length||Object.keys(comparison.content_differences).length)fail("public_compare_actors_difference");
  if(audit.engine!=="native"||audit.read_only!==true||!audit.summary||!audit.compliance)block("missing_native_audit");
  else if(audit.summary.errors||audit.compliance.status==="NON_CONFORME")fail("native_audit_error");
  else if(audit.status!=="passed_native_checks"||audit.summary.warnings||audit.summary.unverified)block("native_audit_incomplete");
  // Unknown independent legality predicates remain explicitly out of the scoped parity result.
  out.rules_status=audit.compliance?.status??"NON_VERIFIABLE";
  if(!row.class){
    if(!row.historical_id||!row.history||!Array.isArray(row.history.evidence)||!row.history.evidence.length||(!historyDocs&&!historyObserved))block("historical_evidence_missing");
    else if(row.history.evidence.some(x=>!["RECORDED","DETERMINISTIC","INFERRED","USER_SELECTED","MISSING","CONFLICTING"].includes(x.status)||!x.key))block("invalid_historical_evidence");
    else if(historyDocs&&row.history.evidence.every(x=>["RECORDED","DETERMINISTIC"].includes(x.status))&&equal(historyDocs,actualDocs))out.historical_fidelity="MATCHED_RECORDED_EVIDENCE";
    else out.historical_fidelity="NOT_CERTIFIED";
  }
  if(!out.reasons.length)out.status="PASS";
  return out;
}
