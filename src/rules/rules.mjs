// Offline, read-only retrieval for the indexed D&D rules corpus (English).
// The corpus mixes rules editions: the official SRD 5.2.1 is 2024, private
// books are classified by a server-side editions file (default "unknown").
// Private books retain their own source identities so citations point to the
// PDF that supplied each passage.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { buildSearchData, isSearchDataShape, rankSearchData } from "./rules-search.mjs";
import { frenchTermsIn, translateQuery } from "./rules-glossary.mjs";

/** Rules edition of a source: 2024, 2014, 2014-compatible (pre-2024, meant to work with 2024) or unknown. */
export const EDITIONS = Object.freeze(["2024", "2014", "2014-compatible", "unknown"]);
export const SRD_EDITION = "2024";

/** Server-side classification of private PDFs: {version:1, editions:{"Book.pdf":"2014"}}. */
export function validateEditions(config) {
  if (!config || config.version !== 1 || !config.editions || typeof config.editions !== "object" ||
      Array.isArray(config.editions) ||
      Object.keys(config).some(key => !["version", "editions", "notes"].includes(key))) {
    throw new Error("Invalid rules editions file: expected {version:1, editions:{PDF filename: edition}}");
  }
  const editions = {};
  for (const [name, edition] of Object.entries(config.editions)) {
    const id = /\.(?:pdf|json)$/i.test(name) ? name : `${name}.pdf`;
    if (!validRulesSource(id) || !EDITIONS.includes(edition)) {
      throw new Error(`Invalid rules edition for ${name}: expected one of ${EDITIONS.join(", ")}`);
    }
    editions[id] = edition;
  }
  return editions;
}

export function sourceEdition(source, editions = {}) {
  if (source === "srd") return SRD_EDITION;
  return Object.hasOwn(editions, source) ? editions[source] : "unknown";
}

/** Normalize an edition filter: "2024", ["2014", "2014-compatible"], or "all"/undefined. */
export function parseEditionFilter(edition) {
  if (edition === undefined || edition === null || edition === "all" || edition === "") return null;
  const list = Array.isArray(edition) ? edition : String(edition).split(",").map(item => item.trim());
  if (!list.length || list.length > EDITIONS.length || !list.every(item => EDITIONS.includes(item))) {
    throw new RangeError(`Invalid edition filter: use ${EDITIONS.join(", ")} or a list of them`);
  }
  return new Set(list);
}

export const SOURCE = "https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf";
// SHA-256 of the official May 2025 PDF. A different source must be reviewed
// before its content or page numbers are attributed to this version.
export const SOURCE_SHA256 = "8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87";
// This index now contains all installed rulebooks and GM-only adventures,
// not merely the official SRD. Keep the old filename as a read-only fallback.
export const RULES_INDEX_FILENAME = "rules-index.json";
export const LEGACY_RULES_INDEX_FILENAME = "srd-5.2.1.json";
export const SEARCH_SIDECAR_NAME = "search-v1.json";
const searchCache = new WeakMap();

// Function words do not help distinguish one rule from another.
const STOP = new Set(`a an and are as at be by can do does for from has have how i if in is it its of on or the their then this to what when where which who why with you your
au aux avec ce ces cet cette comme dans de des du elle en est et ils il je la le les leur ma mais me mes mon ne nous ou par pas pour que quel quelle quels quelles qui quoi sa se ses si son sont sur ta te tes ton tu un une vos vous y`.split(/\s+/));

export function tokens(text) {
  return String(text).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().match(/[a-z0-9]+/g)?.filter(word => word.length >= 3 && !STOP.has(word)) || [];
}

export function validateIndex(index) {
  if (index?.version !== "5.2.1" || index?.pdf_sha256 !== SOURCE_SHA256 ||
      !Array.isArray(index.pages) || !index.pages.length) {
    throw new Error("Invalid SRD 5.2.1 rules index; restore a valid index or follow rules-index/README.md");
  }
  const privateSources = index.private_sources || [];
  if (!Array.isArray(privateSources)) {
    throw new Error("Malformed private PDF source list");
  }
  const names = new Set();
  for (const item of privateSources) {
    if (!validRulesSource(item?.name) || !/^[a-f0-9]{64}$/.test(item.sha256) || names.has(item.name) ||
        (item.edition !== undefined && !EDITIONS.includes(item.edition))) {
      throw new Error("Malformed private PDF source metadata");
    }
    names.add(item.name);
  }
  for (const page of index.pages) {
    if (page.language !== "en" || !Number.isSafeInteger(page.page) || page.page < 1 ||
        typeof page.text !== "string" || !page.text.trim() ||
        (page.source !== "srd" && !names.has(page.source))) {
      throw new Error("Malformed SRD page in rules index");
    }
  }
  return index;
}

