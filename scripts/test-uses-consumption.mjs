// Utilisations définies par formule, cibles de consommation des activités (valeur, restauration, emplacements
// hors sort), effets sur soi, _id conservés par create_documents, fiche (utilisations, maîtrises, vitesse).
// Données fictives uniquement.
import assert from "node:assert/strict";
import fsys from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const temporary = fsys.mkdtempSync(path.join(os.tmpdir(), "foundry-uses-"));
process.env.SNAPSHOT_DIR = path.join(temporary, "snapshots");
process.env.NO_LISTEN = "1";
after(() => fsys.rmSync(temporary, { recursive: true, force: true }));
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });

const [{ handleTool }, access, dnd, repair] = await Promise.all([
  import("../src/server.mjs"), import("../src/access.mjs"), import("../src/dnd5e.mjs"), import("../src/repair.mjs")
]);
const COLL = access.COLLECTIONS;
const id = prefix => (prefix + "0000000000000000").slice(0, 16);
const GM = id("gmuser");

function fakeWorld({ docs = {}, packDocs = {} } = {}) {
  const writes = [];
  let counter = 0;
  const filterQuery = (list, q = {}) => list.filter(d => Object.entries(q).every(([k, v]) => d[k] === v));
  const session = {
    userId: GM, user: { id: GM, name: "GM", role: 4 }, world: { id: "test-world" },
    async worldData() { return { packs: [] }; },
    async doc(action, type, op = {}) {
      if (action === "get") {
        if (type === "Setting") return [];
        if (op.pack) return structuredClone(filterQuery(packDocs[op.pack] || [], op.query));
        if (op.parentUuid) {
          const [t, pid] = op.parentUuid.split(".");
          const parent = (docs[t] || []).find(d => d._id === pid);
          return structuredClone(parent?.[COLL[type]] || []);
        }
        return structuredClone(filterQuery(docs[type] || [], op.query));
      }
      writes.push({ action, type, op });
      if (action === "create") return op.data.map(d => ({ _id: d._id || id(`new${++counter}`), ...structuredClone(d) }));
      if (action === "update") return op.updates;
      return op.ids || [];
    }
  };
  return { session, writes };
}
const call = async (session, name, args) => {
  const r = await handleTool(session, { name, arguments: args });
  const text = r.content[0].text;
  try { return { error: r.isError, body: JSON.parse(text), text }; } catch { return { error: r.isError, body: null, text }; }
};

const abilities = (over = {}) => Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(k => [k, { value: over[k] ?? 10 }]));
const ACTOR = id("hero"), FEAT = id("featone"), FURY = id("furyfeat"), EFFECT = id("effectone");
const wizardClass = { _id: id("classwiz"), name: "Mage", type: "class", system: { identifier: "mage", levels: 3,
  spellcasting: { progression: "full", ability: "int" }, advancement: [] } };
const ragerClass = { _id: id("classrage"), name: "Brute", type: "class", system: { identifier: "brute", levels: 3,
  advancement: [{ _id: id("advscale"), type: "ScaleValue", configuration: { identifier: "furies", type: "number",
    scale: { 1: { value: 2 }, 3: { value: 3 }, 6: { value: 4 } } } }] } };
const activity = (key, over = {}) => ({ _id: id(key), type: "utility", name: key, sort: 0,
  range: { units: "self", override: false }, target: { affects: { type: "self" }, override: false },
  consumption: { targets: [{ type: "itemUses", value: "1", target: "", scaling: {} }], scaling: { allowed: false, max: "" }, spellSlot: true },
  effects: [], uses: { spent: 0, max: "", recovery: [] }, ...over });
const focusFeat = (spent = 0) => ({ _id: FEAT, name: "Arcane Focus Dance", type: "feat", system: {
  identifier: "focus-dance", uses: { max: "max(1, @abilities.int.mod)", spent, recovery: [{ period: "lr", type: "recoverAll" }] },
  activities: {
    [id("actinvoke")]: activity("actinvoke", { name: "Invoke", effects: [{ _id: EFFECT }] }),
    [id("actregain")]: activity("actregain", { name: "Regain", sort: 1,
      consumption: { targets: [{ type: "itemUses", value: "-1", target: "", scaling: {} }], scaling: { allowed: false }, spellSlot: true } })
  } },
  effects: [{ _id: EFFECT, name: "Focus Dance", type: "base", transfer: true, disabled: true,
    system: { changes: [{ key: "system.attributes.ac.bonus", value: "+ max(1, @abilities.int.mod)", type: "add" }] } }] });
