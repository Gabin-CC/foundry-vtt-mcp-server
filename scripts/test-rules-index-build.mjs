// Rules index build pipeline (rules-index/). Synthetic 5etools data only:
// invented ids, titles and sentences, no book text.
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EDITIONS, SOURCE_SHA256, loadRules, readRulePage, searchRules, validRulesSource } from "../src/rules/rules.mjs";
import { visibleRulesIndex } from "../src/rules/rules-access.mjs";
import { SECTION_BASE, assembleIndex, inBook, letters, parseOptions, plain, srdIndex,
  srdPagesFromText, writeOutputs } from "../rules-index/lib.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = await mkdtemp(path.join(os.tmpdir(), "rules-index-build-"));
after(() => rm(dir, { recursive: true, force: true }));
const json = (file, value) => mkdir(path.dirname(file), { recursive: true })
  .then(() => writeFile(file, JSON.stringify(value)));

const BOOK = "book-zzcore.json";
const ADVENTURE = "adventure-zzmoor.json";
const OLD = "book-zzold.json";
const PDF = "Fictional Bestiary.pdf";
const data = path.join(dir, "data");
const rendered = path.join(dir, "rendered");
const selection = { release: "v0.0.0-test", common: { [BOOK]: "Fictional Core Book" },
  gm: { [ADVENTURE]: "Fictional Moor Adventure" },
  excluded: { "book-zzfun.json": { title: "Fictional Cookbook", reason: "test" } } };
const editions = { [BOOK]: "2024", [ADVENTURE]: "2014" };
const srdPages = [
  { source: "srd", language: "en", page: 15, text: "Opportunity Attack\nA fixture reaction when a creature leaves your reach." }
];
const base = { version: "5.2.1", pdf_sha256: SOURCE_SHA256,
  private_sources: [
    { name: PDF, sha256: "3".repeat(64), edition: "2014" },
    { name: OLD, title: "Old Fixture", catalog: "5etools", sha256: "4".repeat(64), edition: "2014" }
  ],
  pages: [...srdPages,
    { source: PDF, language: "en", page: 5, text: "A bestiary fixture about a lantern moth." },
    { source: OLD, language: "en", page: 2, text: "Obsolete fixture text." }] };
const basePolicy = { version: 1, rules_for_all: [PDF, OLD] };
const longProse = "The keeper of the fixture lantern walks the invented moor every evening and counts the fixture stones " +
  "one by one, then writes the fixture tally in a ledger nobody reads, before the fixture bell rings twice at dusk " +
  "and the invented crows return to the fixture tower for the night while the moor stays silent and grey.";

await json(path.join(data, "books.json"), { book: [{ id: "ZZCORE" }, { id: "ZZFUN" }] });
await json(path.join(data, "adventures.json"), { adventure: [{ id: "ZZMOOR" }] });
await json(path.join(data, "book", BOOK), { bookData: [{ id: "ZZCORE", data: [{}, {}] }] });
await json(path.join(data, "adventure", ADVENTURE), { adventureData: [{ id: "ZZMOOR", data: [{}] }] });
await json(path.join(rendered, BOOK), { pages: [
  { page: 78, text: "Chapter 2\n## Lantern Oath\n> An invented vow lets a lantern keeper share fixture light.\n\n___" },
  { page: 80, text: `Chapter 2\n${longProse}` }] });
await json(path.join(rendered, "entities", BOOK), [
  { prop: "feat", name: "Lantern Ward", source: "ZZCORE", page: 78, text: "#### Lantern Ward\n> A fixture feat that wards a lantern." },
  { prop: "spell", name: "Moor Bell", source: "ZZCORE", page: 80, text: longProse },
  { prop: "deity", name: "Fixture Saint", source: "ZZCORE", page: null, text: "Fixture Saint, an invented patron of lanterns." }
]);
await json(path.join(rendered, ADVENTURE), { pages: [{ page: SECTION_BASE + 1, text: "Moor Chapter\nThe invented lantern keeper waits on the moor." }] });

const assemble = (overrides = {}) => assembleIndex({ base, basePolicy, selection, editions,
  dataDir: data, rendered, ...overrides });

test("plain text and prose duplicate detection", () => {
  assert.equal(plain("## Title\n> > quoted\n___\n\n\n\nnext"), "Title\nquoted\n\nnext");
  const book = letters(`Intro. ${longProse} Outro.`);
  assert.equal(inBook(longProse, book), true);
  assert.equal(inBook("A short unrelated fixture sentence here.", book), false);
  assert.equal(inBook("tiny", letters("tiny")), false, "probes shorter than 20 letters never match");
});

