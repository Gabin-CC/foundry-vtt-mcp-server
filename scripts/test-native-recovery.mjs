// Recovery of recorded choices for the native engine: a step is answered only from what the source recorded, and
// only with options the step offers; otherwise it stays a decision.
import test from "node:test";
import assert from "node:assert/strict";
import { recordFrom, recoverDecision, recoverSpellbook } from "../native-client/recovery.mjs";

// Compendium documents the options point to (fromUuidSync is Foundry's synchronous lookup).
const DOCS = {
  "C.archery": { type: "feat", name: "Archerie", system: { identifier: "archery" }, flags: { babele: { originalName: "Archery" } } },
  "C.defense": { name: "Défense", system: { identifier: "defense" } },
  "C.dueling": { name: "Duel", system: { identifier: "dueling" } },
  "C.agonizing": { name: "Décharge déchirante", system: { identifier: "agonizing-blast" } },
  "C.alert": { name: "Vigilant", system: { identifier: "alert" } },
  "C.tough": { name: "Robuste", system: { identifier: "tough" } },
  "C.moon": { name: "Cercle de la Lune", system: { identifier: "circle-moon" }, flags: { babele: { originalName: "Circle of the Moon" } } },
  "C.land": { name: "Cercle de la Terre", system: { identifier: "circle-land" } }
};
globalThis.fromUuidSync = uuid => DOCS[uuid] ?? null;

const adv = (typeName, props) => Object.assign(Object.create({ constructor: { typeName } }), props);
const advs = list => ({ values: () => list[Symbol.iterator]() });
const item = (id, type, name, system = {}, list = [], flags = {}) => ({ id, type, name, flags,
  system: { ...system, advancement: advs(list) } });

function sourceActor(items) {
  const itemTypes = {};
  for (const i of items) (itemTypes[i.type] ??= []).push(i);
  itemTypes.spell ??= []; itemTypes.subclass ??= [];
  return { id: "SRC0000000000001", name: "Source", items, itemTypes };
}

const fighter = item("cls1", "class", "Guerrier", { identifier: "fighter" }, [
  adv("Trait", { level: 1, configuration: { mode: "default" }, value: { chosen: ["saves:str", "saves:con", "skills:ath", "skills:prc"] } }),
  adv("Trait", { level: 1, configuration: { mode: "mastery" }, value: { chosen: ["weapon:mar:longsword", "weapon:sim:dagger", "weapon:mar:longbow"] } }),
  adv("HitPoints", { level: null, value: { 1: "max", 2: 6, 3: "avg", 4: "max" } }),
  adv("ItemChoice", { level: null, configuration: {}, value: { added: { 1: { feat1: "C.archery" } } } }),
  adv("AbilityScoreImprovement", { level: 4, value: { type: "asi", assignments: { str: 2 } } }),
  adv("AbilityScoreImprovement", { level: 6, value: { type: "feat", feat: { feat2: "Compendium.world.dons.Item.x" } } })
]);
const rogue = item("cls2", "class", "Roublard", { identifier: "rogue" }, [
  adv("Trait", { level: 1, configuration: { mode: "default" }, value: { chosen: ["skills:ste", "skills:acr", "skills:inv", "skills:dec"] } }),
  adv("Trait", { level: 1, configuration: { mode: "expertise" }, value: { chosen: ["skills:ste", "skills:dec"] } }),
  adv("Trait", { level: 6, configuration: { mode: "expertise" }, value: { chosen: ["skills:acr", "skills:inv"] } })
]);
const species = item("sp1", "race", "Humain (variante)", { identifier: "human-variant" }, [
  adv("Size", { level: 0, value: { size: "med" } })
]);
const archery = item("feat1", "feat", "Archerie", { identifier: "archery" }, [], { babele: { originalName: "Archery" } });
const tough = item("feat2", "feat", "Robuste", { identifier: "tough" });
const moon = item("sub1", "subclass", "Cercle de la Lune", { identifier: "moon", classIdentifier: "druid" }, [], { babele: { originalName: "Circle of the Moon" } });
const record = recordFrom(sourceActor([fighter, rogue, species, archery, tough, moon]));

const classStep = (identifier, extra) => ({ item: { type: "class", identifier, name: identifier }, ...extra });

