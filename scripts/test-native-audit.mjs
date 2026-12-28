// validate_actor and compare_actors on the native read model: findings come from dnd5e's prepared data and the native
// spellbook preview, never from MCP calculators.
import test from "node:test";
import assert from "node:assert/strict";
process.env.NO_LISTEN = "1";
const { auditFromNative, compareNativeSheets, nativeValidate, nativeCompare } = await import("../src/native-audit.mjs");

const sheet = (over = {}) => ({
  id: "a".repeat(16), name: "Probe", type: "character", level: 5, cr: null, prof: 3,
  classes: [{ name: "Cleric", identifier: "cleric", levels: 5, subclass: "Light Domain" }],
  hp: { value: 20, max: 38, temp: 0 }, ac: { value: 18 },
  abilities: { wis: { value: 16, mod: 3, save: 6 }, str: { value: 10, mod: 0, save: 0 } },
  skills: { ins: { proficient: 1, total: 6 }, ath: { proficient: 0, total: 0 } },
  slots: [{ key: "spell1", level: 1, value: 1, max: 4 }],
  spellcasting: { classes: [{ class: "Cleric", identifier: "cleric", dc: 14, attack: 6, prepared: { value: 8, max: 8 } }] },
  resources: [], spells: [{ name: "Bless", level: 1 }], features: [{ name: "Channel Divinity" }],
  inventory: [{ name: "Mace", quantity: 1 }], weapon_proficiencies: { mastery: [] }, warnings: [], ...over
});

test("validate: dnd5e's own findings, owed spellbook decisions and class list", () => {
  const ok = auditFromNative(sheet(), { status: "preview", plan: [{ class: "cleric", add: [] }] });
  assert.equal(ok.status, "passed_native_checks");
  assert.equal(ok.engine, "native");
  const report = auditFromNative(sheet({ warnings: ["Missing armor proficiency"],
    spellcasting: { classes: [{ class: "Cleric", identifier: "cleric", prepared: { value: 9, max: 8 } }] } }),
  { status: "decision_required", decisions: [{ key: "spellbook:cleric:cantrips", kind: "cantrips", class: "cleric", count: 1 }],
    plan: [{ class: "cleric", add: 12 }] });
  assert.equal(report.status, "issues");
  assert.deepEqual(report.diagnostics.map(d => d.code).sort(),
    ["dnd5e_warning", "missing_entitlement", "missing_entitlement", "prepared_over_maximum"]);
  assert.ok(report.diagnostics.some(d => d.kind === "class_list" && d.count === 12));
  const unchecked = auditFromNative(sheet(), new Error("Actor ownership required"));
  assert.equal(unchecked.status, "incomplete");
  assert.equal(auditFromNative(sheet({ type: "npc" }), null).status, "passed_native_checks");
});

test("compare: prepared values and contents, without IDs or spent resources", () => {
  const same = compareNativeSheets(sheet(), sheet({ id: "b".repeat(16), hp: { value: 1, max: 38 },
    slots: [{ key: "spell1", level: 1, value: 4, max: 4 }] }));
  assert.equal(same.identical, true);
  const diff = compareNativeSheets(sheet(), sheet({ ac: { value: 16 }, spells: [{ name: "Bless", level: 1 }, { name: "Command", level: 1 }],
    inventory: [{ name: "Mace", quantity: 2 }] }));
  assert.equal(diff.identical, false);
  assert.deepEqual(diff.value_differences.ac, { source: 18, target: 16 });
  assert.deepEqual(diff.content_differences.spells, { missing: [], extra: ["Command (1)"] });
  assert.deepEqual(diff.content_differences.inventory, { missing: [], extra: ["Mace"] });
});

test("validate and compare refuse options and need the native client", async () => {
  const session = { session: "s", userId: "u".repeat(16) };
  const actor = { _id: "a".repeat(16) };
  await assert.rejects(nativeValidate(session, { actor: "x", strict: true }, actor), /Unsupported option/);
  await assert.rejects(nativeCompare(session, { source: "x", target: "y", engine: "legacy" }, actor, actor), /Unsupported option/);
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeValidate(session, { actor: "x" }, actor), /disabled/);
  await assert.rejects(nativeCompare(session, { source: "x", target: "y" }, actor, actor), /disabled/);
});