const furyFeat = (spent = 0) => ({ _id: FURY, name: "Fury", type: "feat", system: {
  uses: { max: "@scale.brute.furies", spent, recovery: [{ period: "lr", type: "recoverAll" }, { period: "sr", type: "formula", formula: "1" }] },
  activities: { [id("actfury")]: activity("actfury", { name: "Activate" }) } }, effects: [] });
const hero = (items, system = {}) => ({ _id: ACTOR, name: "Test Hero", type: "character", ownership: { default: 0 },
  system: { abilities: abilities({ int: 16 }), attributes: { hp: { value: 10, max: 10 }, movement: { walk: 9, units: "m" } }, ...system },
  items, effects: [] });

test("uses.max défini par formule : max(1, @abilities.int.mod) et @scale.<classe>.<id>", async () => {
  const uses = await import("../src/uses.mjs");
  const actor = hero([wizardClass, ragerClass, focusFeat(), furyFeat()]);
  const rd = uses.actorRollData(actor);
  assert.equal(uses.usesMax(focusFeat().system.uses, rd), 3);
  assert.equal(uses.usesMax(furyFeat().system.uses, rd), 3);
  assert.equal(uses.usesMax({ max: "" }, rd), null);
  assert.equal(uses.usesMax({ max: "@classes.mage.levels + @prof" }, rd), 3 + 3);
  // avant le correctif : max lu comme un nombre → 0 → « plus d'utilisation »
  const r = dnd.useItem(actor, actor.items[2], { activityId: "Invoke" });
  assert.equal(r.itemUpdate["system.uses.spent"], 1);
  const fury = dnd.useItem(actor, actor.items[3], {});
  assert.equal(fury.itemUpdate["system.uses.spent"], 1);
  const empty = hero([wizardClass, focusFeat(3)]);
  assert.throws(() => dnd.useItem(empty, empty.items[1], { activityId: "Invoke" }));
});

test("itemUses : une valeur négative restaure sans descendre sous 0 dépensé, une valeur > 1 consomme d'autant", () => {
  const spent = hero([wizardClass, focusFeat(2)]);
  assert.equal(dnd.useItem(spent, spent.items[1], { activityId: "Regain" }).itemUpdate["system.uses.spent"], 1);
  const fresh = hero([wizardClass, focusFeat(0)]);
  assert.equal(dnd.useItem(fresh, fresh.items[1], { activityId: "Regain" }).itemUpdate["system.uses.spent"], 0);
  const two = hero([wizardClass, focusFeat(0)]);
  two.items[1].system.activities[id("actinvoke")].consumption.targets[0].value = "2";
  assert.equal(dnd.useItem(two, two.items[1], { activityId: "Invoke" }).itemUpdate["system.uses.spent"], 2);
  const tooMany = hero([wizardClass, focusFeat(2)]);
  tooMany.items[1].system.activities[id("actinvoke")].consumption.targets[0].value = "2";
  assert.throws(() => dnd.useItem(tooMany, tooMany.items[1], { activityId: "Invoke" }));
});

test("itemUses : scaling « amount » et cible sur un autre objet de l'acteur", () => {
  const pool = { _id: id("pool"), name: "Shared Pool", type: "feat", system: { uses: { max: "5", spent: 0 } } };
  const user = { _id: id("user"), name: "Spender", type: "feat", system: { activities: { [id("actspend")]: activity("actspend", {
    consumption: { targets: [{ type: "itemUses", value: "1", target: pool._id, scaling: { mode: "amount", formula: "" } },
      { type: "spellSlots", value: "1", target: "1", scaling: { mode: "level" } }], scaling: { allowed: true, max: "" }, spellSlot: true } }) } } };
  const actor = hero([wizardClass, pool, user], { spells: { spell1: { value: 2 }, spell2: { value: 1 } } });
  const r = dnd.useItem(actor, user, { slotLevel: 2 });
  assert.deepEqual(r.extraItemUpdates, [{ _id: pool._id, "system.uses.spent": 2 }]);
  assert.equal(r.actorUpdate["system.spells.spell2.value"], 0);
});

