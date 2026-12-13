import {attachSyntheticPolicy} from "./native-provenance-fixture.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { executeWorldCombat, validateWorldCombat } from "../native-client/world-combat.mjs";
import { exactCompendiumItem, prepareNativeScroll, importOrdinaryItem, executeNativeImport } from "../native-client/document-imports.mjs";

const id = c => c.repeat(16);
const uuid = "Compendium.world.spells.Item." + id("s");
const allowed = () => true;
function combatFixture() {
  const calls = [];
  const cb = { id: id("b"), name: "Zero", initiative: 0 };
  const combat = { id: id("c"), round: 0, turn: null, turns: [cb], started: false,
    combatants: new Map([[cb.id, cb]]), testUserPermission: allowed, canUserModify: allowed };
  for (const name of ["startCombat", "nextTurn", "previousTurn", "nextRound", "previousRound", "activate", "rollAll", "rollInitiative", "delete"]) {
    combat[name] = async (...args) => { calls.push([name, ...args]); return combat; };
  }
  combat.setInitiative = async (id, value) => { calls.push(["setInitiative", id, value]); cb.initiative = value; };
  combat.update = () => { throw new Error("No raw turn update"); };
  const runtime = { user: { role: 4 }, combats: new Map([[combat.id, combat]]) };
  return { calls, cb, combat, runtime };
}
test("native combat delegates turns and initiative without sorting or arithmetic", async () => {
  const { calls, cb, combat, runtime } = combatFixture();
  const run = (operation, rest = {}) => executeWorldCombat({ operation, combatId: combat.id, ...rest }, { runtime });
  assert.equal((await run("status")).ordre[0].initiative, 0);
  await run("next"); combat.started = true; await run("next"); await run("previous"); await run("next_round");
  await run("initiative", { combatantIds: [cb.id] }); await run("initiative_all");
  await run("set_initiative", { combatantId: cb.id, value: -1 });
  assert.deepEqual(calls, [["startCombat"], ["nextTurn"], ["previousTurn"], ["nextRound"],
    ["rollInitiative", [cb.id]], ["rollAll"], ["setInitiative", cb.id, -1]]);
});
test("role, invalid IDs, unknown operation, absent native method, dialog and mutation rejection fail closed", async () => {
  const { calls, combat, runtime } = combatFixture();
  const run = (operation, rest = {}) => executeWorldCombat({ operation, combatId: combat.id, ...rest }, { runtime });
  assert.throws(() => validateWorldCombat({ operation: "constructor", combatId: combat.id }));
  assert.throws(() => validateWorldCombat({ operation: "status", combatId: "bad" }));
  assert.throws(() => validateWorldCombat({ operation: "status", combatId: combat.id, round: 99 }));
  runtime.user.role = 1; await assert.rejects(run("next"), /GM/);
  delete runtime.user.role; await assert.rejects(run("next"), /GM/); runtime.user.role = 4;
  combat.canUserModify = () => false; await assert.rejects(run("next"), /authorized/); combat.canUserModify = allowed;
  await assert.rejects(run("end"), /dialog/);
  await assert.rejects(run("initiative", { combatantIds: [id("x")] }), /not found/);
  delete combat.startCombat; await assert.rejects(run("next"), /unavailable/);
  combat.startCombat = async () => { calls.push(["uncertain"]); throw new Error("response lost"); };
  await assert.rejects(run("next"), /response lost/);
  assert.deepEqual(calls, [["uncertain"]]);
});
test("creation uses native document lifecycle, preserves hidden token, never retries partial creation", async () => {
  const { combat, runtime } = combatFixture();
  const token = { id: id("t"), actorId: id("a"), actor: {}, hidden: true };
  const scene = { id: id("z"), testUserPermission: allowed, tokens: new Map([[token.id, token]]) };
  runtime.scenes = new Map([[scene.id, scene]]);
  let calls = 0;
  combat.createEmbeddedDocuments = async (type, data) => {
    assert.equal(type, "Combatant");
    assert.deepEqual(data, [{ tokenId: token.id, actorId: token.actorId, sceneId: scene.id, hidden: true }]);
    return []; // uncertain result
  };
  const config = { Combat: { documentClass: { canUserCreate: allowed, async create(data) {
    calls++; assert.deepEqual(data, { scene: scene.id, active: false }); return combat;
  } } } };
  await assert.rejects(executeWorldCombat({ operation: "create", sceneId: scene.id, tokenIds: [token.id] }, { runtime, config }), /incomplete acknowledgement/);
  assert.equal(calls, 1);
});
function sourceFixture(type="spell") {
  const source = { uuid, documentName: "Item", type, testUserPermission: allowed, system: { activities: [], source: { rules: "2024" } } };
  const pack = { documentName: "Item", testUserPermission: allowed };
  const runtime = { user: { role: 4 }, packs: new Map([["world.spells", pack]]) };
  attachSyntheticPolicy(runtime,[source]);
  const env = { runtime, resolve: async () => source };
  return { source, pack, runtime, env };
}
function scrollFixture(){
  const {env,runtime,source}=sourceFixture();
  source.system.level=1;source._source.system.level=1;
  const templateId=id("t"),templateUuid="Compendium.world.spells.Item."+templateId,castId=id("c");
  const uses={max:"1",spent:0,recovery:[],autoDestroy:true};
  const template={uuid:templateUuid,documentName:"Item",type:"consumable",testUserPermission:allowed,
    flags:{dnd5e:{spellLevel:{base:1,value:1}}},
    system:{identifier:"spell-scroll",type:{value:"scroll"},source:{rules:"2024"},quantity:1,activities:new Map()},
    _source:{_id:templateId,type:"consumable",system:{identifier:"spell-scroll",type:{value:"scroll"},
      source:{rules:"2024",book:"Synthetic source"},quantity:1,uses:structuredClone(uses),activities:{}},flags:{dnd5e:{spellLevel:{base:1,value:1}}}}};
  attachSyntheticPolicy(runtime,[source,template]);
  env.resolve=async u=>u===uuid?source:u===templateUuid?template:null;
  const raw={name:"Native scroll",type:"consumable",_stats:{compendiumSource:templateUuid},
    flags:{dnd5e:{spellLevel:{base:1,value:1}}},system:{identifier:"spell-scroll",type:{value:"scroll"},
      source:{rules:"2024"},quantity:1,uses:structuredClone(uses),activities:{[castId]:{_id:castId,type:"cast",spell:{uuid,level:1,challenge:{override:true}},
        consumption:{targets:[{type:"itemUses",value:"1"}]}}}}};
  function document(data=raw){
    const a=structuredClone(data.system.activities[castId]);
    return {type:data.type,_stats:structuredClone(data._stats),flags:structuredClone(data.flags),
      isOwner:true,testUserPermission:allowed,system:{...structuredClone(data.system),
      activities:new Map([[castId,{...a,id:castId}]])},toObject:()=>data};
  }
  let calls=0,writes=0,make=()=>document(),afterWrite=d=>d;
  runtime.items=new Map();runtime.actors=new Map();
  env.config={DND5E:{spellScrollIds:{1:templateUuid}},Item:{documentClass:{
    canUserCreate:allowed,async createScrollFromCompendiumSpell(...args){
      calls++;assert.deepEqual(args,[uuid,{dialog:false,explanation:"reference"}]);return make();
    },async createDocuments(data){writes++;const d=afterWrite(document(structuredClone(data[0])));
      d.id=id("w");runtime.items.set(d.id,d);return [d];}
  }}};
  return {env,runtime,source,template,templateUuid,castId,raw,document,calls:()=>calls,writes:()=>writes,
    factory:fn=>make=fn,after:fn=>afterWrite=fn};
}
test("scroll preparation calls native factory with admitted template, exact spell link and no dialog",async()=>{
  const f=scrollFixture();
  assert.equal(await prepareNativeScroll({spellUuid:uuid},f.env),f.raw);
  assert.equal(f.calls(),1);assert.equal(f.writes(),0);
  const result=await executeNativeImport({operation:"scroll",sourceUuid:uuid},f.env);
  assert.equal(result.status,"committed");assert.equal(f.writes(),1);
});
test("scroll factory result cannot substitute source, level, template or consumption",async()=>{
  for(const mutate of [
    f=>f.raw.system.activities[f.castId].spell.uuid=f.templateUuid,
    f=>f.raw.system.activities[f.castId].spell.level=2,
    f=>f.raw.system.activities[f.castId].consumption.targets[0].value="2",
    f=>f.raw.system.activities[f.castId].consumption.targets.push({type:"itemUses",value:"1"}),
    f=>f.raw.system.activities[id("x")]={type:"utility"},
    f=>f.raw._stats.compendiumSource=uuid,
    f=>f.raw.flags.dnd5e.spellLevel.base=0,
    f=>f.raw.system.type.value="potion",
    f=>f.raw.system.uses.max="2",
    f=>f.raw.system.quantity=2,
    f=>f.raw.system.activities[f.castId].consumption.targets[0].scaling={mode:"amount",formula:"2"}
  ]){
    const f=scrollFixture();mutate(f);
    await assert.rejects(executeNativeImport({operation:"scroll",sourceUuid:uuid},f.env),/scroll source or Cast link unverified/);
    assert.equal(f.writes(),0);
  }
  const f=scrollFixture();
  f.factory(()=>{const d=f.document();d.system.activities.get(f.castId).spell.uuid=f.templateUuid;return d;});
  await assert.rejects(prepareNativeScroll({spellUuid:uuid},f.env),/Cast link unverified/);
});
test("scroll template/source drift and wrong creation acknowledgement never silently succeed",async()=>{
  let f=scrollFixture();
  f.env.config.DND5E.spellScrollIds[1]=id("t");
  await assert.rejects(prepareNativeScroll({spellUuid:uuid},f.env));assert.equal(f.calls(),0);
  f=scrollFixture();f.factory(()=>{f.source._source.system.level=2;return f.document();});
  await assert.rejects(executeNativeImport({operation:"scroll",sourceUuid:uuid},f.env));assert.equal(f.writes(),0);
  f=scrollFixture();f.factory(()=>{f.template.testUserPermission=()=>false;return f.document();});
  await assert.rejects(executeNativeImport({operation:"scroll",sourceUuid:uuid},f.env));assert.equal(f.writes(),0);
  f=scrollFixture();f.after(d=>{d.system.activities.get(f.castId).spell.level=2;return d;});
  await assert.rejects(executeNativeImport({operation:"scroll",sourceUuid:uuid},f.env),/acknowledgement unverified/);
  assert.equal(f.writes(),1);
});
test("exact source rejects private packs, wrong UUID and unavailable method", async () => {
  const { env, pack, source } = sourceFixture();
  pack.testUserPermission = () => false;
  await assert.rejects(exactCompendiumItem(uuid, env), /not authorized/);
  pack.testUserPermission = allowed;
  source.uuid = uuid.replace("world.spells", "world.other");
  await assert.rejects(exactCompendiumItem(uuid, env), /Exact/);
  source.uuid = uuid;
  await assert.rejects(prepareNativeScroll({ spellUuid: uuid }, { ...env, config: {} }), /unavailable/);
});
test("ordinary import uses native conversion and embedded creation; Cast refused before write", async () => {
  const { env, runtime, source } = sourceFixture("equipment");
  let writes = 0;
  const nativeData = { name: "Native import" };
  runtime.items = { fromCompendium: doc => { assert.equal(doc, source); return nativeData; } };
  const actor = { isOwner: true, canUserModify: allowed, async createEmbeddedDocuments(type, data) {
    writes++; assert.equal(type, "Item"); assert.deepEqual(data, [nativeData]); return [{ id: id("i") }];
  } };
  runtime.actors = new Map([[id("a"), actor]]);
  const args = { actorId: id("a"), sourceUuid: uuid };
  assert.equal((await importOrdinaryItem(args, env)).id, id("i"));
  source.system.activities = [{ type: "cast" }];
  await assert.rejects(importOrdinaryItem(args, env), /Cast lifecycle/);
  assert.equal(writes, 1);
  runtime.user.role = 1;
  await assert.rejects(importOrdinaryItem(args, env), /GM/);
});

