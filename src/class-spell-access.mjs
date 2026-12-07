// Full class spell list for D&D 2024 classes that prepare from their whole
// list after a Long Rest (PHB 2024 "Changing Your Prepared Spells"):
//  - Cleric, Druid: change any prepared spells after a Long Rest;
//  - Paladin, Ranger: replace one prepared spell after a Long Rest.
// Every spell of their list for which the class has spell slots is therefore
// available to them; it is put on the sheet UNPREPARED so the player can swap
// it in, without counting against the prepared limit. Wizards prepare from
// their spellbook only; Bards, Sorcerers and Warlocks change spells only on
// gaining a level: they never receive the whole list.
import { slotMax } from "./dnd5e.mjs";
import { fetchUuid } from "./advancement.mjs";
import { classSpellList } from "./spells.mjs";
import { eligible2024ClassSpells } from "./imported-2024-spells.mjs";
import { message } from "./i18n.mjs";
import { setSpellClass } from "./spell-class.mjs";

export const LONG_REST_FULL_LIST = Object.freeze({
  cleric: "any", druid: "any", paladin: "one", ranger: "one"
});

const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const sourceOf = i => i?._stats?.compendiumSource || i?.flags?.dnd5e?.sourceId || null;

/** Highest spell level this class alone unlocks (multiclass slots never unlock more). */
export function classMaxSpellLevel(cls) {
  const slots = slotMax({ items: [cls], system: { spells: {} } });
  return Math.max(0, Number(slots.pactLevel) || 0,
    ...Object.keys(slots).filter(k => /^spell[1-9]$/.test(k)).map(k => Number(k.slice(5))));
}

/** True when this embedded class prepares from its whole class list (2024 rules only). */
export const preparesFromFullList = cls => cls?.type === "class" &&
  String(cls.system?.source?.rules || "") === "2024" &&
  Object.hasOwn(LONG_REST_FULL_LIST, String(cls.system?.identifier || "").toLowerCase()) &&
  (cls.system?.spellcasting?.progression || "none") !== "none";

/**
 * Accessible class spells missing from the sheet, per eligible class.
 * The list is the installed dnd5e journal list plus 2024 book imports that
 * declare the class (same eligibility as spell selection); spells already
 * owned in any form (prepared, always prepared, granted, cached) are skipped.
 */
export async function planAccessibleClassSpells(fs, actor) {
  const items = actor.items || [];
  const ownedSources = new Set(items.filter(i => i.type === "spell").map(sourceOf).filter(Boolean));
  const ownedKeys = new Set(items.filter(i => i.type === "spell")
    .flatMap(i => [norm(i.system?.identifier), norm(i.name)]).filter(Boolean));
  const out = [];
  for (const cls of items.filter(preparesFromFullList)) {
    const id = String(cls.system.identifier).toLowerCase();
    const maxLvl = classMaxSpellLevel(cls);
    if (maxLvl < 1) continue;
    let eligibility;
    try { eligibility = await eligible2024ClassSpells(fs, id); } catch { continue; }
    const list = await classSpellList(fs, cls);
    const missing = list.filter(s => s.level >= 1 && s.level <= maxLvl && s.rules === "2024" &&
      eligibility.allowed.has(s.uuid) && !ownedSources.has(s.uuid) && !ownedKeys.has(norm(s.key)));
    out.push({ cls, id, maxLvl, rule: LONG_REST_FULL_LIST[id], missing });
  }
  return out;
}

/** Create the missing accessible spells as unprepared class spells. */
export async function applyAccessibleClassSpells(fs, actor, plan) {
  const log = [];
  for (const entry of plan) {
    const data = [];
    for (const s of entry.missing) {
      let d;
      try { d = structuredClone(await fetchUuid(fs, s.uuid)); } catch { continue; }
      if (d.type !== "spell") continue;
      delete d._id; delete d.folder; delete d.sort; delete d.ownership; delete d.__pack;
      d._stats = { ...(d._stats || {}), compendiumSource: s.uuid };
      d.flags = { ...(d.flags || {}), dnd5e: { ...(d.flags?.dnd5e || {}), sourceId: s.uuid },
        mcp: { ...(d.flags?.mcp || {}), classSpellList: entry.id } };
      setSpellClass(d.system, entry.id);
      d.system.prepared = 0;
      d.system.method = "spell";
      delete d.system.preparation;
      data.push(d);
    }
    if (data.length) await fs.doc("create", "Item", { parentUuid: `Actor.${actor._id}`, data, modifiedTime: Date.now() });
    log.push(message(`${entry.cls.name}: ${data.length} class spell(s) of levels 1-${entry.maxLvl} added unprepared (whole list available after a Long Rest)`,
      `${entry.cls.name} : ${data.length} sort(s) de classe de niveau 1 à ${entry.maxLvl} ajoutés non préparés (toute la liste est accessible après un repos long)`));
  }
  return log;
}

/** Summary for previews and validation. */
export const summarizeAccess = plan => plan.map(e => ({ classe: e.cls.name, identifiant: e.id,
  regle: e.rule === "any" ? "long rest: change any prepared spell" : "long rest: replace one prepared spell",
  niveau_max: e.maxLvl, sorts_manquants: e.missing.length,
  exemples: e.missing.slice(0, 8).map(s => `${s.name} (${s.level})`) }));