export function validPdfName(name) {
  return typeof name === "string" && name.length <= 180 &&
    /^[^/\\\x00-\x1f]+\.pdf$/i.test(name) && name[0] !== ".";
}
// JSON identifiers come from the curated book and adventure catalogues.
export function validRulesSource(name) {
  return validPdfName(name) || (typeof name === "string" && name.length <= 180 &&
    /^(?:book|adventure)-[a-z0-9-]+\.json$/.test(name));
}

function jsonReference(source, page) {
  if (!source.endsWith(".json")) return {};
  const section = page > 1000000;
  const locator = section ? `section ${page - 1000000}` : `p. ${page}`;
  return { kind: "5etools JSON", location_kind: section ? "chapter" : "section_start_page",
    citation: `${source}, ${locator}` };
}

// Explicit local editions.json overrides the classification recorded by the indexer.
function indexedEditions(index, overrides) {
  return { ...Object.fromEntries((index.private_sources || [])
    .filter(item => EDITIONS.includes(item.edition)).map(item => [item.name, item.edition])), ...overrides };
}

export function listRuleSources(index, { editions = {} } = {}) {
  validateIndex(index);
  editions = indexedEditions(index, editions);
  return [
    { id: "srd", name: "SRD 5.2.1 EN", kind: "official", edition: SRD_EDITION, url: SOURCE },
    ...(index.private_sources || []).map(item => ({
      id: item.name, name: typeof item.title === "string" && item.title.trim() ? item.title : item.name,
      kind: item.name.endsWith(".json") ? "5etools JSON" : "user-provided PDF (not independently verified)",
      edition: sourceEdition(item.name, editions), url: null
    }))
  ];
}

function reference(source, page, text, editions) {
  return source === "srd"
    ? { source_id: "srd", source: "SRD 5.2.1 EN", kind: "official", edition: SRD_EDITION, page,
        url: `${SOURCE}#page=${page}`, text }
    : { source_id: source, source: source, kind: "user-provided PDF (not independently verified)", ...jsonReference(source, page),
        edition: sourceEdition(source, editions), page, url: null, text };
}

export async function loadRules(path) {
  let text;
  try { text = await readFile(path, "utf8"); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const filename = basename(path);
    const fallback = filename === RULES_INDEX_FILENAME ? LEGACY_RULES_INDEX_FILENAME
      : filename === LEGACY_RULES_INDEX_FILENAME ? RULES_INDEX_FILENAME : null;
    if (!fallback) throw error;
    text = await readFile(join(dirname(path), fallback), "utf8");
  }
  const index = validateIndex(JSON.parse(text));
  const digest = createHash("sha256").update(text).digest("hex");
  text = null;
  try {
    const sidecar = JSON.parse(await readFile(join(dirname(path), SEARCH_SIDECAR_NAME), "utf8"));
    if (sidecar.index_sha256 === digest &&
        isSearchDataShape(sidecar, index.pages.length)) {
      attachSearchData(index, sidecar);
    }
  } catch {
    // Pre-v0.3 and incomplete indexes still work. The in-memory lookup is
    // rebuilt once on demand and never accepts a stale/corrupt sidecar.
  }
  return index;
}

export function compileRulesSearch(index) {
  return buildSearchData(validateIndex(index).pages, tokens);
}

