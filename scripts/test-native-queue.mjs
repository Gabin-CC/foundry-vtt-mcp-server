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