test("spellSlots d'une activité qui n'est pas un sort : emplacement dépensé, montée de niveau via slot_level", () => {
  const reaction = { _id: id("reaction"), name: "Ward Reaction", type: "feat", system: { activities: { [id("actward")]: activity("actward", {
    consumption: { targets: [{ type: "spellSlots", value: "1", target: "1", scaling: { mode: "level" } }], scaling: { allowed: true, max: "" }, spellSlot: true } }) } } };
  const actor = hero([wizardClass, reaction], { spells: { spell1: { value: 2 }, spell2: { value: 1 } } });
  assert.equal(dnd.useItem(actor, reaction, {}).actorUpdate["system.spells.spell1.value"], 1);
  assert.equal(dnd.useItem(actor, reaction, { slotLevel: 2 }).actorUpdate["system.spells.spell2.value"], 0);
  const none = hero([wizardClass, reaction], { spells: { spell1: { value: 0 } } });
  assert.throws(() => dnd.useItem(none, reaction, {}));
});

test("use_item : activité sur soi avec effet → proposition pour l'acteur lui-même, apply_damage active l'effet transféré", async () => {
  const { session, writes } = fakeWorld({ docs: { Actor: [hero([wizardClass, focusFeat()])], Scene: [], Combat: [], ChatMessage: [] } });
  const r = await call(session, "use_item", { actor: ACTOR, item: "Arcane Focus Dance", activity: "Invoke", mode: "mj" });
  assert.equal(r.error, undefined, r.text);
  assert.ok(r.body.proposition, "proposition attendue sans targets");
  assert.deepEqual(r.body.cibles.map(c => c.effets), [["Focus Dance"]]);
  const itemWrite = writes.find(w => w.action === "update" && w.type === "Item");
  assert.equal(itemWrite.op.updates[0]["system.uses.spent"], 1);
  const applied = await call(session, "apply_damage", { proposal: r.body.proposition, mode: "mj" });
  assert.equal(applied.error, undefined, applied.text);
  const toggle = writes.find(w => w.action === "update" && w.type === "ActiveEffect");
  assert.equal(toggle.op.parentUuid, `Actor.${ACTOR}.Item.${FEAT}`);
  assert.deepEqual(toggle.op.updates, [{ _id: EFFECT, disabled: false }]);
  assert.ok(!writes.some(w => w.action === "create" && w.type === "ActiveEffect"), "pas de copie de l'effet");
});

test("rest : utilisations par formule, récupération « formula » au repos court", async () => {
  const { session, writes } = fakeWorld({ docs: { Actor: [hero([ragerClass, furyFeat(3), focusFeat(2)])], ChatMessage: [] } });
  const r = await call(session, "rest", { actor: ACTOR, type: "court", mode: "mj" });
  assert.equal(r.error, undefined, r.text);
  const upd = writes.find(w => w.action === "update" && w.type === "Item").op.updates;
  assert.deepEqual(upd, [{ _id: FURY, "system.uses.spent": 2 }]);
});

test("create_documents : _id valide et libre conservé (keepId), sinon ignoré", async () => {
  const TAKEN = id("takenitem"), FREE = id("freeitem");
  const { session, writes } = fakeWorld({ docs: { Item: [{ _id: TAKEN, name: "Old", type: "loot", system: {} }] },
    packDocs: { "world.stuff": [] } });
  const r = await call(session, "create_documents", { type: "Item", data: [
    { _id: FREE, name: "Kept", type: "loot", system: {} }, { _id: TAKEN, name: "Clash", type: "loot", system: {} },
    { _id: "bad-id", name: "Invalid", type: "loot", system: {} }] });
  assert.equal(r.error, undefined, r.text);
  const create = writes.find(w => w.action === "create");
  assert.equal(create.op.keepId, true);
  assert.deepEqual(create.op.data.map(d => d._id), [FREE, undefined, undefined]);
  assert.deepEqual(r.body._id_ignores.sort(), ["bad-id", TAKEN].sort());
  const pack = fakeWorld({ packDocs: { "world.stuff": [] } });
  await call(pack.session, "create_documents", { type: "Item", pack: "world.stuff", data: [{ _id: FREE, name: "Kept", type: "loot", system: {} }] });
  assert.equal(pack.writes.find(w => w.action === "create").op.keepId, true);
  const plain = fakeWorld();
  await call(plain.session, "create_documents", { type: "Item", data: [{ name: "No id", type: "loot", system: {} }] });
  assert.equal(plain.writes.find(w => w.action === "create").op.keepId, undefined);
  assert.deepEqual(repair.planKeepIds?.([{ _id: FREE }, { _id: FREE }], []), { keepId: true, dropped: [FREE] });
});

