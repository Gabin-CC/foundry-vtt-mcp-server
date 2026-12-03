import { translations, trFor } from "./dnd5e.mjs";

export async function packsOf(fs) {
  if (!fs._packs || Date.now() - fs._packsAt > 10 * 60 * 1000) {
    const w = await fs.worldData();
    fs._packs = w.packs || []; fs._packsAt = Date.now(); fs._idx = new Map();
  }
  return fs._packs;
}
export async function packIndex(fs, pack) {
  const current = (await packsOf(fs)).find(p => p.id === pack.id && p.type === pack.type);
  if (!current) return [];
  if (!fs._idx.has(pack.id)) {
    const fields = ["_id", "name", "type", "img", "system.level", "system.rarity", "system.price", "system.source.rules"];
    let idx = [];
    try { idx = await fs.doc("get", pack.type, { pack: pack.id, query: {}, index: true, indexFields: fields }); } catch { idx = []; }
    const tr = await translations(pack.id);
    fs._idx.set(pack.id, idx.map(e => ({ ...e, name_fr: trFor(tr, e)?.name || null })));
  }
  return fs._idx.get(pack.id);
}
