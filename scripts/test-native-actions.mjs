// Native game actions: strict arguments validated before any worker starts, proposals bound to
// their creator, and the read model shaped like the actor_sheet contract from dnd5e's prepared values (no recomputation).
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
process.env.NO_LISTEN = "1";
const { validateNativeRoll, validateNativeCheck, validateNativeRest, validateNativeUse, validateNativeApply,
  validateNativeSheet, checkFormula, MESSAGE_MODES, formatNativeSheet, nativeRoll, nativeCheck, nativeRest, nativeUse,
  nativeApplyDamage, nativeSheet, _proposals } = await import("../src/native-actions.mjs");
const { handleTool } = await import("../src/tool-dispatch.mjs");

const session = { session: "s", userId: "u".repeat(16) };
const boundProposal = { sessionBinding: createHash("sha256").update(session.session).digest("hex"), role:null };
const actor = { _id: "a".repeat(16), name: "Test" };
const item = { _id: "i".repeat(16), name: "Item" };
const CLASS_ID = "c".repeat(16);
const withNative = async fn => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try { await fn(); } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
};
const noTargets = () => { throw new Error("targets must not be resolved"); };

test("native actions are refused unless the service enables the native client", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeRoll(session, { formula: "1d20" }, null), /disabled/);
  await assert.rejects(nativeCheck(session, { actor: "a", kind: "save", key: "dex" }, actor), /disabled/);
  await assert.rejects(nativeRest(session, { actor: "a", type: "long" }, actor), /disabled/);
  await assert.rejects(nativeUse(session, { actor: "a", item: "i" }, actor, item, noTargets), /disabled/);
  await assert.rejects(nativeApplyDamage(session, { manual: [{ target: "x", damage: 1 }] }, noTargets), /disabled/);
  await assert.rejects(nativeSheet(session, { actor: "a" }, actor), /disabled/);
});

test("an authenticated Foundry session is required", async () => withNative(async () => {
  await assert.rejects(nativeRoll({}, { formula: "1d20" }, null), /Authenticated Foundry session/);
}));

test("message modes map to Foundry v14 message modes", () => {
  assert.deepEqual(MESSAGE_MODES, { public: "public", mj: "gm", aveugle: "blind", prive: "self" });
  assert.equal(validateNativeRoll({ formula: "1d20" }).mode, "public");
  assert.equal(validateNativeRoll({ formula: "1d20", mode: "aveugle" }).mode, "blind");
  assert.throws(() => validateNativeRoll({ formula: "1d20", mode: "secret" }), /mode must be one of/);
});

test("dice formulas: Foundry syntax within the MCP's input limits", () => {
  for (const ok of ["1d20+5", "2d20kh1 + @abilities.str.mod", "max(1, 1d4)", "{1d20, 1d20}kh", "8d6[fire]", "4d6kh3"]) {
    assert.equal(checkFormula(ok), ok);
  }
  for (const [bad, error] of [["", /dice formula/], ["x".repeat(501), /dice formula/], ["1d20; alert(1)", /characters/],
    ["`1d20`", /characters/], ["101d6", /at most 100 dice/], ["1d1001", /at most 100 dice/], ["(50+60)d6", /written as numbers/],
    ["@attributes.hp.max d6", /written as numbers/], [12, /dice formula/]]) {
    assert.throws(() => checkFormula(bad), error, String(bad));
  }
  assert.throws(() => validateNativeRoll({ formula: "1d20", flavor: "" }), /flavor/);
});

test("check: kinds, keys and options", () => {
  assert.deepEqual(validateNativeCheck({ actor: "a", kind: "skill", key: "ste", ability: "int", advantage: true }),
    { action: "check", test: "skill", key: "ste", ability: "int", advantage: true, disadvantage: false, mode: "public" });
  assert.deepEqual(validateNativeCheck({ actor: "a", kind: "initiative" }),
    { action: "check", test: "initiative", advantage: false, disadvantage: false, mode: "public" });
  for (const [args, error] of [
    [{ kind: "death" }, /kind must be/], [{ kind: "save" }, /key must be/], [{ kind: "save", key: "../x" }, /key must be/],
    [{ kind: "initiative", key: "dex" }, /initiative takes no key/], [{ kind: "save", key: "dex", ability: "str" }, /ability only/],
    [{ kind: "save", key: "dex", advantage: "yes" }, /advantage must be a boolean/], [{ kind: "save", key: "dex", bonus: 2 }, /Unsupported option/]
  ]) assert.throws(() => validateNativeCheck({ actor: "a", ...args }), error);
});

test("rest: types, Hit Point Dice and preview", () => {
  assert.deepEqual(validateNativeRest({ actor: "a", type: "court", hit_dice: [CLASS_ID, CLASS_ID] }),
    { action: "rest", type: "short", hitDice: [CLASS_ID, CLASS_ID], apply: true, mode: "public" });
  assert.equal(validateNativeRest({ actor: "a", type: "long", apply: false }).apply, false);
  for (const [args, error] of [
    [{ type: "short" }, /type must be long or court/], [{ type: "long", hit_dice: [CLASS_ID] }, /Short Rest/],
    [{ type: "court", hit_dice: ["Fighter"] }, /class IDs/], [{ type: "court", hit_dice: [] }, /class IDs/],
    [{ type: "court", hit_dice: [CLASS_ID], apply: false }, /without hit_dice/], [{ type: "long", apply: "no" }, /boolean/],
    [{ type: "long", new_day: true }, /Unsupported option/]
  ]) assert.throws(() => validateNativeRest({ actor: "a", ...args }), error);
});

