// Read-only adapter for the ability constraint solver. No source or target
// actor is mutated. Published feat prerequisites not represented by Foundry
// are deliberately encoded only for reviewed PHB 2024 feats.
import { ABIL, solveAbilityConstraints } from "./ability-constraints.mjs";
import { PRIMARY } from "./actor-multiclass.mjs";
import { fetchUuid, requireBuildableClass2024 } from "./advancement.mjs";
import { loadRoot2024 } from "./root-sources-2024.mjs";
import { verifiedSource2024, book2024 } from "./book-sources.mjs";
import { recordedActorChoices } from "./advancement-replay.mjs";
const identifier=i=>String(i?.system?.identifier||"").trim().toLowerCase();
const src=i=>i?._stats?.compendiumSource||i?.flags?.dnd5e?.sourceId||i?.flags?.core?.sourceId||null;
const hash=i=>String(i?.flags?.plutonium?.hash||"").trim().toLowerCase();
const advs=i=>Object.values(i?.system?.advancement||{});
const UUID=/^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const MENTAL=["int","wis","cha"],PHYSICAL=["str","dex"];
// PHB 2024 pp. 204–209. These are reviewed constraints, not a generic
// inference from empty system.prerequisites.items or translated prose.
export const REVIEWED_FEATS=Object.freeze({
  "war-caster":{page:209,allowed:MENTAL,spellcasting:true},
  "spell-sniper":{page:208,allowed:MENTAL,spellcasting:true},
  "resilient":{page:206,allowed:ABIL,resilient:true},
  "telepathic":{page:208,allowed:MENTAL},
  "great-weapon-master":{page:204,allowed:["str"],groups:[["str"]]},
  "sentinel":{page:207,allowed:PHYSICAL,groups:[PHYSICAL]},
  "shield-master":{page:207,allowed:["str"],shield:true},
  "mounted-combatant":{page:205,allowed:["str","dex","wis"]}
});
const diagnostic=(reason,detail,extra={})=>({status:"unsupported",reason,detail,solutions:[],lecture_seule:true,exhaustive:false,...extra});
function spec(a){
  const c=a.configuration||{},fixed=Object.entries(c.fixed||{}).filter(([,v])=>Number(v)!==0);
  if(fixed.length)return null;
  const points=c.points??2,cap=c.cap??2,allowed=ABIL.filter(k=>!(c.locked||[]).includes(k));
  return {key:a._id+(Number(a.level||0)>0?"@"+a.level:""),points,cap,allowed};
}
function rootChoice(row,overrides){
  if(!row)return null;
  if(overrides?.[row.id])return {uuid:overrides[row.id],kind:"explicit"};
  if(row.source_2024_proposee?.uuid)return {uuid:row.source_2024_proposee.uuid,kind:"blueprint"};
  const publisher=(row.correspondances_officielles||[]).filter(x=>x.provenance==="publisher");
  return publisher.length===1?{uuid:publisher[0].uuid,kind:"proposed_unique_publisher"}:null;
}
async function exactFeat(fs,uuid){
  const m=UUID.exec(uuid||"");if(!m)return null;
  const e=await verifiedSource2024(fs,uuid),d=e.doc;
  return e.ok&&d?.__pack===m[1]&&d?._id===m[2]&&d.type==="feat"&&d.system?.source?.rules==="2024"&&d.system?.type?.subtype==="general"?d:null;
}
async function featCandidates(fs,owned,packIndexes){
  const direct=await exactFeat(fs,src(owned));
  if(direct&&identifier(direct)===identifier(owned))return [{uuid:src(owned),doc:direct}];
  if(!book2024(owned).ok)return [];
  const found=[];
  for(const [pack,rows] of packIndexes){
    for(const row of rows.filter(r=>r.type==="feat"&&identifier(r)===identifier(owned)&&/^[A-Za-z0-9]{16}$/.test(r._id||""))){
      const uuid="Compendium."+pack+".Item."+row._id,doc=await exactFeat(fs,uuid);
      if(!doc||identifier(doc)!==identifier(owned))continue;
      const b=book2024(doc);
      if(b.ok&&b.book!==book2024(owned).book)continue;
      found.push({uuid,doc});
    }
  }
  const hashed=hash(owned)?found.filter(x=>hash(x.doc)===hash(owned)):[];
  return hashed.length?hashed:found;
}
const matches=(a,b)=>a.length===b.length&&a.every(k=>b.includes(k));
function featModel(owned,{uuid,doc},actor){
  const rule=REVIEWED_FEATS[identifier(doc)];
  const book=book2024(doc);
  // System publisher entries have no book label in some versions. Only the
  // explicit PHB 2024 system feat pack is an alternate reviewed carrier.
  if(!rule||!(book.ok&&book.book==="PHB 2024"||doc.__pack==="dnd5e.feats24"))return null;
  if(Number(doc.system?.prerequisites?.level||4)!==4||doc.system?.prerequisites?.repeatable)return null;
  const asi=advs(doc).filter(a=>a.type==="AbilityScoreImprovement");
  if(asi.length!==1)return null;
  const s=spec(asi[0]);
  if(!s||s.points!==1||s.cap!==1||!matches(s.allowed,rule.allowed)||Number(asi[0].level||0)!==0)return null;
  const saves=advs(doc).filter(a=>a.type==="Trait"&&(a.configuration?.choices||[]).some(c=>(c.pool||[]).some(x=>x.startsWith("saves:"))));
  if(rule.resilient&&saves.length!==1)return null;
  const saved=advs(owned).find(a=>a.type==="AbilityScoreImprovement")?.value?.assignments;
  const known=saved&&Object.entries(saved).filter(([,v])=>Number(v)>0);
  const allowed=known?.length===1&&Number(known[0][1])===1?s.allowed.filter(k=>k===known[0][0]):s.allowed;
  if(!allowed.length)return null;
  const observedSaves=ABIL.filter(k=>Number(actor.system?.abilities?.[k]?.proficient)>0);
  // This is a conservative filter only when the complete proficiency flags
  // exist; never infer a missing source flag as proof of non-proficiency.
  const haveSaveFlags=ABIL.every(k=>actor.system?.abilities?.[k]?.proficient!=null);
  return {...rule,allowed,uuid,identifier:identifier(doc),owned_id:owned._id,minLevel:4,asiKey:s.key,
    ...(rule.resilient?{saveKey:saves[0]._id,...(haveSaveFlags?{allowedSaves:observedSaves}:{})}:{}),
    citation:"PHB 2024 p. "+rule.page};
}
function fixedTraits(doc,level,primary){
  const grants=[];
  for(const a of advs(doc)){
    if(a.type!=="Trait"||Number(a.level||0)>level||a.classRestriction==="primary"&&!primary||a.classRestriction==="secondary"&&primary)continue;
    grants.push(...(a.configuration?.grants||[]));
  }
  return grants;
}
export async function planAbilityReconstruction(fs,actor,{classes,species,backgrounds,chronology},input){
  const final=Object.fromEntries(ABIL.map(k=>[k,actor.system?.abilities?.[k]?.value]));
  if(ABIL.some(k=>!Number.isInteger(final[k])||final[k]<3||final[k]>20))
    return {status:"incompatible",reason:"final_scores_outside_supported_range",final,solutions:[],lecture_seule:true,exhaustive:true};
  const order=chronology.ordre_selectionne||chronology.ordre_propose;
  if(!order)return diagnostic("class_order_required","An explicit class order is needed.");
  if(order.length>18)return diagnostic("epic_or_capstone_progression","Epic/capstone score limits need a separate reviewed model.");
  if(species.length!==1||backgrounds.length!==1)return diagnostic("ambiguous_origin","Exactly one species and background required.");
  const overrides=input.source_choices||{},sources={},docs=new Map();
  for(const row of [...classes,...species,...backgrounds]){
    const choice=rootChoice(row,overrides);
    if(!choice)return diagnostic("root_source_ambiguous","Select the exact verified root source for "+row.nom,{root:row.id,candidates:row.correspondances_officielles});
    const type=classes.includes(row)?"class":species.includes(row)?"race":"background";
    try{
      const {doc}=await loadRoot2024(fs,choice.uuid,{type,load:fetchUuid});
      if(type==="class"){
        if(identifier(doc)!==row.identifiant||!PRIMARY[row.identifiant])return diagnostic("unsupported_class",row.identifiant);
        await requireBuildableClass2024(fs,doc,choice.uuid);
      }
      sources[row.id]=choice;docs.set(row.id,doc);
    }catch(error){return diagnostic("root_source_unusable",error.message,{root:row.id});}
  }
  const origin=advs(docs.get(backgrounds[0].id)).filter(a=>a.type==="AbilityScoreImprovement");
  if(origin.length!==1||Number(origin[0].level||0)!==0||advs(docs.get(species[0].id)).some(a=>a.type==="AbilityScoreImprovement"))
    return diagnostic("unsupported_origin_ability_model","Expected one 2024 background improvement and no species improvement.");
  const o=spec(origin[0]);
  if(!o||o.points!==3||o.cap!==2||o.allowed.length!==3)return diagnostic("unsupported_origin_allocation","Expected three points among three background abilities.");
  const items=actor.items||[];
  const required=items.filter(i=>i.type==="feat"&&i.system?.type?.value==="feat"&&i.system?.type?.subtype==="general"&&identifier(i)!=="ability-score-improvement");
  const packIndexes=[];
  if(required.some(i=>!src(i))){
    for(const pack of ((await fs.worldData()).packs||[]).filter(p=>p.type==="Item")){
      try{
        const rows=await fs.doc("get","Item",{pack:pack.id,query:{},index:true,indexFields:["_id","type","system.identifier"]});
        if(Array.isArray(rows))packIndexes.push([pack.id,rows]);
      }catch{}
    }
  }else if(required.length){
    // A recorded legacy compendium source may also require migration.
    for(const pack of ((await fs.worldData()).packs||[]).filter(p=>p.type==="Item")){
      try{const rows=await fs.doc("get","Item",{pack:pack.id,query:{},index:true,indexFields:["_id","type","system.identifier"]});if(Array.isArray(rows))packIndexes.push([pack.id,rows]);}catch{}
    }
  }
  const feats=[];
  for(const owned of required){
    const choices=await featCandidates(fs,owned,packIndexes);
    if(choices.length!==1)return diagnostic("feat_source_missing_or_ambiguous",owned.name,{feat:owned._id,candidates:choices.map(x=>x.uuid)});
    const f=featModel(owned,choices[0],actor);
    if(!f)return diagnostic("feat_prerequisite_model_not_reviewed",owned.name,{uuid:choices[0].uuid});
    feats.push(f);
  }
  const byClass=new Map(classes.map(c=>[c.identifiant,docs.get(c.id)])),levels=new Map(),slots=[],contexts=[];
  const primary=order[0];
  const initialSaves=fixedTraits(byClass.get(primary),1,true).filter(k=>k.startsWith("saves:")).map(k=>k.split(":")[1]);
  if(initialSaves.length!==2&&feats.some(f=>f.resilient))return diagnostic("saving_throw_training_unverified","Primary class saving throws must be verified.");
  // Additional saving throw proficiency from class features above this
  // threshold is outside the reviewed Resilient model.
  if(feats.some(f=>f.resilient)&&order.length>=14)return diagnostic("additional_saving_throw_features_unreviewed","High-level saving throw grants require a reviewed model.");
  for(const [index,id] of order.entries()){
    const newClass=!levels.has(id),n=(levels.get(id)||0)+1;levels.set(id,n);
    const cls=byClass.get(id);
    if(!cls)return diagnostic("missing_class_source",id);
    const grants=[...levels].flatMap(([cid,lv])=>fixedTraits(byClass.get(cid),lv,cid===primary));
    const spellcasting=[...levels].some(([cid])=>["full","half","pact","artificer"].includes(byClass.get(cid).system?.spellcasting?.progression));
    contexts.push({newClass,classes:[...levels.keys()],spellcasting,shield:grants.includes("armor:shl")});
    for(const a of advs(cls).filter(a=>a.type==="AbilityScoreImprovement"&&Number(a.level)===n)){
      const s=spec(a);
      if(!s||s.points!==2||s.cap!==2||n<4)return diagnostic("unsupported_class_ability_advancement",id+" "+n);
      slots.push({...s,level:index+1,class_id:id,class_level:n,allowFeat:true});
    }
  }
  // Recover exact saved class ASIs by class identity and class level;
  // never infer order from a final score or assign an owned feat twice.
  const {records}=recordedActorChoices(actor,null,{allowConflicts:true}),fixed={};
  for(const slot of slots){
    const old=items.find(i=>i.type==="class"&&identifier(i)===slot.class_id);
    const saved=records.filter(r=>r.owner_id===old?._id&&r.type==="AbilityScoreImprovement"&&r.level===slot.class_level);
    if(saved.length>1)return diagnostic("ambiguous_recorded_asi",slot.key);
    if(saved.length===1){
      const value=saved[0].value;
      if(value.feat){
        const f=feats.filter(f=>{const owned=items.find(i=>i._id===f.owned_id);return value.feat===src(owned)||value.feat==="."+owned._id;});
        if(f.length!==1)return diagnostic("recorded_feat_unresolved",slot.key);
        fixed[slot.key]={feat:f[0].uuid};
      }else fixed[slot.key]=value;
    }
  }
  const oldBg=items.find(i=>i._id===backgrounds[0].id);
  const bgRecords=records.filter(r=>r.owner_id===oldBg?._id&&r.type==="AbilityScoreImprovement"&&r.level===0);
  if(bgRecords.length>1)return diagnostic("ambiguous_recorded_background_asi",o.key);
  if(bgRecords.length===1)fixed[o.key]=bgRecords[0].value;
  const result=solveAbilityConstraints({final,base:input.abilities,method:input.ability_method||"any",origin:o,
    slots,feats,order,contexts,initialSaves,fixed});
  return {...result,lecture_seule:true,final,sources,ordre_selectionne:order,
    ordre_historique_certifie:false,ordre_propose_utilise:!chronology.ordre_selectionne,
    dons_verifies:feats.map(f=>({identifier:f.identifier,uuid:f.uuid,citation:f.citation})),
    solutions:result.solutions.map(s=>({...s,base_abilities:s.base,source_choices:Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.uuid])),
      historique_reconstitue:true,requires_full_build_and_audit:true})),
    note:"Solutions de caractéristiques et acquisition des dons pris en charge seulement ; ni preuve de jets historiques ni certification complète. Réutiliser les UUID et choix proposés dans les simulations, résoudre les autres décisions, vérifier le résultat réel."};
}
