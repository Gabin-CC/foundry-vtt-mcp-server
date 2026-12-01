/**
 * 2024 book material imported into this world's spell pack (e.g. by
 * Plutonium). The book is the reference, not the carrying compendium: a spell
 * whose import identifies a 2024 book and declares a class belongs to that
 * class list, completing the (incomplete) installed dnd5e journal lists.
 */
import { spellLists } from "./advancement.mjs";
import { book2024 } from "./book-sources.mjs";

const WORLD_PACK = "world.sors";
const ID = /^[A-Za-z0-9]{16}$/;
const CLASSES = new Set(["artificer", "barbarian", "bard", "cleric", "druid", "fighter", "monk",
  "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"]);
const cache = new WeakMap();
const indexCache = new WeakMap();
const simple = value => String(value || "").trim().toLowerCase();
const uuidPack = uuid => /^Compendium\.([^.]+\.[^.]+)\.Item\.[A-Za-z0-9]{16}$/.exec(uuid || "")?.[1];

export function isImportedPhb2024Spell(entry, classIdentifier) {
  if (!entry || entry.type !== "spell" || !ID.test(entry._id || "") ||
      !book2024(entry).ok ||
      !/^\d+$/.test(String(entry.system?.source?.page || "")) ||
      !(Number(entry.system?.level) >= 0 && Number(entry.system?.level) <= 9 && Number.isInteger(Number(entry.system.level))) ||
      !simple(entry.flags?.plutonium?.source) ||
      !String(entry.flags?.plutonium?.hash || "").toLowerCase().endsWith(`_${simple(entry.flags?.plutonium?.source)}`)) return false;
  const classes = entry.flags?.plutonium?.spellClassNames;
  return Array.isArray(classes) && classes.some(c => simple(c) === simple(classIdentifier));
}

/** Eligible exact UUIDs, with uncertified world candidates explicitly labeled. */
export async function eligible2024ClassSpells(fs, classIdentifier) {
  const identifier = simple(classIdentifier);
  if (!CLASSES.has(identifier)) throw new Error(`Unknown D&D 2024 spell class ${identifier}.`);
  const official = (await spellLists(fs)).get(`class:${identifier}`) || new Set();
  if (!official.size) throw new Error(`${identifier}: no installed official class spell list.`);
  let world = cache.get(fs);
  if (!world) {
    world = new Map();
    // Foundry registers a world pack with the world ID as packageName (e.g.
    // `vecna`), not necessarily the literal "world". The exact world.sors ID
    // and its actual owning world must match; never trust a different owner.
    const installed = ((await fs.worldData()).packs || []).some(p =>
      p.type === "Item" && p.id === WORLD_PACK &&
      (!p.packageName || p.packageName === "world" || p.packageName === fs.world?.id));
    if (installed) {
      let docs = [];
      try {
        docs = await fs.doc("get", "Item", { pack: WORLD_PACK, query: {}, index: true,
          indexFields: ["_id", "type", "system.identifier", "system.level", "system.source.rules",
            "system.source.book", "system.source.page", "flags.plutonium.source",
            "flags.plutonium.hash", "flags.plutonium.spellClassNames"] });
      } catch { /* No world metadata means no imported source can be trusted. */ }
      if (Array.isArray(docs)) for (const cls of CLASSES) {
        const found = new Map();
        for (const d of docs) if (isImportedPhb2024Spell(d, cls))
          found.set(`Compendium.${WORLD_PACK}.Item.${d._id}`, d);
        world.set(cls, found);
      }
    }
    cache.set(fs, world);
  }
  const imported = world.get(identifier) || new Map();
  return { official, imported,
    allowed: new Set([...official, ...imported.keys()]) };
}

/** Exact pack matching is mandatory: fetchUuid alone has a same-ID fallback. */
export function verifyExactSpellSource(uuid, doc, { imported, official }, classIdentifier) {
  const pack = uuidPack(uuid);
  if (!pack || doc?.__pack !== pack || doc.type !== "spell" || doc.system?.source?.rules !== "2024")
    return false;
  if (imported.has(uuid)) {
    const expected = imported.get(uuid);
    return isImportedPhb2024Spell(doc, classIdentifier) &&
      doc.system?.identifier === expected.system?.identifier &&
      doc.system?.source?.book === expected.system?.source?.book &&
      String(doc.system?.source?.page) === String(expected.system?.source?.page) &&
      doc.flags?.plutonium?.hash === expected.flags?.plutonium?.hash &&
      JSON.stringify(doc.flags?.plutonium?.spellClassNames) ===
        JSON.stringify(expected.flags?.plutonium?.spellClassNames) &&
      Number(doc.system?.level) === Number(expected.system?.level);
  }
  return official.has(uuid);
}

/**
 * Spell choices inside an imported 2024 feat (e.g. Magic Initiate) must not
 * silently fall back to the 2014 journal list. Derive the actual 2024 pool
 * from the same exact, class-scoped evidence as build_actor.
 */
export async function eligible2024AdvancementSpells(fs, listRefs, spellLevel) {
  if (!Number.isInteger(spellLevel) || spellLevel < 0 || spellLevel > 9)
    throw new Error("2024 spell feat has no verifiable spell level.");
  const classes = [...new Set((listRefs || []).map(x => /^class:([a-z]+)$/.exec(String(x))?.[1]))];
  if (!classes.length || classes.includes(undefined))
    throw new Error("2024 spell feat has an unsupported class spell-list restriction.");
  const eligibility = new Map();
  const byPack = new Map();
  for (const cls of classes) {
    const sources = await eligible2024ClassSpells(fs, cls);
    eligibility.set(cls, sources);
    for (const uuid of sources.allowed) {
      const pack = uuidPack(uuid);
      if (pack) (byPack.get(pack) || (byPack.set(pack, new Set()), byPack.get(pack))).add(uuid);
    }
  }
  let perSession = indexCache.get(fs);
  if (!perSession) { perSession = new Map(); indexCache.set(fs, perSession); }
  const installed = (await fs.worldData()).packs || [];
  const options = new Set();
  for (const [pack, uuids] of byPack) {
    if (!installed.some(p => p.type === "Item" && p.id === pack)) continue;
    if (!perSession.has(pack)) {
      let index = [];
      try {
        index = await fs.doc("get", "Item", { pack, query: {}, index: true,
          indexFields: ["_id", "type", "system.level", "system.source.rules"] });
      } catch { /* Missing exact index is not evidence. */ }
      perSession.set(pack, new Map(Array.isArray(index) ? index.map(x => [x._id, x]) : []));
    }
    const entries = perSession.get(pack);
    for (const uuid of uuids) {
      const row = entries.get(uuid.split(".").at(-1));
      if (row?.type !== "spell" || row.system?.source?.rules !== "2024" ||
          Number(row.system?.level) !== spellLevel) continue;
      if ([...eligibility].some(([cls, e]) => e.allowed.has(uuid) &&
          (!e.imported.has(uuid) || isImportedPhb2024Spell(e.imported.get(uuid), cls))))
        options.add(uuid);
    }
  }
  return { options: [...options].sort(), eligibility };
}
