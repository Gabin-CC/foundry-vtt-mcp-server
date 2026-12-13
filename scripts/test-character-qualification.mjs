import test from "node:test";
import assert from "node:assert/strict";
import {syntheticEntry} from "./native-provenance-fixture.mjs";
import {nativeProjection} from "../native-client/native-projection-proof.mjs";
import {template,validateManifest,checkRow,documents,scenarioEvidence,prepared,CLASSES,ABILITIES,SKILLS} from "./character-qualification-core.mjs";
const uuid="Compendium.synthetic.classes.Item.abcdefghijklmnop";
const doc={uuid,type:"class",edition:"2024",identifier:"fighter",levels:1,advancements:[{id:"SSSSSSSSSSSSSSSS",type:"HitPoints",level:1,value:{1:"max"}}]};
const evidence=scenarioEvidence([doc]);
const p={level:1,classes:[{identifier:"fighter",levels:1}]};
const row={key:"fighter-01",class:"fighter",level:1,target_id:"1111111111111111",reference_id:"2222222222222222",
  scenario:evidence,oracle:{actor_id:"2222222222222222",method:"manual-native-ui",prepared:p,...structuredClone(evidence)}};
const ok={actual:p,reference:p,actualDocs:[doc],referenceDocs:[doc],unchanged:true,
  audit:{engine:"native",read_only:true,status:"passed_native_checks",summary:{errors:0,warnings:0,unverified:0},compliance:{status:"NON_VERIFIABLE"}},
  comparison:{engine:"native",identical:true,value_differences:{},content_differences:{}}};
