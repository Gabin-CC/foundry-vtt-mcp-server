// Compact, deterministic lexical retrieval data. The corpus text stays in
// the original private rules index; the sidecar stores only passage offsets
// and posting lists, never another copy of a commercial PDF's paragraphs.
export const SEARCH_DATA_VERSION = 1;

export function buildSearchData(pages, tokenize, { size = 1300, overlap = 200 } = {}) {
  const documents = [];
  const postings = new Map();
  let totalLength = 0;

  for (const { source, page, text } of pages) {
    const clean = text.replace(/\s+/g, " ").trim();
    for (let start = 0; start < clean.length;) {
      let end = Math.min(start + size, clean.length);
      if (end < clean.length) {
        const boundary = clean.lastIndexOf(" ", end);
        if (boundary > start + size / 2) end = boundary;
      }
      const counts = new Map();
      const words = tokenize(clean.slice(start, end));
      for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
      const id = documents.length;
      documents.push([source, page, start, end, words.length]);
      totalLength += words.length;
      for (const [word, count] of counts) {
        let list = postings.get(word);
        if (!list) { list = []; postings.set(word, list); }
        list.push([id, count]);
      }
      if (end >= clean.length) break;
      start = Math.max(start + 1, end - overlap);
    }
  }

  return {
    version: SEARCH_DATA_VERSION,
    page_count: pages.length,
    documents,
    avg_length: totalLength / (documents.length || 1),
    postings: Object.fromEntries(postings)
  };
}

/**
 * Sidecar form of buildSearchData() output (search-v1.json): posting lists are
 * packed as base64 little-endian uint32 pairs (id, frequency), which
 * rankSearchData() reads directly, and the sidecar is bound to the SHA-256 of
 * the exact rules-index.json text it was computed from.
 */
export function packSearchData(data, indexSha256) {
  if (!/^[a-f0-9]{64}$/.test(indexSha256)) throw new Error("Invalid rules index digest");
  const postings = {};
  for (const [term, pairs] of Object.entries(data.postings)) {
    const packed = Buffer.allocUnsafe(pairs.length * 8);
    pairs.forEach(([id, count], i) => { packed.writeUInt32LE(id, i * 8); packed.writeUInt32LE(count, i * 8 + 4); });
    postings[term] = packed.toString("base64");
  }
  return { ...data, postings, postings_format: "u32le", index_sha256: indexSha256 };
}

export function isSearchDataShape(data, pageCount) {
  return data?.version === SEARCH_DATA_VERSION && data.page_count === pageCount &&
    Array.isArray(data.documents) && data.documents.length > 0 &&
    Number.isFinite(data.avg_length) && data.avg_length > 0 &&
    data.postings !== null && typeof data.postings === "object" &&
    !Array.isArray(data.postings) &&
    // Unknown packed formats are rejected so the index is rebuilt in memory
    // instead of silently ignoring every posting list.
    (data.postings_format === undefined || data.postings_format === "u32le");
}

export function rankSearchData(data, terms, { allowedSources, source = "all", limit = 4,
  preferredSources = new Set(), pageText, headingBoost = () => 0, phrases = [], tokenize }) {
  const scores = new Map();
  const documentCount = data.documents.length;
  const average = data.avg_length || 1;
  const k1 = 1.2;
  const b = 0.75;
  for (const term of terms) {
    const matches = Object.hasOwn(data.postings, term) ? data.postings[term] : [];
    // Packed sidecar postings: base64 of little-endian uint32 pairs (id, frequency).
    // A truncated list (length not a multiple of 8) is ignored, never misread.
    const packed = data.postings_format === "u32le" && typeof matches === "string"
      ? Buffer.from(matches, "base64") : null;
    const count = packed ? packed.length / 8 : matches.length;
    if (!Number.isInteger(count) || count === 0 || (!packed && !Array.isArray(matches))) continue;
    const idf = Math.log(1 + (documentCount - count + 0.5) / (count + 0.5));
    for (let i = 0; i < count; i++) {
      const id = packed ? packed.readUInt32LE(i * 8) : matches[i][0];
      const frequency = packed ? packed.readUInt32LE(i * 8 + 4) : matches[i][1];
      const document = data.documents[id];
      if (!document || !allowedSources.has(document[0]) ||
          (source !== "all" && document[0] !== source)) continue;
      const denominator = frequency + k1 * (1 - b + b * document[4] / average);
      const part = idf * frequency * (k1 + 1) / denominator;
      const record = scores.get(id) || { score: 0, matched: 0, terms: new Set() };
      record.score += part * (preferredSources.has(document[0]) ? 1.15 : 1);
      record.matched++;
      record.terms.add(term);
      scores.set(id, record);
    }
  }
  const minimumMatches = Math.min(2, terms.length);
  const ranked = [];
  for (const [id, record] of scores) {
    if (record.matched < minimumMatches) continue;
    const document = data.documents[id];
    ranked.push({ id, ...record, document });
  }
  // Give exact phrases an explicit boost. Only qualifying passages are read;
  // no full-corpus tokenization occurs at query time.
  if (terms.length > 1) {
    const phrase = terms.join(" ");
    for (const record of ranked) {
      if (record.matched !== terms.length) continue;
      const [src, page, start, end] = record.document;
      const full = pageText(src, page);
      if (full && full.slice(start, end).toLowerCase().includes(phrase)) {
        record.score += terms.length * 3;
      }
    }
  }
  // Known multi-word names (for example a translated spell or feature name)
  // are boosted as phrases even when the query also holds other words.
  const multi = phrases.filter(words => words.length > 1 && words.length < terms.length);
  for (const record of ranked) {
    const [src, page, start, end] = record.document;
    let heading = headingBoost(src, page, start, end, terms);
    for (const words of phrases) {
      if (!words.every(word => record.terms.has(word))) continue;
      if (words.length < terms.length) heading = Math.max(heading, headingBoost(src, page, start, end, words));
      if (multi.includes(words) && tokenize) {
        const full = pageText(src, page);
        const excerpt = full ? ` ${tokenize(full.slice(start, end)).join(" ")} ` : "";
        if (excerpt.includes(` ${words.join(" ")} `)) record.score += words.length * 3;
      }
    }
    record.score += heading;
  }
  ranked.sort((a, b) => b.score - a.score || b.matched - a.matched ||
    a.document[1] - b.document[1] || a.id - b.id);

  const uniquePages = new Set();
  const results = [];
  for (const record of ranked) {
    const [src, page, start, end] = record.document;
    const key = `${src}\u0000${page}`;
    if (uniquePages.has(key)) continue;
    const full = pageText(src, page);
    if (typeof full !== "string") continue;
    uniquePages.add(key);
    results.push({ source: src, page, text: full.slice(start, end) });
    if (results.length >= limit) break;
  }
  return results;
}
