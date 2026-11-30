import assert from "node:assert/strict";
import { test } from "node:test";
import { eligible2024ClassSpells, isImportedPhb2024Spell,
  verifyExactSpellSource } from "../src/imported-2024-spells.mjs";
import { planSelectedClassSpells } from "../src/spells.mjs";
import { planMulticlassSpells } from "../src/actor-multiclass-spells.mjs";

const OFFICIAL = "Compendium.dnd5e.spells24.Item.officialBless001";
const AURA = "Compendium.world.sors.Item.importedAura2024";
const DEC0Y = "Compendium.world.sors.Item.importedDecoy202";
const classDoc = { type: "class", name: "Cleric", system: { identifier: "cleric",
  source: { rules: "2024" }, levels: 5, spellcasting: { progression: "full" },
  advancement: [ { type: "ScaleValue", configuration: { identifier: "max-prepared",
    scale: { 5: { value: 1 } } } }, { type: "ScaleValue",
    configuration: { identifier: "cantrips-known", scale: { 5: { value: 0 } } } } ] } };
const spell = (uuid, identifier, level, rules = "2024", flags = {}) => ({
  _id: uuid.split(".").at(-1), type: "spell", name: identifier, flags,
  system: { identifier, level, source: { rules, book: "PHB 2024", page: "244" }, method: "spell" }
});

function fixture() {
  const aura = spell(AURA, "aura-of-vitality", 3, "2024", {
    plutonium: { source: "XPHB", hash: "aura%20of%20vitality_xphb",
      spellClassNames: ["Cleric", "Druid", "Paladin"] }
  });
  const official = spell(OFFICIAL, "bless", 1);
  const decoy = spell(DEC0Y, "aura-of-vitality", 3, "2014", {
    plutonium: { source: "PHB", hash: "aura%20of%20vitality_phb",
      spellClassNames: ["Cleric"] }
  });
  const entries = {
    "world.sors": [aura, decoy],
    "dnd5e.spells24": [official]
  };
  const writes = [];
  const session = {
    async worldData() { return { packs: [
      { id: "dnd5e.spells24", type: "Item", packageName: "dnd5e" },
      { id: "world.sors", type: "Item", packageName: "world" },
      { id: "dnd5e.spell-lists", type: "JournalEntry", packageName: "dnd5e" }
    ] }; },
    async doc(action, type, opts = {}) {
      if (action !== "get") { writes.push({ action, type }); throw new Error("unexpected write"); }
      if (type === "Setting") return [];
      if (type === "JournalEntry") return [{ pages: [{ type: "spells",
        system: { identifier: "cleric", type: "class", spells: [OFFICIAL] } }] }];
      if (type === "Item" && opts.pack) {
        const docs = entries[opts.pack] || [];
        return structuredClone(opts.index ? docs : docs.filter(x => x._id === opts.query?._id));
      }
      return [];
    }
  };
  return { session, aura, official, decoy, entries, writes };
}

test("2024 Aura of Vitality from exact XPHB world pack is an eligible but uncertified PHB candidate", async () => {
  const f = fixture();
  const eligible = await eligible2024ClassSpells(f.session, "cleric");
  assert.ok(eligible.official.has(OFFICIAL));
  assert.ok(eligible.imported.has(AURA));
  assert.ok(eligible.allowed.has(AURA));
  assert.ok(!eligible.allowed.has(DEC0Y));
  assert.equal(isImportedPhb2024Spell(f.aura, "Cleric"), true);
  assert.equal(isImportedPhb2024Spell(f.aura, "Wizard"), false);
  assert.equal(verifyExactSpellSource(AURA, { ...f.aura, __pack: "world.sors" }, eligible, "cleric"), true);
  assert.equal(verifyExactSpellSource(AURA, { ...f.aura, __pack: "dnd5e.spells24" }, eligible, "cleric"), false);
  assert.deepEqual(f.writes, []);
});

