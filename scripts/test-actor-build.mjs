import assert from "node:assert/strict";
import { test } from "node:test";
import { planActorBuild } from "../src/actor-build.mjs";

process.env.NO_LISTEN = "1";
const id = text => (text + "Z".repeat(16)).slice(0, 16);
const source = (pack, suffix) => `Compendium.${pack}.Item.${id(suffix)}`;
const CLASS = source("dnd5e.classes24", "cleric24");
const SPECIES = source("dnd5e.origins24", "human24");
const BACKGROUND = source("dnd5e.origins24", "sage24");
const ABILITIES = { str: 8, dex: 14, con: 12, int: 10, wis: 15, cha: 10 };
const CHOICES = {
  [id("backgroundASI")]: { con: 1, wis: 2 },
  [`equip:${id("classEquipment")}`]: id("takeGold")
};
const request = (overrides = {}) => ({
  name: "New 2024 Cleric", level: 2,
  class_source: CLASS, species_source: SPECIES, background_source: BACKGROUND,
  abilities: ABILITIES, choices: CHOICES, ...overrides
});

function fixture() {
  const doc = (uuid, name, type, system) => ({
    _id: uuid.split(".").at(-1), name, type, _stats: { compendiumSource: uuid },
    system: { source: { rules: "2024" }, advancement: [], ...system }
  });
  const cls = doc(CLASS, "Cleric", "class", { identifier: "cleric", levels: 0,
    hitDice: "d8", advancement: [
      { _id: id("classHP"), type: "HitPoints", configuration: {}, value: {} }
    ], startingEquipment: [
      { _id: id("classEquipment"), type: "OR", group: "" },
      { _id: id("takeGold"), type: "currency", key: "gp", count: 50, group: id("classEquipment") },
      { _id: id("takeMoreGold"), type: "currency", key: "gp", count: 100, group: id("classEquipment") }
    ] });
  const species = doc(SPECIES, "Human", "race", { advancement: [] });
  const background = doc(BACKGROUND, "Sage", "background", { advancement: [
    { _id: id("backgroundASI"), type: "AbilityScoreImprovement", level: 0,
      configuration: { points: 3, cap: 20 }, value: {} }
  ] });
  const sources = [cls, species, background];
  const actors = [], writes = [];
  let failOnItemCreate = false;
  const setPath = (obj, dotted, value) => {
    const keys = dotted.split(".");
    let p = obj;
    for (const key of keys.slice(0, -1)) p = p[key] ??= {};
    p[keys.at(-1)] = structuredClone(value);
  };
  const session = {
    userId: id("gm"), user: { role: 4, name: "GM" }, world: { id: "build-test" },
    async worldData() { return { packs: ["dnd5e.classes24", "dnd5e.origins24"].map(id =>
      ({ id, type: "Item", packageName: "dnd5e" })) }; },
    async doc(action, type, opts = {}) {
      if (action === "get") {
        if (type === "Setting") return [];
        if (type === "Actor") return structuredClone(actors.filter(x => !opts.query?._id || x._id === opts.query._id));
        if (type === "Item" && opts.pack) return structuredClone(sources.filter(x =>
          x._id === opts.query?._id && x._stats.compendiumSource.startsWith(`Compendium.${opts.pack}.`)));
        if (type === "Item" && opts.parentUuid) {
          const actor = actors.find(x => `Actor.${x._id}` === opts.parentUuid);
          return structuredClone((actor?.items || []).filter(x => !opts.query?.type || x.type === opts.query.type));
        }
        return [];
      }
      writes.push({ action, type, opts: structuredClone(opts) });
      if (action === "create") {
        if (type === "Actor") {
          const rows = opts.data.map((data, n) => ({
            _id: id(`actor${actors.length + n}`), ...structuredClone(data), items: [],
            system: { attributes: { hp: { value: 0 } }, spells: {}, details: {},
              currency: {}, abilities: {}, skills: {}, tools: {}, traits: {}, ...structuredClone(data.system) }
          }));
          actors.push(...rows); return structuredClone(rows);
        }
        if (type === "Item") {
          if (failOnItemCreate) throw new Error("Mocked item-create failure");
          const actor = actors.find(x => `Actor.${x._id}` === opts.parentUuid);
          const rows = opts.data.map((data, n) => ({ ...structuredClone(data),
            _id: opts.keepId && data._id ? data._id : id(`item${writes.length}_${n}`) }));
          actor.items.push(...rows); return structuredClone(rows);
        }
      }
      if (action === "update") {
        const rows = type === "Actor" ? actors : actors.find(x => `Actor.${x._id}` === opts.parentUuid)?.items || [];
        for (const update of opts.updates || []) {
          const row = rows.find(x => x._id === update._id);
          for (const [key, value] of Object.entries(update)) if (key !== "_id") setPath(row, key, value);
        }
        return structuredClone((opts.updates || []).map(u => rows.find(x => x._id === u._id)));
      }
      throw new Error(`Unexpected ${action} ${type}`);
    }
  };
  return { session, actors, writes, sources, set failOnItemCreate(value) { failOnItemCreate = value; } };
}

