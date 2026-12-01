// Completion of an existing D&D 2024 character: everything the rules grant at
// its current levels and that the sheet lacks. Read-only plan + separate apply.
//  1. whole class spell list (unprepared) for classes preparing after a Long Rest;
//  2. class/subclass features that the (rebuilt) advancements grant at the
//     current level but that are absent from the sheet;
//  3. choices due at the current level and not made (e.g. maneuvers, a tool or
//     skill proficiency of a feature, missing invocations): asked, never guessed;
//  4. features fuelled by a parent dice scale whose uses were left empty.
import { plan as advPlan, apply as advApply, fetchUuid } from "./advancement.mjs";
import { rebuiltAdvancements, supplementAdvancements, scaleUsesFormula } from "./synth.mjs";
import { planAccessibleClassSpells, applyAccessibleClassSpells, summarizeAccess } from "./class-spell-access.mjs";
import { message } from "./i18n.mjs";

const advList = item => Array.isArray(item?.system?.advancement) ? item.system.advancement : Object.values(item?.system?.advancement || {});
const sourceOf = i => i?._stats?.compendiumSource || i?.flags?.dnd5e?.sourceId || null;
const COMPENDIUM = /^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;

async function rawSource(fs, item) {
  const m = COMPENDIUM.exec(sourceOf(item) || "");
  if (!m) return null;
  return (await fs.doc("get", "Item", { pack: m[1], query: { _id: m[2] } }).catch(() => [])).find(x => x._id === m[2]) || null;
}

/** Level that governs an embedded class/subclass/feature root, or null. */
function levelOf(actor, item) {
  const classes = (actor.items || []).filter(i => i.type === "class");
  if (item.type === "class") return Number(item.system?.levels) || 0;
  if (item.type === "subclass") return Number(classes.find(c => c.system?.identifier === item.system?.classIdentifier)?.system?.levels) || 0;
  const root = String(item.flags?.dnd5e?.advancementRoot || item.flags?.dnd5e?.advancementOrigin || "").split(".")[0];
  const owner = (actor.items || []).find(i => i._id === root);
  if (owner?.type === "class") return Number(owner.system?.levels) || 0;
  if (owner?.type === "subclass") return levelOf(actor, owner);
  return classes.reduce((n, c) => n + (Number(c.system?.levels) || 0), 0);
}

/** Per-level count of choices already recorded on an ItemChoice. */
const recorded = adv => Object.fromEntries(Object.entries(adv.value?.added || {})
  .map(([l, v]) => [l, v && typeof v === "object" ? Object.keys(v).length : 0]));

/**
 * Items, advancements and choices still owed at the current levels.
 * @returns {{roots: Array, spells: Array, uses: Array, missing: Array}}
 */
export async function planCompletion(fs, actor) {
  const items = actor.items || [];
  const owned = new Set(items.map(sourceOf).filter(Boolean));
  for (const it of items) for (const a of advList(it))
    for (const v of Object.values(a.value?.added || {}))
      if (typeof v === "string") owned.add(v); else if (v && typeof v === "object") Object.values(v).forEach(u => owned.add(u));
  const roots = [], missing = [];
  for (const item of items) {
    const level = levelOf(actor, item);
    if (!level) continue;
    const advs = [];
    const defs = []; // advancement definitions to (re)write on the embedded item
    const embedded = new Map(advList(item).map(a => [a._id, a]));
    // 2. rebuilt Plutonium advancements (classes and subclasses only)
    if (["class", "subclass"].includes(item.type)) {
      const raw = await rawSource(fs, item);
      // Same advancements as the synthesized source: everything for an uncurated Plutonium entry,
      // only the supplement for a curated one (hand-written advancements are kept as they are).
      const curated = raw && advList(raw).some(a => ["ItemGrant", "ItemChoice"].includes(a.type));
      const rebuilt = !raw ? [] : curated ? await supplementAdvancements(fs, advList(raw), item, raw)
        : await rebuiltAdvancements(fs, item, raw);
      for (const a of rebuilt) {
        const mine = embedded.get(a._id);
        if (a.type === "ItemGrant") {
          if (Number(a.level || 0) > level) continue;
          const lacking = (a.configuration?.items || []).filter(i => !owned.has(i.uuid) && !i.optional);
          if (!lacking.length) continue;
          defs.push({ ...a, value: mine?.value || {} });
          advs.push({ ...a, configuration: { ...a.configuration, items: lacking }, __merge: true });
          missing.push({ objet: item.name, niveau: a.level, type: "feature", elements: lacking.map(i => i.uuid) });
        } else if (!mine && ["ItemChoice", "Trait"].includes(a.type)) {
          const due = a.type === "Trait" ? Number(a.level || 0) <= level
            : Object.entries(a.configuration?.choices || {}).some(([l, c]) => Number(l) <= level && Number(c?.count) > 0);
          if (!due) continue;
          defs.push(a);
          advs.push(a);
          missing.push({ objet: item.name, type: "choice", titre: a.title || a.type });
        }
      }
    }
    // 3. ItemChoice already on the item with fewer recorded choices than due
    for (const a of advList(item)) {
      if (a.type !== "ItemChoice" || advs.some(x => x._id === a._id)) continue;
      const have = recorded(a);
      const deficit = {};
      for (const [l, c] of Object.entries(a.configuration?.choices || {})) {
        const n = Number(c?.count ?? c) || 0;
        if (n > 0 && Number(l) <= level && (have[l] || 0) < n) deficit[l] = { ...c, count: n - (have[l] || 0) };
      }
      if (Object.keys(deficit).length) missing.push({ objet: item.name, type: "choice", titre: a.title || item.name,
        niveaux: Object.keys(deficit).map(Number) });
      if (Object.keys(deficit).length) advs.push({ ...a, level: undefined, configuration: { ...a.configuration, choices: deficit }, __merge: true });
    }
    if (advs.length) roots.push({ item, level, advs, defs });
  }
  // 4. uses fed by a parent's dice scale
  const uses = [];
  for (const it of items.filter(i => i.type === "feat")) {
    const parentId = String(it.flags?.dnd5e?.advancementOrigin || "").split(".")[0];
    const parent = items.find(i => i._id === parentId);
    const formula = parent ? scaleUsesFormula(it, parent) : null;
    if (formula) { uses.push({ _id: it._id, name: it.name, "system.uses.max": formula });
      missing.push({ objet: it.name, type: "uses", formule: formula }); }
  }
  // 1. whole class spell list
  const spells = (await planAccessibleClassSpells(fs, actor)).filter(e => e.missing.length);
  for (const e of spells) missing.push({ objet: e.cls.name, type: "class_spell_list", nombre: e.missing.length });
  return { roots, spells, uses, missing };
}

