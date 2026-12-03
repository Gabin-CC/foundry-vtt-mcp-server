import assert from "node:assert/strict";
import { test } from "node:test";
import { book2024 } from "../src/book-sources.mjs";
import { isImportedPhb2024Spell } from "../src/imported-2024-spells.mjs";

process.env.NO_LISTEN = "1";
const { handleTool } = await import("../src/server.mjs");
// Fictitious fixtures: generic names, no book text.
const id = n => (n + "0000000000000000").slice(0, 16);
const item = (rules, book, code) => ({ system: { source: { rules, book } }, flags: code ? { plutonium: { source: code } } : {} });

test("the book, not the carrying compendium, decides 2024 provenance", () => {
  assert.deepEqual(book2024(item("2024", "PHB 2024", "XPHB")), { ok: true, book: "PHB 2024" });
  assert.equal(book2024(item("2024", "FRHoF", "FRHoF")).book, "FRHoF");
  assert.equal(book2024(item("2024", "", "XPHB")).ok, true, "an import code alone identifies the book");
  assert.match(book2024(item("2014", "PHB 2024", "XPHB")).reason, /not 2024/);
  assert.match(book2024(item("2024", "", "")).reason, /no identified 2024 book/);
  assert.match(book2024(item("2024", "PHB", "XPHB")).reason, /contradictory/);
  assert.match(book2024(item("2024", "PHB 2024", "XDMG")).reason, /contradictory/);
});

test("a 2024 book spell imported for a class is on that class list, any 2024 book", () => {
  const spell = { _id: id("bookspell"), type: "spell", system: { level: 3, source: { rules: "2024", book: "FRHoF", page: "12" } },
    flags: { plutonium: { source: "FRHoF", hash: "fixture_frhof", spellClassNames: ["Cleric", "Druid"] } } };
  assert.equal(isImportedPhb2024Spell(spell, "cleric"), true);
  assert.equal(isImportedPhb2024Spell(spell, "wizard"), false);
});

function fixture({ book = "PHB 2024", code = "XPHB" } = {}) {
  const writes = [];
  const sub = { _id: id("worldsub"), name: "Fixture Oath", type: "subclass",
    system: { identifier: "fixture-oath", classIdentifier: "paladin", source: { rules: "2024", book }, advancement: [] },
    flags: { plutonium: { source: code } } };
  const bg = { _id: id("worldbg"), name: "Fixture Background", type: "background",
    system: { identifier: "fixture-bg", source: { rules: "2024", book }, advancement: [] }, flags: { plutonium: { source: code } } };
  const cls = { _id: id("paladin"), name: "Paladin", type: "class",
    system: { identifier: "paladin", levels: 3, source: { rules: "2024" }, spellcasting: { progression: "half" }, advancement: [] } };
  const actor = { _id: id("actor"), name: "Fixture", type: "character", flags: {},
    system: { abilities: {}, spells: {}, traits: { armorProf: { value: [] } } },
    items: [
      { ...structuredClone(cls), _id: id("ownedpal"), _stats: { compendiumSource: `Compendium.dnd5e.classes24.Item.${cls._id}` } },
      { ...structuredClone(sub), _id: id("ownedsub"), _stats: { compendiumSource: `Compendium.world.subs.Item.${sub._id}` } },
      { ...structuredClone(bg), _id: id("ownedbg"), _stats: { compendiumSource: `Compendium.world.bgs.Item.${bg._id}` } }] };
  const packs = { "dnd5e.classes24": [cls], "world.subs": [sub], "world.bgs": [bg] };
  const fs = { user: { role: 4 }, userId: id("gm"),
    async worldData() { return { packs: Object.keys(packs).map(p => ({ id: p, type: "Item", packageName: p.split(".")[0] })) }; },
    async doc(action, type, opts = {}) {
      if (action !== "get") { writes.push(action); throw new Error("write"); }
      if (type === "Actor") return [structuredClone(actor)];
      if (type === "Item" && packs[opts.pack]) return structuredClone(packs[opts.pack].filter(d => opts.index || !opts.query?._id || d._id === opts.query._id));
      return [];
    } };
  return { fs, writes };
}
const audit = async fs => JSON.parse((await handleTool(fs, { name: "validate_actor", arguments: { actor: id("actor") } })).content[0].text);