test("Foundry's invalid embedded items prevent a clean audit or equality claim", async t => {
  const { readSheet } = await import("../native-client/actions.mjs");
  const { formatNativeSheet } = await import("../src/native-actions.mjs");
  const items = Object.assign([], { invalidDocumentIds: new Set(["private-item-id"]) });
  const actor = { id: "a", type: "character", system: {}, itemTypes: {}, items, statuses: [],
    testUserPermission: (_user, level) => level === "OBSERVER" };
  const previous = globalThis.game;
  t.after(() => {
    if (previous === undefined) delete globalThis.game;
    else globalThis.game = previous;
  });
  globalThis.game = { actors: new Map([[actor.id, actor]]), user: {} };
  const partial = readSheet({ actorId: actor.id });
  assert.equal(partial.invalidItems, 1);
  assert.ok(!JSON.stringify(partial).includes("private-item-id"));
  const view = formatNativeSheet(partial);
  assert.equal(view.incomplete, true);
  assert.equal(view.invalid_items, 1);
  const report = auditFromNative(partial, new Error("unavailable"));
  assert.equal(report.status, "issues");
  assert.deepEqual(report.diagnostics.map(d => d.code), ["invalid_embedded_items"]);
  assert.equal(report.diagnostics[0].count, 1);
  assert.equal(compareNativeSheets(partial, partial).identical, null);
  assert.deepEqual(compareNativeSheets(sheet(), partial).invalid_items, { source: 0, target: 1 });
  assert.equal(compareNativeSheets(partial, sheet()).status, "incomplete");
  items.invalidDocumentIds.clear();
  const valid = readSheet({ actorId: actor.id });
  assert.equal(formatNativeSheet(valid).incomplete, undefined);
  assert.equal(compareNativeSheets(valid, valid).identical, true);
});

test("an unknown native book size is unverified, never a calculated shortfall", () => {
  const audit = auditFromNative(sheet(), { status:"decision_required",
    decisions:[{class:"wizard",kind:"spellbook",count:null,unverified:true}] });
  assert.equal(audit.status,"incomplete");
  assert.deepEqual(audit.diagnostics.map(d=>d.code),["missing_entitlement_unchecked"]);
});

test("an incomplete native choice cannot pass validation or be inferred from a missing book", () => {
  const gap = { class: "cleric", key: "spellbook:cleric:prepared", required: 2, available: 1,
    reason: "native_spell_options_missing" };
  const report = auditFromNative(sheet(), { status: "incomplete", incomplete: [gap],
    plan: [{ class: "cleric", add: 0, incomplete: [gap] }] });
  assert.equal(report.status, "incomplete");
  assert.deepEqual(report.summary, { errors: 0, warnings: 0, unverified: 1 });
  assert.equal(report.diagnostics[0].reason, gap.reason);
  assert.equal(report.diagnostics[0].key, gap.key);
  assert.equal(report.diagnostics[0].available, 1);
  assert.equal(auditFromNative(sheet(), { status: "incomplete" }).status, "incomplete");
});

test("compare observes spell preparation, equipment and attunement even with equal totals", () => {
  const a = sheet({ spells: [{ name: "Bless", level: 1, prepared: 1 }, { name: "Command", level: 1, prepared: 0 }],
    inventory: [{ name: "Ring", quantity: 1, equipped: true, attuned: false }] });
  const b = structuredClone(a);
  b.spells.reverse();
  assert.equal(compareNativeSheets(a, b).identical, true);
  b.spells[0].prepared = 1;
  b.spells[1].prepared = 0;
  b.inventory[0].equipped = false;
  b.inventory[0].attuned = true;
  const diff = compareNativeSheets(a, b);
  assert.equal(diff.identical, false);
  assert.equal(diff.content_differences.spells, undefined);
  assert.equal(diff.content_differences.inventory, undefined);
  assert.deepEqual(diff.content_differences.equipped, { missing: ["Ring"], extra: [] });
  assert.deepEqual(diff.content_differences.attuned, { missing: [], extra: ["Ring"] });
  assert.deepEqual(diff.content_differences.prepared_spells.missing, ["Bless (1) [1]"]);
  assert.deepEqual(diff.content_differences.prepared_spells.extra, ["Command (1) [1]"]);
  b.spells[0].prepared = 2;
  assert.notDeepEqual(compareNativeSheets(a, b).content_differences.prepared_spells, diff.content_differences.prepared_spells);
});

test("class order and object key order are not mechanical differences", () => {
  const a = sheet();
  a.spellcasting.classes.push({ class: "Wizard", identifier: "wizard", dc: 13, attack: 5 });
  const b = structuredClone(a);
  b.spellcasting.classes.reverse();
  b.abilities = Object.fromEntries(Object.entries(b.abilities).reverse());
  assert.equal(compareNativeSheets(a, b).identical, true);
});
