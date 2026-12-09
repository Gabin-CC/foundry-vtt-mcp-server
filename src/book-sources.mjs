/**
 * D&D 2024 provenance is decided by the *book*, not by the compendium that
 * carries the data. An item imported by any tool (e.g. Plutonium into a world
 * pack) is a valid 2024 source when it declares 2024 rules and identifies a
 * published 2024-rules book, consistently in its source fields. Anything
 * without an identified 2024 book stays unverified, with the precise reason.
 */
import { fetchUuid } from "./compendium-fetch.mjs";

const ITEM_UUID = /^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;
// Published 2024-rules books: system.source.book label <-> import source code.
const BOOKS = [
  ["PHB 2024", ["phb 2024", "xphb", "phb'24", "players handbook 2024"]],
  ["DMG 2024", ["dmg 2024", "xdmg", "dungeon masters guide 2024"]],
  ["MM 2025", ["mm 2025", "xmm", "monster manual 2025"]],
  ["FRHoF", ["frhof", "forgotten realms: heroes of faerun"]],
  ["FRAiF", ["fraif", "forgotten realms: adventures in faerun"]],
  ["EFA", ["efa", "eberron: forge of the artificer"]],
  ["ABH", ["abh", "astarion's book of hungers"]],
  ["LFL", ["lfl", "lorwyn: first light"]]
];
const norm = v => String(v ?? "").trim().toLowerCase().replace(/[’`]/g, "'");
const bookOf = v => BOOKS.find(([, aliases]) => aliases.includes(norm(v)))?.[0] || null;

/** Book evidence carried by a document: { ok, book } or { ok: false, reason }. */
export function book2024(doc) {
  const rules = String(doc?.system?.source?.rules ?? "");
  const label = doc?.system?.source?.book, code = doc?.flags?.plutonium?.source;
  if (rules !== "2024") return { ok: false, reason: `declares rules edition "${rules || "none"}", not 2024` };
  const fromLabel = bookOf(label), fromCode = bookOf(code);
  if (!fromLabel && !fromCode)
    return { ok: false, reason: `no identified 2024 book (book "${label ?? ""}", import source "${code ?? ""}")` };
  // Both fields, when present, must name the same 2024 book (e.g. "PHB" with
  // XPHB is a 2014 label contradicting a 2024 import code).
  if ((norm(label) && !fromLabel) || (norm(code) && !fromCode) || (fromLabel && fromCode && fromLabel !== fromCode))
    return { ok: false, reason: `contradictory books: "${label ?? ""}" vs import source "${code ?? ""}"` };
  return { ok: true, book: fromLabel || fromCode };
}

const systemPack = pack => /^dnd5e\.[a-z]+24$/.test(pack) || pack.startsWith("dnd-players-handbook.");

/**
 * Verify the exact compendium source of an item as 2024 rules material.
 * dnd5e 2024 system packs are publisher data; other packs need book evidence.
 * A reference into the PHB module that resolves by identical ID to a dnd5e
 * 2024 system pack is the same publisher document.
 */
export async function verifiedSource2024(fs, uuid) {
  // An original import embedded on a world actor (the only place some
  // imported traits exist) is judged by its book like any other carrier;
  // a copy of another item is not an original source.
  const a = /^Actor\.([A-Za-z0-9]{16})\.Item\.([A-Za-z0-9]{16})$/.exec(uuid || "");
  if (a) {
    let doc;
    try { doc = await fetchUuid(fs, uuid); }
    catch { return { ok: false, reason: `the recorded source ${uuid} cannot be read` }; }
    const own = String(doc._stats?.compendiumSource || doc.flags?.dnd5e?.sourceId || "");
    if (own && own !== uuid) return { ok: false, doc, reason: `${uuid} is itself a copy of ${own}` };
    const book = book2024(doc);
    return book.ok ? { ok: true, doc, book: book.book } : { ok: false, doc, reason: book.reason };
  }
  const m = ITEM_UUID.exec(uuid || "");
  if (!m) return { ok: false, reason: "no exact compendium UUID is recorded" };
  let doc;
  try { doc = await fetchUuid(fs, uuid); }
  catch { return { ok: false, reason: `the recorded source ${uuid} cannot be read` }; }
  const pack = m[1];
  if (doc.__pack !== pack) {
    if (pack.startsWith("dnd-players-handbook.") && systemPack(doc.__pack || "") &&
        doc._id === m[2] && doc.system?.source?.rules === "2024")
      return { ok: true, doc, book: "PHB 2024", via: doc.__pack };
    return { ok: false, doc, reason: `the recorded source resolved from a different compendium (${doc.__pack || "unknown"}) than ${pack}` };
  }
  // Publisher system data: callers still check the declared edition and type.
  if (systemPack(pack)) return { ok: true, doc, book: "dnd5e 2024" };
  const book = book2024(doc);
  return book.ok ? { ok: true, doc, book: book.book } : { ok: false, doc, reason: book.reason };
}