function with2024TraitChoices(f, masteryPool = ["weapon:*"]) {
  const mastery = id("weaponMastery"), gaming = id("gamingSet");
  const feat = source("dnd5e.classes24", "weaponFeature");
  f.sources[0].system.advancement.push(
    { _id: id("weaponProfs"), type: "Trait", level: 1,
      configuration: { mode: "default", grants: ["weapon:sim", "weapon:mar"], choices: [] } },
    { _id: id("masteryGrant"), type: "ItemGrant", level: 1,
      configuration: { items: [{ uuid: feat }] } }
  );
  f.sources.push({ _id: feat.split(".").at(-1), name: "Weapon Mastery", type: "feat",
    _stats: { compendiumSource: feat },
    system: { source: { rules: "2024" }, advancement: [{ _id: mastery, type: "Trait", level: 0,
      title: "Weapon Mastery", configuration: { mode: "mastery", grants: [],
        choices: [{ count: 2, pool: masteryPool }] } }] } });
  f.sources[2].system.advancement.push({ _id: gaming, type: "Trait", level: 0,
    title: "Gaming Set", configuration: { mode: "default", grants: [],
      choices: [{ count: 1, pool: ["tool:game:*"] }] } });
  const oldWorldData = f.session.worldData.bind(f.session);
  f.session.worldData = async () => ({ ...(await oldWorldData()), packs: [
    ...(await oldWorldData()).packs, { id: "dnd5e.equipment24", type: "Item", packageName: "dnd5e" }
  ] });
  const equipment = [
    { _id: id("sword"), name: "Longsword", type: "weapon", system: { identifier: "longsword", mastery: "sap",
      type: { value: "martialM", baseItem: "longsword" }, source: { rules: "2024" } } },
    { _id: id("dagger"), name: "Dagger", type: "weapon", system: { identifier: "dagger", mastery: "nick",
      type: { value: "simpleM", baseItem: "dagger" }, source: { rules: "2024" } } },
    { _id: id("spear"), name: "Spear", type: "weapon", system: { identifier: "spear", mastery: "sap",
      type: { value: "simpleM", baseItem: "spear" }, source: { rules: "2024" } } },
    { _id: id("dice"), name: "Dice Set", type: "tool", system: { identifier: "dice", ability: "wis",
      type: { value: "game", baseItem: "dice" }, source: { rules: "2024" } } },
    { _id: id("cards"), name: "Playing Cards", type: "tool", system: { identifier: "playing-cards", ability: "wis",
      type: { value: "game", baseItem: "card" }, source: { rules: "2024" } } },
    { _id: id("chess"), name: "Dragonchess", type: "tool", system: { identifier: "dragonchess", ability: "wis",
      type: { value: "game", baseItem: "chess" }, source: { rules: "2024" } } },
    { _id: id("magicSword"), name: "Longsword +1", type: "weapon", system: { identifier: "magicSword",
      mastery: "sap", rarity: "uncommon", type: { value: "martialM", baseItem: "longsword" }, source: { rules: "2024" } } }
  ];
  const oldDoc = f.session.doc.bind(f.session);
  f.session.doc = async (action, type, opts = {}) =>
    action === "get" && type === "Item" && opts.pack === "dnd5e.equipment24" && opts.index
      ? structuredClone(equipment) : oldDoc(action, type, opts);
  return { mastery, gaming };
}

function withSelectedSpellsAndGear(f) {
  const bless = source("dnd5e.spells24", "paladinBless");
  const cure = source("dnd5e.spells24", "paladinCure");
  const command = source("dnd5e.spells24", "paladinCommand");
  const foreign = source("dnd5e.spells24", "notPaladinSpell");
  const legacy = source("dnd5e.spells24", "legacyPaladin");
  const make = (uuid, name, type, system) => ({
    _id: uuid.split(".").at(-1), _stats: { compendiumSource: uuid }, name, type,
    system: { source: { rules: "2024" }, advancement: [], ...system }
  });
  f.sources[0].system.identifier = "paladin";
  f.sources[0].system.spellcasting = { progression: "half", ability: "cha" };
  f.sources[0].system.advancement.push(
    { _id: id("preparedScale"), type: "ScaleValue", configuration: {
      identifier: "max-prepared", scale: { 2: { value: 2 } }
    } },
    { _id: id("equipProfs"), type: "Trait", level: 1, configuration: { mode: "default",
      grants: ["armor:hvy", "armor:shl", "weapon:mar"], choices: [] } }
  );
  const armor = source("dnd5e.equipment24", "chainMail");
  const shield = source("dnd5e.equipment24", "shield");
  const twoHand = source("dnd5e.equipment24", "greatsword");
  const sword = source("dnd5e.equipment24", "longsword");
  const gear = [
    make(armor, "Chain Mail", "equipment", { type: { value: "heavy" }, armor: { value: 16 }, equipped: false }),
    make(shield, "Shield", "equipment", { type: { value: "shield" }, armor: { value: 2 }, equipped: false }),
    make(twoHand, "Greatsword", "weapon", { type: { value: "martialM", baseItem: "greatsword" },
      properties: ["two"], equipped: false }),
    make(sword, "Longsword", "weapon", { type: { value: "martialM", baseItem: "longsword" },
      properties: ["ver"], equipped: false })
  ];
  const legacyDoc = make(legacy, "Legacy Hymn", "spell", { level: 1, identifier: "legacy-hymn" });
  legacyDoc.system.source.rules = "2014";
  f.sources.push(...gear, make(bless, "Bless", "spell", { level: 1, identifier: "bless", method: "spell" }),
    make(cure, "Cure Wounds", "spell", { level: 1, identifier: "cure-wounds", method: "spell" }),
    make(command, "Command", "spell", { level: 1, identifier: "command", method: "spell" }),
    make(foreign, "Magic Missile", "spell", { level: 1, identifier: "magic-missile", sourceClass: "paladin" }),
    legacyDoc);
  for (const [n, src] of [armor, shield, twoHand, sword].entries())
    f.sources[0].system.startingEquipment.push({ _id: id(`extraGear${n}`), type: "linked", key: src, group: "" });
  const oldWorldData = f.session.worldData.bind(f.session);
  f.session.worldData = async () => ({ ...(await oldWorldData()), packs: [
    ...(await oldWorldData()).packs,
    { id: "dnd5e.spells24", type: "Item", packageName: "dnd5e" },
    { id: "dnd5e.equipment24", type: "Item", packageName: "dnd5e" },
    { id: "dnd5e.content24", type: "JournalEntry", packageName: "dnd5e" }
  ] });
  const oldDoc = f.session.doc.bind(f.session);
  f.session.doc = async (action, type, opts = {}) => {
    if (action === "get" && type === "JournalEntry" && opts.pack === "dnd5e.content24")
      return [{ pages: [{ type: "spells", system: { type: "class", identifier: "paladin",
        spells: [bless, cure, command, legacy] } }] }];
    if (action === "get" && type === "Item" && opts.pack === "dnd5e.spells24" && opts.index)
      return structuredClone(f.sources.filter(x => x.type === "spell"));
    return oldDoc(action, type, opts);
  };
  return { bless, cure, command, foreign, legacy };
}

