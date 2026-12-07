import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NO_LISTEN = "1";
const { makeServer, handleTool } = await import("../src/server.mjs");
const { serverInstructions } = await import("../src/instructions.mjs");
const { planAccessibleClassSpells, applyAccessibleClassSpells, LONG_REST_FULL_LIST } = await import("../src/class-spell-access.mjs");
const { featureChoices, scaleUsesFormula } = await import("../src/synth.mjs");
const { planCompletion } = await import("../src/actor-complete.mjs");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");

// Fictitious fixtures only: no book text, no campaign data.
const id = name => (name + "0000000000000000").slice(0, 16);
const spellUuid = key => `Compendium.dnd5e.spells24.Item.${id(key)}`;
const SPELLS = [
  ["alpha", "Alpha Ward", 1], ["beta", "Beta Bolt", 1], ["gamma", "Gamma Glow", 2],
  ["delta", "Delta Dome", 3], ["omega", "Omega Storm", 9], ["zeta", "Zeta Hex", 1]
];
const LISTS = { cleric: ["alpha", "beta", "gamma", "delta", "omega"], paladin: ["alpha", "gamma", "delta"],
  wizard: ["beta", "gamma"], warlock: ["zeta"] };
const compendium = SPELLS.map(([key, name, level]) => ({ _id: id(key), name, type: "spell", flags: {},
  system: { identifier: name.toLowerCase().replace(/ /g, "-"), level, source: { rules: "2024" } } }));
const cls = (identifier, levels, progression = "full") => ({ _id: id(`cls${identifier}`), name: identifier, type: "class",
  system: { identifier, levels, source: { rules: "2024" }, spellcasting: { progression }, advancement: [] } });
const owned = (key, prepared, sourceClass) => {
  const s = compendium.find(x => x._id === id(key));
  return { ...structuredClone(s), _id: id(`own${key}`), _stats: { compendiumSource: spellUuid(key) },
    system: { ...s.system, prepared, sourceClass } };
};
function session(actor) {
  const writes = [];
  const fs = { user: { role: 4 }, userId: id("gm"),
    async worldData() { return { packs: [{ id: "dnd5e.spells24", type: "Item", packageName: "dnd5e" },
      { id: "dnd5e.content24", type: "JournalEntry", packageName: "dnd5e" }] }; },
    async doc(action, type, opts = {}) {
      if (action === "create") { writes.push(...opts.data); actor.items.push(...opts.data.map((d, i) => ({ ...d, _id: id(`new${writes.length}${i}`) }))); return opts.data; }
      if (action !== "get") { writes.push({ action }); return []; }
      if (type === "Setting") return [];
      if (type === "Actor") return [structuredClone(actor)];
      if (type === "JournalEntry") return [{ pages: Object.entries(LISTS).map(([identifier, keys]) =>
        ({ type: "spells", system: { type: "class", identifier, spells: keys.map(spellUuid) } })) }];
      if (type === "Item" && opts.pack === "dnd5e.spells24")
        return structuredClone(compendium.filter(c => !opts.query?._id || opts.query._id === c._id));
      return [];
    } };
  return { fs, writes };
}

test("initialize carries normative server instructions in French and English", async () => {
  for (const [locale, pattern] of [["fr", /fait foi[\s\S]*rien de moins, rien de plus[\s\S]*validate_actor/],
    ["en", /authoritative[\s\S]*nothing less and nothing more[\s\S]*validate_actor/]]) {
    const old = process.env.MCP_LOCALE;
    process.env.MCP_LOCALE = locale;
    try {
      const server = makeServer({ user: { role: 4 } });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await server.connect(a);
      const client = new Client({ name: "test", version: "1.0.0" });
      await client.connect(b);
      const text = client.getInstructions();
      assert.match(text, pattern);
      assert.match(text, /edition="2024"/);
      assert.match(text, /apply=false/);
      assert.equal(text, serverInstructions());
      await client.close();
    } finally { if (old === undefined) delete process.env.MCP_LOCALE; else process.env.MCP_LOCALE = old; }
  }
});

test("only classes preparing after a Long Rest receive their whole accessible list", () => {
  assert.deepEqual(Object.keys(LONG_REST_FULL_LIST).sort(), ["cleric", "druid", "paladin", "ranger"]);
});

