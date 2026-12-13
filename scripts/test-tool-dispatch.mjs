import assert from "node:assert/strict";
import test from "node:test";
process.env.NO_LISTEN = "1";
const { TOOLS } = await import("../src/server.mjs");
const { HANDLED_TOOL_NAMES } = await import("../src/tool-dispatch.mjs");
test("every advertised non-GM tool has exactly one domain handler", () => {
  assert.deepEqual([...HANDLED_TOOL_NAMES].sort(), TOOLS.filter(t=>!t.name.startsWith("gm_")).map(t=>t.name).sort());
  assert.equal(new Set(HANDLED_TOOL_NAMES).size,HANDLED_TOOL_NAMES.length);
});

const { toolCategory, toolVisible, parseToolProfile } = await import("../src/tool-profiles.mjs");
const { makeServer, handleTool } = await import("../src/server.mjs");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
const fixture = role => ({ userId: "fixture", user: { role }, world: { id: "fixture" } });
const names = (role, profile, audience) => TOOLS.filter(t => toolVisible(t, fixture(role), audience, profile)).map(t => t.name);

test("every registered tool has one explicit purpose; focused profiles cannot escalate roles", () => {
  const counts = {player:0,gm:0,maintenance:0};
  for (const t of TOOLS) counts[toolCategory(t.name)]++;
  assert.deepEqual(counts, {player:22,gm:19,maintenance:7});
  assert.equal(names(1,"focused").length,22);
  assert.equal(names(2,"focused").length,22);
  assert.equal(names(3,"focused").length,41);
  assert.equal(names(4,"focused").length,41);
  assert.deepEqual(names(3,"maintenance"),names(3,"focused"));
  assert.deepEqual(names(1,"maintenance"),names(1,"focused"));
  assert.equal(names(4,"maintenance").length,TOOLS.length);
  assert.equal(names(4,"legacy").length,TOOLS.length);
  assert.deepEqual(names(0,"focused"),[]);
  assert.throws(()=>parseToolProfile("typo"),/MCP_TOOL_PROFILE/);
  assert.throws(()=>toolCategory("unknown"),/Unclassified/);
  for (const p of ["legacy","focused","maintenance"]) {
    assert.deepEqual(names(4,p,"player").sort(),["next_page","rules_list_sources","rules_read_page","rules_search"]);
    assert.deepEqual(names(3,p,"player").sort(),["next_page","rules_list_sources","rules_read_page","rules_search"]);
  }
});

test("MCP discovery and direct dispatch deny hidden tools before touching Foundry", async () => {
  for (const [role,profile,audience,blocked] of [
    [1,"focused",undefined,["advance","gm_sync_items","get_compendium_entry","update_documents","add_from_compendium","gm_combat","audit_translation"]],
    [3,"focused",undefined,["advance","gm_permissions","gm_patch_items"]],
    [3,"maintenance",undefined,["gm_permissions","advance"]],
    [4,"focused",undefined,["advance","gm_sync_items","get_compendium_entry","audit_translation"]],
    [4,"maintenance","player",["advance","world_info","gm_permissions"]]
  ]) {
    const fs = {...fixture(role), doc(){throw Error("unexpected Foundry call");}};
    const server = makeServer(fs,audience,profile);
    const client = new Client({name:"profile-test",version:"1"});
    const [ct,st] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(st);
      await client.connect(ct);
      const listed = (await client.listTools()).tools.map(t=>t.name);
      assert.deepEqual(listed,names(role,profile,audience));
      for (const name of blocked) {
        assert.ok(!listed.includes(name),name);
        const result = await client.callTool({name,arguments:{}});
        assert.equal(result.isError,true,name);
        assert.match(result.content[0].text,/unavailable in this profile|indisponible dans ce profil|restricted to rules lookup/);
      }
    } finally { await client.close(); await server.close(); }
  }
  const direct = await handleTool(fixture(1),{name:"advance",arguments:{}},{profile:"focused"});
  assert.equal(direct.isError,true);
});

test("aggregate metrics retain only allowlisted tool names and protocol counts", async () => {
  const {createToolUsageMetrics,observeToolCall,parseMetricsInterval} = await import("../src/tool-usage-metrics.mjs");
  const m=createToolUsageMetrics(["progress_actor","rest"]);
  const result={content:[{text:"private character data"}]};
  assert.equal(await observeToolCall(m,"progress_actor",async()=>result),result);
  await observeToolCall(m,"progress_actor",async()=>({isError:true}));
  await assert.rejects(observeToolCall(m,"rest",async()=>{throw Error("private secret")}),/private secret/);
  await observeToolCall(m,"untrusted player name",async()=>({isError:true}));
  const counts=m.drain();
  assert.deepEqual(counts.map(c=>c.tool).sort(),["__unknown__","progress_actor","rest"]);
  assert.deepEqual(counts.find(c=>c.tool==="progress_actor"),{tool:"progress_actor",calls:2,protocol_errors:1});
  assert.equal(counts.find(c=>c.tool==="rest").protocol_errors,1);
  assert.deepEqual(m.drain(),[]);
  assert.equal(parseMetricsInterval(undefined),0);
  assert.equal(parseMetricsInterval("0"),0);
  assert.equal(parseMetricsInterval("3600"),3600);
  for(const x of ["-1","1","3600.5","86401","garbage"]) assert.throws(()=>parseMetricsInterval(x));
});

