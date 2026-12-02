// 5etools JSON rule sources (book-*.json / adventure-*.json) and packed
// sidecar postings. Fictitious fixtures only: invented ids and sentences,
// no rulebook text.
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const dir = await mkdtemp(path.join(os.tmpdir(), "foundry-rules-json-"));
const indexPath = path.join(dir, "rules-index.json");
const accessPath = path.join(dir, "access.json");
const editionsPath = path.join(dir, "editions.json");
process.env.NO_LISTEN = "1";
process.env.RULES_INDEX_PATH = indexPath;
process.env.RULES_ACCESS_FILE = accessPath;
const { SOURCE_SHA256, SEARCH_SIDECAR_NAME, validRulesSource, validPdfName, validateEditions,
  validateIndex, listRuleSources, readRulePage, searchRules, loadRules, tokens } =
  await import("../src/rules/rules.mjs");
const { buildSearchData, isSearchDataShape, rankSearchData } = await import("../src/rules/rules-search.mjs");
const { validateAccessPolicy, visibleRulesIndex } = await import("../src/rules/rules-access.mjs");
const { rulesQuery } = await import("../src/rules-api.mjs");

after(() => rm(dir, { recursive: true, force: true }));

const BOOK = "book-zzcore.json";
const ADVENTURE = "adventure-zzmoor.json";
const PDF = "Fictional Bestiary.pdf";
const SECTION = 1000000;
const index = {
  version: "5.2.1", pdf_sha256: SOURCE_SHA256,
  private_sources: [
    { name: BOOK, title: "Fictional Core Book", sha256: "1".repeat(64), edition: "2024" },
    { name: ADVENTURE, title: "Fictional Moor Adventure", sha256: "2".repeat(64) },
    { name: PDF, sha256: "3".repeat(64) }
  ],
  pages: [
    { source: "srd", page: 10, language: "en", text: "Grappled\nA fixture creature held in place cannot wander off." },
    { source: BOOK, page: 78, language: "en", text: "Lantern Oath\nAn invented vow lets a lantern keeper share fixture light with allies." },
    { source: BOOK, page: 79, language: "en", text: "Keeper notes about an unrelated fixture lantern and a quiet road." },
    { source: ADVENTURE, page: SECTION + 3, language: "en", text: "Moor Chapter\nThe invented lantern keeper waits on the fixture moor at dusk." },
    { source: PDF, page: 5, language: "en", text: "A bestiary fixture describing a lantern moth that follows a keeper." }
  ]
};
const indexText = JSON.stringify(index);
await writeFile(indexPath, indexText);
await writeFile(accessPath, JSON.stringify({ version: 1, rules_for_all: [BOOK] }));
await writeFile(editionsPath, JSON.stringify({ version: 1, editions: { [ADVENTURE]: "2014" } }));
const query = (name, args, role = 4) => rulesQuery(name, args, { foundryRole: role, indexPath, accessPath, editionsPath });

test("JSON source ids: only lowercase book-/adventure- catalogue ids are accepted", () => {
  for (const name of ["book-xphb.json", "adventure-cos.json", "book-x-2024.json", "adventure-a1.json"]) {
    assert.equal(validRulesSource(name), true, name);
  }
  for (const name of ["../book-xphb.json", "book-../x.json", "books/book-xphb.json", "book-xphb.json/x",
    "Book-xphb.json", "book-XPHB.json", "book-xphb.JSON", "adventure-cos.Json", "bestiary-mm.json",
    "item-x.json", "xbook-xphb.json", "book-.json", "book-xphb.json.pdf.json ", "book-x_y.json",
    "book-x.json\n", ".book-x.json", "book-x.jsonx", `book-${"a".repeat(180)}.json`, null, 42, {}]) {
    assert.equal(validRulesSource(name), false, String(name));
  }
  assert.equal(validRulesSource("Any Local Book.pdf"), true, "PDF filenames are still accepted");
  assert.equal(validPdfName(BOOK), false, "JSON ids are not PDF names");
});

