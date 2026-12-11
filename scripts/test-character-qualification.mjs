import test from "node:test";
import assert from "node:assert/strict";
import {template,validateManifest,checkRow,documents,scenarioEvidence,prepared,CLASSES,ABILITIES,SKILLS} from "./character-qualification-core.mjs";
const uuid="Compendium.synthetic.classes.Item.abcdefghijklmnop";
const doc={uuid,type:"class",edition:"2024",identifier:"fighter",levels:1,advancements:[{id:"synthetic",type:"HitPoints",level:1,value:{1:"max"}}]};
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
test("source UUID and 2024 edition verified by existing compliance predicate; no missing provenance pass",()=>{
  const a={type:"character",items:[{_id:"aaaaaaaaaaaaaaaa",type:"class",_stats:{compendiumSource:uuid},
    system:{identifier:"fighter",levels:1,source:{rules:"2024"},advancement:[{_id:"synthetic",type:"HitPoints",level:1,value:{1:"max"}}]}}]};
  const cat={entries:[{uuid,kind:"class",edition:"2024",origin:"official"}]};
  assert.deepEqual(documents(a,cat),[doc]);
  assert.throws(()=>documents(a,{entries:[]}));
  const legacy=structuredClone(a);legacy.items[0].system.source.rules="2014";assert.throws(()=>documents(legacy,cat),e=>e.failure===true);
  delete a.items[0]._stats;assert.throws(()=>documents(a,cat));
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
