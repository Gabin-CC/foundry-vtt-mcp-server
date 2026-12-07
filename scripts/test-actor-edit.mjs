import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.NO_LISTEN = "1";
process.env.SNAPSHOT_DIR = await mkdtemp(path.join(os.tmpdir(), "foundry-edit-tests-"));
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
const request = () => ({ actor: AID,
  equipment: { [SHIELD]: false, [SWORD]: false, [GREAT]: true },
  prepared_spells: { [BLESS]: false, [COMMAND]: true } });

test("equipment/spell changes preview without writing and rollback restores the exact item state", async () => {
  const f = fixture(), initial = captureActorState(f.actor);
  const preview = await call(f.fs, "edit_actor", request());
  assert.equal(preview.simulation, true);
  assert.equal(preview.preparation.utilises, 2);
  assert.equal(preview.changements.equipement.length, 3);
  assert.equal(preview.changements.sorts_prepares.length, 2);
  assert.deepEqual(f.writes, []);
  const applied = await call(f.fs, "edit_actor", { ...request(), apply: true });
  assert.equal(applied.objets_modifies, 5);
  assert.equal(f.actor.items.find(i => i._id === GREAT).system.equipped, true);
  assert.equal(f.actor.items.find(i => i._id === SHIELD).system.equipped, false);
  assert.equal(f.actor.items.find(i => i._id === COMMAND).system.prepared, 1);
  const dry = await call(f.fs, "snapshots", { action: "restore", id: applied.instantane, dry_run: true });
  assert.equal(dry.simulation, true);
  await call(f.fs, "snapshots", { action: "restore", id: applied.instantane });
  assert.deepEqual(captureActorState(f.actor), initial);
});

test("two-handed weapon with shield is refused; multiple or untrained weapons warn instead", async () => {
  const f = fixture();
  const invalid = await handleTool(f.fs, { name: "edit_actor", arguments: {
    actor: AID, equipment: { [SWORD]: false, [GREAT]: true }
  } });
  assert.equal(invalid.isError, true);
  const multi = await call(f.fs, "edit_actor", { actor: AID,
    equipment: { [SHIELD]: false, [GREAT]: true } });
  assert.match(multi.avertissements.join(" "), /Multiple weapons/);
  f.actor.system.traits.armorProf.value = ["hvy"];
  f.actor.system.traits.weaponProf.value = [];
  const untrained = await call(f.fs, "edit_actor", { actor: AID,
    equipment: { [GREAT]: false }
  });
  assert.match(untrained.avertissements.join(" "), /shield without training/);
  assert.match(untrained.avertissements.join(" "), /without weapon proficiency/);
  f.actor.system.traits.armorProf.value = [];
  const noArmorTraining = await call(f.fs, "edit_actor", { actor: AID, equipment: { [GREAT]: false } });
  assert.match(noArmorTraining.avertissements.join(" "), /armor without training/);
  assert.deepEqual(f.writes, []);
});

test("prepared spells cannot exceed class scale, use old rules or change always-granted spells", async () => {
  const f = fixture();
  const reject = async prepared_spells => {
    const r = await handleTool(f.fs, { name: "edit_actor", arguments: { actor: AID, prepared_spells } });
    assert.equal(r.isError, true);
  };
  await reject({ [COMMAND]: true }); // two already prepared
  await reject({ [GRANTED]: false }); // granted by class feature
  f.actor.items.find(i => i._id === COMMAND).system.source.rules = "2014";
  await reject({ [BLESS]: false, [COMMAND]: true });
  assert.deepEqual(f.writes, []);
});

test("no-op edits and invalid inventory IDs cause no snapshots or writes", async () => {
  const f = fixture();
  const noOp = await call(f.fs, "edit_actor", { actor: AID, equipment: { [SWORD]: true }, apply: true });
  assert.equal(noOp.modifications.length, 0);
  assert.equal(noOp.instantane, undefined);
  const invalid = await handleTool(f.fs, { name: "edit_actor", arguments: {
    actor: AID, equipment: { NotOwnedAtAll000: true }
  } });
  assert.equal(invalid.isError, true);
  assert.deepEqual(f.writes, []);
});

