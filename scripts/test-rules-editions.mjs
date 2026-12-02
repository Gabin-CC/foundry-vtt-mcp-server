// Rules editions + French->English query mapping. Fictitious fixtures only:
// invented book names and invented sentences, no rulebook text.
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const dir = await mkdtemp(path.join(os.tmpdir(), "foundry-rules-editions-"));
const indexPath = path.join(dir, "rules-index.json");
const accessPath = path.join(dir, "access.json");
const editionsPath = path.join(dir, "editions.json");
process.env.NO_LISTEN = "1";
process.env.RULES_INDEX_PATH = indexPath;
process.env.RULES_ACCESS_FILE = accessPath;
const { SOURCE_SHA256, validateEditions, parseEditionFilter, sourceEdition, EDITIONS } =
  await import("../src/rules/rules.mjs");
const { rulesQuery, rulesSearch2024, rulesGlossary } = await import("../src/rules-api.mjs");
const { buildGlossary, babelePairs, labelPairs, loadGlossary, translateQuery, frenchTermsIn,
  normalizeTerm, orderGlossaryPacks } = await import("../src/rules/rules-glossary.mjs");

const NEW = "Fictional Core 2024.pdf";
const OLD = "Fictional Almanac 2014.pdf";
const UNCLASSIFIED = "Fictional Gazetteer.pdf";
const index = {
  version: "5.2.1", pdf_sha256: SOURCE_SHA256,
  private_sources: [NEW, OLD, UNCLASSIFIED].map((name, i) => ({ name, sha256: String(i + 1).repeat(64) })),
  pages: [
    { source: "srd", page: 10, language: "en", text: "Grappled\nA grappled creature in this fixture cannot move away from the grappler." },
    { source: NEW, page: 248, language: "en", text: "Aura of Vitality\nLevel 3 Evocation (Cleric, Druid, Paladin)\nA fixture glow restores hit points to one creature each turn." },
    { source: NEW, page: 110, language: "en", text: "Paladin aura paladin aura Cleric Druid paladin aura notes for an invented paladin order with an aura of courage and an aura of warding." },
    { source: NEW, page: 91, language: "en", text: "Second Wind\nThe invented fighter draws a fixture breath and regains a few hit points." },
    { source: OLD, page: 33, language: "en", text: "Aura of Vitality\nThis older fixture version of the glow heals a creature each turn (Cleric, Druid, Paladin)." },
    { source: UNCLASSIFIED, page: 5, language: "en", text: "A gazetteer fixture about distant hills and an aura of vitality in the old forest." }
  ]
};
await writeFile(indexPath, JSON.stringify(index));
await writeFile(accessPath, JSON.stringify({ version: 1, rules_for_all: [NEW] }));
await writeFile(editionsPath, JSON.stringify({ version: 1, editions: { [NEW]: "2024", "Fictional Almanac 2014": "2014" } }));

// Fake translation modules: Babele files keyed by English names (and one _id key).
const packs = {
  "dnd5e.spells24": { entries: { "Aura of Vitality": { name: "Aura de vitalité" }, "Aid": { name: "Aide" } } },
  "dnd5e.classes24": { entries: { "Cleric": { name: "Clerc" }, "Druid": { name: "Druide" }, "Paladin": { name: "Paladin" },
    "Second Wind": { name: "Second souffle" }, "Ab12Cd34Ef56Gh78": { name: "Entrée par identifiant" } } },
  "dnd5e.content24": { entries: { "Rules Glossary": { name: "Glossaire", pages: { "Heroic Inspiration": { name: "Inspiration héroïque" } } } } },
  "dnd5e.spells": { entries: { "Aura of Vitality": { name: "Aura de vitalité" }, "Aid": { name: "Aide (2014)" } } }
};
const english = { DND5E: { ConGrappled: "Grappled", SkillAcr: "Acrobatics", Save: "Save", DAMAGE: { Type: { Fire: "Fire" } } } };
const french = { "DND5E.ConGrappled": "Agrippé", "DND5E.SkillAcr": "Acrobaties", "DND5E.Save": "Sauvegarder", "DND5E.DAMAGE.Type.Fire": "Feu" };
const fakeLoad = options => loadGlossary({ ...options,
  translationFile: async id => packs[id] || null, translationFiles: undefined, packIndex: undefined,
  fetchJson: async file => file.includes("/en.json") ? english : file.includes("fr.json") ? french : null });
const glossary = await fakeLoad({ packIds: Object.keys(packs), labelFiles: { en: "systems/x/en.json", fr: ["modules/x/fr.json"] } });
const query = (name, args, role = 4, extra = {}) => rulesQuery(name, args,
  { foundryRole: role, indexPath, accessPath, editionsPath, glossary, ...extra });

