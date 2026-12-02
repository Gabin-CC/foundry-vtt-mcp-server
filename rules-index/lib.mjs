// Shared logic of the rules index build (rules-index/*.mjs). The index format,
// validation and search sidecar come from the MCP's own src/rules modules, so
// a built index is exactly what rules_search / rules_read_page load.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SOURCE_SHA256, RULES_INDEX_FILENAME, SEARCH_SIDECAR_NAME,
  compileRulesSearch, validateIndex } from "../src/rules/rules.mjs";
import { packSearchData } from "../src/rules/rules-search.mjs";
import { validateAccessPolicy } from "../src/rules/rules-access.mjs";

export const SECTION_BASE = 1000000;
export const ACCESS_FILENAME = "access.json";
export const REPORT_FILENAME = "entities-report.json";
export const SRD_PAGES_FILENAME = "srd-pages.json";
const EMPTY_POLICY = Object.freeze({ version: 1, rules_for_all: [] });

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export const readJson = async path => JSON.parse(await readFile(path, "utf8"));
export const optionalJson = path => readJson(path).catch(error => {
  if (error.code === "ENOENT") return null;
  throw error;
});
export const selectionFile = new URL("./selection.json", import.meta.url);
export const editionsFile = new URL("./editions.json", import.meta.url);

/**
 * Parse "--name value" options; each option may fall back to an environment
 * variable. `flags` lists the options without a value.
 */