test("actor_sheet : utilisations restantes/max, maîtrises d'armes et vitesse avec unités", () => {
  const actor = hero([wizardClass, focusFeat(1), { _id: id("species"), name: "Folk", type: "race", system: { movement: { walk: 9, fly: 0, units: "m" } } }],
    { traits: { weaponProf: { value: ["sim", "longsword"], custom: "", mastery: { value: ["longsword"] } } } });
  actor.system.attributes.movement = { walk: null, swim: 6, bonus: 3, units: "m" };
  const s = dnd.sheet(actor);
  assert.ok(s.aptitudes.includes("Arcane Focus Dance [2/3]"), JSON.stringify(s.aptitudes));
  assert.deepEqual(s.maitrises_armes, { armes: ["sim", "longsword"], bottes: ["longsword"] });
  assert.match(s.vitesse, /12 m/);
  assert.match(s.vitesse, /9 m/);
});

test("actor_sheet : vitesses de l'espèce dnd5e 6 (movement.speeds) et unités par défaut du réglage métrique", async () => {
  const actor = hero([wizardClass, { _id: id("species"), name: "Folk", type: "race",
    system: { movement: { units: null, speeds: { walk: 9, fly: "", swim: "" } } } }]);
  actor.system.attributes.movement = { units: null, hover: false };
  const { session } = fakeWorld({ docs: { Actor: [actor] } });
  const metric = await call({ ...session, async doc(action, type, op) {
    if (type === "Setting") return [{ key: "dnd5e.metricLengthUnits", value: "true" }];
    return session.doc(action, type, op);
  } }, "actor_sheet", { actor: ACTOR });
  assert.equal(metric.error, undefined, metric.text);
  assert.match(metric.body.vitesse, /\b9 m\b/);
});

test("@scale : identifiant d'échelle vide déduit du titre, comme dnd5e", async () => {
  const uses = await import("../src/uses.mjs");
  const cls = { _id: id("classtitle"), name: "Brute", type: "class", system: { identifier: "brute", levels: 3,
    advancement: { [id("advtitle")]: { _id: id("advtitle"), type: "ScaleValue", name: "Furies",
      configuration: { identifier: "", type: "number", scale: { 1: { value: 2 }, 3: { value: 3 } } } } } } };
  assert.equal(uses.usesMax({ max: "@scale.brute.furies" }, uses.actorRollData(hero([cls]))), 3);
});


test("D&D 2024 long rest recovers all spent class hit dice and reduces exhaustion by one", async () => {
  const cls = (original, levels, spent) => ({...structuredClone(original),
    system:{...structuredClone(original.system),levels,hd:{spent,denomination:"d8"}}});
  const first = cls(wizardClass,5,5), second = cls(ragerClass,3,3);
  const actor = hero([first,second,focusFeat(2)], {attributes:{hp:{value:3,max:30,temp:4},exhaustion:3}});
  const {session,writes} = fakeWorld({docs:{Actor:[actor],ChatMessage:[]}});
  const r = await call(session,"rest",{actor:ACTOR,type:"long"});
  assert.equal(r.error,undefined,r.text);
  const update = writes.find(w=>w.action==="update"&&w.type==="Actor").op.updates[0];
  assert.equal(update["system.attributes.exhaustion"],2);
  assert.equal(update["system.attributes.hp.temp"],0);
  const items = writes.find(w=>w.action==="update"&&w.type==="Item").op.updates;
  for (const item of [first,second]) assert.equal(items.find(i=>i._id===item._id)["system.hd.spent"],0);
});

test("D&D 2024 rest rejects zero or missing HP and invalid rest type before any writes", async () => {
  for (const [hp,type] of [[0,"long"],[0,"court"],[undefined,"long"],[10,"unknown"]]) {
    const actor = hero([wizardClass],{attributes:{hp:{value:hp,max:10}}});
    const {session,writes}=fakeWorld({docs:{Actor:[actor],ChatMessage:[]}});
    const r=await call(session,"rest",{actor:ACTOR,type});
    assert.equal(r.error,true,r.text);
    assert.deepEqual(writes,[]);
  }
});

test("short rest does not restore spent class dice or reduce exhaustion", async () => {
  const cls={...structuredClone(wizardClass),system:{...wizardClass.system,hd:{spent:2,denomination:"d6"}}};
  const actor=hero([cls],{attributes:{hp:{value:3,max:10},exhaustion:2}});
  const {session,writes}=fakeWorld({docs:{Actor:[actor],ChatMessage:[]}});
  const r=await call(session,"rest",{actor:ACTOR,type:"court"});
  assert.equal(r.error,undefined,r.text);
  assert.ok(writes.filter(w=>w.action==="update").every(w=>w.op.updates.every(u=>
    !Object.hasOwn(u,"system.hd.spent")&&!Object.hasOwn(u,"system.attributes.exhaustion"))));
});