test("editions file is validated and defaults to unknown; SRD is 2024 in code", () => {
  assert.deepEqual(EDITIONS, ["2024", "2014", "2014-compatible", "unknown"]);
  const editions = validateEditions({ version: 1, editions: { "A.pdf": "2014-compatible", B: "2024" } });
  assert.deepEqual(editions, { "A.pdf": "2014-compatible", "B.pdf": "2024" });
  assert.equal(sourceEdition("srd", {}), "2024");
  assert.equal(sourceEdition("C.pdf", editions), "unknown");
  assert.throws(() => validateEditions({ version: 1, editions: { "A.pdf": "5e" } }), /Invalid rules edition/);
  assert.throws(() => validateEditions({ version: 1, editions: { "../x.pdf": "2024" } }), /Invalid rules edition/);
  assert.throws(() => validateEditions({ version: 2, editions: {} }), /Invalid rules editions file/);
  assert.equal(parseEditionFilter("all"), null);
  assert.deepEqual([...parseEditionFilter("2014, 2014-compatible")], ["2014", "2014-compatible"]);
  assert.deepEqual([...parseEditionFilter(["2024"])], ["2024"]);
  assert.throws(() => parseEditionFilter("2025"), /Invalid edition filter/);
});

test("rules_list_sources and rules_read_page report each book's edition", async () => {
  const sources = await query("rules_list_sources", {});
  assert.deepEqual(sources.map(s => [s.id, s.edition]),
    [["srd", "2024"], [NEW, "2024"], [OLD, "2014"], [UNCLASSIFIED, "unknown"]]);
  const missing = await query("rules_list_sources", {}, 4, { editionsPath: path.join(dir, "none.json") });
  assert.deepEqual(missing.map(s => s.edition), ["2024", "unknown", "unknown", "unknown"]);
  assert.equal((await query("rules_read_page", { source: OLD, page: 33 })).edition, "2014");
  assert.equal((await query("rules_read_page", { page: 10 })).edition, "2024");
});

test("glossary: accent/case-insensitive, multi-word first, id keys and UI labels skipped", () => {
  assert.equal(normalizeTerm("  AURA de Vitalité "), "aura de vitalite");
  assert.equal(glossary.terms.get("aura de vitalite").en, "Aura of Vitality");
  assert.equal(glossary.terms.get("agrippe").en, "Grappled");
  assert.equal(glossary.terms.get("inspiration heroique").en, "Heroic Inspiration");
  assert.equal(glossary.terms.has("entree par identifiant"), false, "Babele _id keys are not English names");
  assert.equal(glossary.terms.has("sauvegarder"), false, "UI labels are not rule terms");
  assert.equal(glossary.terms.has("paladin"), false, "identical names need no mapping");
  assert.deepEqual(orderGlossaryPacks(["dnd5e.spells", "world.x", "dnd5e.spells24"]),
    ["dnd5e.spells24", "world.x", "dnd5e.spells"]);
  const t = translateQuery("aura de vitalité clerc druide paladin", glossary);
  assert.equal(t.query_en, "Aura of Vitality Cleric Druid paladin");
  assert.deepEqual(t.matches.map(m => m.fr), ["Aura de vitalité", "Clerc", "Druide"]);
  assert.equal(translateQuery("AURA DE VITALITE", glossary).query_en, "Aura of Vitality");
  assert.equal(translateQuery("Second souffle", glossary).query_en, "Second Wind");
  assert.equal(translateQuery("grappled condition", glossary).translated, false, "English passes through");
  const both = translateQuery("agrippé", glossary, { isEnglishWord: word => word === "agrippe" });
  assert.equal(both.query_en, "agrippe Grappled", "a French word also found in the corpus is kept");
  assert.deepEqual(frenchTermsIn("Aura of Vitality heals (Cleric)", t.matches),
    [{ en: "Aura of Vitality", fr: "Aura de vitalité" }, { en: "Cleric", fr: "Clerc" }]);
  const direct = buildGlossary([...babelePairs({ X: { name: "Iks" } }, "p"),
    ...labelPairs({ DND5E: { ConProne: "Prone" } }, { DND5E: { ConProne: "À terre" } })]);
  assert.equal(direct.terms.get("a terre").en, "Prone");
});