test("selected Cleric 5 spell accepts the 2024 XPHB world Aura with a provenance warning", async () => {
  const f = fixture();
  const plan = await planSelectedClassSpells(f.session, { items: [] }, classDoc, 5,
    { "spells:prepared": [AURA] });
  assert.deepEqual(plan.pending, []);
  assert.equal(plan.step.leveled[0].uuid, AURA);
  assert.equal(plan.warnings.length, 1);
  assert.match(plan.warnings[0], /world|monde|XPHB/i);
  assert.deepEqual(f.writes, []);
});

test("official 2024 spell selections still work without warnings", async () => {
  const f = fixture();
  const plan = await planSelectedClassSpells(f.session, { items: [] }, classDoc, 5,
    { "spells:prepared": [OFFICIAL] });
  assert.deepEqual(plan.pending, []);
  assert.deepEqual(plan.warnings, []);
  assert.deepEqual(f.writes, []);
});

test("the multiclass spell planner uses the same class-scoped 2024 world evidence", async () => {
  const f = fixture();
  const actor = { type: "character", system: { spells: {} }, items: [
    { ...classDoc, _id: "existingCleric01" }
  ] };
  const plan = await planMulticlassSpells(f.session, actor, classDoc, 5,
    { "spells:prepared": [AURA] });
  assert.deepEqual(plan.pending, []);
  assert.equal(plan.step.leveled[0].uuid, AURA);
  assert.equal(plan.warnings.length, 1);
  assert.deepEqual(f.writes, []);
});

test("edition, book, class, page and Plutonium data must agree", async () => {
  const f = fixture();
  const muts = [
    { ...f.aura, system: { ...f.aura.system, source: { rules: "2014", book: "PHB 2024", page: "244" } } },
    { ...f.aura, system: { ...f.aura.system, source: { rules: "2024", book: "PHB", page: "244" } } },
    { ...f.aura, system: { ...f.aura.system, source: { rules: "2024", book: "PHB 2024", page: "?" } } },
    { ...f.aura, flags: { plutonium: { ...f.aura.flags.plutonium, source: "PHB" } } },
    { ...f.aura, flags: { plutonium: { ...f.aura.flags.plutonium, spellClassNames: ["Wizard"] } } },
    { ...f.aura, flags: { plutonium: { ...f.aura.flags.plutonium, hash: "aura_phb" } } }
  ];
  for (const bad of muts) assert.equal(isImportedPhb2024Spell(bad, "cleric"), false);
  const allowed = await eligible2024ClassSpells(f.session, "cleric");
  const forged = { ...f.aura, __pack: "world.sors",
    flags: { plutonium: { ...f.aura.flags.plutonium, hash: "other_xphb" } } };
  assert.equal(verifyExactSpellSource(AURA, forged, allowed, "cleric"), false);
});

test("same-ID other-pack fallback, missing official list and per-session caches fail closed", async () => {
  const f = fixture();
  const original = f.session.doc.bind(f.session);
  f.session.doc = async (action, type, opts) => {
    if (type === "Item" && opts.pack === "world.sors" && !opts.index)
      return type === "Item" ? [f.aura] : [];
    return original(action, type, opts);
  };
  // The actual Foundry source may be unavailable even while an index entry
  // exists. A mismatched __pack must never become verified via same-ID fallback.
  const eligible = await eligible2024ClassSpells(f.session, "cleric");
  assert.equal(verifyExactSpellSource(AURA, { ...f.aura, __pack: "dnd5e.spells24" }, eligible, "cleric"), false);
  const noOfficial = fixture();
  noOfficial.session.doc = async (action, type, opts) => {
    if (type === "JournalEntry") return [];
    return fixture().session.doc(action, type, opts);
  };
  await assert.rejects(eligible2024ClassSpells(noOfficial.session, "cleric"), /no installed official/);
  assert.ok((await eligible2024ClassSpells(f.session, "cleric")).allowed.has(AURA),
    "another session must not poison this world's source index");
});
