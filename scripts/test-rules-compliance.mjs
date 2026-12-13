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
  assert.equal(checkHistoricalChoices([{ provenance: "RECORDED", evidenceRef: "value", verified:true }]).fidelity, "PROVEN_FOR_LISTED_CHOICES");
  assert.equal(checkHistoricalChoices([{ provenance: "RECORDED", evidenceRef: "value" }]).fidelity, "UNPROVEN");
  assert.equal(checkHistoricalChoices([{ provenance: "DETERMINISTIC", evidenceRef: "value", verified:true }]).fidelity, "UNPROVEN");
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

import { admitDocument, admitOwned, spellBookDeclaration, canonicalRef } from "../native-client/rules-admission.mjs";
import { featAcquisition, choiceAdmission } from "../native-client/rules-choice.mjs";
import { checkClassSpell, spellPlanAdmission, nativeSpellClassFacts, auditSpellClassEvidence, preparationContext } from "../native-client/rules-spells.mjs";
import { operationHistory, historicalEvidence } from "../native-client/rules-history.mjs";
const owner={id:"owner"};
const spellRef=n=>"Compendium.world.sors.Item."+n.repeat(16);
const visibleDoc=(ref,type,book="XPHB",over={})=>({
  uuid:ref,pack:ref.split(".").slice(1,3).join("."),type,
  _source:{system:{source:{rules:"2024",book}}},
  system:{identifier:"test",level:1},testUserPermission:u=>u?.id==="owner",...over
});
test("shared admission: exact caller-visible source, raw edition, campaign only for spells",()=>{
  for(const book of ["XPHB","FRHoF","AU","EFA"])
    assert.equal(admitDocument(visibleDoc(spellRef("a"),"spell",book),spellRef("a"),owner).status,S.OK);
  assert.equal(admitDocument(visibleDoc(spellRef("a"),"spell","FRAiF"),spellRef("a"),owner).status,S.FAIL);
  const wow=visibleDoc(spellRef("w"),"spell","WoW");
  assert.equal(admitDocument(wow,wow.uuid,owner).status,S.FAIL);
  assert.equal(admitDocument({...wow,type:"feat"},wow.uuid,owner).status,S.OK);
  assert.equal(admitDocument(wow,spellRef("x"),owner).status,S.UNKNOWN);
  assert.equal(admitDocument(wow,wow.uuid,{id:"other"}).status,S.UNKNOWN);
  assert.equal(spellBookDeclaration({...wow,_source:{system:{source:{book:"XPHB"}}},flags:{plutonium:{source:"WoW"}}}).status,S.FAIL);
  assert.equal(spellBookDeclaration(visibleDoc(spellRef("a"),"spell","unidentified")).status,S.UNKNOWN);
  const raw=visibleDoc(spellRef("a"),"spell","XPHB",{_source:{system:{source:{book:"XPHB"}}},system:{source:{rules:"2024"}}});
  assert.equal(admitDocument(raw,raw.uuid,owner).status,S.UNKNOWN);
});
test("publisher alias is only the actual pinned upstream redirect, not same-ID lookup",()=>{
  const phb="Compendium.dnd-players-handbook.spells.Item."+"a".repeat(16);
  const dst="Compendium.dnd5e.spells24.Item."+"a".repeat(16);
  assert.equal(canonicalRef(phb,{}),phb);
  assert.equal(canonicalRef(phb,{"Compendium.dnd-players-handbook.spells":"Compendium.world.sors"}),phb);
  assert.equal(canonicalRef(phb,{"Compendium.dnd-players-handbook.spells":"Compendium.dnd5e.spells24"}),dst);
});
function choiceActor(level=4,str=13,dex=8,items=[]) {
  return {items,system:{details:{level},abilities:{str:{value:str},dex:{value:dex}}},
    _source:{system:{abilities:{str:{value:str},dex:{value:dex}}}}};
}
function feat(subtype="general",id="grappler",repeatable=false) {
  return visibleDoc("Compendium.dnd5e.feats24.Item."+"f".repeat(16),"feat","XPHB",
    {system:{identifier:id,type:{value:"feat",subtype},prerequisites:{repeatable,items:new Set()},
      validatePrerequisites:()=>new Map()}});
}
test("feat acquisition: native prerequisites, category, ability, epic cap, repetition",()=>{
  const d=feat();
  assert.equal(featAcquisition(d,choiceActor(),{level:4}).status,S.OK);
  assert.equal(featAcquisition(d,choiceActor(4,12,12),{level:4}).status,S.FAIL);
  assert.equal(featAcquisition(d,choiceActor(3),{level:3}).status,S.FAIL);
  assert.equal(featAcquisition(d,choiceActor(),{level:4,category:"origin"}).status,S.FAIL);
  assert.equal(featAcquisition(feat("epicBoon","boon"),choiceActor(18),{level:18}).status,S.FAIL);
  assert.equal(featAcquisition(feat("epicBoon","boon"),choiceActor(19),{level:19}).status,S.OK);
  assert.equal(featAcquisition(feat("fightingStyle","archery"),choiceActor(),{level:4}).status,S.UNKNOWN);
  const owned={type:"feat",_stats:{compendiumSource:d.uuid}};
  assert.equal(featAcquisition(d,choiceActor(4,13,8,[owned]),{level:4}).status,S.FAIL);
  const skilled=feat("origin","skilled",true);
  assert.equal(featAcquisition(skilled,choiceActor(4,13,8,[owned]),{level:4}).blocking,false);
  d.system.validatePrerequisites=()=>new Map([["items",{valid:false}]]);
  assert.equal(featAcquisition(d,choiceActor(),{level:4}).status,S.FAIL);
});
test("choice adapter: pool/native automatic item choices still checked before application",async()=>{
  const d=feat(), actor=choiceActor(3), step={flow:{advancement:{actor,configuration:{restriction:{type:"feat",subtype:"general"}},_validateItemType:()=>true}}};
  const before=JSON.stringify(actor);
  const result=await choiceAdmission(step,{selected:[d.uuid]},{type:"ItemChoice"},{user:owner,resolve:async()=>d});
  assert.ok(result.some(x=>x.code==="feat_category_level"&&x.blocking));
  assert.equal(JSON.stringify(actor),before);
  const w=visibleDoc(spellRef("w"),"spell","WoW");
  assert.ok((await choiceAdmission(step,{selected:[w.uuid]},{type:"ItemGrant"},{user:owner,resolve:async()=>w})).some(x=>x.code==="spell_book_not_allowed"));
  step.flow.advancement._validateItemType=()=>{throw Error("wrong native list")};
  assert.ok((await choiceAdmission(step,{selected:[d.uuid]},{type:"ItemChoice"},{user:owner,resolve:async()=>d})).some(x=>x.code==="native_choice_restriction_refused"));
});
test("spell plan preflights every source before any mutation; class ceiling and exact list",async()=>{
  const a=visibleDoc(spellRef("a"),"spell"), w=visibleDoc(spellRef("w"),"spell","WoW"), list={uuids:new Set([a.uuid,w.uuid])};
  const actor={items:new Map()};
  const plan={class:"wizard",max_spell_level:1,add:[{uuid:a.uuid,identifier:"test",level:1},{uuid:w.uuid,identifier:"test",level:1}],prepare:[]};
  const result=await spellPlanAdmission(actor,[plan],{user:owner,resolve:async u=>u===a.uuid?a:w,listFor:()=>list});
  assert.ok(result.diagnostics.some(x=>x.code==="spell_book_not_allowed"));
  assert.equal(result.sources.size,1);
  assert.equal(actor.items.size,0);
  assert.equal(checkClassSpell({uuid:a.uuid,level:2,maxLevel:1,list}).status,S.FAIL);
  assert.equal(checkClassSpell({uuid:spellRef("b"),level:1,maxLevel:1,list}).status,S.FAIL);
  assert.equal(checkClassSpell({uuid:a.uuid,level:1,maxLevel:1}).status,S.UNKNOWN);
  assert.equal(preparationContext({changes:true}).status,S.UNKNOWN);
  assert.equal(preparationContext({changes:true,initialBuild:true}).status,S.OK);
  assert.equal(preparationContext({changes:false}).status,S.OK);
});
test("native spell model: single-class progression and subclass registry, not combined slots",()=>{
  const list={uuids:new Set([spellRef("a")])};
  let used=null;
  const registry={forType:(type,id)=>(used=[type,id],list)};
  const models={spell:{key:"spell",slots:true,computeProgression:p=>{p.spell=3},calculateSlots:()=>({1:2,2:0})}};
  const cls={system:{spellcasting:{type:"spell"}},subclass:{identifier:"eldritch-knight",system:{spellcasting:{progression:"third"}}}};
  const fact=nativeSpellClassFacts({}, "fighter",cls,{registry,models});
  assert.deepEqual(used,["subclass","eldritch-knight"]);
  assert.equal(fact.maxLevel,1);
});
test("historical contract: explicit decisions, native automatic, recovered and conflicting",()=>{
  assert.equal(operationHistory("decision").provenance,"USER_SELECTED");
  assert.equal(operationHistory("recovered").historical_fidelity,"UNPROVEN");
  assert.equal(operationHistory("dnd5e-automatic").historical_fidelity,"UNPROVEN");
  assert.equal(historicalEvidence({values:[]}).provenance,"MISSING");
  assert.equal(historicalEvidence({values:[1,2]}).provenance,"CONFLICTING");
  assert.equal(historicalEvidence({values:[1]}).provenance,"INFERRED");
  assert.equal(historicalEvidence({values:[1],exactSource:true,exactAdvancement:true,exactLevel:true,verifiedValue:true}).provenance,"RECORDED");
});

