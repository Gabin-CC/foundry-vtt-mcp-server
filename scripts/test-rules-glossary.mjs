// French->English glossary coverage: _id-keyed Babele entries, standalone
// name files (GLOSSARY_SOURCES), candidate ranking and label languages.
// Synthetic fixtures only: names, invented ids, no rulebook text.
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.NO_LISTEN = "1";
const { buildGlossary, candidateRank, frenchTermsIn, loadGlossary, standalonePairs, translateQuery, labelPairs } =
  await import("../src/rules/rules-glossary.mjs");
const { rulesGlossary } = await import("../src/rules-api.mjs");

const dir = await mkdtemp(path.join(os.tmpdir(), "foundry-rules-glossary-"));
after(async () => { await rm(dir, { recursive: true, force: true }); });

// Two translation sources per pack, like TRANSLATION_SOURCES.
const sources = {
  "world.capacites-de-classe": [
    { entries: { "Zz00Bladesinger1": { name: "Chantelame" } } }
  ],
  "world.monstres": [
    { entries: { "Mm00Fixture00001": { name: "Gobelin de test" }, "Mm00Unknown00001": { name: "Inconnu sans index" } } }
  ],
  "dnd5e.spells24": [
    { entries: { "Acid Splash": { name: "Aspersion acide" }, "Shield": { name: "Shield" } } },
    { entries: { "Shield": { name: "Bouclier" } } }
  ],
  "dnd5e.monsterfeatures24": [
    { entries: { "Acid Spray": { name: "Aspersion acide" }, "Spellcasting": { name: "Incantation" } } }
  ],
  "dnd5e.effects": [{ entries: { "Dashing": { name: "Foncer" } } }],
  "dnd5e.content24": [{ entries: { "Rules Glossary": { name: "Glossaire", pages: {
    "Dash": { name: "Foncer" }, "Casting Spells": { name: "Incantation" },
    "Hit Point Dice": { name: "Dés de vie" } } } } }]
};
const indexes = {
  "world.capacites-de-classe": [{ _id: "Zz00Bladesinger1", name: "Bladesinger", type: "subclass" }],
  "world.monstres": [{ _id: "Mm00Fixture00001", name: "Test Goblin", type: "npc" }]
};
const english = { DND5E: { HitDice: "Hit Dice", ConCharmed: "Charmed",
  Language: { Label: "Language", Language: { Draconic: "Draconic", DeepSpeech: "Deep Speech", Common: "Common" } },
  Feature: { SupernaturalGift: { Charm: "Charm" } }, ToolCheck: "Tool Check", ToolThieves: "Thieves' Tools" } };
const french = { DND5E: { HitDice: "Dés de vie", ConCharmed: "Charmé",
  Language: { Label: "Langue", Language: { Draconic: "Draconique", DeepSpeech: "Profond", Common: "Commun" } },
  Feature: { SupernaturalGift: { Charm: "Charme" } }, ToolCheck: "Jet avec un outil", ToolThieves: "Outils de voleur" } };
const standaloneFile = { entries: [
  { en: "Song of Victory", fr: "Chant de victoire", type: "subclassFeature", source: "Fixture", origin: "test" },
  { en: "Untranslated Thing", fr: "Untranslated Thing", type: "feat", source: "Fixture", origin: "test" }
] };
const absolute = path.join(dir, "fr-en.json");
await writeFile(absolute, JSON.stringify({ entries: [{ en: "Fixture Boon", fr: ["Faveur de test", "Don de test"], type: "feat" }] }));

const indexCalls = [];
const warnings = [];
const load = (extra = {}) => loadGlossary({
  packIds: Object.keys(sources),
  translationFiles: async id => sources[id] || [],
  packIndex: async id => { indexCalls.push(id); return indexes[id] || []; },
  fetchJson: async file => file.endsWith("/en.json") ? english : file.endsWith("fr.json") ? french
    : file === "modules/fixture-module/glossary/fr-en.json" ? standaloneFile : null,
  readJson: async file => file === absolute ? JSON.parse(JSON.stringify({ entries: [{ en: "Fixture Boon", fr: ["Faveur de test", "Don de test"], type: "feat" }] })) : null,
  glossarySources: ["fixture-module/glossary/fr-en.json", absolute, "missing-module/none.json"],
  labelFiles: { en: "systems/x/en.json", fr: ["modules/x/fr.json"] },
  warn: message => warnings.push(message),
  ...extra
});
const glossary = await load();

test("_id-keyed Babele entries resolve through the pack index", () => {
  assert.equal(glossary.terms.get("chantelame").en, "Bladesinger");
  assert.equal(glossary.terms.get("chantelame").type, "subclass");
  assert.equal(translateQuery("chantelame", glossary).query_en, "Bladesinger");
  assert.equal(glossary.terms.get("gobelin de test").en, "Test Goblin");
  assert.equal(glossary.terms.has("inconnu sans index"), false, "an unresolved _id key is skipped");
  assert.deepEqual(indexCalls.sort(), ["world.capacites-de-classe", "world.monstres"],
    "only packs keyed by _id are indexed");
});

