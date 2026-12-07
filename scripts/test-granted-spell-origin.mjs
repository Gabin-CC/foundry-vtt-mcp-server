import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, plan, grantingClassIdentifier, normalizeLegacySpellPreparation } from "../src/advancement.mjs";

// Fictitious fixtures only: no real book, world, player or character data.
const id = name => (name + "0000000000000000").slice(0, 16);
const uuid = name => `Compendium.test.fixtures.Item.${id(name)}`;
const spell = (name, system = {}) => ({ _id: id(name), name, type: "spell", system: { level: 1, ...system } });

function fakeFs(sources, { reverse = false, updates = [] } = {}) {
  const created = [];
  let n = 0;
  const fs = {
    async worldData() { return { packs: [{ id: "test.fixtures", type: "Item", packageName: "world" }] }; },
    async doc(action, type, opts = {}) {
      if (action === "get" && type === "Item" && opts.pack === "test.fixtures")
        return sources.filter(s => !opts.query?._id || s._id === opts.query._id).map(s => structuredClone(s));
      if (action === "create") {
        const out = opts.data.map(d => ({ ...structuredClone(d), _id: id(`made${n++}`) }));
        created.push(...out);
        return reverse ? [...out].reverse() : out;
      }
      if (action === "update") { updates.push(...(opts.updates || [])); return []; }
      return [];
    }
  };
  return { fs, created };
}

const actor = items => ({ _id: id("actor"), name: "Fixture", type: "character", system: { abilities: {}, traits: {} }, items });

test("spells granted by a subclass advancement record the owning class identifier", async () => {
  const granted = spell("radiance", { method: "spell", prepared: 0 });
  const sub = { _id: id("subOwned"), name: "Fixture Domain", type: "subclass",
    system: { identifier: "fixture-domain", classIdentifier: "cleric",
      advancement: [{ _id: id("domainGrant"), type: "ItemGrant", level: 3,
        configuration: { items: [{ uuid: uuid("radiance") }], spell: { method: "spell", prepared: 2 } } }] } };
  const { fs, created } = fakeFs([granted]);
  const a = actor([sub]);
  const p = await plan(fs, a, sub, { fromLevel: 3, toLevel: 3, choices: {}, isFirstClass: true });
  await apply(fs, a, sub._id, p.steps, { isFirstClass: true });
  const made = created.find(d => d.name === "radiance");
  assert.equal(made.system.sourceItem, "class:cleric");
  assert.equal(made.system.sourceClass, undefined);
  assert.equal(made.system.prepared, 2);
  assert.equal(made.flags.dnd5e.advancementOrigin, `${sub._id}.${id("domainGrant")}`);
});

test("spells granted by a feat keep no invented class and get a casting method from legacy data", async () => {
  const legacy = spell("handy", { level: 0, preparation: { mode: "always", prepared: false } });
  const feat = { _id: id("featOwned"), name: "Fixture Initiate", type: "feat",
    system: { advancement: [{ _id: id("featChoice"), type: "ItemChoice", level: 0,
      configuration: { type: "spell", choices: { 0: { count: 1 } }, pool: [],
        restriction: { level: "0" }, spell: { ability: ["int", "wis", "cha"], method: "", prepared: 0 } } }] } };
  const { fs, created } = fakeFs([legacy]);
  const a = actor([feat]);
  const key = id("featChoice");
  const p = await plan(fs, a, feat, { fromLevel: 0, toLevel: 1, choices: { [key]: [uuid("handy")], [`${key}:ability`]: "wis" }, isFirstClass: true });
  await apply(fs, a, feat._id, p.steps, { isFirstClass: true });
  const made = created.find(d => d.name === "handy");
  assert.equal(made.system.sourceClass ?? "", "");
  assert.equal(made.system.sourceItem ?? "", "");
  assert.equal(made.system.method, "spell", "a legacy preparation.mode must not leave an empty method");
  assert.equal(made.system.preparation, undefined);
  assert.equal(made.system.ability, "wis");
  assert.equal(made.flags.dnd5e.advancementOrigin, `${feat._id}.${key}`);
});

