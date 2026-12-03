import assert from "node:assert/strict";
import { test } from "node:test";
import { rollFormula, toRollFormula, useItem } from "../src/dnd5e.mjs";
import { resolveImportEntry } from "../src/edition.mjs";
import { currentLocale, message } from "../src/i18n.mjs";

test("dice arithmetic respects precedence, unary signs, and division rounding", () => {
  assert.equal(rollFormula("2+3*4").total, 14);
  assert.equal(rollFormula(toRollFormula("(2+3)*4")).total, 20);
  assert.equal(rollFormula("2*-3").total, -6);
  assert.equal(rollFormula("9/2").total, 4);
  assert.equal(rollFormula("2+8/2").total, 6);
  assert.equal(rollFormula("2d1+3*2").total, 8);
  const english = currentLocale() === "en";
  assert.throws(() => rollFormula("3/0"), { message: english ? "Division by zero in dice formula" : "Division par zéro dans la formule de dés" });
  assert.throws(() => rollFormula("3*"), { message: english ? "Incomplete dice formula: 3*" : "Formule incomplète : 3*" });
});

test("dice division preserves actual rolls instead of reducing the number of dice", () => {
  assert.equal(toRollFormula("2d1/2"), "2d1/2");
  assert.equal(toRollFormula("3d1/2"), "3d1/2");
  assert.equal(rollFormula(toRollFormula("2d1/2")).total, 1);
  assert.equal(rollFormula(toRollFormula("3d1/2")).total, 1);
});

test("simple floor wrappers preserve dice and numeric functions handle division", () => {
  assert.equal(toRollFormula("floor(2d1/2)"), "2d1/2");
  assert.equal(toRollFormula("floor(3d1/2)+1"), "3d1/2+1");
  assert.equal(rollFormula(toRollFormula("floor(3d1/2)+1")).total, 2);
  assert.equal(toRollFormula("ceil(3/2)"), "2");
  assert.equal(toRollFormula("max(1,ceil(3/2))"), "2");
  // This rewrite would be unsafe: (floor(dice / 2) * 3) differs from floor(dice / 2 * 3).
  assert.equal(toRollFormula("floor(2d1/2*3)"), "floor(2d1/2*3)");
});

test("spell DC formula variables resolve to the actual save DC, not the slot level", () => {
  const abilities = Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"]
    .map(k => [k, { value: k === "int" ? 16 : 10 }]));
  const actor = { type: "character", effects: [], items: [],
    system: { abilities, attributes: { spellcasting: "int" } } };
  const spell = { name: "Formula Probe", type: "spell", system: { level: 0,
    activities: { aaaaaaaaaaaaaaaa: { _id: "aaaaaaaaaaaaaaaa", type: "damage", damage: {
      parts: [{ custom: { enabled: true, formula: "@attributes.spell.dc" }, types: ["force"] }]
    } } } } };
  const result = useItem(actor, spell, { consume: false });
  assert.equal(result.damage?.[0]?.total, 13); // 8 + proficiency 2 + INT modifier 3
});

const OLD_ID = "bbbbbbbbbbbbbbbb";
const NEW_ID = "cccccccccccccccc";
const packs = [{ id: "dnd5e.spells", type: "Item" }, { id: "dnd5e.spells24", type: "Item" }];
const documents = {
  "dnd5e.spells": [{ _id: OLD_ID, name: "Fire Bolt", type: "spell", system: { source: { rules: "2014" } } }],
  "dnd5e.spells24": [{ _id: NEW_ID, name: "Fire Bolt", type: "spell", system: { source: { rules: "2024" } } }]
};
const fakeSession = { async doc(action, type, options) {
  assert.equal(action, "get");
  return documents[options.pack].filter(item => item._id === options.query._id);
} };
const indexOf = async pack => documents[pack.id];