test("260 unique class/level checkpoints and eight private comparisons, fail closed when empty",()=>{
  const m=template();validateManifest(m);assert.equal(CLASSES.length,13);assert.equal(m.checkpoints.length,260);assert.equal(m.comparisons.length,8);
  assert.equal(new Set(m.checkpoints.map(x=>x.key)).size,260);
  for(const x of [...m.checkpoints,...m.comparisons])assert.equal(checkRow(x).status,"BLOCKED");
  m.checkpoints[0]=m.checkpoints[1];assert.throws(()=>validateManifest(m));
});
test("no result, no comparison, same actor, malformed matrix or absent oracle cannot pass",()=>{
  assert.equal(checkRow(row).status,"BLOCKED");
  assert.equal(checkRow(row,{...ok,comparison:null}).status,"BLOCKED");
  assert.equal(checkRow({...row,oracle:null},ok).status,"BLOCKED");
  assert.equal(checkRow(row,{...ok,comparison:{engine:"native",identical:true}}).status,"BLOCKED");
  const m=template();m.checkpoints[0].target_id=m.checkpoints[0].reference_id=row.target_id;assert.throws(()=>validateManifest(m));
});
test("scoped parity only with observed decisions and independent result",()=>{
  assert.equal(checkRow(row,ok).status,"PASS");assert.equal(checkRow(row,ok).rules_status,"NON_VERIFIABLE");
  assert.equal(checkRow(row,{...ok,actual:{...p,level:2}}).status,"FAIL");
  assert.equal(checkRow(row,{...ok,referenceDocs:[{...doc,advancements:[]}]}).status,"FAIL");
  assert.equal(checkRow({...row,scenario:{...evidence,spells:[uuid]}},ok).status,"FAIL");
  assert.equal(checkRow(row,{...ok,comparison:{...ok.comparison,identical:false}}).status,"FAIL");
  assert.equal(checkRow(row,{...ok,audit:{...ok.audit,status:"incomplete"}}).status,"BLOCKED");
  assert.equal(checkRow(row,{...ok,audit:{...ok.audit,compliance:{status:"NON_CONFORME"}}}).status,"FAIL");
  assert.equal(checkRow(row,{...ok,unchanged:false}).status,"BLOCKED");
});
test("historical inference is not historical fidelity; missing historical source blocks",()=>{
  const r={...row,key:"R01",class:undefined,level:undefined,historical_id:"3333333333333333",history:{evidence:[{key:"hp",status:"INFERRED"}]}};
  assert.equal(checkRow(r,ok).status,"BLOCKED");
  const result=checkRow(r,{...ok,historyDocs:[doc]});assert.equal(result.status,"PASS");assert.equal(result.historical_fidelity,"NOT_CERTIFIED");
});
test("typed operator evidence and fresh raw source are required; no legacy catalogue or stale digest pass",()=>{
  const a={type:"character",items:[{_id:"aaaaaaaaaaaaaaaa",type:"class",_stats:{compendiumSource:uuid},
    system:{identifier:"fighter",levels:1,source:{rules:"2024"},advancement:[{_id:"SSSSSSSSSSSSSSSS",type:"HitPoints",level:1,value:{1:"max"}}]}}]};
  const raw={_id:"abcdefghijklmnop",type:"class",system:{source:{rules:"2024",book:"Synthetic other"}}};
  const entry={...syntheticEntry({uuid,type:"class",_source:raw}),exportEffectKeys:[],nativeProjection:nativeProjection(raw,raw,raw,raw)};
  const cat={version:2,revision:"a".repeat(64),profileDigest:"b".repeat(64),entries:[entry],coverage:{sources:{status:"reviewed_complete",uuids:[uuid]}}};
  const sources=new Map([[uuid,raw]]);
  assert.deepEqual(documents(a,cat,sources),[doc]);
  assert.throws(()=>documents(a,{entries:[{uuid,kind:"class",edition:"2024",origin:"official"}]},sources));
  assert.throws(()=>documents(a,{...cat,entries:[]},sources));
  assert.throws(()=>documents(a,cat));
  assert.throws(()=>documents(a,cat,new Map()));
  assert.throws(()=>documents(a,cat,new Map([[uuid,{...raw,name:"changed"}]])),/digest/);
  assert.throws(()=>documents(a,{...cat,coverage:{}},sources),/coverage/);
  assert.throws(()=>documents(a,{...cat,entries:[{...entry,nativeProjection:null}]},sources),/not verified/);
  const legacy=structuredClone(a);legacy.items[0].system.source.rules="2014";assert.throws(()=>documents(legacy,cat,sources),e=>e.failure===true);
  delete a.items[0]._stats;assert.throws(()=>documents(a,cat,sources));
});
test("missing prepared values are not defaulted to zero; exact native values retained",()=>{
  const sheet={type:"character",level:1,prof:2,hp:{max:12},ac:{value:16},init:{total:1},classes:[{identifier:"fighter",levels:1}],
    abilities:Object.fromEntries(ABILITIES.map(k=>[k,{value:10,mod:0,save:0,save_proficient:false}])),
    skills:Object.fromEntries(SKILLS.map(k=>[k,{total:0,passive:10,proficient:0}])),
    slots:[],resources:[],spells:[],features:[],inventory:[],spellcasting:null,weapon_proficiencies:{value:[],mastery:[],custom:""},
    movement:{walk:30},defenses:{},currency:{gp:0}};
  assert.equal(prepared(sheet,{items:[]}).hp_max,12);
  delete sheet.abilities.str.save;assert.throws(()=>prepared(sheet,{items:[]}));
});

test("declared parity requires exact current raw source, 2024 and the four spell books, never certifies content",()=>{
  const a={type:"character",items:[{_id:"aaaaaaaaaaaaaaaa",type:"class",_stats:{compendiumSource:uuid},
    system:{identifier:"fighter",levels:1,source:{rules:"2024"},advancement:[{_id:"SSSSSSSSSSSSSSSS",type:"HitPoints",level:1,value:{1:"max"}}]}}]};
  const raw={_id:"abcdefghijklmnop",type:"class",system:{identifier:"fighter",source:{rules:"2024"}}};
  const sourceMode="native-declared",sources=new Map([[uuid,raw]]);
  assert.deepEqual(documents(a,null,sources,{sourceMode}),[doc]);
  assert.throws(()=>documents(a,null,sources)); // certified default cannot silently fall back
  assert.throws(()=>documents(a,null,new Map(),{sourceMode}),/mismatch/);
  const conflict=structuredClone(a);conflict.items[0].flags={dnd5e:{sourceId:"Compendium.synthetic.classes.Item.XXXXXXXXXXXXXXXX"}};
  assert.throws(()=>documents(conflict,null,sources,{sourceMode}),/embedded source/);
  const spellUuid="Compendium.synthetic.spells.Item.SSSSSSSSSSSSSSSS";
  const spell={_id:"bbbbbbbbbbbbbbbb",type:"spell",_stats:{compendiumSource:spellUuid},system:{identifier:"spell",level:1,source:{rules:"2024",book:"XPHB"},prepared:1,method:"spell",sourceItem:"",ability:""}};
  a.items.push(spell);
  const rawSpell={_id:spellUuid.split(".").at(-1),type:"spell",system:{identifier:"spell",level:1,source:{rules:"2024",book:"XPHB"}}};
  sources.set(spellUuid,rawSpell);
  assert.equal(documents(a,null,sources,{sourceMode}).length,2);
  rawSpell.system.source.book="WoW";
  assert.throws(()=>documents(a,null,sources,{sourceMode}),/spell declaration/);
});


