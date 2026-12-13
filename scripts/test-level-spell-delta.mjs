import test from "node:test";
import assert from "node:assert/strict";
import {planNativeLevelSpellDelta,validateLevelSpellDeltaChoices} from "../native-client/level-spell-delta.mjs";
const refs=Array.from({length:6},(_,i)=>"Compendium.synthetic.spells.Item."+String(i+1).repeat(16));
const classId="CCCCCCCCCCCCCCCC",classUuid="Compendium.synthetic.classes.Item."+classId;
function fixture(kind="sorcerer",{beforeMax=5,afterMax=6,target=3}={}){
 const user={id:"user",role:4},method=kind==="warlock"?"pact":"spell",membership=new Set(refs);
 const config={DND5E:{spellPreparationStates:{prepared:{value:1},unprepared:{value:0},always:{value:2}},
   spellcasting:{[method]:{slots:true,key:method,computeProgression(p,actor,cls){p[method]=cls.system.levels;},
     calculateSlots(n){return n>=target?{2:2}:{1:2};}}}}};
 const docs=refs.map((uuid,i)=>{const s={identifier:"spell-"+i,level:i===5?3:1,source:{rules:"2024",book:"XPHB"}};
   return {uuid,type:"spell",system:structuredClone(s),_source:{type:"spell",system:structuredClone(s)},testUserPermission:()=>true};});
 const registry={forType:()=>({uuids:membership,identifiers:new Set(docs.filter(d=>membership.has(d.uuid)).map(d=>d.system.identifier))})};
 function subject(level,max){
   const s={identifier:kind,levels:level,source:{rules:"2024"},spellcasting:{type:method,preparation:{max,value:1}}};
   const cls={id:classId,type:"class",isOwner:true,system:structuredClone(s),
     _stats:{compendiumSource:classUuid},_source:{type:"class",system:structuredClone(s),_stats:{compendiumSource:classUuid}},testUserPermission:()=>true};
   const actor={id:"actor",type:"character",items:new Map([[classId,cls]]),spellcastingClasses:{[kind]:cls},itemTypes:{spell:[]},
     canUserModify:u=>u===user,createEmbeddedDocuments(){assert.fail("read-only");},deleteEmbeddedDocuments(){assert.fail("read-only");},
     updateEmbeddedDocuments(){assert.fail("read-only");}};
   cls.parent=actor;
   actor.add=(id,uuid,s)=>{
     const item={id,type:"spell",parent:actor,isOwner:true,system:{...structuredClone(s),countsPrepared:s.level>0&&s.prepared===1},
       _stats:{compendiumSource:uuid},_source:{type:"spell",system:structuredClone(s),_stats:{compendiumSource:uuid}},testUserPermission:()=>true};
     actor.items.set(id,item);actor.itemTypes.spell.push(item);return item;
   };
   actor.add("old",refs[0],{...docs[0].system,sourceItem:"class:"+kind,method,prepared:1});
   return actor;
 }
 const actor=subject(target-1,beforeMax),clone=subject(target,afterMax);
 const runtime={user,system:{version:"6.1.0"},actors:new Map([[actor.id,actor]])};
 const deps={runtime,config,registry,resolve:async uuid=>docs.find(d=>d.uuid===uuid),
   checkOwned:async()=>({blocking:false}),checkSource:async doc=>({blocking:doc._source.system.source.book!=="XPHB"}),
   discover:async()=>({candidates:new Map(docs.filter(d=>membership.has(d.uuid)).map(d=>[d.system.identifier,d])),
     ambiguous:new Set(),unlinked:0,disagreement:0,unresolved:0,gaps:[],certified:false})};
 const plan=choices=>planNativeLevelSpellDelta(actor,clone,classId,target,choices,deps);
 return {actor,clone,runtime,deps,docs,membership,plan,method};
}
test("native level delta preserves historical deficits and permits one optional swap",async()=>{
 for(const kind of ["bard","sorcerer","warlock"]){
   const f=fixture(kind);
   const p=await f.plan();
   assert.equal(p.status,"decision_required");assert.equal(p.additions_required,1);
   assert.equal(p.native_preparation.historical_deficit,4);assert.equal(p.native_preparation.expected_after,2);
   assert.equal(p.options.length,4);assert.equal(p.replaceable[0].id,"old");
   const q=await f.plan({add:[refs[1]],replace:{item:"old",uuid:refs[2]}});
   assert.equal(q.status,"preview");assert.equal(q.method,f.method);
   assert.equal(q.add.length,2);assert.equal(q.add[1].kind,"replacement");assert.equal(q.remove.id,"old");
   assert.equal(f.actor.itemTypes.spell.length,1);assert.equal(f.clone.itemTypes.spell.length,1);
 }
 const flat=fixture("warlock",{beforeMax:5,afterMax:5});
 const p=await flat.plan({add:[],replace:{item:"old",uuid:refs[1]}});
 assert.equal(p.additions_required,0);assert.equal(p.add.length,1);
 const two=fixture("bard",{beforeMax:5,afterMax:7});
 assert.equal((await two.plan({add:[refs[1],refs[2]],replace:null})).add.length,2);
});
test("no historical repair, duplicate, excluded source, invalid removal or over-level acquisition",async()=>{
 const good={add:[refs[1]],replace:null};
 for(const value of [
   {add:[refs[1],refs[2]],replace:null},{add:[],replace:null},
   {add:[refs[0]],replace:null},{add:[refs[5]],replace:null},
   {add:[refs[1]],replace:{item:"old",uuid:refs[1]}},
   {add:[refs[1]],replace:{item:"wrong",uuid:refs[2]}},
   {add:[refs[1]],replace:{item:"old",uuid:refs[2],second:refs[3]}}
 ])await assert.rejects(fixture().plan(value),/unverified/);
 const excluded=fixture();excluded.docs[1]._source.system.source.book="WoW";await assert.rejects(excluded.plan(good));
 const gap=fixture();gap.deps.discover=async()=>({candidates:new Map(),ambiguous:new Set(["spell-1"]),unlinked:1,disagreement:0,unresolved:0,gaps:[{kind:"ambiguous",level:1}],certified:false});
 assert.equal((await gap.plan()).status,"incomplete");await assert.rejects(gap.plan(good));
 assert.throws(()=>validateLevelSpellDeltaChoices({add:[refs[1]]},1));
});
test("raw/prepared identity, native class facts, grants and actual actor permission fail closed",async()=>{
 const good={add:[refs[1]],replace:null};
 let f=fixture();
 f.clone.add("grant",refs[3],{...f.docs[3].system,sourceItem:"class:sorcerer",method:"spell",prepared:2});
 const grant=f.clone.items.get("grant");
 grant.flags={dnd5e:{advancementOrigin:"parent.grant"}};grant._source.flags=structuredClone(grant.flags);
 assert.equal((await f.plan(good)).status,"preview");
 grant._source.flags.dnd5e.advancementOrigin="wrong.grant";await assert.rejects(f.plan(good));
 f=fixture();f.clone.spellcastingClasses.sorcerer.system.spellcasting.preparation.value=2;await assert.rejects(f.plan(good));
 f=fixture();f.deps.checkSource=async()=>{f.membership.delete(refs[3]);return {blocking:false};};await assert.rejects(f.plan(good));
 f=fixture();f.deps.checkSource=async()=>{f.runtime.actors.delete(f.actor.id);return {blocking:false};};await assert.rejects(f.plan(good));
 f=fixture();f.deps.checkSource=async()=>{f.actor.items.get(classId).isOwner=false;return {blocking:false};};await assert.rejects(f.plan(good));
 f=fixture();f.actor.itemTypes.spell[0]._source._stats.compendiumSource=refs[3];await assert.rejects(f.plan(good));
 f=fixture("bard",{target:10});await assert.rejects(f.plan(good)); // Magical Secrets not inferred
 f=fixture("wizard");await assert.rejects(f.plan(good));
});

test("replacement menu omits an unverified owned target without blocking new acquisition",async()=>{
 const f=fixture();
 f.deps.checkOwned=async item=>({blocking:item.id==="old"});
 const p=await f.plan();
 assert.equal(p.status,"decision_required");assert.equal(p.replaceable.length,0);
 assert.equal((await f.plan({add:[refs[1]],replace:null})).status,"preview");
 await assert.rejects(f.plan({add:[refs[1]],replace:{item:"old",uuid:refs[2]}}));
});
test("selected removal identity and raw state survive the last source await",async()=>{
 for(const mutate of [
   f=>{const old=f.actor.items.get("old"),copy={...old};f.actor.items.set("old",copy);f.actor.itemTypes.spell[0]=copy;},
   f=>{f.actor.items.get("old").isOwner=false;},
   f=>{f.actor.items.get("old")._source.system.extra="changed";}
 ]){
   const f=fixture();f.deps.checkSource=async doc=>{if(doc.uuid===refs[2])mutate(f);return {blocking:false};};
   await assert.rejects(f.plan({add:[refs[1]],replace:{item:"old",uuid:refs[2]}}));
 }
});
