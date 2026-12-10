import test from "node:test";
import assert from "node:assert/strict";
import { STATUS as S, checkClassProgress, checkProvenance, checkFeatPrerequisites,
  checkFeatAbility, checkFeatRepeat, checkFeatCategory, checkAbilityIncrease, checkMandatoryGrant,
  checkHistoricalChoices, checkPreparedCount, checkSpellAccess, checkSpellReplacement,
  checkEquipmentContext, auditCurrentSheet, report } from "../native-client/rules-compliance.mjs";
import { classProgressPreflight } from "../native-client/rules-preflight.mjs";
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
  const item = (n, keys, all = true) => ({ uuid: uuid(n), identifier: n, type: "class", pack: "test",
    system: { source: { rules: "2024" }, primaryAbility: { value: new Set(keys), all } },
    testUserPermission: user => user.id === "owner" });
  const f = item("f", ["str","dex"], false), p = item("p", ["str","cha"]);
  const actor = { itemTypes: { class: [{ uuid: "Actor.x.Item.y", identifier: "f", _stats: { compendiumSource: f.uuid } }] },
    system: { details: { level: 4 }, abilities: { str: { value: 13 }, cha: { value: 12 }, dex: { value: 10 } } },
    _source: { system: { abilities: { str: { value: 13 }, cha: { value: 12 }, dex: { value: 10 } } } } };
  const before = JSON.stringify(actor);
  try {
    globalThis.game = { user: { id: "owner" } }; globalThis.fromUuid = async () => f;
    const refusal = await classProgressPreflight(actor, p);
    assert.equal(refusal.status, "invalid_decision");
    assert.equal(refusal.compliance.status, S.FAIL);
    assert.equal(JSON.stringify(actor), before);
    globalThis.game.user.id = "observer";
    assert.equal((await classProgressPreflight(actor, p)).compliance.diagnostics.some(d => d.status === S.UNKNOWN), true);
    assert.equal(JSON.stringify(actor), before);
  } finally { globalThis.game = previousGame; globalThis.fromUuid = previousFrom; }
});
