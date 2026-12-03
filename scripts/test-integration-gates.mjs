import assert from "node:assert/strict";
import { test } from "node:test";
import { assertReadonlyWorld, assertTestWorld, parseFoundryAuth, protectSessionDocuments } from "./integration-guard.mjs";
import { offlineFoundryV14 } from "./fixtures/foundry-v14-offline.mjs";

const id = "foundry-mcp-v14-test";
const title = "[MCP TEST] D&D5e integration";
const world = { id, title, coreVersion: "14.327", system: "dnd5e" };
const env = { FOUNDRY_TEST_WORLD_ID: id, FOUNDRY_TEST_WORLD_TITLE: title };
const writeEnv = { ...env, FOUNDRY_TEST_WRITE: "yes", FOUNDRY_TEST_CONFIRM_WORLD_ID: id };
const fixtureName = "[MCP TEST] Actor sample";
const actorId = "aaaaaaaaaaaaaaaa", itemId = "bbbbbbbbbbbbbbbb", chatId = "cccccccccccccccc";

test("requires exact world ID and title before any read-only integration", () => {
  assert.deepEqual(assertTestWorld(env, world), { id, title, writes: false });
  assert.throws(() => assertTestWorld({}, world), /FOUNDRY_TEST_WORLD_ID/);
  assert.throws(() => assertTestWorld({ ...env, FOUNDRY_TEST_WORLD_ID: "different" }, world), /does not match/);
  assert.throws(() => assertTestWorld(env, { ...world, title: "Production" }), /does not match/);
  assert.throws(() => assertTestWorld({ ...env, FOUNDRY_TEST_WORLD_TITLE: "Production" }, { ...world, title: "Production" }), /begin/);
});

test("rejects non-v14 worlds and non-dnd5e systems", () => {
  assert.throws(() => assertTestWorld(env, { ...world, coreVersion: "13.349" }), /v14/);
  assert.throws(() => assertTestWorld(env, { ...world, coreVersion: undefined }), /v14/);
  assert.throws(() => assertTestWorld(env, { ...world, system: "pf2e" }), /dnd5e/);
});

test("production read-only smoke accepts only an exact explicit v14 world identity", () => {
  const live = { ...world, id: "vecna", title: "Vecna", coreVersion: "14.370" };
  const selected = { FOUNDRY_READONLY_WORLD_ID: live.id, FOUNDRY_READONLY_WORLD_TITLE: live.title };
  assert.deepEqual(assertReadonlyWorld(selected, live), { id: live.id, title: live.title, writes: false });
  assert.throws(() => assertTestWorld(env, live), /does not match/,
    "The existing disposable-world harness must still reject a production world");
  assert.throws(() => assertReadonlyWorld({}, live), /FOUNDRY_READONLY_WORLD_ID/);
  assert.throws(() => assertReadonlyWorld({ ...selected, FOUNDRY_READONLY_WORLD_ID: "another" }, live),
    /does not match/);
  assert.throws(() => assertReadonlyWorld({ ...selected, FOUNDRY_READONLY_WORLD_TITLE: "Another world" }, live),
    /does not match/);
  assert.throws(() => assertReadonlyWorld(selected, { ...live, coreVersion: "13.349" }), /v14/);
  assert.throws(() => assertReadonlyWorld(selected, { ...live, system: "pf2e" }), /dnd5e/);
});

test("production world selection never changes the default socket guard to writable", async () => {
  const live = { ...world, id: "vecna", title: "Vecna" };
  assert.equal(assertReadonlyWorld({ FOUNDRY_READONLY_WORLD_ID: live.id,
    FOUNDRY_READONLY_WORLD_TITLE: live.title }, live).writes, false);
  const calls = [];
  const session = { async doc(action, type) { calls.push(`${action}:${type}`); return []; } };
  protectSessionDocuments(session, { writes: false });
  await session.doc("get", "Actor", { query: {} });
  for (const [action, type, options] of [
    ["create", "Actor", { data: [{ name: "No write" }] }],
    ["update", "Item", { updates: [{ _id: "aaaaaaaaaaaaaaaa" }] }],
    ["delete", "ChatMessage", { ids: ["aaaaaaaaaaaaaaaa"] }]
  ]) await assert.rejects(session.doc(action, type, options), /blocked/);
  assert.deepEqual(calls, ["get:Actor"]);
});