test("SRD pages come from pdftotext form feeds and keep PDF page numbers", () => {
  const text = Array.from({ length: 32 }, (_, i) => i === 1 ? "  " : `Page ${i + 1} hyphen-\nated fixture`).join("\f");
  const pages = srdPagesFromText(text);
  assert.equal(pages.length, 31);
  assert.deepEqual(pages[1], { source: "srd", language: "en", page: 3, text: "Page 3 hyphenated fixture" });
  assert.throws(() => srdPagesFromText("one\ftwo"), /Unexpected SRD page count/);
  const index = srdIndex([...pages, { source: PDF, language: "en", page: 1, text: "x" }]);
  assert.equal(index.pdf_sha256, SOURCE_SHA256);
  assert.ok(index.pages.every(page => page.source === "srd"));
});

test("options come from arguments, then environment variables", () => {
  const spec = { flags: ["help"], options: { data: "RULES_DATA_DIR", out: null } };
  assert.deepEqual(parseOptions(["--out", "x"], spec, { RULES_DATA_DIR: "/d" }), { out: "x", data: "/d" });
  assert.deepEqual(parseOptions(["--data", "/a", "--help"], spec, { RULES_DATA_DIR: "/d" }), { data: "/a", help: true });
  assert.throws(() => parseOptions(["--nope", "x"], spec, {}), /Unknown argument/);
  assert.throws(() => parseOptions(["--out"], spec, {}), /needs a value/);
  assert.throws(() => parseOptions(["--out", "--help"], spec, {}), /needs a value/);
});

test("5etools sources replace the previous ones; SRD, PDFs and their policy are kept", async () => {
  const { index, policy, stats, bookPages } = await assemble();
  assert.deepEqual(index.private_sources.map(s => s.name), [PDF, BOOK, ADVENTURE]);
  const book = index.private_sources.find(s => s.name === BOOK);
  const raw = await readFile(path.join(data, "book", BOOK));
  assert.deepEqual(book, { name: BOOK, title: "Fictional Core Book", catalog: "5etools", release: "v0.0.0-test",
    sha256: createHash("sha256").update(raw).digest("hex"), edition: "2024" });
  assert.equal(index.private_sources.find(s => s.name === ADVENTURE).edition, "2014");
  assert.ok(!index.pages.some(p => p.source === OLD), "obsolete 5etools pages are removed");
  assert.ok(index.pages.some(p => p.source === "srd" && p.page === 15));
  assert.ok(index.pages.some(p => p.source === PDF && p.page === 5));
  assert.deepEqual(policy.rules_for_all, [PDF, BOOK], "books are for everyone, adventures stay GM-only");
  assert.equal(bookPages, 3);

  const page = n => index.pages.find(p => p.source === BOOK && p.page === n).text;
  assert.equal(page(78), "Chapter 2\nLantern Oath\nAn invented vow lets a lantern keeper share fixture light.\n\nLantern Ward\nA fixture feat that wards a lantern.");
  assert.ok(!page(80).includes("Moor Bell"), "an entity already printed as prose is not added twice");
  // Entities without a page: one extra section after the 2 chapters.
  assert.equal(page(SECTION_BASE + 3), "Entries without a page number\n\nFixture Saint, an invented patron of lanterns.");
  assert.deepEqual(stats, { added: { feat: { "book-zzcore": 1 }, deity: { "book-zzcore": 1 } },
    prose_duplicate: { spell: { "book-zzcore": 1 } }, unpaginated: { deity: { "book-zzcore": 1 } } });
  // Base inputs are not mutated.
  assert.ok(base.pages.some(p => p.source === OLD));
  assert.deepEqual(basePolicy.rules_for_all, [PDF, OLD]);
});

test("selection mistakes are refused", async () => {
  await assert.rejects(assemble({ selection: { ...selection, excluded: {} } }), /Unreviewed source book-zzfun.json/);
  await assert.rejects(assemble({ selection: { ...selection, common: { ...selection.common, [ADVENTURE]: "x" } } }),
    /Invalid source adventure-zzmoor.json/);
  await assert.rejects(assemble({ selection: { ...selection, common: { "book-zzmissing.json": "x" } } }),
    /Invalid source book-zzmissing.json/);
  await assert.rejects(assemble({ base: { ...base, private_sources: [...base.private_sources,
    { name: BOOK, sha256: "5".repeat(64) }] } }), /Invalid source book-zzcore.json/,
    "a non-5etools source with the same id is never overwritten");
  const duplicate = path.join(dir, "rendered-duplicate");
  await json(path.join(duplicate, BOOK), { pages: [{ page: 1, text: "a" }, { page: 1, text: "b" }] });
  await json(path.join(duplicate, ADVENTURE), { pages: [{ page: 1, text: "a" }] });
  await assert.rejects(assemble({ rendered: duplicate }), /Invalid locators book-zzcore.json/);
  await assert.rejects(assemble({ basePolicy: { version: 1, rules_for_all: ["../x.json"] } }), /Invalid rules access policy/);
});