export function parseOptions(argv, { options = {}, flags = [] } = {}, env = process.env) {
  const result = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const name = arg.startsWith("--") ? arg.slice(2) : null;
    if (name && flags.includes(name)) { result[name] = true; continue; }
    if (!name || !Object.hasOwn(options, name)) throw new Error(`Unknown argument: ${arg}`);
    const value = argv[++i];
    if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a value`);
    result[name] = value;
  }
  for (const [name, variable] of Object.entries(options)) {
    if (result[name] === undefined && variable && env[variable]) result[name] = env[variable];
  }
  return result;
}

// Markdown headings and stat block quoting are reduced to plain lines, so that
// the names of spells, creatures, subclasses... count as headings for the search.
export const plain = text => text.split("\n")
  .map(line => line.replace(/^(?:>\s?)+/, "").replace(/^#{1,6}\s+/, "").trimEnd())
  .filter(line => !/^_{3,}$/.test(line.trim()))
  .join("\n").replace(/\n{3,}/g, "\n\n").trim();

// Text already printed as prose in the book (not as a stat block) is detected by
// sampling the entity text and searching for it in the whole rendered book.
export const letters = text => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
export function inBook(text, book) {
  const t = letters(text);
  const probes = t.length > 300
    ? [0.2, 0.5, 0.8].map(f => t.slice(Math.floor(t.length * f), Math.floor(t.length * f) + 80))
    : [t];
  return probes.every(probe => probe.length >= 20 && book.includes(probe));
}

/**
 * SRD 5.2.1 pages from `pdftotext -raw` output (pages separated by form
 * feeds). Hyphenated line breaks are joined; empty pages are skipped but keep
 * their PDF page number.
 */
export function srdPagesFromText(stdout) {
  const pages = [];
  String(stdout).split("\f").forEach((raw, i) => {
    const text = raw.replace(/([A-Za-zÀ-ÿ])-\n([a-zà-ÿ])/g, "$1$2").trim();
    if (text) pages.push({ source: "srd", language: "en", page: i + 1, text });
  });
  if (pages.length < 30 || pages.length > 2500) {
    throw new Error(`Unexpected SRD page count: ${pages.length}`);
  }
  return pages;
}

/** Base index holding only the official SRD 5.2.1 pages. */
export function srdIndex(pages) {
  return validateIndex({ version: "5.2.1", pdf_sha256: SOURCE_SHA256, private_sources: [],
    pages: pages.filter(page => page.source === "srd") });
}

/**
 * Replace every 5etools source of `base` (catalog "5etools") with the selected
 * books (rules for everyone) and adventures (GM-only), read from the 5etools
 * data directory and the render.mjs output. SRD pages and other sources (PDF
 * books) of the base index and access policy are kept.
 */
export async function assembleIndex({ base, basePolicy = EMPTY_POLICY, selection, editions,
  dataDir, rendered }) {
  const index = validateIndex(structuredClone(base));
  const policy = structuredClone(validateAccessPolicy(basePolicy));
  const managed = new Set((index.private_sources || []).filter(s => s.catalog === "5etools").map(s => s.name));
  index.private_sources = (index.private_sources || []).filter(s => !managed.has(s.name));
  index.pages = index.pages.filter(p => !managed.has(p.source));
  policy.rules_for_all = policy.rules_for_all.filter(id => !managed.has(id));
  const used = new Set(index.private_sources.map(s => s.name));

  const stats = { added: {}, prose_duplicate: {}, unpaginated: {} };
  const count = (bucket, prop, file) => {
    const key = file.replace(/\.json$/, "");
    (stats[bucket][prop] ||= {})[key] = (stats[bucket][prop][key] || 0) + 1;
  };
  let bookPages = 0;
  for (const [area, kind] of [["common", "book"], ["gm", "adventure"]]) {
    const catalogue = (await readJson(join(dataDir, `${kind}s.json`)))[kind];
    const expected = new Set(catalogue.map(b => `${kind}-${b.id.toLowerCase()}.json`));
    for (const [file, title] of Object.entries(selection[area] || {})) {
      if (!expected.delete(file) || used.has(file) || !file.startsWith(`${kind}-`)) {
        throw new Error(`Invalid source ${file}`);
      }
      used.add(file);
      const raw = await readFile(join(dataDir, kind, file));
      const chapters = JSON.parse(raw)[`${kind}Data`][0].data.length;
      const { pages } = await readJson(join(rendered, file));
      if (!pages?.length || new Set(pages.map(p => p.page)).size !== pages.length) {
        throw new Error(`Invalid locators ${file}`);
      }
      bookPages += pages.length;
      const texts = new Map(pages.map(({ page, text }) => [page, plain(text)]));
      const book = letters(pages.map(p => p.text).join(" "));
      // Entities without a printed page go to one extra section after the chapters.
      const extra = SECTION_BASE + chapters + 1;
      for (const entity of await optionalJson(join(rendered, "entities", file)) || []) {
        const text = plain(entity.text);
        if (inBook(text, book)) { count("prose_duplicate", entity.prop, file); continue; }
        const page = entity.page ?? extra;
        if (entity.page == null) {
          count("unpaginated", entity.prop, file);
          if (!texts.has(page)) texts.set(page, "Entries without a page number");
        }
        texts.set(page, texts.has(page) ? `${texts.get(page)}\n\n${text}` : text);
        count("added", entity.prop, file);
      }
      index.private_sources.push({ name: file, title, catalog: "5etools", release: selection.release,
        sha256: sha256(raw), edition: editions[file] || "unknown" });
      for (const [page, text] of [...texts].sort(([a], [b]) => a - b)) {
        index.pages.push({ source: file, page, language: "en", text });
      }
      if (area === "common") policy.rules_for_all.push(file);
    }
    for (const file of expected) {
      if (!selection.excluded?.[file]) throw new Error(`Unreviewed source ${file}`);
    }
  }
  validateIndex(index);
  validateAccessPolicy(policy);
  if (policy.rules_for_all.some(id => id.startsWith("adventure-"))) throw new Error("Adventure in common policy");
  return { index, policy, stats, bookPages };
}

/** Write rules-index.json, search-v1.json, access.json and the report into an empty directory. */
export async function writeOutputs(output, { index, policy, report }) {
  await mkdir(output, { recursive: true, mode: 0o700 });
  if ((await readdir(output)).length) throw new Error(`Output directory is not empty: ${output}`);
  const save = (name, content) => writeFile(join(output, name), content, { mode: 0o600, flag: "wx" });
  let raw = JSON.stringify(validateIndex(index));
  await save(RULES_INDEX_FILENAME, raw);
  const digest = sha256(raw);
  raw = null;
  const search = compileRulesSearch(index);
  await save(SEARCH_SIDECAR_NAME, JSON.stringify(packSearchData(search, digest)));
  await save(ACCESS_FILENAME, `${JSON.stringify(validateAccessPolicy(policy), null, 2)}\n`);
  if (report) await save(REPORT_FILENAME, `${JSON.stringify(report, null, 1)}\n`);
  return { digest, passages: search.documents.length };
}