test("Trait: answered from the same kind of advancement, this level first", () => {
  const skills = group => ({ kind: "skills", count: 2, options: group.map(key => ({ key })) });
  // Rogue expertise at level 1: its own record, not the proficiencies or the level 6 expertise.
  const expertise1 = classStep("rogue", { type: "Trait", level: 1, mode: "expertise",
    choices: [skills(["skills:acr", "skills:dec", "skills:inv", "skills:ste"])] });
  assert.deepEqual(recoverDecision(expertise1, record), { chosen: ["skills:dec", "skills:ste"] });
  const mastery = classStep("fighter", { type: "Trait", level: 1, mode: "mastery",
    choices: [{ kind: "weapon", count: 3, options: ["weapon:sim:dagger", "weapon:mar:longsword", "weapon:mar:longbow", "weapon:mar:greataxe"].map(key => ({ key })) }] });
  assert.deepEqual(recoverDecision(mastery, record), { chosen: ["weapon:sim:dagger", "weapon:mar:longsword", "weapon:mar:longbow"] });
});

test("Trait: a record that does not cover the choice leaves it to the player", () => {
  const step = classStep("fighter", { type: "Trait", level: 1, mode: "default",
    choices: [{ kind: "skills", count: 2, options: ["skills:ath", "skills:his", "skills:ins"].map(key => ({ key })) }] });
  assert.equal(recoverDecision(step, record), undefined);
  // Another class's record is never used.
  const wizard = classStep("wizard", { type: "Trait", level: 1, mode: "default",
    choices: [{ kind: "skills", count: 2, options: ["skills:ath", "skills:prc", "skills:arc"].map(key => ({ key })) }] });
  assert.equal(recoverDecision(wizard, record), undefined);
  // A group that offers exactly as many options as it asks has a single answer.
  const forced = { ...wizard, choices: [{ kind: "skills", count: 2, options: ["skills:arc", "skills:his"].map(key => ({ key })) }] };
  assert.deepEqual(recoverDecision(forced, record), { chosen: ["skills:arc", "skills:his"] });
});

test("ItemChoice: the items added at this level, among the offered options that are not owned or refused", () => {
  const step = classStep("fighter", { type: "ItemChoice", level: 1, count: 1, spell_abilities: [],
    pool: [{ uuid: "C.defense", name: "Défense" }, { uuid: "C.archery", name: "Archerie" }, { uuid: "C.dueling", name: "Duel" }] });
  assert.deepEqual(recoverDecision(step, record), { selected: ["C.archery"] });
  const owned = { ...step, pool: step.pool.map(o => o.uuid === "C.archery" ? { ...o, owned: true } : o) };
  assert.equal(recoverDecision(owned, record), undefined);
  const refused = { ...step, pool: step.pool.map(o => o.uuid === "C.archery" ? { ...o, unavailable: "prerequisite" } : o) };
  assert.equal(recoverDecision(refused, record), undefined);
});

test("HitPoints: the recorded value of the class level, then the requested mode", () => {
  const hp = level => classStep("fighter", { type: "HitPoints", level, faces: 10 });
  assert.deepEqual(recoverDecision(hp(2), record), { 2: 6 });
  assert.deepEqual(recoverDecision(hp(3), record), { 3: "avg" });
  assert.deepEqual(recoverDecision(hp(4), record), { 4: 10 });
  assert.equal(recoverDecision(hp(5), record), undefined);
  assert.deepEqual(recoverDecision(hp(5), record, { hp: "max" }), { 5: 10 });
  assert.deepEqual(recoverDecision(hp(5), null, { hp: "avg" }), { 5: "avg" });
  assert.equal(recoverDecision(classStep("fighter", { type: "Trait", level: 1, choices: [] }), null, { hp: "avg" }), undefined);
});

test("ASI: recorded increase without the fixed part; a feat by the source's own item", () => {
  const step = classStep("fighter", { type: "AbilityScoreImprovement", level: 4, fixed: {} });
  assert.deepEqual(recoverDecision(step, record), { type: "asi", assignments: { str: 2 } });
  assert.deepEqual(recoverDecision({ ...step, fixed: { str: 1 } }, record), { type: "asi", assignments: { str: 1 } });
  const feat = classStep("fighter", { type: "AbilityScoreImprovement", level: 6, fixed: {},
    feats: [{ uuid: "C.alert", name: "Vigilant" }, { uuid: "C.tough", name: "Robuste" }] });
  assert.deepEqual(recoverDecision(feat, record), { type: "feat", uuid: "C.tough" });
  assert.equal(recoverDecision({ ...feat, level: 8 }, record), undefined);
});