test("Wizard level-up learning uses native stage ceilings, not final spell slots",async()=>{
  const {checkWizardAcquisition}=await import("../native-client/rules-spells.mjs");
  const ceilings=[1,1,2];
  assert.equal(checkWizardAcquisition({levels:[1,1,1,1,1,1,1,1,2,2],ceilings}).status,S.OK);
  assert.equal(checkWizardAcquisition({levels:[1,1,1,1,1,1,1,2,2,2],ceilings}).status,S.FAIL);
  assert.equal(checkWizardAcquisition({levels:[1,2],ceilings:[1,null,2]}).status,S.UNKNOWN);
  assert.equal(checkWizardAcquisition({levels:Array(7).fill(1),ceilings:[1]}).status,S.FAIL);
});
test("rest eligibility uses prepared HP and hit dice, no mutation or self-certified timing",async()=>{
  const {restEligibility}=await import("../native-client/rules-context.mjs");
  const cls=(id,denomination,value)=>({id,system:{hd:{denomination,value}}});
  const actor={system:{attributes:{hp:{value:1},hd:{classes:[cls("a","d8",2),cls("b","d10",1)]}}}};
  const before=JSON.stringify(actor);
  assert.equal(restEligibility(actor,{type:"short",hitDice:["a"],gm:true}).status,S.GM);
  assert.equal(restEligibility(actor,{type:"short",hitDice:["a"],gm:true}).blocking,false);
  assert.equal(restEligibility(actor,{type:"short",hitDice:["a"],gm:false}).blocking,true);
  assert.equal(restEligibility(actor,{type:"short",hitDice:["a","a","a"],gm:true}).status,S.FAIL);
  assert.equal(restEligibility(actor,{type:"long",hitDice:["a"],gm:true}).status,S.FAIL);
  assert.equal(JSON.stringify(actor),before);
  actor.system.attributes.hd.classes.push(cls("c","d8",1));
  assert.equal(restEligibility(actor,{type:"short",hitDice:["a"],gm:true}).status,S.UNKNOWN);
  actor.system.attributes.hp.value=0;
  assert.equal(restEligibility(actor,{type:"long",gm:true}).status,S.FAIL);
});