test("use_item: slots, targets and unsupported options", () => {
  assert.deepEqual(validateNativeUse({ actor: "a", item: "i", slot_level: 3, advantage: true, consume: false }),
    { action: "use", activityRef: undefined, slotLevel: 3, consume: false, advantage: true, disadvantage: false, versatile: false, mode: "public" });
  assert.equal(validateNativeUse({ actor: "a", item: "i", slot: "pact" }).slot, "pact");
  for (const [args, error] of [
    [{ slot_level: 0 }, /slot_level/], [{ slot_level: 2.5 }, /slot_level/], [{ slot: "Spell 3" }, /slot must be/],
    [{ slot: "spell3", slot_level: 3 }, /not both/], [{ targets: "Ogre" }, /targets must list/],
    [{ targets: Array(21).fill("x") }, /targets must list/], [{ target: "the ogre" }, /Unsupported option.*target/],
    [{ versatile: 1 }, /versatile must be a boolean/], [{ activity: "" }, /activity/]
  ]) assert.throws(() => validateNativeUse({ actor: "a", item: "i", ...args }), error);
});

test("apply_damage: native proposals, overrides limited to the damage tray, typed manual values", () => {
  assert.deepEqual(validateNativeApply({ manual: [{ target: "Ogre", damage: 7, damage_type: "fire" }] }),
    { proposal: undefined, targets: undefined, overrides: [], manual: [{ target: "Ogre", damage: 7, damage_type: "fire" }], force: false });
  for (const [args, error] of [
    [{}, /Nothing to apply/], [{ proposal: "abcdef0123" }, /native proposal ID/],
    [{ proposal: "n0123456789", overrides: [{ target: "Ogre", damage: 3 }] }, /multiplier and effects/],
    [{ proposal: "n0123456789", overrides: [{ target: "Ogre", multiplier: 9 }] }, /multiplier must be/],
    [{ manual: [{ target: "Ogre" }] }, /non-negative integers/], [{ manual: [{ target: "Ogre", damage: -2 }] }, /non-negative/],
    [{ manual: [{ target: "Ogre", healing: 3, damage_type: "fire" }] }, /damage_type/],
    [{ manual: [{ target: "Ogre", damage: 3, multiplier: 2 }] }, /Unsupported manual field/],
    [{ targets: ["Ogre"], manual: [{ target: "Ogre", damage: 1 }] }, /targets selects proposal targets/],
    [{ proposal: "n0123456789", chat: true }, /Unsupported option.*chat/]
  ]) assert.throws(() => validateNativeApply({ ...args }), error);
});

test("a native proposal is bound to its creator and applied once unless forced", async () => withNative(async () => {
  _proposals.set("n00000000aa", { ...boundProposal, owner: "someone-else", at: Date.now(), usage: "m", damage: "d", entries: [{ uuid: "Actor.x", target: "X", damage: true, effects: false }] });
  await assert.rejects(nativeApplyDamage(session, { proposal: "n00000000aa" }, noTargets), /Unknown or expired|inconnue/);
  _proposals.set("n00000000bb", { ...boundProposal, owner: session.userId, at: Date.now(), applied: true, usage: "m", damage: "d", entries: [{ uuid: "Actor.x", target: "X", damage: true }] });
  await assert.rejects(nativeApplyDamage(session, { proposal: "n00000000bb" }, noTargets), /already applied|déjà appliquée/);
  _proposals.set("n00000000cc", { ...boundProposal, owner: session.userId, at: Date.now() - 2 * 60 * 60 * 1000, usage: "m", damage: "d", entries: [] });
  await assert.rejects(nativeApplyDamage(session, { proposal: "n00000000cc" }, noTargets), /expired|expirée/);
  _proposals.set("n00000000dd", { ...boundProposal, owner: session.userId, at: Date.now(), usage: "m", damage: "d", entries: [{ uuid: "Actor.x", target: "X", damage: true }] });
  await assert.rejects(nativeApplyDamage(session, { proposal: "n00000000dd", overrides: [{ target: "Y", multiplier: 1 }] }, noTargets),
    /Unknown override target|Cible de correction inconnue/);
}));

test("actor_sheet native accepts no other option", () => {
  assert.deepEqual(validateNativeSheet({ actor: "a" }), { action: "sheet" });
  assert.throws(() => validateNativeSheet({ actor: "a", fields: ["x"] }), /Unsupported option/);
});