test("spells=selected requires exact verified 2024 class spell choices before any write", async () => {
  const f = fixture();
  const { bless, cure, foreign, legacy } = withSelectedSpellsAndGear(f);
  const p = await planActorBuild(f.session, request({ spells: "selected" }));
  assert.equal(p.pret, false);
  const wanted = p.choix_requis.find(x => x.id === "spells:prepared");
  assert.equal(wanted.nombre, 2);
  assert.equal(wanted.options.length, 3);
  assert.ok(wanted.options.some(x => x.includes(bless)));
  const good = await planActorBuild(f.session, request({ spells: "selected",
    choices: { ...CHOICES, "spells:prepared": [bless, cure] } }));
  assert.equal(good.pret, true, JSON.stringify(good.choix_requis));
  await assert.rejects(planActorBuild(f.session, request({ spells: "selected",
    choices: { ...CHOICES, "spells:prepared": [bless, foreign] } })), /not a verified, eligible/);
  await assert.rejects(planActorBuild(f.session, request({ spells: "selected",
    choices: { ...CHOICES, "spells:prepared": [bless, legacy] } })), /not a verified, eligible/);
  await assert.rejects(planActorBuild(f.session, request({ spells: "selected",
    choices: { ...CHOICES, "spells:prepared": [bless, bless] } })), /distinct/);
  assert.deepEqual(f.writes, []);
});

test("automatically granted spells are excluded from exact prepared spell choices", async () => {
  const f = fixture();
  const { bless, cure, command } = withSelectedSpellsAndGear(f);
  f.sources[0].system.advancement.push({ _id: id("classBlessGrant"), type: "ItemGrant", level: 1,
    configuration: { items: [{ uuid: bless }] } });
  const p = await planActorBuild(f.session, request({ spells: "selected" }));
  const options = p.choix_requis.find(x => x.id === "spells:prepared").options;
  assert.equal(options.length, 2);
  assert.ok(options.some(x => x.includes(cure)));
  assert.ok(options.some(x => x.includes(command)));
  assert.ok(!options.some(x => x.includes(bless)));
  assert.deepEqual(f.writes, []);
});

test("selected-spell build imports only the chosen spells and equips legal starting gear", async () => {
  const f = fixture();
  const { bless, cure } = withSelectedSpellsAndGear(f);
  const { handleTool } = await import("../src/server.mjs");
  const response = await handleTool(f.session, { name: "build_actor", arguments: request({
    spells: "selected", choices: { ...CHOICES, "spells:prepared": [bless, cure] }, apply: true
  }) });
  assert.equal(response.isError, undefined, JSON.stringify(response));
  const result = JSON.parse(response.content[0].text);
  assert.equal(result.simulation, false, JSON.stringify(result));
  assert.equal(result.mode, "build_2024");
  assert.equal(result.rules_validation.full_legality_certified, false);
  assert.ok(["success", "validation_required", "validation_failed"].includes(result.status));
  assert.equal(f.actors.length, 1);
  const actor = f.actors[0];
  const spells = actor.items.filter(i => i.type === "spell");
  // Exactly the chosen spells are prepared; a Paladin swaps prepared spells from its whole
  // list after a Long Rest, so the rest of the accessible list is present unprepared.
  assert.deepEqual(spells.filter(i => i.system.prepared === 1).map(i => i.name).sort(), ["Bless", "Cure Wounds"]);
  assert.deepEqual(spells.filter(i => i.system.prepared !== 1).map(i => [i.name, i.system.prepared, i.system.sourceItem]),
    [["Command", 0, "class:paladin"]]);
  assert.ok(spells.every(i => i.system.sourceItem === "class:paladin" && !Object.hasOwn(i.system, "sourceClass")),
    "class spells are recorded in the dnd5e 6.1 shape only");
  assert.equal(new Set(spells.map(i => i.name)).size, spells.length, "no duplicate of a prepared spell");
  const equipped = actor.items.filter(i => i.system?.equipped).map(i => i.name).sort();
  assert.deepEqual(equipped, ["Chain Mail", "Longsword", "Shield"]);
  assert.equal(actor.items.find(i => i.name === "Greatsword").system.equipped, false);
  assert.equal(result.equipement_porte.length, 3);
});

test("auto_equip=false leaves starting equipment untouched", async () => {
  const f = fixture();
  withSelectedSpellsAndGear(f);
  const { handleTool } = await import("../src/server.mjs");
  const response = await handleTool(f.session, { name: "build_actor", arguments: request({
    apply: true, auto_equip: false
  }) });
  assert.equal(response.isError, undefined, JSON.stringify(response));
  assert.ok(f.actors.length);
  assert.equal(f.actors[0].items.some(i => i.system?.equipped), false);
});

