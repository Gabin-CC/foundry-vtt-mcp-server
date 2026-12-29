// Native option resolution: replaced entries and duplicate copies are resolved from data, and reported.
import test from "node:test";
import assert from "node:assert/strict";
import { preferredEntries, AdvancementSession, advancementTranscript } from "../native-client/advancement-driver.mjs";

test("the native manager initializes fixed increases on its clone before an ASI decision", async () => {
  const actor = {}, clone = { system: { abilities: {}, _source: { abilities: {} } } };
  const calls = [];
  const adv = {
    actor: clone, id: "bonus", constructor: { typeName: "AbilityScoreImprovement" },
    configuration: { fixed: { str: 2, con: 1 }, points: 0 }, value: {},
    toObject() { return { configuration: this.configuration, value: this.value }; },
    async apply(level, data, options) {
      calls.push({ level, data, options });
      this.value.assignments = { str: 1, con: 1 }; // Native limits may change what actually applies.
    }
  };
  const flow = { advancement: adv, level: 0, item: { id: "source", name: "Fixture", system: {} } };
  const step = { flow, type: "forward" };
  const answer = { type: "asi", assignments: {} };
  const session = new AdvancementSession({ actor, decisions: { "bonus@0": answer } });
  const manager = { actor, clone, step, render: () => session.resolve({ status: "resumed" }) };
  assert.equal(session.onPreRender(manager), false);
  assert.equal(session.onPreRender(manager), false);
  const result = await session.done;
  assert.equal(result.status, "resumed", JSON.stringify(result));
  assert.deepEqual(calls, [{ level: 0, data: {}, options: { initial: true } }]);
  assert.deepEqual(await flow.getAutomaticApplicationValue(), { type: "asi", assignments: {} });
  assert.deepEqual(session.applied[0].native_fixed, { str: 1, con: 1 });
  assert.notEqual(advancementTranscript(session.applied),
    advancementTranscript([{ ...session.applied[0], native_fixed: { str: 2, con: 1 } }]));
  assert.equal(session.onPreRender(manager), undefined);
  assert.equal(calls.length, 1);
});

const sub = (uuid, identifier, extra = {}) => ({ uuid, name: identifier, type: "subclass",
  system: { identifier, classIdentifier: "cleric", source: { rules: "2024" } }, ...extra });
const WORLD_LIGHT = "Compendium.world.classes-and-sous-classes.Item.37wPLT72WYbbSq87";
const FIX_LIGHT = "Compendium.correctifs-dnd5e-2024.classes-et-sous-classes.Item.37wPLT72WYbbSq87";
const SRD_LIFE = "Compendium.dnd5e.classes24.Item.phbclcLifeDomain";
const WORLD_LIFE = "Compendium.world.classes-and-sous-classes.Item.AAAAAAAAAAAAAAAA";

const none = async () => false;

test("a replaced entry is superseded by the correctif that declares it", async () => {
  const { kept, superseded } = await preferredEntries([sub(WORLD_LIGHT, "light-domain"),
    sub(FIX_LIGHT, "light-domain", { flags: { vecna: { custom: { remplace: WORLD_LIGHT } } } })], none);
  assert.deepEqual(kept.map(e => e.uuid), [FIX_LIGHT]);
  assert.equal(superseded[0].uuid, WORLD_LIGHT);
  assert.equal(superseded[0].replaced_by, FIX_LIGHT);
});

test("subclasses: the system's document wins over the world's importer-only copy; distinct documents are kept", async () => {
  const { kept, superseded } = await preferredEntries([sub(SRD_LIFE, "life-domain"), sub(WORLD_LIFE, "life-domain"), sub(WORLD_LIGHT, "light-domain")], none);
  assert.deepEqual(kept.map(e => e.uuid).sort(), [SRD_LIFE, WORLD_LIGHT].sort());
  assert.deepEqual(superseded.map(e => [e.uuid, e.replaced_by]), [[WORLD_LIFE, SRD_LIFE]]);
});

test("feats: the world's (Plutonium) copy wins over the system's SRD copy when neither grants natively", async () => {
  const feat = (uuid) => ({ uuid, name: "Alert", type: "feat", system: { identifier: "alert", source: { rules: "2024" } } });
  const { kept } = await preferredEntries([feat("Compendium.dnd5e.feats24.Item.phbftAlert000000"), feat("Compendium.world.dons.Item.BBBBBBBBBBBBBBBB")], none);
  assert.deepEqual(kept.map(e => e.uuid), ["Compendium.world.dons.Item.BBBBBBBBBBBBBBBB"]);
});

