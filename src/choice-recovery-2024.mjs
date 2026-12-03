// Read-only transposition of actually recorded choices to a 2024 planner.
// Never guess an ASI/feat allocation from final ability scores.
import { recordedActorChoices } from "./advancement-replay.mjs";
import { fetchUuid } from "./advancement.mjs";
import { verifiedSource2024 } from "./book-sources.mjs";
const UUID=/^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const src=i=>i?._stats?.compendiumSource||i?.flags?.dnd5e?.sourceId||i?.flags?.core?.sourceId||null;
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const ident=i=>norm(i?.system?.identifier);
const advs=i=>Object.values(i?.system?.advancement||{});
const uniq=a=>[...new Set(a)];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const optionUuids=p=>uniq((p.options||[]).flatMap(x=>String(x).match(/Compendium\.[^.\s]+\.[^.\s]+\.Item\.[A-Za-z0-9]{16}\b/g)||[]));
export function recordedMigrationInventory(actor){
  const {records,conflicts}=recordedActorChoices(actor,null,{allowConflicts:true});
  const byId=new Map((actor.items||[]).map(i=>[i._id,i]));
  return {choices:records.map(r=>({...r,owner_name:byId.get(r.owner_id)?.name,owner_type:byId.get(r.owner_id)?.type,
    owner_identifier:ident(byId.get(r.owner_id)),owner_source:src(byId.get(r.owner_id))})),conflicts,
    classes:(actor.items||[]).filter(i=>i.type==="class").map(i=>({id:i._id,identifier:ident(i),level:Number(i.system?.levels),
      hp:structuredClone(advs(i).find(a=>a.type==="HitPoints")?.value||{})})),
    spells:(actor.items||[]).filter(i=>i.type==="spell").map(i=>({id:i._id,source:src(i),identifier:ident(i),
      class:i.system?.sourceClass||null,level:Number(i.system?.level),prepared:i.system?.prepared??null}))};
}
function ownerFor(items,p){
  const ctx=p.choice_context;
  if(!ctx)return [];
  const typed=items.filter(i=>i.type===ctx.owner_type);
  const exact=ctx.owner_source?typed.filter(i=>src(i)===ctx.owner_source):[];
  if(exact.length)return exact;
  return ctx.owner_identifier?typed.filter(i=>ident(i)===norm(ctx.owner_identifier)):[];
}
function matchingRecord(records,owner,p){
  const ctx=p.choice_context||{};
  const slot=records.filter(r=>r.owner_id===owner._id&&r.type===p.type&&r.level===Number(p.niveau||0));
  const exact=slot.filter(r=>r.advancement_id===ctx.advancement_id);
  if(exact.length)return exact;
  const title=norm(ctx.title);
  if(title){const matches=slot.filter(r=>norm(r.title)===title);if(matches.length)return matches;}
  if(["AbilityScoreImprovement","Size","Subclass"].includes(p.type))return slot;
  return slot.filter(r=>{
    const a=advs(owner).find(a=>a._id===r.advancement_id),c=a?.configuration||{};
    if(p.type==="Trait"&&ctx.mode!=null)return c.mode===ctx.mode&&same(c.choices||[],ctx.trait_choices||[]);
    if(p.type==="ItemChoice"&&ctx.restriction&&Object.keys(ctx.restriction).length)
      return same(c.restriction,ctx.restriction);
    return false;
  });
}
async function exact2024(fs,uuid,type){
  const m=UUID.exec(uuid||"");if(!m)return false;
  const e=await verifiedSource2024(fs,uuid);
  return !!(e.ok&&e.doc?._id===m[2]&&e.doc?.__pack===m[1]&&
    e.doc?.system?.source?.rules==="2024"&&(!type||e.doc.type===type));
}
async function choiceIdentity(fs,items,uuid){
  const owners=items.filter(i=>src(i)===uuid);
  if(owners.length&&uniq(owners.map(i=>i.type+":"+ident(i))).length===1&&ident(owners[0]))return {type:owners[0].type,id:ident(owners[0])};
  const m=UUID.exec(uuid||"");if(!m)return null;
  try{const d=await fetchUuid(fs,uuid);if(d.__pack!==m[1]||d._id!==m[2]||!ident(d))return null;return {type:d.type,id:ident(d)};}catch{return null;}
}
async function translateOption(fs,items,uuid,options,cache){
  if(options.includes(uuid)&&await exact2024(fs,uuid))return uuid;
  const old=await choiceIdentity(fs,items,uuid);if(!old)return null;
  const matches=[];
  for(const candidate of options){
    let c=cache.get(candidate);
    if(c===undefined){c=await choiceIdentity(fs,[],candidate);cache.set(candidate,c);}
    if(c?.type===old.type&&c.id===old.id&&await exact2024(fs,candidate,old.type))matches.push(candidate);
  }
  return matches.length===1?matches[0]:null;
}
async function proposal(fs,actor,inventory,p,cache){
  const items=actor.items||[];
  if(p.type==="Spells"&&p.id.startsWith("spells:")){
    const classId=p.choice_context?.owner_identifier,mode=p.id.split(":")[1];
    if(!classId||!["cantrips","prepared","spellbook"].includes(mode))return {reason:"missing_class_or_spell_mode"};
    const rows=inventory.spells.filter(s=>norm(s.class)===norm(classId)&&
      (mode==="cantrips"?s.level===0:mode==="prepared"?s.level>0&&Number(s.prepared)===1:s.level>0&&Number(s.prepared)===0));
    const options=optionUuids(p),values=[];
    for(const row of rows){
      if(!row.source)continue;
      if(options.includes(row.source)&&await exact2024(fs,row.source,"spell"))values.push(row.source);
      else if(row.identifier){const found=await translateOption(fs,items,row.source,options,cache);if(found)values.push(found);}
    }
    const selected=uniq(values);
    return selected.length===p.nombre?{value:selected,evidence:"class_attributed_spells"}:{reason:"spell_count_or_source_not_proven",candidates:selected};
  }
  const owners=ownerFor(items,p);
  if(owners.length!==1)return {reason:owners.length?"ambiguous_owner":"owner_not_recorded"};
  const owner=owners[0],candidates=matchingRecord(inventory.choices,owner,p);
  const picked=candidates.length===1?candidates[0].value:null;
  const evidence=candidates.length===1?{owner_id:owner._id,old_key:candidates[0].key}:null;
  if(candidates.length>1)return {reason:"ambiguous_recorded_advancement",candidates:candidates.map(r=>r.key)};
  if(p.type==="Subclass"){
    const linked=items.filter(i=>i.type==="subclass"&&norm(i.system?.classIdentifier)===ident(owner));
    if(linked.length!==1)return {reason:"subclass_missing_or_ambiguous"};
    const sub=linked[0],opts=p.sources_2024||[];
    const exact=opts.filter(x=>x.uuid===(picked||src(sub))&&x.identifiant===ident(sub));
    const matches=opts.filter(x=>x.identifiant===ident(sub));
    const found=exact.length===1?exact[0]:matches.length===1?matches[0]:null;
    if(!found)return {reason:"subclass_source_missing_or_ambiguous"};
    return {value:found.uuid,evidence:evidence||{owner_id:sub._id,kind:"linked_subclass"}};
  }
  if(picked==null)return {reason:"choice_not_recorded"};
  if(p.type==="AbilityScoreImprovement"){
    if(picked.feat){
      if(!await exact2024(fs,picked.feat,"feat"))return {reason:"feat_requires_exact_2024_source",candidates:[picked.feat]};
      const feat=await fetchUuid(fs,picked.feat),old=items.filter(i=>i.type==="feat"&&src(i)===picked.feat);
      if(old.length!==1||!ident(feat)||ident(feat)!==ident(old[0]))return {reason:"feat_not_uniquely_recorded"};
      if(Number(feat.system?.prerequisites?.level||0)>Number(p.niveau||0))return {reason:"feat_level_requirement"};
      return {value:picked,evidence};
    }
    const entries=Object.entries(picked);
    if(!entries.length||entries.some(([k,v])=>!["str","dex","con","int","wis","cha"].includes(k)||!Number.isInteger(v)||v<1||v>p.max_par_carac||(p.verrouillees||[]).includes(k))||
      entries.reduce((n,[,v])=>n+v,0)!==p.points)return {reason:"asi_incompatible_with_target"};
    return {value:picked,evidence};
  }
  if(p.type==="Trait"){
    const opts=(p.options||[]).map(x=>/\(([^()]+)\)$/.exec(x)?.[1]||x);
    if(!Array.isArray(picked))return {reason:"invalid_trait_record"};
    const selected=uniq(picked.filter(k=>opts.includes(k)));
    if(selected.length!==p.nombre)return {reason:"trait_count_or_pool_changed",candidates:selected};
    return {value:selected,evidence};
  }
  if(p.type==="Size")return (p.options||[]).includes(picked)?{value:picked,evidence}:{reason:"size_not_eligible"};
  if(p.type==="ItemChoice"){
    if(!Array.isArray(picked)||picked.length!==p.nombre)return {reason:"item_choice_count_changed"};
    const options=optionUuids(p),values=[];
    for(const uuid of picked){const mapped=await translateOption(fs,items,uuid,options,cache);if(!mapped)return {reason:"item_choice_source_not_unique",candidates:[uuid]};values.push(mapped);}
    if(uniq(values).length!==values.length)return {reason:"duplicate_item_choice"};
    return {value:values,evidence};
  }
  return {reason:"unsupported_choice"};
}
/** Every proposal must pass the real planner. Explicit choices take priority.
 * Never apply recovered choices to the source actor. */