test("a two-handed starting weapon is never equipped together with a shield", async () => {
  const f = fixture();
  withSelectedSpellsAndGear(f);
  const longsword = source("dnd5e.equipment24", "longsword");
  f.sources[0].system.startingEquipment = f.sources[0].system.startingEquipment.filter(e => e.key !== longsword);
  const { handleTool } = await import("../src/server.mjs");
  const response = await handleTool(f.session, { name: "build_actor", arguments: request({ apply: true }) });
  assert.equal(response.isError, undefined, JSON.stringify(response));
  const result = JSON.parse(response.content[0].text);
  assert.equal(result.simulation, false, JSON.stringify(result));
  const gear = f.actors[0].items.filter(i => i.system?.equipped).map(i => i.name).sort();
  assert.deepEqual(gear, ["Chain Mail", "Greatsword"]);
});

test("weapon mastery and gaming-set wildcards resolve to actual 2024 equipment options", async () => {
  const f = fixture();
  const { mastery, gaming } = with2024TraitChoices(f);
  const p = await planActorBuild(f.session, request());
  assert.equal(p.pret, false);
  const wp = p.choix_requis.find(x => x.id === mastery);
  const gp = p.choix_requis.find(x => x.id === gaming);
  assert.equal(p.choix_requis.filter(x => x.id === mastery).length, 1,
    "An unfilled mastery choice must not also be reported as invalid");
  assert.equal(p.choix_requis.filter(x => x.id === gaming).length, 1,
    "An unfilled gaming-set choice must not also be reported as invalid");
  assert.ok(wp.options.includes("Longsword (weapon:mar:longsword)"), JSON.stringify(wp));
  assert.ok(wp.options.includes("Dagger (weapon:sim:dagger)"));
  assert.ok(gp.options.includes("Dice Set (tool:game:dice)"));
  assert.ok(gp.options.includes("Playing Cards (tool:game:card)"));
  assert.ok(gp.options.includes("Dragonchess (tool:game:chess)"));
  assert.equal(wp.options.some(v => v.includes("weapon:*")), false);
  assert.equal(gp.options.some(v => v.includes("tool:game:*")), false);
  assert.equal(wp.options.some(v => v.includes("Longsword +1")), false);
  assert.deepEqual(f.writes, []);
});

test("equipment indexes cannot validate mastery and tool choices from another Foundry world", async () => {
  const worldA = fixture();
  const { mastery, gaming } = with2024TraitChoices(worldA);
  const first = await planActorBuild(worldA.session, request());
  assert.ok(first.choix_requis.find(x => x.id === mastery).options.includes("Longsword (weapon:mar:longsword)"));
  assert.ok(first.choix_requis.find(x => x.id === gaming).options.includes("Playing Cards (tool:game:card)"));

  const worldB = fixture();
  with2024TraitChoices(worldB);
  const oldDoc = worldB.session.doc.bind(worldB.session);
  worldB.session.doc = async (action, type, opts = {}) => {
    const rows = await oldDoc(action, type, opts);
    if (action === "get" && type === "Item" && opts.pack === "dnd5e.equipment24" && opts.index)
      return rows.filter(row => [id("spear"), id("dice")].includes(row._id));
    return rows;
  };
  const second = await planActorBuild(worldB.session, request());
  const masteryChoices = second.choix_requis.find(x => x.id === mastery).options;
  const toolChoices = second.choix_requis.find(x => x.id === gaming).options;
  assert.deepEqual(masteryChoices, ["Spear (weapon:sim:spear)"],
    "Only base weapons present in this world's exact equipment index are eligible");
  assert.deepEqual(toolChoices, ["Dice Set (tool:game:dice)"],
    "Unavailable game sets from another world are not eligible");

  const staleChoices = await planActorBuild(worldB.session, request({ choices: {
    ...CHOICES, [mastery]: ["weapon:mar:longsword", "weapon:sim:dagger"], [gaming]: ["tool:game:card"]
  } }));
  assert.equal(staleChoices.pret, false, "Foreign-world choices must fail preview validation");
  const { handleTool } = await import("../src/server.mjs");
  const attempt = await handleTool(worldB.session, { name: "build_actor", arguments: request({
    apply: true, choices: { ...CHOICES,
      [mastery]: ["weapon:mar:longsword", "weapon:sim:dagger"], [gaming]: ["tool:game:card"] }
  }) });
  assert.equal(JSON.parse(attempt.content[0].text).simulation, true,
    "A foreign-world proficiency must not trigger a write even with apply: true");
  assert.deepEqual(worldA.writes, []);
  assert.deepEqual(worldB.writes, []);
});

test("Fighter 2024 category-scoped mastery pools expand only permitted base weapons", async () => {
  const f = fixture();
  const { mastery } = with2024TraitChoices(f, ["weapon:sim:*", "weapon:mar:*"]);
  const preview = await planActorBuild(f.session, request());
  const pending = preview.choix_requis.find(x => x.id === mastery);
  assert.ok(pending.options.includes("Longsword (weapon:mar:longsword)"), JSON.stringify(pending));
  assert.ok(pending.options.includes("Dagger (weapon:sim:dagger)"));
  assert.ok(!pending.options.some(x => x.includes("Longsword +1")));
  const valid = await planActorBuild(f.session, request({ choices: {
    ...CHOICES, [mastery]: ["weapon:mar:longsword", "weapon:sim:dagger"],
    [id("gamingSet")]: ["tool:game:dice"]
  } }));
  assert.equal(valid.pret, true, JSON.stringify(valid.choix_requis));
  const invalid = await planActorBuild(f.session, request({ choices: {
    ...CHOICES, [mastery]: ["weapon:mar:longsword", "weapon:mar:longsword"],
    [id("gamingSet")]: ["tool:game:dice"]
  } }));
  assert.equal(invalid.pret, false, "Duplicate mastery selections must be rejected");
  assert.deepEqual(f.writes, []);
});

