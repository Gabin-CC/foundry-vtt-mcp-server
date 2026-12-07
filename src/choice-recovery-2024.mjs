// Read-only transposition of actually recorded choices to a 2024 planner.
// Never guess an ASI/feat allocation from final ability scores.
import { recordedActorChoices } from "./advancement-replay.mjs";
import { fetchUuid } from "./advancement.mjs";
import { verifiedSource2024, book2024 } from "./book-sources.mjs";
import { spellClassIdentifier } from "./spell-class.mjs";
const UUID=/^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const hash=i=>String(i?.flags?.plutonium?.hash||"").trim().toLowerCase();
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
  const classes=(actor.items||[]).filter(i=>i.type==="class");
  const primary=classes.filter(i=>i._id===actor.system?.details?.originalClass);
  const primaryFlags=classes.filter(i=>i.flags?.plutonium?.isPrimaryClass===true).map(ident);
  const recordedFeatRefs=new Set(records.filter(r=>r.type==="AbilityScoreImprovement"&&r.value?.feat).map(r=>r.value.feat));
  return {chronology:{primary_class:classes.length===1?ident(classes[0]):primary.length===1?ident(primary[0]):null,
    exact_order_known:classes.length===1, requires_explicit_order:classes.length>1,plutonium_primary_flags:primaryFlags},choices:records.map(r=>({...r,owner_name:byId.get(r.owner_id)?.name,owner_type:byId.get(r.owner_id)?.type,
    owner_identifier:ident(byId.get(r.owner_id)),owner_source:src(byId.get(r.owner_id))})),conflicts,
    classes:(actor.items||[]).filter(i=>i.type==="class").map(i=>({id:i._id,identifier:ident(i),level:Number(i.system?.levels),
      hp:structuredClone(advs(i).find(a=>a.type==="HitPoints")?.value||{})})),
    unplaced_general_feats:(actor.items||[]).filter(i=>i.type==="feat"&&i.system?.type?.value==="feat"&&i.system?.type?.subtype==="general"&&!i.flags?.dnd5e?.advancementOrigin&&!recordedFeatRefs.has(src(i))&&!recordedFeatRefs.has("."+i._id)).map(i=>({id:i._id,identifier:ident(i),source:src(i),hash:hash(i),book:book2024(i).ok?book2024(i).book:null,acquisition_level:null})),
    spells:(actor.items||[]).filter(i=>i.type==="spell").map(i=>({id:i._id,source:src(i),identifier:ident(i),
      class:spellClassIdentifier(i,actor.items)||null,level:Number(i.system?.level),prepared:i.system?.prepared??null,hash:hash(i),book:book2024(i).ok?book2024(i).book:null}))};
}
function ownerFor(items,p){
  const ctx=p.choice_context;
  if(!ctx)return [];
  const typed=items.filter(i=>i.type===ctx.owner_type);
  const exact=ctx.owner_source?typed.filter(i=>src(i)===ctx.owner_source):[];
  if(exact.length)return exact;
  return ctx.owner_identifier?typed.filter(i=>ident(i)===norm(ctx.owner_identifier)):[];
}
function traitPicks(record,p,owner){
  if(!Array.isArray(record.value))return null;
  const opts=(p.options||[]).map(x=>/\(([^()]+)\)$/.exec(x)?.[1]||x);
  const old=advs(owner).find(a=>a._id===record.advancement_id);
  const automatic=new Set([...(old?.configuration?.grants||[]),...(p.choice_context?.trait_grants||[])]);
  const selected=uniq(record.value.filter(k=>opts.includes(k)&&!automatic.has(k)));
  const unexplained=record.value.filter(k=>!automatic.has(k)&&!opts.includes(k));
  return selected.length===p.nombre&&!unexplained.length?selected:null;
}
function matchingRecord(records,owner,p){
  const ctx=p.choice_context||{};
  const slot=records.filter(r=>r.owner_id===owner._id&&r.type===p.type&&r.level===Number(p.niveau||0));
  const exact=slot.filter(r=>r.advancement_id===ctx.advancement_id);
  if(exact.length)return exact;
  const title=norm(ctx.title);
  if(title){const matches=slot.filter(r=>norm(r.title)===title);if(matches.length)return matches;}
  if(["AbilityScoreImprovement","Size","Subclass"].includes(p.type))return slot;
  const structural=slot.filter(r=>{
    const a=advs(owner).find(a=>a._id===r.advancement_id),c=a?.configuration||{};
    if(p.type==="Trait"&&ctx.mode!=null)return c.mode===ctx.mode&&same(c.choices||[],ctx.trait_choices||[]);
    if(p.type==="ItemChoice"&&ctx.restriction&&Object.keys(ctx.restriction).length)
      return same(c.restriction,ctx.restriction);
    return false;
  });
  if(structural.length)return structural;
  // Some Plutonium records have the real chosen trait keys but empty
  // configuration. Match the complete compatible choice, not translated title.
  return p.type==="Trait"?slot.filter(r=>traitPicks(r,p,owner)): [];
}
async function exact2024(fs,uuid,type){
  const m=UUID.exec(uuid||"");if(!m)return false;
  const e=await verifiedSource2024(fs,uuid);
  return !!(e.ok&&e.doc?._id===m[2]&&e.doc?.__pack===m[1]&&
    e.doc?.system?.source?.rules==="2024"&&(!type||e.doc.type===type));
}
// An embedded document with no compendium UUID can still identify a book
// import; never resolve by translated name, nor let an unrelated local ID
// stand in for a compendium UUID.
function embeddedIdentity(doc){
  if(!doc||!ident(doc))return null;
  const book=book2024(doc);
  return {type:doc.type,id:ident(doc),hash:hash(doc),book:book.ok?book.book:null,level:doc.type==="spell"?Number(doc.system?.level):null};
}
async function choiceIdentity(fs,items,uuid){
  const local=/^\.([A-Za-z0-9]{16})$/.exec(uuid||"");
  const matches=local?items.filter(i=>i._id===local[1]):items.filter(i=>src(i)===uuid);
  if(matches.length===1){
    const value=embeddedIdentity(matches[0]);
    if(value&&(!local||value.book))return value;
  }
  const m=UUID.exec(uuid||"");if(!m)return null;
  try{const d=await fetchUuid(fs,uuid);if(d.__pack!==m[1]||d._id!==m[2])return null;return embeddedIdentity(d);}catch{return null;}
}
// Read indexed identities once per pack rather than downloading every
// unrelated spell/feat. Exact source is verified only for matching candidates.
async function candidateIdentity(fs,uuid,cache){
  const m=UUID.exec(uuid||"");if(!m)return null;
  const key="pack:"+m[1];
  if(!cache.has(key)){
    let rows=[];
    try{rows=await fs.doc("get","Item",{pack:m[1],query:{},index:true,indexFields:["_id","type","system.identifier","system.level","system.source.rules","system.source.book","flags.plutonium.source","flags.plutonium.hash"]});}catch{}
    cache.set(key,new Map((Array.isArray(rows)?rows:[]).map(d=>[d._id,embeddedIdentity(d)])));
  }
  const indexed=cache.get(key).get(m[2]);
  if(indexed)return indexed;
  // Some Foundry indexes omit nested metadata. Full read only as fallback.
  if(!cache.has(uuid))cache.set(uuid,await choiceIdentity(fs,[],uuid));
  return cache.get(uuid);
}
async function resolveIdentity(fs,old,options,cache){
  if(!old)return null;
  const matches=[];
  for(const candidate of options){
    const c=await candidateIdentity(fs,candidate,cache);
    if(c?.type!==old.type||c.id!==old.id||(old.type==="spell"&&c.level!==old.level))continue;
    if(old.book&&c.book&&old.book!==c.book)continue;
    if(await exact2024(fs,candidate,old.type))matches.push({uuid:candidate,hash:c.hash});
  }
  const hashed=old.hash?matches.filter(m=>m.hash===old.hash):[];
  return hashed.length===1?hashed[0].uuid:hashed.length>1?null:matches.length===1?matches[0].uuid:null;
}
async function translateOption(fs,items,uuid,options,cache){
  if(options.includes(uuid)&&await exact2024(fs,uuid))return uuid;
  return resolveIdentity(fs,await choiceIdentity(fs,items,uuid),options,cache);
}
// Imported grants often store ".<embedded ID>" instead of an Item UUID.
// Recover a linked choice only when the old item's grant/lineage proves
// ownership and the new planner's eligible pool identifies a unique source.
function linkedItems(items,owner,allowSibling,atLevel=null){
  const origin=owner.flags?.dnd5e?.advancementOrigin;
  const byId=new Map(items.map(i=>[i._id,i]));
  const direct=new Set(),origins=new Set();
  for(const a of advs(owner)){
    if(atLevel!==null&&Number(a.level||0)!==atLevel)continue;
    if(!["ItemGrant","ItemChoice"].includes(a.type))continue;
    origins.add(owner._id+"."+a._id);
    const added=a.value?.added||{};
    const entries=a.type==="ItemChoice"&&added[atLevel]&&typeof added[atLevel]==="object"?added[atLevel]:added;
    for(const [id,value] of Object.entries(entries))
      if(byId.has(id)&&(value==="."+id||src(byId.get(id))===value))direct.add(id);
  }
  return items.filter(i=>i._id!==owner._id&&(
    direct.has(i._id)||(atLevel===null?i.flags?.dnd5e?.advancementOrigin?.startsWith(owner._id+"."):
      origins.has(i.flags?.dnd5e?.advancementOrigin))||
    (allowSibling&&origin&&i.flags?.dnd5e?.advancementOrigin===origin)));
}
function originalAncestors(items,p){
  const found=[];
  for(const ancestor of [...(p.choice_context?.ancestors||[])].reverse()){
    const owners=ownerFor(items,{choice_context:ancestor});
    if(owners.length>1)return {ambiguous:true,found:[]};
    if(owners.length===1)found.push({owner:owners[0],level:Number(ancestor.level||0)});
  }
  return {ambiguous:false,found};
}
async function implicitItemChoice(fs,items,owner,p,cache,atLevel=null){
  const options=optionUuids(p),found=[];
  for(const child of linkedItems(items,owner,atLevel===null&&owner.type==="feat",atLevel)){
    const identity=embeddedIdentity(child);
    if(!identity?.book)continue;
    const mapped=await resolveIdentity(fs,identity,options,cache);
    if(mapped)found.push({id:child._id,uuid:mapped});
  }
  if(found.length!==p.nombre||uniq(found.map(f=>f.uuid)).length!==found.length)
    return {reason:"implicit_item_choice_missing_or_ambiguous",candidates:found};
  return {value:found.map(f=>f.uuid),evidence:{owner_id:owner._id,kind:atLevel===null?"linked_book_import":"linked_ancestor_grant",
    ...(atLevel!==null?{old_level:atLevel}:{}),items:found.map(f=>f.id)}};
}
async function ancestorItemChoice(fs,items,p,cache){
  const lineage=originalAncestors(items,p);
  if(lineage.ambiguous)return {reason:"ambiguous_original_ancestor"};
  // Only inspect the nearest identified ancestor, and only its recorded
  // grants at the target acquisition level. Never search unrelated owned items.
  const link=lineage.found[0];
  return link?implicitItemChoice(fs,items,link.owner,p,cache,link.level):{reason:"owner_not_recorded"};
}
function ancestorTraitChoice(items,inventory,owner,p){
  const lineage=originalAncestors(items,p);
  if(lineage.ambiguous)return {reason:"ambiguous_original_ancestor"};
  const link=lineage.found[0];
  if(!link||!linkedItems(items,link.owner,false,link.level).some(i=>i._id===owner._id))
    return {reason:"choice_not_recorded"};
  const records=inventory.choices.filter(r=>r.owner_id===link.owner._id&&r.type==="Trait"&&r.level===link.level);
  const compatible=records.map(r=>({r,value:traitPicks(r,p,link.owner)})).filter(x=>x.value);
  if(compatible.length!==1)return {reason:"ancestor_trait_missing_or_ambiguous",candidates:compatible.map(x=>x.r.key)};
  return {value:compatible[0].value,evidence:{kind:"compatible_ancestor_trait",owner_id:link.owner._id,old_key:compatible[0].r.key,
    child_id:owner._id}};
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
      if(row.source&&options.includes(row.source)&&await exact2024(fs,row.source,"spell"))values.push(row.source);
      else if(row.identifier){
        const embedded=items.find(i=>i._id===row.id);
        const found=row.source?await translateOption(fs,items,row.source,options,cache):
          row.book?await resolveIdentity(fs,embeddedIdentity(embedded),options,cache):null;
        if(found)values.push(found);
      }
    }
    const selected=uniq(values);
    return selected.length===p.nombre?{value:selected,evidence:"class_attributed_spells"}:{reason:"spell_count_or_source_not_proven",candidates:selected};
  }
  const owners=ownerFor(items,p);
  if(owners.length!==1){
    if(!owners.length&&p.type==="ItemChoice")return ancestorItemChoice(fs,items,p,cache);
    return {reason:owners.length?"ambiguous_owner":"owner_not_recorded"};
  }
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
  if(picked==null){
    if(p.type==="ItemChoice")return implicitItemChoice(fs,items,owner,p,cache);
    if(p.type==="Trait"&&p.choice_context?.ancestors?.length)return ancestorTraitChoice(items,inventory,owner,p);
    if(p.type==="AbilityScoreImprovement"&&inventory.unplaced_general_feats.length)
      return {reason:"asi_or_feat_acquisition_level_unknown",candidates:inventory.unplaced_general_feats};
    return {reason:"choice_not_recorded"};
  }
  if(p.type==="AbilityScoreImprovement"){
    if(picked.feat){
      const local=/^\.([A-Za-z0-9]{16})$/.exec(picked.feat);
      const old=items.filter(i=>i.type==="feat"&&(local?i._id===local[1]:src(i)===picked.feat));
      if(old.length!==1)return {reason:"feat_not_uniquely_recorded"};
      let chosen=picked.feat;
      if(!await exact2024(fs,chosen,"feat")){
        const identity=embeddedIdentity(old[0]);
        if(!identity?.book)return {reason:"feat_requires_exact_2024_source",candidates:[picked.feat]};
        const packs=(await fs.worldData()).packs||[],options=[];
        for(const pack of packs.filter(p=>p.type==="Item")){
          let rows=[];try{rows=await fs.doc("get","Item",{pack:pack.id,query:{},index:true,indexFields:["_id","type","system.identifier"]});}catch{}
          for(const row of rows||[])if(row.type==="feat"&&ident(row)===identity.id&&/^[A-Za-z0-9]{16}$/.test(row._id))options.push("Compendium."+pack.id+".Item."+row._id);
        }
        chosen=await resolveIdentity(fs,identity,options,cache);
        if(!chosen)return {reason:"feat_requires_unique_2024_source",candidates:[picked.feat]};
      }
      const feat=await fetchUuid(fs,chosen);
      if(!ident(feat)||ident(feat)!==ident(old[0]))return {reason:"feat_not_uniquely_recorded"};
      if(Number(feat.system?.prerequisites?.level||0)>Number(p.niveau||0))return {reason:"feat_level_requirement"};
      return {value:{feat:chosen},evidence};
    }
    const entries=Object.entries(picked);
    if(!entries.length||entries.some(([k,v])=>!["str","dex","con","int","wis","cha"].includes(k)||!Number.isInteger(v)||v<1||v>p.max_par_carac||(p.verrouillees||[]).includes(k))||
      entries.reduce((n,[,v])=>n+v,0)!==p.points)return {reason:"asi_incompatible_with_target"};
    return {value:picked,evidence};
  }
  if(p.type==="Trait"){
    if(!Array.isArray(picked))return {reason:"invalid_trait_record"};
    const selected=traitPicks(candidates[0],p,owner);
    if(!selected)return {reason:"trait_count_or_pool_changed",candidates:picked};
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
