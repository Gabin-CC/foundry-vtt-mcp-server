// Character writes around the native engine: native-only tools refuse without the native client (no snapshot, no write),
// edit_actor arguments are validated before any worker starts, a native commit is wrapped in a restorable snapshot, and
// exact-source inventory acquisition (give_loot) stays preview-first and reversible.
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.NO_LISTEN = "1";
process.env.SNAPSHOT_DIR = await mkdtemp(path.join(os.tmpdir(), "foundry-character-writes-"));
const { handleTool } = await import("../src/server.mjs");
const { captureActorState } = await import("../src/actor-progress.mjs");

const AID = "editActor2024ZZZ";
const CID = "editClass2024ZZZ";
const id = name => (name + "Z".repeat(16)).slice(0, 16);
const ARMOR = id("chainMail"), SHIELD = id("shield"), SWORD = id("longsword"), GREAT = id("greatsword");
const BLESS = id("bless"), CURE = id("cureWounds"), COMMAND = id("command"), GRANTED = id("grantedSpell");

function fixture() {
  const item = (_id, name, type, system) => ({ _id, name, type, system: { ...system }, flags: {} });
  const spell = (_id, name, prepared, level = 1) => item(_id, name, "spell", {
    identifier: name.toLowerCase(), level, sourceClass: "paladin", prepared,
    source: { rules: "2024" } });
  const actor = { _id: AID, name: "Live Test Paladin", type: "character", flags: {},
    system: { traits: { armorProf: { value: ["hvy", "shl"] }, weaponProf: { value: ["mar"] } },
      spells: { spell1: { value: 4 }, spell2: { value: 3 } }, attributes: { hp: { value: 68 } },
      abilities: { str: { value: 18 }, dex: { value: 12 }, con: { value: 14 },
        int: { value: 8 }, wis: { value: 10 }, cha: { value: 16 } } },
    items: [item(CID, "Paladin", "class", { identifier: "paladin", levels: 8,
      spellcasting: { progression: "half" }, source: { rules: "2024" },
      advancement: { scale: { type: "ScaleValue", configuration: { identifier: "max-prepared",
        scale: { 8: { value: 2 } } } } } }),
    item(ARMOR, "Chain Mail", "equipment", { type: { value: "heavy" }, armor: { value: 16 }, equipped: true }),
    item(SHIELD, "Shield", "equipment", { type: { value: "shield" }, equipped: true }),
    item(SWORD, "Longsword", "weapon", { type: { value: "martialM", baseItem: "longsword" },
      properties: [], equipped: true }),
    item(GREAT, "Greatsword", "weapon", { type: { value: "martialM", baseItem: "greatsword" },
      properties: ["two"], equipped: false }),
    spell(BLESS, "Bless", 1), spell(CURE, "Cure Wounds", 1), spell(COMMAND, "Command", 0),
    item(GRANTED, "Divine Smite", "spell", { level: 1, prepared: 2, source: { rules: "2024" } })] };
  const writes = [];
  const setPath = (root, key, val) => {
    const path = key.split("."); let cursor = root;
    for (const k of path.slice(0, -1)) cursor = cursor[k] ??= {};
    if (path.at(-1).startsWith("-=")) delete cursor[path.at(-1).slice(2)];
    else cursor[path.at(-1)] = structuredClone(val);
  };
  const fs = { userId: "editTestOwnerGM01", user: { role: 4, name: "GM" },
    world: { id: "test", title: "Test", system: "dnd5e", coreVersion: "14.370" },
    async worldData() { return { packs: [] }; },
    async doc(action, type, opts = {}) {
      if (action === "get") {
        if (type === "Setting") return [];
        if (type === "Actor") return !opts.query?._id || opts.query._id === AID ? [structuredClone(actor)] : [];
        if (type === "Item" && opts.parentUuid) return structuredClone(actor.items);
        return [];
      }
      writes.push({ action, type, opts: structuredClone(opts) });
      if (action === "update") {
        const rows = type === "Item" ? actor.items : [actor];
        for (const update of opts.updates) {
          const doc = rows.find(x => x._id === update._id);
          assert.ok(doc);
          for (const [key, value] of Object.entries(update)) if (key !== "_id") setPath(doc, key, value);
        }
        return [];
      }
      if (action === "delete" && type === "Item") {
        actor.items = actor.items.filter(i => !opts.ids.includes(i._id)); return [];
      }
      if (action === "create" && type === "Item") {
        actor.items.push(...structuredClone(opts.data)); return [];
      }
      throw new Error(`Unexpected ${action} ${type}`);
    }
  };
  return { actor, fs, writes };
}

