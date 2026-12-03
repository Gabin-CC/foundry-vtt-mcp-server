// Private, explicit 2024 reconstruction recipes. No public game data.
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { verifiedSource2024 } from "./book-sources.mjs";
import { isOfficial2024ClassUuid } from "./subclass-spells.mjs";
import { slotMax, sheet } from "./dnd5e.mjs";
import { assertTestWorld, TEST_WORLD_PREFIX } from "../scripts/integration-guard.mjs";

const ID = /^[A-Za-z0-9]{16}$/;
const UUID = /^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const ABIL = ["str","dex","con","int","wis","cha"];
const ROOT = new Set(["class","subclass","race","background"]);
const GEAR = new Set(["equipment","weapon","consumable","loot","container","tool","backpack"]);
const src = i => i?._stats?.compendiumSource || i?.flags?.dnd5e?.sourceId || i?.flags?.core?.sourceId || null;
const identifier = i => String(i?.system?.identifier || "").toLowerCase();
const require = (condition, message) => { if (!condition) throw new Error(message); };
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const ordered = value => Array.isArray(value) ? value.map(ordered) : object(value) ?
  Object.fromEntries(Object.keys(value).sort().map(k=>[k,ordered(value[k])])) : value;
const key = value => JSON.stringify(ordered(value));
const sorted = rows => rows.sort((a,b)=>key(a).localeCompare(key(b)));
const digest = value => createHash("sha256").update(key(value)).digest("hex");
const fields = (doc,names) => Object.fromEntries(names.map(k=>[k,doc?.[k]??null]));
const list = value => Array.isArray(value) ? value : Object.values(value || {});
const choicesObject = value => object(value) && Object.keys(value).every(k=>!["__proto__","constructor","prototype"].includes(k));

/** Stable facts exclude generated embedded IDs, timestamps, text and mutable
 * campaign state. Explicitly include mechanics rather than matching names. */
export function certificationFacts(actor) {
  require(actor?.type==="character","Expected a character");
  const items=actor.items || [], system=actor.system || {};
  const root=i=>({type:i.type,source:src(i),identifier:identifier(i),
    edition:i.system?.source?.rules??null,...(i.type==="class"?{level:Number(i.system?.levels)}:{}),
    ...(i.type==="subclass"?{class: String(i.system?.classIdentifier || "").toLowerCase()}: {})});
  const effect=e=>({disabled:!!e.disabled,transfer:!!e.transfer,
    changes:sorted((e.changes||[]).map(c=>fields(c,["key","mode","value","priority"]))),
    statuses:[...(e.statuses||[])].sort()});
  const uses=u=>u ? fields(u,["max","recovery"]) : null;
  const mechanics=i=>({source:src(i),identifier:identifier(i),type:i.type,
    edition:i.system?.source?.rules??null,uses:uses(i.system?.uses),
    activities:sorted(list(i.system?.activities).map(a=>({
      ...fields(a,["type","activation","consumption","damage","healing","attack","save","range","target","duration"]),
      uses:uses(a.uses)
    }))),effects:sorted(list(i.effects).map(effect))});
  const computed=sheet(actor);
  return ordered({
    roots:sorted(items.filter(i=>ROOT.has(i.type)).map(root)),
    abilities:Object.fromEntries(ABIL.map(a=>[a,fields(system.abilities?.[a],["value","proficient"])])),
    health:{max:computed.pv.max,level:computed.niveau,proficiency:computed.bonus_maitrise},
    proficiency:{skills:Object.fromEntries(Object.entries(system.skills||{}).map(([k,v])=>[k,v.value??0])),
      tools:Object.fromEntries(Object.entries(system.tools||{}).map(([k,v])=>[k,v.value??0])),
      traits:Object.fromEntries(["armorProf","weaponProf","languages","dr","di","dv","ci"].map(k=>[k,{
        value:[...(system.traits?.[k]?.value||[])].sort(),custom:system.traits?.[k]?.custom??"",
        ...(k==="weaponProf"?{mastery:[...(system.traits?.weaponProf?.mastery?.value||[])].sort()}: {})
      }]))},
    spell_slots:slotMax(actor),
    spells:sorted(items.filter(i=>i.type==="spell"&&!i.flags?.dnd5e?.cachedFor).map(i=>({
      source:src(i),identifier:identifier(i),level:Number(i.system?.level),edition:i.system?.source?.rules??null,
      class:i.system?.sourceClass??null,prepared:i.system?.prepared??null
    }))),
    features:sorted(items.filter(i=>i.type==="feat").map(mechanics)),
    equipment:sorted(items.filter(i=>GEAR.has(i.type)).map(i=>({...mechanics(i),
      quantity:i.system?.quantity??1,equipped:!!i.system?.equipped,attuned:!!i.system?.attuned,
      properties:[...(i.system?.properties||[])].sort(),armor:i.system?.armor??null,
      damage:i.system?.damage??null,mastery:i.system?.mastery??null}))),
    actor_effects:sorted(list(actor.effects).map(effect)),
    actor_bonuses:system.bonuses??{},
    resources: Object.fromEntries(Object.entries(system.resources||{}).map(([k,v])=>[k,fields(v,["max","sr","lr"])]))
  });
}
export const DOMAINS = Object.freeze(["roots","abilities","health","proficiency","spell_slots","spells","features","equipment","actor_effects","actor_bonuses","resources"]);