test("same identifier under different rules or classes is not merged", async () => {
  const a = sub(WORLD_LIFE, "life-domain");
  const b = { ...sub(SRD_LIFE, "life-domain"), system: { identifier: "life-domain", classIdentifier: "cleric", source: { rules: "2014" } } };
  assert.equal((await preferredEntries([a, b], none)).kept.length, 2);
});

test("a copy that grants natively wins over an importer-only copy, whatever the source", async () => {
  const feat = (uuid) => ({ uuid, name: "Skilled", type: "feat", system: { identifier: "skilled", source: { rules: "2024" } } });
  const SRD = "Compendium.dnd5e.origins24.Item.phbftSkilled0000", WORLD = "Compendium.world.dons.Item.CCCCCCCCCCCCCCCC";
  const { kept, superseded } = await preferredEntries([feat(WORLD), feat(SRD)], async e => e.uuid === SRD);
  assert.deepEqual(kept.map(e => e.uuid), [SRD]);
  assert.deepEqual(superseded.map(e => [e.uuid, e.replaced_by]), [[WORLD, SRD]]);
});

test("step keys: a document granted twice (repeatable feat) gets numbered keys, stable by order of appearance", async () => {
  const { stepKey } = await import("../native-client/advancement-driver.mjs");
  const step = (itemId, advId = "Mm4MAeZK89zGqmyH", level = 0) => ({ flow: { advancement: { id: advId }, level, item: { id: itemId } } });
  const keys = new Map();
  assert.equal(stepKey(step("first"), keys), "Mm4MAeZK89zGqmyH@0");
  assert.equal(stepKey(step("second"), keys), "Mm4MAeZK89zGqmyH@0#2");
  assert.equal(stepKey(step("first"), keys), "Mm4MAeZK89zGqmyH@0");       // the same flow rendered again
  assert.equal(stepKey(step("other", "AAAAAAAAAAAAAAAA"), keys), "AAAAAAAAAAAAAAAA@0");
  assert.equal(stepKey(step("second")), "Mm4MAeZK89zGqmyH@0");             // without a registry: the plain key
});

test("replacement options and the native two-step application preserve stable source identity", async () => {
  const { replacementOptions, beginReplacement, finishReplacement } = await import("../native-client/advancement-replacements.mjs");
  const items = new Map([["old",{}],["keep",{}]]);
  const adv = { actor:{items}, value:{added:{1:{old:"Compendium.a.Item.x",keep:"Compendium.a.Item.y"}},replaced:{}},
    getCounts:()=>({replacement:!!adv.value.replaced[2],full:!!adv.value.replaced[2]?.replacement}),
    async apply(level,data,options) {
      calls.push({level,data,options});
      if(data.replace) { items.delete(data.replace);adv.value.replaced[2]={original:data.replace,level:1}; }
      else { items.set("new",{});adv.value.added[2]={new:data.selected[0]};adv.value.replaced[2].replacement="new"; }
    }};
  const calls = [], flow={level:2,advancement:adv,retained:{1:{old:items.get("old")}}};
  const sections=[{items:[{id:"old",uuid:"Compendium.a.Item.x",name:"Original"},
    {id:"keep",uuid:"Compendium.a.Item.y",previouslyReplaced:true}]},{isCurrentLevel:true,items:[]}];
  assert.deepEqual(replacementOptions(adv,2,sections),[{level:1,uuid:"Compendium.a.Item.x",name:"Original"}]);
  await assert.rejects(beginReplacement(flow,{level:1,uuid:"missing"}),/missing or ambiguous/);
  assert.equal(calls.length,0);
  await finishReplacement(flow,{level:1,uuid:"Compendium.a.Item.x"},{selected:["Compendium.a.Item.z"]},{});
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0].data,{replace:"old",previousItems:flow.retained});
  assert.deepEqual(calls[1].data,{selected:["Compendium.a.Item.z"]});
  assert.ok(items.has("keep"));assert.ok(!items.has("old"));assert.ok(items.has("new"));
});

