import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import {runtimeCompatibility, assertRuntimeCompatibility, expectedMediaRejection} from "../native-client/runtime-compatibility.mjs";
import {nativeFailure, nativeWorkerOptions, sendNativeRequest} from "../src/native-advancement.mjs";

test("Foundry 14 preflight refuses absent upsert APIs without modifying globals", () => {
  const realm = { ...globalThis, Map: class {}, fetch, structuredClone, AbortSignal, Headers };
  const report = runtimeCompatibility("14.371", realm);
  assert.equal(report.compatible, false);
  assert.ok(report.missing.includes("Map.prototype.getOrInsert"));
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
