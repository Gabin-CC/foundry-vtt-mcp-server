import assert from "node:assert/strict";
import { test } from "node:test";
import { spellClassIdentifier, setSpellClass } from "../src/spell-class.mjs";
import { classCantripsNeeded, classSpellList } from "../src/spells.mjs";
import { certificationFacts } from "../src/character-certification.mjs";
import { recordedMigrationInventory } from "../src/choice-recovery-2024.mjs";

// Fictitious fixtures only: no book text, world, player or character data.
const id = name => (name + "0000000000000000").slice(0, 16);
const spell = (key, system = {}, flags = {}) => ({ _id: id(key), name: key, type: "spell", flags,
  system: { identifier: key, level: 1, ...system } });
const druid = { _id: id("druidClass"), name: "Druid", type: "class",
  system: { identifier: "druid", levels: 3, advancement: [
    { type: "ScaleValue", configuration: { identifier: "cantrips-known", scale: { 1: { value: 2 } } } }] } };
const circle = { _id: id("circleSub"), name: "Fixture Circle", type: "subclass",
  system: { identifier: "fixture-circle", classIdentifier: "druid" } };
// A class feature (feat type "class") granted by the Druid's own advancement.
const order = { _id: id("orderFeature"), name: "Fixture Order", type: "feat",
  flags: { dnd5e: { advancementOrigin: `${druid._id}.${id("orderChoice")}`, advancementRoot: `${druid._id}.${id("orderChoice")}` } },
  system: { identifier: "fixture-order", type: { value: "class" } } };
const general = { _id: id("generalFeat"), name: "Fixture Initiate", type: "feat",
  flags: { dnd5e: { advancementOrigin: `${druid._id}.${id("asi")}` } },
  system: { identifier: "fixture-initiate", type: { value: "feat", subtype: "origin" } } };
const species = { _id: id("speciesItem"), name: "Fixture Folk", type: "race", system: { identifier: "fixture-folk" } };
const items = [druid, circle, order, general, species];

test("legacy sourceClass and dnd5e 6.1 sourceItem give the same class identifier", () => {
  assert.equal(spellClassIdentifier(spell("a", { sourceClass: "druid" })), "druid");
  assert.equal(spellClassIdentifier(spell("b", { sourceItem: "class:druid" })), "druid");
  assert.equal(spellClassIdentifier(spell("c", { sourceItem: "class:druid" }), items), "druid");
  // A class spell keeps its class even when that class is not on the actor (orphan detection needs it).
  assert.equal(spellClassIdentifier(spell("d", { sourceItem: "class:wizard" }), items), "wizard");
  assert.equal(spellClassIdentifier(spell("e", { sourceItem: "class:Druid" })), "Druid", "casing is left to the caller");
  for (const system of [{}, { sourceClass: "" }, { sourceClass: "  " }, { sourceItem: "" }, { sourceItem: "class:" },
    { sourceClass: null, sourceItem: null }])
    assert.equal(spellClassIdentifier(spell("none", system), items), "", JSON.stringify(system));
  assert.equal(spellClassIdentifier(spell("f", { sourceClass: "  ", sourceItem: "class:druid" })), "druid",
    "a blank legacy field does not hide sourceItem");
  assert.equal(spellClassIdentifier(null), "");
});

test("a non-empty legacy sourceClass wins over sourceItem, as in the dnd5e client migration", () => {
  // dnd5e SpellData.#migrateSourceItem: sourceItem = `class:${sourceClass}` whenever sourceClass is set.
  assert.equal(spellClassIdentifier(spell("both", { sourceClass: "druid", sourceItem: "class:wizard" }), items), "druid");
});

test("subclass and class-feature grants resolve through the actor's items; other grants have no class", () => {
  const sub = spell("sub", { sourceItem: "subclass:fixture-circle", prepared: 2 });
  assert.equal(spellClassIdentifier(sub, items), "druid");
  assert.equal(spellClassIdentifier(sub), "", "without the actor's items a subclass grant cannot be resolved");
  assert.equal(spellClassIdentifier(sub, [druid]), "", "the subclass must be on the actor");
  assert.equal(spellClassIdentifier(spell("feature", { sourceItem: "feat:fixture-order" }), items), "druid");
  const viaOrigin = { ...order, flags: { dnd5e: { advancementOrigin: `${circle._id}.${id("grant")}` } } };
  assert.equal(spellClassIdentifier(spell("feature2", { sourceItem: "feat:fixture-order" }), [druid, circle, viaOrigin]), "druid",
    "a class feature rooted in a subclass belongs to the subclass's class");
  assert.equal(spellClassIdentifier(spell("initiate", { sourceItem: "feat:fixture-initiate" }), items), "",
    "a general feat taken at a class level does not make its spells class spells");
  assert.equal(spellClassIdentifier(spell("folk", { sourceItem: "race:fixture-folk" }), items), "");
  assert.equal(spellClassIdentifier(spell("bg", { sourceItem: "background:missing" }), items), "");
  assert.equal(spellClassIdentifier(spell("untyped", { sourceItem: "druid" }), items), "druid",
    "an untyped identifier names any owned item, like dnd5e's identifiedItems");
  const cached = spell("cast", { sourceItem: "feat:fixture-order" },
    { dnd5e: { cachedFor: `.Item.${order._id}.Activity.${id("cast")}` } });
  assert.equal(spellClassIdentifier(cached, items), "", "a Cast activity's cached spell belongs to its feature");
});