test("a martial-only category pool never proposes simple weapons, or vice versa", async () => {
  for (const [wildcard, present, absent] of [
    ["weapon:mar:*", "weapon:mar:longsword", "weapon:sim:dagger"],
    ["weapon:sim:*", "weapon:sim:dagger", "weapon:mar:longsword"]
  ]) {
    const f = fixture();
    const { mastery } = with2024TraitChoices(f, [wildcard]);
    const p = await planActorBuild(f.session, request());
    const options = p.choix_requis.find(x => x.id === mastery).options;
    assert.ok(options.some(x => x.includes(present)), wildcard);
    assert.ok(!options.some(x => x.includes(absent)), wildcard);
    assert.deepEqual(f.writes, []);
  }
});

test("a partially filled mastery choice is missing, not invalid; Dragonchess is accepted", async () => {
  const f = fixture();
  const { mastery, gaming } = with2024TraitChoices(f);
  const p = await planActorBuild(f.session, request({ choices: {
    ...CHOICES, [mastery]: ["weapon:mar:longsword"], [gaming]: ["tool:game:chess"]
  } }));
  assert.equal(p.pret, false);
  const masteryPending = p.choix_requis.filter(x => x.id === mastery);
  assert.equal(masteryPending.length, 1);
  assert.equal(masteryPending[0].nombre, 2);
  assert.equal(masteryPending[0].aide.includes("invalid"), false);
  assert.equal(p.choix_requis.some(x => x.id === gaming), false);
  assert.deepEqual(f.writes, []);
});

test("replayed Trait values may include their already-granted proficiencies", async () => {
  const f = fixture();
  const { mastery, gaming } = with2024TraitChoices(f);
  f.sources[2].system.advancement.find(x => x._id === gaming).configuration.grants =
    ["skills:ath", "skills:itm"];
  const p = await planActorBuild(f.session, request({ choices: {
    ...CHOICES,
    [mastery]: ["weapon:mar:longsword", "weapon:sim:dagger"],
    [gaming]: ["skills:ath", "skills:itm", "tool:game:card"]
  } }));
  assert.equal(p.pret, true, JSON.stringify(p.choix_requis));
  assert.deepEqual(f.writes, []);
});

test("invalid or duplicate Trait picks block build_actor apply without creating any actor", async () => {
  const f = fixture();
  const { mastery, gaming } = with2024TraitChoices(f);
  const { handleTool } = await import("../src/server.mjs");
  for (const wrong of [["weapon:*", "weapon:mar:longsword"],
    ["weapon:mar:longsword", "weapon:mar:longsword"],
    ["weapon:mar:longsword", "weapon:mar:imaginary"],
    ["weapon:mar:longsword", "weapon:sim:dagger", "weapon:sim:spear"]]) {
    const response = await handleTool(f.session, { name: "build_actor", arguments: request({ apply: true,
      choices: { ...CHOICES, [mastery]: wrong, [gaming]: ["tool:game:*"] } }) });
    const p = JSON.parse(response.content[0].text);
    assert.equal(p.pret, false, JSON.stringify(p));
    assert.equal(p.simulation, true);
    assert.ok(p.choix_requis.some(x => x.id === mastery));
  }
  assert.deepEqual(f.writes, []);
  assert.equal(f.actors.length, 0);
});

test("mastery cannot select a weapon outside the class's actual proficiency", async () => {
  const f = fixture();
  const { mastery } = with2024TraitChoices(f);
  const proficiency = f.sources[0].system.advancement.find(x => x._id === id("weaponProfs"));
  proficiency.configuration.grants = ["weapon:sim"];
  const p = await planActorBuild(f.session, request());
  const options = p.choix_requis.find(x => x.id === mastery).options;
  assert.ok(options.includes("Dagger (weapon:sim:dagger)"));
  assert.ok(!options.some(x => x.includes("longsword")));
  assert.deepEqual(f.writes, []);
});

test("accepted equipment Trait picks grant actual mastery and gaming tool proficiency", async () => {
  const f = fixture();
  const { mastery, gaming } = with2024TraitChoices(f);
  const choices = { ...CHOICES,
    [mastery]: ["weapon:mar:longsword", "weapon:sim:dagger"], [gaming]: ["tool:game:dice"] };
  const preflight = await planActorBuild(f.session, request({ choices }));
  assert.equal(preflight.pret, true, JSON.stringify(preflight.choix_requis));
  const { handleTool } = await import("../src/server.mjs");
  const response = await handleTool(f.session, { name: "build_actor", arguments: request({ choices, apply: true }) });
  assert.equal(response.isError, undefined, JSON.stringify(response));
  assert.equal(JSON.parse(response.content[0].text).simulation, false, response.content[0].text);
  assert.equal(f.actors.length, 1);
  const actor = f.actors[0];
  assert.deepEqual(actor.system.traits.weaponProf.mastery.value.sort(), ["dagger", "longsword"]);
  assert.deepEqual(actor.system.traits.weaponProf.value.sort(), ["mar", "sim"]);
  assert.equal(actor.system.tools.dice.value, 1);
  assert.equal(actor.system.tools.dice.ability, "wis");
});

test("build preflight lists missing origins and ability scores without fetching or writing", async () => {
  const f = fixture();
  const p = await planActorBuild(f.session, { name: "New character" });
  assert.equal(p.pret, false);
  assert.equal(p.parametres_requis.length, 9);
  assert.deepEqual(f.writes, []);
});

test("2024 compendium source verification rejects 2014 and mismatched item types", async () => {
  const f = fixture();
  f.sources[1].system.source.rules = "2014";
  await assert.rejects(planActorBuild(f.session, request()), /D&D 2024/);
  f.sources[1].system.source.rules = "2024";
  f.sources[2].type = "race";
  await assert.rejects(planActorBuild(f.session, request()), /expected background/);
  assert.deepEqual(f.writes, []);
});

