import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { useSimulatedNativeDocuments } from "./native-documents-stub.mjs";
useSimulatedNativeDocuments();

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "foundry-snapshot-order-"));
process.env.SNAPSHOT_DIR = temporary;
process.env.NO_LISTEN = "1";
after(() => fs.rmSync(temporary, { recursive: true, force: true }));

const [{ handleTool }, { patchItems }, { syncItems }, { scanAndRepair }] = await Promise.all([
  import("../src/server.mjs"), import("../src/patchrun.mjs"), import("../src/sync.mjs"), import("../src/repair.mjs")
]);

const ACTOR_ID = "aaaaaaaaaaaaaaaa";
const ITEM_ID = "bbbbbbbbbbbbbbbb";
const ACTIVITY_ID = "cccccccccccccccc";
const snapshots = () => fs.readdirSync(temporary).filter(f => f.endsWith(".json"));

test("update_documents snapshots original values before writing to Foundry", async () => {
  const original = { _id: ACTOR_ID, name: "Hero", system: { attributes: { hp: { value: 20 } } } };
  let foundryWrites = 0;
  const session = { userId: "gm", user: { role: 4, name: "GM" },
    async doc(action, type, options) {
      if (action === "get") return [original];
      assert.equal(action, "update");
      foundryWrites++;
      assert.ok(snapshots().length, "a snapshot must exist before the first write");
      return options.updates;
    } };
  const result = await handleTool(session, { name: "update_documents", arguments: {
    type: "Actor", updates: [{ _id: ACTOR_ID, "system.attributes.hp.value": 12 }]
  } });
  assert.equal(result.isError, undefined);
  assert.equal(foundryWrites, 1);
  const payload = JSON.parse(result.content[0].text);
  const snapshot = JSON.parse(fs.readFileSync(path.join(temporary, `${payload.instantane}.json`)));
  assert.equal(snapshot.ops[0].entries[0].avant["system.attributes.hp.value"], 20);
});

test("delete_documents saves full originals before deletion", async () => {
  const original = { _id: ACTOR_ID, name: "Hero", system: { attributes: { hp: { value: 20 } } } };
  let deletes = 0;
  const session = { userId: "gm", user: { role: 4, name: "GM" },
    async doc(action, type, options) {
      if (action === "get") return [original];
      assert.equal(action, "delete");
      deletes++;
      assert.ok(snapshots().length >= 2, "the deletion snapshot must exist before deleting");
      return options.ids;
    } };
  const result = await handleTool(session, { name: "delete_documents", arguments: {
    type: "Actor", ids: [ACTOR_ID]
  } });
  assert.equal(result.isError, undefined);
  assert.equal(deletes, 1);
  const payload = JSON.parse(result.content[0].text);
  const snapshot = JSON.parse(fs.readFileSync(path.join(temporary, `${payload.instantane}.json`)));
  assert.deepEqual(snapshot.ops[0].docs, [original]);
});

test("gm_patch_items records an original snapshot before applying a patch", async () => {
  const item = { _id: ITEM_ID, name: "Lame retentissante", type: "spell", effects: [],
    system: { activities: { [ACTIVITY_ID]: { _id: ACTIVITY_ID, type: "damage", damage: { parts: [] } } } } };
  let savedBeforeWrite = false;
  const session = { userId: "gm", user: { role: 4, name: "GM" },
    async doc(action) {
      if (action === "update") savedBeforeWrite = snapshots().length >= 3;
      return [];
    } };
  const result = await patchItems(session, {
    actor: { name: "Hero" }, parentUuid: `Actor.${ACTOR_ID}`, items: [item], apply: true
  });
  assert.ok(result.instantane);
  assert.ok(savedBeforeWrite);
});

test("gm_sync_items records an original snapshot before applying a synchronization", async () => {
  const source = { _id: ITEM_ID, name: "Feature", type: "feat", effects: [],
    system: { activities: { [ACTIVITY_ID]: { _id: ACTIVITY_ID, type: "attack" } }, advancement: {} } };
  const item = { _id: ITEM_ID, name: "Feature", type: "feat", effects: [],
    _stats: { compendiumSource: `Compendium.world.features.Item.${ITEM_ID}` },
    system: { activities: {}, advancement: {} } };
  let savedBeforeWrite = false;
  const session = { userId: "gm", user: { role: 4, name: "GM" },
    async worldData() { return { packs: [{ id: "world.features", type: "Item" }] }; },
    async doc(action, type, options) {
      if (action === "get" && options.pack) return [source];
      if (action === "update") savedBeforeWrite = snapshots().length >= 4;
      return [];
    } };
  const result = await syncItems(session, {
    actor: { _id: ACTOR_ID, name: "Hero", items: [item] }, apply: true
  });
  assert.ok(result.instantane);
  assert.ok(savedBeforeWrite);
});

