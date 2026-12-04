import assert from "node:assert/strict";
import { test } from "node:test";
import { planActorMigration2024 } from "../src/actor-migration-2024.mjs";

const id = value => (value + "0".repeat(16)).slice(0, 16);
const uuid = (pack, value) => `Compendium.${pack}.Item.${id(value)}`;
const embedded = (type, identifier, opts = {}) => ({
  _id: id(`owned-${type}-${identifier}`), name: opts.name || identifier, type,
  system: { identifier, source: { rules: opts.rules || "2024" },
    ...(type === "class" ? { levels: opts.level ?? 4 } : {}),
    ...(type === "subclass" ? { classIdentifier: opts.classIdentifier || "wizard" } : {}) },
  ...(opts.source ? { _stats: { compendiumSource: opts.source } } : {}),
  ...(opts.plutonium ? { flags: { plutonium: { source: opts.plutonium } } } : {})
});

const packs = {
  "dnd5e.classes24": [
    embedded("class", "wizard", { name: "Wizard" }),
    embedded("class", "rogue", { name: "Rogue" }),
    embedded("class", "cleric", { name: "Cleric" }),
    embedded("class", "fighter", { name: "Fighter" }),
    embedded("subclass", "evoker", { name: "Evoker", classIdentifier: "wizard" }),
    embedded("subclass", "thief", { name: "Thief", classIdentifier: "rogue" }),
    embedded("subclass", "life", { name: "Life Domain", classIdentifier: "cleric" })
  ],
  "dnd5e.origins24": [
    embedded("race", "elf", { name: "Elf" }),
    embedded("race", "orc", { name: "Orc" }),
    embedded("race", "tiefling", { name: "Tiefling" }),
    embedded("background", "criminal", { name: "Criminal" }),
    embedded("background", "sage", { name: "Sage" })
  ],
  "world.classes-and-sous-classes": [
    embedded("subclass", "bladesinger", { name: "Bladesinger", classIdentifier: "wizard", plutonium: "XPHB" }),
    embedded("subclass", "swashbuckler", { name: "Swashbuckler", classIdentifier: "rogue", plutonium: "PHB" })
  ],
  "world.historiques": [embedded("background", "noble", { name: "Noble", plutonium: "XPHB" })],
  "world.especes": [embedded("race", "half-orc", { name: "Half-Orc", rules: "2014", plutonium: "PHB" })]
};
for (const [pack, rows] of Object.entries(packs)) for (const [index, item] of rows.entries())
  item._id = id(`${pack.startsWith("dnd5e") ? "official" : "world"}${index}${item.system.identifier}`);

function fixture(override = {}) {
  const writes = [];
  let docs = structuredClone(packs);
  const session = {
    async worldData() { return { packs: Object.keys(docs).map(pack => ({ id: pack,
      packageName: pack.split(".")[0], type: "Item" })) }; },
    async doc(action, type, opts) {
      if (action !== "get" || type !== "Item" || !opts.index) {
        writes.push({ action, type, opts });
        throw new Error("This read-only planner attempted a non-index operation.");
      }
      return structuredClone(docs[opts.pack] || []);
    }
  };
  const wizard = embedded("class", "wizard", { level: 12, plutonium: "XPHB" });
  const sub = embedded("subclass", "bladesinger", { classIdentifier: "wizard", plutonium: "XPHB" });
  const elf = embedded("race", "elf", { source: uuid("dnd5e.origins24", "official0elf") });
  const criminal = embedded("background", "criminal", { source: uuid("dnd5e.origins24", "official3criminal") });
  const actor = { _id: id("actorWizard"), name: "Foutrelion", type: "character",
    items: [wizard, sub, elf, criminal, { _id: id("spell"), type: "spell" },
      { _id: id("sword"), type: "weapon" }, { _id: id("feat"), type: "feat" }] };
  return { session, actor: { ...actor, ...override }, writes,
    setPacks(next) { docs = structuredClone(next); } };
}

test("2024 mixed provenance proposes a class but never pretends that the old item is verified", async () => {
  const f = fixture();
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.equal(plan.lecture_seule, true);
  assert.equal(plan.simulation, true);
  assert.equal(plan.pret_pour_creation, false);
  assert.equal(plan.source.niveau_total, 12);
  assert.equal(plan.classes[0].statut, "conversion_proposee");
  assert.equal(plan.classes[0].source_2024_proposee.identifiant, "wizard");
  assert.equal(plan.classes[0].provenance_enregistree, null);
  assert.equal(plan.sous_classes[0].statut, "conversion_proposee");
  assert.equal(plan.sous_classes[0].source_2024_proposee.provenance, "book_import");
  assert.equal(plan.especes[0].statut, "source_2024_deja_verifiee");
  assert.equal(plan.historiques[0].statut, "source_2024_deja_verifiee");
  assert.ok(!plan.decisions_requises.some(d => d.cle === "sous_classe:wizard"));
  assert.ok(plan.decisions_requises.some(d => d.code === "sorts_2024"));
  assert.ok(plan.decisions_requises.some(d => d.code === "inventaire"));
  assert.deepEqual(f.writes, []);
});

