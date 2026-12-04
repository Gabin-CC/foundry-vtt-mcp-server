import assert from "node:assert/strict";
import {test} from "node:test";
import {recordedMigrationInventory,recoverBuildChoices} from "../src/choice-recovery-2024.mjs";
const actor={_id:"original",type:"character",items:[
  {_id:"oldclass",type:"class",name:"Clerc",system:{identifier:"cleric",levels:12,advancement:[
    {_id:"old4",type:"AbilityScoreImprovement",level:4,title:"ASI",value:{type:"asi",assignments:{wis:2}}},
    {_id:"old8",type:"AbilityScoreImprovement",level:8,title:"ASI",value:{type:"asi",assignments:{con:2}}},
    {_id:"oldskills",type:"Trait",level:1,title:"Skills",value:{chosen:["skills:ins","skills:rel"]}}]}},
  {_id:"oldsub",type:"subclass",name:"Light",system:{identifier:"light-domain",classIdentifier:"cleric"}}]};
const ctx={owner_type:"class",owner_identifier:"cleric"};
const missing=[
  {id:"new4@4",type:"AbilityScoreImprovement",niveau:4,points:2,max_par_carac:2,choice_context:{...ctx,advancement_id:"new4"}},
  {id:"new8@8",type:"AbilityScoreImprovement",niveau:8,points:2,max_par_carac:2,choice_context:{...ctx,advancement_id:"new8"}},
  {id:"new12@12",type:"AbilityScoreImprovement",niveau:12,points:2,max_par_carac:2,choice_context:{...ctx,advancement_id:"new12"}},
  {id:"newskills@1",type:"Trait",niveau:1,nombre:2,options:["Insight (skills:ins)","Religion (skills:rel)"],choice_context:{...ctx,advancement_id:"newskills",title:"Skills"}},
  {id:"newsub@3",type:"Subclass",niveau:3,choice_context:{...ctx,advancement_id:"newsub"},sources_2024:[{uuid:"Compendium.world.subs.Item.light00000000000",identifiant:"light-domain"}]}];
const planner=async(_,input)=>{const pending=missing.filter(p=>!Object.hasOwn(input.choices,p.id));return {pret:!pending.length,choix_requis:pending,choices:input.choices};};
test("read-only recovery remaps changed advancement IDs, retains missing ASI, and uses uniquely linked subclass",async()=>{
  const before=structuredClone(actor);
  const r=await recoverBuildChoices({},actor,{},planner);
  assert.deepEqual(r.choices["new4@4"],{wis:2});
  assert.deepEqual(r.choices["new8@8"],{con:2});
  assert.deepEqual(r.choices["newskills@1"],["skills:ins","skills:rel"]);
  assert.equal(r.choices["newsub@3"],missing[4].sources_2024[0].uuid);
  assert.equal(r.pret,false);
  assert.deepEqual(r.recuperation_choix.unresolved,[{id:"new12@12",reason:"choice_not_recorded"}]);
  assert.deepEqual(actor,before);
});
test("explicit choices win and ambiguous old advancements cannot be silently selected",async()=>{
  const source=structuredClone(actor);
  source.items[0].system.advancement.push({_id:"other8",type:"AbilityScoreImprovement",level:8,value:{type:"asi",assignments:{cha:2}}});
  const r=await recoverBuildChoices({},source,{choices:{"new4@4":{dex:2}}},planner);
  assert.deepEqual(r.choices["new4@4"],{dex:2});
  assert.ok(!Object.hasOwn(r.choices,"new8@8"));
  assert.equal(r.recuperation_choix.unresolved.find(x=>x.id==="new8@8").reason,"ambiguous_recorded_advancement");
});
test("a rejected choice does not suppress other valid recorded choices",async()=>{
  const strict=async(fs,input)=>{if(input.choices["new8@8"])throw Error("invalid target ability");return planner(fs,input);};
  const r=await recoverBuildChoices({},actor,{},strict);
  assert.deepEqual(r.choices["new4@4"],{wis:2});
  assert.equal(r.recuperation_choix.unresolved.find(x=>x.id==="new8@8").reason,"planner_rejected");
  assert.ok(!Object.hasOwn(r.choices,"new8@8"));
});
test("inventory records values per owned advancement, including colliding keys",()=>{
  const source=structuredClone(actor);
  source.items.push({_id:"otherclass",type:"class",system:{identifier:"wizard",levels:4,advancement:[{_id:"old4",type:"AbilityScoreImprovement",level:4,value:{type:"asi",assignments:{int:2}}}]}});
  const r=recordedMigrationInventory(source);
  assert.deepEqual(r.conflicts,["old4@4"]);
  assert.equal(r.choices.filter(x=>x.key==="old4@4").length,2);
});