test("a Cleric gets every list spell of an unlocked level, unprepared, without duplicating owned or granted spells", async () => {
  const actor = { _id: id("actorA"), type: "character", system: {},
    items: [cls("cleric", 5), owned("alpha", 1, "cleric"), owned("gamma", 2, "cleric")] };
  const { fs, writes } = session(actor);
  const plan = await planAccessibleClassSpells(fs, actor);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].maxLvl, 3);
  assert.deepEqual(plan[0].missing.map(s => s.uuid).sort(), [spellUuid("beta"), spellUuid("delta")].sort(),
    "level 9 is locked; prepared and always-prepared spells are not duplicated");
  await applyAccessibleClassSpells(fs, actor, plan);
  assert.deepEqual(writes.map(w => [w.system.prepared, w.system.sourceItem, Object.hasOwn(w.system, "sourceClass"), w.flags.mcp.classSpellList]),
    [[0, "class:cleric", false, "cleric"], [0, "class:cleric", false, "cleric"]]);
  assert.equal((await planAccessibleClassSpells(fs, actor))[0].missing.length, 0, "idempotent");
});

test("Wizard and Warlock never receive the whole list; a multiclass Paladin is limited by its own slots", async () => {
  const actor = { _id: id("actorB"), type: "character", system: {},
    items: [cls("wizard", 9), cls("warlock", 9, "pact"), cls("paladin", 3, "half")] };
  const { fs } = session(actor);
  const plan = await planAccessibleClassSpells(fs, actor);
  assert.deepEqual(plan.map(p => p.id), ["paladin"]);
  assert.equal(plan[0].maxLvl, 1);
  assert.deepEqual(plan[0].missing.map(s => s.uuid), [spellUuid("alpha")]);
});

test("validate_actor reports a missing class list as missing_entitlement and accepts the unprepared list", async () => {
  const actor = { _id: id("actorC"), name: "Fixture", type: "character", system: { abilities: {} },
    items: [cls("cleric", 5)] };
  const { fs } = session(actor);
  const before = await planCompletion(fs, actor);
  assert.ok(before.missing.some(m => m.type === "class_spell_list" && m.nombre === 4));
  const plan = await planAccessibleClassSpells(fs, actor);
  await applyAccessibleClassSpells(fs, actor, plan);
  const after = await planCompletion(fs, actor);
  assert.deepEqual(after.missing, []);
  const res = await handleTool(fs, { name: "validate_actor", arguments: { actor: actor._id } });
  const report = JSON.parse(res.content[0].text);
  assert.ok(!report.diagnostics.some(d => d.code === "missing_entitlement"), JSON.stringify(report.diagnostics));
  assert.ok(!report.diagnostics.some(d => d.code === "too_many_prepared"));
});

test("an owed choice not made is reported as missing", async () => {
  const feature = { _id: id("featInvoc"), name: "Fixture Options", type: "feat",
    flags: { dnd5e: { advancementOrigin: `${id("clswarlock")}.x` } },
    system: { advancement: [{ _id: id("choiceA"), type: "ItemChoice", configuration: { type: "feat",
      choices: { 1: { count: 1 }, 2: { count: 2 }, 5: { count: 2 } } },
      value: { added: { 1: { a: "u1" }, 2: { b: "u2" } } } }] } };
  const actor = { _id: id("actorD"), type: "character", system: {}, items: [cls("warlock", 5, "pact"), feature] };
  const { fs } = session(actor);
  const plan = await planCompletion(fs, actor);
  const miss = plan.missing.find(m => m.type === "choice");
  assert.deepEqual(miss?.niveaux, [2, 5]);
});

