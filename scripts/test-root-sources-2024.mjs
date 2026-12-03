import assert from "node:assert/strict";
import {test} from "node:test";
import {discoverRootSources2024,loadRoot2024} from "../src/root-sources-2024.mjs";
import {plan} from "../src/advancement.mjs";
const id=s=>(s+"0000000000000000").slice(0,16);
const uuid=(p,n)=>"Compendium."+p+".Item."+id(n);
const sub=(name,parent,book,rules="2024")=>({_id:id(name),name,type:"subclass",system:{identifier:name,classIdentifier:parent,source:{rules,book},advancement:[]}});
function fixture(){
  const packs={"dnd5e.classes24":[sub("life","cleric","")],
    "world.subs":[sub("light","cleric","PHB 2024"),sub("old","cleric","PHB 2024","2014"),sub("unknown","cleric",""),sub("blade","wizard","FRHoF")],
    "plutonium.extra":[sub("light","cleric","PHB 2024"),sub("other","paladin","PHB 2024")]};
  const fs={async worldData(){return {packs:Object.keys(packs).map(id=>({id,type:"Item",packageName:id.split(".")[0]}))};},
    async doc(action,type,o){assert.equal(action,"get");return structuredClone((packs[o.pack]||[]).filter(x=>!o.query?._id||x._id===o.query._id));}};
  const load=async(_,u)=>{const [,p,n]=/^Compendium\.(.+)\.Item\.(.+)$/.exec(u);return {...structuredClone(packs[p]?.find(x=>x._id===n)),__pack:p};};
  return {fs,packs,load};
}
test("subclass catalogue includes exact publisher and 2024 book imports across installed packs",async()=>{
  const {fs}=fixture();const c=await discoverRootSources2024(fs,{type:"subclass",parent:"cleric"});
  assert.deepEqual(c.rows.map(x=>x.__pack+":"+x.name),["dnd5e.classes24:life","plutonium.extra:light","world.subs:light"]);
  assert.deepEqual(c.rejected.map(x=>x.name).sort(),["old","unknown"]);
});
test("explicit selection rejects wrong class, old edition, unknown book and cross-pack fallback",async()=>{
  const {fs,load}=fixture();
  const opts={type:"subclass",parent:"cleric",load};
  assert.equal((await loadRoot2024(fs,uuid("world.subs","light"),opts)).evidence.kind,"book_import");
  await assert.rejects(loadRoot2024(fs,uuid("world.subs","blade"),opts),/selected class/);
  await assert.rejects(loadRoot2024(fs,uuid("world.subs","old"),opts),/2024/);
  await assert.rejects(loadRoot2024(fs,uuid("world.subs","unknown"),opts),/identified/);
  await assert.rejects(loadRoot2024(fs,uuid("world.subs","light"),{...opts,load:async()=>load(fs,uuid("plutonium.extra","light"))}),/cross-pack/);
});
test("2024 advancement offers every eligible source, not a single hardcoded SRD choice",async()=>{
  const {fs}=fixture();
  const cls={_id:id("cleric"),name:"Cleric",type:"class",system:{identifier:"cleric",source:{rules:"2024"},advancement:[{_id:id("subchoice"),type:"Subclass",level:3,configuration:{},value:{}}]}};
  const actor={type:"character",system:{},items:[]};
  const p=await plan(fs,actor,cls,{fromLevel:3,toLevel:3,isFirstClass:true,skipStartingEquipment:true});
  assert.equal(p.pending.length,1);
  assert.equal(p.pending[0].sources_2024.length,3);
  assert.ok(p.pending[0].options.some(x=>x.includes(uuid("world.subs","light"))));
  assert.ok(p.pending[0].options.some(x=>x.includes(uuid("plutonium.extra","light"))));
});

test("maintained source requires a linked, accessible 2024 book original",async()=>{
  const {fs,packs,load}=fixture();
  const original=uuid("world.subs","blade");
  const correction={...sub("blade2024","wizard","FRHoF"),flags:{vecna:{custom:{remplace:original,maintenu:"manual",version:1}}}};
  packs["correctifs-dnd5e-2024.classes"]=[correction];
  const chosen=uuid("correctifs-dnd5e-2024.classes","blade2024");
  assert.equal((await loadRoot2024(fs,chosen,{type:"subclass",parent:"wizard",load})).evidence.kind,"maintained");
  packs["world.subs"].find(x=>x.name==="blade").system.source.book="";
  await assert.rejects(loadRoot2024(fs,chosen,{type:"subclass",parent:"wizard",load}),/identified/);
});

test("missing mandatory nested subclass grant keeps strict advancement preflight unready",async()=>{
  const {fs,packs}=fixture();
  const light=packs["world.subs"].find(x=>x.name==="light");
  light.system.advancement=[{_id:id("requiredGrant"),type:"ItemGrant",level:3,configuration:{items:[{uuid:uuid("world.subs","missingFeat")}]},value:{}}];
  const cls={_id:id("cleric"),name:"Cleric",type:"class",system:{identifier:"cleric",source:{rules:"2024"},advancement:[{_id:id("subchoice"),type:"Subclass",level:3,configuration:{},value:{}}]}};
  const p=await plan(fs,{type:"character",system:{},items:[]},cls,{fromLevel:3,toLevel:3,isFirstClass:true,skipStartingEquipment:true,preferMaintained2024:true,
    choices:{[id("subchoice")+"@3"]:uuid("world.subs","light")}});
  assert.ok(p.pending.some(x=>x.type==="MissingRequiredGrant"&&x.source===uuid("world.subs","missingFeat")));
});

test("an incomplete Plutonium subclass cannot become a successful new choice merely because its book is identified",async()=>{
  const {fs,packs}=fixture();
  const light=packs["world.subs"].find(x=>x.name==="light");
  light.flags={plutonium:{source:"XPHB"}};
  const {resolveSubclassChoice2024}=await import("../src/advancement.mjs");
  const load=async()=>({...structuredClone(light),__pack:"world.subs"});
  await assert.rejects(resolveSubclassChoice2024(fs,uuid("world.subs","light"),{parent:"cleric",load}),/Incomplete 2024 subclass/);
});
