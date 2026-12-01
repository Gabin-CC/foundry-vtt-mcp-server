import assert from "node:assert/strict";
import { test } from "node:test";
import { synthesize } from "../src/synth.mjs";

// Fictitious species text in the 5etools format; no book content.
const fs = {
  async worldData() { return { packs: [{ id: "dnd5e.spells24", type: "Item", packageName: "dnd5e" }] }; },
  async doc(action, type, opts = {}) {
    if (opts.pack === "dnd5e.spells24") return [{ _id: "fixtureGlow00000", name: "Glow", type: "spell" }];
    return [];
  }
};
const raw = () => ({ _id: "fixtureSpecies00", name: "Fixture Folk", type: "race", flags: { plutonium: { source: "XPHB", page: "race" } },
  system: { advancement: { size1: { _id: "size1", type: "Size", configuration: { sizes: ["med"] }, value: {} } },
    description: { value: "<p><b>Hardy.</b> You have @variantrule[Resistance|XPHB] to Necrotic damage and Radiant damage.</p>" +
      "<p><b>Glow Bearer.</b> You know the @spell[Glow|XPHB] cantrip. Charisma is your spellcasting ability for it.</p>" +
      "<p><b>Odd Trick.</b> As a Magic action, something unstructured happens.</p>" } } });

test("a Plutonium species gains its stated resistances and known cantrip, keeping its existing size advancement", async () => {
  const doc = await synthesize(fs, raw(), raw());
  const adv = Object.values(doc.system.advancement);
  assert.ok(adv.some(a => a.type === "Size"), "existing size choice is kept");
  const resist = adv.find(a => a.type === "Trait");
  assert.deepEqual(resist?.configuration.grants.sort(), ["dr:necrotic", "dr:radiant"]);
  const glow = adv.find(a => a.type === "ItemGrant");
  assert.deepEqual(glow?.configuration.items.map(i => i.uuid), ["Compendium.dnd5e.spells24.Item.fixtureGlow00000"]);
  assert.deepEqual(glow.configuration.spell.ability, ["cha"]);
  assert.equal(adv.length, 3, "unstructured prose is not turned into guessed mechanics");
});