test("all three legacy multiclass entries are included; 2014 rules are expected conversion differences", async () => {
  const f = fixture({ items: [
    embedded("class", "rogue", { level: 7, rules: "2014" }),
    embedded("class", "cleric", { level: 2, rules: "2014" }),
    embedded("class", "fighter", { level: 3, rules: "2014" }),
    embedded("subclass", "swashbuckler", { classIdentifier: "rogue", rules: "2014" }),
    embedded("race", "half-orc", { rules: "2014" }),
    embedded("background", "noble", { rules: "2014" })
  ] });
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.equal(plan.source.multiclassage, true);
  assert.equal(plan.source.niveau_total, 12);
  assert.equal(plan.classes.length, 3);
  assert.deepEqual(plan.classes.map(c => c.niveau), [7, 2, 3]);
  assert.ok(plan.classes.every(c => c.changement_edition_attendu));
  assert.ok(plan.classes.every(c => c.statut === "conversion_proposee"));
  assert.equal(plan.especes[0].statut, "choix_source_requis");
  assert.equal(plan.historiques[0].statut, "conversion_proposee");
  assert.ok(plan.decisions_requises.some(d => d.cle === "espece" &&
    d.options_officielles.some(o => o.identifiant === "orc")));
  assert.equal(plan.historiques[0].source_2024_proposee.identifiant,"noble");
  assert.deepEqual(f.writes, []);
});

test("wrong pack sharing an item ID never certifies historic provenance", async () => {
  const f = fixture();
  const sameIdWrongPack = f.actor.items.find(x => x.type === "race")._stats.compendiumSource
    .replace("dnd5e.origins24", "world.especes");
  f.actor.items.find(x => x.type === "race")._stats.compendiumSource = sameIdWrongPack;
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.equal(plan.especes[0].statut, "conversion_proposee");
  assert.equal(plan.especes[0].source_2024_proposee.uuid.includes("dnd5e.origins24"), true);
  assert.deepEqual(f.writes, []);
});

test("missing official packs fail closed without losing the world source hint", async () => {
  const f = fixture();
  const onlyWorld = Object.fromEntries(Object.entries(packs).filter(([pack]) => pack.startsWith("world.")));
  f.setPacks(onlyWorld);
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.equal(plan.sources_officielles_installees.length, 0);
  assert.equal(plan.classes[0].statut, "choix_source_requis");
  assert.ok(plan.diagnostics.some(x => x.code === "source_officielle_absente" && x.type === "class"));
  assert.equal(plan.sous_classes[0].source_2024_proposee.provenance, "book_import");
  assert.deepEqual(f.writes, []);
});

test("unreadable official pack index fails closed and never substitutes another pack", async () => {
  const f = fixture();
  const original = f.session.doc.bind(f.session);
  f.session.doc = async (action, type, opts) => {
    if (opts.pack === "dnd5e.classes24") throw new Error("Access denied");
    return original(action, type, opts);
  };
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.ok(plan.diagnostics.some(x => x.code === "compendium_inaccessible" && x.pack === "dnd5e.classes24"));
  assert.equal(plan.classes[0].statut, "choix_source_requis");
  assert.equal(plan.sous_classes[0].statut, "conversion_proposee");
  assert.equal(plan.sous_classes[0].source_2024_proposee.provenance, "book_import");
  assert.deepEqual(f.writes, []);
});

test("an official-looking pack ID with nonofficial package metadata grants no source evidence", async () => {
  const f = fixture();
  const originalWorld = f.session.worldData.bind(f.session);
  f.session.worldData = async () => ({ packs: (await originalWorld()).packs.map(p => ({
    ...p, packageName: p.id === "dnd5e.classes24" ? "world" : p.packageName
  })) });
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.equal(plan.classes[0].statut, "choix_source_requis");
  assert.ok(!plan.sources_officielles_installees.includes("dnd5e.classes24"));
  assert.deepEqual(f.writes, []);
});