test("the native sheet keeps the actor_sheet shape and copies dnd5e's prepared values", () => {
  const raw = {
    id: actor._id, name: "Test", type: "character", level: 5, cr: null, prof: 3,
    classes: [{ name: "Wizard", identifier: "wizard", levels: 5, subclass: "Abjurer" }],
    hp: { value: 20, max: 32, effective_max: 32, temp: 4, tempmax: 0 }, ac: { value: 15, calc: "mage", label: "Mage Armor" },
    init: { total: 3, mod: 3 },
    abilities: { str: { value: 8, mod: -1, save: -1, save_proficient: false, label: "Strength" },
      int: { value: 18, mod: 4, save: 7, save_proficient: true, label: "Intelligence" } },
    skills: { prc: { ability: "wis", total: 1, passive: 13, proficient: 0, label: "Perception" },
      arc: { ability: "int", total: 10, passive: 20, proficient: 2, label: "Arcana" } },
    movement: { walk: 9, fly: 0, swim: 0, climb: 0, burrow: 0, hover: false, units: "m" },
    senses: { darkvision: 18, blindsight: 0, tremorsense: 0, truesight: 0, units: "m", special: "" },
    spellcasting: { ability: "int", attack: 7, dc: 15, classes: [{ class: "Wizard", identifier: "wizard", ability: "int", attack: 7, dc: 15, prepared: { value: 8, max: 9 } }] },
    slots: [{ key: "spell1", level: 1, type: "spell", value: 2, max: 4 }, { key: "pact", level: 2, type: "pact", value: 1, max: 1 }],
    spells: [{ id: "s", name: "Shield", level: 1, uses: null }, { id: "t", name: "Light", level: 0 }],
    resources: [{ key: "primary", label: "Arcane Recovery", value: 1, max: 1 }],
    features: [{ id: "f", name: "Arcane Ward", type: "feat", uses: { value: 1, max: 1 } }],
    inventory: [{ id: "q", name: "Dagger", type: "weapon", quantity: 2, equipped: true, attuned: false }],
    weapon_proficiencies: { value: ["sim"], custom: "", mastery: [] }, defenses: { dr: ["fire"], di: [], dv: [], ci: [] },
    exhaustion: 1, concentration: ["Haste"], statuses: ["exhaustion"], currency: { gp: 10 }, xp: 6500, warnings: []
  };
  const sheet = formatNativeSheet(raw);
  assert.equal(sheet.engine, "native");
  assert.equal(sheet.pv_max_source, "dnd5e");
  assert.deepEqual(sheet.pv, { actuels: 20, max: 32, temp: 4 });
  assert.equal(sheet.ca, 15);
  assert.equal(sheet.niveau, 5);
  assert.equal(sheet.bonus_maitrise, 3);
  assert.equal(sheet.caracs.FOR, "8 (-1)");
  assert.match(sheet.caracs.INT, /^18 \(\+4\) ★/);
  assert.equal(sheet.sauvegardes.INT, "+7");
  assert.equal(sheet.initiative, "+3");
  assert.equal(sheet.perception_passive, 13);
  assert.equal(sheet.competences.arc.total, 10);
  assert.equal(sheet.competences.arc.passive, 20);
  assert.equal(sheet.competences_maitrisees.length, 1);
  assert.match(sheet.competences_maitrisees[0], /\+10 \(expertise\)$/);
  assert.equal(sheet.incantation.dd, 15);
  assert.equal(sheet.incantation.attaque, "+7");
  assert.equal(Object.values(sheet.emplacements).join(","), "2/4,1/1");
  assert.deepEqual(Object.keys(sheet.sorts_par_niveau), ["0", "1"]);
  assert.match(sheet.vitesse, /9 m/);
  assert.match(sheet.sens, /darkvision 18 m/);
  assert.match(sheet.objets[0], /^Dagger ×2 \[(equipped|équipé)\] \(q\)$/);
  assert.equal(sheet.aptitudes[0], "Arcane Ward [1/1]");
  assert.deepEqual(sheet.defenses.dr, ["fire"]);
  assert.equal(sheet.epuisement, 1);
  assert.deepEqual(sheet.concentration, ["Haste"]);
  assert.equal(sheet.ca_estimee, undefined, "no MCP estimate on the native path");
});

test("dispatch: the engine parameter is gone and nothing runs without the native client", async () => {
  const fs = { session: "s", userId: session.userId, user: { role: 4, name: "GM" }, world: { id: "w" },
    doc: async (action, type, op = {}) => type === "Actor" ? [{ _id: actor._id, name: "Test", type: "character", system: {}, items: [] }].filter(x => !op.query?._id || x._id === op.query._id) : [] };
  const call = async (name, args) => {
    const r = await handleTool(fs, { name, arguments: args }, { profile: "legacy" });
    return r.content?.[0]?.text ?? "";
  };
  await withNative(async () => {
    assert.match(await call("roll", { formula: "1d20", engine: "legacy" }), /Unsupported option.*engine/);
    assert.match(await call("check", { actor: actor._id, kind: "save", key: "dex", engine: "native" }), /Unsupported option.*engine/);
    assert.match(await call("rest", { actor: actor._id, type: "long", engine: "legacy" }), /Unsupported option.*engine/);
    assert.match(await call("actor_sheet", { actor: actor._id, engine: "legacy" }), /Unsupported option.*engine/);
  });
  for (const [name, args] of [["roll", { formula: "1d20" }], ["rest", { actor: actor._id, type: "long" }],
    ["apply_damage", { proposal: "n0123456789" }], ["actor_sheet", { actor: actor._id }]]) {
    assert.match(await call(name, args), /disabled/, name);
  }
});

test("native activity decisions are explicit and fail closed", async () => {
  const { selectActivity, activitySupported, ownedCachedSpell, withNativeCastChoice } = await import("../native-client/activity-decisions.mjs");
  const a = { id: "a", name: "Éclair", type: "attack", canUse: true };
  const b = { id: "b", name: "Eclair", type: "save", canUse: true };
  const hidden = { id: "c", name: "Hidden", type: "heal", canUse: false };
  const spell = { id: "spell", name: "Spell", isOwner: true, type: "spell", system: { activities: [a,b,hidden] } };
  const owner = { items: new Map([[spell.id, spell]]) }; spell.parent = owner;
  assert.equal(selectActivity(spell).result.status, "decision_required");
  assert.deepEqual(selectActivity(spell).result.step.options.map(x => x.id), ["a","b"]);
  assert.equal(selectActivity(spell,"eclair").result.status,"invalid_decision");
  assert.equal(selectActivity(spell,"c").result.status,"invalid_decision");
  assert.equal(selectActivity(spell,"a").activity,a);
  assert.equal(activitySupported({type:"forward"}),true);
  assert.equal(activitySupported({type:"forward"},{linked:true}),false);
  assert.equal(activitySupported({type:"unknown"}),false);
  assert.equal(activitySupported({type:"cast"},{linked:true}),false);
  const parent = { id:"cast", type:"cast", item:{id:"wand"}, cachedSpell:spell };
  assert.equal(ownedCachedSpell(parent,owner),spell);
  assert.equal(ownedCachedSpell({},owner),null);
  assert.equal(ownedCachedSpell(parent,{}),null);
  assert.equal(selectActivity(spell,undefined,{parent}).result.step.type,"cast_activity");
  class Dialog { static async create() { throw Error("original"); } }
  const original = Dialog.create;
  let calls = 0;
  await withNativeCastChoice(Dialog,spell,b,async () => {
    calls++;
    assert.equal(await Dialog.create(spell),b);
    await assert.rejects(Dialog.create({}), /Unexpected/);
  });
  assert.equal(calls,1);
  assert.equal(Dialog.create,original);
  await assert.rejects(withNativeCastChoice(Dialog,spell,b,async () => { b.canUse=false; return Dialog.create(spell); }), /no longer/);
  assert.equal(Dialog.create,original);
  assert.equal(validateNativeUse({actor:"a",item:"i",cast_activity:"b"}).castActivityRef,"b");
  assert.throws(()=>validateNativeUse({actor:"a",item:"i",cast_activity:42}),/cast_activity/);
});

