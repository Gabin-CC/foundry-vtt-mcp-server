// Native option resolution: replaced entries and duplicate copies are resolved from data, and reported.
import test from "node:test";
import assert from "node:assert/strict";
import { preferredEntries } from "../native-client/advancement-driver.mjs";

const sub = (uuid, identifier, extra = {}) => ({ uuid, name: identifier, type: "subclass",
  system: { identifier, classIdentifier: "cleric", source: { rules: "2024" } }, ...extra });
const WORLD_LIGHT = "Compendium.world.classes-and-sous-classes.Item.37wPLT72WYbbSq87";
const FIX_LIGHT = "Compendium.correctifs-dnd5e-2024.classes-et-sous-classes.Item.37wPLT72WYbbSq87";
const SRD_LIFE = "Compendium.dnd5e.classes24.Item.phbclcLifeDomain";
const WORLD_LIFE = "Compendium.world.classes-and-sous-classes.Item.AAAAAAAAAAAAAAAA";

const none = async () => false;

test("a replaced entry is superseded by the correctif that declares it", async () => {
  const { kept, superseded } = await preferredEntries([sub(WORLD_LIGHT, "light-domain"),
    sub(FIX_LIGHT, "light-domain", { flags: { vecna: { custom: { remplace: WORLD_LIGHT } } } })], none);
  assert.deepEqual(kept.map(e => e.uuid), [FIX_LIGHT]);
  assert.equal(superseded[0].uuid, WORLD_LIGHT);
  assert.equal(superseded[0].replaced_by, FIX_LIGHT);
});

test("subclasses: the system's document wins over the world's importer-only copy; distinct documents are kept", async () => {
  const { kept, superseded } = await preferredEntries([sub(SRD_LIFE, "life-domain"), sub(WORLD_LIFE, "life-domain"), sub(WORLD_LIGHT, "light-domain")], none);
  assert.deepEqual(kept.map(e => e.uuid).sort(), [SRD_LIFE, WORLD_LIGHT].sort());
  assert.deepEqual(superseded.map(e => [e.uuid, e.replaced_by]), [[WORLD_LIFE, SRD_LIFE]]);
});

test("feats: the world's (Plutonium) copy wins over the system's SRD copy when neither grants natively", async () => {
  const feat = (uuid) => ({ uuid, name: "Alert", type: "feat", system: { identifier: "alert", source: { rules: "2024" } } });
  const { kept } = await preferredEntries([feat("Compendium.dnd5e.feats24.Item.phbftAlert000000"), feat("Compendium.world.dons.Item.BBBBBBBBBBBBBBBB")], none);
  assert.deepEqual(kept.map(e => e.uuid), ["Compendium.world.dons.Item.BBBBBBBBBBBBBBBB"]);
});

test("same identifier under different rules or classes is not merged", async () => {
  const a = sub(WORLD_LIFE, "life-domain");
  const b = { ...sub(SRD_LIFE, "life-domain"), system: { identifier: "life-domain", classIdentifier: "cleric", source: { rules: "2014" } } };
  assert.equal((await preferredEntries([a, b], none)).kept.length, 2);
});

test("a copy that grants natively wins over an importer-only copy, whatever the source", async () => {
  const feat = (uuid) => ({ uuid, name: "Skilled", type: "feat", system: { identifier: "skilled", source: { rules: "2024" } } });
  const SRD = "Compendium.dnd5e.origins24.Item.phbftSkilled0000", WORLD = "Compendium.world.dons.Item.CCCCCCCCCCCCCCCC";
  const { kept, superseded } = await preferredEntries([feat(WORLD), feat(SRD)], async e => e.uuid === SRD);
  assert.deepEqual(kept.map(e => e.uuid), [SRD]);
  assert.deepEqual(superseded.map(e => [e.uuid, e.replaced_by]), [[WORLD, SRD]]);
});

test("step keys: a document granted twice (repeatable feat) gets numbered keys, stable by order of appearance", async () => {
  const { stepKey } = await import("../native-client/advancement-driver.mjs");
  const step = (itemId, advId = "Mm4MAeZK89zGqmyH", level = 0) => ({ flow: { advancement: { id: advId }, level, item: { id: itemId } } });
  const keys = new Map();
  assert.equal(stepKey(step("first"), keys), "Mm4MAeZK89zGqmyH@0");
  assert.equal(stepKey(step("second"), keys), "Mm4MAeZK89zGqmyH@0#2");
  assert.equal(stepKey(step("first"), keys), "Mm4MAeZK89zGqmyH@0");       // the same flow rendered again
  assert.equal(stepKey(step("other", "AAAAAAAAAAAAAAAA"), keys), "AAAAAAAAAAAAAAAA@0");
  assert.equal(stepKey(step("second")), "Mm4MAeZK89zGqmyH@0");             // without a registry: the plain key
});