test("setSpellClass records the dnd5e 6.1 shape only, and never an identifier dnd5e would reject", () => {
  const system = { level: 1, sourceClass: "wizard" };
  assert.equal(setSpellClass(system, "druid"), system);
  assert.deepEqual(system, { level: 1, sourceItem: "class:druid" });
  assert.equal(spellClassIdentifier({ system }), "druid");
  for (const bad of ["", "  ", undefined, null, "two words", "class:druid", "druid!"]) {
    const untouched = { sourceClass: "wizard" };
    setSpellClass(untouched, bad);
    assert.deepEqual(untouched, { sourceClass: "wizard" }, String(bad));
  }
});

test("class cantrip counts include sourceItem cantrips and their subclass/feature grants", () => {
  const bonus = { _id: id("bonusFeature"), type: "feat", name: "Bonus", system: { identifier: "bonus" },
    effects: [{ changes: [{ key: "system.scale.druid.cantrips-known.value", type: "add", value: "1" }] }] };
  const granted = { dnd5e: { advancementOrigin: `${order._id}.${id("grant")}` } };
  const actor = { items: [...items, bonus,
    spell("legacy", { level: 0, sourceClass: "druid" }),
    spell("modern", { level: 0, sourceItem: "class:druid" }),
    // Granted by the class feature through its own ItemChoice (dnd5e 6.1 records the feature):
    // it fills the effect bonus instead of an ordinary pick.
    spell("featureCantrip", { level: 0, sourceItem: "feat:fixture-order" }, granted),
    spell("other", { level: 0, sourceItem: "class:wizard" }),
    spell("speciesCantrip", { level: 0, sourceItem: "race:fixture-folk" })] };
  // Reading sourceClass alone saw only the legacy cantrip and asked for two more picks.
  assert.deepEqual(classCantripsNeeded(actor, druid, "druid", 3), { max: 3, chosen: 2, need: 0 });
  actor.items = actor.items.filter(i => i._id !== id("modern"));
  assert.deepEqual(classCantripsNeeded(actor, druid, "druid", 3), { max: 3, chosen: 1, need: 1 });
});

test("compendium index entries recorded with either field join the class list", async () => {
  const entries = [
    { _id: id("legacyIdx"), name: "Legacy Leaf", type: "spell", system: { level: 1, identifier: "legacy-leaf", sourceClass: "druid" } },
    { _id: id("modernIdx"), name: "Modern Moss", type: "spell", system: { level: 1, identifier: "modern-moss", sourceItem: "class:druid" } },
    { _id: id("otherIdx"), name: "Other Orb", type: "spell", system: { level: 1, identifier: "other-orb", sourceItem: "class:wizard" } },
    { _id: id("subIdx"), name: "Sub Spore", type: "spell", system: { level: 1, identifier: "sub-spore", sourceItem: "subclass:fixture-circle" } }];
  const get = (doc, path) => path.split(".").reduce((v, k) => v?.[k], doc);
  const fs = {
    async worldData() { return { packs: [{ id: "world.fixturespells", type: "Item", packageName: "world" }] }; },
    async doc(action, type, opts = {}) {
      if (action !== "get" || type !== "Item" || opts.pack !== "world.fixturespells") return [];
      // Like Foundry, an index returns only the requested fields.
      return entries.map(e => {
        const out = {};
        for (const path of opts.indexFields || []) {
          const value = get(e, path);
          if (value === undefined) continue;
          const keys = path.split(".");
          keys.slice(0, -1).reduce((o, k) => (o[k] ??= {}), out)[keys.at(-1)] = value;
        }
        return out;
      });
    }
  };
  const list = await classSpellList(fs, { system: { identifier: "druid", source: { rules: "2014" } } });
  assert.deepEqual(list.map(s => s.name_en).sort(), ["Legacy Leaf", "Modern Moss"]);
});

test("certification facts and the migration inventory report one class for both shapes", () => {
  const actor = { _id: id("actor"), name: "Fixture", type: "character",
    system: { abilities: {}, attributes: {}, details: {} },
    items: [druid, circle,
      spell("legacy", { sourceClass: "druid", prepared: 1 }),
      spell("modern", { sourceItem: "class:druid", prepared: 1 }),
      spell("subgrant", { sourceItem: "subclass:fixture-circle", prepared: 2 }),
      spell("loose", { prepared: 0 })] };
  const facts = certificationFacts(actor).spells.map(s => [s.identifier, s.class]);
  assert.deepEqual(facts.sort(), [["legacy", "druid"], ["loose", null], ["modern", "druid"], ["subgrant", "druid"]]);
  const inventory = recordedMigrationInventory(actor).spells.map(s => [s.identifier, s.class]);
  assert.deepEqual(inventory.sort(), facts.sort());
});
