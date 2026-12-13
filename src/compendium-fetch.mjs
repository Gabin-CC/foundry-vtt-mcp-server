// Compendium and world item reads by UUID, translated when a translation is installed. Documents are returned as
// stored: no MCP reconstruction of imported content (Native First: content gaps are fixed in data).
import { translateDoc } from "./dnd5e.mjs";
import { message } from "./i18n.mjs";

function parseUuid(uuid) {
  const m = /^Compendium\.([^.]+)\.([^.]+)\.(?:(\w+)\.)?([A-Za-z0-9]{16})$/.exec(uuid || "");
  return m ? { pack: `${m[1]}.${m[2]}`, type: m[3] || "Item", id: m[4] } : null;
}

export async function fetchUuid(fs, uuid) {
  // world items: "Item.<id>" or "Actor.<id>.Item.<id>"
  let m = /^Item\.([A-Za-z0-9]{16})$/.exec(uuid || "");
  if (m) { const d = (await fs.doc("get", "Item", { query: { _id: m[1] } })).find(x => x._id === m[1]); if (d) return structuredClone(d); throw new Error(message(`Not found: ${uuid}`, `Introuvable : ${uuid}`)); }
  m = /^Actor\.([A-Za-z0-9]{16})\.Item\.([A-Za-z0-9]{16})$/.exec(uuid || "");
  if (m) { const d = (await fs.doc("get", "Item", { parentUuid: `Actor.${m[1]}`, query: {} })).find(x => x._id === m[2]); if (d) return d; throw new Error(message(`Not found: ${uuid}`, `Introuvable : ${uuid}`)); }
  const p = parseUuid(uuid);
  if (!p) throw new Error(message(`Invalid compendium UUID: ${uuid}`, `UUID de compendium invalide : ${uuid}`));
  const packs = (fs._packs2 ??= ((await fs.worldData()).packs || []));
  if (packs.some(x => x.id === p.pack)) {
    const d = (await fs.doc("get", p.type, { pack: p.pack, query: { _id: p.id } })).find(x => x._id === p.id);
    if (d) return Object.assign(await translateDoc(p.pack, d), { __pack: p.pack });
  }
  // Entry missing from that compendium (or compendium not installed): the same entry (same _id) in any installed
  // compendium of the same type.
  const found = await findById(fs, p.type, p.id);
  if (found) return Object.assign(await translateDoc(found.pack, found.doc), { __pack: found.pack });
  throw new Error(message(`Resource not found in installed compendiums: ${uuid}`, `Ressource introuvable dans les compendiums installés : ${uuid}`));
}

async function findById(fs, type, id) {
  const packs = (fs._packs2 ??= ((await fs.worldData()).packs || [])).filter(x => x.type === type);
  fs._idIdx ??= new Map(); // pack -> Set(_id)
  for (const pk of packs) {
    if (!fs._idIdx.has(pk.id)) {
      let ids = [];
      try { ids = (await fs.doc("get", type, { pack: pk.id, query: {}, index: true, indexFields: ["_id"] })).map(x => x._id); } catch { /* ignore */ }
      fs._idIdx.set(pk.id, new Set(ids));
    }
    if (fs._idIdx.get(pk.id).has(id)) {
      const d = (await fs.doc("get", type, { pack: pk.id, query: { _id: id } })).find(x => x._id === id);
      if (d) return { pack: pk.id, doc: d };
    }
  }
  return null;
}
