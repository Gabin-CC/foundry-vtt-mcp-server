import test from "node:test";
import assert from "node:assert/strict";
import { STATUS as S, checkClassProgress, checkProvenance, checkFeatPrerequisites,
  checkFeatAbility, checkFeatRepeat, checkFeatCategory, checkAbilityIncrease, checkMandatoryGrant,
  checkHistoricalChoices, checkPreparedCount, checkSpellAccess, checkSpellReplacement,
  checkEquipmentContext, auditCurrentSheet, report } from "../native-client/rules-compliance.mjs";
import { classProgressPreflight, classFacts, CLASS_PRIMARY } from "../native-client/rules-preflight.mjs";
const uuid = n => "Compendium.dnd5e.classes24.Item." + n.repeat(16);
const cls = (n, keys, all = true) => ({ uuid: uuid(n), edition: "2024", primary: { keys, all } });
const fighter = cls("f", ["str","dex"], false), paladin = cls("p", ["str","cha"]),
  artificer = cls("a", ["int"]);
const progress = (over = {}) => checkClassProgress({ level: 4, classes: [fighter],
  incoming: paladin, abilities: { str: 13, dex: 8, cha: 13 }, adding: true, ...over });
test("entry: all classes; fighter OR, paladin AND", () => {
  assert.equal(progress().status, S.OK);
  assert.equal(progress({ abilities: { str: 12, dex: 15, cha: 13 } }).status, S.FAIL);
  assert.equal(progress({ classes: [paladin], incoming: fighter,
    abilities: { str: 13, dex: 8, cha: 12 } }).status, S.FAIL);
  assert.equal(progress({ classes: [fighter, artificer], abilities: { str: 13, cha: 13, int: 12 } }).status, S.FAIL);
});
test("entry: missing evidence, invalid metadata, 20 cap and initial class", () => {
  assert.equal(progress({ incoming: { ...paladin, edition: "2014" } }).status, S.UNKNOWN);
  assert.equal(progress({ abilities: { str: 13 } }).status, S.UNKNOWN);
  assert.equal(progress({ level: 20 }).status, S.FAIL);
  assert.equal(progress({ level: 20, adding: false }).status, S.FAIL);
  assert.equal(progress({ level: 0, classes: [], abilities: {} }).status, S.OK);
  assert.equal(progress({ level: 5, classes: [] }).status, S.UNKNOWN);
});
test("entry: Artificer declared INT in either order; absent metadata is unknown", () => {
  assert.equal(progress({ incoming: artificer, abilities: { dex: 13, int: 13 } }).status, S.OK);
  assert.equal(progress({ classes: [artificer], incoming: fighter, abilities: { dex: 13, int: 12 } }).status, S.FAIL);
  assert.equal(progress({ incoming: { uuid: uuid("a"), edition: "2024" } }).status, S.UNKNOWN);
});
const source = { requestedUuid: uuid("s"), resolvedUuid: uuid("s"), edition: "2024", kind: "spell", book: "PHB2024",
  evidence: { uuid: uuid("s"), kind: "spell", edition: "2024", book: "PHB2024", origin: "official" } };
