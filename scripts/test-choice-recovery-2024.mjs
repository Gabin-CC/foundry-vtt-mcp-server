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
