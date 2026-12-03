import { packsOf, packIndex } from "./pack-catalog.mjs";
import { norm } from "./tool-context.mjs";
import { message } from "./i18n.mjs";

const editionOf = doc => {
  const value = String(doc?.system?.source?.rules ?? "");
  return value === "2014" || value === "2024" ? value : "unknown";
};
const editionRank = { "2024": 0, "2014": 1, unknown: 2 };

// Edition metadata is not proof of publisher provenance. Strict searches
// re-read the exact document instead of inferring rules from a pack name or
// relying on a potentially incomplete index. The passed session must already
// enforce Foundry permissions.
export async function searchCompendium(fs, a, { catalog = packsOf, indexOf = packIndex } = {}) {
  if (typeof a.query !== "string") throw new Error("Search query must be a string.");
  if (a.rules !== undefined && !["2014","2024"].includes(a.rules))
    throw new Error("rules must be 2014 or 2024.");
  const q = norm(a.query);
  if (a.rules && !q.trim()) throw new Error("A nonempty query is required for edition-filtered search.");
  const packs = (await catalog(fs)).filter(p => !a.pack || p.id === a.pack);
  const hits = [];
  for (const p of packs) {
    for (const e of await indexOf(fs, p)) {
      if (a.item_type && e.type !== a.item_type) continue;
      if (a.level != null && e.system?.level !== a.level) continue;
      const nf = norm(e.name_fr), ne = norm(e.name);
      const score = nf === q || ne === q ? 3 : nf.startsWith(q) || ne.startsWith(q) ? 2 : nf.includes(q) || ne.includes(q) ? 1 : 0;
      if (!score) continue;
      let rules = editionOf(e);
      if (a.rules) {
        const d = (await fs.doc("get", p.type, { pack: p.id, query: { _id: e._id } })).find(x => x._id === e._id);
        if (!d || editionOf(d) !== a.rules || (a.item_type && d.type !== a.item_type) ||
            (a.level != null && d.system?.level !== a.level)) continue;
        rules = editionOf(d);
      }
      hits.push({ score, pack: p.id, _id: e._id, uuid: `Compendium.${p.id}.${p.type}.${e._id}`,
        nom: e.name_fr || e.name, nom_en: e.name, type: e.type, niveau: e.system?.level,
        rarete: e.system?.rarity || undefined, rules, _r: editionRank[rules], _p: /24$/.test(p.id) ? 0 : 1 });
    }
  }
  hits.sort((x, y) => y.score - x.score || x._r - y._r || x._p - y._p || String(x.nom).localeCompare(String(y.nom)));
  const first = hits[0];
  const note = first?.rules === "2024" && hits.some(h => h.rules === "2014" &&
    h.type === first.type && norm(h.nom_en) === norm(first.nom_en))
    ? message("2024 preferred (a 2014 version also exists)", "2024 privilégié (une version 2014 existe aussi)") : undefined;
  return { total: hits.length, ...(note ? { note } : {}),
    resultats: hits.slice(0, a.limit || 25).map(({ score, _r, _p, ...h }) => h) };
}