test("a later edit blocks restoring a past equipment/spell snapshot", async () => {
  const f = fixture();
  const applied = await call(f.fs, "edit_actor", { ...request(), apply: true });
  f.actor.system.attributes.hp.value -= 1;
  const result = await handleTool(f.fs, { name: "snapshots", arguments: {
    action: "restore", id: applied.instantane
  } });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /changed since this progression/);
  assert.equal(f.actor.items.find(i => i._id === GREAT).system.equipped, true);
});

test("third-level spell preparation is refused before its slots unlock, then accepted at level nine", async () => {
  const f = fixture();
  const third = id("revivify");
  f.actor.items.push({ _id: third, name: "Revivify", type: "spell", flags: {},
    system: { identifier: "revivify", level: 3, sourceClass: "paladin", prepared: 0,
      source: { rules: "2024" } } });
  const swap = { actor: AID, prepared_spells: { [BLESS]: false, [third]: true }, apply: true };
  const denied = await handleTool(f.fs, { name: "edit_actor", arguments: swap });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /spell level exceeds unlocked/);
  assert.equal(f.actor.items.find(i => i._id === BLESS).system.prepared, 1);
  assert.equal(f.actor.items.find(i => i._id === third).system.prepared, 0);
  assert.deepEqual(f.writes, []);

  const cls = f.actor.items.find(i => i._id === CID);
  cls.system.levels = 9;
  cls.system.advancement.scale.configuration.scale[9] = { value: 3 };
  const initial = captureActorState(f.actor);
  const preview = await call(f.fs, "edit_actor", { ...swap, apply: false });
  assert.equal(preview.preparation.maximum, 3);
  assert.equal(preview.preparation.utilises, 2);
  assert.deepEqual(f.writes, []);
  const applied = await call(f.fs, "edit_actor", swap);
  assert.equal(applied.objets_modifies, 2);
  assert.equal(f.actor.items.find(i => i._id === third).system.prepared, 1);
  await call(f.fs, "snapshots", { action: "restore", id: applied.instantane });
  assert.deepEqual(captureActorState(f.actor), initial);
});

test("prepared-spell edits count and accept dnd5e 6.1 sourceItem class spells next to legacy ones", async () => {
  const f = fixture();
  // Bless keeps the legacy sourceClass; a dnd5e 6.1 client recorded Cure Wounds and Command.
  for (const spellId of [CURE, COMMAND]) {
    const spell = f.actor.items.find(i => i._id === spellId);
    delete spell.system.sourceClass;
    spell.system.sourceItem = "class:paladin";
  }
  const over = await handleTool(f.fs, { name: "edit_actor", arguments: { actor: AID, prepared_spells: { [COMMAND]: true } } });
  assert.equal(over.isError, true);
  assert.match(over.content[0].text, /Too many prepared class spells for Paladin: 3 > 2/);
  const swap = await call(f.fs, "edit_actor", { actor: AID, prepared_spells: { [BLESS]: false, [COMMAND]: true } });
  assert.equal(swap.pret, true);
  assert.deepEqual(swap.preparation, { utilises: 2, maximum: 2 });
  const foreign = id("modernWizard");
  f.actor.items.push({ _id: foreign, name: "Shield", type: "spell", flags: {},
    system: { identifier: "shield", level: 1, sourceItem: "class:wizard", prepared: 0, source: { rules: "2024" } } });
  const denied = await handleTool(f.fs, { name: "edit_actor", arguments: {
    actor: AID, prepared_spells: { [BLESS]: false, [foreign]: true } } });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /not an editable owned 2024 class spell/);
  assert.deepEqual(f.writes, []);
});