test("editions file accepts .json keys and never appends .pdf to them", () => {
  assert.deepEqual(validateEditions({ version: 1, editions: { [BOOK]: "2024", [ADVENTURE]: "2014", Old: "2014" } }),
    { [BOOK]: "2024", [ADVENTURE]: "2014", "Old.pdf": "2014" });
  for (const bad of ["../book-x.json", "Book-X.json", "bestiary-x.json", "book-x.JSON"]) {
    assert.throws(() => validateEditions({ version: 1, editions: { [bad]: "2024" } }), /Invalid rules edition/, bad);
  }
});

test("index validation accepts JSON sources and rejects invalid ids", () => {
  assert.equal(validateIndex(structuredClone(index)).private_sources.length, 3);
  for (const name of ["../book-x.json", "BOOK-X.json", "monster-x.json"]) {
    const broken = structuredClone(index);
    broken.private_sources[0].name = name;
    assert.throws(() => validateIndex(broken), /Malformed private PDF source metadata/, name);
  }
});

test("sources list JSON books with their title and kind", () => {
  const sources = listRuleSources(index);
  assert.deepEqual(sources.map(s => [s.id, s.name, s.kind]), [
    ["srd", "SRD 5.2.1 EN", "official"],
    [BOOK, "Fictional Core Book", "5etools JSON"],
    [ADVENTURE, "Fictional Moor Adventure", "5etools JSON"],
    [PDF, PDF, "user-provided PDF (not independently verified)"]
  ]);
  const odd = structuredClone(index);
  odd.private_sources[0].title = 12;
  odd.private_sources[1].title = "  ";
  assert.deepEqual(listRuleSources(odd).slice(1, 3).map(s => s.name), [BOOK, ADVENTURE],
    "a missing or non-string title falls back to the id");
});

test("JSON references carry kind and a page or section citation", () => {
  const page = readRulePage(index, 78, BOOK);
  assert.equal(page.kind, "5etools JSON");
  assert.equal(page.location_kind, "section_start_page");
  assert.equal(page.citation, `${BOOK}, p. 78`);
  assert.equal(page.source_id, BOOK);
  assert.equal(page.page, 78);
  assert.equal(page.url, null);
  assert.equal(page.edition, "2024");
  const section = readRulePage(index, SECTION + 3, ADVENTURE);
  assert.equal(section.kind, "5etools JSON");
  assert.equal(section.location_kind, "chapter");
  assert.equal(section.citation, `${ADVENTURE}, section 3`);
  const pdf = readRulePage(index, 5, PDF);
  assert.equal(pdf.kind, "user-provided PDF (not independently verified)");
  assert.equal(pdf.citation, undefined);
  assert.equal(pdf.location_kind, undefined);
  assert.equal(readRulePage(index, 10, "srd").kind, "official");
  const results = searchRules(index, "lantern keeper", { limit: 8 }).results;
  assert.deepEqual(results.filter(r => r.source_id !== PDF).map(r => r.citation).sort(),
    [`${ADVENTURE}, section 3`, `${BOOK}, p. 78`, `${BOOK}, p. 79`]);
  assert.ok(results.filter(r => r.source_id !== PDF).every(r => r.kind === "5etools JSON"));
  assert.equal(results.find(r => r.source_id === PDF).kind, "user-provided PDF (not independently verified)");
});

const pack = list => {
  const buffer = Buffer.alloc(list.length * 8);
  list.forEach(([id, frequency], i) => {
    buffer.writeUInt32LE(id, i * 8);
    buffer.writeUInt32LE(frequency, i * 8 + 4);
  });
  return buffer.toString("base64");
};
const packedData = data => ({ ...data, postings_format: "u32le",
  postings: Object.fromEntries(Object.entries(data.postings).map(([term, list]) => [term, pack(list)])) });