test("starting equipment exposes only readable native entries, without rolling or granting anything", async () => {
  const { startingEquipmentOptions } = await import("../native-client/starting-equipment.mjs");
  const user={id:"player"}, allowed={uuid:"Compendium.a.Item.allowed",name:"Sword",testUserPermission:u=>u===user};
  const source={uuid:"Compendium.a.Item.class",name:"Class",type:"class",testUserPermission:()=>true,
    system:{wealth:"100",startingEquipment:[
      {_id:"a",type:"OR",sort:1},{_id:"b",group:"a",type:"linked",key:allowed.uuid,count:2},
      {_id:"c",group:"a",type:"linked",key:"Compendium.private.Item.secret"},
      {_id:"d",group:"a",type:"weapon",key:"sim",requiresProficiency:true}]}};
  const result=await startingEquipmentOptions([source],{user,resolve:async uuid=>uuid===allowed.uuid?allowed:{testUserPermission:()=>false}});
  assert.equal(result.status,"not_requested");
  assert.equal(result.sources[0].wealth_formula,"100");
  assert.equal(result.sources[0].entries[1].uuid,allowed.uuid);
  assert.equal(result.sources[0].entries[1].count,2);
  assert.deepEqual(result.sources[0].entries[2],{id:"c",group:"a",sort:undefined,type:"linked",count:null,requires_proficiency:false,unavailable:true});
  assert.equal(result.sources[0].entries[3].requires_proficiency,true);
  assert.ok(!JSON.stringify(result).includes("private.Item.secret"));
  await assert.rejects(startingEquipmentOptions([{...source,testUserPermission:()=>false}],{user}),/unavailable/);
});

test("starting equipment selects native groups, exact quantities, wealth and native kit data", async t=>{
  const {planStartingEquipment,prepareEquipmentDocuments,acquireStartingEquipment}=await import("../native-client/starting-equipment.mjs");
  const user={}, config={currencies:{gp:{}},defaultCurrency:"gp",weaponIds:{sword:"Compendium.synthetic.items.Item.SSSSSSSSSSSSSSSS"},weaponProficienciesMap:{simpleM:"sim"}};
  const item={uuid:"Compendium.synthetic.items.Item.SSSSSSSSSSSSSSSS",name:"Sword",type:"weapon",system:{isPhysical:true,type:{value:"simpleM"}},testUserPermission:()=>true,
    clone(changes){return {...this,quantity:changes["system.quantity"]};}};
  const kit={...item,uuid:"Compendium.synthetic.items.Item.KKKKKKKKKKKKKKKK",type:"container",name:"Kit"};
  const entries=[{_id:"or",type:"OR",children:[{_id:"and",type:"AND",children:[{_id:"s",type:"linked",key:item.uuid,count:2},{_id:"k",type:"linked",key:kit.uuid,count:2},{_id:"g",type:"currency",key:"gp",count:5}]},{_id:"w",type:"weapon",key:"sim",count:1}]}];
  for(const e of entries[0].children){e.group="or";for(const c of e.children??[])c.group=e._id;}
  const source={uuid:"Compendium.synthetic.items.Item.CCCCCCCCCCCCCCCC",type:"class",name:"Class",testUserPermission:()=>true,
    system:{source:{rules:"2024"},wealth:"100",startingEquipment:[...entries,...entries[0].children,...entries[0].children[0].children]}};
  const previous=globalThis.game;globalThis.game={user};t.after(()=>{globalThis.game=previous;});
  const resolve=async uuid=>[item,kit,source].find(i=>i.uuid===uuid), options={user,config,resolve};
  const plan=await planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"and"}}},options);
  assert.deepEqual(plan.currency,{gp:5});assert.equal(plan.items[0].count,2);assert.equal(plan.items[1].count,2);
  assert.equal((await planStartingEquipment([source],{},{"equipment:class":{mode:"wealth"}},options)).currency.gp,100);
  assert.equal((await planStartingEquipment([source],{},{"equipment:class":{mode:"equipment"}},options)).status,"decision_required");
  await assert.rejects(planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"and",w:[item.uuid]}}},options),/Unused/);
  const category=await planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"w",w:[item.uuid]}}},options);
  assert.equal(category.items[0].uuid,item.uuid);
  const unrelated={...item,uuid:"Compendium.synthetic.items.Item.UUUUUUUUUUUUUUUU",system:{...item.system,type:{value:"martialM"}}};
  const refused={...item,uuid:"Compendium.synthetic.items.Item.RRRRRRRRRRRRRRRR",testUserPermission:()=>false};
  const mixed={...options,config:{...config,weaponIds:{...config.weaponIds,unrelated:unrelated.uuid,refused:refused.uuid}},
    resolve:async uuid=>[unrelated,refused,item,kit,source].find(i=>i.uuid===uuid)};
  const picked=await planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"w",w:[item.uuid]}}},mixed);
  assert.deepEqual(picked.items,category.items);
  await assert.rejects(planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"w",w:[refused.uuid]}}},mixed),/does not match/);
  // A malformed group count must not silently under-grant. Independent OR choices remain valid.
  entries[0].children[0].count=2;
  await assert.rejects(planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"and"}}},options),/Repeated native equipment group/);
  assert.deepEqual((await planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"w",w:[item.uuid]}}},options)).items,category.items);
  delete entries[0].children[0].count;
  source.system.startingEquipment.push({_id:"cycleA",type:"AND",group:"cycleB"},{_id:"cycleB",type:"OR",group:"cycleA"});
  await assert.rejects(planStartingEquipment([source],{},{"equipment:class":{mode:"equipment",selections:{or:"w",w:[item.uuid]}}},options),/cyclic native equipment tree/);
  source.system.startingEquipment.splice(-2);
  let count=0;
  const createWithContents=async ([doc],{transformAll,transformFirst})=>{
    const root=transformFirst(await transformAll(doc));const id="id"+(++count);
    if(doc.type==="container")await transformAll(item);
    return [{_id:id,quantity:root.quantity},...(doc.type==="container"?[{_id:"child"+count,container:id}]:[])];
  };
  const nativeOptions={...options,createWithContents};
  const data=await prepareEquipmentDocuments(plan,nativeOptions);
  assert.equal(data.length,5);assert.equal(data[0].quantity,2);
  assert.equal(data[1].quantity,1);assert.equal(data[2].container,data[1]._id);
  await assert.rejects(prepareEquipmentDocuments(plan,{...nativeOptions,createWithContents:async([doc],{transformAll})=>{await transformAll(doc);return [{_id:"unchecked"},{_id:"unvisited"}];}}),/preparation failed/);
  const actor={items:new Map(),system:{currency:{gp:0}},canUserModify:()=>true,
    async createEmbeddedDocuments(type,rows,opt){assert.equal(type,"Item");assert.equal(opt.keepId,true);return rows.map(r=>{const i={id:r._id};this.items.set(i.id,i);return i;});},
  };
  nativeOptions.Award = { async awardCurrency(amount, [target], { results }) {
    assert.equal(target,actor);
    assert.deepEqual(amount,{gp:5});
    target.system.currency.gp=5;
    results.set(target,{currency:{gp:5}});
  }};
  assert.equal((await acquireStartingEquipment(actor,plan,nativeOptions)).status,"acquired");
  assert.equal(actor.system.currency.gp,5);assert.equal(actor.items.size,5);
});