test("uncertain proposal cannot be forced or used across worlds", async () => withNative(async () => {
  const id="n00000000ee";
  _proposals.set(id,{ ...boundProposal,owner:session.userId,world:"a",at:Date.now(),uncertain:true,entries:[{uuid:"Actor.x",target:"X",damage:true}]});
  try {
    await assert.rejects(nativeApplyDamage({...session,world:{id:"a"}},{proposal:id,force:true},noTargets),/uncertain/);
    await assert.rejects(nativeApplyDamage({...session,world:{id:"b"}},{proposal:id,force:true},noTargets),/Unknown or expired|inconnue/);
  } finally {_proposals.delete(id);}
}));
test("uncached Cast previews native cache data without creating a document, then binds only the actual cache", async () => {
  const {planCastSpell, withNativeCastChoice} = await import("../native-client/activity-decisions.mjs");
  const source={uuid:"Compendium.a.Item.s",type:"spell",testUserPermission:()=>true};
  const activity={relativeUUID:"Item.w.Activity.c",spell:{uuid:source.uuid},async getCachedSpellData(){
    return {type:"spell",_stats:{compendiumSource:source.uuid},flags:{dnd5e:{cachedFor:this.relativeUUID}}};
  }};
  const attack={id:"attack",type:"attack",canUse:true};
  const actor={items:new Map(),clone(){return {items:new Map(),updateSource({items:[data]}){
    this.items.set(data._id,{...data,id:data._id,parent:this,system:{activities:[attack]}});},reset(){}};},
    createEmbeddedDocuments(){throw Error("unexpected persisted write");}};
  const plan=await planCastSpell(activity,actor,{user:{},resolve:async()=>source,randomID:()=>"preview"});
  assert.equal(plan.cached,false); assert.equal(plan.spell.id,"preview"); assert.equal(actor.items.size,0);
  await assert.rejects(planCastSpell(activity,actor,{user:{},resolve:async()=>({...source,testUserPermission:()=>false})}),/unavailable/);
  const real={id:"persisted",isOwner:true,system:{activities:[attack]}};
  class Dialog {static async create(){throw Error("original");}}
  const original=Dialog.create;
  await withNativeCastChoice(Dialog,plan.spell,attack,async()=>{
    await assert.rejects(Dialog.create(plan.spell),/Unexpected/);
    assert.equal(await Dialog.create(real),attack);
    await assert.rejects(Dialog.create(real),/Unexpected/);
  },()=>{},{resolveActual:()=>real});
  assert.equal(Dialog.create,original);
});

test("native complex activity adapters resolve only direct forwarding and await the native enchantment", async()=>{
  const {resolveForward,planEnchantment,applyNativeEnchantment}=await import("../native-client/complex-activities.mjs");
  const leaf={id:"leaf",type:"attack",canUse:true};
  const source={id:"source",isOwner:true,system:{activities:new Map([["leaf",leaf]])}};
  const forward={id:"forward",item:source,activity:{id:"leaf"}};
  assert.equal(resolveForward(forward),leaf);
  leaf.type="forward"; assert.throws(()=>resolveForward(forward),/direct native activity/); leaf.type="attack";
  const actor={isOwner:true,items:new Map(),effects:new Map()};
  const target={id:"target",name:"Sword",type:"weapon",isOwner:true,parent:actor,effects:new Map()};
  const items=actor.items; items.set(target.id,target);
  actor.items={get:id=>items.get(id),[Symbol.iterator]:()=>items.values()};
  const a={id:"enchant",item:source,enchant:{self:false},canScale:false,requiresSpellSlot:false,
    availableEnchantments:[{_id:"p",getEffect:async()=>({name:"Magic",testUserPermission:()=>true})}],
    enchantableTypes:new Set(["weapon"]),canEnchant:()=>true,
    async applyEnchantment(profile,item,options){assert.equal(profile,"p");assert.equal(item,target);assert.equal(options.strict,true);
      const e={id:"e"};item.effects.set(e.id,e);return e;}};
  assert.equal((await planEnchantment(a,actor,undefined,undefined,{})).result.step.type,"enchantment_profile");
  assert.equal((await planEnchantment(a,actor,"p",undefined,{})).result.step.type,"enchantment_item");
  const plan=await planEnchantment(a,actor,"p","target",{});
  assert.equal(target.effects.size,0);
  const msg={getFlag:()=>"p",system:{}};
  assert.deepEqual(await applyNativeEnchantment(a,actor,plan,msg,{}),{item:"target",effect:"e",profile:"p"});
  target.isOwner=false; await assert.rejects(applyNativeEnchantment(a,actor,plan,msg,{}),/changed after usage/);
  assert.equal(validateNativeUse({actor:"a",item:"i",enchantment_profile:"p",enchantment_item:"t"}).enchantmentItem,"t");
});