/** Plan the advancement steps (and pending choices) of a completion plan. */
export async function stepsOf(fs, actor, completion, choices = {}) {
  const out = [], pending = [], warnings = [];
  const originalClass = actor.system?.details?.originalClass;
  for (const r of completion.roots) {
    const temp = { ...r.item, system: { ...r.item.system, advancement: r.advs } };
    const isFirstClass = r.item.type !== "class" || !originalClass || originalClass === r.item._id;
    const p = await advPlan(fs, actor, temp, { fromLevel: 1, toLevel: r.level, choices, isFirstClass });
    out.push({ root: r, steps: p.steps });
    pending.push(...p.pending.map(x => ({ ...x, origine: r.item.name })));
    warnings.push(...p.warnings);
  }
  return { plans: out, pending, warnings };
}

/** Apply a fully resolved completion. Recorded advancement values are merged, never replaced. */
export async function applyCompletion(fs, actor, completion, planned, { findActor }) {
  const log = [];
  for (const { root, steps } of planned.plans) {
    const before = new Map(advList(root.item).map(a => [a._id, structuredClone(a.value || {})]));
    const defs = Object.fromEntries(root.defs.map(d => [`system.advancement.${d._id}`, d]));
    if (Object.keys(defs).length)
      await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`, updates: [{ _id: root.item._id, ...defs }], modifiedTime: Date.now() });
    if (steps.length) log.push(...await advApply(fs, await findActor(fs, actor._id), root.item._id, steps, {}));
    // merge value.added with what was recorded before this run
    const fresh = (await findActor(fs, actor._id)).items.find(i => i._id === root.item._id);
    const upd = { _id: root.item._id };
    for (const a of advList(fresh)) {
      const old = before.get(a._id)?.added;
      if (!old || !Object.keys(old).length) continue;
      const cur = a.value?.added || {};
      const merged = structuredClone(old);
      for (const [k, v] of Object.entries(cur)) {
        if (v && typeof v === "object") merged[k] = { ...(merged[k] && typeof merged[k] === "object" ? merged[k] : {}), ...v };
        else merged[k] = v;
      }
      upd[`system.advancement.${a._id}.value.added`] = merged;
    }
    if (Object.keys(upd).length > 1)
      await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`, updates: [upd], modifiedTime: Date.now() });
  }
  if (completion.uses.length) {
    await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`,
      updates: completion.uses.map(({ name, ...u }) => u), modifiedTime: Date.now() });
    log.push(...completion.uses.map(u => message(`${u.name}: uses = ${u["system.uses.max"]}`, `${u.name} : utilisations = ${u["system.uses.max"]}`)));
  }
  if (completion.spells.length)
    log.push(...await applyAccessibleClassSpells(fs, await findActor(fs, actor._id), completion.spells));
  return log;
}

export const describeCompletion = completion => ({
  sorts_de_classe: summarizeAccess(completion.spells),
  manques: completion.missing,
  utilisations: completion.uses.map(u => ({ objet: u.name, max: u["system.uses.max"] }))
});

export { fetchUuid };
