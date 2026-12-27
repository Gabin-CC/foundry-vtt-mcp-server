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

// Included in the existing explicit npm check test list without editing shared package scripts.

test("an unknown native book size is unverified, never a calculated shortfall", () => {
  const audit = auditFromNative(sheet(), { status:"decision_required",
    decisions:[{class:"wizard",kind:"spellbook",count:null,unverified:true}] });
  assert.equal(audit.status,"incomplete");
  assert.deepEqual(audit.diagnostics.map(d=>d.code),["missing_entitlement_unchecked"]);
});
