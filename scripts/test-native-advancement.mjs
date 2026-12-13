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

test("Wizard level learning choice validation is exact, never a count of historical deficits",async()=>{
 const {validateWizardLearningChoices}=await import("../native-client/wizard-level-learning.mjs");
 const a="Compendium.synthetic.spells.Item.AAAAAAAAAAAAAAAA",b="Compendium.synthetic.spells.Item.BBBBBBBBBBBBBBBB";
 assert.deepEqual(validateWizardLearningChoices([b,a]),[a,b]);
 for(const value of [undefined,[],[a],[a,a],[a,b,a],[a,"Fireball"]])assert.throws(()=>validateWizardLearningChoices(value),/exactly two/);
});
test("Wizard learning is bound to the exact native preview transcript and companion fingerprint",async()=>{
 const {replayNativeAdvancement}=await import("../native-client/run.mjs");
 const args={apply:true,learnSpells:["a","b"],choices:{}};
 const calls=[];
 const result=await replayNativeAdvancement(args,async(request,transcript,fingerprint)=>{
   calls.push({request,transcript,fingerprint});
   return request.apply?{status:"committed"}:{status:"preview",applied:[],wizard_learning:{fingerprint:"exact"}};
 });
 assert.equal(result.status,"committed");assert.equal(calls.length,2);assert.equal(calls[1].fingerprint,"exact");
 let count=0;assert.equal((await replayNativeAdvancement(args,async()=>{count++;return {status:"preview",applied:[]};})).status,"invalid_decision");
 assert.equal(count,1);
});