test("Subclass: the source's subclass of the same class, by identifier or original name", () => {
  const step = classStep("druid", { type: "Subclass", options: [{ uuid: "C.land", name: "Cercle de la Terre" }, { uuid: "C.moon", name: "Cercle de la Lune" }] });
  assert.deepEqual(recoverDecision(step, record), { uuid: "C.moon" });
  assert.equal(recoverDecision({ ...step, item: { type: "class", identifier: "cleric" } }, record), undefined);
});

test("Size: the species' recorded size, whatever the species document", () => {
  const step = { type: "Size", item: { type: "race", identifier: "human", name: "Humain" }, sizes: ["sm", "med"] };
  assert.deepEqual(recoverDecision(step, record), { size: "med" });
  assert.equal(recoverDecision({ ...step, sizes: ["sm"] }, record), undefined);
});

test("a granted item without its own record uses the records of the item that granted it", () => {
  // The source modelled the species' skill choice on the species itself; dnd5e's species grants a feat that asks it.
  const species = item("sp1", "race", "Humain", { identifier: "human" }, [
    adv("Trait", { level: 0, configuration: { mode: "default" }, value: { chosen: ["skills:prc"] } })]);
  const rec = recordFrom(sourceActor([species]));
  const skillful = { type: "Trait", level: 0, mode: "default", item: { type: "feat", identifier: "skillful", name: "Compétent" },
    origin: { type: "race", identifier: "human", name: "Humain" },
    choices: [{ kind: "skills", count: 1, options: ["skills:acr", "skills:prc", "skills:ste"].map(key => ({ key })) }] };
  assert.deepEqual(recoverDecision(skillful, rec), { chosen: ["skills:prc"] });
  assert.equal(recoverDecision({ ...skillful, origin: undefined }, rec), undefined);
});

test("sheet: a trait choice without a record takes what the source's sheet has, exactly as many as asked", () => {
  const sheet = (system) => recordFrom({ ...sourceActor([]), system });
  const lang = keys => keys.map(k => ({ key: `languages:standard:${k}` }));
  const step = { type: "Trait", level: 0, mode: "default", item: { type: "background", identifier: "sage" },
    choices: [{ count: 1, options: lang(["common"]) }, { count: 2, options: lang(["common", "draconic", "dwarvish", "elvish", "giant"]) }] };
  // A group with a single possible answer (Common) is filled even when the sheet lacks it.
  assert.deepEqual(recoverDecision(step, sheet({ traits: { languages: { value: ["elvish", "dwarvish"] } } })),
    { chosen: ["languages:standard:common", "languages:standard:dwarvish", "languages:standard:elvish"] });
  // Ambiguous (three known for two slots): left to the player.
  assert.equal(recoverDecision(step, sheet({ traits: { languages: { value: ["common", "elvish", "dwarvish", "giant"] } } })), undefined);
  // Expertise and masteries by their own degree.
  const expertise = { type: "Trait", level: 2, mode: "expertise", item: { type: "class", identifier: "ranger" },
    choices: [{ count: 1, options: ["skills:ani", "skills:ste", "skills:sur"].map(key => ({ key })) }] };
  assert.deepEqual(recoverDecision(expertise, sheet({ skills: { ste: { value: 2 }, sur: { value: 1 }, ani: { value: 1 } } })), { chosen: ["skills:ste"] });
  assert.equal(recoverDecision(expertise, sheet({ skills: { ste: { value: 2 }, sur: { value: 2 } } })), undefined);
  const mastery = { type: "Trait", level: 1, mode: "mastery", item: { type: "class", identifier: "ranger" },
    choices: [{ count: 2, options: ["weapon:mar:longbow", "weapon:sim:dagger", "weapon:mar:scimitar"].map(key => ({ key })) }] };
  assert.deepEqual(recoverDecision(mastery, sheet({ traits: { weaponProf: { value: ["sim", "mar"], mastery: { value: ["longbow", "scimitar"] } } } })),
    { chosen: ["weapon:mar:longbow", "weapon:mar:scimitar"] });
  assert.equal(recoverDecision(mastery, sheet({ traits: { weaponProf: { value: ["sim", "mar"], mastery: { value: [] } } } })), undefined);
});