test("spell shortages never reduce native required choice counts", async()=>{
  const {exactSpellDecision}=await import("../native-client/spellbook.mjs");
  const plan={incomplete:[],required:[],errors:[]};
  const d={key:"spellbook:cleric:prepared",count:2,options:[{identifier:"a"}]};
  assert.equal(exactSpellDecision(plan,d,["a"]),null);
  assert.equal(plan.incomplete[0].required,2);
  assert.equal(plan.incomplete[0].available,1);
  assert.equal(plan.required.length,0);
  d.options.push({identifier:"b"});
  assert.equal(exactSpellDecision(plan,d,undefined),null);
  assert.equal(plan.required[0].count,2);
  assert.deepEqual(exactSpellDecision(plan,d,["a","b"]),d.options);
  assert.equal(exactSpellDecision(plan,d,["a","a"]),null);
});

test("native pool and dropped choices enforce exact readability, prerequisites and native repeatability",async()=>{
  const {validateNativeItemChoices}=await import("../native-client/advancement-driver.mjs");
  const feat={uuid:"feat",type:"feat",testUserPermission:()=>true,system:{prerequisites:{repeatable:true},assertPrerequisites:()=>true}};
  const spell={uuid:"spell",type:"spell",testUserPermission:()=>true,system:{level:4}};
  const flow={featureLevel:4,_maxSpellSlotLevel:()=>2,advancement:{actor:{},configuration:{restriction:{level:"available"}},_validateItemType:()=>true}};
  const options=[{uuid:"feat"},{uuid:"spell"}], ctx={user:{},resolve:async u=>u==="feat"?feat:spell};
  assert.deepEqual(await validateNativeItemChoices(flow,["feat","feat"],options,ctx),[]);
  feat.system.prerequisites.repeatable=false;
  assert.match((await validateNativeItemChoices(flow,["feat","feat"],options,ctx)).join(),/non-repeatable/);
  assert.match((await validateNativeItemChoices(flow,["spell"],options,ctx)).join(),/spell level/);
  feat.testUserPermission=()=>false;
  assert.match((await validateNativeItemChoices(flow,["feat"],options,ctx)).join(),/unavailable/);
});