test("validate_actor accepts imported subclass and background sources identified by a 2024 book", async () => {
  const f = fixture();
  const report = await audit(f.fs);
  assert.ok(!report.diagnostics.some(d => ["subclass_source_unverified", "origin_source_unverified"].includes(d.code)),
    JSON.stringify(report.diagnostics));
  assert.deepEqual(report.verified_sources.subclasses, [`Compendium.world.subs.Item.${id("worldsub")}`]);
  assert.deepEqual(report.verified_sources.backgrounds, [`Compendium.world.bgs.Item.${id("worldbg")}`]);
  assert.deepEqual(f.writes, []);
});

test("without an identified 2024 book the same imports stay unverified with the precise reason", async () => {
  const f = fixture({ book: "Homebrew Notes", code: "" });
  const report = await audit(f.fs);
  const sub = report.diagnostics.find(d => d.code === "subclass_source_unverified");
  const bg = report.diagnostics.find(d => d.code === "origin_source_unverified");
  assert.match(sub?.detail || "", /no identified 2024 book/);
  assert.match(bg?.detail || "", /no identified 2024 book/);
});

test("validate_actor class lists include 2024 book spells declared for the class (installed journal is incomplete)", async () => {
  const writes = [];
  const cls = { _id: id("cleric"), name: "Cleric", type: "class", system: { identifier: "cleric", levels: 5, source: { rules: "2024" },
    spellcasting: { progression: "full" }, advancement: [
      { type: "ScaleValue", configuration: { identifier: "max-prepared", scale: { 1: { value: 4 } } } },
      { type: "ScaleValue", configuration: { identifier: "cantrips-known", scale: { 1: { value: 0 } } } }] } };
  const official = { _id: id("officialone"), name: "Official One", type: "spell", system: { identifier: "official-one", level: 1, source: { rules: "2024" } } };
  const imported = { _id: id("bookaura"), name: "Book Aura", type: "spell",
    system: { identifier: "book-aura", level: 3, source: { rules: "2024", book: "PHB 2024", page: "248" } },
    flags: { plutonium: { source: "XPHB", hash: "book%20aura_xphb", spellClassNames: ["Cleric", "Paladin"] } } };
  const packs = { "dnd5e.classes24": [cls], "dnd5e.spells24": [official], "world.sors": [imported] };
  const actor = { _id: id("actor2"), name: "Fixture", type: "character", flags: {}, system: { abilities: {}, spells: {}, traits: { armorProf: { value: [] } } },
    items: [{ ...structuredClone(cls), _id: id("ownedcleric"), _stats: { compendiumSource: `Compendium.dnd5e.classes24.Item.${cls._id}` } },
      { ...structuredClone(imported), _id: id("ownedaura"), system: { ...imported.system, sourceClass: "cleric", prepared: 1 },
        _stats: { compendiumSource: `Compendium.world.sors.Item.${imported._id}` } }] };
  const fs = { user: { role: 4 }, userId: id("gm"), world: { id: "fixture" },
    async worldData() { return { packs: [...Object.keys(packs).map(p => ({ id: p, type: "Item", packageName: p.startsWith("world") ? "world" : "dnd5e" })),
      { id: "dnd5e.content24", type: "JournalEntry", packageName: "dnd5e" }] }; },
    async doc(action, type, opts = {}) {
      if (action !== "get") { writes.push(action); throw new Error("write"); }
      if (type === "Actor") return [structuredClone(actor)];
      if (type === "JournalEntry") return [{ pages: ["cleric", "druid", "paladin", "warlock", "wizard"].map(identifier => ({ type: "spells",
        system: { type: "class", identifier, spells: [`Compendium.dnd5e.spells24.Item.${official._id}`] } })) }];
      if (type === "Item" && packs[opts.pack]) return structuredClone(packs[opts.pack].filter(d => opts.index || !opts.query?._id || d._id === opts.query._id));
      return [];
    } };
  const report = JSON.parse((await handleTool(fs, { name: "validate_actor", arguments: { actor: id("actor2") } })).content[0].text);
  assert.ok(!report.diagnostics.some(d => d.code === "spell_class_list_unconfirmed"), JSON.stringify(report.diagnostics));
  assert.ok(report.verified_sources.spells.includes(`Compendium.world.sors.Item.${imported._id}`));
  assert.deepEqual(writes, []);
});