export async function recoverBuildChoices(fs,actor,input,plan,{maxRounds=12}={}){
  if(actor?.type!=="character")throw Error("choices_from must be a readable character.");
  const inventory=recordedMigrationInventory(actor);
  const choices=structuredClone(input.choices||{}),recovered=[],rejected=new Map(),cache=new Map();
  let current=await plan(fs,{...input,choices});
  for(let round=0;round<maxRounds&&!current.pret;round++){
    const proposed=new Map(),groups=new Map();
    for(const p of current.choix_requis||[]){const arr=groups.get(p.id)||[];arr.push(p);groups.set(p.id,arr);}
    for(const [key,group] of groups){
      if(Object.hasOwn(choices,key)||rejected.has(key))continue;
      if(group.length!==1){rejected.set(key,{reason:"ambiguous_pending_key"});continue;}
      let result;
      try{result=await proposal(fs,actor,inventory,group[0],cache);}catch(error){result={reason:"source_lookup_failed",detail:error.message};}
      if(result.value!==undefined)proposed.set(key,result);
      else rejected.set(key,result);
    }
    if(!proposed.size)break;
    const verify=async entries=>{
      const next={...choices,...Object.fromEntries(entries.map(([k,v])=>[k,v.value]))};
      const preview=await plan(fs,{...input,choices:next});
      const remaining=new Set((preview.choix_requis||[]).map(p=>p.id));
      const accepted=entries.filter(([k])=>!remaining.has(k));
      const committed={...choices,...Object.fromEntries(accepted.map(([k,v])=>[k,v.value]))};
      const validated=await plan(fs,{...input,choices:committed});
      for(const [k,v] of entries){
        if(remaining.has(k))rejected.set(k,{reason:"planner_still_requires_choice"});
        else {choices[k]=v.value;recovered.push({key:k,...v});}
      }
      return validated;
    };
    try{current=await verify([...proposed]);}
    catch{for(const entry of proposed){try{current=await verify([entry]);}catch(error){rejected.set(entry[0],{reason:"planner_rejected",detail:error.message});}}}
  }
  current=await plan(fs,{...input,choices});
  return {...current,choices,recuperation_choix:{source:actor._id,recovered,
    unresolved:(current.choix_requis||[]).map(p=>({id:p.id,...(rejected.get(p.id)||{reason:"choice_still_required"})})),
    recorded_conflicts:inventory.conflicts,scope:"recorded_choices_only"}};
}