test("names: the part in parentheses and a trailing edition marker", () => {
  DOCS["C.highelf"] = { type: "feat", name: "Haut-elfe", system: { identifier: "high-elf" } };
  DOCS["C.blade"] = { type: "subclass", name: "Chantelame (2024)", system: { identifier: "bladesinger-2024" } };
  const rec = recordFrom(sourceActor([item("l1", "feat", "Elven Lineage (High Elf)", { identifier: "elven-lineage-high-elf" }),
    item("s1", "subclass", "Bladesinger", { identifier: "bladesinger", classIdentifier: "wizard" })]));
  const lineage = { type: "ItemChoice", level: 0, count: 1, spell_abilities: [], item: { type: "race", identifier: "elf" },
    pool: [{ uuid: "C.drow", name: "Drow" }, { uuid: "C.highelf", name: "Haut-elfe" }] };
  assert.deepEqual(recoverDecision(lineage, rec), { selected: ["C.highelf"] });
  const sub = classStep("wizard", { type: "Subclass", options: [{ uuid: "C.abj", name: "Abjurateur" }, { uuid: "C.blade", name: "Chantelame (2024)" }] });
  assert.deepEqual(recoverDecision(sub, rec), { uuid: "C.blade" });
});

test("a source document known by the part of its name after a separator (\"Fighting Style: Archery\")", () => {
  const rec = recordFrom(sourceActor([item("fs", "feat", "Fighting Style: Archery", { identifier: "fighting-style-archery", type: { value: "feat" } })]));
  const step = classStep("ranger", { type: "ItemChoice", level: 2, count: 1, spell_abilities: [],
    pool: [{ uuid: "C.defense", name: "Défense" }, { uuid: "C.archery", name: "Archerie" }] });
  assert.deepEqual(recoverDecision(step, rec), { selected: ["C.archery"] });
});

test("ASI without a record: a feat the source has and the new character does not; never an ability increase", () => {
  const step = classStep("wizard", { type: "AbilityScoreImprovement", level: 4, fixed: {}, allow_feat: true,
    feats: [{ uuid: "C.alert", name: "Vigilant", owned: true }, { uuid: "C.tough", name: "Robuste" }] });
  const feat = { value: "feat" };
  const rec = recordFrom(sourceActor([item("f1", "feat", "Vigilant", { identifier: "alert", type: feat }), item("f2", "feat", "Robuste", { identifier: "tough", type: feat })]));
  assert.deepEqual(recoverDecision(step, rec), { type: "feat", uuid: "C.tough" });
  // A spell or a class feature sharing the feat's translated name is not the feat.
  const homonyms = recordFrom(sourceActor([item("s1", "spell", "Robuste", { identifier: "tough-spell" }),
    item("c1", "feat", "Robuste", { identifier: "tough-feature", type: { value: "class" } })]));
  assert.equal(recoverDecision(step, homonyms), undefined);
  assert.equal(recoverDecision({ ...step, feats: step.feats.slice(0, 1) }, rec), undefined);
  assert.equal(recoverDecision({ ...step, allow_feat: false }, rec), undefined);
  // An improvement recorded without its increases is left to the player.
  const lost = recordFrom(sourceActor([item("c1", "class", "Magicien", { identifier: "wizard" }, [
    adv("AbilityScoreImprovement", { level: 4, value: { type: "asi" } })])]));
  assert.equal(recoverDecision(step, lost), undefined);
});

test("granted spells: the ability of the source's spells from the same kind of item; class spells never answer a feat's choice", () => {
  DOCS["C.prestidigitation"] = { type: "spell", name: "Prestidigitation", system: { identifier: "prestidigitation" } };
  DOCS["C.guidance"] = { type: "spell", name: "Assistance", system: { identifier: "guidance" } };
  DOCS["C.light"] = { type: "spell", name: "Lumière", system: { identifier: "light" } };
  const spell = (id, identifier, sourceItem, ability) => ({ id, type: "spell", name: identifier, flags: {},
    system: { identifier, level: 0, prepared: 1, sourceItem, ability, advancement: advs([]) } });
  const spells = [spell("a", "detect-magic", "race:elf-high-elf-lineage", "int"), spell("b", "guidance", "class:cleric", "wis"),
    spell("c", "light", "feat:magic-initiate", "cha")];
  const rec = recordFrom({ ...sourceActor(spells), itemTypes: { spell: spells, subclass: [] } });
  const lineage = { type: "ItemGrant", level: 1, item: { type: "feat", identifier: "high-elf" }, origin: { type: "race", identifier: "elf" },
    items: [{ uuid: "C.prestidigitation", name: "Prestidigitation", optional: false }], spell_abilities: ["int", "wis", "cha"] };
  assert.deepEqual(recoverDecision(lineage, rec), { selected: ["C.prestidigitation"], ability: "int" });
  const initiate = { type: "ItemChoice", level: 0, count: 1, item: { type: "feat", identifier: "magic-initiate" }, origin: { type: "background" },
    pool: [{ uuid: "C.guidance", name: "Assistance" }, { uuid: "C.light", name: "Lumière" }], spell_abilities: ["int", "wis", "cha"] };
  assert.deepEqual(recoverDecision(initiate, rec), { selected: ["C.light"], ability: "cha" });
});