test("GLOSSARY_SOURCES standalone files: module-relative, absolute, missing = warning", () => {
  assert.equal(glossary.terms.get("chant de victoire").en, "Song of Victory");
  assert.equal(translateQuery("Chant de victoire", glossary).query_en, "Song of Victory");
  assert.equal(glossary.terms.get("faveur de test").en, "Fixture Boon");
  assert.equal(glossary.terms.get("don de test").en, "Fixture Boon");
  assert.equal(glossary.terms.has("untranslated thing"), false);
  assert.ok(warnings.some(w => w.includes("missing-module/none.json")));
  assert.deepEqual(standalonePairs({ entries: { "Aid": { name: "Aide" } } }),
    [{ en: "Aid", fr: "Aide", kind: "glossary" }], "Babele-style files are accepted too");
  assert.deepEqual(standalonePairs(null), []);
});

test("ambiguous French terms rank rules, spells and class content before monster features", () => {
  const splash = translateQuery("aspersion acide", glossary);
  assert.equal(splash.matches[0].en, "Acid Splash");
  assert.deepEqual(splash.matches[0].alternatives, ["Acid Spray"]);
  assert.equal(splash.query_en, "Acid Splash", "a lower-ranked alternative is not searched");
  assert.equal(translateQuery("foncer", glossary).query_en, "Dash");
  assert.equal(translateQuery("incantation", glossary).query_en, "Casting Spells");
  assert.equal(translateQuery("charmé", glossary).query_en, "Charmed", "condition before supernatural gift");
  const dice = translateQuery("dés de vie", glossary);
  assert.equal(dice.matches[0].en, "Hit Dice");
  assert.equal(dice.query_en, "Hit Dice Hit Point Dice", "same-rank rule names are both searched");
  // Character options of different ranks are all searched; the best-ranked leads.
  const asi = buildGlossary([{ en: "Ability Score Improvement", fr: "Amélioration de caractéristique", kind: "dnd5e.feats24" },
    { en: "Enhance Ability", fr: "Amélioration de caractéristique", kind: "dnd5e.spells24" },
    { en: "Monster Boost", fr: "Amélioration de caractéristique", kind: "dnd5e.monsterfeatures24" }]);
  const both = translateQuery("amélioration de caractéristique", asi);
  assert.equal(both.query_en, "Enhance Ability Ability Score Improvement");
  assert.deepEqual(both.matches[0].also, ["Ability Score Improvement"]);
  assert.deepEqual(frenchTermsIn("an Ability Score Improvement fixture", both.matches),
    [{ en: "Ability Score Improvement", fr: "Amélioration de caractéristique" }]);
  assert.ok(candidateRank({ kind: "dnd5e.spells24" }) < candidateRank({ kind: "dnd5e.monsterfeatures24" }));
  assert.ok(candidateRank({ kind: "glossary", type: "spell" }) < candidateRank({ kind: "glossary", type: "monster" }));
  assert.equal(candidateRank({ kind: "world.capacites-de-classe", type: "feat" }), 2);
});

test("a name left in English by one source does not hide another source's French name", () => {
  assert.equal(glossary.terms.get("bouclier").en, "Shield");
  assert.equal(glossary.terms.has("shield"), false);
  // A "French" term that is itself an English name keeps the typed words too.
  const g = buildGlossary([{ en: "Clothes, Fine", fr: "Fine Clothes", kind: "dnd5e.equipment24" },
    { en: "Fine Clothes", fr: "Beaux habits", kind: "dnd5e.items" }]);
  assert.equal(translateQuery("fine clothes", g).query_en, "fine clothes Clothes, Fine");
  assert.equal(translateQuery("beaux habits", g).query_en, "Fine Clothes");
});

test("label languages, tools and feature types are glossary entries; UI strings are not", () => {
  assert.equal(glossary.terms.get("draconique").en, "Draconic");
  assert.equal(glossary.terms.get("profond").en, "Deep Speech");
  assert.equal(glossary.terms.get("commun").en, "Common");
  assert.equal(glossary.terms.get("outils de voleur").en, "Thieves' Tools");
  assert.equal(glossary.terms.has("langue"), false, "the Language field label is UI");
  assert.equal(glossary.terms.has("jet avec un outil"), false, "Tool Check is UI");
  assert.deepEqual(labelPairs({ DND5E: { FACILITY: { Types: { Special: { Smithy: "Smithy", Label: { one: "Special Facility" } } } } } },
    { DND5E: { FACILITY: { Types: { Special: { Smithy: "Forge", Label: { one: "Extension spéciale" } } } } } }),
  [{ en: "Smithy", fr: "Forge", kind: "label", type: "facility" }]);
});

test("index failures and timeouts only drop the _id-keyed entries", async () => {
  const slow = await load({ packIndex: () => new Promise(() => {}), indexTimeoutMs: 20 });
  assert.equal(slow.terms.has("chantelame"), false);
  assert.equal(slow.terms.get("aspersion acide").en, "Acid Splash");
  const broken = await load({ packIndex: async () => { throw new Error("down"); } });
  assert.equal(broken.terms.has("chantelame"), false);
  assert.equal(broken.terms.get("chant de victoire").en, "Song of Victory");
});

test("rulesGlossary passes packIndex and glossary sources to the loader", async () => {
  let seen = null;
  const packIndex = async () => [];
  await rulesGlossary(["fixture.pack"], { packIndex, glossarySources: ["a/b.json"],
    load: async options => { seen = options; return buildGlossary([{ en: "Aid", fr: "Aide" }]); } });
  assert.equal(seen.packIndex, packIndex);
  assert.deepEqual(seen.glossarySources, ["a/b.json"]);
  assert.equal(typeof seen.translationFiles, "function");
  assert.equal(typeof seen.readJson, "function");
});