test("native order dialog supplies building costs and stale quotes do not execute",async()=>{
  const {planOrder}=await import("../native-client/complex-activities.mjs");
  const config={orders:{build:{},trade:{}},sizes:{cramped:{label:"Small",days:20,value:500},roomy:{label:"Large",days:45,value:1000}}};
  class Dialog {
    async _prepareOrderContext(c){c.build={choices:config.sizes};c.costs={days:{value:20},gold:{value:500}};}
    _prepareBuildData(u){const c=config.sizes[u.building.size];u.costs={days:c.days,gold:c.value};}
  }
  const a={id:"a",order:"build",item:{type:"facility",id:"i",isOwner:true},canUse:true,metadata:{usage:{dialog:Dialog}},_prepareUsageConfig:()=>({})};
  assert.equal((await planOrder(a,undefined,undefined,config)).result.step.type,"order_size");
  assert.deepEqual((await planOrder(a,"roomy",undefined,config)).result.step.options,[{days:45,gold:1000}]);
  assert.equal((await planOrder(a,"roomy",{days:20,gold:500},config)).result.status,"invalid_decision");
  assert.deepEqual((await planOrder(a,"roomy",{days:45,gold:1000},config)).usage,{costs:{days:45,gold:1000},building:{size:"roomy"}});
  a.order="trade";await assert.rejects(planOrder(a,undefined,undefined,config),/separate qualified/);
  assert.throws(()=>validateNativeUse({actor:"a",item:"i",order_quote:{days:1,gold:-1}}),/order_quote/);
});

test("native self-form transformation uses original card callback, not constructed effects",async()=>{
  const {planForm,applyNativeForm}=await import("../native-client/complex-activities.mjs");
  const actor={id:"actor",uuid:"Actor.actor",isOwner:true,isToken:false,getActiveTokens:()=>[],effects:[]};
  const source={id:"item",effects:new Map([["p",{name:"Form",testUserPermission:()=>true}]])};
  const a={id:"a",uuid:"Actor.actor.Item.item.Activity.a",item:source,actor,transform:{mode:"form"},canTransform:true,availableProfiles:[{_id:"p"}],
    metadata:{usage:{actions:{async transformActor(event,target,message){assert.equal(this,a);assert.equal(message.getFlag(),"p");actor.effects.push({id:"e",system:{origin:{activity:"relative",profile:"p"}}});}}}}};
  assert.equal((await planForm(a,actor,undefined,{})).result.step.type,"transform_profile");
  const plan=await planForm(a,actor,"p",{});
  assert.equal(actor.effects.length,0);
  assert.deepEqual(await applyNativeForm(a,actor,plan,{getFlag:()=>"p"},{},()=>"relative"),{profile:"p",effect:"e",actor:"actor"});
  a.canTransform=false;await assert.rejects(planForm(a,actor,"p",{}),/requires native form/);
  assert.equal(validateNativeUse({actor:"a",item:"i",transform_profile:"p"}).transformProfile,"p");
});

test("native formless decision maps to GUI empty value and removes only effects of that activity",async()=>{
  const {planForm,applyNativeForm}=await import("../native-client/complex-activities.mjs");
  const relative=()=>"relative", yes=()=>true;
  const effect={id:"e",system:{origin:{activity:"relative",profile:"p"}},canUserModify:yes};
  const unrelated={id:"other",system:{origin:{activity:"other",profile:"p"}},canUserModify:yes};
  const actor={id:"actor",uuid:"Actor.actor",isOwner:true,isToken:false,canUserModify:yes,getActiveTokens:()=>[],effects:[effect,unrelated]};
  const a={id:"a",uuid:"Actor.actor.Item.item.Activity.a",item:{id:"item",isOwner:true,effects:new Map([["p",{name:"Form",testUserPermission:yes}]])},
    actor,transform:{mode:"form",formless:true},canTransform:true,availableProfiles:[{_id:"p"}],effects:[{_id:"p"}]};
  let calls=0;
  a.metadata={usage:{actions:{async transformActor(event,target,message){calls++;assert.equal(this,a);assert.equal(message.getFlag(),undefined);actor.effects=[unrelated];}}}};
  const choices=(await planForm(a,actor,undefined,{},relative)).result.step.options;
  assert.ok(choices.some(p=>p.id==="formless"));
  const plan=await planForm(a,actor,"formless",{},relative);
  assert.deepEqual(plan,{profile:"formless",nativeProfile:"",effectIds:["e"]});
  assert.equal(validateNativeUse({actor:"a",item:"i",transform_profile:"formless"}).transformProfile,"formless");
  await assert.rejects(applyNativeForm(a,actor,plan,{getFlag:()=>"p"},{},relative),/changed after usage/);
  effect.canUserModify=()=>false;
  assert.equal((await planForm(a,actor,"formless",{},relative)).result.status,"invalid_decision");
  effect.canUserModify=yes;
  const result=await applyNativeForm(a,actor,plan,{getFlag:()=>undefined},{},relative);
  assert.deepEqual(result,{profile:"formless",effect:null,actor:"actor",removed:["e"]});
  assert.deepEqual(actor.effects,[unrelated]);assert.equal(calls,1);
  assert.equal((await planForm(a,actor,"formless",{},relative)).result.status,"invalid_decision");
  actor.effects=[effect,unrelated];
  a.metadata.usage.actions.transformActor=async()=>{calls++;};
  await assert.rejects(applyNativeForm(a,actor,plan,{getFlag:()=>undefined},{},relative),/outcome uncertain/);
  assert.equal(calls,2);
});