test("reviewed catalogue requires pinned revision, unique exact aliases and correction evidence",async()=>{
 const {catalogueEvidence}=await import("../native-client/rules-catalogue.mjs");
 const entry={uuid:spellRef("a"),aliases:[spellRef("b")],type:"spell",edition:"2024",book:"XPHB",origin:"official",reviewRef:"review-1",contentDigest:"digest-1"};
 const catalogue={schemaVersion:1,revision:"r1",entries:[entry]};
 const check=(c=catalogue,u=spellRef("b"),type="spell",revision="r1")=>catalogueEvidence(c,u,type,{revision});
 assert.equal(check().status,S.OK);
 assert.equal(check(catalogue,spellRef("c")).status,S.UNKNOWN);
 assert.equal(check(catalogue,spellRef("b"),"spell","r2").status,S.UNKNOWN);
 assert.equal(check({...catalogue,entries:[entry,{...entry,uuid:spellRef("c")}]}).status,S.UNKNOWN);
 assert.equal(check({...catalogue,entries:[{...entry,book:"WoW"}]}).status,S.FAIL);
 assert.equal(check({...catalogue,entries:[{...entry,origin:"verified_correction"}]}).status,S.UNKNOWN);
 assert.equal(check({...catalogue,entries:[{...entry,origin:"verified_correction",replaces:spellRef("d"),correctionReviewRef:"review-2"}]}).status,S.OK);
});