test("an unchosen spellcasting ability among several options is reported, not silently assumed", async () => {
  const cantrip = spell("sparkle", { level: 0, method: "spell" });
  const feat = { _id: id("featTwo"), name: "Fixture Initiate", type: "feat",
    system: { advancement: [{ _id: id("featChoiceTwo"), type: "ItemChoice", level: 0,
      configuration: { type: "spell", choices: { 0: { count: 1 } }, pool: [],
        restriction: { level: "0" }, spell: { ability: ["int", "wis", "cha"], method: "", prepared: 0 } } }] } };
  const { fs } = fakeFs([cantrip]);
  const p = await plan(fs, actor([feat]), feat, { fromLevel: 0, toLevel: 1, choices: { [id("featChoiceTwo")]: [uuid("sparkle")] }, isFirstClass: true });
  assert.ok(p.warnings.some(w => String(w).includes(`${id("featChoiceTwo")}:ability`)));
});

test("helpers: class ownership and legacy preparation mapping", () => {
  assert.equal(grantingClassIdentifier({ type: "class", system: { identifier: "Wizard" } }), "wizard");
  assert.equal(grantingClassIdentifier({ type: "subclass", system: { classIdentifier: "druid" } }), "druid");
  assert.equal(grantingClassIdentifier({ type: "feat", system: { identifier: "x" } }), null);
  assert.deepEqual(normalizeLegacySpellPreparation({ system: { preparation: { mode: "pact" } } }).system, { method: "pact", prepared: 0 });
  assert.deepEqual(normalizeLegacySpellPreparation({ system: { method: "innate", prepared: 1 } }).system, { method: "innate", prepared: 1 });
});

test("a class feature granting a spell attributes it to the root class; a general feat does not", async () => {
  const smite = spell("smiting", { method: "spell", prepared: 0 });
  const boon = spell("boonspell", { method: "spell", prepared: 0 });
  const feature = { _id: id("featureSrc"), name: "Fixture Smite Feature", type: "feat",
    system: { type: { value: "class" }, advancement: [{ _id: id("featureGrant"), type: "ItemGrant", level: 0,
      configuration: { items: [{ uuid: uuid("smiting") }], spell: { method: "spell", prepared: 2 } } }] } };
  const general = { _id: id("generalSrc"), name: "Fixture General Feat", type: "feat",
    system: { type: { value: "feat", subtype: "general" }, advancement: [{ _id: id("generalGrant"), type: "ItemGrant", level: 0,
      configuration: { items: [{ uuid: uuid("boonspell") }], spell: { method: "spell", prepared: 2 } } }] } };
  const cls = { _id: id("classOwned"), name: "Fixture Class", type: "class",
    system: { identifier: "paladin", levels: 2, advancement: [
      { _id: id("classGrantF"), type: "ItemGrant", level: 2, configuration: { items: [{ uuid: uuid("featureSrc") }, { uuid: uuid("generalSrc") }] } }] } };
  const { fs, created } = fakeFs([smite, boon, feature, general]);
  const a = actor([cls]);
  const p = await plan(fs, a, cls, { fromLevel: 2, toLevel: 2, choices: {}, isFirstClass: true });
  await apply(fs, a, cls._id, p.steps, { isFirstClass: true });
  assert.equal(created.find(d => d.name === "smiting").system.sourceItem, "class:paladin");
  assert.equal(created.find(d => d.name === "boonspell").system.sourceItem ?? "", "");
  assert.ok(created.every(d => d.system.sourceClass === undefined));
});

test("value.added pairs each created item with its own source even if Foundry reorders created documents", async () => {
  const a1 = spell("first", { method: "spell" }), a2 = spell("second", { method: "spell" }), a3 = spell("third", { method: "spell" });
  const sub = { _id: id("subOrder"), name: "Fixture Circle", type: "subclass",
    system: { identifier: "fixture-circle", classIdentifier: "druid",
      advancement: [{ _id: id("orderGrant"), type: "ItemGrant", level: 3,
        configuration: { items: ["first", "second", "third"].map(n => ({ uuid: uuid(n) })), spell: { method: "spell", prepared: 2 } } }] } };
  const updates = [];
  const { fs, created } = fakeFs([a1, a2, a3], { reverse: true, updates });
  const a = actor([sub]);
  const p = await plan(fs, a, sub, { fromLevel: 3, toLevel: 3, choices: {}, isFirstClass: true });
  await apply(fs, a, sub._id, p.steps, { isFirstClass: true });
  const added = updates.map(u => Object.entries(u).find(([k]) => k.includes(id("orderGrant")))?.[1]).find(Boolean);
  const map = added?.added || added;
  assert.ok(map, JSON.stringify(updates));
  for (const d of created) assert.equal(map[d._id], d._stats.compendiumSource, `${d.name} must map to its own source`);
});
