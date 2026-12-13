// Qualification only. No Foundry mutation, no names/IDs in reports.
import {isDeepStrictEqual as equal} from "node:util";
import {spellBookDeclaration} from "../native-client/rules-admission.mjs";
import {exactOwnedRef} from "../native-client/source-policy.mjs";
import {rawAdvancementShape} from "../native-client/raw-advancement-shape.mjs";
import {rawItemDigest,liveItemProjection} from "../native-client/workspace-proof-preflight.mjs";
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
// This is qualification evidence from the operator loader and fresh authenticated
// document reads, not runtime admission or proof of a server-side CAS.
const SHA=/^[a-f0-9]{64}$/;
function catalogueEntries(catalogue){
  if(catalogue?.version!==2||!SHA.test(catalogue.revision??"")||!SHA.test(catalogue.profileDigest??"")||
    !Array.isArray(catalogue.entries)||!catalogue.coverage)throw Error("Qualified operator catalogue required");
  const entries=new Map(catalogue.entries.map(e=>[e.uuid,e]));
  if(entries.size!==catalogue.entries.length)throw Error("Duplicate source evidence");
  return entries;
}
function sourceEntry(entries,uuid,type){
  const e=entries.get(uuid);
  if(!UUID.test(uuid??"")||!e||e.type!==type||(e.kind!==undefined&&e.kind!==type)||e.edition!=="2024"||
    !Array.isArray(e.aliases)||e.aliases.length||!["official","verified_correction"].includes(e.origin)||
    !SHA.test(e.contentDigest??"")||!Object.hasOwn(e,"exportKey")||!Array.isArray(e.exportEffectKeys)||
    !["sourceDigest","nativeDigest","preparedDigest","differenceDigest"].every(k=>SHA.test(e.nativeProjection?.[k]??"")))
    throw Error("Source not verified in operator catalogue");
  return e;
}
function reviewedDomains(catalogue,e){
  const domains=e.type==="spell"?["spells"]:["sources","grants","equipment","imports"];
  return domains.filter(d=>catalogue.coverage[d]?.status==="reviewed_complete"&&catalogue.coverage[d]?.uuids?.includes(e.uuid));
}
function checkSourceRaw(catalogue,e,sources){
  const s=sources.get(e.uuid);
  if(!s||s._id!==e.uuid.split(".").at(-1)||s.type!==e.type||s.system?.source?.rules!=="2024"||
    s.system?.source?.book!==e.evidence?.observedBook||
    rawItemDigest(liveItemProjection(s,e))!==e.contentDigest)throw Object.assign(Error("Canonical source raw digest or identity mismatch"),{failure:true});
  if(!reviewedDomains(catalogue,e).length)throw Error("Source domain coverage pending");
}
const LEGACY_PACKS=new Set(["dnd5e.classes","dnd5e.subclasses","dnd5e.races","dnd5e.backgrounds","dnd5e.classfeatures","dnd5e.spells","dnd5e.items","dnd5e.monsterfeatures"]);
function declaredEmbedded(i){
  const u=exactOwnedRef(i);
  if(!u||u!==i._stats?.compendiumSource||LEGACY_PACKS.has(u.split(".").slice(1,3).join("."))||
    i.system?.source?.rules!=="2024")throw Error("Exact declared embedded source unavailable");
  if(i.type==="spell"&&spellBookDeclaration({_source:i}).blocking)throw Error("Embedded spell book not allowed or unverified");
  return u;
}
export function qualificationSourceUuids(raw,catalogue,{sourceMode="certified"}={}){
  if(sourceMode==="native-declared"){
    if(raw?.type!=="character"||!Array.isArray(raw.items)||!raw.items.length)throw Error("No embedded document evidence");
    return [...new Set(raw.items.map(declaredEmbedded))];
  }
  if(sourceMode!=="certified")throw Error("Unknown qualification source mode");
  if(raw?.type!=="character"||!Array.isArray(raw.items)||!raw.items.length)throw Error("No embedded document evidence");
  const entries=catalogueEntries(catalogue),uuids=new Set();
  for(const i of raw.items){
    const u=i._stats?.compendiumSource,e=sourceEntry(entries,u,i.type);
    uuids.add(u);
    if(e.origin==="verified_correction"){
      const old=sourceEntry(entries,e.replaces,e.type);
      if(old.origin!=="official"||old.uuid===e.uuid||old.book!==e.book||old.contentDigest!==e.originalContentDigest||
         !reviewedDomains(catalogue,e).some(d=>reviewedDomains(catalogue,old).includes(d)))
        throw Error("Correction original unverified");
      uuids.add(old.uuid);
    }else if(e.replaces!==undefined)throw Error("Unexpected replacement");
  }
  return [...uuids];
}
export function documents(raw,catalogue,sources,{sourceMode="certified"}={}){
  if(!(sources instanceof Map))throw Error("Fresh source document evidence required");
  if(sourceMode==="native-declared"){
    qualificationSourceUuids(raw,catalogue,{sourceMode});
    for(const i of raw.items){
      const u=declaredEmbedded(i), s=sources.get(u);
      if(!s||s._id!==u.split(".").at(-1)||s.type!==i.type||s.system?.source?.rules!=="2024"||
        s.system?.identifier!==i.system?.identifier)throw Error("Exact caller-read source declaration mismatch");
      if(i.type==="spell"){
        const a=spellBookDeclaration({_source:i}), b=spellBookDeclaration({_source:s});
        if(a.blocking||b.blocking||a.observed!==b.observed||s.system?.level!==i.system?.level)
          throw Error("Exact spell declaration mismatch");
      }
    }
  }else if(sourceMode==="certified"){
    const entries=catalogueEntries(catalogue);
    for(const u of qualificationSourceUuids(raw,catalogue))checkSourceRaw(catalogue,entries.get(u),sources);
  }else throw Error("Unknown qualification source mode");
  const counts=new Map(), byId=new Map();
  for(const i of raw.items){
    const u=i._stats?.compendiumSource;
    if(!UUID.test(u??"")||exactOwnedRef(i)!==u||!ID.test(i._id??"")||byId.has(i._id))throw Error("Missing or ambiguous exact item provenance");
    counts.set(u,(counts.get(u)||0)+1);byId.set(i._id,u);
    if(i.system?.source?.rules!=="2024")throw Object.assign(Error("Embedded edition not verified"),{failure:i.system?.source?.rules==="2014"});
  }
  const ref=x=>{
    if(typeof x!=="string")return x;
    const absolute=x.match(/^Actor\.([A-Za-z0-9]{16})\.Item\.([A-Za-z0-9]{16})$/);
    if(absolute&&absolute[1]!==raw._id)return x;
    const relative=x.match(/^\.Item\.([A-Za-z0-9]{16})$/);
    const id=absolute?.[2]??relative?.[1]??x;
    if(!byId.has(id)){
      if(absolute||relative)throw Error("Unresolved embedded advancement reference");
      return x;
    }
    const u=byId.get(id);if(counts.get(u)!==1)throw Error("Ambiguous embedded advancement reference");return u;
  };
  function normalize(x){
    if(Array.isArray(x))return x.map(normalize);
    if(!obj(x))return ref(x);
    const entries=Object.entries(x).map(([k,v])=>[ref(k),normalize(v)]);
    if(new Set(entries.map(([k])=>k)).size!==entries.length)throw Error("Ambiguous normalized advancement reference");
    return Object.fromEntries(entries);
  }
  // Spell affiliation and explicit native grant/cache lineage are part of
  // observed parity, not a reconstruction of entitlements. Missing evidence
  // is not an empty source or a newly invented historical record.
  function spellEvidence(item){
    const s=item.system,f=item.flags?.dnd5e??{};
    if(!Number.isInteger(s.level)||s.level<0||s.level>9||!Number.isInteger(s.prepared)||
       typeof s.method!=="string"||
       !Object.hasOwn(s,"sourceItem")||!Object.hasOwn(s,"ability")||
       !(s.sourceItem===null||typeof s.sourceItem==="string")||
       !(s.ability===null||typeof s.ability==="string"))
      throw Error("Incomplete spell affiliation evidence");
    // Require explicit persisted identity evidence for every non-empty key.
    // 6.1.0 IdentifiedItemsMap supports typed and legacy untyped keys. This
    // raw observation is deliberately conservative; the browser separately
    // observes the actual native map, not a reconstruction of its result.
    let sourceTarget=null;
    if(s.sourceItem){
      const parts=s.sourceItem.split(":");
      if(parts.length>2||parts.some(p=>!p))throw Error("Unverified spell affiliation key");
      const [type,identifier]=parts.length===2?parts:[null,parts[0]];
      const matches=raw.items.filter(p=>p.system?.identifier===identifier&&(!type||p.type===type));
      if(matches.length!==1||matches[0]===item||counts.get(byId.get(matches[0]._id))!==1)
        throw Error("Unresolved or ambiguous spell affiliation");
      sourceTarget=byId.get(matches[0]._id);
    }
    const parent=(id,kind)=>{
      const p=raw.items.find(i=>i._id===id);
      if(!p||p===item||(kind==="grant"&&p.type==="spell")||counts.get(byId.get(id))!==1)
        throw Error("Unresolved or ambiguous spell "+kind+" parent");
      return p;
    };
    const grant=value=>{
      if(value===undefined)return null;
      const m=typeof value==="string"&&/^([A-Za-z0-9]{16})\.([A-Za-z0-9]{16})$/.exec(value);
      if(!m)throw Error("Malformed spell grant lineage");
      const p=parent(m[1],"grant"),a=rawAdvancementShape(p.system?.advancement).entries;
      if(!Array.isArray(a)||a.filter(v=>v?._id===m[2]).length!==1)throw Error("Unresolved spell grant advancement");
      return byId.get(p._id)+"."+m[2];
    };
    let cache=null;
    if(f.cachedFor!==undefined){
      const m=typeof f.cachedFor==="string"&&/^\.Item\.([A-Za-z0-9]{16})\.Activity\.([A-Za-z0-9]{16})$/.exec(f.cachedFor);
      if(!m||f.advancementOrigin!==undefined||f.advancementRoot!==undefined)throw Error("Malformed spell Cast lineage");
      const p=parent(m[1],"Cast"),a=p.system?.activities?.[m[2]];
      if(a?._id!==m[2]||a.type!=="cast"||a.spell?.uuid!==byId.get(item._id))
        throw Error("Unresolved exact spell Cast activity");
      cache=byId.get(p._id)+".Activity."+m[2];
    }
    const origin=grant(f.advancementOrigin),root=grant(f.advancementRoot);
    if((origin===null)!==(root===null))throw Error("Incomplete spell grant lineage");
    return {level:s.level,prepared:s.prepared,method:s.method,source_item:s.sourceItem,source_target:sourceTarget,ability:s.ability,
      grant_origin:origin,grant_root:root,cached_for:cache};
  }
  const items=raw.items.map(i=>{
    const s=i.system??{}, rawAdv=rawAdvancementShape(s.advancement);
    if(rawAdv.shape==="absent"&&["class","race","background","subclass"].includes(i.type))throw Error("Origin advancement evidence missing");
    const a=rawAdv.shape==="absent"?[]:rawAdv.entries;
    if(!a||a.some(v=>!obj(v)||!ID.test(v._id??"")||typeof v.type!=="string"||!v.type||!Object.hasOwn(v,"value"))||new Set(a.map(v=>v._id)).size!==a.length)throw Error("Advancement evidence incomplete or ambiguous");
    return {uuid:byId.get(i._id),type:i.type,edition:s.source.rules,
      ...(i.type==="class"?{identifier:s.identifier,levels:s.levels}:{}),
      ...(i.type==="spell"?spellEvidence(i):{}),
      ...(!["class","subclass","race","background","feat","spell"].includes(i.type)?{quantity:s.quantity,equipped:s.equipped??false,attuned:s.attuned??false}:{}),
      advancements:sorted(a.map(v=>({id:v._id,type:v.type,level:v.level??null,value:normalize(v.value)})))};
  });
  return sorted(items);
}
export function scenarioEvidence(docs){
  return {decisions:{advancements:sorted(docs.filter(i=>i.advancements.length).map(i=>({uuid:i.uuid,advancements:i.advancements})))},
    spells:sorted(docs.filter(i=>i.type==="spell").map(i=>select(i,["uuid","level","prepared","method","source_item","source_target","ability","grant_origin","grant_root","cached_for"]))),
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