test("write mode needs two explicit confirmations and a GM", () => {
  assert.throws(() => assertTestWorld(env, world, { writes: true, role: 4 }), /FOUNDRY_TEST_WRITE/);
  assert.throws(() => assertTestWorld({ ...writeEnv, FOUNDRY_TEST_CONFIRM_WORLD_ID: "wrong" }, world,
    { writes: true, role: 4 }), /CONFIRM_WORLD_ID/);
  assert.throws(() => assertTestWorld(writeEnv, world, { writes: true, role: 3 }), /GM account/);
  assert.deepEqual(assertTestWorld(writeEnv, world, { writes: true, role: 4 }), { id, title, writes: true });
});

test("Basic credentials are validated without disclosing their content", () => {
  const authorization = Buffer.from("GM:secret:with:colons").toString("base64");
  assert.deepEqual(parseFoundryAuth("Basic " + authorization), { username: "GM", password: "secret:with:colons" });
  assert.throws(() => parseFoundryAuth(""), /FOUNDRY_AUTH/);
  assert.throws(() => parseFoundryAuth(Buffer.from("no-colon").toString("base64")), /FOUNDRY_AUTH/);
});

test("read-only guard rejects all document mutations at the socket boundary", async () => {
  const history = [];
  const session = { async doc(action, type) { history.push([action, type]); return []; } };
  protectSessionDocuments(session);
  await session.doc("get", "Actor");
  await assert.rejects(session.doc("create", "Actor", { data: [{ name: fixtureName }] }), /blocked/);
  await assert.rejects(session.doc("delete", "Actor", { ids: [actorId] }), /blocked/);
  assert.deepEqual(history, [["get", "Actor"]]);
});

test("write guard permits only its own actor, embedded item and recorded chats", async () => {
  const history = [];
  const session = {
    userId: "gm",
    async doc(action, type, options) {
      history.push([action, type, options]);
      if (action === "create" && type === "Actor") return [{ _id: actorId, name: fixtureName }];
      if (action === "create" && type === "Item") return [{ _id: itemId, name: fixtureName + " Cantrip" }];
      if (action === "create" && type === "ChatMessage") return [{ _id: chatId }];
      return [];
    }
  };
  const state = protectSessionDocuments(session, { writes: true, fixtureName });
  await assert.rejects(session.doc("update", "Actor", { updates: [{ _id: actorId }] }), /blocked/);
  await session.doc("create", "Actor", { data: [{ name: fixtureName, type: "character" }] });
  assert.equal(state.actorId, actorId);
  await assert.rejects(session.doc("create", "Actor", { data: [{ name: "Production", type: "character" }] }), /blocked/);
  await session.doc("update", "Actor", { updates: [{ _id: actorId, name: fixtureName }] });
  await assert.rejects(session.doc("update", "Actor", { updates: [{ _id: "other", name: "Oops" }] }), /blocked/);
  await assert.rejects(session.doc("delete", "Actor", { ids: [actorId, "other"] }), /blocked/);
  await assert.rejects(session.doc("create", "Item", { parentUuid: "Actor.other",
    data: [{ name: fixtureName + " Cantrip" }] }), /blocked/);
  await session.doc("create", "Item", { parentUuid: "Actor." + actorId,
    data: [{ name: fixtureName + " Cantrip" }] });
  assert.ok(state.itemIds.has(itemId));
  await session.doc("update", "Item", { parentUuid: "Actor." + actorId, updates: [{ _id: itemId }] });
  await assert.rejects(session.doc("delete", "Item", { parentUuid: "Actor." + actorId, ids: ["other"] }), /blocked/);
  await assert.rejects(session.doc("create", "ChatMessage", { data: [{ author: "gm",
    speaker: { actor: "other" } }] }), /blocked/);
  await session.doc("create", "ChatMessage", { data: [{ author: "gm", speaker: { actor: actorId } }] });
  assert.ok(state.chatIds.has(chatId));
  await assert.rejects(session.doc("delete", "ChatMessage", { ids: [chatId, "someone-else"] }), /blocked/);
  await session.doc("delete", "ChatMessage", { ids: [chatId] });
  await session.doc("delete", "Actor", { ids: [actorId] });
  assert.equal(history.filter(([, type]) => type === "Actor").length, 3);
});

