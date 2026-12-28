// Read-only audit tools on the native read model: validate_actor and compare_actors read dnd5e's prepared actor data
// (native-client/actions.mjs readSheet) and the native spellbook preview (native-client/spellbook.mjs). Nothing is
// recomputed by the MCP: levels, HP, AC, slots, preparation counts and spell lists all come from dnd5e.
import { isDeepStrictEqual } from "node:util";
import { nativeSheetData } from "./native-actions.mjs";
import { nativeSpellbook } from "./native-advancement.mjs";

function only(args, allowed, label) {
  const extra = Object.keys(args).filter(k => !allowed.includes(k));
  if (extra.length) throw new Error(`Unsupported option for ${label}: ${extra.join(", ")}`);
}

const LIMITS = [
  "Checks only what dnd5e reports on the prepared actor: its preparation warnings, prepared-spell counts against the class formula, and the class spellbook still owed (native spellbook preview).",
  "Features, choices and hit points are applied by dnd5e's advancement manager when a level is gained (advance, progress_actor, build_actor); they are not re-audited from the final sheet.",
  "This is not a full D&D 2024 legality certification."
];

/**
 * Audit of one actor from dnd5e's prepared data. `spellbook` is the native spellbook preview (apply=false, no
 * choices) or an Error when it could not run (e.g. the caller only observes the actor).
 */
export function auditFromNative(sheet, spellbook) {
  const diagnostics = [];
  const check = (severity, code, message, extra = {}) => diagnostics.push({ severity, code, message, ...extra });
  if (sheet.invalidItems) check("error", "invalid_embedded_items",
    "Foundry could not load some items. The sheet is incomplete. Ask the GM to inspect the actor before using these values.",
    { count: sheet.invalidItems });
  for (const warning of sheet.warnings ?? []) check("warning", "dnd5e_warning", warning);
  for (const c of sheet.spellcasting?.classes ?? []) {
    const p = c.prepared;
    if (p && Number.isFinite(p.max) && p.value > p.max) {
      check("error", "prepared_over_maximum", `${c.class}: ${p.value} spells prepared, dnd5e's maximum is ${p.max}.`, { class: c.identifier });
    }
  }
  if (sheet.type === "character" && !sheet.invalidItems) {
    if (spellbook instanceof Error) {
      check("unverified", "missing_entitlement_unchecked", `The class spellbook could not be checked: ${spellbook.message}`);
    } else if (spellbook) {
      // The top-level gaps already include the class plans' incomplete choices.
      // Missing or ambiguous options cannot prove that the character owes a spell.
      if (spellbook.status === "incomplete") {
        const gaps = spellbook.incomplete ?? [];
        for (const { class: cls, key, reason, required, available } of gaps) {
          check("unverified", "missing_entitlement_unchecked", "Native spell options could not be verified.",
            { class: cls, key, reason, required, available });
        }
        if (!gaps.length) check("unverified", "missing_entitlement_unchecked", "Native spellbook preview incomplete.");
      }
      for (const d of spellbook.decisions ?? []) {
        if (d.unverified || d.count === null) {
          check("unverified", "missing_entitlement_unchecked", d.note ?? "No native count available.", { class:d.class, kind:d.kind });
          continue;
        }
        check("warning", "missing_entitlement", `${d.class}: ${d.count} ${d.kind} owed and not chosen. Run complete_actor to choose them.`,
          { class: d.class, kind: d.kind, count: d.count });
      }
      // Without choices, the spellbook plan adds only what policy grants without a decision: the whole class list.
      for (const p of spellbook.plan ?? []) {
        const missing = Array.isArray(p.add) ? p.add.length : Number(p.add) || 0;
        if (missing) {
          check("warning", "missing_entitlement", `${p.class}: ${missing} class spell(s) owed (whole class list, unprepared) and absent. Run complete_actor to add them.`,
            { class: p.class, kind: "class_list", count: missing });
        }
      }
      for (const error of spellbook.errors ?? []) check("error", "spellbook_invalid", error);
    }
  }
  const summary = { errors: 0, warnings: 0, unverified: 0 };
  for (const d of diagnostics) summary[d.severity === "error" ? "errors" : d.severity === "warning" ? "warnings" : "unverified"]++;
  return {
    actor: { id: sheet.id, name: sheet.name, class_levels: sheet.classes.map(c => ({ name: c.name, identifier: c.identifier, level: c.levels,
      ...(c.subclass ? { subclass: c.subclass } : {}) })), total_level: sheet.level },
    read_only: true, engine: "native",
    status: summary.errors ? "issues" : summary.unverified ? "incomplete" : summary.warnings ? "review" : "passed_native_checks",
    summary, diagnostics, limits: LIMITS
  };
}