test("qualification canonicalization observes indexed native advancements and rejects lost identities",()=>{
  const aid="A".repeat(16),adv={_id:"S".repeat(16),type:"HitPoints",level:1,value:{1:"max"}};
  const actor={_id:aid,type:"character",items:[{_id:"I".repeat(16),type:"class",_stats:{compendiumSource:uuid},system:{source:{rules:"2024"},identifier:"fighter",levels:1,advancement:[adv]}}]};
  const sourceMode="native-declared",sources=new Map([[uuid,{_id:uuid.split(".").at(-1),type:"class",system:{identifier:"fighter",source:{rules:"2024"}}}]]);
  const run=a=>documents(a,null,sources,{sourceMode});const expected=run(actor);
  for(const value of [{[adv._id]:adv},{"0":adv}]){
    const copy=structuredClone(actor);copy.items[0].system.advancement=value;assert.deepEqual(run(copy),expected);
  }
  for(const value of [{["Z".repeat(16)]:adv},{"1":adv},[adv,adv],[{...adv,value:undefined,_id:"bad"}]]){
    const copy=structuredClone(actor);copy.items[0].system.advancement=value;assert.throws(()=>run(copy),/Advancement evidence/);
  }
  const same=structuredClone(actor);same.items[0].system.advancement[0].value={own:"Actor."+aid+".Item."+"I".repeat(16),other:"Actor."+"X".repeat(16)+".Item."+"I".repeat(16)};
  assert.deepEqual(run(same)[0].advancements[0].value,{own:uuid,other:"Actor."+"X".repeat(16)+".Item."+"I".repeat(16)});
  same.items[0].system.advancement[0].value={["I".repeat(16)]:1,[uuid]:2};assert.throws(()=>run(same),/Ambiguous normalized/);
});


import {runInNewContext} from "node:vm";
import {readFile} from "node:fs/promises";
test("independent browser oracle actually captures indexed native advancement shapes and rejects ambiguous keys",async()=>{
  const code=await readFile(new URL("./character-qualification-ui-oracle.js",import.meta.url),"utf8");
  const aid="A".repeat(16),iid="I".repeat(16),adv={_id:"S".repeat(16),type:"HitPoints",level:1,value:{1:"max"}};
  const item={_id:iid,type:"class",_stats:{compendiumSource:uuid},system:{source:{rules:"2024"},identifier:"fighter",levels:1,advancement:[adv]}};
  const raw={_id:aid,items:[item]};
  const actor={id:aid,type:"character",name:"[MCP TEST] synthetic",toObject:()=>raw,items:[{...item,id:iid,identifier:"fighter"}],itemTypes:{class:[{identifier:"fighter",system:{levels:1}}]},system:{details:{level:1},attributes:{prof:2,hp:{max:12},ac:{value:16},init:{total:1},movement:{walk:30,units:"ft"}},abilities:{},skills:{},traits:{weaponProf:{value:[],mastery:{value:[]}}},currency:{gp:0}}};
  const ctx={game:{world:{id:"synthetic",title:"[MCP TEST] synthetic"},version:"14.371",system:{id:"dnd5e",version:"6.1.0"},user:{isGM:true},actors:new Map([[aid,actor]])},CONFIG:{DND5E:{movementTypes:{walk:{}}}}};
  runInNewContext(code,ctx);
  const observe=()=>JSON.parse(JSON.stringify(ctx.captureMcpCharacterOracle(aid).decisions));
  const expected=observe();assert.equal(expected.advancements.length,1);
  for(const shape of [{[adv._id]:adv},{"0":adv}]){item.system.advancement=shape;assert.deepEqual(observe(),expected);}
  for(const shape of [{["Z".repeat(16)]:adv},{"1":adv},[adv,adv],null]){item.system.advancement=shape;assert.throws(observe,/advancement/i);}
  item.system.advancement={[adv._id]:{...adv,value:{own:"Actor."+aid+".Item."+iid,other:"Actor."+"X".repeat(16)+".Item."+iid}}};
  assert.deepEqual(observe().advancements[0].advancements[0].value,{own:uuid,other:"Actor."+"X".repeat(16)+".Item."+iid});
  item.system.advancement={[adv._id]:{...adv,value:{[iid]:1,[uuid]:2}}};assert.throws(observe,/Ambiguous normalized/);
});