test("written index, packed sidecar and policy load in the MCP with role filtering", async () => {
  const built = await assemble();
  const out = path.join(dir, "out");
  const { digest, passages } = await writeOutputs(out, { ...built, report: { ok: true } });
  assert.deepEqual((await readdir(out)).sort(), ["access.json", "entities-report.json", "rules-index.json", "search-v1.json"]);
  const raw = await readFile(path.join(out, "rules-index.json"), "utf8");
  assert.equal(createHash("sha256").update(raw).digest("hex"), digest);
  const sidecar = JSON.parse(await readFile(path.join(out, "search-v1.json"), "utf8"));
  assert.equal(sidecar.index_sha256, digest);
  assert.equal(sidecar.postings_format, "u32le");
  assert.equal(sidecar.documents.length, passages);
  assert.ok(Object.values(sidecar.postings).every(value => typeof value === "string"));
  await assert.rejects(writeOutputs(out, built), /not empty/);

  const index = await loadRules(path.join(out, "rules-index.json"));
  const gm = searchRules(index, "lantern keeper oath", { limit: 8 });
  assert.equal(gm.results[0].source_id, BOOK);
  assert.equal(gm.results[0].citation, `${BOOK}, p. 78`);
  assert.equal(gm.results[0].edition, "2024");
  const policy = JSON.parse(await readFile(path.join(out, "access.json"), "utf8"));
  const player = visibleRulesIndex(index, policy, "player");
  assert.ok(searchRules(player, "lantern keeper moor", { limit: 8 }).results.every(r => r.source_id !== ADVENTURE));
  assert.equal(readRulePage(player, SECTION_BASE + 1, ADVENTURE), null);
  assert.equal(readRulePage(index, SECTION_BASE + 1, ADVENTURE).citation, `${ADVENTURE}, section 1`);
});

test("build.mjs runs end to end from SRD pages", async () => {
  const srd = path.join(dir, "srd-pages.json");
  await json(srd, srdIndex(srdPages));
  const selectionPath = path.join(dir, "selection.json");
  const editionsPath = path.join(dir, "editions.json");
  await json(selectionPath, selection);
  await json(editionsPath, editions);
  const out = path.join(dir, "cli-out");
  const run = args => spawnSync(process.execPath, [path.join(root, "rules-index", "build.mjs"), ...args],
    { encoding: "utf8", env: { ...process.env, RULES_DATA_DIR: data } });
  const usage = run(["--rendered", rendered, "--out", out]);
  assert.equal(usage.status, 2, "--srd or --base is required");
  const result = run(["--rendered", rendered, "--out", out, "--srd", srd,
    "--selection", selectionPath, "--editions", editionsPath]);
  assert.equal(result.status, 0, result.stderr);
  const index = JSON.parse(await readFile(path.join(out, "rules-index.json"), "utf8"));
  assert.deepEqual(index.private_sources.map(s => s.name), [BOOK, ADVENTURE]);
  assert.deepEqual(JSON.parse(await readFile(path.join(out, "access.json"), "utf8")).rules_for_all, [BOOK]);
});

test("committed selection and editions are consistent", async () => {
  const committed = JSON.parse(await readFile(path.join(root, "rules-index", "selection.json"), "utf8"));
  const classes = JSON.parse(await readFile(path.join(root, "rules-index", "editions.json"), "utf8"));
  const common = Object.keys(committed.common), gm = Object.keys(committed.gm);
  assert.match(committed.release, /^v\d+\.\d+\.\d+$/);
  assert.ok(common.every(id => validRulesSource(id) && id.startsWith("book-")));
  assert.ok(gm.every(id => validRulesSource(id) && id.startsWith("adventure-")), "adventures stay GM-only");
  for (const id of Object.keys(committed.excluded)) assert.ok(!committed.common[id] && !committed.gm[id], id);
  assert.deepEqual(Object.keys(classes).sort(), [...common, ...gm].sort(), "every selected source has an edition");
  assert.ok(Object.values(classes).every(edition => EDITIONS.includes(edition) && edition !== "unknown"));
});

test("systemd template uses persistent rules storage without overriding individual paths", async () => {
  const unit = await readFile(path.join(root, "deploy", "foundry-mcp.service"), "utf8");
  assert.match(unit, /^Environment=RULES_DIR=\/var\/lib\/foundry-mcp\/rules$/m);
  assert.doesNotMatch(unit, /^Environment=RULES_(?:INDEX_PATH|ACCESS_FILE|EDITIONS_FILE)=/m);
});

test("invalid index diagnostic points to the current build instructions", async () => {
  const invalid = path.join(dir, "invalid-index.json");
  await writeFile(invalid, "{}");
  await assert.rejects(loadRules(invalid), /rules-index\/README\.md/);
});
