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
  assert.deepEqual(counts, {player:23,gm:21,maintenance:9});
  assert.equal(names(1,"focused").length,23);
  assert.equal(names(2,"focused").length,23);
  assert.equal(names(3,"focused").length,44);
  assert.equal(names(4,"focused").length,44);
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
    [1,"focused",undefined,["advance","multiclass_actor","update_documents","add_from_compendium","gm_combat","audit_translation"]],
    [3,"focused",undefined,["advance","gm_permissions","gm_patch_items"]],
    [3,"maintenance",undefined,["gm_permissions","advance"]],
    [4,"focused",undefined,["advance","multiclass_actor","diagnose_2024_sources"]],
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