/** Require a separately authored expected result and evidence for every
 * domain. Machine equality cannot prove that the reviewer interpreted the
 * books correctly, so the result never claims universal rules legality. */
export function reviewExpected(actor, expected, review) {
  require(object(expected)&&Object.keys(expected).length===DOMAINS.length&&DOMAINS.every(k=>Object.hasOwn(expected,k)),
    "Independent expectations required for every certification domain");
  require(object(review)&&typeof review.reviewer==="string"&&review.reviewer.trim()&&review.independent===true,
    "Explicit independent reviewer required");
  require(object(review.evidence)&&DOMAINS.every(k=>Array.isArray(review.evidence[k])&&review.evidence[k].length&&
    review.evidence[k].every(e=>typeof e?.source==="string"&&e.source.trim()&&
      Number.isInteger(e.page)&&e.page>0&&typeof e.reason==="string"&&e.reason.trim())),
    "Source, page and reason required for each domain");
  const actual=certificationFacts(actor);
  const differences=DOMAINS.filter(k=>!isDeepStrictEqual(ordered(expected[k]),actual[k]));
  return {match:differences.length===0,differences,expected_digest:digest(expected),actual_digest:digest(actual),
    universal_legality_certified:false};
}

/** Validate the shape and total order before writes; never infer historical
 * class order, ability scores or player choices from a final character. */
export function planCertificationRecipe(recipe) {
  require(object(recipe)&&ID.test(recipe.source_id||""),"Exact original actor ID required");
  require(typeof recipe.name==="string"&&recipe.name.startsWith(TEST_WORLD_PREFIX)&&recipe.name.length<=100,
    "Unique certification actor name must use the test prefix");
  require(object(recipe.build),"Explicit first-class build required");
  const b=recipe.build;
  for(const field of ["class_source","species_source","background_source"]) require(UUID.test(b[field]||""),"Exact "+field+" required");
  require(isOfficial2024ClassUuid(b.class_source),"First class must use exact official 2024 class UUID");
  require(Number.isInteger(b.level)&&b.level>=1&&b.level<=20,"Explicit initial class level required");
  require(object(b.abilities)&&ABIL.every(a=>Number.isInteger(b.abilities[a])&&b.abilities[a]>=3&&b.abilities[a]<=18),"Six explicit base ability scores required");
  require(choicesObject(b.choices)&&["none","selected"].includes(b.spells)&&["avg","max"].includes(b.hp),"Explicit first-class choices, spell and HP modes required");
  require(Array.isArray(recipe.levels),"Explicit chronological multiclass levels required (empty for one class)");
  const levels=new Map([[b.class_source,b.level]]);
  for(const step of recipe.levels){
    require(object(step)&&UUID.test(step.class_source||"")&&isOfficial2024ClassUuid(step.class_source),"Exact official class UUID required for each level");
    require(step.level===(levels.get(step.class_source)||0)+1,"Class acquisition order must advance exactly one level");
    require(levels.size>1||step.class_source!==b.class_source,"Include the initial contiguous first-class levels in build.level");
    require(choicesObject(step.choices)&&["none","selected"].includes(step.spells)&&["avg","max"].includes(step.hp),"Explicit per-level choices, spell and HP modes required");
    levels.set(step.class_source,step.level);
  }
  require([...levels.values()].reduce((a,b)=>a+b,0)<=20,"Total exceeds 20");
  require(Array.isArray(recipe.equipment),"Explicit equipment reconciliation list required");
  for(const i of recipe.equipment) require(object(i)&&UUID.test(i.uuid||"")&&Number.isInteger(i.quantity)&&i.quantity>0&&typeof i.equipped==="boolean","Exact equipment source, quantity and equipment state required");
  require(new Set(recipe.equipment.map(i=>i.uuid)).size===recipe.equipment.length,"Duplicate equipment selections must be consolidated explicitly");
  require(choicesObject(recipe.completion_choices),"Explicit completion choices required");
  require(Array.isArray(recipe.decisions)&&recipe.decisions.every(d=>object(d)&&typeof d.reason==="string"&&d.reason.trim()&&typeof d.approved_by==="string"&&d.approved_by.trim()),"Explicit approved migration decisions required");
  return {levels:Object.fromEntries(levels),total:[...levels.values()].reduce((a,b)=>a+b,0)};
}