test("packed u32le postings rank exactly like array postings", () => {
  const data = buildSearchData(index.pages, tokens);
  const packed = packedData(data);
  assert.equal(isSearchDataShape(packed, index.pages.length), true);
  const text = new Map(index.pages.map(p => [`${p.source}\u0000${p.page}`, p.text.replace(/\s+/g, " ").trim()]));
  const options = { allowedSources: new Set(["srd", BOOK, ADVENTURE, PDF]), limit: 8,
    pageText: (source, page) => text.get(`${source}\u0000${page}`), tokenize: tokens };
  for (const terms of [["lantern", "keeper"], ["fixture"], ["lantern", "moor", "dusk"], ["absent", "word"]]) {
    assert.deepEqual(rankSearchData(packed, terms, options), rankSearchData(data, terms, options), terms.join(" "));
  }
  assert.ok(rankSearchData(packed, ["lantern", "keeper"], options).length >= 3);
  // A truncated packed list (not a multiple of 8 bytes) is ignored rather than misread.
  const truncated = { ...packed, postings: { ...packed.postings,
    lantern: Buffer.from(packed.postings.lantern, "base64").subarray(0, 12).toString("base64") } };
  assert.deepEqual(rankSearchData(truncated, ["lantern"], options), []);
  // A string without the packed format marker is not a posting list.
  assert.deepEqual(rankSearchData({ ...packed, postings_format: undefined }, ["lantern"], options), []);
  assert.equal(isSearchDataShape({ ...packed, postings_format: "u16le" }, index.pages.length), false,
    "an unknown packed format is rejected so search is rebuilt from the index");
});

test("a packed sidecar matching the index hash is used by loadRules", async () => {
  const data = buildSearchData(index.pages, tokens);
  const digest = createHash("sha256").update(indexText).digest("hex");
  const sidecarPath = path.join(dir, SEARCH_SIDECAR_NAME);
  const expected = searchRules(await loadRules(indexPath), "lantern keeper", { limit: 8 }).results;
  await writeFile(sidecarPath, JSON.stringify({ ...packedData(data), index_sha256: digest }));
  assert.deepEqual(searchRules(await loadRules(indexPath), "lantern keeper", { limit: 8 }).results, expected);
  // Proof that the sidecar (not a rebuilt lookup) is read: drop "lantern" from it.
  const without = packedData(data);
  delete without.postings.lantern;
  await writeFile(sidecarPath, JSON.stringify({ ...without, index_sha256: digest }));
  const viaSidecar = searchRules(await loadRules(indexPath), "lantern keeper", { limit: 8 }).results;
  assert.notDeepEqual(viaSidecar, expected);
  await writeFile(sidecarPath, JSON.stringify({ ...without, index_sha256: "0".repeat(64) }));
  assert.deepEqual(searchRules(await loadRules(indexPath), "lantern keeper", { limit: 8 }).results, expected,
    "a stale sidecar is ignored");
  await rm(sidecarPath);
});

test("access policy allowlists JSON ids for players; adventures stay GM-only", async () => {
  assert.doesNotThrow(() => validateAccessPolicy({ version: 1, rules_for_all: [BOOK, ADVENTURE, PDF] }));
  for (const bad of ["../book-x.json", "Book-x.json", "spells-x.json"]) {
    assert.throws(() => validateAccessPolicy({ version: 1, rules_for_all: [bad] }), /Invalid rules access policy/, bad);
  }
  const view = visibleRulesIndex(index, { version: 1, rules_for_all: [BOOK] }, "player");
  assert.deepEqual(view.private_sources.map(s => s.name), [BOOK]);

  const player = await query("rules_list_sources", {}, 1);
  assert.deepEqual(player.map(s => s.id), ["srd", BOOK]);
  const gm = await query("rules_list_sources", {}, 4);
  assert.deepEqual(gm.map(s => [s.id, s.edition]), [["srd", "2024"], [BOOK, "2024"], [ADVENTURE, "2014"], [PDF, "unknown"]]);
  const playerSearch = await query("rules_search", { query: "lantern keeper", limit: 8 }, 1);
  assert.ok(playerSearch.results.length > 0);
  assert.ok(playerSearch.results.every(r => r.source_id === BOOK || r.source_id === "srd"));
  const hidden = await query("rules_read_page", { source: ADVENTURE, page: SECTION + 3 }, 1);
  assert.equal(hidden.available, false);
  const read = await query("rules_read_page", { source: ADVENTURE, page: SECTION + 3 }, 4);
  assert.equal(read.citation, `${ADVENTURE}, section 3`);
  await assert.rejects(query("rules_search", { query: "lantern", source: ADVENTURE }, 1), /Unknown rule source/);
});