test("subclass feature prose yields maneuver and proficiency choices; dice-fuelled uses are linked", async () => {
  const actors = [{ _id: id("origin"), items: [
    { _id: id("optA"), name: "Option A", type: "feat", system: { type: { value: "class", subtype: "maneuver" }, source: { rules: "2024" } } },
    { _id: id("optB"), name: "Option B", type: "feat", system: { type: { value: "class", subtype: "maneuver" }, source: { rules: "2024" } } },
    { _id: id("optOld"), name: "Option Old", type: "feat", system: { type: { value: "class", subtype: "maneuver" }, source: { rules: "2014" } } }
  ] }];
  const fixtureClass = { _id: id("officialFtr"), type: "class", name: "F", system: { identifier: "fighter", source: { rules: "2024" },
    advancement: [{ type: "Trait", level: 1, configuration: { choices: [{ count: 2, pool: ["skills:ath", "skills:prc"] }] } }] } };
  const fs = { _packs2: [{ id: "dnd5e.classes24", type: "Item" }],
    async worldData() { return { packs: [{ id: "dnd5e.classes24", type: "Item" }] }; },
    async doc(action, type, opts = {}) {
      if (type === "Actor") return structuredClone(actors);
      if (opts.pack === "dnd5e.classes24") return [structuredClone(fixtureClass)];
      return [];
    } };
  const feature = { uuid: "Actor.x.Item.y", name: "Fixture Training", description:
    "<p>You learn three widgets... no.</p><p>You learn three maneuvers of your choice from the \"<a>Maneuvers Options</a>\" section. " +
    "You learn two additional maneuvers of your choice when you reach Fighter levels 7, 10, and 15.</p>" +
    "<p>You gain proficiency with one type of @item[Artisan's Tools|XPHB] of your choice, and you gain proficiency in one skill of your choice from the skills available to Fighters at level 1.</p>" };
  const adv = await featureChoices(fs, { _id: id("subRaw") }, "fighter", 3, feature);
  const choice = adv.find(a => a.type === "ItemChoice");
  assert.equal(choice.configuration.restriction.subtype, "maneuver");
  assert.deepEqual(Object.fromEntries(Object.entries(choice.configuration.choices).map(([l, c]) => [l, c.count])),
    { 3: 3, 7: 2, 10: 2, 15: 2 });
  assert.deepEqual(choice.configuration.pool.map(p => p.uuid).sort(),
    [`Actor.${id("origin")}.Item.${id("optA")}`, `Actor.${id("origin")}.Item.${id("optB")}`].sort(), "2024 options only");
  const trait = adv.find(a => a.type === "Trait");
  assert.deepEqual(trait.configuration.choices, [{ count: 1, pool: ["tool:art:*"] }, { count: 1, pool: ["skills:ath", "skills:prc"] }]);

  const parent = { system: { identifier: "fixture-sub", advancement: [{ type: "ScaleValue", title: "Fixture Dice",
    configuration: { identifier: "dice", type: "dice" } }] } };
  const fed = { system: { uses: { max: "", recovery: [{ period: "sr" }] }, description: { value: "You have four Fixture Dice." } } };
  assert.equal(scaleUsesFormula(fed, parent), "@scale.fixture-sub.dice.number");
  assert.equal(scaleUsesFormula({ system: { ...fed.system, uses: { max: "2", recovery: [{ period: "sr" }] } } }, parent), null);
});

test("an umbrella feature repeating its sub-feature's choices yields each choice once", async () => {
  const { synthesize } = await import("../src/synth.mjs");
  const text = "<p>You learn three maneuvers of your choice from the \"Maneuvers Options\" section.</p>" +
    "<p>You gain proficiency with one type of Artisan's Tools of your choice.</p>";
  const sf = (itemId, hash) => ({ _id: itemId, name: itemId, type: "feat", system: { description: { value: text } },
    flags: { plutonium: { page: "subclassFeature", hash } }, _stats: { compendiumSource: `Actor.${id("orig")}.Item.${itemId}` } });
  const actors = [{ _id: id("orig"), items: [sf(id("umbrella"), "fixture_fighter_xphb_fix_xphb_3_xphb"),
    sf(id("subfeat"), "fixture%20sub_fighter_xphb_fix_xphb_3_xphb")] }];
  const fs = { async worldData() { return { packs: [] }; },
    async doc(action, type) { return type === "Actor" ? structuredClone(actors) : []; } };
  const sub = { _id: id("subRaw2"), name: "Fixture", type: "subclass",
    flags: { plutonium: { hash: "fighter_xphb,state:sub_fix_xphb=b1" } }, system: { advancement: {}, description: { value: "" } } };
  const doc = await synthesize(fs, structuredClone(sub), structuredClone(sub));
  const adv = Object.values(doc.system.advancement);
  assert.equal(adv.filter(a => a.type === "ItemChoice").length, 1);
  assert.equal(adv.filter(a => a.type === "Trait").length, 1);
});

test("an artisan's-tools proficiency choice lists the installed 2024 artisan tools", async () => {
  const { plan } = await import("../src/advancement.mjs");
  const fs = { _packs2: [{ id: "dnd5e.equipment24", type: "Item", packageName: "dnd5e" }],
    async worldData() { return { packs: this._packs2 }; },
    async doc(action, type, opts = {}) {
      if (opts.pack !== "dnd5e.equipment24") return [];
      return [{ _id: id("alch"), name: "Fixture Supplies", type: "tool", system: { type: { value: "art", baseItem: "alchemist" }, source: { rules: "2024" } } },
        { _id: id("lute"), name: "Fixture Lute", type: "tool", system: { type: { value: "music", baseItem: "lute" }, source: { rules: "2024" } } }];
    } };
  const item = { _id: id("featX"), name: "Fixture", type: "subclass", system: { advancement: [{ _id: id("tr"), type: "Trait", level: 3,
    configuration: { mode: "default", grants: [], choices: [{ count: 1, pool: ["tool:art:*"] }] } }] } };
  const p = await plan(fs, { items: [], system: {} }, item, { fromLevel: 1, toLevel: 3, choices: {} });
  assert.ok(p.pending[0].options.some(o => o.includes("tool:art:alchemist")), JSON.stringify(p.pending));
  assert.ok(!p.pending[0].options.some(o => o.includes("lute")));
  const done = await plan(fs, { items: [], system: {} }, item, { fromLevel: 1, toLevel: 3, choices: { [`${id("tr")}@3`]: ["tool:art:alchemist"] } });
  assert.deepEqual(done.pending, []);
});