test("ambiguous official editions require a source choice, never arbitrary pack preference", async () => {
  const f = fixture();
  const docs = structuredClone(packs);
  docs["dnd-players-handbook.classes"] = [{
    ...docs["dnd5e.classes24"][0], _id: id("premiumWizard2024")
  }];
  f.setPacks(docs);
  const originalWorld = f.session.worldData.bind(f.session);
  f.session.worldData = async () => ({ packs: (await originalWorld()).packs.map(p => ({
    ...p, packageName: p.id.startsWith("dnd-players-handbook.") ? "dnd-players-handbook" : p.packageName
  })) });
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.equal(plan.classes[0].statut, "choix_source_requis");
  assert.equal(plan.classes[0].correspondances_officielles.length, 2);
  assert.ok(plan.decisions_requises.some(d => d.cle === `classe:${f.actor.items[0]._id}` &&
    d.options_officielles.filter(o => o.identifiant === "wizard").length === 2));
  assert.deepEqual(f.writes, []);
});

test("invalid total, duplicate class IDs and non-character actors stop before reading the world", async () => {
  const f = fixture();
  await assert.rejects(planActorMigration2024(f.session, { ...f.actor, type: "npc" }), /character/);
  await assert.rejects(planActorMigration2024(f.session, {
    ...f.actor, items: [embedded("class", "wizard", { level: 21 })]
  }), /1–20/);
  await assert.rejects(planActorMigration2024(f.session, {
    ...f.actor, items: [embedded("class", "wizard"), embedded("class", "wizard")]
  }), /distinct/);
  assert.deepEqual(f.writes, []);
});

test("a source with 2014 rules is excluded even when its identifier is identical", async () => {
  const f = fixture();
  const modified = structuredClone(packs);
  modified["dnd5e.classes24"][0].system.source.rules = "2014";
  f.setPacks(modified);
  const plan = await planActorMigration2024(f.session, f.actor);
  assert.equal(plan.classes[0].statut, "choix_source_requis");
  assert.ok(!plan.sources_officielles_disponibles.classes.some(c => c.identifiant === "wizard"));
  assert.deepEqual(f.writes, []);
});

import { planCertificationRecipe,protectCertificationTarget,certificationFacts,reviewExpected,DOMAINS,replayCertificationRecipe } from "../src/character-certification.mjs";
const certId = s => (s+"0".repeat(16)).slice(0,16);
const certUuid=(pack,s)=>"Compendium."+pack+".Item."+certId(s);
const certClass=certUuid("dnd5e.classes24","fighter"),certOther=certUuid("dnd5e.classes24","cleric");
const certRecipe=()=>({source_id:certId("original"),name:"[MCP TEST] certification",build:{
  class_source:certClass,species_source:certUuid("dnd5e.origins24","human"),
  background_source:certUuid("dnd5e.origins24","sage"),level:3,
  abilities:{str:14,dex:12,con:12,int:10,wis:14,cha:10},choices:{},spells:"none",hp:"avg"},
  levels:[{class_source:certOther,level:1,choices:{},spells:"none",hp:"avg"},
    {class_source:certClass,level:4,choices:{},spells:"none",hp:"avg"}],
  equipment:[],completion_choices:{},decisions:[]});
