// French -> English rule-term glossary for the English rules corpus.
// No book text lives here: the pairs are read at run time from the installed
// Foundry translation modules (Babele compendium files keyed by English name,
// and the dnd5e French/English label files).

const NORMALIZE_LIGATURES = { "œ": "oe", "Œ": "oe", "æ": "ae", "Æ": "ae" };
// French function words never form a glossary entry on their own.
const FR_STOP = new Set(`a au aux avec ce ces cet cette d dans de des du en et l la le les leur un une ou par pour sur`.split(" "));
const ID_KEY = /^[A-Za-z0-9]{16}$/;

/** Accent-free, case-insensitive word list (apostrophes and punctuation split words). */
export function glossaryWords(text) {
  return String(text ?? "").replace(/[œŒæÆ]/g, c => NORMALIZE_LIGATURES[c])
    .normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .match(/[a-z0-9]+/g) || [];
}

export const normalizeTerm = text => glossaryWords(text).join(" ");

/** A Babele key that is a document _id rather than an English name. */
export const isIdKey = key => typeof key === "string" && ID_KEY.test(key) && /[0-9]|[a-z][A-Z]/.test(key.slice(1));

// Candidate ranking when one French term names several English documents:
// rules vocabulary first, then spells, class content, feats, origins (with
// bastions and supernatural gifts), items, and monster features / effects
// last (lower rank wins; ties keep load order).
const TYPE_RANKS = [
  [/^(rule|label|condition|action|skill|ability|sense|damage|variant ?rule|glossary|status|hazard|trap)/, 0],
  [/^spell/, 1],
  [/^(class|subclass|feature|class ?feature|subclass ?feature|optional ?feature|invocation|maneuver|metamagic)/, 2],
  [/^feat/, 3],
  [/^(species|race|background|language|origin|boon|reward|facility|bastion)/, 4],
  [/^(item|equipment|weapon|armor|tool|consumable|loot|container|backpack|magic ?item|object|vehicle)/, 5],
  [/^(monster|npc|creature|actor|effect|monster ?feature)/, 6]
];
const PACK_RANKS = [
  [/monsterfeatures|monsters|monstres|actors|effects|heroes/, 6],
  [/spells|sors/, 1],
  [/class|capacites/, 2],
  [/feats|dons/, 3],
  [/origins|races|especes|backgrounds|historiques/, 4],
  [/equipment|items|objets|tradegoods|tables/, 5],
  [/rules|content/, 0]
];
// Document types whose rank does not depend on the pack ("feat" does: class
// feature, feat or monster feature).
const DOC_TYPE_RANKS = { spell: 1, class: 2, subclass: 2, background: 4, race: 4,
  weapon: 5, equipment: 5, consumable: 5, tool: 5, loot: 5, container: 5, backpack: 5,
  npc: 6, vehicle: 6, group: 6 };
const DEFAULT_RANK = 5;
const ALSO_MAX_RANK = 3;

/** Lower is preferred: see TYPE_RANKS. */
export function candidateRank({ kind = "", type } = {}) {
  if (kind === "rule") return 0;
  const docType = String(type ?? "");
  if (Object.hasOwn(DOC_TYPE_RANKS, docType)) return DOC_TYPE_RANKS[docType];
  const pack = String(kind);
  if (pack !== "label" && pack !== "glossary") {
    const hit = PACK_RANKS.find(([pattern]) => pattern.test(pack.toLowerCase()));
    if (hit) return hit[1];
  }
  const typed = TYPE_RANKS.find(([pattern]) => pattern.test(docType.toLowerCase().replace(/[_-]/g, " ")));
  if (typed) return typed[1];
  return pack === "label" ? 0 : DEFAULT_RANK;
}

/**
 * Build the lookup from [{ fr, en, kind, type }] pairs. When a French term
 * names several English documents, the best-ranked candidate wins
 * (candidateRank, then load order); the others are kept as alternatives.
 * A "French" name identical to its English name is never an entry, and a
 * French term that is itself an English name keeps the typed words too.
 */