test("rules 2024 resolves the corresponding entry by name when item IDs differ", async () => {
  const result = await resolveImportEntry(fakeSession, packs, {
    pack: "dnd5e.spells", id: OLD_ID, rules: "2024", item_type: "spell"
  }, indexOf);
  assert.equal(result.pack.id, "dnd5e.spells24");
  assert.equal(result.id, NEW_ID);
  assert.equal(result.source.system.source.rules, "2024");
});

test("rules 2014 never imports a 2024 item just because the ID was supplied", async () => {
  const result = await resolveImportEntry(fakeSession, packs, {
    pack: "dnd5e.spells24", id: NEW_ID, rules: "2014", item_type: "spell"
  }, indexOf);
  assert.equal(result.pack.id, "dnd5e.spells");
  assert.equal(result.id, OLD_ID);
});

test("edition selection fails closed when the requested pack or rule-specific item is absent", async () => {
  await assert.rejects(resolveImportEntry(fakeSession, packs.slice(0, 1), {
    pack: "dnd5e.spells", name: "Fire Bolt", rules: "2024"
  }, indexOf), new RegExp(message("Cannot verify rules 2024", "Impossible de vérifier les règles 2024")));
  const missing = await resolveImportEntry(fakeSession, packs, {
    pack: "dnd5e.spells", name: "Fire Bolt", rules: "2024", item_type: "2024"
  }, indexOf);
  assert.equal(missing.missing, "Fire Bolt");
});

test("custom compendiums with explicit 2024 metadata work without a separate *24 pack", async () => {
  const customPack = [{ id: "world.spells", type: "Item" }];
  const doc = { _id: NEW_ID, name: "Fire Bolt", type: "spell", system: { source: { rules: "2024" } } };
  const session = { async doc() { return [doc]; } };
  const result = await resolveImportEntry(session, customPack, {
    pack: "world.spells", name: "Fire Bolt", rules: "2024", item_type: "spell"
  }, async () => [doc]);
  assert.equal(result.id, NEW_ID);
  assert.equal(result.pack.id, "world.spells");
});

test("2024 import prefers a maintained correction with an exact replacement UUID, even with a different ID", async () => {
  const world = { id: "world.classes-and-sous-classes", type: "Item" };
  const corrections = { id: "correctifs-dnd5e-2024.classes-et-sous-classes", type: "Item",
    packageName: "correctifs-dnd5e-2024" };
  const original = { _id: OLD_ID, name: "Bladesinger", type: "subclass",
    system: { source: { rules: "2024" } } };
  const fixed = { _id: NEW_ID, name: "Chantelame", type: "subclass",
    system: { source: { rules: "2024" } },
    flags: { vecna: { custom: { remplace: `Compendium.${world.id}.Item.${OLD_ID}`, maintenu: "à la main", version: 1 } } } };
  let candidates = [fixed];
  const session = { async doc(action, type, options) {
    return options.pack === world.id ? [original] : candidates;
  } };
  const args = { pack: world.id, id: OLD_ID, rules: "2024" };
  const result = await resolveImportEntry(session, [world, corrections], args, async () => []);
  assert.equal(result.pack.id, corrections.id);
  assert.equal(result.id, NEW_ID);
  assert.equal(result.replaces, `Compendium.${world.id}.Item.${OLD_ID}`);
  assert.equal((await resolveImportEntry(session, [world, corrections], { pack: world.id, id: OLD_ID }, async () => [])).id, OLD_ID);
  candidates = [{ ...fixed, flags: {} }];
  assert.equal((await resolveImportEntry(session, [world, corrections], args, async () => [])).id, OLD_ID);
  candidates = [fixed, { ...fixed, _id: "dddddddddddddddd" }];
  await assert.rejects(resolveImportEntry(session, [world, corrections], args, async () => []), /Ambiguous maintained/);
  candidates = [{ ...fixed, system: { source: { rules: "2014" } } }];
  await assert.rejects(resolveImportEntry(session, [world, corrections], args, async () => []), /Invalid maintained/);
});

