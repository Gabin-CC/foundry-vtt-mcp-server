import assert from "node:assert/strict";
import {test} from "node:test";
import {solveAbilityConstraints,ABIL} from "../src/ability-constraints.mjs";
const scores=(str,dex,con,int,wis,cha)=>({str,dex,con,int,wis,cha});
function model(){
  return {base:scores(8,14,15,10,15,10),final:scores(8,14,16,10,20,10),
    origin:{key:"bg",points:3,cap:2,allowed:["con","int","wis"]},
    slots:[4,8,12].map(level=>({key:"asi@"+level,level,points:2,cap:2,allowed:ABIL,allowFeat:true})),
    feats:[{uuid:"war",asiKey:"warASI",allowed:["int","wis","cha"],minLevel:4,spellcasting:true},
      {uuid:"res",asiKey:"resASI",saveKey:"save",allowed:ABIL,minLevel:4,resilient:true,allowedSaves:["con"]}],
    initialSaves:["wis","cha"],order:Array(12).fill("cleric"),
    contexts:Array.from({length:12},(_,i)=>({newClass:i===0,classes:["cleric"],spellcasting:true,shield:true})),
    fixed:{bg:{con:1,wis:2}}};
}
test("finds multiple legal acquisition orders with exact final scores and coupled Resilient save",()=>{
  const m=model();m.base=scores(8,14,14,10,15,10);
  const r=solveAbilityConstraints(m);
  assert.equal(r.status,"multiple");
  for(const s of r.solutions){
    assert.deepEqual(s.final,m.final);
    assert.deepEqual(s.choices.resASI,{con:1});
    assert.deepEqual(s.choices.save,["saves:con"]);
    assert.ok(s.saves.includes("con"));
    assert.equal(s.trace.filter(t=>t.choice.feat).length,2);
  }
});
test("fixed decisions can determine a unique compatible progression",()=>{
  const m=model();m.base=scores(8,14,14,10,15,10);
  Object.assign(m.fixed,{"asi@4":{feat:"war"},"asi@8":{feat:"res"},"asi@12":{wis:2},warASI:{wis:1},resASI:{con:1},save:["saves:con"]});
  const r=solveAbilityConstraints(m);
  assert.equal(r.status,"unique");
  assert.equal(r.exhaustive,true);
});
test("out of range scores and too many required feats are explicit incompatibilities",()=>{
  const m=model();m.final.str=0;
  assert.equal(solveAbilityConstraints(m).reason,"final_scores_outside_supported_range");
  m.final.str=8;m.slots=[];
  assert.equal(solveAbilityConstraints(m).reason,"more_required_general_feats_than_slots");
});
test("spellcasting and Resilient prerequisites are checked before acquisition",()=>{
  const m=model();m.base=scores(8,14,14,10,15,10);
  m.contexts.forEach(c=>c.spellcasting=false);
  assert.equal(solveAbilityConstraints(m).status,"incompatible");
  m.contexts.forEach(c=>c.spellcasting=true);
  m.initialSaves.push("con");
  assert.equal(solveAbilityConstraints(m).status,"incompatible");
});
test("multiclass entry checks pre-acquisition ability scores not final scores",()=>{
  const m={base:scores(12,10,10,10,12,13),final:scores(13,10,11,10,14,14),
    origin:{key:"bg",points:3,cap:2,allowed:["con","wis","cha"]},fixed:{bg:{con:1,wis:1,cha:1},"asi@5":{str:1,wis:1}},
    slots:[{key:"asi@5",level:5,points:2,cap:2,allowed:ABIL,allowFeat:true}],feats:[],initialSaves:[],
    order:["cleric","paladin","cleric","cleric","cleric"],contexts:[
      {newClass:true,classes:["cleric"]},{newClass:true,classes:["cleric","paladin"]},
      ...Array.from({length:3},()=>({newClass:false,classes:["cleric","paladin"]}))]};
  assert.equal(solveAbilityConstraints(m).status,"incompatible");
});
test("bounded search never claims no solution or uniqueness after budget exhaustion",()=>{
  const m=model();m.base=undefined;
  const r=solveAbilityConstraints(m,{maxNodes:1});
  assert.equal(r.status,"search_incomplete");assert.equal(r.exhaustive,false);
});