/** Last-line socket guard: only one freshly created target can be mutated.
 * No deletes of world documents, no writes to the original or compendiums. */
export function protectCertificationTarget(session,name) {
  const raw=session.doc.bind(session);
  const existing=new Set();
  let target=null,createIssued=false;
  session.doc=async(action,type,op={})=>{
    if(action==="get") {
      const result=await raw(action,type,op);
      if(type==="Actor"&&!op.pack&&!op.parentUuid&&!target) for(const a of result||[]) existing.add(a._id);
      return result;
    }
    const ids=op.updates?.map(u=>u._id)||op.ids||[];
    const noPack=!op.pack;
    const allowedCreate=action==="create"&&type==="Actor"&&!createIssued&&noPack&&!op.parentUuid&&
      op.data?.length===1&&op.data[0]?.name===name&&op.data[0]?.type==="character"&&!op.data[0]?._id;
    const actorUpdate=type==="Actor"&&action==="update"&&target&&noPack&&!op.parentUuid&&ids.length>0&&ids.every(id=>id===target);
    const childWrite=target&&noPack&&["Item","ActiveEffect"].includes(type)&&op.parentUuid==="Actor."+target&&["create","update","delete"].includes(action);
    require(allowedCreate||actorUpdate||childWrite,"Certification write denied: outside the new target");
    if(allowedCreate) createIssued=true;
    const result=await raw(action,type,op);
    if(allowedCreate){
      const a=result?.[0];
      require(ID.test(a?._id||"")&&a.name===name&&!existing.has(a._id),"Unverified new target ID; inspect isolated world");
      target=a._id;
    }
    return result;
  };
  return {get target(){return target;},restore(){session.doc=raw;}};
}
const readActor=async(fs,id)=>(await fs.doc("get","Actor",{query:{_id:id}})).find(a=>a._id===id);
const classLevels=actor=>Object.fromEntries((actor.items||[]).filter(i=>i.type==="class").map(i=>[src(i),Number(i.system.levels)]));
const exactSource=async(fs,uuid,type)=>{
  const e=await verifiedSource2024(fs,uuid);
  require(e.ok&&e.doc?.__pack===uuid.split(".").slice(1,3).join(".")&&e.doc.system?.source?.rules==="2024"&&
    (type==="gear"?GEAR.has(e.doc.type):e.doc.type===type),"Exact 2024 source unavailable or wrong type: "+uuid);
  return e.doc;
};

/** Execute only against an explicitly disposable v14 world. Each tool's
 * preflight runs immediately before its write. Partial targets are retained. */