test("source: exact UUID, verified edition and approved spell book", () => {
  assert.equal(checkProvenance(source).status, S.OK);
  assert.equal(checkProvenance({ ...source, resolvedUuid: uuid("x") }).code, "source_uuid_unverified");
  assert.equal(checkProvenance({ ...source, edition: "2014" }).status, S.FAIL);
  assert.equal(checkProvenance({ ...source, edition: null }).status, S.UNKNOWN);
  assert.equal(checkProvenance({ ...source, evidence: undefined }).status, S.UNKNOWN);
  assert.equal(checkProvenance({ ...source, evidence: { ...source.evidence, ambiguous: true } }).status, S.UNKNOWN);
  assert.equal(checkProvenance({ ...source, book: "WoW", evidence: { ...source.evidence, book: "WoW" } }).status, S.FAIL);
});
test("source: verified correction is not merely a self-reported flag; spell policy scoped", () => {
  const evidence = { ...source.evidence, origin: "verified_correction", replaces: uuid("o"), reviewRef: "review-1" };
  assert.equal(checkProvenance({ ...source, evidence }).status, S.OK);
  assert.equal(checkProvenance({ ...source, evidence: { ...evidence, reviewRef: null } }).status, S.UNKNOWN);
  assert.equal(checkProvenance({ ...source, kind: "feat", book: "other", evidence: { ...evidence, kind: "feat" } }).status, S.OK);
});
test("feat: native map valid/invalid/unknown and incomplete official coverage", () => {
  const map = new Map([["level", { valid: true }]]);
  assert.equal(checkFeatPrerequisites(map, { coverageVerified: true }).status, S.OK);
  assert.equal(checkFeatPrerequisites(map).status, S.UNKNOWN);
  assert.equal(checkFeatPrerequisites(new Map([["items", { valid: false }]])).status, S.FAIL);
  assert.equal(checkFeatPrerequisites(null).status, S.UNKNOWN);
});
test("feat: reviewed ability, repeatability and category", () => {
  assert.equal(checkFeatAbility({ ability: "dex", score: 13, minimum: 13, reviewed: true }).status, S.OK);
  assert.equal(checkFeatAbility({ ability: "dex", score: 12, minimum: 13, reviewed: true }).status, S.FAIL);
  assert.equal(checkFeatRepeat({ canonicalCount: 2, repeatable: true, reviewed: true }).status, S.OK);
  assert.equal(checkFeatRepeat({ canonicalCount: 2, repeatable: false, reviewed: true }).status, S.FAIL);
  assert.equal(checkFeatCategory({ category: "general", allowedCategories: ["origin"], reviewed: true }).status, S.FAIL);
  assert.equal(checkFeatAbility({ ability: "dex", score: 18, minimum: 13 }).status, S.UNKNOWN);
});
test("ability: declared cap and increase, epic exception, missing evidence", () => {
  assert.equal(checkAbilityIncrease({ before: 18, after: 20, cap: 20, allowedIncrease: 2 }).status, S.OK);
  assert.equal(checkAbilityIncrease({ before: 19, after: 21, cap: 20, allowedIncrease: 2 }).status, S.FAIL);
  assert.equal(checkAbilityIncrease({ before: 20, after: 21, cap: 30, allowedIncrease: 1 }).status, S.OK);
  assert.equal(checkAbilityIncrease({ before: 18, after: 20 }).status, S.UNKNOWN);
});
test("grant and history: missing mandatory item vs missing proof; inferred is not historical fidelity", () => {
  assert.equal(checkMandatoryGrant({ required: true, sourceVerified: true, present: false }).status, S.FAIL);
  assert.equal(checkMandatoryGrant({ required: true, present: false }).status, S.UNKNOWN);
  assert.equal(checkMandatoryGrant({ required: true, sourceVerified: true, present: true, record: "RECORDED" }).status, S.OK);
  assert.equal(checkHistoricalChoices([{ provenance: "RECORDED", evidenceRef: "value" }]).fidelity, "PROVEN_FOR_LISTED_CHOICES");
  for (const provenance of ["INFERRED","MISSING","CONFLICTING","USER_SELECTED"])
    assert.equal(checkHistoricalChoices([{ provenance, evidenceRef: "value" }]).fidelity, "UNPROVEN");
  assert.equal(checkHistoricalChoices([]).status, S.UNKNOWN);
});
test("spells: membership, granted exception, count, replacement trigger", () => {
  assert.equal(checkSpellAccess({ member: true, eligibleLevel: true }).status, S.OK);
  assert.equal(checkSpellAccess({ member: false, eligibleLevel: true }).status, S.FAIL);
  assert.equal(checkSpellAccess({ member: false, grantVerified: true }).status, S.OK);
  assert.equal(checkSpellAccess({ member: true }).status, S.UNKNOWN);
  assert.equal(checkPreparedCount({ value: 5, max: 4 }).status, S.FAIL);
  assert.equal(checkSpellReplacement({ count: 2, maximum: 1, trigger: "long_rest", allowedTrigger: "long_rest", verified: true }).status, S.FAIL);
  assert.equal(checkSpellReplacement({ count: 1, maximum: 1, trigger: "other", allowedTrigger: "long_rest", verified: true }).status, S.FAIL);
  assert.equal(checkSpellReplacement({ count: 1, maximum: 1, trigger: "long_rest", allowedTrigger: "long_rest" }).status, S.UNKNOWN);
});
test("equipment not trained: no automatic prohibition; aggregate does not certify incomplete audit", () => {
  assert.equal(checkEquipmentContext({ proficient: false }).status, S.UNKNOWN);
  assert.equal(checkEquipmentContext({ proficient: false, nativeConsequenceVerified: true }).status, S.OK);
  assert.equal(report([]).status, S.UNKNOWN);
  assert.equal(auditCurrentSheet({ type: "character", level: 20 }).status, S.UNKNOWN);
  assert.equal(auditCurrentSheet({ type: "character", level: 21 }).status, S.FAIL);
});
test("native adapter: read-only, scoped canonical lookup, refuses before manager on unknown or illegal", async () => {
  const previousGame = globalThis.game, previousFrom = globalThis.fromUuid;
  const item = (n, keys, all = true) => ({ uuid: uuid(n), identifier: n === "f" ? "fighter" : "paladin", type: "class", pack: "test",
    system: { source: { rules: "2024" }, primaryAbility: { value: new Set(keys), all } },
    _source: { system: { source: { rules: "2024" } } },
    testUserPermission: user => user.id === "owner" });
  const f = item("f", ["str","dex"], false), p = item("p", ["str","cha"]);
  const actor = { itemTypes: { class: [{ uuid: "Actor.x.Item.y", identifier: "fighter", _stats: { compendiumSource: f.uuid } }] },
    system: { details: { level: 4 }, abilities: { str: { value: 13 }, cha: { value: 12 }, dex: { value: 10 } } },
    _source: { system: { abilities: { str: { value: 13 }, cha: { value: 12 }, dex: { value: 10 } } } } };
  const before = JSON.stringify(actor);
  try {
    globalThis.game = { user: { id: "owner" } }; globalThis.fromUuid = async () => f;
    const refusal = await classProgressPreflight(actor, p);
    assert.equal(refusal.status, "invalid_decision");
    assert.equal(refusal.compliance.status, S.FAIL);
    assert.equal(JSON.stringify(actor), before);
    p._source.system.source = {};
    assert.ok((await classProgressPreflight(actor, p)).compliance.diagnostics.some(d => d.status === S.UNKNOWN));
    globalThis.game.user.id = "observer";
    assert.equal((await classProgressPreflight(actor, p)).compliance.diagnostics.some(d => d.status === S.UNKNOWN), true);
    assert.equal(JSON.stringify(actor), before);
  } finally { globalThis.game = previousGame; globalThis.fromUuid = previousFrom; }
});