test("offline v14 fixture exposes stable actor, embedded item and compendium contracts", async () => {
  const sourceUuid = "Compendium.dnd5e.classes24.Item.aaaaaaaaaaaaaaaa";
  const cls = { _id: "bbbbbbbbbbbbbbbb", type: "class", name: "Paladin",
    _stats: { compendiumSource: sourceUuid }, system: { identifier: "paladin",
      levels: 1, source: { rules: "2024" }, advancement: {} } };
  const actor = { _id: "cccccccccccccccc", name: "Synthetic Paladin", type: "character",
    system: { attributes: { hp: { value: 12 } } }, items: [cls] };
  const f = offlineFoundryV14({ actors: [actor], compendiums: { "dnd5e.classes24": {
    type: "Item", documents: [{ ...cls, _id: "aaaaaaaaaaaaaaaa" }] } } });
  assert.deepEqual(assertTestWorld({ FOUNDRY_TEST_WORLD_ID: f.world.id,
    FOUNDRY_TEST_WORLD_TITLE: f.world.title }, f.world),
  { id: f.world.id, title: f.world.title, writes: false });
  const [owned] = await f.session.doc("get", "Item", { parentUuid: `Actor.${actor._id}`, query: {} });
  const [official] = await f.session.doc("get", "Item", { pack: "dnd5e.classes24",
    index: true, indexFields: ["_id", "type", "system.source.rules"] });
  assert.equal(owned._stats.compendiumSource, sourceUuid);
  assert.equal(official._id, "aaaaaaaaaaaaaaaa");
  assert.equal(official.system.source.rules, "2024");
  assert.deepEqual((await f.session.worldData()).packs.map(p => p.id), ["dnd5e.classes24"]);
  assert.deepEqual(f.writes, []);
});

test("offline v14 fixture exercises a real MCP read while blocking every mutation", async () => {
  process.env.NO_LISTEN = "1";
  const { handleTool } = await import("../src/server.mjs");
  const actor = { _id: "dddddddddddddddd", name: "Synthetic Hero", type: "character",
    ownership: { default: 3 }, system: {}, items: [] };
  const f = offlineFoundryV14({ actors: [actor] });
  const result = await handleTool(f.session, { name: "get_document", arguments: {
    type: "Actor", id: actor._id } });
  assert.equal(result.isError, undefined, result.content[0]?.text);
  assert.equal(JSON.parse(result.content[0].text)._id, actor._id);
  await assert.rejects(f.session.doc("create", "Actor", { data: [actor] }), /blocks create Actor/);
  assert.equal(f.writes.length, 1, "Blocked write attempts remain observable to the test");
});

test("disposable fixture permits only an explicitly allowed exact-source inventory item",async()=>{
  const uuid="Compendium.dnd5e.equipment24.Item.aaaaaaaaaaaaaaaa";
  const history=[];
  const session={async doc(action,type,op){history.push({action,type,op});return action==="create"&&type==="Actor"?[{_id:actorId,name:fixtureName}]:[{_id:itemId}];}};
  protectSessionDocuments(session,{writes:true,fixtureName,exactItemSources:[uuid]});
  await session.doc("create","Actor",{data:[{name:fixtureName,type:"character"}]});
  const item={_id:itemId,name:"Sword",type:"weapon",_stats:{compendiumSource:uuid}};
  const op={parentUuid:"Actor."+actorId,data:[item],keepId:true};
  await assert.rejects(session.doc("create","Item",{...op,data:[{...item,type:"feat"}]}),/blocked/);
  await assert.rejects(session.doc("create","Item",{...op,data:[{...item,_stats:{compendiumSource:"Compendium.world.other.Item.aaaaaaaaaaaaaaaa"}}]}),/blocked/);
  await session.doc("create","Item",op);
  await assert.rejects(session.doc("create","Item",op),/blocked/);
  assert.equal(history.length,2);
});