test("preview transcript accepts recovered-to-explicit replay but refuses changed native decisions", () => {
  const original = {key:"a@1",type:"Trait",level:1,source:"recovered",value:{chosen:["skills:acr"]}};
  const digest = advancementTranscript([original]);
  assert.equal(advancementTranscript([{...original,source:"decision"}]),digest);
  for(const changed of [{key:"b@1"},{level:2},{source:"dnd5e-automatic"},{value:{chosen:["skills:ath"]}}])
    assert.notEqual(advancementTranscript([{...original,...changed}]),digest);
  assert.notEqual(advancementTranscript([]),digest);
});

test("offered choices drop copies superseded by a declared replacement or a natively granting copy", async () => {
  const {offeredEntries}=await import("../native-client/advancement-driver.mjs");
  const a=sub(WORLD_LIGHT,"light-domain"), b=sub(FIX_LIGHT,"light-domain",{flags:{vecna:{custom:{remplace:WORLD_LIGHT}}}});
  assert.deepEqual((await offeredEntries([a,b,a],async()=>false)).map(x=>x.uuid),[FIX_LIGHT]);
  const c=sub(WORLD_LIGHT,"light-domain"), d=sub(FIX_LIGHT,"light-domain");
  assert.deepEqual((await offeredEntries([c,d],async e=>e.uuid===FIX_LIGHT)).map(x=>x.uuid),[FIX_LIGHT]);
});

test("standalone advancement replays observed decisions only after preview succeeds", async () => {
  const {replayNativeAdvancement}=await import("../native-client/run.mjs");
  const row={key:"hp@2",type:"HitPoints",level:2,source:"recovered",value:{"2":"avg"}};
  const calls=[];
  const result=await replayNativeAdvancement({apply:true,choices:{},recover:"history",hp:"avg"},async (args,expected)=>{
    calls.push({args,expected});
    if(!args.apply)return {status:"preview",applied:[row],recovered:[row],recovered_from:{id:"history"}};
    assert.equal(expected,advancementTranscript([row]));
    assert.deepEqual(args.choices,{[row.key]:row.value});
    assert.equal(args.recover,undefined);assert.equal(args.hp,undefined);
    return {status:"committed"};
  });
  assert.equal(calls.length,2);
  assert.equal(result.status,"committed");assert.deepEqual(result.recovered,[row]);
  let attempted=0;
  const blocked=await replayNativeAdvancement({apply:true},async args=>{attempted++;assert.equal(args.apply,false);return {status:"decision_required"};});
  assert.equal(attempted,1);assert.equal(blocked.status,"decision_required");
});

test("standalone advancement never retries an uncertain commit or runs commit for an explicit preview",async()=>{
  const {replayNativeAdvancement}=await import("../native-client/run.mjs");
  let calls=0;
  await assert.rejects(replayNativeAdvancement({apply:true},async args=>{
    calls++;if(args.apply)throw new Error("uncertain");return {status:"preview",applied:[]};
  }),/uncertain/);
  assert.equal(calls,2);
  calls=0;
  assert.equal((await replayNativeAdvancement({apply:false},async args=>{calls++;assert.equal(args.apply,false);return {status:"preview"};})).status,"preview");
  assert.equal(calls,1);
});

test("spell plan replay fingerprint detects exact UUID drift and preparation changes, not generated IDs",async()=>{
  const {spellPlanFingerprint}=await import("../native-client/spellbook.mjs");
  const source="Compendium.synthetic.spells.Item.AAAAAAAAAAAAAAAA";
  const other="Compendium.synthetic.spells.Item.BBBBBBBBBBBBBBBB";
  const owned=id=>({id,_stats:{compendiumSource:source}});
  const actor=id=>({items:new Map([[id,owned(id)]])});
  const plan=id=>[{class:"wizard",type:"spell",max_spell_level:1,
    add:[{uuid:other,identifier:"spell-b",level:1}],
    prepare:[{item:id,identifier:"spell-a",level:1}]}];
  const fingerprint=spellPlanFingerprint(actor("preview"),plan("preview"));
  assert.equal(fingerprint,spellPlanFingerprint(actor("commit"),plan("commit")));
  const changed=plan("commit");changed[0].add[0].uuid=source;
  assert.notEqual(fingerprint,spellPlanFingerprint(actor("commit"),changed));
  const unprepared=plan("commit");unprepared[0].prepare=[];
  assert.notEqual(fingerprint,spellPlanFingerprint(actor("commit"),unprepared));
  assert.throws(()=>spellPlanFingerprint({items:new Map()},plan("commit")),/exact source/);
});

