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

test("species traits imported as items are granted from where they already exist, never from a copy", async () => {
  const feature = (actor, itemId, hash, source) => ({ _id: itemId, name: "Trait", type: "feat",
    flags: { plutonium: { page: "raceFeature", hash } }, _stats: { compendiumSource: source ?? `Actor.${actor}.Item.${itemId}` } });
  const actors = [
    { _id: "originalActor000", items: [feature("originalActor000", "healHands0000000", "healing%20hands_fixture%20folk_xphb_xphb", null),
      feature("originalActor000", "otherRace0000000", "healing%20hands_other_xphb_xphb", null)] },
    { _id: "copyActor0000000", items: [feature("copyActor0000000", "copiedTrait00000", "glow%20burst_fixture%20folk_xphb_xphb",
      "Actor.originalActor000.Item.someOther000000")] }
  ];
  const session = { ...fs, async doc(action, type, opts = {}) {
    if (type === "Actor") return structuredClone(actors);
    return fs.doc(action, type, opts);
  } };
  const r = raw(); r.flags.plutonium.hash = "fixture%20folk_xphb";
  const doc = await synthesize(session, r, structuredClone(r));
  const traits = Object.values(doc.system.advancement).find(a => a.title === "Species Traits");
  assert.deepEqual(traits?.configuration.items.map(i => i.uuid), ["Actor.originalActor000.Item.healHands0000000"]);
});