const id=s=>(s.replace(/[^A-Za-z0-9]/g,"")+"0000000000000000").slice(0,16);
function importedFixture(){
  const mk=(type,name,level)=>({_id:id(name),name,type,system:{identifier:name,level,source:{rules:"2024",book:"PHB 2024"}},flags:{plutonium:{source:"XPHB",hash:name+"_xphb"}}});
  const spell=mk("spell","fixture-spell",1),feat=mk("feat","fixture-feat");
  const pack="world.imports",docs=[spell,feat],uuid=d=>"Compendium."+pack+".Item."+d._id;
  const fs={async worldData(){return {packs:[{id:pack,type:"Item",packageName:"world"}]};},
    async doc(action,type,o){assert.equal(action,"get");return structuredClone(docs.filter(d=>!o.query?._id||d._id===o.query._id));}};
  return {fs,spell,feat,docs,uuid};
}
test("source-less class spell from identified book maps to exact eligible pool, never to another level",async()=>{
  const f=importedFixture(),source=structuredClone(actor);
  source.items.push({...structuredClone(f.spell),_id:id("ownedspell"),system:{...f.spell.system,sourceClass:"cleric",prepared:1}});
  const p={id:"spells:prepared",type:"Spells",nombre:1,choice_context:ctx,options:[f.uuid(f.spell)]};
  const plan=async(_,input)=>({pret:!!input.choices[p.id],choix_requis:input.choices[p.id]?[]:[p]});
  const r=await recoverBuildChoices(f.fs,source,{},plan);
  assert.deepEqual(r.choices[p.id],[f.uuid(f.spell)]);
  source.items.at(-1).system.level=2;
  const bad=await recoverBuildChoices(f.fs,source,{},plan);
  assert.equal(bad.pret,false);
});
test("linked Plutonium sibling feature recovers a choice but unrelated owned feat is never selected",async()=>{
  const f=importedFixture(),source=structuredClone(actor);
  const owner={_id:id("owner"),type:"feat",system:{identifier:"versatile"},flags:{dnd5e:{advancementOrigin:"race.grant"}}};
  const child={...structuredClone(f.feat),_id:id("ownedfeat"),flags:{...f.feat.flags,dnd5e:{advancementOrigin:"race.grant"}}};
  source.items.push(owner,child);
  const p={id:"newchoice",type:"ItemChoice",niveau:0,nombre:1,choice_context:{owner_type:"feat",owner_identifier:"versatile"},options:[f.uuid(f.feat)]};
  const plan=async(_,input)=>({pret:!!input.choices[p.id],choix_requis:input.choices[p.id]?[]:[p]});
  assert.deepEqual((await recoverBuildChoices(f.fs,source,{},plan)).choices[p.id],[f.uuid(f.feat)]);
  child.flags.dnd5e.advancementOrigin="other.grant";
  assert.equal((await recoverBuildChoices(f.fs,source,{},plan)).pret,false);
});
test("missing ASI level stays unresolved even when a general feat is owned",async()=>{
  const f=importedFixture(),source=structuredClone(actor);
  source.items.push({...f.feat,system:{...f.feat.system,type:{value:"feat",subtype:"general"}}});
  const r=await recoverBuildChoices(f.fs,source,{},planner);
  const missing=r.recuperation_choix.unresolved.find(x=>x.id==="new12@12");
  assert.equal(missing.reason,"asi_or_feat_acquisition_level_unknown");
  assert.equal(missing.candidates[0].acquisition_level,null);
  assert.ok(!r.choices["new12@12"]);
});