test("invalid spell ownership or gear conflicts abort combined edits without partial writes", async () => {
  const f = fixture();
  const foreign = id("wizardSpell");
  const cantrip = id("guidance");
  f.actor.items.push({ _id: foreign, name: "Shield", type: "spell", flags: {},
    system: { identifier: "shield", level: 1, sourceClass: "wizard", prepared: 0,
      source: { rules: "2024" } } },
  { _id: cantrip, name: "Guidance", type: "spell", flags: {},
    system: { identifier: "guidance", level: 0, sourceClass: "paladin", prepared: 0,
      source: { rules: "2024" } } });
  const before = captureActorState(f.actor);
  for (const prepared_spells of [{ [BLESS]: false, [foreign]: true },
    { [BLESS]: false, [cantrip]: true }]) {
    const denied = await handleTool(f.fs, { name: "edit_actor", arguments: {
      actor: AID, equipment: { [SHIELD]: false }, prepared_spells, apply: true
    } });
    assert.equal(denied.isError, true);
    assert.match(denied.content[0].text, /not an editable owned 2024 class spell/);
  }
  const deniedGear = await handleTool(f.fs, { name: "edit_actor", arguments: {
    actor: AID, equipment: { [GREAT]: true }, prepared_spells: { [BLESS]: false, [COMMAND]: true },
    apply: true
  } });
  assert.equal(deniedGear.isError, true);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(captureActorState(f.actor), before);
});

after(async () => { await rm(process.env.SNAPSHOT_DIR, { recursive: true, force: true }); });

test("inventory quantities are previewed, applied and restored without changing item mechanics", async () => {
  const f=fixture(), item=f.actor.items.find(i=>i._id===SWORD);
  item.system.quantity=3;
  const before=captureActorState(f.actor);
  const args={actor:AID,quantities:{[SWORD]:2},equipment:{[SWORD]:false}};
  const preview=await call(f.fs,"edit_actor",args);
  assert.equal(preview.changements.inventaire[0].apres,2);
  assert.deepEqual(f.writes,[]);
  const applied=await call(f.fs,"edit_actor",{...args,apply:true});
  assert.equal(applied.objets_modifies,1);
  assert.equal(item.system.quantity,2);
  assert.equal(item.system.equipped,false);
  await call(f.fs,"snapshots",{action:"restore",id:applied.instantane});
  assert.deepEqual(captureActorState(f.actor),before);
});

test("stock increases require GM and noninventory, zero or container edits are denied", async () => {
  const {planActorEdits}=await import("../src/actor-edit.mjs");
  const f=fixture(), item=f.actor.items.find(i=>i._id===SWORD);
  item.system.quantity=3;
  const container=id("container");
  f.actor.items.push({_id:container,type:"container",name:"Bag",system:{quantity:1}});
  assert.throws(()=>planActorEdits(f.actor,{quantities:{[SWORD]:4}}),/Only a GM/);
  assert.doesNotThrow(()=>planActorEdits(f.actor,{quantities:{[SWORD]:4}},{allowIncrease:true}));
  for(const [key,value] of [[SWORD,0],[SWORD,1.5],[CID,2],[BLESS,2],[container,2]]){
    assert.throws(()=>planActorEdits(f.actor,{quantities:{[key]:value}},{allowIncrease:true}));
  }
  assert.deepEqual(f.writes,[]);
});

test("multiclass equipment and inventory edits do not rely on shared spell slots", async () => {
  const f=fixture();
  f.actor.items.push({_id:id("secondclass"),type:"class",name:"Wizard",system:{identifier:"wizard",levels:1,source:{rules:"2024"}}});
  f.actor.items.find(i=>i._id===SWORD).system.quantity=3;
  const preview=await call(f.fs,"edit_actor",{actor:AID,equipment:{[SWORD]:false},quantities:{[SWORD]:2}});
  assert.equal(preview.pret,true);
  const denied=await handleTool(f.fs,{name:"edit_actor",arguments:{actor:AID,prepared_spells:{[BLESS]:false},apply:true}});
  assert.equal(denied.isError,true);
  assert.match(denied.content[0].text,/both sides of the swap/);
  assert.deepEqual(f.writes,[]);
});

