import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withWorldTransaction, withMutationTransport } from "../src/world-transaction.mjs";
import {runtimeCompatibility, assertRuntimeCompatibility, expectedMediaRejection} from "../native-client/runtime-compatibility.mjs";
import {nativeFailure, nativeWorkerOptions, sendNativeRequest} from "../src/native-advancement.mjs";

test("Foundry 14 preflight refuses absent upsert APIs without modifying globals", () => {
  const realm = { ...globalThis, Map: class {}, Set: class {}, fetch, structuredClone, AbortSignal, Headers };
  const report = runtimeCompatibility("14.371", realm);
  assert.equal(report.compatible, false);
  assert.ok(report.missing.includes("Map.prototype.getOrInsert"));
  assert.ok(report.missing.includes("Set.prototype.difference"));
  assert.throws(() => assertRuntimeCompatibility("14.371", realm), /Native runtime incompatible/);
  assert.equal(realm.Map.prototype.getOrInsert, undefined);
});
test("unknown core version refuses admission", () => {
  assert.ok(runtimeCompatibility(undefined).missing.includes("Foundry core version"));
});
test("timeout and loss distinguish boot from dispatched writes and reads", () => {
  const timeout = {error:"timeout",timeout:true,transportFailure:"timeout"};
  assert.equal(nativeFailure(timeout,"boot",true).code,"native_timeout_before_mutation");
  assert.equal(nativeFailure(timeout,"boot",true).outcome,"not_started");
  assert.equal(nativeFailure(timeout,"boot",false).code,"native_startup_timeout");
  assert.equal(nativeFailure({error:"exit"},"boot",true).code,"native_startup_failed");
  assert.equal(nativeFailure(timeout,"execute",false).code,"native_read_timeout");
  assert.equal(nativeFailure(timeout,"execute",true).outcome,"uncertain");
  assert.equal(nativeFailure({error:"exit",notStarted:true},"execute",true).outcome,"uncertain");
  assert.equal(nativeFailure({error:"IPC failed"},"execute",false).code,"native_read_failed");
  assert.equal(expectedMediaRejection(new Error("fatal")),false);
});
test("boot IPC contains no executable operation; timeout removes pending request", async () => {
  let sent, killed = 0;
  const worker = {pending:new Map(),child:{send(value,cb){sent=value;cb(null);}}};
  const result = await sendNativeRequest(worker,{bootOnly:true,connection:{}},{timeoutMs:10,stopWorker:()=>{killed++;}});
  assert.equal(sent.request,undefined);
  assert.equal(result.timeout,true);
  assert.equal(killed,1);
  assert.equal(worker.pending.size,0);
});
test("real worker imports dependencies and probes browser realm under unchanged permission flags", {timeout:30000}, async t => {
  const report=runtimeCompatibility("14.371");
  if (!process.allowedNodeEnvironmentFlags.has("--permission")) {
    assert.equal(report.compatible,false);
    return t.skip("Node does not support the existing worker permission flag");
  }
  const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions());
  const worker={child,pending:new Map()};
  const receive=message=>{const callback=worker.pending.get(message.id);worker.pending.delete(message.id);callback?.(message);};
  child.on("message",receive);
  const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exit"});worker.pending.clear();};
  child.once("exit",fail);child.once("error",fail);
  try {
    const response=await sendNativeRequest(worker,{probeOnly:true,connection:{coreVersion:"14.371"}},{timeoutMs:20000,stopWorker:()=>child.kill("SIGKILL")});
    assert.ok(response.result, response.error);
    assert.deepEqual(response.result.before.missing,report.missing);
    assert.deepEqual(response.result.after.missing,report.missing);
    if(Number(process.versions.node.split(".")[0])===26) assert.equal(response.result.after.compatible,true);
  } finally {child.kill("SIGKILL");}
});

test("real worker refuses execution without boot and reports fatal direct/detached startup errors promptly", {timeout:30000}, async t => {
  if (!runtimeCompatibility("14.371").compatible) return t.skip("Foundry 14 features unavailable (expected preflight refusal)");
  let html = "";
  const server=createServer((_req,res)=>{res.setHeader("Content-Type","text/html");res.end(html);});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const connection={coreVersion:"14.371",url:"http://127.0.0.1:"+server.address().port,session:"synthetic",userId:"synthetic"};
  const request = async (payload) => {
    const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions());
    const worker={child,pending:new Map()};
    child.on("message",m=>{const callback=worker.pending.get(m.id);worker.pending.delete(m.id);callback?.(m);});
    const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exited"});worker.pending.clear();};
    child.once("exit",fail);child.once("error",fail);
    try {return await sendNativeRequest(worker,payload,{timeoutMs:5000,stopWorker:()=>child.kill("SIGKILL")});}
    finally {child.kill("SIGKILL");}
  };
  try {
    const premature=await request({connection,request:{kind:"build",apply:true}});
    assert.match(premature.error,/not booted/);
    assert.equal(premature.notStarted,true);
    html='<script>throw new TypeError("synthetic direct failure")</script>';
    const direct=await request({connection,bootOnly:true});
    assert.match(direct.error,/initialization failed at scripts/);
    assert.equal(direct.timeout,undefined);
    html='<script>globalThis.Hooks={once(){},on(){},off(){}};setTimeout(()=>Promise.reject(new Error("synthetic rejection")),10)</script>';
    const detached=await request({connection,bootOnly:true});
    assert.match(detached.error,/initialization failed at ready_hook/);
    assert.equal(detached.timeout,undefined);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("boot refusal clears operation receipt while dispatched mutation timeout retains it", async () => {
  const prior=process.env.SNAPSHOT_DIR;
  const dir=await mkdtemp(join(tmpdir(),"native-runtime-receipts-"));
  process.env.SNAPSHOT_DIR=dir;
  const session={world:{id:"synthetic-runtime"}};
  const timedOut={error:"timeout",timeout:true,transportFailure:"timeout"};
  const pending=async()=>(await readdir(dir)).filter(n=>n.endsWith(".pending"));
  const invoke=phase=>withWorldTransaction(()=>withMutationTransport(session,"native:build",async()=>{throw nativeFailure(timedOut,phase,true);}));
  try {
    await assert.rejects(invoke("boot"),/native_timeout_before_mutation/);
    assert.equal((await pending()).length,0);
    await assert.rejects(invoke("execute"),/reconciliation/);
    assert.equal((await pending()).length,1);
  } finally {
    if(prior===undefined)delete process.env.SNAPSHOT_DIR;else process.env.SNAPSHOT_DIR=prior;
    await rm(dir,{recursive:true,force:true});
  }
});