test("short rest Hit Point Dice use verified class records, Constitution and stop at maximum HP", async()=>{
  const {planHitDice,rollHitDice,restHpMaximum}=await import("../src/rest-hit-dice.mjs");
  const cls={...structuredClone(wizardClass),system:{...wizardClass.system,levels:2,source:{rules:"2024"},hd:{spent:0,denomination:"d6"},advancement:[{type:"HitPoints",value:{1:"max",2:"avg"}}]}};
  const actor=hero([cls],{attributes:{hp:{value:8}},abilities:abilities({con:14})});
  assert.equal(restHpMaximum(actor),14);
  const plan=planHitDice(actor,[cls._id,cls._id]);
  const rolled=rollHitDice(plan,{roll:()=>({total:6})});
  assert.equal(rolled.hp,14);
  assert.equal(rolled.details.length,1);
  assert.equal(rolled.spent.get(cls._id),1);
  assert.throws(()=>planHitDice(actor,[cls._id,cls._id,cls._id]),/Insufficient/);
  cls.system.advancement[0].value={1:"max"};
  assert.throws(()=>restHpMaximum(actor),/recorded Hit Point/);
});

test("rest dice preview is write-free and invalid allocations abort before writes",async()=>{
  const cls={...structuredClone(wizardClass),system:{...wizardClass.system,source:{rules:"2024"},hd:{spent:2,denomination:"d6"}}};
  const actor=hero([cls],{attributes:{hp:{value:3,max:10}}});
  const {session,writes}=fakeWorld({docs:{Actor:[actor],ChatMessage:[]}});
  const preview=await call(session,"rest",{actor:ACTOR,type:"court",hit_dice:[cls._id],apply:false});
  assert.equal(preview.error,undefined,preview.text);
  assert.equal(preview.body.simulation,true);
  assert.deepEqual(writes,[]);
  for(const args of [{type:"court",hit_dice:[cls._id,cls._id]},{type:"long",hit_dice:[cls._id]}]){
    const denied=await call(session,"rest",{actor:ACTOR,...args});
    assert.equal(denied.error,true,denied.text);
  }
  assert.deepEqual(writes,[]);
});

test("recorded variable Hit Point rolls, not estimated averages, define the sheet and long rest",async()=>{
  const {recordedHpMaximum}=await import("../src/character-hp.mjs");
  const cls={...structuredClone(wizardClass),system:{...wizardClass.system,levels:4,
    source:{rules:"2024"},hd:{spent:0,denomination:"d8"},advancement:[{type:"HitPoints",value:{1:"max",2:2,3:3,4:6}}]}};
  const actor=hero([cls],{abilities:abilities({con:14}),attributes:{hp:{value:12,max:null,bonuses:{}}}});
  assert.equal(recordedHpMaximum(actor),27);
  assert.equal(dnd.sheet(actor).pv.max,27);
  assert.equal(dnd.sheet(actor).pv_max_source,"recorded_advancement");
  const {session,writes}=fakeWorld({docs:{Actor:[actor],ChatMessage:[]}});
  const preview=await call(session,"rest",{actor:ACTOR,type:"long",apply:false});
  assert.equal(preview.error,undefined,preview.text);
  assert.equal(preview.body.pv_max,27);
  assert.deepEqual(writes,[]);
  const applied=await call(session,"rest",{actor:ACTOR,type:"long"});
  assert.equal(applied.error,undefined,applied.text);
  assert.equal(writes.find(w=>w.action==="update"&&w.type==="Actor").op.updates[0]["system.attributes.hp.value"],27);
});

test("incomplete HP history is labeled an estimate and cannot authorize a long-rest HP write",async()=>{
  const cls={...structuredClone(wizardClass),system:{...wizardClass.system,levels:4,source:{rules:"2024"},
    hd:{denomination:"d8",spent:1},advancement:[{type:"HitPoints",value:{1:"max",2:"avg"}}]}};
  const actor=hero([cls],{abilities:abilities({con:14}),attributes:{hp:{value:12,max:null}}});
  assert.equal(dnd.sheet(actor).pv_max_source,"estimated");
  const {session,writes}=fakeWorld({docs:{Actor:[actor],ChatMessage:[]}});
  for(const apply of [false,true]){
    const r=await call(session,"rest",{actor:ACTOR,type:"long",apply});
    assert.equal(r.error,true,r.text);
  }
  assert.deepEqual(writes,[]);
  actor.system.attributes.hp.max=32;
  assert.equal(dnd.sheet(actor).pv_max_source,"stored");
  assert.equal(dnd.sheet(actor).pv.max,32);
});