test("replacement options and the native two-step application preserve stable source identity", async () => {
  const { replacementOptions, beginReplacement, finishReplacement } = await import("../native-client/advancement-replacements.mjs");
  const items = new Map([["old",{}],["keep",{}]]);
  const adv = { actor:{items}, value:{added:{1:{old:"Compendium.a.Item.x",keep:"Compendium.a.Item.y"}},replaced:{}},
    getCounts:()=>({replacement:!!adv.value.replaced[2],full:!!adv.value.replaced[2]?.replacement}),
    async apply(level,data,options) {
      calls.push({level,data,options});
      if(data.replace) { items.delete(data.replace);adv.value.replaced[2]={original:data.replace,level:1}; }
      else { items.set("new",{});adv.value.added[2]={new:data.selected[0]};adv.value.replaced[2].replacement="new"; }
    }};
  const calls = [], flow={level:2,advancement:adv,retained:{1:{old:items.get("old")}}};
  const sections=[{items:[{id:"old",uuid:"Compendium.a.Item.x",name:"Original"},
    {id:"keep",uuid:"Compendium.a.Item.y",previouslyReplaced:true}]},{isCurrentLevel:true,items:[]}];
  assert.deepEqual(replacementOptions(adv,2,sections),[{level:1,uuid:"Compendium.a.Item.x",name:"Original"}]);
  await assert.rejects(beginReplacement(flow,{level:1,uuid:"missing"}),/missing or ambiguous/);
  assert.equal(calls.length,0);
  await finishReplacement(flow,{level:1,uuid:"Compendium.a.Item.x"},{selected:["Compendium.a.Item.z"]},{});
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0].data,{replace:"old",previousItems:flow.retained});
  assert.deepEqual(calls[1].data,{selected:["Compendium.a.Item.z"]});
  assert.ok(items.has("keep"));assert.ok(!items.has("old"));assert.ok(items.has("new"));
});

test("starting equipment exposes only readable native entries, without rolling or granting anything", async () => {
  const { startingEquipmentOptions } = await import("../native-client/starting-equipment.mjs");
  const user={id:"player"}, allowed={uuid:"Compendium.a.Item.allowed",name:"Sword",testUserPermission:u=>u===user};
  const source={uuid:"Compendium.a.Item.class",name:"Class",type:"class",testUserPermission:()=>true,
    system:{wealth:"100",startingEquipment:[
      {_id:"a",type:"OR",sort:1},{_id:"b",group:"a",type:"linked",key:allowed.uuid,count:2},
      {_id:"c",group:"a",type:"linked",key:"Compendium.private.Item.secret"},
      {_id:"d",group:"a",type:"weapon",key:"sim",requiresProficiency:true}]}};
  const result=await startingEquipmentOptions([source],{user,resolve:async uuid=>uuid===allowed.uuid?allowed:{testUserPermission:()=>false}});
  assert.equal(result.status,"acquisition_unavailable");
  assert.equal(result.sources[0].wealth_formula,"100");
  assert.equal(result.sources[0].entries[1].uuid,allowed.uuid);
  assert.equal(result.sources[0].entries[1].count,2);
  assert.deepEqual(result.sources[0].entries[2],{id:"c",group:"a",sort:undefined,type:"linked",count:null,requires_proficiency:false,unavailable:true});
  assert.equal(result.sources[0].entries[3].requires_proficiency,true);
  assert.ok(!JSON.stringify(result).includes("private.Item.secret"));
  await assert.rejects(startingEquipmentOptions([{...source,testUserPermission:()=>false}],{user}),/unavailable/);
});

test("native pool and dropped choices enforce exact readability, prerequisites and native repeatability",async()=>{
  const {validateNativeItemChoices}=await import("../native-client/advancement-driver.mjs");
  const feat={uuid:"feat",type:"feat",testUserPermission:()=>true,system:{prerequisites:{repeatable:true},assertPrerequisites:()=>true}};
  const spell={uuid:"spell",type:"spell",testUserPermission:()=>true,system:{level:4}};
  const flow={featureLevel:4,_maxSpellSlotLevel:()=>2,advancement:{actor:{},configuration:{restriction:{level:"available"}},_validateItemType:()=>true}};
  const options=[{uuid:"feat"},{uuid:"spell"}], ctx={user:{},resolve:async u=>u==="feat"?feat:spell};
  assert.deepEqual(await validateNativeItemChoices(flow,["feat","feat"],options,ctx),[]);
  feat.system.prerequisites.repeatable=false;
  assert.match((await validateNativeItemChoices(flow,["feat","feat"],options,ctx)).join(),/non-repeatable/);
  assert.match((await validateNativeItemChoices(flow,["spell"],options,ctx)).join(),/spell level/);
  feat.testUserPermission=()=>false;
  assert.match((await validateNativeItemChoices(flow,["feat"],options,ctx)).join(),/unavailable/);
});