test("Wizard level learning only adds two unprepared exact spells after the same class transition",async()=>{
 const {createWizardLearningContext,wizardLearningDecision}=await import("../native-client/wizard-level-learning.mjs");
 const ids=["AAAAAAAAAAAAAAAA","BBBBBBBBBBBBBBBB","CCCCCCCCCCCCCCCC","DDDDDDDDDDDDDDDD"];
 const refs=ids.map(id=>"Compendium.synthetic.spells.Item."+id),classId="EEEEEEEEEEEEEEEE";
 const classUuid="Compendium.synthetic.classes.Item."+classId,user={id:"user",role:4};
 const choices=[refs[1],refs[2]];
 const fixture=()=>{
   const states={unprepared:{value:0}},models={spell:{key:"spell",slots:true,
     computeProgression(p,actor,cls){p.spell=cls.system.levels;},
     calculateSlots(n){return n>=3?{1:4,2:2}:{1:3};}}};
   const config={DND5E:{spellPreparationStates:states,spellcasting:models}};
   const membership=new Set(refs),registry={forType:()=>({uuids:membership})};
   const docs=refs.map((uuid,i)=>{const s={identifier:"spell-"+i,level:i===1?2:1,source:{rules:"2024",book:"XPHB"}};
     return {uuid,type:"spell",system:{...s},_source:{type:"spell",system:structuredClone(s)},testUserPermission:()=>true};});
   function actorAt(level){
     const sys={identifier:"wizard",source:{rules:"2024"},levels:level,spellcasting:{type:"spell"}};
     const cls={id:classId,type:"class",isOwner:true,_stats:{compendiumSource:classUuid},
       system:structuredClone(sys),_source:{type:"class",system:structuredClone(sys),_stats:{compendiumSource:classUuid}},testUserPermission:()=>true};
     const actor={id:"actor",type:"character",items:new Map([[classId,cls]]),spellcastingClasses:{wizard:cls},itemTypes:{spell:[]},
       canUserModify:u=>u===user};
     cls.parent=actor;
     const add=(id,uuid,system)=>{const i={id,type:"spell",parent:actor,isOwner:true,_stats:{compendiumSource:uuid},
       system:structuredClone(system),_source:{type:"spell",system:structuredClone(system),_stats:{compendiumSource:uuid}},testUserPermission:()=>true};
       actor.items.set(id,i);actor.itemTypes.spell.push(i);return i;};
     // Deliberately incomplete old spellbook: exactly two new spells, no repair.
     add("owned-old",refs[0],{...docs[0].system,sourceItem:"class:wizard",method:"spell",prepared:1});
     actor.add=add;return actor;
   }
   const actor=actorAt(2),clone=actorAt(3);let writes=0,ackMode="normal";
   const runtime={user,system:{version:"6.1.0"},actors:new Map([[actor.id,actor]]),
     items:{fromCompendium:doc=>({type:"spell",_stats:{compendiumSource:doc.uuid},system:structuredClone(doc.system)})}};
   actor.createEmbeddedDocuments=async(type,data)=>{writes++;
     const created=data.map((raw,i)=>actor.add("new-"+i,raw._stats.compendiumSource,raw.system));
     return ackMode==="wrong"?[created[0],actor.itemTypes.spell[0]]:created;};
   const deps={runtime,config,registry,resolve:async uuid=>docs.find(d=>d.uuid===uuid),
     discover:async()=>({candidates:new Map(docs.filter(d=>membership.has(d.uuid)).map(d=>[d.system.identifier,d])),
       ambiguous:new Set(),unlinked:0,disagreement:0,unresolved:0,gaps:[],certified:false}),
     checkSource:async doc=>({blocking:doc._source.system.source.book!=="XPHB"}),checkOwned:async()=>({blocking:false})};
   const gain=()=>{const cls=actor.items.get(classId);cls.system.levels=3;cls._source.system.levels=3;};
   const context=(picked=choices)=>createWizardLearningContext(actor,classId,3,picked,deps);
   return {actor,clone,deps,membership,docs,runtime,context,gain,writes:()=>writes,wrongAck:()=>ackMode="wrong"};
 };
 let f=fixture(),ctx=f.context([]);
 const options=await ctx.plan(f.clone);
 assert.equal(options.status,"decision_required");assert.equal(options.count,2);assert.equal(options.options.length,3);
 assert.deepEqual(wizardLearningDecision(options,3).decision,{argument:"learn_spells",type:"array",items:"exact_compendium_item_uuid",count:2,retain_native_advancement_choices:true});
 assert.equal(options.options.some(o=>o.uuid===refs[0]),false);assert.equal(f.writes(),0);
 f=fixture();f.membership.delete(refs[2]);f.membership.delete(refs[3]);
 assert.equal((await f.context([]).plan(f.clone)).status,"incomplete");
 f=fixture();f.deps.discover=async()=>({candidates:new Map(),ambiguous:new Set(["spell-1"]),unlinked:1,disagreement:0,unresolved:0,gaps:[{kind:"ambiguous",level:2}],certified:false});
 await assert.rejects(f.context().plan(f.clone));assert.equal(f.writes(),0);
 f=fixture();ctx=f.context();
 const preview=await ctx.plan(f.clone);
 assert.equal(preview.maxLevel,2);assert.equal(preview.rows.length,2);assert.equal(f.writes(),0);
 await assert.rejects(ctx.applyAfterCompletion(preview.fingerprint));assert.equal(f.writes(),0);
 f=fixture();ctx=f.context();const p=await ctx.plan(f.clone);f.gain();
 const committed=await ctx.applyAfterCompletion(p.fingerprint);
 assert.equal(committed.learned.length,2);assert.equal(f.actor.itemTypes.spell.length,3);assert.equal(f.writes(),1);
 assert.equal(f.actor.itemTypes.spell[1].system.prepared,0);
 await assert.rejects(ctx.applyAfterCompletion(p.fingerprint));assert.equal(f.writes(),1);
 f=fixture();ctx=f.context([refs[0],refs[1]]);await assert.rejects(ctx.plan(f.clone));assert.equal(f.writes(),0);
 f=fixture();f.docs[2].system.identifier=f.docs[1].system.identifier;f.docs[2]._source.system.identifier=f.docs[1].system.identifier;
 await assert.rejects(f.context().plan(f.clone));
 f=fixture();f.docs[2].system.level=3;f.docs[2]._source.system.level=3;await assert.rejects(f.context().plan(f.clone));
 f=fixture();f.docs[2]._source.system.source.book="WoW";await assert.rejects(f.context().plan(f.clone));
 f=fixture();ctx=f.context();const stale=await ctx.plan(f.clone);f.gain();f.membership.delete(refs[3]);
 await assert.rejects(ctx.applyAfterCompletion(stale.fingerprint));assert.equal(f.writes(),0);
 f=fixture();ctx=f.context();f.gain();await assert.rejects(ctx.applyAfterCompletion("external-fingerprint"));assert.equal(f.writes(),0);
 f=fixture();ctx=f.context();const revoke=await ctx.plan(f.clone);f.gain();f.runtime.user={...user,role:1};
 await assert.rejects(ctx.applyAfterCompletion(revoke.fingerprint));assert.equal(f.writes(),0);
 f=fixture();ctx=f.context();const wrong=await ctx.plan(f.clone);f.gain();f.wrongAck();
 await assert.rejects(ctx.applyAfterCompletion(wrong.fingerprint));assert.equal(f.writes(),1);
 f=fixture();f.deps.checkSource=async doc=>{if(doc.uuid===refs[2])f.runtime.actors.delete(f.actor.id);return {blocking:false};};
 await assert.rejects(f.context().plan(f.clone));assert.equal(f.writes(),0);
 f=fixture();const grant=f.clone.add("native-grant",refs[3],{...f.docs[3].system,sourceItem:"class:wizard",method:"spell",prepared:2});
 grant.flags={dnd5e:{advancementOrigin:"parent.grant"}};grant._source.flags=structuredClone(grant.flags);
 assert.equal((await f.context().plan(f.clone)).rows.length,2);
 grant._source.system.sourceItem="class:cleric";await assert.rejects(f.context().plan(f.clone));
 grant._source.system.sourceItem="class:wizard";grant._source.flags.dnd5e.advancementOrigin="wrong.grant";await assert.rejects(f.context().plan(f.clone));
 f=fixture();f.actor.itemTypes.spell[0]._source._stats.compendiumSource=refs[3];
 assert.throws(()=>f.context(),/unverified/);
 // Final class/registry identity must survive the LAST post-create proof.
 for(const mutate of [
   f=>f.membership.delete(refs[3]),
   f=>{const cls=f.actor.items.get(classId);cls.isOwner=false;},
   f=>{const cls=f.actor.items.get(classId),replacement={...cls};f.actor.items.set(classId,replacement);f.actor.spellcastingClasses.wizard=replacement;},
   f=>{const cls=f.actor.items.get(classId);cls.system.levels=4;cls._source.system.levels=4;},
   f=>{f.actor.items.get(classId)._source.system.extra="changed";}
 ]){
   f=fixture();f.deps.checkOwned=async item=>{if(item.id==="new-1")mutate(f);return {blocking:false};};
   ctx=f.context();const planned=await ctx.plan(f.clone);f.gain();
   await assert.rejects(ctx.applyAfterCompletion(planned.fingerprint));assert.equal(f.writes(),1);
 }
});