import { auditNativeEvidence } from "../native-client/rules-evidence.mjs";
function nativeFixture() {
  const grantUuid = uuid("g"), rootUuid = uuid("r");
  class Grant { static typeName = "ItemGrant"; constructor(value = {}) { Object.assign(this,
    { id: "grant", levels: [1], configuration: { items: [{ uuid: grantUuid, optional: false }], optional: false },
      value, appliesToClass: true }); } }
  class ASI { static typeName = "AbilityScoreImprovement"; constructor(value = {}) { Object.assign(this,
    { id: "asi", levels: [4], configuration: { points: 2 }, value }); } }
  // Collection fixture mimics the native iteration and get semantics, not Foundry itself.
  const collection = values => ({ get: id => values.find(v => v.id === id), [Symbol.iterator]: () => values[Symbol.iterator]() });
  const permitted = user => user?.id === "owner";
  const item = (id, type, ref, system = {}, extra = {}) => ({ id, type, _stats: { compendiumSource: ref },
    _source: { system: { source: { rules: "2024" } } }, system, ...extra });
  const source = item("source", "class", null, { identifier: "cleric", advancement: new Map([
    ["grant", new Grant()], ["asi", new ASI()]
  ]) }, { uuid: rootUuid, pack: "dnd5e.classes24", testUserPermission: permitted });
  const root = item("root", "class", rootUuid, { identifier: "cleric", levels: 4, advancement: new Map([
    ["grant", new Grant({ added: { granted: grantUuid } })], ["asi", new ASI({ type: "asi", assignments: { wis: 2 } })]
  ]) });
  const granted = item("granted","feat",grantUuid,{ identifier: "feature" },
    { flags: { dnd5e: { sourceId: grantUuid, advancementOrigin: "root.grant" } } });
  const grantSource = item("grant-source","feat",null,{ identifier: "feature", advancement: new Map() },
    { uuid: grantUuid, pack: "dnd5e.classes24", testUserPermission: permitted });
  const actor = { id: "actor", type: "character", system: { details: { level: 4 } }, itemTypes: { class: [root] },
    items: collection([root,granted]), testUserPermission: permitted };
  const lookup = new Map([[rootUuid,source],[grantUuid,grantSource]]);
  return { actor, source, root, granted, lookup, collection, user: { id: "owner" } };
}
test("native evidence: record and exact source identity are not full legality proof", async () => {
  const { actor, root, granted, lookup, user } = nativeFixture();
  const before = JSON.stringify([root,granted]);
  const result = await auditNativeEvidence(actor, { user, resolve: async u => lookup.get(u) });
  assert.equal(result.status, S.UNKNOWN);
  assert.ok(result.diagnostics.some(d => d.code === "native_grant_recorded" && d.history === "RECORDED"));
  assert.ok(result.diagnostics.some(d => d.code === "native_choice_record_present"));
  assert.equal(JSON.stringify([root,granted]),before);
  await assert.rejects(auditNativeEvidence(actor, { user: { id: "other" }, resolve: async () => { throw Error("must not resolve"); } }), /not visible/);
});
test("native evidence: stale record is conflict; absent record remains unverified", async () => {
  const { actor, root, lookup, collection, user } = nativeFixture();
  actor.items = collection([root]);
  let result = await auditNativeEvidence(actor, { user, resolve: async u => lookup.get(u) });
  assert.equal(result.status, S.FAIL);
  assert.ok(result.diagnostics.some(d => d.code === "native_grant_record_conflicting"));
  root.system.advancement.get("grant").value = {};
  root.system.advancement.get("asi").value = {};
  result = await auditNativeEvidence(actor, { user, resolve: async u => lookup.get(u) });
  assert.equal(result.status, S.UNKNOWN);
  assert.ok(result.diagnostics.some(d => d.code === "native_mandatory_grant_unproven"));
  assert.ok(result.diagnostics.some(d => d.code === "native_choice_record_missing"));
});
test("native evidence: legacy pack, inaccessible source, same UUID mismatch and lookup budget", async () => {
  const { actor, source, lookup, user } = nativeFixture();
  source.pack = "dnd5e.classes";
  let result = await auditNativeEvidence(actor, { user, resolve: async u => lookup.get(u) });
  assert.equal(result.status, S.FAIL);
  source.pack = "dnd5e.classes24";
  source.testUserPermission = () => false;
  result = await auditNativeEvidence(actor, { user, resolve: async u => lookup.get(u) });
  assert.ok(result.diagnostics.some(d => d.code === "native_source_unavailable" && !d.evidence));
  source.testUserPermission = () => true;
  source.system.identifier = "fighter";
  result = await auditNativeEvidence(actor, { user, resolve: async u => lookup.get(u), limit: 1 });
  assert.ok(result.diagnostics.some(d => d.code === "native_source_identity_mismatch"));
  assert.ok(result.diagnostics.some(d => d.code === "native_evidence_limit_reached"));
});

test("reviewed primary constraints: thirteen classes, no missing-data waiver and no contradictory native metadata", () => {
  assert.equal(Object.keys(CLASS_PRIMARY).length,13);
  for (const [identifier,rule] of Object.entries(CLASS_PRIMARY)) {
    const doc = { identifier, uuid: uuid("x"), _source: { system: { source: { rules: "2024" } } }, system: {} };
    const f = classFacts(doc), keys = rule.split(/[|&]/);
    assert.deepEqual(f.primary.keys,keys);
    assert.equal(f.primary.all,!rule.includes("|"));
    const scores = Object.fromEntries(keys.map(k => [k,13]));
    assert.equal(checkClassProgress({level: 2,classes:[f],incoming:f,abilities:scores,adding:true}).status,S.OK);
    assert.equal(checkClassProgress({level: 2,classes:[f],incoming:f,abilities:Object.fromEntries(keys.map(k=>[k,12])),adding:true}).status,S.FAIL);
    doc.system.primaryAbility = {value:new Set(["con"]),all:true};
    assert.equal(classFacts(doc).primary,null);
  }
  assert.equal(classFacts({identifier:"unknown",system:{},_source:{system:{source:{rules:"2024"}}}}).primary,undefined);
});