const call = async (fs, name, args) => {
  const r = await handleTool(fs, { name, arguments: args });
  assert.equal(r.isError, undefined, r.content?.[0]?.text);
  return JSON.parse(r.content[0].text);
};
const { validateNativeEdit } = await import("../src/native-actions.mjs");
const { withActorSnapshot } = await import("../src/native-advancement.mjs");

test("character and game-action tools fail explicitly without the native client, before any snapshot or write", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  const f = fixture();
  for (const [name, args] of [["edit_actor", { actor: AID, equipment: { [SHIELD]: false }, apply: true }],
    ["advance", { actor: AID, item: CID, level: 9, apply: true }], ["progress_actor", { actor: AID, item: CID, level: 9, apply: true }],
    ["complete_actor", { actor: AID, apply: true }], ["rest", { actor: AID, type: "long" }], ["actor_sheet", { actor: AID }],
    ["validate_actor", { actor: AID }], ["compare_actors", { source: AID, target: AID }], ["roll", { formula: "1d20" }],
    ["check", { actor: AID, kind: "save", key: "dex" }], ["use_item", { actor: AID, item: SWORD }],
    ["apply_damage", { manual: [{ target: "x", damage: 1 }] }],
    ["build_actor", { name: "New", class_source: "Compendium.dnd5e.classes24.Item.phbclcCleric0000", abilities: {} }]]) {
    const r = await handleTool(f.fs, { name, arguments: args });
    assert.equal(r.isError, true, name);
    assert.match(r.content[0].text, /disabled/, name);
  }
  assert.deepEqual(f.writes, []);
  const snapshots = await call(f.fs, "snapshots", { action: "list" });
  assert.equal(JSON.stringify(snapshots).includes("edit_actor"), false);
});

test("edit_actor arguments: owned item IDs, typed values, something to change", () => {
  assert.deepEqual(validateNativeEdit({ actor: "a", equipment: { [SHIELD]: false }, quantities: { [SWORD]: 2 }, apply: true }),
    { action: "edit", equipment: { [SHIELD]: false }, prepared: {}, quantities: { [SWORD]: 2 }, apply: true });
  assert.equal(validateNativeEdit({ actor: "a", prepared_spells: { [BLESS]: true } }).apply, false);
  for (const [args, error] of [
    [{ actor: "a" }, /Nothing to edit/],
    [{ actor: "a", equipment: { "../x": true } }, /not an item ID/],
    [{ actor: "a", equipment: { [SHIELD]: "yes" } }, /must be a boolean/],
    [{ actor: "a", prepared_spells: [BLESS] }, /must map/],
    [{ actor: "a", quantities: { [SWORD]: 0 } }, /integer from 1/],
    [{ actor: "a", quantities: { [SWORD]: 1.5 } }, /integer from 1/],
    [{ actor: "a", equipment: { [SHIELD]: true }, apply: "yes" }, /apply must be a boolean/],
    [{ actor: "a", equipment: { [SHIELD]: true }, engine: "legacy" }, /Unsupported option.*engine/]
  ]) assert.throws(() => validateNativeEdit(args), error, JSON.stringify(args));
});