import { executeWorldTable, executeWorldCards, executeWorldPlaylist } from "../native-client/world-misc.mjs";
const doc = c => ({ id: id(c), testUserPermission: allowed, canUserModify: allowed });
test("table separates evaluation from drawMany; refuses nested and player access before writes", async () => {
  const table = { ...doc("t"), uuid:"RollTable."+id("t"),documentName:"RollTable",formula:"1d1",results: [], calls: [] };
  const result = { roll: { total: 1, formula: "1d1" }, results: [] };
  table.roll = async (...a) => { table.calls.push(["roll", ...a]); return result; };
  table.drawMany = async (...a) => { table.calls.push(["drawMany", ...a]); return result; };
  const runtime = { user: { role: 4 }, tables: new Map([[table.id, table]]) };
  await executeWorldTable({ operation: "roll", tableId: table.id }, runtime);
  await executeWorldTable({ operation: "draw", tableId: table.id, count: 2, chat: true, mode: "gm" }, runtime);
  assert.deepEqual(table.calls, [["roll", { recursive: true, normalize: false }], ["drawMany", 2, { recursive: true, displayChat: true, messageMode: "gm" }]]);
  table.results.push({ documentUuid: "RollTable." + id("n") });
  await assert.rejects(executeWorldTable({ operation: "draw", tableId: table.id }, runtime), /resolver unavailable|reference unavailable/);
  runtime.user.role = 1;
  await assert.rejects(executeWorldTable({ operation: "draw", tableId: table.id }, runtime), /Player/);
  assert.equal(table.calls.length, 2);
});
test("private card draw delegates native selection and transfer with chat disabled", async () => {
  const from = doc("f"), to = doc("h"), card = doc("c");
  from.cards = new Map([[card.id,card]]);
  const calls=[];
  from._drawCards = (n,how) => { calls.push("select"); assert.equal(n,1); assert.equal(how,7); return [card]; };
  from.pass = async (...a) => { calls.push("pass"); assert.deepEqual(a,[to,[card.id],{chatNotification:false,updateData:{face:null},action:"draw"}]); return [{face:"secret"}]; };
  to.draw = () => { throw new Error("draw has no documented quiet option"); };
  const runtime = { user: { role: 4 }, cards: new Map([[from.id, from], [to.id, to]]) };
  const args = { operation: "draw", fromId: from.id, toIds: [to.id],faceDown:true };
  const constants={ CARD_DRAW_MODES: { TOP: 7 } };
  assert.deepEqual(await executeWorldCards(args,runtime,constants),{status:"committed",source:from.id});
  assert.deepEqual(calls,["select","pass"]);
  to.canUserModify = () => false;
  await assert.rejects(executeWorldCards(args,runtime,constants),/authorized/);
  to.canUserModify=allowed; card.canUserModify=()=>false;
  await assert.rejects(executeWorldCards(args,runtime,constants),/selection.*authorized/);
  card.canUserModify=allowed; from._drawCards=()=>[doc("x")];
  await assert.rejects(executeWorldCards(args,runtime,constants),/selection/);
  from._drawCards=()=>[card]; from.pass=async()=>{calls.push("uncertain");throw Error("lost acknowledgement");};
  await assert.rejects(executeWorldCards(args,runtime,constants),/lost acknowledgement/);
  assert.deepEqual(calls,["select","pass","select","uncertain"]);
  delete from._drawCards;
  await assert.rejects(executeWorldCards(args,runtime,constants),/Native method unavailable/);
});
test("private draw rejects partial and duplicate native selection, and partial transfer", async()=>{
  const from=doc("f"),to=doc("h"),card=doc("c"),other=doc("d");
  from.cards=new Map([[card.id,card],[other.id,other]]);
  const runtime={user:{role:4},cards:new Map([[from.id,from],[to.id,to]])};
  const args={operation:"draw",fromId:from.id,toIds:[to.id],number:2};
  const constants={CARD_DRAW_MODES:{TOP:7}};
  let writes=0; from.pass=async()=>{writes++;return [card];};
  for(const selection of [[card],[card,card]]){
    from._drawCards=()=>selection;
    await assert.rejects(executeWorldCards(args,runtime,constants),/selection/);
  }
  assert.equal(writes,0);
  from._drawCards=()=>[card,other];
  await assert.rejects(executeWorldCards(args,runtime,constants),/Incomplete card draw/);
  assert.equal(writes,1);
});
test("playlist delegates playback, does not update playing flags manually", async () => {
  const p = doc("p"), sound = doc("s");
  p.sounds = new Map([[sound.id, sound]]);
  p.playSound = async s => { assert.equal(s, sound); return p; };
  p.update = () => { throw new Error("raw write"); };
  const runtime = { user: { role: 4 }, playlists: new Map([[p.id, p]]) };
  assert.deepEqual(await executeWorldPlaylist({ operation: "play", playlistId: p.id, soundId: sound.id }, runtime), { status: "committed", playlistId: p.id });
  delete p.playSound;
  await assert.rejects(executeWorldPlaylist({ operation: "play", playlistId: p.id, soundId: sound.id }, runtime), /unavailable/);
});