test("a curated Plutonium subclass keeps its advancements and gains only the missing sub-features", async () => {
  const { synthesize } = await import("../src/synth.mjs");
  const sf = (itemId, hash) => ({ _id: itemId, name: itemId, type: "feat", system: { description: { value: "" } },
    flags: { plutonium: { page: "subclassFeature", hash } }, _stats: { compendiumSource: `Actor.${id("orig2")}.Item.${itemId}` } });
  const actors = [{ _id: id("orig2"), items: [sf(id("flare"), "flare_cleric_xphb_fix_xphb_3_xphb")] }];
  const curatedUuid = "Compendium.world.fixture.Item.curatedUmbrella0";
  const fs = { async worldData() { return { packs: [{ id: "world.fixture", type: "Item" }] }; },
    async doc(action, type, opts = {}) {
      if (type === "Actor") return structuredClone(actors);
      if (opts.pack === "world.fixture") return [{ _id: "curatedUmbrella0", name: "Umbrella", type: "feat",
        flags: { plutonium: { page: "subclassFeature", hash: "umbrella_cleric_xphb_fix_xphb_3_xphb" } } }];
      return [];
    } };
  const sub = { _id: id("curatedSub"), name: "Curated", type: "subclass",
    flags: { plutonium: { hash: "cleric_xphb,state:sub_fix_xphb=b1" } },
    system: { description: { value: "" }, advancement: { handMade3: { _id: "handMade3", type: "ItemGrant", level: 3,
      configuration: { items: [{ uuid: curatedUuid }] }, value: {} } } } };
  const doc = await synthesize(fs, structuredClone(sub), structuredClone(sub));
  const adv = Object.values(doc.system.advancement);
  assert.ok(adv.some(a => a._id === "handMade3"), "hand-written advancement kept");
  const extra = adv.filter(a => a._id !== "handMade3");
  assert.deepEqual(extra.flatMap(a => a.configuration.items.map(i => i.uuid)), [`Actor.${id("orig2")}.Item.${id("flare")}`],
    "only the sub-feature missing from the curated grants is added");
});

test("a feat choice may record the original 2024 import of an option named by the official pool", async () => {
  const { auditRecordedAdvancements } = await import("../src/advancement-audit.mjs");
  const original = `Actor.${id("orig3")}.Item.${id("option")}`;
  const option = { _id: id("option"), name: "Option", type: "feat", system: { type: { value: "class", subtype: "maneuver" }, source: { rules: "2024" } } };
  const fs = { async worldData() { return { packs: [] }; },
    async doc(action, type, opts = {}) { return type === "Item" && opts.parentUuid === `Actor.${id("orig3")}` ? [structuredClone(option)] : []; } };
  const choice = { _id: id("chooseOpt"), type: "ItemChoice", configuration: { type: "feat", allowDrops: true,
    pool: [{ uuid: original }], choices: { 3: { count: 1 } }, restriction: { type: "class", subtype: "maneuver" } } };
  const embedded = { _id: id("subEmb"), name: "Sub", type: "subclass",
    system: { advancement: [{ ...choice, value: { added: { 3: { [id("ownOpt")]: original } } } }] } };
  const actor = { items: [{ _id: id("clsF"), type: "class", system: { levels: 3 } }, embedded,
    { _id: id("ownOpt"), type: "feat", name: "Option", _stats: { compendiumSource: original } }] };
  const found = [];
  await auditRecordedAdvancements(fs, actor, [{ embedded, official: { system: { advancement: [choice] } }, level: 3,
    uuid: "Compendium.world.fixture.Item.subSource000000" }], (severity, code) => found.push(`${severity}:${code}`));
  assert.ok(!found.some(c => c.includes("invalid_recorded_feat")), found.join(","));
  assert.ok(!found.some(c => c.startsWith("error")), found.join(","));
});