test("build_actor never substitutes a same-ID world-compendium item for an exact 2024 source", async () => {
  for (const field of ["class_source", "species_source", "background_source"]) {
    const f = fixture();
    const uuid = request()[field];
    const targetPack = uuid.split(".").slice(1, 3).join(".");
    const targetId = uuid.split(".").at(-1);
    const target = f.sources.find(d => d._id === targetId);
    assert.ok(target, field);
    const oldWorldData = f.session.worldData.bind(f.session);
    f.session.worldData = async () => ({ ...(await oldWorldData()), packs: [
      ...(await oldWorldData()).packs, { id: "world.shadow", type: "Item", packageName: "world" }
    ] });
    const oldDoc = f.session.doc.bind(f.session);
    f.session.doc = async (action, type, opts = {}) => {
      if (action === "get" && type === "Item" && opts.pack === "world.shadow")
        return !opts.query?._id || opts.query._id === targetId ? [structuredClone(target)] : [];
      const docs = await oldDoc(action, type, opts);
      if (action === "get" && type === "Item" && opts.pack === targetPack)
        return docs.filter(d => d._id !== targetId);
      return docs;
    };
    await assert.rejects(planActorBuild(f.session, request()), /exact.*compendium|different compendium/i,
      `${field} must not borrow a matching ID from a different pack`);
    const { handleTool } = await import("../src/server.mjs");
    const result = await handleTool(f.session, { name: "build_actor", arguments: request({ apply: true }) });
    assert.equal(result.isError, true, `${field} must fail before creating an actor`);
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.actors, []);
  }
});

test("invalid base score, level or compendium UUID is refused before mutations", async () => {
  const f = fixture();
  await assert.rejects(planActorBuild(f.session, request({ abilities: { ...ABILITIES, wis: 20 } })), /3 to 18/);
  await assert.rejects(planActorBuild(f.session, request({ level: 21 })), /1 to 20/);
  await assert.rejects(planActorBuild(f.session, request({ class_source: "Cleric" })), /Compendium/);
  assert.deepEqual(f.writes, []);
});

test("equipment and background ASI choices are required in a write-free preview", async () => {
  const f = fixture();
  const p = await planActorBuild(f.session, request({ choices: {} }));
  assert.equal(p.pret, false);
  assert.ok(p.choix_requis.some(x => x.id === `equip:${id("classEquipment")}`));
  assert.ok(p.choix_requis.some(x => x.id === id("backgroundASI")));
  assert.deepEqual(f.writes, []);
});

test("full preview succeeds with exact 2024 sources, abilities and saved choices", async () => {
  const f = fixture();
  const p = await planActorBuild(f.session, request());
  assert.equal(p.pret, true, JSON.stringify(p.choix_requis));
  assert.deepEqual(p.etapes.map(x => x.type), ["class", "race", "background"]);
  assert.deepEqual(p.caracteristiques_initiales, ABILITIES);
  assert.deepEqual(f.writes, []);
});

test("spellcasting preflight requests spell choices only with explicit spells=all", async () => {
  const f = fixture();
  f.sources[0].system.spellcasting = { progression: "full", ability: "wis" };
  f.sources[0].system.advancement.push({ _id: id("cantripScale"), type: "ScaleValue",
    configuration: { identifier: "cantrips-known", scale: { 1: { value: 2 } } } });
  const without = await planActorBuild(f.session, request());
  assert.equal(without.pret, true);
  assert.ok(without.avertissements.some(x => x.includes("not requested")));
  const withAll = await planActorBuild(f.session, request({ spells: "all" }));
  assert.equal(withAll.pret, false);
  assert.ok(withAll.choix_requis.some(x => x.id === "spells:cantrips"));
  assert.deepEqual(f.writes, []);
});

test("spells:* choices with spells=none are disclosed as ignored, not applied implicitly", async () => {
  const f = fixture();
  const p = await planActorBuild(f.session, request({ choices: {
    ...CHOICES, "spells:cantrips": [source("dnd5e.spells24", "light")]
  } }));
  assert.equal(p.pret, true);
  assert.ok(p.avertissements.some(x => x.includes("ignored")));
  assert.deepEqual(f.writes, []);
});

test("build_actor applies to a new actor and preserves existing actors", async () => {
  const f = fixture();
  const original = { _id: id("original"), name: "Existing hero", type: "character", items: [],
    system: { abilities: { str: { value: 9 } } } };
  f.actors.push(original);
  const unchanged = structuredClone(original);
  const { handleTool } = await import("../src/server.mjs");
  const preview = await handleTool(f.session, { name: "build_actor", arguments: request() });
  assert.equal(preview.isError, undefined, JSON.stringify(preview));
  assert.equal(JSON.parse(preview.content[0].text).pret, true);
  assert.deepEqual(f.writes, []);
  const applied = await handleTool(f.session, { name: "build_actor", arguments: request({ apply: true }) });
  assert.equal(applied.isError, undefined, JSON.stringify(applied));
  const result = JSON.parse(applied.content[0].text);
  assert.equal(result.simulation, false, JSON.stringify(result));
  assert.equal(result.niveau, 2);
  assert.equal(f.actors.length, 2);
  assert.deepEqual(f.actors[0], unchanged);
  assert.equal(f.actors[1].system.abilities.con.value, 13);
  assert.equal(f.actors[1].system.abilities.wis.value, 17);
  assert.equal(f.actors[1].system.currency.gp, 50);
  assert.deepEqual(f.actors[1].items.filter(x => ["class", "race", "background"].includes(x.type))
    .map(x => x.type), ["class", "race", "background"]);
});