test("Spellbook: answered only when the source designates exactly the requested count", () => {
  const spell = (identifier, level, prepared) => ({ id: identifier, type: "spell", name: identifier, flags: {},
    system: { identifier, level, prepared, classIdentifier: "cleric", advancement: advs([]) } });
  const spells = [spell("guidance", 0, 1), spell("light", 0, 1), spell("bless", 1, 1), spell("cure-wounds", 1, 1), spell("command", 1, 0)];
  const rec = recordFrom({ ...sourceActor(spells), itemTypes: { spell: spells, subclass: [] } });
  const option = identifier => ({ identifier, name: identifier });
  const cantrips = { kind: "cantrips", class: "cleric", count: 2, options: ["guidance", "light", "thaumaturgy"].map(option) };
  assert.deepEqual(recoverSpellbook(cantrips, rec), ["guidance", "light"]);
  const prepared = { kind: "prepared", class: "cleric", count: 2, options: ["bless", "command", "cure-wounds"].map(option) };
  assert.deepEqual(recoverSpellbook(prepared, rec), ["bless", "cure-wounds"]);
  assert.equal(recoverSpellbook({ ...prepared, count: 3 }, rec), undefined);
  assert.equal(recoverSpellbook({ ...prepared, count: 1 }, rec), undefined);
  assert.equal(recoverSpellbook({ ...prepared, class: "wizard" }, rec), undefined);
});

test("ambiguity: later levels and general-feat preference cannot establish historical order", () => {
  DOCS["C.lucky"] = { type: "feat", name: "Chanceux", system: { identifier: "lucky" } };
  DOCS["C.skilled"] = { type: "feat", name: "Doué", system: { identifier: "skilled" } };
  DOCS["C.sniper"] = { type: "feat", name: "Incantateur d'élite", system: { identifier: "spell-sniper" } };
  const feat = (id, name, identifier, subtype) => item(id, "feat", name, { identifier, type: { value: "feat", subtype } });
  const rec = recordFrom(sourceActor([feat("a", "Chanceux", "lucky", "origin"), feat("b", "Doué", "skilled", "origin"), feat("c", "Incantateur d'élite", "spell-sniper", "general")]));
  const versatile = { type: "ItemChoice", level: 0, count: 1, spell_abilities: [], item: { type: "feat", identifier: "versatile" },
    pool: [{ uuid: "C.lucky", name: "Chanceux" }, { uuid: "C.skilled", name: "Doué" }] };
  assert.equal(recoverDecision(versatile, rec), undefined);
  assert.equal(recoverDecision({ ...versatile, more_later: true }, rec), undefined);
  const asi = { type: "AbilityScoreImprovement", level: 4, fixed: {}, allow_feat: true, item: { type: "class", identifier: "warlock" },
    feats: [{ uuid: "C.skilled", name: "Doué" }, { uuid: "C.sniper", name: "Incantateur d'élite" }] };
  assert.equal(recoverDecision(asi, rec), undefined);
  assert.equal(recoverDecision({ ...asi, feats: [...asi.feats].reverse() }, rec), undefined);
});