export async function nativeValidate(session, a, actor) {
  only(a, ["actor"], "validate_actor");
  const sheet = await nativeSheetData(session, actor);
  let spellbook = null;
  if (sheet.type === "character" && !sheet.invalidItems) {
    try { spellbook = await nativeSpellbook(session, { actor: actor._id }, actor); }
    catch (error) { spellbook = error; }
  }
  return auditFromNative(sheet, spellbook);
}

/* -------------------------------------------- */

const counts = list => {
  const map = new Map();
  for (const x of list) map.set(x, (map.get(x) || 0) + 1);
  return map;
};
function missingFrom(a, b) {
  const need = counts(a), have = counts(b), missing = [];
  for (const [name, n] of need) for (let i = 0; i < n - (have.get(name) || 0); i++) missing.push(name);
  return missing.sort((x, y) => x.localeCompare(y));
}

/** Comparable view of a native sheet, without embedded IDs or campaign state (current HP, used slots, uses). */
export function comparableSheet(s) {
  return {
    values: {
      level: s.level ?? s.cr ?? null,
      classes: s.classes.map(c => `${c.identifier || c.name} ${c.levels}${c.subclass ? ` (${c.subclass})` : ""}`).sort(),
      hp_max: s.hp?.max ?? null, ac: s.ac?.value ?? null, proficiency_bonus: s.prof ?? null,
      abilities: Object.fromEntries(Object.entries(s.abilities ?? {}).map(([k, v]) => [k, v.value])),
      saving_throws: Object.fromEntries(Object.entries(s.abilities ?? {}).map(([k, v]) => [k, v.save])),
      skills: Object.fromEntries(Object.entries(s.skills ?? {}).filter(([, v]) => v.proficient > 0).map(([k, v]) => [k, v.proficient])),
      spell_slots: Object.fromEntries((s.slots ?? []).map(x => [x.key, x.max])),
      spellcasting: (s.spellcasting?.classes ?? []).map(c => ({ class: c.identifier, dc: c.dc, attack: c.attack, prepared_max: c.prepared?.max ?? null }))
        .sort((a, b) => String(a.class).localeCompare(String(b.class))),
      resources: Object.fromEntries((s.resources ?? []).map(r => [r.label, r.max])),
      weapon_masteries: [...(s.weapon_proficiencies?.mastery ?? [])].sort()
    },
    contents: {
      features: (s.features ?? []).map(f => f.name),
      spells: (s.spells ?? []).map(x => `${x.name} (${x.level})`),
      prepared_spells: (s.spells ?? []).filter(x => x.prepared).map(x => `${x.name} (${x.level}) [${x.prepared}]`),
      equipped: (s.inventory ?? []).filter(i => i.equipped).map(i => i.name),
      attuned: (s.inventory ?? []).filter(i => i.attuned).map(i => i.name),
      inventory: (s.inventory ?? []).flatMap(i => Array(Math.max(1, Number(i.quantity) || 1)).fill(i.name))
    }
  };
}

export function compareNativeSheets(source, target) {
  if (source.invalidItems || target.invalidItems) return {
    engine: "native", status: "incomplete", identical: null,
    invalid_items: { source: source.invalidItems ?? 0, target: target.invalidItems ?? 0 },
    note: "Foundry could not load every item. Resolve the invalid documents before comparing these actors."
  };
  const a = comparableSheet(source), b = comparableSheet(target);
  const values = {};
  for (const key of Object.keys(a.values)) {
    if (!isDeepStrictEqual(a.values[key], b.values[key])) values[key] = { source: a.values[key], target: b.values[key] };
  }
  const contents = {};
  for (const key of Object.keys(a.contents)) {
    const missing = missingFrom(a.contents[key], b.contents[key]), extra = missingFrom(b.contents[key], a.contents[key]);
    if (missing.length || extra.length) contents[key] = { missing, extra };
  }
  return {
    identical: !Object.keys(values).length && !Object.keys(contents).length,
    value_differences: values, content_differences: contents, engine: "native",
    note: "Structural comparison of dnd5e's prepared data (current HP, spent slots and uses excluded); not proof of rules legality."
  };
}

export async function nativeCompare(session, a, source, target) {
  only(a, ["source", "target"], "compare_actors");
  const [s, t] = [await nativeSheetData(session, source), await nativeSheetData(session, target)];
  return { source: { id: source._id, name: source.name }, target: { id: target._id, name: target.name }, ...compareNativeSheets(s, t) };
}