test("same-step feats cannot bootstrap native prerequisites",async()=>{
  const d=feat(), actor=choiceActor(), step={flow:{advancement:{actor,configuration:{restriction:{type:"feat",subtype:"general"}},_validateItemType:()=>true}}};
  d.system.validatePrerequisites=({added})=>new Map([["items",{valid:added.includes(d)}]]);
  const findings=await choiceAdmission(step,{selected:[d.uuid]},{type:"ItemChoice"},{user:owner,resolve:async()=>d});
  assert.ok(findings.some(x=>x.code==="feat_native_items"&&x.status===S.FAIL&&x.blocking));
  const other=feat("general","grappler",true);
  const repeats=await choiceAdmission(step,{selected:[other.uuid,other.uuid]},{type:"ItemChoice"},{user:owner,resolve:async()=>other});
  assert.ok(repeats.some(x=>x.code==="feat_same_step_repeatability_unverified"&&x.status===S.UNKNOWN));
  assert.ok(!repeats.some(x=>x.code==="duplicate_canonical_choice"));
});
test("native ItemChoice audit distinguishes count, lineage, replacement and history",async()=>{
  const {actor,root,source,granted,lookup,user}=nativeFixture();
  class Choice {static typeName="ItemChoice";constructor(value={}){Object.assign(this,
    {id:"choice",levels:[4],configuration:{choices:{4:{count:2}}},value});}}
  source.system.advancement.set("choice",new Choice());
  root.system.advancement.set("choice",new Choice({added:{4:{granted:granted._stats.compendiumSource}}}));
  const audit=()=>auditNativeEvidence(actor,{user,resolve:async u=>lookup.get(u)});
  let result=await audit();
  assert.ok(result.diagnostics.some(d=>d.code==="native_choice_record_count_unverified"&&d.status===S.UNKNOWN));
  source.system.advancement.get("choice").configuration.choices[4].count=1;
  result=await audit();
  assert.ok(result.diagnostics.some(d=>d.code==="native_choice_record_lineage_unverified"&&d.status===S.UNKNOWN));
  granted.flags.dnd5e.advancementOrigin="root.choice";
  result=await audit();
  assert.ok(result.diagnostics.some(d=>d.code==="native_choice_record_present"&&d.advancement==="choice"&&d.status===S.UNKNOWN));
  root.system.advancement.get("choice").value.replaced={5:{original:"granted",replacement:"other"}};
  result=await audit();
  assert.ok(result.diagnostics.some(d=>d.code==="native_choice_replacement_history_unverified"&&d.status===S.UNKNOWN));
});

test("spell choices refuse same-identifier distinct verified documents without pack ranking",async()=>{
  const {indexVerifiedSpellOptions,exactSpellDecision}=await import("../native-client/spellbook.mjs");
  const a=visibleDoc(spellRef("a"),"spell"), b=visibleDoc(spellRef("b"),"spell");
  const only=indexVerifiedSpellOptions([a,a]);
  assert.equal(only.candidates.get("test"),a);
  assert.equal(only.ambiguous.size,0);
  for(const docs of [[a,b],[b,a],[a,b,a]]) {
    const index=indexVerifiedSpellOptions(docs);
    assert.equal(index.candidates.has("test"),false);
    assert.equal(index.ambiguous.has("test"),true);
  }
  const plan={incomplete:[],required:[],errors:[]};
  const decision={key:"spellbook:wizard:prepared",count:1,options:[{identifier:"test",uuid:a.uuid},{identifier:"test",uuid:b.uuid}]};
  assert.equal(exactSpellDecision(plan,decision,["test"]),null);
  assert.equal(plan.incomplete[0].reason,"native_spell_options_ambiguous");
  assert.deepEqual(exactSpellDecision({incomplete:[],required:[],errors:[]},{...decision,options:[decision.options[1]]},["test"]),[decision.options[1]]);
});
test("native registry redirect alone does not demonstrate exact spell membership",()=>{
  const old=globalThis.CONFIG;
  try {
    globalThis.CONFIG={compendium:{uuidRedirects:{"Compendium.dnd-players-handbook.spells":"Compendium.dnd5e.spells24"}}};
    const alias="Compendium.dnd-players-handbook.spells.Item."+"a".repeat(16);
    const exact="Compendium.dnd5e.spells24.Item."+"a".repeat(16);
    assert.equal(checkClassSpell({uuid:exact,level:1,maxLevel:1,list:{uuids:new Set([alias])}}).status,S.UNKNOWN);
    assert.equal(checkClassSpell({uuid:exact,level:1,maxLevel:1,list:{uuids:new Set([exact,alias])}}).status,S.OK);
  } finally {globalThis.CONFIG=old;}
});

