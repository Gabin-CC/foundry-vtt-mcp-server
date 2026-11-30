import assert from "node:assert/strict";
import { test } from "node:test";
import { eligible2024ClassSpells, isImportedPhb2024Spell,
  verifyExactSpellSource } from "../src/imported-2024-spells.mjs";
import { planSelectedClassSpells } from "../src/spells.mjs";
import { planMulticlassSpells } from "../src/actor-multiclass-spells.mjs";
import { plan as advancementPlan } from "../src/advancement.mjs";
import { spellLists } from "../src/advancement.mjs";
import { eligible2024AdvancementSpells } from "../src/imported-2024-spells.mjs";

const OFFICIAL = "Compendium.dnd5e.spells24.Item.officialBless001";
const ARCANUM = "Compendium.dnd5e.spells24.Item.officialArcanum6";
const AURA = "Compendium.world.sors.Item.importedAura2024";
const DEC0Y = "Compendium.world.sors.Item.importedDecoy202";
const INVOCATION = "Compendium.dnd5e.classes24.Item.phbinvAgonizingB";
const OLD_INVOCATION = "Compendium.dnd5e.classfeatures.Item.2fyuw7MiCnocDeAU";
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
  const arcanum = spell(ARCANUM, "circle-of-death", 6);
  const decoy = spell(DEC0Y, "aura-of-vitality", 3, "2014", {
    plutonium: { source: "PHB", hash: "aura%20of%20vitality_phb",
      spellClassNames: ["Cleric"] }
  });
  const entries = {
    "world.sors": [aura, decoy],
    "dnd5e.spells24": [official, arcanum],
    "dnd5e.classes24": [{ _id: INVOCATION.split(".").at(-1), type: "feat", name: "Agonizing Blast",
      system: { source: { rules: "2024" }, type: { value: "class", subtype: "eldritchInvocation" },
        prerequisites: { level: 1, repeatable: false } } }],
    "dnd5e.classfeatures": [{ _id: OLD_INVOCATION.split(".").at(-1), type: "feat", name: "Agonizing Blast",
      system: { source: { rules: "2014" }, type: { value: "class", subtype: "eldritchInvocation" } } }]
  };
  const writes = [];
  const session = {
    async worldData() { return { packs: [
      { id: "dnd5e.spells24", type: "Item", packageName: "dnd5e" },
      { id: "dnd5e.classes24", type: "Item", packageName: "dnd5e" },
      { id: "dnd5e.classfeatures", type: "Item", packageName: "dnd5e" },
      { id: "world.sors", type: "Item", packageName: "world" },
      { id: "dnd5e.spell-lists", type: "JournalEntry", packageName: "dnd5e" }
    ] }; },
    async doc(action, type, opts = {}) {
      if (action !== "get") { writes.push({ action, type }); throw new Error("unexpected write"); }
      if (type === "Setting") return [];
      if (type === "JournalEntry") return [{ pages: [{ type: "spells",
        system: { identifier: "cleric", type: "class", spells: [OFFICIAL] } },
      { type: "spells", system: { identifier: "warlock", type: "class", spells: [ARCANUM] } }] }];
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

test("the 2024 Spells journal is fetched by exact ID when a whole journal pack is too large", async () => {
  const f = fixture();
  const base = f.session.doc.bind(f.session);
  let bulk = 0, targeted = 0;
  f.session.worldData = async () => ({ packs: [
    { id: "dnd5e.content24", type: "JournalEntry", packageName: "dnd5e" },
    { id: "dnd5e.spells24", type: "Item", packageName: "dnd5e" },
    { id: "world.sors", type: "Item", packageName: "world" }
  ] });
  f.session.doc = async (action, type, opts = {}) => {
    if (type === "JournalEntry" && opts.pack === "dnd5e.content24") {
      if (!opts.query?._id) { bulk++; throw new Error("whole JournalEntry pack exceeds transport limit"); }
      assert.equal(opts.query._id, "phbSpells0000000"); targeted++;
      return [{ _id: opts.query._id, pages: [
        { type: "spells", system: { identifier: "cleric", type: "class", spells: [OFFICIAL] } },
        { type: "spells", system: { identifier: "warlock", type: "class", spells: [ARCANUM] } }
      ] }];
    }
    return base(action, type, opts);
  };
  const lists = await spellLists(f.session);
  assert.ok(lists.get("class:cleric")?.has(OFFICIAL));
  assert.equal(bulk, 0);
  assert.equal(targeted, 1);
  assert.ok((await eligible2024ClassSpells(f.session, "cleric")).allowed.has(AURA));
  assert.deepEqual(f.writes, []);
});

test("2024 system spell lists remain discoverable when Foundry omits packageName", async () => {
  const f = fixture();
  let fetched = 0;
  f.session.worldData = async () => ({ packs: [
    { id: "dnd5e.content24", type: "JournalEntry" },
    { id: "world.other-journal", type: "JournalEntry", packageName: "world" }
  ] });
  f.session.doc = async (action, type, opts = {}) => {
    if (type !== "JournalEntry") return [];
    assert.equal(opts.pack, "dnd5e.content24");
    assert.equal(opts.query?._id, "phbSpells0000000");
    fetched++;
    return [{ pages: [{ type: "spells", system: { type: "class", identifier: "cleric",
      spells: [OFFICIAL] } }] }];
  };
  const lists = await spellLists(f.session);
  assert.ok(lists.get("class:cleric")?.has(OFFICIAL));
  assert.equal(fetched, 1);
});

test("2024 PHB journal is prioritized over unrelated large SRD journals", async () => {
  const f = fixture();
  let phb = 0, legacy = 0;
  f.session.worldData = async () => ({ packs: [
    { id: "dnd5e.rules", type: "JournalEntry", packageName: "dnd5e" },
    { id: "dnd5e.content24", type: "JournalEntry", packageName: "dnd5e" }
  ] });
  f.session.doc = async (action, type, opts = {}) => {
    assert.equal(type, "JournalEntry");
    if (opts.pack === "dnd5e.rules") { legacy++; throw new Error("Unneeded giant SRD response"); }
    assert.equal(opts.pack, "dnd5e.content24");
    assert.equal(opts.query?._id, "phbSpells0000000");
    phb++;
    return [{ pages: ["cleric", "druid", "paladin", "warlock", "wizard"].map(identifier => ({
      type: "spells", system: { type: "class", identifier, spells: [OFFICIAL] }
    })) }];
  };
  const lists = await spellLists(f.session);
  assert.ok(lists.get("class:cleric")?.has(OFFICIAL));
  assert.equal(phb, 1);
  assert.equal(legacy, 0);
});

test("strict 2024 invocation selection does not index unrelated system Item packs", async () => {
  const f = fixture();
  const baseWorldData = f.session.worldData.bind(f.session);
  const baseDoc = f.session.doc.bind(f.session);
  let unrelated = 0;
  f.session.worldData = async () => ({ packs: [
    { id: "dnd5e.monsterfeatures24", type: "Item", packageName: "dnd5e" },
    ...(await baseWorldData()).packs
  ] });
  f.session.doc = async (action, type, opts) => {
    if (opts.pack === "dnd5e.monsterfeatures24") { unrelated++; throw new Error("Large pack unavailable"); }
    return baseDoc(action, type, opts);
  };
  const cls = { type: "class", name: "Warlock", system: { identifier: "warlock",
    source: { rules: "2024" }, advancement: [{ _id: "invocationChoice1",
      type: "ItemChoice", level: 1, configuration: { type: "feat", allowDrops: true,
        pool: [OLD_INVOCATION], restriction: { type: "class", subtype: "eldritchInvocation" },
        choices: { 1: { count: 1 } } } }] } };
  const plan = await advancementPlan(f.session, { system: {}, items: [] }, cls,
    { fromLevel: 1, toLevel: 1, isFirstClass: true,
      choices: { "invocationChoice1@1": [INVOCATION] } });
  assert.equal(plan.pending.length, 0);
  assert.equal(unrelated, 0);
});

test("2024 world imports and exact official invocation feats work without packageName", async () => {
  const f = fixture();
  const baseWorldData = f.session.worldData.bind(f.session);
  f.session.worldData = async () => ({ packs: (await baseWorldData()).packs.map(p => ({
    id: p.id, type: p.type
  })) });
  const spells = await eligible2024ClassSpells(f.session, "cleric");
  assert.ok(spells.allowed.has(OFFICIAL));
  assert.ok(spells.allowed.has(AURA));
  const cls = { type: "class", name: "Warlock", system: {
    identifier: "warlock", source: { rules: "2024" }, advancement: [{
      _id: "invocationChoice1", type: "ItemChoice", level: 1,
      configuration: { type: "feat", allowDrops: true, pool: [OLD_INVOCATION],
        restriction: { type: "class", subtype: "eldritchInvocation" },
        choices: { 1: { count: 1 } } }
    }] }
  };
  const plan = await advancementPlan(f.session, { system: {}, items: [] }, cls,
    { fromLevel: 1, toLevel: 1, isFirstClass: true,
      choices: { "invocationChoice1@1": [INVOCATION] } });
  assert.equal(plan.pending.length, 0);
  assert.deepEqual(f.writes, []);
});

test("an explicitly contradictory package owner never verifies world 2024 spells", async () => {
  const f = fixture();
  const baseWorldData = f.session.worldData.bind(f.session);
  f.session.worldData = async () => ({ packs: (await baseWorldData()).packs.map(p =>
    p.id === "world.sors" ? { ...p, packageName: "dnd5e" } : p) });
  const spells = await eligible2024ClassSpells(f.session, "cleric");
  assert.ok(spells.allowed.has(OFFICIAL));
  assert.ok(!spells.allowed.has(AURA));
});

test("a world 2024 spell pack owned by the active world ID is eligible", async () => {
  const f = fixture();
  f.session.world = { id: "vecna" };
  const baseWorldData = f.session.worldData.bind(f.session);
  f.session.worldData = async () => ({ packs: (await baseWorldData()).packs.map(p =>
    p.id === "world.sors" ? { ...p, packageName: "vecna" } : p) });
  const spells = await eligible2024ClassSpells(f.session, "cleric");
  assert.ok(spells.allowed.has(AURA));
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

const magicInitiate = {
  _id: "magicInitiateXPHB", type: "feat", name: "Magic Initiate: Cleric",
  system: { source: { rules: "2024" }, advancement: [{
    _id: "magicSpellChoice1", level: 0, type: "ItemChoice", title: "Level 3 test spell",
    configuration: { type: "spell", pool: [], allowDrops: true,
      restriction: { list: ["class:cleric"], level: "3" },
      choices: { 0: { count: 1 } }, spell: { prepared: 2 } }, value: {}
  }] }
};

test("2024 spell feat displays the exact XPHB pool, not legacy journal spell options", async () => {
  const f = fixture();
  const candidates = await eligible2024AdvancementSpells(f.session, ["class:cleric"], 3);
  assert.deepEqual(candidates.options, [AURA]);
  const preview = await advancementPlan(f.session, { system: {}, items: [] }, magicInitiate,
    { fromLevel: 0, toLevel: 0, isFirstClass: false });
  assert.equal(preview.pending.length, 1);
  assert.ok(preview.pending[0].options.some(s => s.includes(AURA)));
  assert.ok(!preview.pending[0].options.some(s => s.includes(DEC0Y)));
  assert.deepEqual(f.writes, []);
});

test("2024 spell feat grants only its exact class-level spell and denies 2014 or other-pack entries", async () => {
  const f = fixture();
  const actor = { system: {}, items: [] };
  const selected = choices => advancementPlan(f.session, actor, magicInitiate,
    { fromLevel: 0, toLevel: 0, choices: { magicSpellChoice1: choices }, isFirstClass: false });
  const good = await selected([AURA]);
  assert.deepEqual(good.pending, []);
  assert.equal(good.steps[0].docs[0].uuid, AURA);
  await assert.rejects(selected([DEC0Y]), /outside the exact class spell list/);
  await assert.rejects(selected([OFFICIAL]), /outside the exact class spell list/);
  await assert.rejects(selected([AURA, AURA]), /exactly 1 distinct/);
  const original = f.session.doc.bind(f.session);
  f.session.doc = async (action, type, opts) => {
    if (type === "Item" && opts.pack === "world.sors" && !opts.index)
      return [{ ...f.aura, _id: AURA.split(".").at(-1), system: { ...f.aura.system,
        source: { rules: "2014", book: "PHB", page: "244" } } }];
    return original(action, type, opts);
  };
  await assert.rejects(selected([AURA]), /no verified exact spell source/);
  assert.deepEqual(f.writes, []);
});

test("2024 Warlock invocations do not offer or accept same-named 2014 class features", async () => {
  const f = fixture();
  const invocationChoice = { _id: "invocationChoice1", type: "ItemChoice", level: 1,
    configuration: { type: "feat", allowDrops: true, pool: [OLD_INVOCATION],
      restriction: { type: "class", subtype: "eldritchInvocation" },
      choices: { 1: { count: 1 } } } };
  const cls = { type: "class", name: "Warlock", system: {
    source: { rules: "2024" }, identifier: "warlock", advancement: [invocationChoice] } };
  const preview = await advancementPlan(f.session, { system: {}, items: [] }, cls,
    { fromLevel: 1, toLevel: 1, isFirstClass: true });
  assert.equal(preview.pending.length, 1);
  assert.ok(preview.pending[0].options.some(s => s.includes(INVOCATION)));
  assert.ok(!preview.pending[0].options.some(s => s.includes(OLD_INVOCATION)));
  const select = u => advancementPlan(f.session, { system: {}, items: [] }, cls,
    { fromLevel: 1, toLevel: 1, isFirstClass: true,
      choices: { "invocationChoice1@1": [u] } });
  assert.equal((await select(INVOCATION)).pending.length, 0);
  await assert.rejects(select(OLD_INVOCATION), /eligible 2024 eldritchInvocation feat/);
  assert.deepEqual(f.writes, []);
});

test("a repeated non-repeatable 2024 invocation is rejected across advancement levels", async () => {
  const f = fixture();
  const adv = [1, 2].map(n => ({ _id: `invocationChoice${n}`, type: "ItemChoice", level: n,
    configuration: { type: "feat", allowDrops: true, pool: [],
      restriction: { type: "class", subtype: "eldritchInvocation" },
      choices: { [n]: { count: 1 } } } }));
  const cls = { type: "class", name: "Warlock", system: {
    source: { rules: "2024" }, identifier: "warlock", advancement: adv } };
  await assert.rejects(advancementPlan(f.session, { system: {}, items: [] }, cls,
    { fromLevel: 1, toLevel: 2, isFirstClass: true,
      choices: { "invocationChoice1@1": [INVOCATION], "invocationChoice2@2": [INVOCATION] } }),
    /distinct, eligible 2024 eldritchInvocation/);
});

test("2024 Mystic Arcanum uses verified sixth-level Warlock spells instead of legacy pool", async () => {
  const f = fixture();
  const cls = { type: "class", name: "Warlock", system: { identifier: "warlock",
    source: { rules: "2024" }, advancement: [{ _id: "mysticChoice00001",
      type: "ItemChoice", title: "Mystic Arcanum", level: 11,
      configuration: { type: "spell", pool: [OFFICIAL], allowDrops: true,
        choices: { 11: { count: 1 } }, restriction: { level: "6" } } }] } };
  const preview = await advancementPlan(f.session, { system: {}, items: [] }, cls,
    { fromLevel: 11, toLevel: 11, isFirstClass: true });
  assert.equal(preview.pending.length, 1);
  assert.ok(preview.pending[0].options.some(s => s.includes(ARCANUM)));
  assert.ok(!preview.pending[0].options.some(s => s.includes(OFFICIAL)));
  const chosen = u => advancementPlan(f.session, { system: {}, items: [] }, cls,
    { fromLevel: 11, toLevel: 11, isFirstClass: true,
      choices: { "mysticChoice00001@11": [u] } });
  assert.equal((await chosen(ARCANUM)).pending.length, 0);
  await assert.rejects(chosen(OFFICIAL), /outside the exact class spell list/);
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