test("a native commit is wrapped in recovery evidence; online restore is refused", async () => {
  const f = fixture();
  const before = captureActorState(f.actor);
  // Stand-in for a worker commit: dnd5e writes through Foundry, seen here as document updates.
  const result = await withActorSnapshot(f.fs, structuredClone(f.actor), "edit_actor", true, async () => {
    await f.fs.doc("update", "Item", { parentUuid: `Actor.${AID}`, updates: [{ _id: SHIELD, "system.equipped": false }] });
    return { status: "committed" };
  });
  assert.equal(result.status, "committed");
  assert.ok(result.snapshot);
  assert.equal(f.actor.items.find(i => i._id === SHIELD).system.equipped, false);
  const post = captureActorState(f.actor);
  const previewRestore = await call(f.fs, "snapshots", { action: "restore", id: result.snapshot, dry_run: true });
  assert.equal(previewRestore.automatic_restore, false);
  assert.equal((await handleTool(f.fs, { name: "snapshots", arguments: { action: "restore", id: result.snapshot } })).isError, true);
  assert.deepEqual(captureActorState(f.actor), post);
  assert.notDeepEqual(post, before);
  // A preview takes no snapshot.
  const preview = await withActorSnapshot(f.fs, f.actor, "edit_actor", false, async () => ({ status: "preview" }));
  assert.equal(preview.snapshot, undefined);
});

test("exact inventory acquisition is GM-only, preview-first, exact-source and reversible", async () => {
  const f=fixture(), pack="dnd5e.equipment24", sid=id("sourceSword"), uuid=`Compendium.${pack}.Item.${sid}`;
  const source={_id:sid,name:"Sword source",type:"weapon",system:{source:{rules:"2024"},quantity:1,equipped:true,attuned:true}};
  const oldDoc=f.fs.doc.bind(f.fs);
  f.fs.worldData=async()=>({packs:[{id:pack,type:"Item"}]});
  f.fs.doc=async(action,type,opts={})=>{
    if(action==="get"&&opts.pack)return opts.pack===pack?[structuredClone(source)]:[];
    return oldDoc(action,type,opts);
  };
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async()=>({ok:false});
  try {
    const before=captureActorState(f.actor);
    const args={actor:AID,compendium_items:[{uuid,quantity:2}]};
    const preview=await call(f.fs,"give_loot",args);
    assert.equal(preview.simulation,true);
    assert.deepEqual(f.writes,[]);
    const applied=await call(f.fs,"give_loot",{...args,apply:true});
    assert.equal(applied.simulation,false,JSON.stringify(applied));
    const i=f.actor.items.find(x=>x._id===applied.articles[0].id);
    assert.equal(i.system.quantity,2);
    assert.equal(i.system.equipped,false);
    assert.equal(i.system.attuned,false);
    assert.equal(i._stats.compendiumSource,uuid);
    const post = captureActorState(f.actor);
    assert.equal((await call(f.fs,"snapshots",{action:"restore",id:applied.instantane,dry_run:true})).automatic_restore,false);
    assert.equal((await handleTool(f.fs,{name:"snapshots",arguments:{action:"restore",id:applied.instantane}})).isError,true);
    assert.deepEqual(captureActorState(f.actor),post);
    assert.notDeepEqual(post,before);
    f.writes.length=0;
    for(const entries of [[{uuid,overrides:{name:"Fake"}}],[{uuid:"Compendium.world.fake.Item."+sid}],[{uuid,quantity:0}]]){
      const r=await handleTool(f.fs,{name:"give_loot",arguments:{actor:AID,compendium_items:entries,apply:true}});
      assert.equal(r.isError,true);
    }
    source.type="feat";
    const denied=await handleTool(f.fs,{name:"give_loot",arguments:{...args,apply:true}});
    assert.equal(denied.isError,true);
    const {planInventoryAcquisition}=await import("../src/inventory-acquisition.mjs");
    await assert.rejects(planInventoryAcquisition({...f.fs,user:{role:1}},f.actor,args.compendium_items),/require a GM/);
    assert.deepEqual(f.writes,[]);
  } finally {globalThis.fetch=oldFetch;}
});

