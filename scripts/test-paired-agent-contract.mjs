// Cross-repository contract, actual agent #59 gateway + actual MCP dispatcher.
// Only the Foundry document transport is synthetic; never contact a live world.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

process.env.NO_LISTEN = "1";
const {makeServer,handleTool}=await import("../src/tool-dispatch.mjs");
const {withMutationTransport}=await import("../src/world-transaction.mjs");
const agent=resolve(process.env.PAIRED_AGENT_CHECKOUT||".paired-agent");
// A paired candidate must be explicitly pinned. The historical #59 default
// is retained for the original workflow and its pinned checkout.
const expectedAgent=process.env.PAIRED_AGENT_SHA??"2064944bfe93b9093838e8bfab29806486f5e8a7";
assert.match(expectedAgent,/^[a-f0-9]{40}$/);
assert.equal(execFileSync("git",["-C",agent,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),expectedAgent);
const load=name=>import(pathToFileURL(join(agent,"lib",name)).href);
const {openSessionGateway}=await load("session-gateway.mjs");
const {createSessionMutationGuard,operationIdentity,readOnlyCall}=await load("session-mutation-guard.mjs");
const {matchesMcpIdentity}=await load("player-identity.mjs");
const auth=Buffer.from("synthetic:only").toString("base64");
const key="foundry/operation";
const journalArgs=name=>({type:"JournalEntry",data:[{name}]});

function fixture(role=4){
  const id="synthetic-"+role, writes=[];
  const fs={userId:id,user:{id,_id:id,name:id,role},world:{id:"synthetic-world",title:"Offline fixture",system:"dnd5e",coreVersion:"14.371"},session:"synthetic",alive:true,
    async worldData(){return {packs:[]};},
    async doc(action,type,opts={}){
      if(action==="get")return type==="User"?[{_id:id,id,name:id,role:fs.user.role}]:[];
      assert.equal(action,"create");assert.equal(type,"JournalEntry");
      return withMutationTransport(fs,"synthetic create",async()=>{
        writes.push(structuredClone(opts.data));
        return opts.data.map(d=>({...d,_id:"synthetic"+writes.length}));
      });
    }};
  const identity={world:fs.world.id,sender:id,principal:id,role:role>=3?"gm":"player",conversation:"offline",request:"request-1"};
  return {fs,writes,identity};
}
async function memory(f,profile="focused",audience=f.identity.role){
  const server=makeServer(f.fs,audience,profile,{bridgeReplies:true});
  const client=new Client({name:"paired-check",version:"1"});
  const [ct,st]=InMemoryTransport.createLinkedPair();
  await server.connect(st);await client.connect(ct);
  return {client,close:async()=>{await client.close();await server.close();}};
}
async function peer(f){
  const http=createServer(async(req,res)=>{
    if(req.headers.authorization!=="Basic "+auth||req.headers["x-rules-audience"]!==f.identity.role||req.headers["x-foundry-bridge-replies"]!=="1"){
      res.writeHead(401).end();return;
    }
    if(req.method!=="POST"){res.writeHead(405).end();return;}
    const server=makeServer(f.fs,f.identity.role,"focused",{bridgeReplies:true});
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    res.once("close",()=>void server.close().catch(()=>{}));
    try{await server.connect(transport);await transport.handleRequest(req,res);}
    catch{if(!res.headersSent&&!res.destroyed)res.writeHead(500).end();}
  });
  http.listen(0,"127.0.0.1");await once(http,"listening");
  return {url:"http://127.0.0.1:"+http.address().port+"/mcp",close:()=>{http.close();http.closeAllConnections();}};
}
async function records(root){
  const dir=join(root,".operations");
  return Promise.all((await readdir(dir)).map(async p=>JSON.parse(await readFile(join(dir,p),"utf8"))));
}
test("actual MCP catalog and identity match agent guard for player/GM and all profiles",async()=>{
  for(const role of [1,2,3,4])for(const profile of ["focused","legacy","maintenance"]){
    const f=fixture(role),m=await memory(f,profile);
    try{
      const list=(await m.client.listTools()).tools;
      assert.equal(list.some(t=>t.name==="send_chat"),false);
      assert.equal(list.some(t=>t.name==="create_documents"),role>=3);
      for(const tool of list)if(!readOnlyCall(tool.name,{}))assert.ok(tool.inputSchema.properties.operation_id,tool.name);
      const info=await m.client.callTool({name:"world_info",arguments:{}});
      assert.equal(matchesMcpIdentity(JSON.parse(info.content[0].text),{sender:f.identity.principal,audience:f.identity.role,worldId:f.identity.world}),true);
      if(role<3){const denied=await m.client.callTool({name:"create_documents",arguments:journalArgs("forbidden")});assert.equal(denied.isError,true);}
      assert.equal(f.writes.length,0);
    }finally{await m.close();}
  }
  const gm=fixture(),m=await memory(gm,"maintenance","player");
  try{assert.deepEqual((await m.client.listTools()).tools.map(t=>t.name).sort(),["next_page","rules_list_sources","rules_read_page","rules_search"]);}
  finally{await m.close();}
});
test("actual HTTP gateway obtains a matching durable MCP receipt and refuses replay or revoked identity",async t=>{
  const root=await mkdtemp(join(tmpdir(),"paired-native-"));t.after(()=>rm(root,{recursive:true,force:true}));
  process.env.SNAPSHOT_DIR=join(root,"mcp");
  const f=fixture(),up=await peer(f);
  let current=true,gateway,client;
  try{
    gateway=await openSessionGateway({url:up.url,auth,identity:f.identity,root:join(root,"agent"),verifySender:async()=>current,callTimeoutMs:5000});
    client=new Client({name:"synthetic-model",version:"1"});
    await client.connect(new StreamableHTTPClientTransport(new URL(gateway.url),{requestInit:{headers:{Authorization:"Basic "+gateway.token}}}));
    const args=journalArgs("once");
    const result=await client.callTool({name:"create_documents",arguments:args});
    const id=operationIdentity(f.identity,"create_documents",args);
    assert.notEqual(result.isError,true);assert.deepEqual(result._meta[key],{id,status:"acknowledged"});
    assert.equal(f.writes.length,1);
    assert.equal((await records(process.env.SNAPSHOT_DIR)).find(r=>r.id===id).status,"acknowledged");
    const duplicate=await client.callTool({name:"create_documents",arguments:{...args,operation_id:"different-alias"}});
    assert.equal(duplicate.isError,true);assert.equal(f.writes.length,1);
    const direct=await handleTool(f.fs,{name:"create_documents",arguments:{...args,operation_id:id}},{profile:"focused",rulesAudience:"gm",bridgeReplies:true});
    assert.equal(direct.isError,true);assert.equal(f.writes.length,1);
    current=false;
    const revoked=await client.callTool({name:"create_documents",arguments:journalArgs("revoked")});
    assert.equal(revoked.isError,true);assert.equal(f.writes.length,1);
  }finally{await client?.close();await gateway?.close();up.close();}
});
test("lost response after real MCP receipt seals the agent across restart; no second write",async t=>{
  const root=await mkdtemp(join(tmpdir(),"paired-loss-"));t.after(()=>rm(root,{recursive:true,force:true}));
  process.env.SNAPSHOT_DIR=join(root,"mcp");
  const f=fixture(),m=await memory(f);
  try{
    const catalog=new Map((await m.client.listTools()).tools.map(t=>[t.name,t]));
    const args=journalArgs("lost"),id=operationIdentity(f.identity,"create_documents",args);
    const config={root:join(root,"agent"),identity:f.identity,catalog,verify:async()=>true,forward:async(name,body)=>{
      const result=await m.client.callTool({name,arguments:body});
      assert.deepEqual(result._meta[key],{id,status:"acknowledged"});
      throw Error("synthetic response lost after acknowledged mutation");
    }};
    const first=await createSessionMutationGuard(config);
    assert.equal((await first.call("create_documents",args))._meta[key].status,"uncertain");
    assert.equal(f.writes.length,1);assert.equal((await records(process.env.SNAPSHOT_DIR))[0].status,"acknowledged");
    const restarted=await createSessionMutationGuard({...config,identity:{...f.identity,request:"new-request"}});
    assert.equal(await restarted.uncertain(),true);
    assert.equal((await restarted.call("create_documents",journalArgs("new"))).isError,true);
    assert.equal(f.writes.length,1);
  }finally{await m.close();}
});

test("role revoked after mutation suppresses privileged data but returns the actual uncertain receipt",async t=>{
  const root=await mkdtemp(join(tmpdir(),"paired-role-loss-"));t.after(()=>rm(root,{recursive:true,force:true}));
  process.env.SNAPSHOT_DIR=join(root,"mcp");
  const f=fixture(),original=f.fs.doc.bind(f.fs);
  let liveRole=4;
  f.fs.doc=async(action,type,opts)=>{
    if(action==="get"&&type==="User")return [{_id:f.fs.userId,role:liveRole}];
    const value=await original(action,type,opts);
    if(action==="create")liveRole=1;
    return value;
  };
  const m=await memory(f);
  try{
    const args=journalArgs("private-fixture-content"),id=operationIdentity(f.identity,"create_documents",args);
    const result=await m.client.callTool({name:"create_documents",arguments:{...args,operation_id:id}});
    assert.equal(result.isError,true);
    assert.deepEqual(result._meta[key],{id,status:"uncertain"});
    assert.doesNotMatch(JSON.stringify(result),/private-fixture-content/);
    assert.equal(f.writes.length,1);
    assert.equal((await records(process.env.SNAPSHOT_DIR))[0].status,"uncertain");
    liveRole=4;
    const retry=await m.client.callTool({name:"create_documents",arguments:{...args,operation_id:"retry-role-123"}});
    assert.equal(retry.isError,true);
    assert.equal(f.writes.length,1);
  }finally{await m.close();}
});

test("agent read-only guard seals on a cold-boot uncertain receipt, without forwarding later mutations",async t=>{
  const root=await mkdtemp(join(tmpdir(),"paired-read-boot-"));t.after(()=>rm(root,{recursive:true,force:true}));
  process.env.SNAPSHOT_DIR=join(root,"mcp");
  const f=fixture(),m=await memory(f);
  try{
    const {withWorldTransaction}=await import("../src/world-transaction.mjs");
    const {runNativeBootWithReceipt,nativeFailure}=await import("../src/native-advancement.mjs");
    const catalog=new Map((await m.client.listTools()).tools.map(t=>[t.name,t]));
    const args={actor:"synthetic"};
    assert.equal(readOnlyCall("actor_sheet",args),true);
    let forwards=0,receipt;
    const guard=await createSessionMutationGuard({root:join(root,"agent"),identity:f.identity,catalog,verify:async()=>true,
      forward:async(name,body)=>{
        forwards++;
        assert.equal(name,"actor_sheet");
        assert.deepEqual(body,args);
        // Actual MCP receipt boundary with a synthetic lost initialization reply.
        try{await withWorldTransaction(()=>runNativeBootWithReceipt(f.fs,false,async()=>{
          throw nativeFailure({error:"synthetic lost boot reply"},"boot_dispatched",false);
        }));}
        catch(error){receipt=error.operationReceipt;return {isError:true,content:[{type:"text",text:error.message}],_meta:{[key]:receipt}};}
        assert.fail("boot uncertainty not propagated");
      }});
    const result=await guard.call("actor_sheet",args);
    assert.equal(result.isError,true);
    assert.equal(result._meta[key].status,"uncertain");
    assert.deepEqual(result._meta[key],receipt);
    assert.equal(await guard.uncertain(),true);
    assert.equal((await guard.call("create_documents",journalArgs("must not send"))).isError,true);
    assert.equal(forwards,1);
    assert.equal((await records(process.env.SNAPSHOT_DIR))[0].status,"uncertain");
  }finally{await m.close();}
});