test("gm_check_ids saves a complete multi-document repair plan before any write", async () => {
  const broken = { _id: ITEM_ID, name: "Broken ID", type: "feat",
    system: { activities: { "bad-id": { _id: "bad-id", type: "attack" } }, advancement: {} } };
  const linked = { _id: "dddddddddddddddd", name: "Linked item", type: "feat", system: {},
    flags: { dnd5e: { advancementOrigin: `${ITEM_ID}.bad-id` } } };
  const items = [broken, linked];
  const writes = [];
  const session = { userId: "gm", user: { name: "GM" },
    async doc(action, type, options) {
      if (action === "get" && type === "Actor") return [{ _id: ACTOR_ID, name: "Hero" }];
      if (action === "get" && type === "Item") return items;
      if (action === "update") {
        writes.push(options.updates);
        assert.ok(snapshots().length >= 5, "all affected originals must be saved before the first repair");
        return [];
      }
      return [];
    } };
  const result = await scanAndRepair(session, { apply: true, actors: true, items: false, packs: false });
  assert.equal(result.corriges, 1);
  assert.equal(writes.length, 2);
  const snapshot = JSON.parse(fs.readFileSync(path.join(temporary, `${result.instantane}.json`)));
  assert.equal(snapshot.ops.length, 2); // repaired ID + updated advancement reference
  assert.equal(snapshot.ops[0].entries[0].avant["system.activities.bad-id"]._id, "bad-id");
});

test("a failed Foundry update retains a readable pre-write recovery snapshot", async () => {
  const before = new Set(snapshots());
  const actor = { _id: ACTOR_ID, name: "Before failure", system: { attributes: { hp: { value: 21 } } } };
  let attempted = 0;
  const session = { userId: "snapshotFailureGM", user: { role: 4, name: "GM" },
    async doc(action, type) {
      if (action === "get" && type === "Setting") return [];
      if (action === "get") return [structuredClone(actor)];
      attempted++;
      assert.ok(snapshots().some(f => !before.has(f)), "Original values must be durable before a failing update");
      throw new Error("Simulated Foundry update failure");
    } };
  const response = await handleTool(session, { name: "update_documents", arguments: {
    type: "Actor", updates: [{ _id: ACTOR_ID, "system.attributes.hp.value": 4 }]
  } });
  assert.equal(response.isError, true);
  assert.match(response.content[0].text, /Simulated Foundry update failure/);
  assert.equal(attempted, 1);
  const fresh = snapshots().filter(f => !before.has(f));
  assert.equal(fresh.length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(temporary, fresh[0])));
  assert.equal(saved.ops[0].entries[0].avant["system.attributes.hp.value"], 21);
  assert.equal(actor.system.attributes.hp.value, 21, "The mocked failing operation left the actor intact");
});

test("a failed delete retains the exact full document for later recovery", async () => {
  const before = new Set(snapshots());
  const original = { _id: ACTOR_ID, name: "Preserved NPC", type: "npc", items: [
    { _id: ITEM_ID, name: "Book", type: "loot", system: { quantity: 2 } }
  ] };
  const session = { userId: "snapshotDeleteGM", user: { role: 4, name: "GM" },
    async doc(action) {
      if (action === "get") return [structuredClone(original)];
      assert.ok(snapshots().some(f => !before.has(f)), "Delete must have a snapshot before writing");
      throw new Error("Simulated Foundry delete failure");
    } };
  const response = await handleTool(session, { name: "delete_documents", arguments: {
    type: "Actor", ids: [ACTOR_ID]
  } });
  assert.equal(response.isError, true);
  const fresh = snapshots().filter(f => !before.has(f));
  assert.equal(fresh.length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(temporary, fresh[0])));
  assert.deepEqual(saved.ops[0].docs, [original], "The recovery copy includes embedded items");
});

test("snapshots from another account cannot be listed or restored by a player", async () => {
  const { saveSnapshot } = await import("../src/snapshots.mjs");
  const snapshot = await saveSnapshot({ userId: "originalOwner", user: { name: "Owner" } },
    "update_documents", "Private recovery", [{ action: "update", type: "Actor", entries: [
      { _id: ACTOR_ID, avant: { name: "Old private name" }, apres: { name: "New name" }, absents: [] }
    ] }]);
  const writes = [];
  const player = { userId: "differentPlayer", user: { role: 1, name: "Player" },
    async doc(action) { writes.push(action); return []; } };
  const list = await handleTool(player, { name: "snapshots", arguments: { action: "list" } });
  assert.equal(list.isError, undefined, list.content?.[0]?.text);
  assert.ok(!JSON.stringify(list.content).includes(snapshot));
  const show = await handleTool(player, { name: "snapshots", arguments: { action: "show", id: snapshot } });
  const restore = await handleTool(player, { name: "snapshots", arguments: { action: "restore", id: snapshot } });
  assert.equal(show.isError, true);
  assert.equal(restore.isError, true);
  assert.deepEqual(writes, [], "Cross-user recovery must fail before touching Foundry");
});