test("duplicate matching imported spells with the same hash remain ambiguous",async()=>{
  const f=importedFixture(),source=structuredClone(actor);
  source.items.push({...structuredClone(f.spell),_id:id("ownedspell"),system:{...f.spell.system,sourceClass:"cleric",prepared:1}});
  const duplicate={...structuredClone(f.spell),_id:id("duplicate")};
  f.docs.push(duplicate);
  const p={id:"spells:prepared",type:"Spells",nombre:1,choice_context:ctx,options:[f.uuid(f.spell),f.uuid(duplicate)]};
  const plan=async(_,input)=>({pret:!!input.choices[p.id],choix_requis:input.choices[p.id]?[]:[p]});
  const result=await recoverBuildChoices(f.fs,source,{},plan);
  assert.equal(result.pret,false);
  assert.ok(!result.choices[p.id]);
});

test("flattened imports recover a nested choice from the exact ancestor grant level",async()=>{
  const f=importedFixture(),source=structuredClone(actor),cls=source.items[0];
  const child={...structuredClone(f.feat),_id:id("flatChild"),flags:{...f.feat.flags,dnd5e:{advancementOrigin:cls._id+".grant1"}}};
  cls.system.advancement.push({_id:"grant1",type:"ItemGrant",level:1,value:{added:{[child._id]:"."+child._id}}});
  source.items.push(child);
  const p={id:"nestedChoice@1",type:"ItemChoice",niveau:1,nombre:1,options:[f.uuid(f.feat)],
    choice_context:{owner_type:"feat",owner_identifier:"missing-umbrella",ancestors:[{...ctx,level:1,grant_type:"ItemGrant"}]}};
  const plan=async(_,input)=>({pret:!!input.choices[p.id],choix_requis:input.choices[p.id]?[]:[p]});
  const result=await recoverBuildChoices(f.fs,source,{},plan);
  assert.deepEqual(result.choices[p.id],[f.uuid(f.feat)]);
  assert.equal(result.recuperation_choix.recovered[0].evidence.kind,"linked_ancestor_grant");
  p.choice_context.ancestors[0].level=7;
  assert.equal((await recoverBuildChoices(f.fs,source,{},plan)).pret,false);
});
test("a uniquely compatible recorded trait with changed title and configuration can be recovered",async()=>{
  const source=structuredClone(actor);
  const p={id:"newSkills@1",type:"Trait",niveau:1,nombre:2,options:["Insight (skills:ins)","Religion (skills:rel)"],
    choice_context:{...ctx,title:"Skill Proficiencies",mode:"default",trait_choices:[{count:2,pool:["skills:*"]}]}};
  const plan=async(_,input)=>({pret:!!input.choices[p.id],choix_requis:input.choices[p.id]?[]:[p]});
  assert.deepEqual((await recoverBuildChoices({},source,{},plan)).choices[p.id],["skills:ins","skills:rel"]);
  source.items[0].system.advancement.push({_id:"secondSkills",type:"Trait",level:1,value:{chosen:["skills:ins","skills:rel"]}});
  assert.equal((await recoverBuildChoices({},source,{},plan)).pret,false);
});
test("flattened species feature recovers its compatible parent trait only with exact lineage",async()=>{
  const source=structuredClone(actor),race={_id:id("race"),type:"race",system:{identifier:"human",advancement:[
    {_id:"skills",type:"Trait",level:0,value:{chosen:["skills:prc"]}},
    {_id:"grants",type:"ItemGrant",level:0,value:{added:{[id("skillful")]:"."+id("skillful")}}}]}};
  const feat={_id:id("skillful"),type:"feat",system:{identifier:"skillful"},flags:{dnd5e:{advancementOrigin:race._id+".grants"}}};
  source.items.push(race,feat);
  const p={id:"newSkill",type:"Trait",niveau:0,nombre:1,options:["Perception (skills:prc)","Nature (skills:nat)"],
    choice_context:{owner_type:"feat",owner_identifier:"skillful",ancestors:[{owner_type:"race",owner_identifier:"human",level:0,grant_type:"ItemGrant"}]}};
  const plan=async(_,input)=>({pret:!!input.choices[p.id],choix_requis:input.choices[p.id]?[]:[p]});
  const r=await recoverBuildChoices({},source,{},plan);
  assert.deepEqual(r.choices[p.id],["skills:prc"]);
  assert.equal(r.recuperation_choix.recovered[0].evidence.kind,"compatible_ancestor_trait");
  race.system.advancement[1].value.added={};feat.flags.dnd5e.advancementOrigin="unrelated.grant";
  assert.equal((await recoverBuildChoices({},source,{},plan)).pret,false);
});