test("damage proposal cannot cross login sessions or roles and current target access is rechecked",async()=>withNative(async()=>{
  const id="n00000000fe", uuid="Actor."+"a".repeat(16);
  _proposals.set(id,{...boundProposal,owner:session.userId,world:"fixture",at:Date.now(),usage:"m",damage:"d",entries:[{uuid,target:"old label",damage:true}]});
  const caller={...session,world:{id:"fixture"}};
  let calls=0;
  try {
    await assert.rejects(nativeApplyDamage({...caller,session:"other login"},{proposal:id,force:true},noTargets),/Unknown or expired|inconnue/);
    await assert.rejects(nativeApplyDamage({...caller,user:{role:4}},{proposal:id},noTargets),/Unknown or expired|inconnue/);
    await assert.rejects(nativeApplyDamage(caller,{proposal:id},async ref=>{calls++;assert.equal(ref,uuid);throw new Error("Target not found");}),/Target not found/);
    await assert.rejects(nativeApplyDamage(caller,{proposal:id},async ref=>{calls++;assert.equal(ref,uuid);return {uuid:"Actor."+"b".repeat(16)};}),/target unavailable or changed/);
    assert.equal(calls,2);
    assert.equal(_proposals.get(id).inFlight,undefined);
    assert.equal(_proposals.get(id).uncertain,undefined);
  } finally {_proposals.delete(id);}
}));

test("worker reauthorizes exact bare actors, hidden tokens and combat-scene access",async()=>{
  const {targetDocuments}=await import("../native-client/actions.mjs");
  const user={role:1,isGM:false};
  const actor={documentName:"Actor",uuid:"Actor."+"a".repeat(16),name:"actor",testUserPermission:()=>false};
  const scene={id:"s".repeat(16),active:true,testUserPermission:()=>false};
  const token={documentName:"Token",uuid:"Scene."+scene.id+".Token."+"t".repeat(16),name:"token",parent:scene,actor,hidden:false};
  const runtime={user,combats:[]};
  const resolve=async uuid=>uuid===actor.uuid?actor:token;
  const query=uuid=>targetDocuments([{uuid}],runtime,resolve);
  await assert.rejects(query(actor.uuid),/Target unavailable/);
  assert.equal((await query(token.uuid))[0].actor,actor);
  await assert.rejects(query("Actor."+"z".repeat(16)),/Target unavailable/);
  token.hidden=true;await assert.rejects(query(token.uuid),/Target unavailable/);
  token.hidden=false;scene.active=false;await assert.rejects(query(token.uuid),/Target unavailable/);
  runtime.combats.push({scene,testUserPermission:()=>true});
  await assert.rejects(query(token.uuid),/Target unavailable/);
  scene.testUserPermission=()=>true;
  assert.equal((await query(token.uuid))[0].token,token);
  runtime.combats[0].testUserPermission=()=>false;
  await assert.rejects(query(token.uuid),/Target unavailable/);
  actor.testUserPermission=()=>true;
  assert.equal((await query(actor.uuid))[0].actor,actor);
  runtime.user={role:4,isGM:true};token.hidden=true;
  assert.equal((await query(token.uuid))[0].token,token);
});


// Synthetic observation of the upstream rest hook contract, not live qualification.
test("native rest observes matching completion and vetoed previews, never a returned result alone", async () => {
  const { observeNativeRest } = await import("../native-client/rest-observation.mjs");
  const handlers = new Map();
  let next = 0;
  const hooks = {
    on(event, fn) { const id = ++next; handlers.set(id, { event, fn }); return id; },
    off(event, id) { assert.equal(handlers.get(id)?.event, event); handlers.delete(id); },
    emit(event, ...args) { return [...handlers.values()].filter(h => h.event === event).map(h => h.fn(...args)); }
  };
  const result = { type: "long", updateData: {} };
  const context = { type: "long" };
  const actor = {};
  actor.longRest = async config => {
    assert.equal(config.autoHD, false);
    assert.equal(config.chat, false);
    assert.equal(config.advanceTime, false);
    assert.equal(config.advanceBastionTurn, false);
    assert.deepEqual(hooks.emit("dnd5e.preRestCompleted", actor, result, context), [false]);
    return result;
  };
  assert.equal(await observeNativeRest(actor, "long", false, { autoHD: true }, hooks), result);
  assert.equal(handlers.size, 0);
  actor.longRest = async () => {
    hooks.emit("dnd5e.restCompleted", actor, result, context);
    return result;
  };
  assert.equal(await observeNativeRest(actor, "long", true, {}, hooks), result);
  assert.equal(handlers.size, 0);
  for (const invoke of [
    async () => result,
    async () => { hooks.emit("dnd5e.restCompleted", {}, result, context); return result; },
    async () => { hooks.emit("dnd5e.restCompleted", actor, result, {type:"short"}); return result; },
    async () => { hooks.emit("dnd5e.restCompleted", actor, {...result}, context); return result; },
    async () => { hooks.emit("dnd5e.restCompleted", actor, result, context); hooks.emit("dnd5e.restCompleted", actor, result, context); return result; },
    async () => { throw new Error("native failed"); }
  ]) {
    actor.longRest = invoke;
    await assert.rejects(observeNativeRest(actor, "long", true, {}, hooks));
    assert.equal(handlers.size, 0);
  }
  actor.longRest = async () => {
    hooks.emit("dnd5e.preRestCompleted", actor, result, context);
    hooks.emit("dnd5e.restCompleted", actor, result, context);
    return result;
  };
  await assert.rejects(observeNativeRest(actor, "long", false, {}, hooks), /unverified/);
  assert.equal(handlers.size, 0);
});