test("strict 2024 fighting style choices accept a style imported from a 2024 book, not one without a book", async () => {
  const { plan } = await import("../src/advancement.mjs");
  const official = { _id: id("offdefense"), name: "Defense", type: "feat", system: { source: { rules: "2024" }, type: { value: "feat", subtype: "fightingStyle" }, prerequisites: {} } };
  const booked = { _id: id("bookduel"), name: "Dueling", type: "feat", system: { source: { rules: "2024", book: "PHB 2024" }, type: { value: "feat", subtype: "fightingStyle" }, prerequisites: {} },
    flags: { plutonium: { source: "XPHB" } } };
  const homebrew = { _id: id("homestyle"), name: "Home Style", type: "feat", system: { source: { rules: "2024", book: "" }, type: { value: "feat", subtype: "fightingStyle" }, prerequisites: {} } };
  const packs = { "dnd5e.feats24": [official], "world.dons": [booked, homebrew] };
  const fs = { async worldData() { return { packs: Object.keys(packs).map(p => ({ id: p, type: "Item", packageName: p.split(".")[0] })) }; },
    async doc(action, type, opts = {}) { return structuredClone((packs[opts.pack] || []).filter(d => opts.index || !opts.query?._id || d._id === opts.query._id)); } };
  const cls = { _id: id("fighterOwned"), name: "Fighter", type: "class", system: { identifier: "fighter", levels: 1, source: { rules: "2024" },
    advancement: [{ _id: id("styleChoice"), type: "ItemChoice", level: 1, configuration: { type: "feat", choices: { 1: { count: 1 } }, pool: [],
      allowDrops: true, restriction: { type: "feat", subtype: "fightingStyle" } } }] } };
  const actor = { _id: id("actorfs"), items: [cls], system: { abilities: {}, traits: {} } };
  const key = `${id("styleChoice")}@1`;
  const ok = await plan(fs, actor, cls, { fromLevel: 1, toLevel: 1, choices: { [key]: [`Compendium.world.dons.Item.${booked._id}`] }, isFirstClass: true });
  assert.deepEqual(ok.pending, []);
  await assert.rejects(plan(fs, actor, cls, { fromLevel: 1, toLevel: 1, choices: { [key]: [`Compendium.world.dons.Item.${homebrew._id}`] }, isFirstClass: true }), /not a distinct, eligible/);
});

test("an original import embedded on an actor is a book source; a copy of another item is not", async () => {
  const { verifiedSource2024 } = await import("../src/book-sources.mjs");
  const original = { _id: id("origtrait"), name: "Trait", type: "feat", system: { source: { rules: "2024", book: "PHB 2024" } },
    flags: { plutonium: { source: "XPHB" } }, _stats: { compendiumSource: null } };
  const copy = { ...structuredClone(original), _id: id("copytrait"), _stats: { compendiumSource: `Actor.${id("other")}.Item.${id("x")}` } };
  const fs = { async worldData() { return { packs: [] }; },
    async doc(action, type, opts = {}) { return opts.parentUuid === `Actor.${id("holder")}` ? structuredClone([original, copy]) : []; } };
  assert.equal((await verifiedSource2024(fs, `Actor.${id("holder")}.Item.${original._id}`)).ok, true);
  assert.match((await verifiedSource2024(fs, `Actor.${id("holder")}.Item.${copy._id}`)).reason, /copy/);
});

test("audit accepts an exact class imported from an identified 2024 book",async()=>{
  const f=fixture();
  const actor=(await f.fs.doc("get","Actor",{}))[0];
  const original=actor.items.find(i=>i.type==="class");
  const imported={...structuredClone(original),_id:id("bookclass"),system:{...original.system,source:{rules:"2024",book:"PHB 2024"}},flags:{plutonium:{source:"XPHB"}}};
  delete imported._stats;
  const pack="world.importedclasses";
  const source=`Compendium.${pack}.Item.${imported._id}`;
  original._stats.compendiumSource=source;
  const world=f.fs.worldData.bind(f.fs),doc=f.fs.doc.bind(f.fs);
  f.fs.worldData=async()=>({packs:[...(await world()).packs,{id:pack,type:"Item",packageName:"world"}]});
  f.fs.doc=async(action,type,opts={})=>{
    if(action==="get"&&type==="Actor")return [structuredClone(actor)];
    if(action==="get"&&type==="Item"&&opts.pack===pack)return [structuredClone(imported)];
    return doc(action,type,opts);
  };
  const report=await audit(f.fs);
  assert.ok(report.verified_sources.classes.includes(source),JSON.stringify(report.diagnostics));
  assert.deepEqual(f.writes,[]);
});
