import test from "node:test";
import assert from "node:assert/strict";
import {template,validate,assertReceipt,verifyCheckpoint,fixtureName} from "./character-qualification-stream.mjs";
import {validateQualificationConnection,installQualificationSocket,qualificationOrigin} from "../native-client/qualification-boundary.mjs";
test("template contains 260 + 8 without fake evidence",()=>{
  const m=template();assert.equal(m.paths.length,21);assert.equal(m.paths.reduce((n,p)=>n+p.levels.length,0),268);
  assert.throws(()=>validate(m));assert.equal(m.paths[0].levels[0].scenario,null);
});
test("no receipt or uncertain completion cannot continue",()=>{
  const id="operation-123";const r={_meta:{"foundry/operation":{id,status:"acknowledged"}}};
  assert.throws(()=>assertReceipt({}, {},id));assert.throws(()=>assertReceipt(r,{status:"committed",native_completion:{requires_reconciliation:true}},id));
  assert.doesNotThrow(()=>assertReceipt(r,{status:"committed",native_completion:{requires_reconciliation:false}},id));
  assert.equal(verifyCheckpoint({key:"x"},{}).status,"BLOCKED");
});
test("worker connection rejects port, user, world and missing staging consent",()=>{
  const p={version:1,origin:"http://127.0.0.1:30001",worldId:"test",title:"[MCP TEST] staged",userId:"u",names:["[MCP TEST] a"]};
  const c={url:p.origin,worldId:p.worldId,userId:p.userId,role:4,observeCompletion:true};
  assert.doesNotThrow(()=>validateQualificationConnection(p,c));
  for(const bad of [{url:"http://127.0.0.1:30000"},{userId:"bad"},{worldId:"prod"},{observeCompletion:false}])assert.throws(()=>validateQualificationConnection(p,{...c,...bad}));
});
test("persistent socket fence denies campaign, compendium and unsupported actions",()=>{
  const p={worldId:"test",title:"[MCP TEST] staged",userId:"u",names:["[MCP TEST] a"]};
  const a={id:"aaaaaaaaaaaaaaaa",type:"character",name:p.names[0]},b={id:"bbbbbbbbbbbbbbbb",type:"character",name:"Other"};
  const actors=new Map([[a.id,a],[b.id,b]]);actors[Symbol.iterator]=actors.values;
  const writes=[];const g={world:{id:p.worldId,title:p.title},user:{id:"u",role:4},version:"14.371",system:{id:"dnd5e",version:"6.1.0"},actors,socket:{connected:true,emit:(...a)=>writes.push(a)}};
  const fence=installQualificationSocket(p,g);fence.scope(a.name);
  const send=(type,action,operation)=>g.socket.emit("modifyDocument",{type,action,operation});
  send("Item","update",{parentUuid:"Actor."+a.id,updates:[{_id:"x"}]});
  fence.scope(null);assert.throws(()=>send("Item","update",{parentUuid:"Actor."+a.id,updates:[{_id:"x"}]}));
  assert.throws(()=>send("Item","update",{parentUuid:"Actor."+b.id,updates:[{_id:"x"}]}));
  assert.throws(()=>send("Actor","delete",{ids:[a.id]}));assert.throws(()=>send("Item","create",{pack:"world.test",data:[{}]}));
  assert.throws(()=>g.socket.emit("modifyDocumentBatch",{}));assert.throws(()=>send("Actor","update",{updates:[{_id:a.id,name:"Other"}]}));
  g.user.role=3;assert.throws(()=>send("Actor","get",{}));assert.equal(writes.length,1);
});
test("worker web endpoint pins host and port",()=>{
  const origin="http://127.0.0.1:30001";
  assert.equal(qualificationOrigin(origin,"/game"),origin+"/game");
  assert.equal(qualificationOrigin(origin,"ws://127.0.0.1:30001/socket.io/?EIO=4",true),"ws://127.0.0.1:30001/socket.io/?EIO=4");
  assert.throws(()=>qualificationOrigin(origin,"http://127.0.0.1:30000/game"));
  assert.throws(()=>qualificationOrigin(origin,"ws://127.0.0.1:30000/socket.io/",true));
});
import {compilePrivatePlan} from "./character-qualification-prepare.mjs";
import {keys} from "./character-qualification-stream.mjs";
test("offline compiler expands 13 paths, historical comparisons, reusable UI and exact public calls without claiming results",()=>{
  const uid=n=>"Compendium.synthetic.sources.Item."+String(n).padStart(16,"0");
  const manifest={candidate_sha:"a".repeat(40),checkout_sha:"b".repeat(40),world_id:"disposable",title:"[MCP TEST] staged",origin:"http://127.0.0.1:30001",
    ui_user_id:"u".repeat(16),mcp_user_id:"m".repeat(16),catalogue_revision:"synthetic",run_id:"synthetic-run",approved_items:[uid(5)]};
  const scenario={decisions:{advancements:[{uuid:uid(1),advancements:[{id:"synthetic",type:"HitPoints",level:1,value:{1:"max"}}]}]},spells:[],equipment:[]};
  const plan={format:"character-stream-input-v1",manifest,macros:{open:[{action:"fill",selector:"#test",value:"${fixture}"},{action:"click",selector:"[data-level='${level}']"}]},paths:keys.map((key,i)=>({
    key,build:{class_source:uid(1),species_source:uid(2),background_source:uid(3),abilities:{str:10,dex:10,con:10,int:10,wis:10,cha:10},hp:"avg"},
    ...(i>=13?{history:{actor_id:String(i).padStart(16,"0"),evidence:[{key:"synthetic",status:"MISSING"}]}}:{}),
    levels:Array.from({length:i<13?20:1},(_,j)=>({level:j+1,scenario,choices:{},ui:[{macro:"open"}],...(j===0?{acquire:[uid(5)]}:{})}))
  }))};
  const m=compilePrivatePlan(plan);
  assert.equal(m.paths.reduce((n,p)=>n+p.levels.length,0),268);
  assert.equal(m.paths[0].levels[1].mcp[0].tool,"progress_actor");
  assert.equal(m.paths[0].levels[0].mcp[1].tool,"give_loot");
  assert.equal(m.paths[0].levels[0].ui[0].value,"[MCP TEST] synthetic-run artificer ui");
  assert.equal(m.paths[0].levels[1].ui[1].selector,"[data-level='2']");
  assert.equal(Object.hasOwn(m,"results"),false);
  const partial=structuredClone(plan);
  partial.manifest={...partial.manifest,selected_paths:["fighter"],level_limits:{fighter:3},source_mode:"native-declared",catalogue_revision:null};
  partial.paths=partial.paths.filter(p=>p.key==="fighter");
  partial.paths[0].levels=partial.paths[0].levels.slice(0,3);
  assert.deepEqual(compilePrivatePlan(partial).paths[0].levels.map(l=>l.level),[1,2,3]);
  const invalid=structuredClone(partial);invalid.manifest.level_limits={fighter:21};assert.throws(()=>compilePrivatePlan(invalid),/limit/);
  const missing=structuredClone(partial);missing.paths[0].levels.pop();assert.throws(()=>compilePrivatePlan(missing));
  const noMode=structuredClone(partial);delete noMode.manifest.source_mode;assert.throws(()=>compilePrivatePlan(noMode),/policy/);
  plan.paths[0].levels[0].acquire=[uid(99)];assert.throws(()=>compilePrivatePlan(plan));
});

test("preview must have observed zero native persistent database calls",async()=>{
  const {assertZeroPreviewWrites}=await import("./character-qualification-stream.mjs");
  assert.doesNotThrow(()=>assertZeroPreviewWrites({native_completion:{database_calls:0,requires_reconciliation:false}}));
  for(const v of [{},{native_completion:{database_calls:1,requires_reconciliation:false}},{native_completion:{database_calls:0,requires_reconciliation:true}}])
    assert.throws(()=>assertZeroPreviewWrites(v),/zero-write/);
});
