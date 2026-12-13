// Native advancement entry point: disabled by default, strict arguments, no worker started on bad input.
import test from "node:test";
import assert from "node:assert/strict";
import { nativeAdvancement, nativeSpellbook, nativeBuild } from "../src/native-advancement.mjs";

const session = { session: "s", userId: "u" };
const actor = { _id: "a" };
const CLASS = "Compendium.dnd5e.classes24.Item.phbclcCleric0000";

test("refused unless the service enables it", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeAdvancement(session, { actor: "a", source: { uuid: CLASS } }, actor), /disabled/);
});

test("arguments are validated before any worker starts", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    const bad = [
      [{ actor: "a", source: { uuid: CLASS }, replay_from: "b" }, /Unsupported option/],
      [{ actor: "a" }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", source: { uuid: "Item.abc" } }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", source: { uuid: CLASS }, item: "c" }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", item: "c", level: 1 }, /Explicit target class level/],
      [{ actor: "a", item: "c", level: 21 }, /Explicit target class level/],
      [{ actor: "a", source: { uuid: CLASS }, apply: "yes" }, /apply must be a boolean/],
      [{ actor: "a", source: { uuid: CLASS }, choices_from: "Some Name" }, /choices_from must be an actor ID/],
      [{ actor: "a", source: { uuid: CLASS }, hp: "roll" }, /hp must be "avg" or "max"/]
    ];
    for (const [args, error] of bad) await assert.rejects(nativeAdvancement(session, args, actor, "c"), error);
    await assert.rejects(nativeAdvancement({}, { actor: "a", source: { uuid: CLASS } }, actor), /Authenticated Foundry session/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("native spellbook: disabled by default and strict arguments", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeSpellbook(session, { actor: "a" }, actor), /disabled/);
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    await assert.rejects(nativeSpellbook(session, { actor: "a", level: 3 }, actor), /Unsupported option/);
    await assert.rejects(nativeSpellbook(session, { actor: "a", apply: 1 }, actor), /apply must be a boolean/);
    await assert.rejects(nativeSpellbook(session, { actor: "a", choices: ["x"] }, actor), /choices must be an object/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("native build: strict sources and arguments", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    const ok = { name: "X", class_source: CLASS, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
    await assert.rejects(nativeBuild(session, { ...ok, class_source: "Item.x" }), /class_source must be a compendium item UUID/);
    await assert.rejects(nativeBuild(session, { ...ok, species_source: 3 }), /species_source must be a compendium item UUID/);
    await assert.rejects(nativeBuild(session, { ...ok, abilities: null }), /abilities must be an object/);
    await assert.rejects(nativeBuild(session, { ...ok, spells: "all" }), /Unsupported option/);
    await assert.rejects(nativeBuild(session, { ...ok, folder: "../x" }), /folder must be a folder ID/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("the engine parameter is gone: no legacy fallback can be selected", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    for (const engine of ["legacy", "native"]) {
      await assert.rejects(nativeAdvancement(session, { actor: "a", engine, source: { uuid: CLASS } }, actor), /Unsupported option.*engine/);
      await assert.rejects(nativeSpellbook(session, { actor: "a", engine }, actor), /Unsupported option.*engine/);
    }
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});


import {inspectNativeTrait,previewNativeTrait,installNativeTraitReplay} from "../native-client/trait-flow.mjs";
import {advancementTranscript} from "../native-client/advancement-driver.mjs";
// Synthetic native-shaped flow: deliberately changes the offered options
// after each pick. The adapter must not derive its own replacement pool.
function traitFixture({prior=[],initial=["forced"],first=["a","b"],after={a:["c"],b:["d"],c:[],d:[]},drift=false}={}){
  const calls=[];
  class Trait {
    static typeName="Trait"; static ERROR=Error;
    constructor(actor){this.actor=actor;this.id="trait";this.value={chosen:new Set(prior)};}
    async availableChoices(){
      const picked=[...this.value.chosen].filter(k=>!prior.includes(k)&&!initial.includes(k));
      const options=picked.length?after[picked.at(-1)]??[]:first;
      return options.length?{label:"native label",choices:{asSet:()=>new Set(options)}}:null;
    }
    async unfulfilledChoices(){return {available:[{choices:{asSet:()=>new Set([])}},{choices:{asSet:()=>new Set(first)}}]};}
    async apply(level,data,options){
      calls.push({actor:this.actor,level,data,options});
      if(options?.initial)for(const k of initial)this.value.chosen.add(k);
      else this.value.chosen.add(drift&&this.actor.live?"wrong":data.key);
    }
  }
  function actor(live=false){
    const a={live,items:new Map(),clone:()=>actor(false)},adv=new Trait(a),item={id:"item",system:{advancement:new Map([[adv.id,adv]])}};
    a.items.set(item.id,item);return a;
  }
  const clone=actor(true),item=clone.items.get("item"),adv=item.system.advancement.get("trait"),flow={advancement:adv,item,level:1};
  const step={flow},manager={actor:actor(),clone,step};
  return {flow,adv,step,manager,calls};
}
test("Trait description comes from native current options after native initialization, not an invented replacement pool",async()=>{
  const f=traitFixture();const d=await inspectNativeTrait(f.flow,"6.1.0");
  assert.deepEqual(d.options,["a","b"]);assert.deepEqual(d.initial,["forced"]);assert.equal(d.count,null);
  assert.deepEqual([...f.adv.value.chosen],[]);assert.ok(f.calls.every(c=>c.actor!==f.adv.actor));
  await assert.rejects(inspectNativeTrait(f.flow,"6.2.0"),/6.1.0/);
});
test("Trait detached replay recomputes native availability after each exact ordered selection",async()=>{
  const f=traitFixture();const expected=await previewNativeTrait(f.flow,{chosen:["forced","a","c"]},"6.1.0");
  assert.deepEqual(expected.final,["a","c","forced"]);assert.deepEqual(expected.observed,[{key:"a",options:["a","b"]},{key:"c",options:["c"]}]);
  assert.deepEqual([...f.adv.value.chosen],[]);
  for(const chosen of [["a","d"],["a"],["a","a"],["c","a"],["forced","forced"]])await assert.rejects(previewNativeTrait(f.flow,{chosen},"6.1.0"));
  const prior=traitFixture({prior:["old"]});await assert.rejects(previewNativeTrait(prior.flow,{chosen:["old","a","c"]},"6.1.0"),/prior/);
});
test("Trait manager adapter is single-use, applies the native UI sequence and observes the same transcript",async()=>{
  const f=traitFixture(),answer={chosen:["b","d"]},expected=await previewNativeTrait(f.flow,answer,"6.1.0");let observed=0,failed=0;
  installNativeTraitReplay({manager:f.manager,step:f.step,answer,expected,version:"6.1.0",canContinue:()=>true,onObserved:()=>observed++,onFailure:()=>failed++});
  await f.adv.apply(1,answer,{automatic:true});assert.equal(observed,1);assert.equal(failed,0);
  assert.deepEqual([...f.adv.value.chosen],["forced","b","d"]);assert.equal(Object.hasOwn(f.adv,"apply"),false);
  assert.deepEqual(f.calls.filter(c=>c.actor===f.adv.actor).map(({data,options})=>({data,options})),[{data:{},options:{initial:true}},{data:{key:"b"},options:undefined},{data:{key:"d"},options:undefined}]);
  const transcript={key:"trait@1",type:"Trait",level:1,source:"decision",value:answer,native_trait:expected};
  assert.notEqual(advancementTranscript([transcript]),advancementTranscript([{...transcript,native_trait:{...expected,final:["other"]}}]));
});
test("Trait replay refuses clone identity or native result drift, never authorizes completion",async()=>{
  const f=traitFixture({drift:true}),answer={chosen:["a","c"]},expected=await previewNativeTrait(f.flow,answer,"6.1.0");let observed=0,failed=0;
  const args={manager:f.manager,step:f.step,answer,expected,version:"6.1.0",canContinue:()=>true,onObserved:()=>observed++,onFailure:()=>failed++};
  assert.throws(()=>installNativeTraitReplay({...args,manager:{...f.manager,clone:f.manager.actor}}),/identity/);
  installNativeTraitReplay(args);await assert.rejects(f.adv.apply(1,answer,{automatic:true}),/exact selection/);assert.equal(observed,0);assert.equal(failed,1);assert.equal(Object.hasOwn(f.adv,"apply"),false);
  const g=traitFixture(),plan=await previewNativeTrait(g.flow,answer,"6.1.0");
  installNativeTraitReplay({...args,manager:g.manager,step:g.step,expected:plan,canContinue:()=>false});
  await assert.rejects(g.adv.apply(1,answer,{automatic:true}),/context changed/);assert.deepEqual([...g.adv.value.chosen],[]);
});


test("partial Trait prefix exposes newly offered native options but is not a replay authorization",async()=>{
  const f=traitFixture(),answer={chosen:["a"]};
  const plan=await previewNativeTrait(f.flow,answer,"6.1.0",{allowIncomplete:true});
  assert.deepEqual(plan.pending,{keys:["c"],label:"native label"});assert.deepEqual(plan.manual,["a"]);assert.deepEqual([...f.adv.value.chosen],[]);
  assert.throws(()=>installNativeTraitReplay({manager:f.manager,step:f.step,answer,expected:plan,version:"6.1.0",canContinue:()=>true,onObserved:()=>{},onFailure:()=>{}}),/Incomplete/);
  assert.equal(Object.hasOwn(f.adv,"apply"),false);
});
test("Trait replay interruption stops further native selections on the manager clone",async()=>{
  const f=traitFixture(),answer={chosen:["a","c"]},expected=await previewNativeTrait(f.flow,answer,"6.1.0");let failed=0;
  installNativeTraitReplay({manager:f.manager,step:f.step,answer,expected,version:"6.1.0",canContinue:()=>!f.calls.some(c=>c.actor===f.adv.actor&&c.data.key==="a"),onObserved:()=>assert.fail("completion"),onFailure:()=>failed++});
  await assert.rejects(f.adv.apply(1,answer,{automatic:true}),/context changed/);
  assert.equal(failed,1);assert.deepEqual([...f.adv.value.chosen],["forced","a"]);
});


import {exactBuildItem,exactBuildClass,synchronizeBuildOrigin,requireBuildManagerSteps} from "../native-client/build-native-links.mjs";
function buildLinkFixture(type="race",sourceLetter="A"){
  const field=type==="race"?"race":"background",id="I".repeat(16),uuid="Compendium.synthetic.origins.Item."+sourceLetter.repeat(16);
  const source={type,uuid},user={id:"builder",role:4},calls=[];
  const actor={id:"X".repeat(16),items:new Map(),itemTypes:{race:[],background:[],class:[]},_source:{system:{details:{}}},system:{details:{}},canUserModify:()=>true};
  const item={id,type,actor,_stats:{compendiumSource:uuid},_source:{type,system:{levels:1}},system:{levels:1,identifier:"same-name"}};
  actor.items.set(id,item);actor.itemTypes[type].push(item);
  const write=patch=>{actor._source.system.details[field]=patch["system.details."+field];actor.system.details[field]=item;};
  actor.updateSource=patch=>{calls.push("source");write(patch);};actor.reset=()=>calls.push("reset");actor.update=async patch=>{calls.push("update");write(patch);return actor;};
  const actors=new Map([[actor.id,actor]]);
  return {actor,item,source,user,actors,field,calls};
}
test("build native origin link uses exact owned Item even when prepared fallback already resolves it",async()=>{
  for(const type of ["race","background"]){
    const f=buildLinkFixture(type);f.actor.system.details[f.field]=f.item;
    assert.deepEqual(await synchronizeBuildOrigin(f.actor,f.source),{type,source:f.source.uuid,field:f.field});
    assert.deepEqual(f.calls,["source","reset"]);assert.equal(f.actor._source.system.details[f.field],f.item.id);
    await synchronizeBuildOrigin(f.actor,f.source);assert.deepEqual(f.calls,["source","reset"]);
    const g=buildLinkFixture(type);await synchronizeBuildOrigin(g.actor,g.source,{persisted:true,user:g.user,actors:g.actors});
    assert.deepEqual(g.calls,["update"]);await synchronizeBuildOrigin(g.actor,g.source,{persisted:true,user:g.user,actors:g.actors});assert.deepEqual(g.calls,["update"]);
  }
});
test("build origin link refuses other source, ambiguous Items, wrong raw pointer and missing acknowledgement",async()=>{
  const f=buildLinkFixture();await assert.rejects(synchronizeBuildOrigin(f.actor,{...f.source,uuid:"Compendium.synthetic.origins.Item."+"B".repeat(16)}),/exact owned/);
  f.actor._source.system.details.race="Z".repeat(16);await assert.rejects(synchronizeBuildOrigin(f.actor,f.source),/conflicts/);assert.deepEqual(f.calls,[]);
  const g=buildLinkFixture("background");g.actor.update=async()=>null;
  await assert.rejects(synchronizeBuildOrigin(g.actor,g.source,{persisted:true,user:g.user,actors:g.actors}),/acknowledged/);
  const h=buildLinkFixture();h.actors.delete(h.actor.id);await assert.rejects(synchronizeBuildOrigin(h.actor,h.source,{persisted:true,user:h.user,actors:h.actors}),/ownership/);assert.deepEqual(h.calls,[]);
  const j=buildLinkFixture();j.actor.itemTypes.race.push(j.item);assert.throws(()=>exactBuildItem(j.actor,j.source),/ambiguous/);
});
test("build class selection binds exact UUID and raw/native class level instead of shared identifier",()=>{
  const f=buildLinkFixture("class");assert.equal(exactBuildClass(f.actor,f.source,1),f.item);
  assert.throws(()=>exactBuildClass(f.actor,{...f.source,uuid:"Compendium.synthetic.origins.Item."+"B".repeat(16)},1),/exact owned/);
  f.item._source.system.levels=2;assert.throws(()=>exactBuildClass(f.actor,f.source,1),/level mismatch/);
});
test("empty native manager is closed and refused, never rendered or direct-dropped",async()=>{
  let closed=0;const m={steps:[],close:async opts=>{assert.equal(opts.skipConfirmation,true);closed++;},render:()=>assert.fail("render")};
  await assert.rejects(requireBuildManagerSteps(m,"background"),e=>e.buildCode==="native_direct_drop_path_not_qualified"&&e.buildStage==="background");assert.equal(closed,1);
  const n={steps:[{}]};assert.equal(await requireBuildManagerSteps(n,"class 1"),n);
});
