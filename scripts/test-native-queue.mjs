// Native operations queue: arrival order, bounded waiting, refused when waiting too long.
import test from "node:test";
import assert from "node:assert/strict";
import { createQueue } from "../src/native-advancement.mjs";

const later = (ms, value, log) => () => new Promise(r => setTimeout(() => { log?.push(value); r(value); }, ms));

test("operations run one at a time, in arrival order", async () => {
  const run = createQueue({ max: 8, waitMs: 1000 }), log = [];
  const results = await Promise.all([run(later(30, "a", log)), run(later(5, "b", log)), run(later(1, "c", log))]);
  assert.deepEqual(results, ["a", "b", "c"]);
  assert.deepEqual(log, ["a", "b", "c"]);
});

test("a failed operation does not block the next ones", async () => {
  const run = createQueue({ max: 8, waitMs: 1000 });
  const first = run(async () => { throw new Error("boom"); });
  await assert.rejects(first, /boom/);
  assert.equal(await run(later(1, "ok")), "ok");
});

test("too many waiting, or waiting too long: refused without running", async () => {
  const run = createQueue({ max: 1, waitMs: 20 });
  const slow = run(later(60, "slow"));
  const waiter = run(later(1, "never"));
  await assert.rejects(run(later(1, "extra")), /already waiting/);
  await assert.rejects(waiter, /not started/);
  assert.equal(await slow, "slow");
  assert.equal(await run(later(1, "after")), "after");
});

const { withWorldTransaction } = await import("../src/world-transaction.mjs");
test("a cancelled queued MCP call never starts and does not let a later call overtake the current operation", async () => {
  let open, entered;
  const release = new Promise(resolve => { open = resolve; });
  const began = new Promise(resolve => { entered = resolve; });
  const log = [];
  const first = withWorldTransaction(async () => { log.push("start"); entered(); await release; log.push("finish"); });
  await began;
  const controller = new AbortController();
  const second = withWorldTransaction(async () => log.push("cancelled"), {signal:controller.signal});
  const third = withWorldTransaction(async () => log.push("third"));
  controller.abort();
  await assert.rejects(second,/not started|cancelled/);
  assert.deepEqual(log,["start"]);
  open();
  await Promise.all([first,third]);
  assert.deepEqual(log,["start","finish","third"]);
});
test("an abort after operation entry does not release the lock while the operation drains", async () => {
  let open, entered;
  const release = new Promise(resolve => { open=resolve; });
  const began = new Promise(resolve => { entered=resolve; });
  const controller = new AbortController(), log=[];
  const first=withWorldTransaction(async()=>{entered();await release;log.push("drained");},{signal:controller.signal});
  await began;
  controller.abort();
  const second=withWorldTransaction(async()=>log.push("next"));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(log,[]);
  open();await Promise.all([first,second]);
  assert.deepEqual(log,["drained","next"]);
});
