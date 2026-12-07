// Class attribution of a spell on an actor.
//
// dnd5e 5.3+ (6.1 included) records the item that granted a spell as
// system.sourceItem = "<type>:<identifier>" ("class:wizard" for a class spell)
// and converts the legacy system.sourceClass ("wizard") only in the client's
// memory (SpellData.#migrateSourceItem in data/item/spell.mjs). Raw socket
// reads therefore see both shapes: read the class through spellClassIdentifier,
// never one field directly, and record it with setSpellClass.

// dnd5e IDENTIFIER_REGEX (utils.mjs): what its IdentifierField accepts after "class:".
const IDENTIFIER = /^[a-zA-Z0-9_-]+$/;
const text = value => String(value || "").trim();

// Class owning the spells granted directly by this class or subclass item.
const ownerOf = item => item?.type === "class" ? text(item.system?.identifier)
  : item?.type === "subclass" ? text(item.system?.classIdentifier) : "";

/**
 * Class identifier recorded for a spell, or "" when it has none.
 *
 * - A non-empty legacy sourceClass comes first: the dnd5e client migration
 *   replaces sourceItem with "class:<sourceClass>", so it is the class
 *   Foundry itself uses.
 * - sourceItem "class:<identifier>" gives the class directly.
 * - With the actor's items, a subclass grant ("subclass:<id>") or a class
 *   feature grant ("feat:<id>" of feat type "class") resolves to the class
 *   that owns it, like dnd5e's getClassIdentifier and like the MCP records its
 *   own advancement grants. Species, background, general feat and item grants,
 *   and the cached spell of a Cast activity, have no class.
 *
 * The identifier keeps its recorded casing: compare it as before.
 */
export function spellClassIdentifier(spell, items = null) {
  const system = spell?.system || {};
  const legacy = text(system.sourceClass);
  if (legacy) return legacy;
  const ref = text(system.sourceItem);
  if (!ref) return "";
  const colon = ref.indexOf(":");
  const type = colon < 0 ? "" : ref.slice(0, colon);
  const identifier = ref.slice(colon + 1).toLowerCase();
  if (type === "class") return ref.slice(colon + 1);
  if (!Array.isArray(items) || spell?.flags?.dnd5e?.cachedFor) return "";
  const source = items.find(i => i?.type !== "spell" && (!type || i.type === type) &&
    text(i.system?.identifier).toLowerCase() === identifier);
  if (source?.type === "class" || source?.type === "subclass") return ownerOf(source);
  if (source?.type !== "feat" || source.system?.type?.value !== "class") return "";
  const flags = source.flags?.dnd5e || {};
  const rootId = text(flags.advancementRoot || flags.advancementOrigin).split(".")[0];
  return rootId ? ownerOf(items.find(i => i?._id === rootId)) : "";
}

/**
 * Record new spell data as a spell of this class, in the dnd5e 6.1 shape
 * (system.sourceItem "class:<identifier>"). Any legacy sourceClass is
 * dropped, since the client would let it replace sourceItem. An identifier
 * dnd5e's IdentifierField would reject is not written: the client would
 * discard the whole spell as invalid.
 */
export function setSpellClass(system, identifier) {
  const id = text(identifier);
  if (IDENTIFIER.test(id)) {
    system.sourceItem = `class:${id}`;
    delete system.sourceClass;
  }
  return system;
}