test("focused generic writes refuse protected character changes before touching Foundry writes", async () => {
  const {assertCharacterWriteBoundary}=await import("../src/character-write-boundary.mjs");
  const pc={_id:"character",name:"PC",type:"character",items:[]};
  const npc={_id:"npc",name:"NPC",type:"npc",items:[]};
  const writes=[];
  const fs={userId:"gm",user:{role:4},world:{id:"test"},async doc(action,type,opts){
    if(action!=="get"){writes.push({action,type,opts});throw Error("unexpected write");}
    if(type==="Actor")return [pc,npc].filter(d=>!opts.query?._id||d._id===opts.query._id);
    return [];
  }};
  const cases=[
    ["create_documents",{type:"Actor",data:[{type:"character"}]}],
    ["update_documents",{type:"Actor",updates:[{_id:"npc",name:"Allowed alone"},{_id:"character","system.abilities.str.value":20}]}],
    ["update_documents",{type:"Actor",updates:[{_id:"npc",type:"character"}]}],
    ["update_documents",{type:"Actor",updates:[{_id:"missing",name:"Unknown"}]}],
    ["delete_documents",{type:"Actor",ids:["npc","character"]}],
    ["create_documents",{type:"Item",parent:"Actor.character",data:[{type:"class"}]}],
    ["update_documents",{type:"ActiveEffect",parent:"Actor.character.Item.weapon",updates:[{_id:"effect",disabled:false}]}],
    ["delete_documents",{type:"Item",parent:"Compendium.world.actors.Actor.character",ids:["item"]}],
    ["add_from_compendium",{actor:"character",entries:[{uuid:"Compendium.dnd5e.classes24.Item.example"}]}],
    ["give_loot",{actor:"character",items:[{name:"Fake feat",type:"feat"}]}],
    ["give_loot",{actor:"character",currency:{"invalid":10}}]
  ];
  for(const [name,args] of cases){
    const r=await handleTool(fs,{name,arguments:args},{profile:"focused"});
    assert.equal(r.isError,true,name);
    assert.doesNotMatch(r.content[0].text,/unexpected write/);
  }
  assert.deepEqual(writes,[]);
  for(const [name,args] of [
    ["create_documents",{type:"Actor",data:[{type:"npc"}]}],
    ["update_documents",{type:"Actor",updates:[{_id:"character",name:"New name"}]}],
    ["update_documents",{type:"Item",parent:"Actor.npc",updates:[{_id:"item",name:"Claw"}]}],
    ["give_loot",{actor:"character",currency:{gp:10},items:[{name:"Gem",quantity:2}]}]
  ]) await assert.doesNotReject(assertCharacterWriteBoundary(fs,name,args,"focused"));
  await assert.doesNotReject(assertCharacterWriteBoundary(fs,...cases[0],"legacy"));
  await assert.doesNotReject(assertCharacterWriteBoundary(fs,...cases[0],"maintenance"));
  await assert.rejects(assertCharacterWriteBoundary({...fs,user:{role:3}},...cases[0],"maintenance"),/specialized tools/);
});

test("focused generic scene and token paths cannot bypass character mechanics guards",async()=>{
  const {assertCharacterWriteBoundary}=await import("../src/character-write-boundary.mjs");
  const session={user:{role:4},async doc(action){assert.equal(action,"get");return [{_id:"npc",type:"npc"}];}};
  const rejected=[
    ["update_documents",{type:"Actor",updates:[{_id:"npc","==type":"character"}]}],
    ["update_documents",{type:"Token",parent:"Scene.s",updates:[{_id:"t","delta.system.attributes.hp.value":100}]}],
    ["update_documents",{type:"Token",parent:"Scene.s",updates:[{_id:"t","==actorData":{system:{}}}]}],
    ["update_documents",{type:"Token",parent:"Scene.s",updates:[{_id:"t",actorLink:false}]}],
    ["create_documents",{type:"Token",parent:"Scene.s",data:[{actorId:"pc",delta:{system:{}}}]}],
    ["create_documents",{type:"Scene",data:[{name:"Map",tokens:[{actorId:"pc",actorData:{items:[]}}]}]}],
    ["update_documents",{type:"Scene",updates:[{_id:"s","==tokens":[{actorId:"pc"}]}]}],
    ["create_documents",{type:"Item",parent:"Scene.s.Token.t",data:[{type:"feat"}]}],
    ["update_documents",{type:"ActorDelta",parent:"Scene.s.Token.t",updates:[{_id:"d",system:{}}]}]
  ];
  for(const [name,args] of rejected)await assert.rejects(assertCharacterWriteBoundary(session,name,args,"focused"),/specialized tools/);
  for(const [name,args] of [
    ["create_documents",{type:"Token",parent:"Scene.s",data:[{actorId:"npc",x:5,delta:{}}]}],
    ["update_documents",{type:"Token",parent:"Scene.s",updates:[{_id:"t",x:10,hidden:true}]}],
    ["create_documents",{type:"Scene",data:[{name:"Map",tokens:[]}]}]
  ])await assert.doesNotReject(assertCharacterWriteBoundary(session,name,args,"focused"));
});

