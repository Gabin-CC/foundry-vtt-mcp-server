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
const isIdKey = key => ID_KEY.test(key) && /[0-9]|[a-z][A-Z]/.test(key.slice(1));

/**
 * Build the lookup from [{ fr, en, kind }] pairs. The first pair wins for a
 * given French term; later different English names are kept as alternatives.
 */
export function buildGlossary(pairs) {
  const terms = new Map();
  let maxWords = 1;
  for (const { fr, en, kind = "term" } of pairs) {
    if (typeof fr !== "string" || typeof en !== "string" || isIdKey(en)) continue;
    const words = glossaryWords(fr);
    const key = words.join(" ");
    const enKey = normalizeTerm(en);
    if (!key || !enKey || key === enKey || key.length < 3 ||
        words.every(word => FR_STOP.has(word))) continue;
    const existing = terms.get(key);
    if (existing) {
      if (existing.en !== en.trim() && !existing.alternatives.includes(en.trim()) &&
          existing.alternatives.length < 3) existing.alternatives.push(en.trim());
      continue;
    }
    terms.set(key, { fr: fr.trim(), en: en.trim(), kind, alternatives: [] });
    maxWords = Math.max(maxWords, words.length);
  }
  return { terms, maxWords: Math.min(maxWords, 8), size: terms.size };
}

/**
 * Replace French terms by their English names, longest phrase first.
 * Unknown words stay as typed (English queries pass through unchanged).
 * A single French word that is also an English corpus word keeps both forms.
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
    if (length === 1 && isEnglishWord(words[i])) output.push(words[i]);
    output.push(entry.en);
    matches.push({ fr: entry.fr, en: entry.en, kind: entry.kind,
      ...(entry.alternatives.length ? { alternatives: entry.alternatives } : {}) });
    i += length;
  }
  return { query_en: output.join(" "), translated: matches.length > 0, matches };
}

/** French equivalents of query terms that actually appear in an excerpt. */
export function frenchTermsIn(text, matches) {
  if (!matches?.length) return [];
  const haystack = ` ${normalizeTerm(text)} `;
  const seen = new Set();
  return matches.filter(match => {
    const key = normalizeTerm(match.en);
    if (!key || seen.has(key) || !haystack.includes(` ${key} `)) return false;
    seen.add(key);
    return true;
  }).map(({ en, fr }) => ({ en, fr }));
}

// ---------------------------------------------------------------------------
// Pair extraction from the installed translation files.

/** Babele entries keyed by English name: { "Aid": { name: "Aide", pages: {...} } }. */
export function babelePairs(entries, kind = "compendium") {
  const pairs = [];
  if (!entries || typeof entries !== "object") return pairs;
  const list = Array.isArray(entries)
    ? entries.map(entry => [entry?.id ?? entry?._id, entry]) : Object.entries(entries);
  for (const [en, value] of list) {
    if (typeof en !== "string" || !value || typeof value !== "object") continue;
    if (typeof value.name === "string") pairs.push({ en, fr: value.name, kind });
    // Journal pages (rules glossary entries) are keyed by English page name too.
    if (value.pages && typeof value.pages === "object" && !Array.isArray(value.pages)) {
      for (const [pageEn, page] of Object.entries(value.pages)) {
        if (typeof page?.name === "string") pairs.push({ en: pageEn, fr: page.name, kind: "rule" });
      }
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
// armor categories, rests and item/actor types. UI strings are excluded.
const LABEL_KEYS = [
  /^DND5E\.Con[A-Z][A-Za-z]+$/, /^DND5E\.Skill[A-Z][a-z]{2}$/, /^DND5E\.Ability[A-Z][a-z]{2}$/,
  /^DND5E\.School[A-Z][a-z]{2}$/, /^DND5E\.Creature[A-Z][A-Za-z]+$/, /^DND5E\.Sense[A-Z][A-Za-z]+$/,
  /^DND5E\.Size[A-Z][A-Za-z]+$/, /^DND5E\.DAMAGE\.Type\.[A-Za-z]+$/, /^DND5E\.HealingType[A-Z]\w+$/,
  /^DND5E\.WEAPON\.Mastery\.[A-Za-z]+$/, /^DND5E\.ITEM\.Property\.[A-Za-z]+$/,
  /^DND5E\.Equipment[A-Z][A-Za-z]+$/, /^DND5E\.REST\.(Long|Short)\.Label$/,
  /^DND5E\.(Concentration|Exhaustion|Inspiration|Proficiency|ProficiencyBonus|Initiative|ArmorClass|HitPoints|HitPointsTemp|HitDice|SavingThrow|ClassSaves|ActionAbil|Advantage|Disadvantage|BonusAction|Reaction|Ritual|Cover|SpellLevel0)$/,
  /^JOURNALENTRYPAGE\.DND5E\.Class\.SpellSlots$/, /^TYPES\.RegionBehavior\.dnd5e\.difficultTerrain$/,
  /^TYPES\.Item\.[a-z]+$/, /^TYPES\.Actor\.[a-z]+$/
];

export function labelPairs(english, french) {
  const en = flattenLabels(english);
  const fr = flattenLabels(french);
  const pairs = [];
  for (const [key, value] of Object.entries(en)) {
    const translated = fr[key];
    if (!LABEL_KEYS.some(pattern => pattern.test(key)) || typeof translated !== "string" ||
        /[{}<>:]/.test(value + translated) || glossaryWords(value).length > 4 ||
        glossaryWords(translated).length > 6) continue;
    pairs.push({ en: value, fr: translated, kind: "label" });
  }
  return pairs;
}

/** Labels first, then 2024 packs, then the remaining packs (first term wins). */
export function orderGlossaryPacks(packIds) {
  const rank = id => /24$/.test(id) ? 0 : id.startsWith("world.") ? 1 : 2;
  return [...new Set(packIds)].sort((a, b) => rank(a) - rank(b));
}

/**
 * Load and build the glossary. `translationFile(packId)` returns Babele data
 * ({ entries }) or null; `fetchJson(path)` returns the label files or null.
 */
export async function loadGlossary({ packIds = [], translationFile, fetchJson,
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
  if (translationFile) {
    const ordered = orderGlossaryPacks(packIds);
    const files = await Promise.all(ordered.map(id => translationFile(id).catch(() => null)));
    files.forEach((file, i) => pairs.push(...babelePairs(file?.entries, ordered[i])));
  }
  return buildGlossary(pairs);
}