test("native PHB equipment links follow only the registered dnd5e redirect",async t=>{
  const {planStartingEquipment,startingEquipmentOptions}=await import("../native-client/starting-equipment.mjs");
  const user={},config={currencies:{gp:{}},defaultCurrency:"gp"};
  const from="Compendium.dnd-players-handbook.equipment.Item.SSSSSSSSSSSSSSSS";
  const to="Compendium.dnd5e.equipment24.Item.SSSSSSSSSSSSSSSS";
  const prefix="Compendium.dnd-players-handbook.equipment";
  const registered="Compendium.dnd5e.equipment24";
  const item={uuid:to,type:"weapon",name:"Synthetic equipment",system:{isPhysical:true},testUserPermission:()=>true};
  const source={uuid:"Compendium.synthetic.items.Item.CCCCCCCCCCCCCCCC",name:"Synthetic class",type:"class",testUserPermission:()=>true,
    system:{source:{rules:"2024"},startingEquipment:[{_id:"linked",type:"linked",key:from,count:1}]}};
  const previousGame=globalThis.game,previousConfig=globalThis.CONFIG;
  const runtime=globalThis.game={user,modules:new Map()};
  t.after(()=>{globalThis.game=previousGame;globalThis.CONFIG=previousConfig;});
  globalThis.CONFIG={compendium:{uuidRedirects:{[prefix]:registered}}};
  const opts={user,config,resolve:async uuid=>uuid===from||uuid===to?item:null};
  const choice={"equipment:class":{mode:"equipment"}};
  const displayed=await startingEquipmentOptions([source],opts);
  assert.equal(displayed.sources[0].entries[0].uuid,to);
  const plan=await planStartingEquipment([source],{},choice,opts);
  assert.equal(plan.status,"planned");
  assert.deepEqual(plan.items,[{uuid:to,count:1,source:source.uuid}]);
  for(const mapping of [undefined,"Compendium.world.unknown","Compendium.dnd5e.items"]){
    globalThis.CONFIG.compendium.uuidRedirects={[prefix]:mapping};
    await assert.rejects(planStartingEquipment([source],{},choice,opts),/Required native equipment document unavailable/);
  }
  globalThis.CONFIG.compendium.uuidRedirects={[prefix]:registered};
  runtime.modules.set("dnd-players-handbook",{active:true});
  await assert.rejects(planStartingEquipment([source],{},choice,opts),/Required native equipment document unavailable/);
  runtime.modules.clear();
  await assert.rejects(planStartingEquipment([source],{},choice,{...opts,resolve:async()=>({...item,uuid:"Compendium.world.other.Item.SSSSSSSSSSSSSSSS"})}),/Required native equipment document unavailable/);
});
test("choice ownership distinguishes exact UUID, repeatability and an identifier match", async()=>{
  const {annotateChoiceOwnership}=await import("../native-client/advancement-driver.mjs");
  const a="Compendium.synthetic.feats.Item.AAAAAAAAAAAAAAAA",b="Compendium.synthetic.feats.Item.BBBBBBBBBBBBBBBB";
  const actor={items:[{_stats:{compendiumSource:a},system:{identifier:"synthetic"}}]};
  const exact=annotateChoiceOwnership({uuid:a,identifier:"synthetic"},actor);
  assert.equal(exact.owned,true);assert.equal(exact.already_owned_exact,true);
  const repeat=annotateChoiceOwnership({uuid:a,identifier:"synthetic",repeatable:true},actor);
  assert.equal(repeat.already_owned_exact,true);assert.equal(repeat.owned,undefined);
  const distinct=annotateChoiceOwnership({uuid:b,identifier:"synthetic"},actor);
  assert.equal(distinct.matching_identifier_owned,true);assert.equal(distinct.owned,undefined);
});