test("bridge-only chat is hidden and refused before Foundry access, without changing direct client discovery",async()=>{
  const fs={...fixture(4),doc(){throw Error("unexpected Foundry call");}};
  const server=makeServer(fs,undefined,"focused",{bridgeReplies:true});
  const client=new Client({name:"bridge-boundary-test",version:"1"});
  const [ct,st]=InMemoryTransport.createLinkedPair();
  try{
    await server.connect(st);await client.connect(ct);
    const listed=(await client.listTools()).tools.map(t=>t.name);
    assert.deepEqual(listed,names(4,"focused").filter(n=>n!=="send_chat"));
    for(const [name,args] of [["send_chat",{content:"secret"}],["create_documents",{type:"ChatMessage",data:[{content:"secret"}]}],
      ["update_documents",{type:"ChatMessage",updates:[{_id:"x",whisper:[]}]}],["delete_documents",{type:"ChatMessage",ids:["x"]}]]){
      const r=await client.callTool({name,arguments:args});
      assert.equal(r.isError,true);assert.match(r.content[0].text,/Direct conversational chat/);
    }
  }finally{await client.close();await server.close();}
  const {bridgeReplyOnly}=await import("../src/chat-privacy.mjs");
  assert.equal(bridgeReplyOnly(fs,false,"other, fixture "),true);
  assert.equal(bridgeReplyOnly(fs,false,"other"),false);
  assert.equal(bridgeReplyOnly(fs,true,""),true);
});
test("private recipient selection is exact and fails closed before public chat",async()=>{
  const {resolveWhisperRecipients}=await import("../src/chat-privacy.mjs");
  const users=[{_id:"a",name:"Alice"},{_id:"b",name:"Bob"},{_id:"c",name:"Dup"},{_id:"d",name:"dup"}];
  assert.deepEqual(resolveWhisperRecipients(users,["alice","b","a"]),["a","b"]);
  for(const request of [[],["Alice","missing"],["dup"],[""],null])assert.throws(()=>resolveWhisperRecipients(users,request),/recipient/i);
  const writes=[];
  const fs={...fixture(4),async doc(action,type){if(action==="get")return type==="User"?users:[];writes.push({action,type});return [];}};
  for(const request of [[],["missing"],["Alice","missing"],["dup"]]){
    const r=await handleTool(fs,{name:"send_chat",arguments:{content:"private",whisper_to:request}},{profile:"legacy"});
    assert.equal(r.isError,true);
  }
  assert.deepEqual(writes,[]);
  const {whisperFor}=await import("../src/tool-context.mjs");
  await assert.rejects(whisperFor({...fs,user:{role:2}},"aveugle"),/No GM recipient/);
  assert.deepEqual(await whisperFor(fs,"mj"),{whisper:[fs.userId]});
  assert.deepEqual(await whisperFor(fs,"aveugle"),{whisper:[fs.userId],blind:true});
  await assert.rejects(whisperFor(fs,"typo"),/Unknown chat delivery mode/);
});

test("retired character tools fail as protocol errors without Foundry access in every profile", async () => {
  const retired = ["multiclass_actor", "rebuild_actor", "advancement_blueprint", "migration_blueprint_2024", "diagnose_2024_sources"];
  for (const profile of ["legacy", "focused", "maintenance"]) {
    for (const role of [1, 4]) {
      const session = { ...fixture(role), doc() { throw Error("unexpected Foundry call"); } };
      for (const name of retired) {
        assert.ok(!names(role, profile).includes(name), name);
        const result = await handleTool(session, { name, arguments: {} }, { profile });
        assert.equal(result.isError, true, name);
        assert.match(result.content[0].text, /Tool retired/);
      }
    }
  }
});

test("a queued HTTP session whose role changes is rejected before dispatch", async () => {
  const {withWorldTransaction} = await import("../src/world-transaction.mjs");
  let release, enter;
  const waiting = new Promise(resolve=>{release=resolve;});
  const entered = new Promise(resolve=>{enter=resolve;});
  const holder = withWorldTransaction(async()=>{enter(); await waiting;});
  await entered;
  let role=4, writes=0;
  const session={...fixture(4),session:"synthetic",alive:true,async doc(action,type){
    if (action==="get"&&type==="User") return [{_id:"fixture",role}];
    writes++; throw new Error("unexpected document access");
  }};
  const queued=handleTool(session,{name:"create_documents",arguments:{type:"Actor",data:[{type:"npc"}]}});
  role=1;
  release();
  const response=await queued;
  await holder;
  assert.equal(response.isError,true);
  assert.match(response.content[0].text,/role changed/);
  assert.equal(writes,0);
});