export async function replayCertificationRecipe(session,recipe,{env=process.env,call,verifySource=exactSource}={}) {
  assertTestWorld(env,session.world,{writes:true,role:session.user?.role});
  const planned=planCertificationRecipe(recipe);
  require(typeof call==="function","Tool dispatcher required");
  // Check review shape before writes, without creating an expected result from
  // a candidate. A temporary synthetic actor is unnecessary: validate keys.
  require(object(recipe.expected)&&Object.keys(recipe.expected).length===DOMAINS.length&&DOMAINS.every(k=>Object.hasOwn(recipe.expected,k)),
    "Independent expected facts required before replay");
  require(recipe.review?.independent===true&&typeof recipe.review.reviewer==="string"&&recipe.review.reviewer.trim()&&
    DOMAINS.every(k=>Array.isArray(recipe.review.evidence?.[k])&&recipe.review.evidence[k].length&&
      recipe.review.evidence[k].every(e=>typeof e?.source==="string"&&e.source.trim()&&Number.isInteger(e.page)&&e.page>0&&typeof e.reason==="string"&&e.reason.trim())),
    "Independent reviewer and book evidence required before replay");
  const original=await readActor(session,recipe.source_id);
  require(original?.type==="character","Original actor unavailable");
  const originalDigest=digest(original);
  const all=await session.doc("get","Actor",{query:{}});
  require(!all.some(a=>a.name?.trim().toLowerCase()===recipe.name.trim().toLowerCase()),"Target name already exists");
  const guard=protectCertificationTarget(session,recipe.name);
  let stage="source validation";
  const invoke=async(name,args)=>{
    const result=await call(session,name,args);
    require(object(result)&&!result.erreur&&!result.acteur_partiel&&!["partial_failure","validation_failed"].includes(result.status),"Tool failed: "+name);
    return result;
  };
  const apply=async(name,args)=>{
    const preview=await invoke(name,{...args,apply:false});
    require(preview.simulation===true&&preview.pret===true&&!(preview.choix_requis||[]).length,"Unresolved preview choices: "+name);
    const result=await invoke(name,{...args,apply:true});
    require(result.simulation===false||result.status==="success"||result.status==="validation_required","Apply did not confirm execution: "+name);
    return result;
  };
  try{
    const b=recipe.build;
    for(const [uuid,type] of [[b.class_source,"class"],[b.species_source,"race"],[b.background_source,"background"]]) await verifySource(session,uuid,type);
    for(const uuid of Object.keys(planned.levels)) await verifySource(session,uuid,"class");
    for(const item of recipe.equipment) await verifySource(session,item.uuid,"gear");
    stage="first class";
    await apply("build_actor",{name:recipe.name,class_source:b.class_source,species_source:b.species_source,
      background_source:b.background_source,level:b.level,abilities:b.abilities,choices:b.choices,hp:b.hp,spells:b.spells,auto_equip:false});
    require(guard.target&&guard.target!==recipe.source_id,"No distinct target actor returned");
    const expectedLevels={[b.class_source]:b.level};
    let current=await readActor(session,guard.target);
    require(isDeepStrictEqual(ordered(classLevels(current)),ordered(expectedLevels)),"First class mismatch");
    for(const step of recipe.levels){
      stage="multiclass level "+step.level;
      const owned=current.items.find(i=>i.type==="class"&&src(i)===step.class_source);
      await apply("multiclass_actor",{actor:guard.target,...(owned?{item:owned._id}:{class_source:step.class_source}),
        level:step.level,choices:step.choices,hp:step.hp,spells:step.spells});
      expectedLevels[step.class_source]=step.level;
      current=await readActor(session,guard.target);
      require(isDeepStrictEqual(ordered(classLevels(current)),ordered(expectedLevels)),"Multiclass progression mismatch");
    }
    stage="equipment";
    for(const item of recipe.equipment){
      const matches=current.items.filter(i=>src(i)===item.uuid&&GEAR.has(i.type));
      // Never silently duplicate an existing starting item or rewrite it to
      // force an expected result; explicit recipe must reconcile that case.
      if(matches.length){
        require(matches.length===1&&Number(matches[0].system?.quantity??1)===item.quantity,"Starting equipment reconciliation required");
      }else{
        await invoke("add_from_compendium",{actor:guard.target,entries:[{uuid:item.uuid,quantity:item.quantity}]});
      }
      current=await readActor(session,guard.target);
      const imported=current.items.filter(i=>src(i)===item.uuid&&GEAR.has(i.type));
      require(imported.length===1&&Number(imported[0].system?.quantity??1)===item.quantity,"Equipment source/quantity mismatch");
    }
    const equipment={};
    for(const item of recipe.equipment){
      const owned=current.items.find(i=>src(i)===item.uuid&&GEAR.has(i.type));
      if(!!owned.system?.equipped!==item.equipped) equipment[owned._id]=item.equipped;
    }
    if(Object.keys(equipment).length) await apply("edit_actor",{actor:guard.target,equipment,prepared_spells:{}});
    stage="completion";
    const completion=await invoke("complete_actor",{actor:guard.target,choices:recipe.completion_choices,apply:false});
    require(completion.pret===true&&!(completion.choix_requis||[]).length,"Completion has unresolved choices");
    // Run completion even on a no-op; its no-op response is allowed to be a preview.
    await invoke("complete_actor",{actor:guard.target,choices:recipe.completion_choices,apply:true});
    stage="independent verification";
    current=await readActor(session,guard.target);
    const audit=await invoke("validate_actor",{actor:guard.target});
    const expected=reviewExpected(current,recipe.expected,recipe.review);
    const unchanged=digest(await readActor(session,recipe.source_id))===originalDigest;
    require(unchanged,"Original actor changed during certification");
    const scoped=audit.read_only===true&&audit.status==="passed_scoped_checks"&&
      audit.summary?.errors===0&&audit.summary?.warnings===0&&audit.summary?.unverified===0;
    return {status:scoped&&expected.match?"passed_reviewed_recipe":"verification_failed",target:guard.target,
      original_unchanged:unchanged,scoped_audit:audit.summary,expected,stage,
      universal_legality_certified:false};
  }catch(error){
    return {status:"blocked_or_partial",stage,target:guard.target,error:error.message,
      original_unchanged:digest(await readActor(session,recipe.source_id))===originalDigest,universal_legality_certified:false};
  }finally{guard.restore();}
}