test("snapshot world binding and revoked ownership prevent disclosure or restoration", async()=>{
  const {saveSnapshot,showSnapshot,listSnapshots,restoreSnapshot}=await import("../src/snapshots.mjs");
  const {captureActorState}=await import("../src/actor-progress.mjs");
  const actor={_id:ACTOR_ID,type:"character",name:"Private",ownership:{p:3},system:{},items:[]};
  const state=captureActorState(actor), writes=[];
  const session={world:{id:"world-a"},userId:"p",user:{role:1},async doc(action){if(action==="get")return [structuredClone(actor)];writes.push(action);return [];}};
  const id=await saveSnapshot(session,"edit_actor","Private recovery",[{action:"actor_state",type:"Actor",actor_id:ACTOR_ID,before:state,after:state}]);
  assert.ok((await listSnapshots(session,false,{strict:true})).some(s=>s.id===id));
  const other={...session,world:{id:"world-b"},user:{role:4}};
  await assert.rejects(showSnapshot(other,true,id),/Snapshot unavailable|Instantané inaccessible/);
  actor.ownership.p=2;
  await assert.rejects(showSnapshot(session,false,id),/Snapshot unavailable|Instantané inaccessible/);
  await assert.rejects(restoreSnapshot(session,false,id),/Snapshot unavailable|Instantané inaccessible/);
  assert.ok(!(await listSnapshots(session,false)).some(s=>s.id===id));
  assert.deepEqual(writes,[]);
});

test("focused snapshot restore cannot replay historical generic mechanical character writes",async()=>{
  const {saveSnapshot}=await import("../src/snapshots.mjs");
  const actor={_id:ACTOR_ID,type:"character",name:"Hero",system:{attributes:{hp:{value:8}}},items:[]};
  const writes=[];
  const session={world:{id:"world-a"},userId:"gm",user:{role:4},async doc(action,type){if(action==="get")return type==="Actor"?[structuredClone(actor)]:[];writes.push(action);return [];}};
  const id=await saveSnapshot(session,"update_documents","Historical",[{action:"update",type:"Actor",entries:[{_id:ACTOR_ID,avant:{"system.attributes.hp.value":20},apres:{"system.attributes.hp.value":8},absents:[]}]}]);
  const denied=await handleTool(session,{name:"snapshots",arguments:{action:"restore",id}},{profile:"focused"});
  assert.equal(denied.isError,true);
  assert.match(denied.content[0].text,/specialized tools/);
  assert.deepEqual(writes,[]);
  const legacy=await handleTool(session,{name:"snapshots",arguments:{action:"restore",id,dry_run:true}},{profile:"maintenance"});
  assert.equal(legacy.isError,undefined,legacy.content[0].text);
});

test("generic update restore refuses changed fields; even matching post-state cannot write online",async()=>{
  const {saveSnapshot,restoreSnapshot}=await import("../src/snapshots.mjs");
  const actor={_id:ACTOR_ID,name:"Later human edit"};
  const session={world:{id:"world"},userId:"gm",user:{role:4},async doc(action){assert.equal(action,"get");return [structuredClone(actor)];}};
  const id=await saveSnapshot(session,"update_documents","update",[{action:"update",type:"Actor",entries:[{_id:ACTOR_ID,avant:{name:"Before"},absents:[],apres:{name:"After"}}]}]);
  await assert.rejects(restoreSnapshot(session,true,id,{dryRun:true}),/changed since/);
  actor.name="After";
  assert.equal((await restoreSnapshot(session,true,id,{dryRun:true})).automatic_restore,false);
  await assert.rejects(restoreSnapshot(session,true,id),/Automatic online snapshot restoration unavailable/);
  assert.equal(actor.name,"After");
});

test("delete snapshot cannot recreate a reused document ID",async()=>{
  const {saveSnapshot,restoreSnapshot}=await import("../src/snapshots.mjs");
  const session={world:{id:"world"},userId:"gm",user:{role:4},async doc(action){assert.equal(action,"get");return [{_id:ACTOR_ID,name:"New legitimate actor"}];}};
  const id=await saveSnapshot(session,"delete_documents","delete",[{action:"delete",type:"Actor",docs:[{_id:ACTOR_ID,name:"Old actor"}]}]);
  await assert.rejects(restoreSnapshot(session,true,id,{dryRun:true}),/ID is now present/);
  await assert.rejects(restoreSnapshot(session,true,id),/Automatic online snapshot restoration unavailable/);
});