test("conflicting historical HP, trait and size choices never pick the first record", () => {
  const rec = recordFrom(sourceActor([
    item("c1", "class", "Fighter", { identifier: "fighter" }, [
      adv("HitPoints", { value: { 2: 5 } }), adv("HitPoints", { value: { 2: 7 } }),
      adv("Trait", { level: 2, configuration: { mode: "default" }, value: { chosen: ["skills:ath"] } }),
      adv("Trait", { level: 2, configuration: { mode: "default" }, value: { chosen: ["skills:prc"] } })
    ]),
    item("s1", "race", "Species", {}, [
      adv("Size", { level: 0, value: { size: "sm" } }), adv("Size", { level: 0, value: { size: "med" } })
    ])
  ]));
  assert.equal(recoverDecision(classStep("fighter", { type: "HitPoints", level: 2, faces: 10 }), rec, { hp: "avg" }), undefined);
  assert.equal(recoverDecision(classStep("fighter", { type: "Trait", level: 2, mode: "default",
    choices: [{ count: 1, options: [{ key: "skills:ath" }, { key: "skills:prc" }] }] }), rec), undefined);
  assert.equal(recoverDecision({ type: "Size", item: { type: "race" }, sizes: ["sm", "med"] }, rec), undefined);
});

test("historical recovery auto-applies only exact source, advancement ID and level; names remain suggestions",async()=>{
  const {recoveryAssessment}=await import("../native-client/recovery.mjs");
  const uuid="Compendium.synthetic.classes.Item.FFFFFFFFFFFFFFFF";
  const native=item("cls","class","Fighter",{identifier:"fighter"},[adv("HitPoints",{id:"hp",level:null,value:{2:6}})]);
  native._stats={compendiumSource:uuid};
  const rec=recordFrom(sourceActor([native]));
  const step={type:"HitPoints",advancement_id:"hp",level:2,faces:10,item:{type:"class",identifier:"fighter",source:uuid}};
  const exact=recoveryAssessment(step,rec);
  assert.deepEqual(exact.value,{2:6});assert.equal(exact.auto,true);assert.equal(exact.history.provenance,"RECORDED");
  const wrong=recoveryAssessment({...step,advancement_id:"other"},rec);
  assert.equal(wrong.auto,false);assert.equal(wrong.history.provenance,"INFERRED");
  assert.equal(recoveryAssessment({...step,level:3},rec),undefined);
  const policy=recoveryAssessment({...step,level:3},rec,{hp:"avg"});
  assert.equal(policy.auto,true);assert.equal(policy.history.scope,"current_hp_policy");
  assert.deepEqual(policy.value,{3:"avg"});
});

test("exact item choice requires matching embedded source and recorded UUID; alias does not qualify",async()=>{
  const {recoveryAssessment}=await import("../native-client/recovery.mjs");
  const cls="Compendium.synthetic.classes.Item.FFFFFFFFFFFFFFFF";
  const exact="Compendium.synthetic.feats.Item.AAAAAAAAAAAAAAAA";
  const other="Compendium.synthetic.feats.Item.BBBBBBBBBBBBBBBB";
  const source=item("class","class","Fighter",{identifier:"fighter"},[adv("ItemChoice",{id:"style",level:null,value:{added:{1:{f:exact}}}})]);
  source._stats={compendiumSource:cls};
  const feat=item("f","feat","Archerie",{identifier:"archery"});feat._stats={compendiumSource:exact};
  const rec=recordFrom(sourceActor([source,feat]));
  const step={type:"ItemChoice",advancement_id:"style",level:1,count:1,spell_abilities:[],item:{type:"class",source:cls,identifier:"fighter"},pool:[{uuid:exact,name:"Archerie"}]};
  assert.deepEqual(recoveryAssessment(step,rec).value,{selected:[exact]});
  assert.equal(recoveryAssessment(step,rec).auto,true);
  const renamed=recoveryAssessment({...step,pool:[{uuid:other,name:"Archerie"}]},rec);
  assert.equal(renamed.auto,false);
  assert.equal(renamed.history.historical_fidelity,"UNPROVEN");
});

test("a sheet-only recovered feat is only a suggested legal reconstruction",async()=>{
  const {recoveryAssessment}=await import("../native-client/recovery.mjs");
  const step=classStep("fighter",{type:"AbilityScoreImprovement",level:8,allow_feat:true,feats:[{uuid:"C.tough",name:"Robuste"}]});
  const featRecord=recordFrom(sourceActor([item("feat","feat","Robuste",{identifier:"tough",type:{value:"feat"}})]));
  const result=recoveryAssessment(step,featRecord);
  assert.equal(result.auto,false);assert.equal(result.history.provenance,"INFERRED");
  assert.deepEqual(result.value,{type:"feat",uuid:"C.tough"});
});