test("build_actor refuses to create while required equipment choice is unresolved", async () => {
  const f = fixture();
  const { handleTool } = await import("../src/server.mjs");
  const res = await handleTool(f.session, { name: "build_actor", arguments: request({ apply: true, choices: {} }) });
  const p = JSON.parse(res.content[0].text);
  assert.equal(p.simulation, true);
  assert.ok(p.choix_requis.length);
  assert.deepEqual(f.writes, []);
  assert.equal(f.actors.length, 0);
});

test("partial build failure identifies the recoverable target without deleting actors", async () => {
  const f = fixture();
  f.failOnItemCreate = true;
  const { handleTool } = await import("../src/server.mjs");
  const res = await handleTool(f.session, { name: "build_actor", arguments: request({ apply: true }) });
  const p = JSON.parse(res.content[0].text);
  assert.match(p.erreur, /Mocked item-create failure/);
  assert.equal(p.acteur_partiel.name, "New 2024 Cleric");
  assert.equal(f.actors.length, 1);
  assert.equal(f.writes.some(x => x.action === "delete"), false);
});

test("duplicate target names are rejected before applying any changes", async () => {
  const f = fixture();
  f.actors.push({ _id: id("existing"), name: "new 2024 cleric", type: "character", items: [] });
  const { handleTool } = await import("../src/server.mjs");
  const res = await handleTool(f.session, { name: "build_actor", arguments: request({ apply: true }) });
  assert.equal(res.isError, true);
  assert.deepEqual(f.writes, []);
});

test("preflight counts cantrip bonuses from granted features (e.g. Thaumaturge) like the created actor", async () => {
  const f = fixture();
  withSelectedSpellsAndGear(f);
  f.sources[0].system.spellcasting = { progression: "full", ability: "wis" };
  f.sources[0].system.advancement.push({ _id: id("cantripScale"), type: "ScaleValue",
    configuration: { identifier: "cantrips-known", scale: { 1: { value: 1 } } } });
  const featUuid = source("dnd5e.classes24", "thaumaturge");
  f.sources.push({ _id: id("thaumaturge"), name: "Divine Order: Thaumaturge", type: "feat",
    _stats: { compendiumSource: featUuid },
    effects: [{ _id: id("thaumEffect"), name: "Thaumaturge", disabled: false,
      system: { changes: [{ key: `system.scale.${f.sources[0].system.identifier}.cantrips-known.value`, type: "add", value: 1 }] } }],
    system: { source: { rules: "2024" }, advancement: [] } });
  f.sources[0].system.advancement.push({ _id: id("thaumGrant"), type: "ItemGrant", level: 1,
    configuration: { items: [{ uuid: featUuid }] } });
  const p = await planActorBuild(f.session, request({ spells: "selected" }));
  const cantrips = p.choix_requis.find(x => x.id === "spells:cantrips");
  assert.ok(cantrips, JSON.stringify(p.choix_requis.map(x => x.id)));
  assert.equal(cantrips.nombre, 2);
  assert.deepEqual(f.writes, []);
});

test("a Wizard build applies unprepared spellbook entries without failing the selected-spell check", async () => {
  const f = fixture();
  const { bless, cure, command } = withSelectedSpellsAndGear(f);
  const cls = f.sources[0];
  cls.system.identifier = "wizard";
  cls.system.spellcasting = { progression: "full", ability: "int" };
  cls.system.advancement.find(a => a._id === id("preparedScale")).configuration.scale = { 1: { value: 2 } };
  const extra = ["bookOne", "bookTwo", "bookThree"].map(n => source("dnd5e.spells24", n));
  for (const [n, uuid] of extra.entries())
    f.sources.push({ _id: uuid.split(".").at(-1), _stats: { compendiumSource: uuid }, name: `Book ${n}`, type: "spell",
      system: { source: { rules: "2024" }, advancement: [], level: 1, identifier: `book-${n}`, method: "spell" } });
  const oldDoc = f.session.doc.bind(f.session);
  f.session.doc = async (action, type, opts = {}) => action === "get" && type === "JournalEntry" && opts.pack === "dnd5e.content24"
    ? [{ pages: [{ type: "spells", system: { type: "class", identifier: "wizard", spells: [bless, cure, command, ...extra] } }] }]
    : oldDoc(action, type, opts);
  const { handleTool } = await import("../src/server.mjs");
  const response = await handleTool(f.session, { name: "build_actor", arguments: request({ level: 1,
    spells: "selected", choices: { ...CHOICES, "spells:prepared": [bless, cure], "spells:spellbook": [command, ...extra] }, apply: true }) });
  const result = JSON.parse(response.content[0].text);
  assert.equal(result.simulation, false, JSON.stringify(result));
  const spells = f.actors[0].items.filter(i => i.type === "spell");
  assert.equal(spells.length, 6);
  assert.equal(spells.filter(i => i.system.prepared === 1).length, 2);
  assert.equal(spells.filter(i => i.system.prepared === 0).length, 4);
});

