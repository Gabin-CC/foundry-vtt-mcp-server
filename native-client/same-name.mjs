// Older books stay usable with the 2024 rules, except where a 2024 book reprints the same thing: "the versions of
// things in this book replace versions from older books" (PHB 2024 p. 5). The equivalence is the *same name*,
// compared without case, accents or punctuation ("Fey Touched" 2014 = "Fey-Touched" 2024). A 2014 document is
// therefore usable only when no 2024 document of the same kind carries the same name. Pure functions, shared by the
// MCP server and the native client.

export const sameNameKey = value => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Drop the 2014 entries replaced by a 2024 entry of the same kind and name.
 * kindOf(e) groups comparable documents (item type); nameOf(e) is the untranslated name or identifier.
 * Returns { kept, replaced: [{ entry, by }] }.
 */
export function withoutReplacedOlder(entries, { kindOf = e => e.type, nameOf = e => e.name, rulesOf = e => e.system?.source?.rules } = {}) {
  const key = e => `${kindOf(e)}|${sameNameKey(nameOf(e))}`;
  const newer = new Map();
  for (const e of entries) if (rulesOf(e) === "2024" && sameNameKey(nameOf(e))) newer.set(key(e), newer.get(key(e)) ?? e);
  const kept = [], replaced = [];
  for (const e of entries) {
    const by = rulesOf(e) === "2014" ? newer.get(key(e)) : undefined;
    if (by) replaced.push({ entry: e, by }); else kept.push(e);
  }
  return { kept, replaced };
}