import {synthesize} from "../src/synth.mjs";
test("reviewed PHB import with no ASI gets deterministic ability advancement, not a raw-source write",async()=>{
  const raw={_id:"telepathic000001",type:"feat",flags:{plutonium:{source:"XPHB"}},system:{identifier:"telepathic",source:{rules:"2024",book:"PHB 2024"},type:{value:"feat",subtype:"general"},advancement:{}}};
  const original=structuredClone(raw);
  const result=await synthesize({},structuredClone(raw),raw);
  const asi=Object.values(result.system.advancement).find(a=>a.type==="AbilityScoreImprovement");
  assert.deepEqual(asi.configuration.locked,["str","dex","con"]);
  assert.equal(asi.configuration.points,1);
  assert.deepEqual(raw,original);
  assert.deepEqual((await synthesize({},structuredClone(raw),raw)).system.advancement,result.system.advancement);
  const unknown=structuredClone(raw);unknown.system.source.rules="2014";
  assert.deepEqual((await synthesize({},structuredClone(unknown),unknown)).system.advancement,{});
});
test("reviewed fixed feat ASI is not replaced by a synthetic choice",async()=>{
  const raw={_id:"fixedFeat0000001",type:"feat",flags:{plutonium:{source:"XPHB"}},system:{identifier:"great-weapon-master",source:{rules:"2024",book:"PHB 2024"},type:{value:"feat",subtype:"general"},advancement:{fixed:{_id:"fixed",type:"AbilityScoreImprovement",level:0,configuration:{points:1,cap:1,fixed:{str:1}}}}}};
  const result=await synthesize({},structuredClone(raw),raw);
  assert.deepEqual(result.system.advancement,raw.system.advancement);
});

import {planAbilityReconstruction} from "../src/ability-reconstruction.mjs";
test("constraint adapter reads exact sources and emits a consumable background and class ASI recipe",async()=>{
  const make=(type,identifier,id,advancement,extra={})=>({_id:id,name:identifier,type,system:{identifier,source:{rules:"2024"},advancement,...extra}});
  const cls=make("class","cleric","testCleric000001",[
    ...[4,8].map(level=>({_id:"asi"+level,type:"AbilityScoreImprovement",level,configuration:{points:2,cap:2,locked:[]}})),
    {_id:"saves",type:"Trait",level:1,configuration:{grants:["saves:wis","saves:cha"]}}],{spellcasting:{progression:"full"}});
  const race=make("race","human","testHuman0000001",[]);
  const bg=make("background","sage","testSage00000001",[{_id:"bgASI",type:"AbilityScoreImprovement",level:0,configuration:{points:3,cap:2,locked:["str","dex","cha"]}}]);
  const packs={"dnd5e.classes24":[cls],"dnd5e.origins24":[race,bg]};
  const fs={async worldData(){return {packs:Object.keys(packs).map(id=>({id,type:"Item",packageName:"dnd5e"}))};},
    async doc(action,type,o){assert.equal(action,"get");return structuredClone((packs[o.pack]||[]).filter(i=>!o.query?._id||o.query._id===i._id));}};
  const row=(doc,pack,ownedId)=>({id:ownedId,nom:doc.name,identifiant:doc.system.identifier,source_2024_proposee:{uuid:"Compendium."+pack+".Item."+doc._id}});
  const base=scores(8,14,14,10,15,10),target=scores(8,14,15,10,20,11);
  const actor={type:"character",_id:"sourceActor",system:{abilities:Object.fromEntries(Object.entries(target).map(([k,value])=>[k,{value}]))},items:[
    {...cls,_id:"oldClass",system:{...cls.system,levels:8,advancement:[]}},
    {...race,_id:"oldRace"},{...bg,_id:"oldBg",system:{...bg.system,advancement:[]}}]};
  const before=structuredClone(actor),r=await planAbilityReconstruction(fs,actor,{classes:[row(cls,"dnd5e.classes24","oldClass")],
    species:[row(race,"dnd5e.origins24","oldRace")],backgrounds:[row(bg,"dnd5e.origins24","oldBg")],
    chronology:{ordre_selectionne:Array(8).fill("cleric")}}, {abilities:base});
  assert.ok(["unique","multiple"].includes(r.status),JSON.stringify(r));
  assert.deepEqual(r.solutions[0].final,target);
  assert.ok(r.solutions[0].choices.bgASI);
  assert.ok(r.solutions[0].choices["asi4@4"]);
  assert.ok(r.solutions[0].choices["asi8@8"]);
  assert.deepEqual(actor,before);
});