test("a cantrip chosen through a class feature counts toward the raised class cantrip limit", async () => {
  const f = fixture();
  const { bless } = withSelectedSpellsAndGear(f);
  const clsId = f.sources[0].system.identifier;
  f.sources[0].system.spellcasting = { progression: "full", ability: "wis" };
  f.sources[0].system.advancement.push({ _id: id("cantripScale"), type: "ScaleValue",
    configuration: { identifier: "cantrips-known", scale: { 1: { value: 2 } } } });
  const sparkUuid = source("dnd5e.spells24", "sparkCantrip");
  f.sources.push({ _id: id("sparkCantrip"), name: "Spark", type: "spell", _stats: { compendiumSource: sparkUuid },
    system: { source: { rules: "2024" }, advancement: [], level: 0, identifier: "spark", method: "spell" } });
  const featUuid = source("dnd5e.classes24", "orderMagician");
  const choiceId = id("magicianChoice");
  f.sources.push({ _id: id("orderMagician"), name: "Fixture Order", type: "feat", _stats: { compendiumSource: featUuid },
    effects: [{ _id: id("orderEffect"), name: "Order", disabled: false,
      system: { changes: [{ key: `system.scale.${clsId}.cantrips-known.value`, type: "add", value: 1 }] } }],
    system: { source: { rules: "2024" }, type: { value: "class" }, advancement: [{ _id: choiceId, type: "ItemChoice", level: 0,
      configuration: { type: "spell", choices: { 0: { count: 1 } }, pool: [{ uuid: sparkUuid }], allowDrops: false,
        restriction: { level: "0" }, spell: { method: "spell", prepared: 0 } } }] } });
  f.sources[0].system.advancement.push({ _id: id("orderGrant"), type: "ItemGrant", level: 1,
    configuration: { items: [{ uuid: featUuid }] } });
  const p = await planActorBuild(f.session, request({ spells: "selected", choices: { ...CHOICES, [choiceId]: [sparkUuid] } }));
  const cantrips = p.choix_requis.find(x => x.id === "spells:cantrips");
  assert.ok(cantrips, JSON.stringify(p.choix_requis.map(x => x.id)));
  assert.equal(cantrips.nombre, 2, "2 base + 1 from the effect, minus the 1 already chosen through the feature");
  assert.deepEqual(f.writes, []);
  void bless;
});

test("permanently granted class cantrips only fill an effect bonus, never ordinary picks", async () => {
  for (const [withEffect, expected] of [[true, 2], [false, 2]]) {
    const f = fixture();
    withSelectedSpellsAndGear(f);
    const clsId = f.sources[0].system.identifier;
    f.sources[0].system.spellcasting = { progression: "full", ability: "wis" };
    f.sources[0].system.advancement.push({ _id: id("cantripScale"), type: "ScaleValue",
      configuration: { identifier: "cantrips-known", scale: { 1: { value: 2 } } } });
    const wispUuid = source("dnd5e.spells24", "wispCantrip");
    f.sources.push({ _id: id("wispCantrip"), name: "Wisp", type: "spell", _stats: { compendiumSource: wispUuid },
      system: { source: { rules: "2024" }, advancement: [], level: 0, identifier: "wisp", method: "spell" } });
    // An ordinary class cantrip whose compendium data stores prepared = 2 is still an ordinary pick.
    f.sources.at(-1).system.prepared = 2;
    const featUuid = source("dnd5e.classes24", "grantFeature");
    f.sources.push({ _id: id("grantFeature"), name: "Fixture Grant", type: "feat", _stats: { compendiumSource: featUuid },
      effects: withEffect ? [{ _id: id("grantEffect"), name: "Grant", disabled: false,
        system: { changes: [{ key: `system.scale.${clsId}.cantrips-known.value`, type: "add", value: 1 }] } }] : [],
      system: { source: { rules: "2024" }, type: { value: "class" }, advancement: [{ _id: id("wispGrant"), type: "ItemGrant", level: 0,
        configuration: { items: [{ uuid: wispUuid }], spell: { method: "spell", prepared: 2 } } }] } });
    f.sources[0].system.advancement.push({ _id: id("featureGrant"), type: "ItemGrant", level: 1,
      configuration: { items: [{ uuid: featUuid }] } });
    const p = await planActorBuild(f.session, request({ spells: "selected" }));
    const cantrips = p.choix_requis.find(x => x.id === "spells:cantrips");
    assert.equal(cantrips?.nombre, expected, `effect=${withEffect}: ${JSON.stringify(p.choix_requis.map(x => [x.id, x.nombre]))}`);
    assert.deepEqual(f.writes, []);
  }
});

test("an ordinary class cantrip with a stored always-prepared flag still consumes a pick on an existing actor", async () => {
  const { classCantripsNeeded } = await import("../src/spells.mjs");
  const cls = { system: { advancement: [{ type: "ScaleValue", configuration: { identifier: "cantrips-known", scale: { 1: { value: 3 } } } }] } };
  const actor = { items: [
    { type: "spell", system: { level: 0, sourceClass: "druid", prepared: 2 } },
    { type: "spell", system: { level: 0, sourceClass: "druid", prepared: 2 }, flags: { dnd5e: { advancementOrigin: "sub.grant" } } }] };
  assert.equal(classCantripsNeeded(actor, cls, "druid", 1).need, 2, "the stored flag is not a grant; the advancement-made one is");
});

test("strict build refuses a missing mandatory feature without creating an actor",async()=>{
  const f=fixture();
  f.sources[0].system.advancement.push({_id:id("missingGrant"),type:"ItemGrant",level:1,configuration:{items:[{uuid:source("dnd5e.classes24","missingFeature")}]},value:{}});
  const p=await planActorBuild(f.session,request());
  assert.equal(p.pret,false);
  assert.ok(p.choix_requis.some(x=>x.type==="MissingRequiredGrant"));
  assert.deepEqual(f.writes,[]);
});

test("strict build refuses incomplete imported class before preview can select a different root",async()=>{
  const f=fixture();
  const cls=f.sources[0];
  const pack="world.importedclasses";
  const uuid=source(pack,"cleric24");
  cls._stats.compendiumSource=uuid;
  cls.flags={plutonium:{source:"XPHB"}};
  cls.system.source={rules:"2024",book:"PHB 2024"};
  const world=f.session.worldData.bind(f.session);
  f.session.worldData=async()=>({packs:[...(await world()).packs,{id:pack,type:"Item",packageName:"world"}]});
  await assert.rejects(planActorBuild(f.session,request({class_source:uuid})),/Incomplete 2024 class/);
  assert.deepEqual(f.writes,[]);
});
