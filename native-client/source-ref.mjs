// Exact compendium source of an embedded document and a stable digest of plain values.
// Helpers only: no admission, no certification.
import { createHash } from "node:crypto";

const UUID = /^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;

/** The single compendium UUID an owned item was created from, or null. */
export function exactOwnedRef(item) {
  const refs = [...new Set([item?._stats?.compendiumSource, item?.flags?.dnd5e?.sourceId].filter(Boolean))];
  return refs.length === 1 && UUID.test(refs[0]) ? refs[0] : null;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}

/** Order-independent digest of JSON-compatible data (e.g. a preview's decision transcript). */
export function valueDigest(value) {
  return createHash("sha256").update(JSON.stringify(canonical(value) ?? null), "utf8").digest("hex");
}

/**
 * Whether doc is what link designates: the same UUID, or dnd5e's own redirect of a premium-module pack to its SRD
 * pack (CONFIG.compendium.uuidRedirects, registered by dnd5e only while that module is inactive, e.g. the 2024 High Elf
 * grants Compendium.dnd-players-handbook.spells.Item.phbsplPrestidigi, which Foundry resolves in dnd5e.spells24).
 */
export function nativeRedirectMatches(link, doc, config = globalThis.CONFIG) {
  if (typeof link !== "string" || !doc?.uuid) return false;
  if (doc.uuid === link) return true;
  const m = /^(Compendium\.[^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/.exec(link);
  const target = m ? config?.compendium?.uuidRedirects?.[m[1]] : undefined;
  return typeof target === "string" && /^Compendium\.dnd5e\.[^.]+$/.test(target) && doc.uuid === `${target}.Item.${m[2]}`;
}

/** A compendium or world document the user may read, or null. */
export async function readableDocument(uuid, user = globalThis.game?.user) {
  if (typeof uuid !== "string" || !uuid) return null;
  let doc;
  try { doc = await fromUuid(uuid); } catch { return null; }
  if (!doc || !nativeRedirectMatches(uuid, doc)) return null;
  if (typeof doc.testUserPermission === "function" && !doc.testUserPermission(user, "OBSERVER")) return null;
  return doc;
}