test("spellbook: SRD-only spells are left out when the class list has campaign copies", async () => {
  const { indexVerifiedSpellOptions, srdOnlyIdentifiers, spellDiscoveryIssues } = await import("../native-client/spellbook.mjs");
  const spell = (identifier, uuid) => ({ uuid, type: "spell", system: { identifier, level: 1 } });
  const { candidates } = indexVerifiedSpellOptions([
    spell("hideous-laughter", "Compendium.dnd5e.spells24.Item.a"),
    spell("tashas-hideous-laughter", "Compendium.world.sors.Item.b"),
    spell("sleep", "Compendium.dnd5e.spells24.Item.c"),
    spell("sleep", "Compendium.world.sors.Item.d")
  ]);
  assert.deepEqual(srdOnlyIdentifiers(candidates), ["hideous-laughter"]);
  assert.equal(candidates.get("sleep").uuid, "Compendium.world.sors.Item.d");
  // A list made only of SRD spells (no campaign copy) keeps them all.
  const srd = indexVerifiedSpellOptions([spell("bless", "Compendium.dnd5e.spells24.Item.e")]).candidates;
  assert.deepEqual(srdOnlyIdentifiers(srd), []);
  assert.match(spellDiscoveryIssues({ ambiguous: new Set(), unlinked: 0, unresolved: 0, srdOnly: ["hideous-laughter"] }).notes[0], /hideous-laughter/);
});

test("advancement choices: SRD-only spells are not offered next to campaign spells", async () => {
  const { offeredEntries } = await import("../native-client/advancement-driver.mjs");
  const spell = (identifier, uuid) => ({ uuid, name: identifier, type: "spell", system: { identifier, source: { rules: "2024" } } });
  const none = async () => false;
  const offered = await offeredEntries([spell("hideous-laughter", "Compendium.dnd5e.spells24.Item.a"),
    spell("tashas-hideous-laughter", "Compendium.world.sors.Item.b")], none);
  assert.deepEqual(offered.map(e => e.uuid), ["Compendium.world.sors.Item.b"]);
  const srdOnly = await offeredEntries([spell("bless", "Compendium.dnd5e.spells24.Item.c")], none);
  assert.equal(srdOnly.length, 1);
});

test("a 2014 option is offered only when no 2024 option of the same type and name is (PHB 2024 p. 5)", async () => {
  const { offeredEntries } = await import("../native-client/advancement-driver.mjs");
  const { sameNameKey } = await import("../native-client/same-name.mjs");
  const doc = (type, identifier, rules, uuid) => ({ uuid, name: identifier, type, system: { identifier, source: { rules } } });
  const none = async () => false;
  const offered = await offeredEntries([
    doc("feat", "war-caster", "2014", "Compendium.world.dons.Item.a"), doc("feat", "war-caster", "2024", "Compendium.world.dons.Item.b"),
    doc("feat", "fey_touched", "2014", "Compendium.world.dons.Item.c"), doc("feat", "fey-touched", "2024", "Compendium.world.dons.Item.d"),
    doc("feat", "elven-accuracy", "2014", "Compendium.world.dons.Item.e"),
    doc("spell", "booming-blade", "2014", "Compendium.world.sors.Item.f"), doc("feat", "booming-blade", "2024", "Compendium.world.dons.Item.g")], none);
  assert.deepEqual(offered.map(e => e.uuid).sort(), ["Compendium.world.dons.Item.b", "Compendium.world.dons.Item.d",
    "Compendium.world.dons.Item.e", "Compendium.world.dons.Item.g", "Compendium.world.sors.Item.f"]);
  assert.equal(sameNameKey("Tasha’s Hideous-Laughter"), sameNameKey("tashas hideous laughter"));
  assert.equal(sameNameKey("Élan"), "elan");
});

test("wizard spellbook copies: class-list spells of a preparable level, distinct, no local cost calculation", async () => {
  const { spellbookCopies, COPY_KEY } = await import("../native-client/spellbook.mjs");
  const spell = (identifier, level) => ({ uuid: `Compendium.world.sors.Item.${identifier}`, name: identifier, system: { identifier, level } });
  const accessible = [spell("shadow-blade", 2), spell("scatter", 6), spell("fireball", 3)];
  const taken = id => id === "fireball";
  const ok = spellbookCopies(["shadow-blade", "scatter"], { accessible, taken, maxLevel: 6 });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.copied.map(s => s.uuid), ["Compendium.world.sors.Item.shadow-blade", "Compendium.world.sors.Item.scatter"]);
  assert.match(ok.note, /No charge applied/);
  assert.doesNotMatch(ok.note, /[0-9]/);
  assert.match(spellbookCopies(["fireball"], { accessible, taken, maxLevel: 6 }).errors[0], /already in the spellbook/);
  assert.match(spellbookCopies(["wish"], { accessible, taken, maxLevel: 6 }).errors[0], /not a Wizard spell of a level this Wizard can prepare \(1-6\)/);
  for (const bad of [[], ["scatter", "scatter"], "scatter", [3]])
    assert.match(spellbookCopies(bad, { accessible, taken, maxLevel: 6 }).errors[0], new RegExp(`${COPY_KEY}: a list of distinct`));
});