test("raw spell parity distinguishes class attribution, casting ability and exact grant/Cast lineage",()=>{
 const id=c=>c.repeat(16),u=c=>"Compendium.synthetic.items.Item."+id(c);
 const spell={_id:id("S"),type:"spell",_stats:{compendiumSource:u("s")},system:{source:{rules:"2024",book:"XPHB"},
   identifier:"spell",level:1,prepared:1,method:"spell",sourceItem:"class:wizard",ability:"int"}};
 const adv={_id:id("V"),type:"ItemGrant",level:1,value:{}};
 const wizard={_id:id("W"),type:"class",_stats:{compendiumSource:u("w")},system:{source:{rules:"2024"},identifier:"wizard",levels:1,advancement:[adv]}};
 const cleric={_id:id("C"),type:"class",_stats:{compendiumSource:u("c")},system:{source:{rules:"2024"},identifier:"cleric",levels:1,advancement:[]}};
 const parent={_id:id("P"),type:"feat",_stats:{compendiumSource:u("p")},system:{source:{rules:"2024"},identifier:"parent",
   activities:{[id("A")]:{_id:id("A"),type:"cast",spell:{uuid:u("s")}}}}};
 const a={_id:id("X"),type:"character",items:[wizard,cleric,parent,spell]};
 const sources=new Map(a.items.map(i=>[i._stats.compendiumSource,{...structuredClone(i),_id:i._stats.compendiumSource.split(".").at(-1)}]));
 const observe=raw=>scenarioEvidence(documents(raw,null,sources,{sourceMode:"native-declared"})).spells;
 const first=observe(a);assert.equal(first[0].source_item,"class:wizard");assert.equal(first[0].source_target,u("w"));assert.equal(first[0].ability,"int");
 const b=structuredClone(a);b.items.at(-1).system.sourceItem="class:cleric";assert.notDeepEqual(observe(b),first);
 b.items.at(-1).system.sourceItem="class:missing";assert.throws(()=>observe(b),/affiliation/);
  for(const key of ["feat:parent","parent"]){
    b.items.at(-1).system.sourceItem=key;assert.equal(observe(b)[0].source_target,u("p"));
  }
  for(const key of ["feat:missing","missing","class:parent","feat:parent:extra"]){
    b.items.at(-1).system.sourceItem=key;
    assert.throws(()=>observe(b),/affiliation/);
    assert.throws(()=>observe(structuredClone(b)),/affiliation/);
  }
  b.items.at(-1).system.sourceItem="parent";
  b.items.push({...structuredClone(parent),_id:id("Z")});
  assert.throws(()=>observe(b),/affiliation/);b.items.pop();
  b.items.at(-1).system.sourceItem="";assert.equal(observe(b)[0].source_target,null);
 b.items.at(-1).system.sourceItem="class:wizard";b.items.at(-1).system.ability="wis";assert.notDeepEqual(observe(b),first);
 delete b.items.at(-1).system.ability;assert.throws(()=>observe(b),/affiliation/);
 spell.flags={dnd5e:{advancementOrigin:wizard._id+"."+adv._id,advancementRoot:wizard._id+"."+adv._id}};
 const granted=observe(a);assert.equal(granted[0].grant_origin,u("w")+"."+adv._id);
 const c=structuredClone(a);c.items[0]._id=id("Z");c.items.at(-1).flags.dnd5e={advancementOrigin:id("Z")+"."+adv._id,advancementRoot:id("Z")+"."+adv._id};
 assert.deepEqual(observe(c),granted);
 c.items.at(-1).flags.dnd5e.advancementRoot=id("Z")+"."+id("Q");assert.throws(()=>observe(c),/grant/);
 spell.flags={dnd5e:{cachedFor:".Item."+parent._id+".Activity."+id("A")}};
 const cached=observe(a);assert.equal(cached[0].cached_for,u("p")+".Activity."+id("A"));
 parent.system.activities[id("A")].spell.uuid=u("c");assert.throws(()=>observe(a),/Cast/);
});

