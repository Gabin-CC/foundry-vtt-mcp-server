/** Read-only D&D rules retrieval (English corpus, 2014 and 2024 books) shared by all MCP clients. */
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { GM_ROLE } from "./gm.mjs";
import { RULES_INDEX_FILENAME, LEGACY_RULES_INDEX_FILENAME,
  loadRules, listRuleSources, readRulePage, searchRules, validateEditions } from "./rules/rules.mjs";
import { loadAccessPolicy, visibleRulesIndex, policyRevision } from "./rules/rules-access.mjs";
import { loadGlossary } from "./rules/rules-glossary.mjs";
import { FOUNDRY } from "./foundry.mjs";
import { translationFiles } from "./dnd5e.mjs";

const WINDOW = 6000;
// The rules index belongs to this server (built by rules-index/build.mjs).
// RULES_DIR holds rules-index.json, search-v1.json and access.json; each
// file can still be placed elsewhere with its own variable.
const RULES_DIR = process.env.RULES_DIR || join(process.cwd(), ".rules");
const INDEX_PATH = process.env.RULES_INDEX_PATH || join(RULES_DIR, RULES_INDEX_FILENAME);
const ACCESS_PATH = process.env.RULES_ACCESS_FILE || join(RULES_DIR, "access.json");
// Edition classification of the private PDFs lives on the server, outside the
// public repository. Missing file: every private book is "unknown".
const EDITIONS_PATH = process.env.RULES_EDITIONS_FILE || join(dirname(ACCESS_PATH), "editions.json");
const cache = new Map();
const filteredCache = new WeakMap();

async function revisionOf(path) {
  let statPath = path;
  let info;
  try { info = await stat(path); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const name = basename(path);
    const other = name === RULES_INDEX_FILENAME ? LEGACY_RULES_INDEX_FILENAME
      : name === LEGACY_RULES_INDEX_FILENAME ? RULES_INDEX_FILENAME : null;
    if (!other) throw error;
    statPath = join(dirname(path), other);
    info = await stat(statPath);
  }
  return JSON.stringify([statPath, info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs]);
}

async function corpus(path) {
  const revision = await revisionOf(path);
  const existing = cache.get(path);
  if (existing?.revision === revision) return { index: await existing.promise, revision };
  const promise = loadRules(path);
  cache.set(path, { revision, promise });
  try { return { index: await promise, revision }; }
  catch (error) { if (cache.get(path)?.promise === promise) cache.delete(path); throw error; }
}

const cursorScope = (revision, policy, editions) => createHash("sha256")
  .update(JSON.stringify([revision, policyRevision(policy),
    Object.entries(editions).sort(([a],[b]) => a.localeCompare(b))])).digest("hex");
// Revalidate stored rules pages without loading or searching the corpus.
export async function currentRulesCursorScope(indexPath = INDEX_PATH, accessPath = ACCESS_PATH, editionsPath = EDITIONS_PATH) {
  return cursorScope(await revisionOf(indexPath), await loadAccessPolicy(accessPath), await loadEditions(editionsPath));
}

const editionsCache = new Map();
export async function loadEditions(path = EDITIONS_PATH) {
  let info;
  try { info = await stat(path); }
  catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  const revision = JSON.stringify([info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs]);
  const cached = editionsCache.get(path);
  if (cached?.revision === revision) return cached.editions;
  const editions = validateEditions(JSON.parse(await readFile(path, "utf8")));
  editionsCache.set(path, { revision, editions });
  return editions;
}

// French->English glossary built from the installed translation modules
// (Babele compendium files + dnd5e label files + optional standalone name
// files), cached per pack list.
const GLOSSARY_TTL = 30 * 60 * 1000;
const LANG_FILES = (process.env.LANG_FILES || "dnd5e_fr-FR/fr.json").split(",")
  .map(file => file.trim()).filter(Boolean);
// Standalone name files keyed by English name: Foundry-module-relative paths
// (fetched from Foundry, like LANG_FILES) or absolute paths on this host.
const GLOSSARY_SOURCES = (process.env.GLOSSARY_SOURCES || "").split(",")
  .map(file => file.trim()).filter(Boolean);
let glossaryCache = null;

async function fetchFoundryJson(path) {
  const response = await fetch(`${FOUNDRY}/${path}`, { signal: AbortSignal.timeout(15000) });
  return response.ok ? response.json() : null;
}

async function readLocalJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

/**
 * Cached glossary for these compendium pack IDs; never throws (null = no translation).
 * `packIndex(packId)` ([{ _id, name, type }]) resolves Babele entries keyed by _id.
 */