test("multiclass preparation validates each class independently and restores an atomic swap", async () => {
  const f=fixture(), wizard=id("wizardclass"), w1=id("wizard1"), w2=id("wizard2"), w3=id("wizard3");
  f.actor.items.push({_id:wizard,type:"class",name:"Wizard",system:{identifier:"wizard",levels:1,source:{rules:"2024"},
    spellcasting:{progression:"full"},advancement:[{type:"ScaleValue",configuration:{identifier:"max-prepared",scale:{1:{value:1}}}}]}});
  for(const [key,level,prepared] of [[w1,1,1],[w2,1,0],[w3,2,0]])
    f.actor.items.push({_id:key,type:"spell",name:key,system:{level,prepared,sourceClass:"wizard",source:{rules:"2024"}}});
  const before=captureActorState(f.actor);
  const args={actor:AID,prepared_spells:{[BLESS]:false,[COMMAND]:true,[w1]:false,[w2]:true}};
  const preview=await call(f.fs,"edit_actor",args);
  assert.equal(preview.preparation_classes.length,2);
  assert.deepEqual(preview.preparation_classes.map(x=>[x.identifiant,x.utilises,x.maximum]),[["paladin",2,2],["wizard",1,1]]);
  assert.deepEqual(f.writes,[]);
  for(const changes of [{[w1]:false,[w3]:true},{[w2]:true}]){
    const denied=await handleTool(f.fs,{name:"edit_actor",arguments:{actor:AID,prepared_spells:changes,apply:true}});
    assert.equal(denied.isError,true);
  }
  assert.deepEqual(f.writes,[]);
  const applied=await call(f.fs,"edit_actor",{...args,apply:true});
  assert.equal(applied.objets_modifies,4);
  await call(f.fs,"snapshots",{action:"restore",id:applied.instantane});
  assert.deepEqual(captureActorState(f.actor),before);
});

test("paladin cannot replace two spells at once and level-up-only classes cannot use rest preparation", async () => {
  const {planActorEdits}=await import("../src/actor-edit.mjs");
  const f=fixture(), extra=id("extraPaladinSpell");
  f.actor.items.push({_id:extra,type:"spell",name:"Extra",system:{level:1,prepared:0,sourceClass:"paladin",source:{rules:"2024"}}});
  assert.throws(()=>planActorEdits(f.actor,{prepared_spells:{[BLESS]:false,[CURE]:false,[COMMAND]:true,[extra]:true}}),/replace at most one/);
  const cls=f.actor.items.find(i=>i._id===CID);
  cls.system.identifier="sorcerer";
  for(const i of f.actor.items.filter(i=>i.type==="spell"&&i.system.sourceClass==="paladin"))i.system.sourceClass="sorcerer";
  assert.throws(()=>planActorEdits(f.actor,{prepared_spells:{[BLESS]:false,[COMMAND]:true}}),/class progression/);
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
    await call(f.fs,"snapshots",{action:"restore",id:applied.instantane});
    assert.deepEqual(captureActorState(f.actor),before);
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

test("short rest Hit Point Dice update HP and class resources, publish the roll and restore", async()=>{
  const f=fixture(), cls=f.actor.items.find(i=>i._id===CID);
  cls.system.hd={spent:0,denomination:"d10"};
  f.actor.system.attributes.hp={value:1,max:70};
  const oldDoc=f.fs.doc.bind(f.fs);
  const chats=[];
  f.fs.doc=async(action,type,opts={})=>{
    if(action==="create"&&type==="ChatMessage"){chats.push(opts.data[0]);return [{_id:id("restchat")}];}
    return oldDoc(action,type,opts);
  };
  const before=captureActorState(f.actor);
  const result=await call(f.fs,"rest",{actor:AID,type:"court",hit_dice:[CID],apply:true});
  assert.equal(result.des_de_vie.length,1,JSON.stringify(result));
  assert.equal(cls.system.hd.spent,1);
  assert.equal(f.actor.system.attributes.hp.value,result.pv_apres);
  assert.equal(chats[0].rolls.length,1);
  assert.ok(result.instantane);
  await call(f.fs,"snapshots",{action:"restore",id:result.instantane});
  assert.deepEqual(captureActorState(f.actor),before);
});