test("native documents follow dnd5e's own premium-module redirect to its SRD pack, nothing else", async () => {
  const { nativeRedirectMatches } = await import("../native-client/source-ref.mjs");
  const config = { compendium: { uuidRedirects: { "Compendium.dnd-players-handbook.spells": "Compendium.dnd5e.spells24", "Compendium.other.pack": "Compendium.world.sors" } } };
  const link = "Compendium.dnd-players-handbook.spells.Item.phbsplPrestidigi";
  assert.equal(nativeRedirectMatches(link, { uuid: "Compendium.dnd5e.spells24.Item.phbsplPrestidigi" }, config), true);
  assert.equal(nativeRedirectMatches(link, { uuid: "Compendium.dnd5e.spells24.Item.phbsplMistyStep0" }, config), false);
  assert.equal(nativeRedirectMatches(link, { uuid: "Compendium.dnd5e.spells24.Item.phbsplPrestidigi" }, { compendium: { uuidRedirects: {} } }), false);
  assert.equal(nativeRedirectMatches("Compendium.other.pack.Item.abcdefghijklmnop", { uuid: "Compendium.world.sors.Item.abcdefghijklmnop" }, config), false);
  assert.equal(nativeRedirectMatches(link, { uuid: link }, {}), true);
});

test("wizard book uses only a native scale or explicitly confirmed additions", async () => {
  const { wizardBookDecision } = await import("../native-client/spellbook.mjs");
  const plan = () => ({notes:[], required:[], errors:[], incomplete:[]});
  const options = [{identifier:"a"}, {identifier:"b"}];
  const base = {current: 1, options};
  const unknown = plan();
  assert.equal(wizardBookDecision(unknown,base), null);
  assert.equal(unknown.required[0].count, null);
  assert.equal(unknown.required[0].unverified, true);
  assert.deepEqual(wizardBookDecision(plan(),{...base,picked:[]}),[]);
  assert.deepEqual(wizardBookDecision(plan(),{...base,picked:["a"]}),[options[0]]);
  for (const picked of [["a","a"],["c"],false]) {
    const invalid=plan();
    assert.equal(wizardBookDecision(invalid,{...base,picked}),null);
    assert.ok(invalid.errors.length);
  }
  const native=plan(), scale={"spellbook-size":{value:3}};
  assert.equal(wizardBookDecision(native,{...base,scale}),null);
  assert.equal(native.required[0].count,2);
  assert.deepEqual(wizardBookDecision(plan(),{...base,scale,picked:["a","b"]}),options);
});

test("dnd5e owns awards, capped deductions and their acknowledgement",async()=>{
  const { awardCurrency }=await import("../native-client/currency.mjs");
  const actor={system:{currency:{gp:3}}}, request={gp:-8};
  const Award={async awardCurrency(input,[target],{results}){
    assert.equal(target,actor);
    assert.deepEqual(input,request);
    input.gp=0;
    target.system.currency.gp=0;
    results.set(target,{currency:{gp:-3}});
  }};
  assert.deepEqual(await awardCurrency(actor,request,Award),{balances:{gp:0},applied:{gp:-3}});
  assert.equal(request.gp,-8);
  await assert.rejects(awardCurrency(actor,request,{}),/unavailable/);
  await assert.rejects(awardCurrency(actor,request,{async awardCurrency(){}}),/verify/);
});

test("fixed increases are never initialized on a live actor or replayed over retained choices", async () => {
  for (const live of [true, false]) {
    const actor = {}, clone = {};
    let applied = false;
    const advancement = {
      actor: live ? actor : clone, constructor: { typeName: "AbilityScoreImprovement" },
      configuration: { fixed: { str: 1 } }, value: {}, apply() { applied = true; }
    };
    const flow = { advancement, level: 0, retainedData: live ? null : { type: "asi" } };
    const session = new AdvancementSession({ actor });
    session.onPreRender({ actor, clone, step: { type: "forward", flow } });
    const result = await session.done;
    assert.equal(result.status, "error");
    assert.match(result.error, /fresh native advancement clone/);
    assert.equal(applied, false);
  }
});