test("new 2024 subclass selection retains the corrected source UUID and rejects incompatible class", async () => {
  const { resolveSubclassChoice2024 } = await import("../src/advancement.mjs");
  const world = { id: "world.classes-and-sous-classes", type: "Item" };
  const corrected = { id: "correctifs-dnd5e-2024.classes-et-sous-classes", type: "Item" };
  const uuid = `Compendium.${world.id}.Item.${OLD_ID}`;
  const target = `Compendium.${corrected.id}.Item.${NEW_ID}`;
  const original = { _id: OLD_ID, __pack: world.id, type: "subclass", system: { identifier: "bladesinger", classIdentifier: "wizard", source: { rules: "2024", book: "FRHoF" } } };
  const fixed = { _id: NEW_ID, __pack: corrected.id, type: "subclass", system: { identifier: "bladesinger-2024", classIdentifier: "wizard", source: { rules: "2024", book: "FRHoF" } },
    flags: { vecna: { custom: { remplace: uuid, maintenu: "à la main", version: 1 } } } };
  const fs = { async worldData() { return { packs: [world, corrected] }; }, async doc() { return [fixed]; } };
  const load = async (_, value) => value === uuid ? original : fixed;
  const selected = await resolveSubclassChoice2024(fs, uuid, { load });
  assert.equal(selected.uuid, target);
  assert.equal(selected.replaces, uuid);
  fixed.system.classIdentifier = "fighter";
  await assert.rejects(resolveSubclassChoice2024(fs, uuid, { load }), /Invalid maintained/);
});

test("compendium search exposes exact UUIDs and distinguishes unknown from 2014 editions", async () => {
  const {searchCompendium}=await import("../src/compendium-search.mjs");
  const pack={id:"world.mixed24",type:"Item"};
  const row=(id,rules)=>({_id:id,name:"Shield",name_fr:"Bouclier",type:"spell",system:{level:1,source:rules?{rules}:{}}});
  const docs=[row("old","2014"),row("new","2024"),row("unknown")];
  const options={catalog:async()=>[pack],indexOf:async()=>docs};
  const r=await searchCompendium({}, {query:"Bouclier",item_type:"spell",level:1},options);
  assert.equal(r.total,3);
  assert.deepEqual(r.resultats.map(x=>x.rules),["2024","2014","unknown"]);
  assert.equal(r.resultats[0].uuid,"Compendium.world.mixed24.Item.new");
  const noOld=await searchCompendium({}, {query:"Shield"},{...options,indexOf:async()=>[docs[1],docs[2]]});
  assert.equal(noOld.note,undefined);
});

test("strict compendium edition search rechecks exact documents, not pack suffix or cached index", async () => {
  const {searchCompendium}=await import("../src/compendium-search.mjs");
  const pack={id:"world.mixed24",type:"Item"};
  const row=(id,rules)=>({_id:id,name:"Shield",type:"spell",system:{level:1,source:rules?{rules}:{}}});
  const index=[row("stale","2024"),row("verified"),row("hidden","2024"),row("unknown")];
  const live=[row("stale","2014"),row("verified","2024"),row("unknown")];
  const calls=[];
  const fs={async doc(action,type,opts){calls.push([action,type,opts]);return live;}};
  const options={catalog:async()=>[pack],indexOf:async()=>index};
  const r=await searchCompendium(fs,{query:"Shield",rules:"2024"},options);
  assert.deepEqual(r.resultats.map(x=>[x._id,x.rules]),[["verified","2024"]]);
  assert.equal(calls.length,4);
  assert.ok(calls.every(([action,type,opts])=>action==="get"&&type==="Item"&&opts.pack===pack.id&&opts.query._id));
  await assert.rejects(searchCompendium(fs,{query:"Shield",rules:"2025"},options),/2014 or 2024/);
  await assert.rejects(searchCompendium(fs,{query:" ",rules:"2024"},options),/nonempty/);
});