test("native companion verification runs before first database write, then retains existing verification",async()=>{
 const {withFinalCloneCompanionCheck}=await import("../native-client/advancement-driver.mjs");
 const {withCompletionProvenance,registerCompletionProof}=await import("../native-client/native-completion-provenance.mjs");
 let writes=0,baseChecks=0,companionChecks=0,valid=true;
 const clone={id:"clone"};
 const backend={create:async()=>{writes++;return [];},update:async()=>{writes++;return [];},delete:async()=>[],modifyDocumentBatch:async()=>[]};
 const verifier=()=>withFinalCloneCompanionCheck(async()=>{baseChecks++;},async seen=>{
   assert.equal(seen,clone);companionChecks++;return ()=>valid;
 },clone);
 await withCompletionProvenance(backend,async()=>{
   const token=registerCompletionProof(verifier());
   await backend.create();
   assert.equal(token.verified,1);valid=false;
   await backend.update();
   assert.equal(token.verified,2);token.release();
 });
 assert.equal(writes,2);assert.equal(baseChecks,2);assert.equal(companionChecks,1);
 await withCompletionProvenance(backend,async()=>{
   const token=registerCompletionProof(verifier());
   await assert.rejects(backend.create(),/companion plan changed/);
   assert.equal(token.verified,0);assert.equal(token.failed,true);
   await assert.rejects(backend.create(),/previously refused/);token.release();
 });
 assert.equal(writes,2);
 valid=true;
 await withCompletionProvenance(backend,async()=>{
   const token=registerCompletionProof(withFinalCloneCompanionCheck(async()=>{valid=false;},async()=>()=>valid,clone));
   await assert.rejects(backend.create(),/companion plan changed/);token.release();
 });
 assert.equal(writes,2);
 let release,entered;
 const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
 await withCompletionProvenance(backend,async()=>{
   const token=registerCompletionProof(withFinalCloneCompanionCheck(async()=>{},async()=>{
     entered();await gate;return ()=>true;
   },clone));
   const pending=backend.create();await ready;
   await assert.rejects(backend.update(),/companion verification unavailable/);
   release();await assert.rejects(pending,/companion verification unavailable/);
   assert.equal(token.failed,true);assert.equal(token.verified,0);token.release();
 });
 assert.equal(writes,2);
});