test("native edit rejects local quantity, ownership, identity and preparation drift after observation",async()=>{
 const {assertNativeEditBasis}=await import("../native-client/actions.mjs");
 const player={id:"player",role:1,isGM:false};
 const item={id:"gear",isOwner:true,type:"equipment",system:{quantity:3,equipped:false}};
 const spell={id:"spell",isOwner:true,type:"spell",system:{prepared:0,method:"spell",level:1}};
 const actor={id:"actor",isOwner:true,canUserModify:()=>true,items:new Map([[item.id,item],[spell.id,spell]])};
 const runtime={user:{...player},actors:new Map([[actor.id,actor]])};
 const basis={runtime,actor,principal:player,observed:[
  {item,type:"equipment",field:"quantity",rawBefore:3},
  {item,type:"equipment",field:"equipped",rawBefore:false},
  {item:spell,type:"spell",field:"prepared",rawBefore:0,method:"spell",level:1}
 ]};
 assert.doesNotThrow(()=>assertNativeEditBasis(basis));
 for(const [mutate,restore] of [
  [()=>item.system.quantity=1,()=>item.system.quantity=3],
  [()=>item.system.equipped=true,()=>item.system.equipped=false],
  [()=>item.isOwner=false,()=>item.isOwner=true],
  [()=>actor.items.set(item.id,{...item}),()=>actor.items.set(item.id,item)],
  [()=>spell.system.method="pact",()=>spell.system.method="spell"],
  [()=>spell.system.level=2,()=>spell.system.level=1],
  [()=>runtime.user.role=4,()=>runtime.user.role=1],
  [()=>runtime.user.id="other",()=>runtime.user.id="player"],
  [()=>actor.canUserModify=()=>false,()=>actor.canUserModify=()=>true],
  [()=>runtime.actors.set(actor.id,{...actor}),()=>runtime.actors.set(actor.id,actor)]
 ]){
  await Promise.resolve().then(mutate);
  assert.throws(()=>assertNativeEditBasis(basis),/changed during native edit/);
  restore();
  assert.doesNotThrow(()=>assertNativeEditBasis(basis));
 }
});
test("native edit preview and apply both refuse missing source before cloning or writing",async()=>{
 const {runAction}=await import("../native-client/actions.mjs");
 const old={game:globalThis.game,ui:globalThis.ui,foundry:globalThis.foundry,CONFIG:globalThis.CONFIG,fromUuid:globalThis.fromUuid};
 const item={id:"gear",name:"Unverified",type:"equipment",isOwner:true,system:{quantity:3,equipped:false}};
 const actor={id:"actor",isOwner:true,canUserModify:()=>true,items:new Map([[item.id,item]]),
  clone:()=>assert.fail("unverified source must not reach clone"),
  updateEmbeddedDocuments:()=>assert.fail("unverified source must not reach write")};
 globalThis.game={user:{id:"player",role:1,isGM:false},actors:new Map([[actor.id,actor]]),settings:{get(){return null;}}};
 globalThis.ui={notifications:{notify(){}}};
 globalThis.foundry={applications:{api:{ApplicationV2:class{render(){}}}}};
 globalThis.CONFIG={DND5E:{}};
 globalThis.fromUuid=async()=>assert.fail("missing exact source must not resolve another document");
 try{
  for(const apply of [false,true])await assert.rejects(runAction({action:"edit",actorId:actor.id,quantities:{gear:2},apply}),/embedded_source_or_permission_unverified/);
  assert.equal(item.system.quantity,3);
 }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}
});