test("scroll preparation refuses stale recipient, principal and changed fresh source at final recheck",async()=>{
  let f=scrollFixture(),actorId=id("a");
  let actor={id:actorId,type:"npc",isOwner:true,canUserModify:allowed,
    createEmbeddedDocuments(){assert.fail("replaced actor must not receive scroll");}};
  f.runtime.actors.set(actorId,actor);
  const original=f.env.resolve;
  let reads=0;
  f.env.resolve=async u=>{const doc=await original(u);if(u===f.templateUuid&&++reads===3)f.runtime.actors.set(actorId,{...actor});return doc;};
  await assert.rejects(executeNativeImport({operation:"scroll",sourceUuid:uuid,actorId},f.env),/Cast link unverified/);
  assert.equal(f.writes(),0);
  f=scrollFixture();
  f.factory(()=>{f.runtime.user={...f.runtime.user};return f.document();});
  await assert.rejects(executeNativeImport({operation:"scroll",sourceUuid:uuid},f.env));
  assert.equal(f.writes(),0);
  f=scrollFixture();
  f.after(d=>{d.isOwner=false;return d;});
  await assert.rejects(executeNativeImport({operation:"scroll",sourceUuid:uuid},f.env),/acknowledgement unverified/);
  assert.equal(f.writes(),1);
});