export function buildGlossary(pairs) {
  const english = new Set();
  const groups = new Map();
  let order = 0;
  for (const pair of pairs) {
    const { fr, en } = pair ?? {};
    if (typeof fr !== "string" || typeof en !== "string" || isIdKey(en)) continue;
    const enKey = normalizeTerm(en);
    if (enKey) english.add(enKey);
    const words = glossaryWords(fr);
    const key = words.join(" ");
    if (!key || !enKey || key === enKey || key.length < 3 ||
        words.every(word => FR_STOP.has(word))) continue;
    let group = groups.get(key);
    if (!group) { group = new Map(); groups.set(key, group); }
    const name = en.trim();
    const rank = candidateRank(pair);
    const previous = group.get(name);
    if (!previous || rank < previous.rank) {
      group.set(name, { en: name, fr: fr.trim(), kind: pair.kind ?? "term",
        ...(pair.type ? { type: String(pair.type) } : {}), rank, order: previous?.order ?? order });
    }
    order++;
  }
  const terms = new Map();
  let maxWords = 1;
  for (const [key, group] of groups) {
    const [best, ...rest] = [...group.values()].sort((a, b) => a.rank - b.rank || a.order - b.order);
    const others = rest.slice(0, 5);
    terms.set(key, { fr: best.fr, en: best.en, kind: best.kind, ...(best.type ? { type: best.type } : {}),
      rank: best.rank, alternatives: others.map(item => item.en),
      // Searched too: same-rank alternatives (two rule names for one French term) and
      // character-option alternatives (rules, spells, class content, feats), never
      // lower-ranked items, monster features or effects.
      also: others.filter(item => item.rank === best.rank || item.rank <= ALSO_MAX_RANK)
        .slice(0, 2).map(item => item.en),
      ...(english.has(key) ? { english: true } : {}) });
    maxWords = Math.max(maxWords, key.split(" ").length);
  }
  return { terms, maxWords: Math.min(maxWords, 8), size: terms.size };
}

/**
 * Replace French terms by their English names, longest phrase first.
 * Unknown words stay as typed (English queries pass through unchanged).
 * A French term that is also an English word or name keeps both forms;
 * the entry's `also` names (see buildGlossary) are appended after the main one.
 */
export function translateQuery(query, glossary, { isEnglishWord = () => false } = {}) {
  const words = glossaryWords(query);
  if (!glossary?.terms?.size || !words.length) {
    return { query_en: String(query).trim(), translated: false, matches: [] };
  }
  const output = [];
  const matches = [];
  for (let i = 0; i < words.length;) {
    let found = null;
    for (let length = Math.min(glossary.maxWords, words.length - i); length >= 1; length--) {
      const entry = glossary.terms.get(words.slice(i, i + length).join(" "));
      if (entry) { found = { entry, length }; break; }
    }
    if (!found) { output.push(words[i]); i++; continue; }
    const { entry, length } = found;
    if (entry.english || (length === 1 && isEnglishWord(words[i]))) output.push(...words.slice(i, i + length));
    output.push(entry.en, ...(entry.also ?? []));
    matches.push({ fr: entry.fr, en: entry.en, kind: entry.kind,
      ...(entry.also?.length ? { also: entry.also } : {}),
      ...(entry.alternatives?.length ? { alternatives: entry.alternatives } : {}) });
    i += length;
  }
  return { query_en: output.join(" "), translated: matches.length > 0, matches };
}

/** French equivalents of query terms that actually appear in an excerpt. */
export function frenchTermsIn(text, matches) {
  if (!matches?.length) return [];
  const haystack = ` ${normalizeTerm(text)} `;
  const seen = new Set();
  return matches.flatMap(({ en, fr, also = [] }) => [en, ...also].map(name => ({ en: name, fr })))
    .filter(match => {
      const key = normalizeTerm(match.en);
      if (!key || seen.has(key) || !haystack.includes(` ${key} `)) return false;
      seen.add(key);
      return true;
    });
}

// ---------------------------------------------------------------------------
// Pair extraction from the installed translation files.

/**
 * Babele entries keyed by English name: { "Aid": { name: "Aide", pages: {...} } }.
 * Entries keyed by document _id are resolved with `names` (Map _id ->
 * { name, type } from the pack index); unresolved _id keys are skipped.
 */