test("a French spell query finds the 2024 spell page, restricted by edition", async () => {
  const reply = await query("rules_search", { query: "aura de vitalité clerc druide paladin", edition: "2024" });
  assert.equal(reply.query_en, "Aura of Vitality Cleric Druid paladin");
  assert.deepEqual(reply.edition, ["2024"]);
  assert.equal(reply.results[0].source_id, NEW);
  assert.equal(reply.results[0].page, 248);
  assert.equal(reply.results[0].edition, "2024");
  assert.deepEqual(reply.results[0].fr_terms.map(t => t.fr), ["Aura de vitalité", "Clerc", "Druide"]);
  assert.ok(reply.results.every(r => r.edition === "2024"));
  const any = await query("rules_search", { query: "aura de vitalité" });
  assert.deepEqual(any.results.map(r => r.edition).sort(), ["2014", "2024", "unknown"]);
  const old = await query("rules_search", { query: "aura de vitalité", edition: "2014,2014-compatible" });
  assert.deepEqual(old.results.map(r => [r.source_id, r.page]), [[OLD, 33]]);
});

test("feature and condition names: Second souffle and Agrippé", async () => {
  const wind = await query("rules_search", { query: "Second souffle", edition: "2024" });
  assert.equal(wind.query_en, "Second Wind");
  assert.deepEqual([wind.results[0].source_id, wind.results[0].page], [NEW, 91]);
  const grappled = await query("rules_search", { query: "Agrippé", edition: ["2024"] });
  assert.equal(grappled.query_en, "Grappled");
  assert.equal(grappled.results[0].source_id, "srd");
  assert.deepEqual(grappled.results[0].fr_terms, [{ en: "Grappled", fr: "Agrippé" }]);
});

test("players keep their book allowlist under an edition filter; bad filters are rejected", async () => {
  const player = await query("rules_search", { query: "aura de vitalité", edition: "2014" }, 1);
  assert.deepEqual(player.results, [], "a GM-only 2014 book stays hidden");
  await assert.rejects(query("rules_search", { query: "aura", edition: "5e" }), /Invalid edition filter/);
  await assert.rejects(query("rules_search", { query: "aura", edition: 2024 }), /Invalid rules search/);
});

test("rulesSearch2024 helper and glossary failures", async () => {
  const reply = await rulesSearch2024("Aura of Vitality", { foundryRole: 4, indexPath, accessPath, editionsPath });
  assert.ok(reply.results.length && reply.results.every(r => r.edition === "2024"));
  const broken = await query("rules_search", { query: "aura of vitality" }, 4,
    { glossary: async () => { throw new Error("offline"); } });
  assert.equal(broken.query_en, "aura of vitality");
  assert.ok(broken.results.length);
});

test("rulesGlossary caches per pack list and never throws", async () => {
  let calls = 0;
  const load = async options => { calls++; return fakeLoad(options); };
  const first = await rulesGlossary(["dnd5e.spells24"], { load });
  const second = await rulesGlossary(["dnd5e.spells24"], { load });
  assert.equal(first, second);
  assert.equal(calls, 1);
  await rulesGlossary(["dnd5e.classes24"], { load });
  assert.equal(calls, 2);
  assert.equal(await rulesGlossary(["x"], { load: async () => { throw new Error("down"); } }), null);
});

after(async () => { await rm(dir, { recursive: true, force: true }); });

test("more than thirty private books preserve edition filtering and explicit overrides", async () => {
  const { validateIndex, listRuleSources, searchRules, readRulePage } = await import("../src/rules/rules.mjs");
  const private_sources = Array.from({ length: 42 }, (_, i) => ({
    name: `Fixture ${i}.pdf`, sha256: "a".repeat(64), edition: i % 2 ? "2014" : "2024"
  }));
  const corpus = validateIndex({ version: "5.2.1", pdf_sha256: SOURCE_SHA256, private_sources,
    pages: [{ source: "srd", page: 1, language: "en", text: "Public fixture" },
      ...private_sources.map(({ name }) => ({ source: name, page: 1, language: "en", text: "Fictional shimmering lantern" }))] });
  assert.equal(listRuleSources(corpus).length, 43);
  const hits = searchRules(corpus, "shimmering lantern", { edition: "2024" }).results;
  assert.ok(hits.length > 0);
  assert.ok(hits.every(hit => hit.edition === "2024"));
  assert.equal(readRulePage(corpus, 1, "Fixture 41.pdf").edition, "2014");
  assert.equal(readRulePage(corpus, 1, "Fixture 41.pdf", { editions: { "Fixture 41.pdf": "2024" } }).edition, "2024");
  assert.throws(() => validateIndex({ ...corpus, private_sources: [...private_sources, private_sources[0]] }));
});