test("spell declarations require exact raw evidence and never infer a book from the carrying pack",()=>{
 const ref="Compendium.dnd5e.spells24.Item."+"a".repeat(16);
 assert.equal(admitDocument(visibleDoc(ref,"spell",""),ref,owner).blocking,true);
 assert.equal(admitDocument(visibleDoc(ref,"spell","SRD 5.2"),ref,owner).blocking,true);
 const codeOnly=visibleDoc(ref,"spell","",{_source:{system:{source:{rules:"2024",book:""}},flags:{plutonium:{source:"XPHB"}}}});
 assert.equal(admitDocument(codeOnly,ref,owner).blocking,false);
 assert.equal(admitDocument({...codeOnly,_source:{system:{source:{rules:"2024",book:""}}},flags:{plutonium:{source:"XPHB"}}},ref,owner).blocking,true);
 assert.equal(admitDocument({...codeOnly,pack:"world.other"},ref,owner).blocking,true);
 assert.equal(admitDocument(visibleDoc(ref,"spell","XPHB",{system:{source:{rules:"2024",book:"EFA"}}}),ref,owner).blocking,true);
 assert.equal(admitDocument(visibleDoc(ref,"spell","XPHB",{flags:{plutonium:{source:"WoW"}}}),ref,owner).status,S.FAIL);
});


test("spell grant evidence and preparation require exact stored UUIDs, not registered aliases",async t=>{
 const from="Compendium.dnd-players-handbook.spells.Item."+"a".repeat(16);
 const to="Compendium.dnd5e.spells24.Item."+"a".repeat(16);
 const old=globalThis.CONFIG;globalThis.CONFIG={compendium:{uuidRedirects:{"Compendium.dnd-players-handbook.spells":"Compendium.dnd5e.spells24"}}};
 t.after(()=>{globalThis.CONFIG=old;});
 const source=visibleDoc(to,"spell");
 const spell={id:"spell",type:"spell",system:{identifier:"test",level:1,sourceItem:"class:wizard"},
   _stats:{compendiumSource:to},flags:{dnd5e:{advancementOrigin:"parent.grant"}}};
 const grant={constructor:{typeName:"ItemGrant"},value:{added:{spell:from}},configuration:{items:[{uuid:from}]}};
 const parent={system:{advancement:new Map([["grant",grant]])}};
 const actor={items:new Map([["parent",parent],["spell",spell]]),itemTypes:{spell:[spell]}};
 assert.equal(auditSpellClassEvidence(actor).some(d=>d.code==="spell_grant_recorded"),false);
 grant.value.added.spell=to;grant.configuration.items[0].uuid=to;
 assert.equal(auditSpellClassEvidence(actor).some(d=>d.code==="spell_grant_recorded"),true);
 spell._stats.compendiumSource=from;delete spell.flags.dnd5e.advancementOrigin;
 const plan={class:"wizard",max_spell_level:1,add:[],prepare:[{item:"spell",identifier:"test",level:1}]};
 const result=await spellPlanAdmission(actor,[plan],{user:owner,resolve:async()=>source,listFor:()=>({uuids:new Set([to])})});
 assert.ok(result.diagnostics.some(d=>d.code==="source_exact_unavailable"));
 assert.ok(result.diagnostics.some(d=>d.code==="spell_exact_class_list"&&d.blocking));
});


test("native pact and multiclass ceilings use class-local native progression, not combined slots",()=>{
 const seen=[],lists={wizard:{uuids:new Set()},warlock:{uuids:new Set()}};
 const registry={forType:(type,id)=>(seen.push([type,id]),lists[id])};
 const actor={system:{spells:{spell9:{max:1},pact:{level:5,max:2}}}};
 const make=(key,slots)=>({key,slots:true,computeProgression(p,a,c,sc,count){assert.equal(count,1);assert.equal(a,actor);p[key]=sc.levels;},calculateSlots(level){assert.equal(level,2);return slots;}});
 const models={spell:make("spell",{1:3}),pact:make("pact",{1:2})};
 for(const [id,type] of [["wizard","spell"],["warlock","pact"]]){
  const cls={spellcasting:{type,levels:2}};
  const fact=nativeSpellClassFacts(actor,id,cls,{registry,models});
  assert.equal(fact.maxLevel,1);assert.equal(fact.list,lists[id]);
 }
 assert.deepEqual(seen,[["class","wizard"],["class","warlock"]]);
});