export function babelePairs(entries, kind = "compendium", { names } = {}) {
  const pairs = [];
  if (!entries || typeof entries !== "object") return pairs;
  const list = Array.isArray(entries)
    ? entries.map(entry => [entry?.id ?? entry?._id, entry]) : Object.entries(entries);
  for (const [key, value] of list) {
    if (typeof key !== "string" || !value || typeof value !== "object") continue;
    let en = key;
    let type;
    if (isIdKey(key)) {
      const doc = names?.get(key);
      if (typeof doc?.name !== "string") continue;
      en = doc.name;
      type = doc.type;
    }
    if (typeof value.name === "string") pairs.push({ en, fr: value.name, kind, ...(type ? { type } : {}) });
    // Journal pages (rules glossary entries) are keyed by English page name too.
    if (value.pages && typeof value.pages === "object" && !Array.isArray(value.pages)) {
      for (const [pageEn, page] of Object.entries(value.pages)) {
        if (typeof page?.name === "string") pairs.push({ en: pageEn, fr: page.name, kind: "rule" });
      }
    }
  }
  return pairs;
}

/**
 * Standalone name file (GLOSSARY_SOURCES), keyed by English name:
 * { "entries": [{ "en", "fr", "type", "source", "origin" }] } ("fr" may be a
 * list of French names), or Babele-style { "entries": { "English": { "name" } } }.
 */
export function standalonePairs(data) {
  const entries = data?.entries;
  if (!Array.isArray(entries)) return babelePairs(entries, "glossary");
  const pairs = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || typeof entry.en !== "string") continue;
    for (const fr of [entry.fr].flat()) {
      if (typeof fr === "string") pairs.push({ en: entry.en, fr, kind: "glossary",
        ...(typeof entry.type === "string" && entry.type ? { type: entry.type } : {}) });
    }
  }
  return pairs;
}

export function flattenLabels(object, prefix = "", result = {}) {
  if (!object || typeof object !== "object") return result;
  for (const [key, value] of Object.entries(object)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") flattenLabels(value, path, result);
    else if (typeof value === "string") result[path] = value;
  }
  return result;
}

// Rule vocabulary only: conditions, skills, abilities, damage types, spell
// schools, creature types, senses, sizes, weapon masteries, item properties,
// armor categories, rests, item/actor types, languages, bastion facilities,
// tools, spellcasting foci, class feature types and supernatural gifts.
// UI strings are excluded. [pattern, type] (type sets the candidate rank).
const LABEL_KEYS = [
  [/^DND5E\.Con[A-Z][A-Za-z]+$/, "condition"], [/^DND5E\.Skill[A-Z][a-z]{2}$/, "skill"],
  [/^DND5E\.Ability[A-Z][a-z]{2}$/, "ability"],
  [/^DND5E\.School[A-Z][a-z]{2}$/, "rule"], [/^DND5E\.Creature[A-Z][A-Za-z]+$/, "rule"],
  [/^DND5E\.Sense[A-Z][A-Za-z]+$/, "sense"],
  [/^DND5E\.Size[A-Z][A-Za-z]+$/, "rule"], [/^DND5E\.DAMAGE\.Type\.[A-Za-z]+$/, "damage"],
  [/^DND5E\.HealingType[A-Z]\w+$/, "rule"],
  [/^DND5E\.WEAPON\.Mastery\.[A-Za-z]+$/, "rule"], [/^DND5E\.ITEM\.Property\.[A-Za-z]+$/, "rule"],
  [/^DND5E\.Equipment[A-Z][A-Za-z]+$/, "rule"], [/^DND5E\.REST\.(Long|Short)\.Label$/, "rule"],
  [/^DND5E\.(Concentration|Exhaustion|Inspiration|Proficiency|ProficiencyBonus|Initiative|ArmorClass|HitPoints|HitPointsTemp|HitDice|SavingThrow|ClassSaves|ActionAbil|Advantage|Disadvantage|BonusAction|Reaction|Ritual|Cover|SpellLevel0)$/, "rule"],
  [/^JOURNALENTRYPAGE\.DND5E\.Class\.SpellSlots$/, "rule"], [/^TYPES\.RegionBehavior\.dnd5e\.difficultTerrain$/, "rule"],
  [/^TYPES\.Item\.[a-z]+$/, "rule"], [/^TYPES\.Actor\.[a-z]+$/, "rule"],
  [/^DND5E\.Language\.Language\.[A-Za-z]+$/, "language"],
  [/^DND5E\.FACILITY\.Types\.(Basic|Special)\.[A-Za-z]+$/, "facility"],
  [/^DND5E\.Focus\.(Label|Arcane|Druidic|Holy)$/, "item"],
  [/^DND5E\.Tool(Artisans|DisguiseKit|ForgeryKit|GamingSet|HerbalismKit|MusicalInstrument|Navigators|PoisonersKit|Thieves)$/, "tool"],
  [/^DND5E\.Feature\.Class\.[A-Za-z]+$/, "class feature"],
  [/^DND5E\.Feature\.SupernaturalGift\.[A-Za-z]+$/, "boon"]
];