test("independent browser records native prepared spell class and count, not just raw attachment",async()=>{
 const code=await readFile(new URL("./character-qualification-ui-oracle.js",import.meta.url),"utf8");
 const id=c=>c.repeat(16),u=c=>"Compendium.synthetic.items.Item."+id(c),aid=id("X");
 const cls={_id:id("W"),type:"class",_stats:{compendiumSource:u("w")},system:{identifier:"wizard",levels:1,advancement:[]}};
 const spell={_id:id("S"),type:"spell",_stats:{compendiumSource:u("s")},system:{level:1,prepared:1,method:"spell",sourceItem:"class:wizard",ability:"int"}};
 const raw={_id:aid,items:[cls,spell]};
 const nativeSpell={...spell,id:spell._id,system:{...spell.system,classIdentifier:"wizard",countsPrepared:true}};
 const nativeClass={...cls,id:cls._id};
 const actor={id:aid,type:"character",name:"[MCP TEST] synthetic",toObject:()=>raw,items:[nativeClass,nativeSpell],
   identifiedItems:new Map([["class:wizard",new Set([nativeClass])],["wizard",new Set([nativeClass])]]),
   itemTypes:{class:[{identifier:"wizard",system:{levels:1}}]},system:{details:{level:1},attributes:{prof:2,hp:{max:12},ac:{value:16},init:{total:1},movement:{walk:30,units:"ft"}},
     abilities:{},skills:{},traits:{weaponProf:{value:[],mastery:{value:[]}}},currency:{gp:0}}};
 const ctx={game:{world:{id:"synthetic",title:"[MCP TEST] synthetic"},version:"14.371",system:{id:"dnd5e",version:"6.1.0"},user:{isGM:true},actors:new Map([[aid,actor]])},CONFIG:{DND5E:{movementTypes:{walk:{}}}}};
 runInNewContext(code,ctx);
 const observe=()=>JSON.parse(JSON.stringify(ctx.captureMcpCharacterOracle(aid)));
 const first=observe();assert.equal(first.spells[0].source_item,"class:wizard");assert.equal(first.prepared_spells[0].class_identifier,"wizard");
 assert.equal(first.spells[0].source_target,u("w"));assert.equal(first.prepared_spells[0].source_target,u("w"));
 const feat={_id:id("F"),type:"feat",_stats:{compendiumSource:u("f")},system:{identifier:"feature"}};
 const nativeFeat={...feat,id:feat._id};
 raw.items.push(feat);actor.items.push(nativeFeat);
 actor.identifiedItems.set("feat:feature",new Set([nativeFeat]));actor.identifiedItems.set("feature",new Set([nativeFeat]));
 for(const key of ["feat:feature","feature"]){
   spell.system.sourceItem=key;nativeSpell.system.sourceItem=key;
   const result=observe();assert.equal(result.spells[0].source_target,u("f"));assert.equal(result.prepared_spells[0].source_target,u("f"));
 }
 for(const key of ["feat:missing","missing"]){
   spell.system.sourceItem=key;nativeSpell.system.sourceItem=key;
   assert.throws(observe,/affiliation/);assert.throws(observe,/affiliation/);
 }
 spell.system.sourceItem="feature";nativeSpell.system.sourceItem="feature";
 actor.identifiedItems.set("feature",new Set([nativeFeat,nativeClass]));assert.throws(observe,/affiliation/);
 actor.identifiedItems.set("feature",new Set([{...nativeFeat}]));assert.throws(observe,/affiliation/);
 spell.system.sourceItem="";nativeSpell.system.sourceItem=null;
 assert.equal(observe().spells[0].source_target,null);assert.equal(observe().prepared_spells[0].source_target,null);
 raw.items.pop();actor.items.pop();spell.system.sourceItem="class:wizard";nativeSpell.system.sourceItem="class:wizard";
 nativeSpell.system.classIdentifier="cleric";nativeSpell.system.countsPrepared=false;
 const second=observe();assert.deepEqual(second.spells,first.spells);assert.notDeepEqual(second.prepared_spells,first.prepared_spells);
 delete nativeSpell.system.countsPrepared;assert.throws(observe,/prepared spell affiliation/);
});