test("certification recipe requires chronological explicit multiclass levels",()=>{
  const r=certRecipe();
  assert.equal(planCertificationRecipe(r).total,5);
  assert.throws(()=>planCertificationRecipe({...r,levels:[{...r.levels[0],level:2}]}),/exactly one/);
  assert.throws(()=>planCertificationRecipe({...r,build:{...r.build,spells:"all"}}),/Explicit/);
  assert.throws(()=>planCertificationRecipe({...r,levels:undefined}),/chronological/);
});
test("certification guard refuses original, other actors, compendiums and second creation",async()=>{
  const r=certRecipe(),target=certId("newtarget"),writes=[];
  const fs={async doc(action,type,op){writes.push([action,type,op]);return action==="create"?[{_id:target,name:r.name}]:[];}};
  const guard=protectCertificationTarget(fs,r.name);
  await assert.rejects(fs.doc("update","Actor",{updates:[{_id:r.source_id}]}),/denied/);
  await fs.doc("create","Actor",{data:[{name:r.name,type:"character"}]});
  await assert.rejects(fs.doc("create","Actor",{data:[{name:r.name,type:"character"}]}),/denied/);
  await assert.rejects(fs.doc("update","Actor",{updates:[{_id:r.source_id}]}),/denied/);
  await assert.rejects(fs.doc("create","Item",{pack:"world.items",parentUuid:"Actor."+target,data:[{}]}),/denied/);
  await fs.doc("update","Actor",{updates:[{_id:target}]});
  assert.equal(guard.target,target);
  assert.equal(writes.length,2);
  guard.restore();
});
test("certification refuses production even if a recipe is supplied",async()=>{
  await assert.rejects(replayCertificationRecipe({world:{id:"vecna",title:"Vecna",coreVersion:"14.371",system:"dnd5e"},user:{role:4}},certRecipe(),{
    env:{FOUNDRY_TEST_WORLD_ID:"vecna",FOUNDRY_TEST_WORLD_TITLE:"Vecna",FOUNDRY_TEST_WRITE:"yes",FOUNDRY_TEST_CONFIRM_WORLD_ID:"vecna"},
    call:()=>{throw Error("must not call");}
  }),/Disposable world title/);
});
test("expected facts must cover every domain; a changed mechanical field cannot pass",()=>{
  const actor={_id:certId("actor"),type:"character",name:"Synthetic",items:[],system:{abilities:{str:{value:10}},attributes:{hp:{max:8,value:8}},skills:{},traits:{},spells:{},details:{}}};
  const expected=certificationFacts(actor);
  const review={reviewer:"synthetic reviewer",independent:true,evidence:Object.fromEntries(DOMAINS.map(k=>[k,[{source:"synthetic fixture",page:1,reason:"test"}]]))};
  assert.equal(reviewExpected(actor,expected,review).match,true);
  const changed=structuredClone(actor);changed.system.abilities.str.value=12;
  assert.ok(reviewExpected(changed,expected,review).differences.includes("abilities"));
  assert.throws(()=>reviewExpected(actor,{},review),/every certification domain/);
  assert.throws(()=>reviewExpected(actor,expected,{...review,independent:false}),/reviewer/);
  assert.equal(reviewExpected(actor,expected,review).universal_legality_certified,false);
});

test("certification recipe accepts exact imported class UUID syntax; replay separately verifies provenance",()=>{
  const r=certRecipe();
  r.build.class_source=certUuid("world.importedclasses","fighter");
  r.levels[1].class_source=r.build.class_source;
  assert.equal(planCertificationRecipe(r).total,5);
});

import {chronologicalMigrationPlan} from "../src/migration-chronology.mjs";
test("chronological migration never invents historical interleaving and emits level-by-level previews only for explicit order",async()=>{
  const fighter=embedded("class","fighter",{level:3}),wizard=embedded("class","wizard",{level:2});
  fighter.flags={plutonium:{isPrimaryClass:true}};
  wizard.flags={plutonium:{isPrimaryClass:true}};
  const f=fixture({items:[fighter,wizard,...fixture().actor.items.filter(i=>["race","background"].includes(i.type))],
    system:{details:{originalClass:fighter._id}}});
  const p=await planActorMigration2024(f.session,f.actor);
  assert.equal(p.plan_chronologique.ordre_historique_connu,false);
  assert.deepEqual(p.plan_chronologique.ordre_propose,["fighter","fighter","fighter","wizard","wizard"]);
  assert.deepEqual(p.plan_chronologique.etapes,[]);
  assert.ok(p.plan_chronologique.decisions_requises.some(d=>d.code==="conflicting_primary_flags"));
  const order=["fighter","wizard","fighter","wizard","fighter"];
  const q=await planActorMigration2024(f.session,f.actor,{class_order:order,abilities:{str:14,dex:12,con:12,int:14,wis:10,cha:10},target_name:"Separate build"});
  assert.equal(q.plan_chronologique.etapes.length,5);
  assert.deepEqual(q.plan_chronologique.etapes.map(s=>s.niveau_classe),[1,1,2,2,3]);
  assert.ok(q.plan_chronologique.etapes.every(s=>s.arguments.apply===false));
  assert.equal(q.plan_chronologique.etapes[0].outil,"build_actor");
  assert.ok(q.plan_chronologique.etapes[1].arguments.class_source);
  assert.equal(q.plan_chronologique.etapes[2].resoudre_item_sur_nouvel_acteur.identifier,"fighter");
  assert.equal(q.plan_chronologique.etapes[2].arguments.item,undefined);
  assert.equal(q.plan_chronologique.pret_pour_creation,false);
  await assert.rejects(planActorMigration2024(f.session,f.actor,{class_order:["fighter","fighter","wizard","wizard","wizard"]}),/preserve/);
  assert.deepEqual(f.writes,[]);
});
test("certification can build the first character level then independently replay every subsequent level",()=>{
  const r=certRecipe();
  r.build.level=1;
  r.levels=[{class_source:certClass,level:2,choices:{},spells:"none",hp:"avg"},{class_source:certClass,level:3,choices:{},spells:"none",hp:"avg"}];
  assert.equal(planCertificationRecipe(r).total,3);
});