export async function rulesGlossary(packIds = [], { load = loadGlossary, packIndex,
  glossarySources = GLOSSARY_SOURCES } = {}) {
  const key = [...new Set(packIds)].sort().join(",");
  if (glossaryCache?.key === key && Date.now() - glossaryCache.at < glossaryCache.ttl) {
    return glossaryCache.promise;
  }
  const promise = load({ packIds, translationFiles, packIndex, fetchJson: fetchFoundryJson,
    readJson: readLocalJson, glossarySources,
    labelFiles: { en: "systems/dnd5e/lang/en.json", fr: LANG_FILES.map(file => `modules/${file}`) } })
    .catch(error => { console.error(`[rules-mcp] glossary: ${error.message}`); return null; });
  // An empty glossary (Foundry briefly unreachable) is retried after a minute.
  glossaryCache = { key, at: Date.now(), ttl: 60 * 1000, promise };
  const glossary = await promise;
  if (glossaryCache?.promise === promise && glossary?.size) glossaryCache.ttl = GLOSSARY_TTL;
  return glossary;
}

/** The HTTP audience header can only REDUCE rights granted by Foundry auth. */
export function effectiveRulesRole(foundryRole, audience) {
  if ((Number(foundryRole) || 0) < GM_ROLE) return "player";
  return audience === "player" ? "player" : "gm";
}

function viewFor(index, policy, role) {
  if (role === "gm") return index;
  const key = JSON.stringify([...policy.rules_for_all].sort());
  let views = filteredCache.get(index);
  if (!views) { views = new Map(); filteredCache.set(index, views); }
  if (!views.has(key)) {
    // One filtered passage lookup per policy revision, not per query.
    // Shared BM25 postings are still checked against this view's source allowlist.
    views.clear();
    views.set(key, visibleRulesIndex(index, policy, role));
  }
  return views.get(key);
}

/**
 * `glossary`: optional French->English glossary, or an async function
 * returning one (see rules/rules-glossary.mjs). Failure only disables
 * translation; the English search still runs.
 */
export async function rulesQuery(name, args = {}, { foundryRole = 0,
  audience, indexPath = INDEX_PATH, accessPath = ACCESS_PATH,
  editionsPath = EDITIONS_PATH, glossary, onScope } = {}) {
  const started = performance.now();
  const policy = await loadAccessPolicy(accessPath);
  const editions = await loadEditions(editionsPath);
  const role = effectiveRulesRole(foundryRole, audience);
  const loaded = await corpus(indexPath);
  const index = viewFor(loaded.index, policy, role);
  const scope = cursorScope(loaded.revision, policy, editions);
  let result;
  if (name === "rules_list_sources") {
    result = listRuleSources(index, { editions }).map(source => ({ ...source, revision: scope }));
  } else if (name === "rules_search") {
    const { query, source = "all", limit = 4, edition } = args;
    if (typeof query !== "string" || query.trim().length < 2 || query.length > 500 ||
        typeof source !== "string" || !Number.isInteger(limit) || limit < 1 || limit > 8 ||
        !(edition === undefined || typeof edition === "string" ||
          (Array.isArray(edition) && edition.every(item => typeof item === "string"))))
      throw new Error("Invalid rules search query, source, limit or edition.");
    let terms = null;
    try { terms = typeof glossary === "function" ? await glossary() : glossary; }
    catch (error) { console.error(`[rules-mcp] glossary unavailable: ${error.message}`); }
    result = searchRules(index, query, { source, limit, edition, editions, glossary: terms,
      preferredSources: ["srd", ...policy.rules_for_all] });
  } else if (name === "rules_read_page") {
    const { source = "srd", page, offset = 0 } = args;
    if (typeof source !== "string" || !Number.isInteger(page) || page < 1 ||
        !Number.isSafeInteger(offset) || offset < 0)
      throw new Error("Invalid rules page, source or offset.");
    const full = readRulePage(index, page, source, { editions });
    const end = full ? Math.min(full.text.length, offset + WINDOW) : 0;
    result = full && offset < full.text.length
      ? { ...full, text: full.text.slice(offset, end),
        total_characters: full.text.length, next_offset: end < full.text.length ? end : null }
      : { available: false, note: "Page unavailable or inaccessible; do not cite it." };
  } else throw new Error("Unknown rules tool.");
  if (process.env.RULES_SEARCH_METRICS === "1")
    console.error(`[rules-mcp] ${name} ${Math.round(performance.now() - started)}ms`);
  onScope?.(scope);
  return result;
}

/**
 * Rules search restricted to 2024-edition sources, for code that validates
 * 2024 characters: rulesSearch2024("Aura of Vitality", { foundryRole: 4 }).
 * Returns the same object as rules_search ({ query_en, results, ... }).
 */
export function rulesSearch2024(query, { limit = 4, source = "all", ...options } = {}) {
  return rulesQuery("rules_search", { query, limit, source, edition: "2024" }, options);
}