test("combined rest preparation arguments require explicit long-rest execution choice",()=>{
 const id="AAAAAAAAAAAAAAAA";
 assert.deepEqual(validateNativeRest({actor:"a",type:"long",apply:false,prepared_spells:{[id]:true}}).preparedSpells,{[id]:true});
 for(const args of [
   {type:"long",prepared_spells:{[id]:true}},
   {type:"court",apply:true,prepared_spells:{[id]:true}},
   {type:"long",apply:true,prepared_spells:{[id]:1}},
   {type:"long",apply:true,prepared_spells:{}},
   {type:"long",apply:true,prepared_spells:{wrong:true}}
 ])assert.throws(()=>validateNativeRest({actor:"a",...args}),/prepared_spells/);
});
test("same-call native rest preparation uses observed completion and exact class choices",async()=>{
 const {restWithPreparation,planRestPreparation}=await import("../native-client/rest-spell-preparation.mjs");
 const ids=["AAAAAAAAAAAAAAAA","BBBBBBBBBBBBBBBB","CCCCCCCCCCCCCCCC","DDDDDDDDDDDDDDDD"];
 const refs=ids.map(id=>"Compendium.synthetic.spells.Item."+id);
 const user={id:"user",role:4},runtime={user,system:{version:"6.1.0"}};
 const states={prepared:{value:1},unprepared:{value:0},always:{value:2}};
 const model={key:"spell",slots:true,computeProgression(p){p.spell=3;},calculateSlots(){return {1:4,2:2};}};
 const config={DND5E:{spellPreparationStates:states,spellcasting:{spell:model}}};
 const registry={forType:()=>({uuids:new Set(refs)})};
 const classId="EEEEEEEEEEEEEEEE",classUuid="Compendium.synthetic.classes.Item."+classId;
 const build=(kind="wizard")=>{
   const cls={id:classId,type:"class",isOwner:true,_stats:{compendiumSource:classUuid},
      _source:{system:{identifier:kind,levels:3,source:{rules:"2024"}}},system:{identifier:kind,levels:3,source:{rules:"2024"},spellcasting:{type:"spell",preparation:{value:2,max:2}}}};
   const spells=ids.map((id,i)=>{const s={sourceItem:"class:"+kind,identifier:"spell-"+i,method:"spell",level:1,prepared:i<2?1:0};
     return {id,type:"spell",isOwner:true,_stats:{compendiumSource:refs[i]},_source:{system:{...s}},system:{...s,classIdentifier:kind,canPrepare:true,countsPrepared:i<2}};});
   const actor={id:"actor",type:"character",items:new Map([[classId,cls],...spells.map(s=>[s.id,s])]),spellcastingClasses:{[kind]:cls},canUserModify:u=>u===user};
   runtime.actors=new Map([[actor.id,actor]]);
   cls.parent=actor;for(const spell of spells)spell.parent=actor;
   let writes=0,rests=0,completed=true,afterRest=()=>{};
   let seq=0;const hs=new Map();
   const hooks={on(event,fn){hs.set(++seq,{event,fn});return seq;},off(event,id){hs.delete(id);},emit(event,...args){return [...hs.values()].filter(h=>h.event===event).map(h=>h.fn(...args));}};
   actor.longRest=async opts=>{const result={type:"long",updateData:{}},ctx={type:"long"};if(hooks.emit("dnd5e.preRestCompleted",actor,result,ctx).includes(false))return result;rests++;if(completed)hooks.emit("dnd5e.restCompleted",actor,result,ctx);afterRest();return result;};
   actor.clone=()=>{const cloned=spells.map(s=>({id:s.id,prepared:s.system.prepared,updateSource(d){this.prepared=d["system.prepared"];}}));
     const c={system:{spellcasting:{preparation:{value:2,max:2}}}};
     return {items:new Map(cloned.map(s=>[s.id,s])),spellcastingClasses:{[kind]:c},reset(){c.system.spellcasting.preparation.value=cloned.filter(s=>s.prepared===1).length;}};
   };
   actor.updateEmbeddedDocuments=async (type,updates)=>{writes++;return updates.map(row=>{const s=actor.items.get(row._id);s.system.prepared=row["system.prepared"];s.system.countsPrepared=s.system.prepared===1;s._source.system.prepared=s.system.prepared;return s;});};
   const deps={runtime,config,registry,hooks,resolve:async()=>null,check:async()=>({blocking:false})};
   return {actor,spells,cls,deps,counts:()=>({writes,rests,hooks:hs.size}),noCompletion:()=>completed=false,after:fn=>afterRest=fn};
 };
 const swap={[ids[0]]:false,[ids[2]]:true},double={...swap,[ids[1]]:false,[ids[3]]:true};
 let f=build();
 assert.equal((await restWithPreparation(f.actor,"long",false,{},swap,f.deps)).preparation.status,"preview");
 assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 assert.equal((await restWithPreparation(f.actor,"long",true,{},swap,f.deps)).preparation.status,"committed");
 assert.deepEqual(f.counts(),{writes:1,rests:1,hooks:0});
 f=build("paladin");await assert.rejects(planRestPreparation(f.actor,double,f.deps));
 assert.equal((await planRestPreparation(f.actor,swap,f.deps)).rows.length,2);
 f=build("ranger");await assert.rejects(planRestPreparation(f.actor,double,f.deps));
 f=build("bard");await assert.rejects(planRestPreparation(f.actor,swap,f.deps));
 f=build("warlock");await assert.rejects(planRestPreparation(f.actor,swap,f.deps));
 f=build();await assert.rejects(planRestPreparation(f.actor,{[ids[2]]:true},f.deps));
 f=build();f.spells[2].flags={dnd5e:{advancementOrigin:"parent.grant"}};await assert.rejects(planRestPreparation(f.actor,swap,f.deps));
 f=build();f.deps.check=async(item)=>({blocking:item.id===ids[2]});await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();f.noCompletion();await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:1,hooks:0});
 f=build();f.after(()=>{f.spells[2]._stats.compendiumSource="Compendium.synthetic.spells.Item.ZZZZZZZZZZZZZZZZ";});await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:1,hooks:0});
 f=build();await assert.rejects(restWithPreparation(f.actor,"short",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();f.after(()=>{user.role=1;});await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));user.role=4;assert.deepEqual(f.counts(),{writes:0,rests:1,hooks:0});
 f=build();f.spells[2].system.identifier=f.spells[1].system.identifier;f.spells[2]._source.system.identifier=f.spells[1].system.identifier;
 await assert.rejects(planRestPreparation(f.actor,swap,f.deps));
 f=build();f.deps.check=async(item)=>{if(item===f.cls)f.spells[0].system.prepared=0;return {blocking:false};};
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();f.cls._source.system.source.rules="2014";
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();f.deps.check=async(item)=>{if(item.id===ids[2]){const other=f.spells[0];other.system.identifier=f.spells[2].system.identifier;}return {blocking:false};};
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();f.actor.updateEmbeddedDocuments=async()=>[];
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps),/acknowledgement incomplete/);assert.deepEqual(f.counts(),{writes:0,rests:1,hooks:0});
 f=build();f.deps.check=async(item)=>{if(item.id===ids[2]){const peer={...f.spells[2],id:"FFFFFFFFFFFFFFFF"};f.actor.items.set(peer.id,peer);}return {blocking:false};};
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();f.deps.check=async(item)=>{if(item.id===ids[2])runtime.actors.delete(f.actor.id);return {blocking:false};};
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();f.after(()=>runtime.actors.set(f.actor.id,{...f.actor}));await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:1,hooks:0});
 f=build();const membership=new Set(refs);f.deps.registry={forType:()=>({uuids:membership})};
 f.deps.check=async(item)=>{if(item.id===ids[2])membership.delete(refs[2]);return {blocking:false};};
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps));assert.deepEqual(f.counts(),{writes:0,rests:0,hooks:0});
 f=build();const write=f.actor.updateEmbeddedDocuments;f.actor.updateEmbeddedDocuments=async(...args)=>{await write(...args);return [f.spells[0],f.spells[1]];};
 await assert.rejects(restWithPreparation(f.actor,"long",true,{},swap,f.deps),/acknowledgement incomplete/);assert.deepEqual(f.counts(),{writes:1,rests:1,hooks:0});
});
