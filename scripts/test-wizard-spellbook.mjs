import assert from "node:assert/strict";
import { test } from "node:test";
import { planSelectedClassSpells } from "../src/spells.mjs";

// Fictitious fixtures: generic spell names, no book text.
const uuid = n => `Compendium.dnd5e.spells24.Item.${(`wz${n}` + "0000000000000000").slice(0, 16)}`;
const spells = [
  ...Array.from({ length: 10 }, (_, i) => [`one${i}`, 1]),
  ...Array.from({ length: 4 }, (_, i) => [`two${i}`, 2])
].map(([n, level]) => ({ _id: uuid(n).split(".").at(-1), type: "spell", name: `Fixture ${n}`,
  system: { identifier: `fixture-${n}`, level, method: "spell", source: { rules: "2024" } } }));
const U = n => uuid(n);
const wizard = { type: "class", name: "Wizard", system: { identifier: "wizard", source: { rules: "2024" }, levels: 3,
  spellcasting: { progression: "full" }, advancement: [
    { type: "ScaleValue", configuration: { identifier: "max-prepared", scale: { 1: { value: 2 } } } },
    { type: "ScaleValue", configuration: { identifier: "cantrips-known", scale: { 1: { value: 0 } } } }] } };
const session = {
  async worldData() { return { packs: [{ id: "dnd5e.spells24", type: "Item", packageName: "dnd5e" },
    { id: "dnd5e.content24", type: "JournalEntry", packageName: "dnd5e" }] }; },
  async doc(action, type, opts = {}) {
    if (action !== "get") throw new Error("unexpected write");
    if (type === "JournalEntry") return [{ pages: ["wizard", "cleric"].map(identifier => ({ type: "spells",
      system: { identifier, type: "class", spells: spells.map(s => `Compendium.dnd5e.spells24.Item.${s._id}`) } })) }];
    if (type === "Item" && opts.pack === "dnd5e.spells24")
      return structuredClone(opts.index ? spells : spells.filter(s => s._id === opts.query?._id));
    return [];
  }
};

test("a 2024 Wizard build asks for the learned spellbook entries beyond prepared spells", async () => {
  const missing = await planSelectedClassSpells(session, { items: [] }, wizard, 3, { "spells:prepared": [U("one0"), U("two0")] });
  const ask = missing.pending.find(p => p.id === "spells:spellbook");
  assert.ok(ask, "Wizard spellbook entries must be requested");
  assert.equal(ask.nombre, 8, "6 at level 1 + 2 per later level, minus the 2 prepared spells");
  const plan = await planSelectedClassSpells(session, { items: [] }, wizard, 3, { "spells:prepared": [U("one0"), U("two0")],
    "spells:spellbook": [1, 2, 3, 4, 5, 6, 7].map(i => U(`one${i}`)).concat(U("two1")) });
  assert.deepEqual(plan.pending, []);
  assert.equal(plan.step.leveled.length, 10);
  assert.equal(plan.step.prepared.size, 2);
});

test("a Wizard spellbook cannot hold more high-level spells than level-up learning allows", async () => {
  await assert.rejects(planSelectedClassSpells(session, { items: [] }, wizard, 3, { "spells:prepared": [U("one0"), U("two0")],
    "spells:spellbook": [1, 2, 3, 4, 5, 6].map(i => U(`one${i}`)).concat(U("two1"), U("two2")) }), /level 2\+/);
});

test("spells:spellbook is refused for other classes", async () => {
  const cleric = structuredClone(wizard); cleric.system.identifier = "cleric"; cleric.name = "Cleric";
  await assert.rejects(planSelectedClassSpells(session, { items: [] }, cleric, 3,
    { "spells:prepared": [U("one0"), U("one1")], "spells:spellbook": [U("one2")] }), /only to Wizard/);
});