function attachSearchData(index, data) {
  const pageLookup = new Map(index.pages.map(page => [
    `${page.source}\u0000${page.page}`, page.text
  ]));
  const normalized = new Map();
  const headings = new Map();
  const pageText = (source, page) => {
    const key = `${source}\u0000${page}`;
    if (!pageLookup.has(key)) return undefined;
    if (!normalized.has(key)) normalized.set(key, pageLookup.get(key).replace(/\s+/g, " ").trim());
    return normalized.get(key);
  };
  const headingBoost = (source, page, start, end, terms) => {
    const key = `${source}\u0000${page}`;
    const raw = pageLookup.get(key);
    if (!raw) return 0;
    if (!headings.has(key)) {
      headings.set(key, raw.split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length >= 3 && line.length <= 60 &&
          /^[A-Z]/.test(line) && !/[.!?]$/.test(line))
        .map(line => ({ phrase: line.toLowerCase(), terms: tokens(line) }))
        .filter(item => item.terms.length >= 1 && item.terms.length <= 4));
    }
    const excerpt = pageText(source, page).slice(start, end).toLowerCase();
    for (const heading of headings.get(key)) {
      const exact = heading.terms.join(" ") === terms.join(" ");
      const prefix = heading.terms.length === 1 && heading.terms[0] === terms[0];
      if ((exact || prefix) && excerpt.includes(heading.phrase)) return exact ? 12 : 8;
    }
    return 0;
  };
  searchCache.set(index, { data, pageText, headingBoost });
}

function getSearchCache(index) {
  if (!searchCache.has(index)) attachSearchData(index, compileRulesSearch(index));
  return searchCache.get(index);
}

// A filtered view shares the precomputed postings, but only has page text
// for sources permitted by its own index. Search also checks that allowlist.
export function inheritRulesSearch(original, filtered) {
  attachSearchData(filtered, getSearchCache(original).data);
  return filtered;
}

// Split pages into short, overlapping passages to keep both retrieval and the
// resulting OpenCode context manageable. Page numbers remain PDF page numbers.
export function passages(index, size = 1300, overlap = 200) {
  const results = [];
  for (const { source, page, text } of validateIndex(index).pages) {
    const clean = text.replace(/\s+/g, " ").trim();
    for (let start = 0; start < clean.length;) {
      let end = Math.min(start + size, clean.length);
      if (end < clean.length) {
        const boundary = clean.lastIndexOf(" ", end);
        if (boundary > start + size / 2) end = boundary;
      }
      results.push({ source, page, text: clean.slice(start, end) });
      if (end >= clean.length) break;
      start = Math.max(start + 1, end - overlap);
    }
  }
  return results;
}

/**
 * BM25 search. Returns { query, query_en, translations, edition, results }.
 * With a glossary, French terms are replaced by their English names first.
 * `edition` restricts sources (for 2024 rules validation: edition "2024").
 */
export function searchRules(index, query, { limit = 4, source = "all",
  preferredSources = [], editions = {}, edition, glossary } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new RangeError("Invalid rules search options");
  }
  const sources = listRuleSources(index, { editions });
  editions = indexedEditions(index, editions);
  if (source !== "all" && !sources.some(item => item.id === source)) {
    throw new RangeError("Unknown rule source; call list_rule_sources");
  }
  const filter = parseEditionFilter(edition);
  const { data, pageText, headingBoost } = getSearchCache(index);
  const translation = translateQuery(query, glossary, {
    isEnglishWord: word => Object.hasOwn(data.postings, word)
  });
  const response = { query: String(query), query_en: translation.query_en,
    ...(translation.matches.length ? { translations: translation.matches } : {}),
    edition: filter ? [...filter] : "all", results: [] };
  const terms = [...new Set(tokens(translation.query_en))];
  if (!terms.length) return response;
  const allowedSources = new Set(sources
    .filter(item => !filter || filter.has(item.edition)).map(item => item.id));
  const phrases = translation.matches.flatMap(match => [match.en, ...(match.also ?? [])])
    .map(name => tokens(name)).filter(words => words.length);
  response.results = rankSearchData(data, terms, { source, limit, allowedSources,
    preferredSources: new Set(preferredSources), pageText, headingBoost, phrases, tokenize: tokens })
    .map(item => {
      const result = reference(item.source, item.page, item.text, editions);
      const french = frenchTermsIn(item.text, translation.matches);
      return french.length ? { ...result, fr_terms: french } : result;
    });
  return response;
}

export function readRulePage(index, page, source = "srd", { editions = {} } = {}) {
  validateIndex(index);
  if (!Number.isSafeInteger(page) || page < 1) return null;
  const found = index.pages.find(item => item.source === source && item.page === page);
  return found ? reference(source, page, found.text, indexedEditions(index, editions)) : null;
}
