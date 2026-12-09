#!/usr/bin/env node
/**
 * Real Foundry v14 integration tests. Deliberately NOT run by npm check/CI:
 * they require an active, explicitly identified disposable dnd5e world.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { assertTestWorld, parseFoundryAuth, protectSessionDocuments, TEST_WORLD_PREFIX } from "./integration-guard.mjs";

const writes = process.argv.includes("--write");
const focused = process.argv.includes("--focused");
if (process.argv.slice(2).some(a => !["--write","--focused"].includes(a)))
  throw new Error("Only --write and --focused are supported");
const inventoryUuid=process.env.FOUNDRY_TEST_INVENTORY_UUID;
if(focused&&(!writes||!/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/.test(inventoryUuid||"")))
  throw new Error("--focused requires --write and FOUNDRY_TEST_INVENTORY_UUID (exact 2024 equipment/weapon/consumable/loot/tool UUID).");
if (!process.env.FOUNDRY_URL) throw new Error("Set FOUNDRY_URL explicitly (the harness has no default target)");
const { username, password } = parseFoundryAuth(process.env.FOUNDRY_AUTH);
const { FoundrySession } = await import("../src/foundry.mjs");

async function run() {
  let session, temporary, state;
  const fixtureName = `${TEST_WORLD_PREFIX} Actor ${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const step = description => console.log(`  ✓ ${description}`);
  try {
    session = await FoundrySession.login(username, password);
    if (!session) throw new Error("Foundry login failed (check the dedicated test account)");
    assertTestWorld(process.env, session.world, { writes, role: session.user?.role });
    console.log(`Foundry v14 / dnd5e: ${session.world.id} — ${writes ? "disposable writes" : "read-only"}`);
    state = protectSessionDocuments(session, { writes, fixtureName, exactItemSources: focused?[inventoryUuid]:[] });

    // Use a temporary snapshot directory, never the production MCP snapshots.
    temporary = await mkdtemp(path.join(tmpdir(), "foundry-mcp-v14-"));
    process.env.SNAPSHOT_DIR = path.join(temporary, "snapshots");
    process.env.NO_LISTEN = "1";
    const { handleTool } = await import("../src/server.mjs");

    const call = async (name, args = {}, profile="legacy") => {
      const answer = await handleTool(session, { name, arguments: args }, {profile});
      if (answer.isError) throw new Error(`${name}: ${answer.content?.[0]?.text || "unknown error"}`);
      const value = answer.content?.[0]?.text;
      try { return JSON.parse(value); }
      catch { throw new Error(`${name} returned non-JSON content (unexpected for this scenario)`); }
    };
    const actor = async id => call("get_document", { type: "Actor", id });
    const readHp = async id => Number((await actor(id)).system?.attributes?.hp?.value);

    process.env.MCP_LOCALE = "fr";
    const fr = await call("world_info");
    assert.equal(fr.world.id, session.world.id);
    assert.equal(fr.world.coreVersion, session.world.coreVersion);
    assert.ok(Array.isArray(fr.utilisateurs));
    assert.equal(Object.hasOwn(fr, "users"), false);
    process.env.MCP_LOCALE = "en";
    const en = await call("world_info");
    assert.deepEqual(en.users, en.utilisateurs);
    assert.deepEqual(en.connected_as, en.connecte_en_tant_que);
    process.env.MCP_LOCALE = "fr";
    step("world_info: real socket, world identity, FR and EN JSON compatibility");

    const listing = await call("list_documents", { type: "Actor", limit: 2 });
    assert.ok(Array.isArray(listing.documents));
    if (listing.documents.length) {
      const existing = await actor(listing.documents[0]._id);
      assert.equal(existing._id, listing.documents[0]._id);
      const sheet = await call("actor_sheet", { actor: existing._id });
      assert.equal(typeof sheet.nom, "string");
      const preview = await call("update_documents", { type: "Actor", dry_run: true,
        updates: [{ _id: existing._id, name: `${existing.name} (integration preview only)` }] });
      assert.equal(preview.simulation, true);
      assert.equal((await actor(existing._id)).name, existing.name);
      step("document listing, real actor sheet, non-mutating update preview");
    } else step("actor listing (no existing actor; sheet preview skipped)");
    assert.ok(Array.isArray(await call("list_packs")));
    step("compendium discovery");

    if (process.env.FOUNDRY_TEST_SEARCH_QUERY) {
      const search = await call("search_compendium", { query: process.env.FOUNDRY_TEST_SEARCH_QUERY, limit: 5 });
      assert.ok(Array.isArray(search.resultats));
      step("real compendium search (opt-in query)");
    }
    if (!writes) {
      step("no Foundry document writes permitted in read-only mode");
      return;
    }

    const fixture = await call("create_documents", { type: "Actor", warn_packs: [], data: [{
      name: fixtureName, type: "character",
      system: {
        abilities: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(k => [k, { value: 10 }])),
        attributes: { hp: { value: 12, max: 20, temp: 0 } }
      }
    }] });
    const id = fixture.crees?.[0]?._id;
    assert.ok(/^[A-Za-z0-9]{16}$/.test(id || ""));
    assert.equal(id, state.actorId);
    assert.equal((await actor(id)).name, fixtureName);
    assert.equal((await call("actor_sheet", { actor: id })).nom, fixtureName);
    step("created and read isolated dnd5e actor fixture");

    if(focused){
      const fc=(name,args)=>call(name,args,"focused");
      const deny=async(name,args)=>{
        const r=await handleTool(session,{name,arguments:args},{profile:"focused"});
        assert.equal(r.isError,true,`Expected focused refusal: ${name}`);
        assert.doesNotMatch(r.content[0]?.text||"",/Integration write blocked/,
          "Public policy should reject before the socket guard");
      };
      // The setup is explicitly synthetic and only exists in the disposable
      // fixture. This is a mechanics smoke test, not a certified character.
      const classResult=await call("create_documents",{type:"Item",parent:"Actor."+id,warn_packs:[],data:[{
        name:fixtureName+" Class",type:"class",system:{identifier:"fighter",levels:2,source:{rules:"2024"},
          hd:{denomination:"d10",spent:0},advancement:[{_id:"fixtureHitPoints",type:"HitPoints",configuration:{},value:{1:"max",2:"avg"}}]}
      }]});
      const clsId=classResult.crees?.[0]?._id;assert.ok(state.itemIds.has(clsId));
      await call("update_documents",{type:"Actor",updates:[{_id:id,"system.attributes.hp.value":1}]});
      const {captureActorState}=await import("../src/actor-progress.mjs");
      const before=captureActorState(await actor(id));
      await deny("update_documents",{type:"Actor",updates:[{_id:id,"system.attributes.hp.value":100}]});
      await deny("create_documents",{type:"Item",parent:"Actor."+id,data:[{name:fixtureName+" Forbidden",type:"feat"}]});
      await deny("add_from_compendium",{actor:id,entries:[{uuid:inventoryUuid}]});
      await deny("advance",{actor:id,level:3});
      await deny("get_compendium_entry",{pack:inventoryUuid.split(".").slice(1,3).join("."),id:inventoryUuid.split(".").at(-1)});
      assert.deepEqual(captureActorState(await actor(id)),before);
      step("focused public boundary rejects generic character mutations and obsolete tools");
      const source=await fc("get_document",{pack:inventoryUuid.split(".").slice(1,3).join("."),id:inventoryUuid.split(".").at(-1),translate:true,path:"system.source"});
      assert.equal(source.rules,"2024");
      const acquisition={actor:id,compendium_items:[{uuid:inventoryUuid,quantity:2}]};
      const preview=await fc("give_loot",acquisition);assert.equal(preview.simulation,true);
      assert.deepEqual(captureActorState(await actor(id)),before);
      const granted=await fc("give_loot",{...acquisition,apply:true});
      assert.equal(granted.simulation,false,JSON.stringify(granted));
      const gearId=granted.articles[0].id;assert.ok(state.itemIds.has(gearId));
      const afterGrant=captureActorState(await actor(id));
      const qty=await fc("edit_actor",{actor:id,quantities:{[gearId]:1},apply:true});
      assert.equal(qty.status,"committed",JSON.stringify(qty));
      const afterQty=captureActorState(await actor(id));
      assert.equal((await fc("snapshots",{action:"restore",id:qty.snapshot,dry_run:true})).automatic_restore,false);
      await deny("snapshots",{action:"restore",id:qty.snapshot});
      assert.deepEqual(captureActorState(await actor(id)),afterQty);
      await fc("edit_actor",{actor:id,quantities:{[gearId]:2},apply:true});
      assert.deepEqual(captureActorState(await actor(id)),afterGrant);
      await deny("snapshots",{action:"restore",id:granted.instantane});
      assert.deepEqual(captureActorState(await actor(id)),afterGrant);
      // Explicit disposable fixture cleanup, not snapshot restoration or a gameplay fallback.
      await call("delete_documents",{type:"Item",parent:"Actor."+id,ids:[gearId]});
      assert.deepEqual(captureActorState(await actor(id)),before);
      step("exact-source acquisition, inventory update, advisory restore and online restore refusal");
      const restArgs={actor:id,type:"court",hit_dice:[clsId],mode:"prive"};
      // dnd5e cannot preview Hit Point Dice (each die is applied when rolled): preview the rest without them.
      const restPreview=await fc("rest",{actor:id,type:"court",mode:"prive",apply:false});
      assert.equal(restPreview.status,"preview");
      assert.deepEqual(captureActorState(await actor(id)),before);
      const rested=await fc("rest",{...restArgs,apply:true});
      assert.equal(rested.hit_dice?.spent?.length,1,JSON.stringify(rested));
      assert.ok(rested.snapshot);
      const after=await actor(id);
      assert.equal(after.items.find(i=>i._id===clsId).system.hd.spent,1);
      assert.equal(after.system.attributes.hp.value,rested.hp.after.value);
      const restedState=captureActorState(after);
      assert.equal((await fc("snapshots",{action:"restore",id:rested.snapshot,dry_run:true})).automatic_restore,false);
      await deny("snapshots",{action:"restore",id:rested.snapshot});
      assert.deepEqual(captureActorState(await actor(id)),restedState);
      step("short-rest Hit Point Die, real chat, HP/resource state and online restore refusal");
      return;
    }

    const itemName = `${fixtureName} Cantrip`;
    const activityId = crypto.randomBytes(8).toString("hex");
    const createdItem = await call("create_documents", { type: "Item", parent: `Actor.${id}`, warn_packs: [], data: [{
      name: itemName, type: "spell", system: { level: 0, preparation: { mode: "atwill" },
        activities: { [activityId]: { _id: activityId, name: "Integration roll", type: "utility",
          roll: { formula: "1d4" } } } }
    }] });
    const itemId = createdItem.crees?.[0]?._id;
    assert.ok(state.itemIds.has(itemId));
    step("created a v14 spell/activity in the isolated actor");

    const hpBefore = await readHp(id);
    assert.ok(Number.isFinite(hpBefore));
    const dry = await call("update_documents", { type: "Actor",
      updates: [{ _id: id, "system.attributes.hp.value": Math.max(0, hpBefore - 2) }], dry_run: true });
    assert.equal(dry.simulation, true);
    assert.equal(await readHp(id), hpBefore);
    const update = await call("update_documents", { type: "Actor",
      updates: [{ _id: id, "system.attributes.hp.value": Math.max(0, hpBefore - 2) }] });
    assert.ok(update.instantane);
    assert.equal(await readHp(id), Math.max(0, hpBefore - 2));
    const snapshot = await call("snapshots", { action: "show", id: update.instantane });
    assert.equal(snapshot.id, update.instantane);
    const restorePreview = await call("snapshots", { action: "restore", id: update.instantane, dry_run: true });
    assert.equal(restorePreview.simulation, true);
    assert.equal(await readHp(id), Math.max(0, hpBefore - 2));
    const refused=await handleTool(session,{name:"snapshots",arguments:{action:"restore",id:update.instantane}});
    assert.equal(refused.isError,true);
    assert.equal(await readHp(id),Math.max(0,hpBefore-2));
    // Reset only the disposable fixture, explicitly, for subsequent tests.
    await call("update_documents",{type:"Actor",updates:[{_id:id,"system.attributes.hp.value":hpBefore}]});
    assert.equal(await readHp(id), hpBefore);
    step("update dry-run, snapshot, advisory restore preview and online restore refusal");

    const roll = await call("roll", { formula: "2d6+3", actor: id, mode: "prive" });
    assert.ok(roll.total >= 5 && roll.total <= 15);
    const check = await call("check", { actor: id, kind: "ability", key: "str", mode: "prive" });
    assert.ok(Number.isFinite(check.total));
    const used = await call("use_item", { actor: id, item: itemId, consume: false, mode: "prive" });
    assert.equal(used.status, "used", JSON.stringify(used));
    assert.ok(state.chatIds.size >= 3);
    step("dice, ability check and cantrip activity through real Foundry chat");

    const damage = await call("apply_damage", { manual: [{ target: `Actor.${id}`, damage: 3 }] });
    assert.equal(damage.applied?.[0]?.uuid, `Actor.${id}`);
    assert.equal(damage.applied?.[0]?.error, undefined);
    assert.equal(await readHp(id), Math.max(0, hpBefore - 3));
    await call("rest", { actor: id, type: "long" });
    const afterRest = await actor(id);
    assert.equal(Number(afterRest.system.attributes.hp.value), Number(afterRest.system.attributes.hp.max));
    step("manual damage, HP persistence, and long-rest recovery");

    const permissions = await call("gm_permissions", { uuid: `Actor.${id}` });
    assert.equal(permissions.nom, fixtureName);
    const sync = await call("gm_sync_items", { actor: id });
    assert.equal(sync.simulation, true);
    step("GM permissions and non-mutating synchronization diagnostics");

    const deletionPreview = await call("delete_documents", { type: "Actor", ids: [id], dry_run: true });
    assert.equal(deletionPreview.simulation, true);
    assert.equal((await actor(id))._id, id);
    await call("delete_documents", { type: "Actor", ids: [id] });
    assert.equal((await session.doc("get", "Actor", { query: { _id: id } })).some(a => a._id === id), false);
    step("deletion preview and isolated fixture deletion");
  } finally {
    if (session && state) {
      // Never delete a different actor even if the world changes during a run.
      if (state.actorId) {
        try {
          const current = (await session.doc("get", "Actor", { query: { _id: state.actorId } }))
            .find(a => a._id === state.actorId);
          if (current && current.name === fixtureName)
            await session.doc("delete", "Actor", { ids: [state.actorId], modifiedTime: Date.now() });
          else if (current) console.error("Fixture actor name changed; manual cleanup required:", state.actorId);
        } catch (e) { console.error("Fixture actor cleanup failed:", e.message, "ID:", state.actorId); process.exitCode = 1; }
      }
      if (state.chatIds.size) {
        try { await session.doc("delete", "ChatMessage", { ids: [...state.chatIds], modifiedTime: Date.now() }); }
        catch (e) { console.error("Test chat cleanup failed:", e.message); process.exitCode = 1; }
      }
    }
    session?.close();
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
}

try { await run(); }
catch (error) { console.error("Foundry v14 integration failed:", error.message); process.exitCode = 1; }