export function labelPairs(english, french) {
  const en = flattenLabels(english);
  const fr = flattenLabels(french);
  const pairs = [];
  for (const [key, value] of Object.entries(en)) {
    const translated = fr[key];
    const rule = LABEL_KEYS.find(([pattern]) => pattern.test(key));
    if (!rule || typeof translated !== "string" ||
        /[{}<>:]/.test(value + translated) || glossaryWords(value).length > 4 ||
        glossaryWords(translated).length > 6) continue;
    pairs.push({ en: value, fr: translated, kind: "label", type: rule[1] });
  }
  return pairs;
}

/** Labels first, then 2024 packs, then the remaining packs (load order breaks rank ties). */
export function orderGlossaryPacks(packIds) {
  const rank = id => /24$/.test(id) ? 0 : id.startsWith("world.") ? 1 : 2;
  return [...new Set(packIds)].sort((a, b) => rank(a) - rank(b));
}

// The timer keeps the event loop alive until the race settles, then is cleared.
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Load and build the glossary.
 * - `translationFiles(packId)` returns every source's Babele data
 *   ([{ entries }], so a name left in English by one module does not hide
 *   the French name given by another); `translationFile(packId)` (merged
 *   { entries }) is the fallback.
 * - `packIndex(packId)` returns [{ _id, name, type }] for packs whose
 *   translation files are keyed by _id (only those packs are indexed).
 * - `fetchJson(path)` returns the label files (and module-relative
 *   glossary sources) or null; `readJson(path)` reads absolute ones.
 * - `glossarySources`: standalone name files (see standalonePairs); a
 *   missing or invalid file is a warning, never an error.
 */
export async function loadGlossary({ packIds = [], translationFile, translationFiles, packIndex,
  fetchJson, readJson, glossarySources = [], indexTimeoutMs = 20000, warn = console.warn,
  labelFiles = { en: "systems/dnd5e/lang/en.json", fr: ["modules/dnd5e_fr-FR/fr.json"] } } = {}) {
  const pairs = [];
  if (fetchJson) {
    const [english, ...frenchFiles] = await Promise.all([
      fetchJson(labelFiles.en).catch(() => null),
      ...labelFiles.fr.map(path => fetchJson(path).catch(() => null))
    ]);
    const french = Object.assign({}, ...frenchFiles.filter(Boolean).reverse().map(f => flattenLabels(f)));
    if (english) pairs.push(...labelPairs(english, french));
  }
  if (translationFiles || translationFile) {
    const ordered = orderGlossaryPacks(packIds);
    const files = await Promise.all(ordered.map(async id => {
      const list = translationFiles ? await translationFiles(id) : [await translationFile(id)];
      return (Array.isArray(list) ? list : [list]).filter(file => file?.entries);
    }).map(promise => promise.catch(() => [])));
    const names = await Promise.all(ordered.map(async (id, i) => {
      if (!packIndex || !files[i].some(file => Object.keys(file.entries).some(isIdKey))) return null;
      try {
        const index = await withTimeout(Promise.resolve(packIndex(id)), indexTimeoutMs);
        return new Map((index || []).filter(doc => doc?._id).map(doc => [doc._id, { name: doc.name, type: doc.type }]));
      } catch (error) {
        warn(`[rules-mcp] glossary: index of ${id} unavailable (${error.message})`);
        return null;
      }
    }));
    files.forEach((list, i) => list.forEach(file =>
      pairs.push(...babelePairs(file.entries, ordered[i], { names: names[i] }))));
  }
  for (const source of glossarySources) {
    let data = null;
    try {
      data = source.startsWith("/")
        ? (readJson ? await readJson(source) : null)
        : (fetchJson ? await fetchJson(`modules/${source.replace(/^\.?\//, "")}`) : null);
    } catch (error) { data = null; }
    const found = standalonePairs(data);
    if (!found.length) warn(`[rules-mcp] glossary: source ${source} missing or empty`);
    pairs.push(...found);
  }
  return buildGlossary(pairs);
}
