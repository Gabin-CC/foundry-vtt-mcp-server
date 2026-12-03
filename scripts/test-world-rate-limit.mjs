// Foundry ≥ 14.371 : la requête socket « world » peut répondre { retryAfter } ; worldData() doit attendre/réutiliser.
import assert from "node:assert/strict";
import test from "node:test";
process.env.WORLD_CACHE_MS = "60000";
const { FoundrySession } = await import("../src/foundry.mjs");

function session(replies) {
  const s = new FoundrySession();
  let calls = 0;
  s.socket = { emit(ev, cb) { assert.equal(ev, "world"); const r = replies[Math.min(calls, replies.length - 1)]; calls++; setTimeout(() => cb(r), 0); } };
  return { s, calls: () => calls };
}

test("worldData rejoue après retryAfter au lieu de renvoyer un monde sans compendium", async () => {
  const { s, calls } = session([{ retryAfter: 20 }, { packs: [{ id: "dnd5e.content24" }] }]);
  const w = await s.worldData();
  assert.equal(w.packs.length, 1);
  assert.equal(calls(), 2);
});

test("worldData réutilise la réponse en cache (pas de seconde requête limitée)", async () => {
  const { s, calls } = session([{ packs: [{ id: "a" }] }, { retryAfter: 4000 }]);
  await s.worldData();
  const w2 = await s.worldData();
  assert.equal(w2.packs[0].id, "a");
  assert.equal(calls(), 1);
});

test("worldData fresh=true sous limitation renvoie la dernière réponse valide", async () => {
  const { s } = session([{ packs: [{ id: "a" }] }, { retryAfter: 4000 }]);
  await s.worldData();
  const w = await s.worldData({ fresh: true });
  assert.equal(w.packs[0].id, "a");
});

test("appels simultanés : une seule requête", async () => {
  const { s, calls } = session([{ packs: [] }]);
  await Promise.all([s.worldData(), s.worldData(), s.worldData()]);
  assert.equal(calls(), 1);
});

test("authorization never returns cached pack permissions when rate limited", async () => {
  const { s, calls } = session([{ packs: [{ id: "before" }] }, { retryAfter: 20 }]);
  await s.worldData();
  await assert.rejects(s.worldData({ requireFresh: true }), /Fresh Foundry pack authorization unavailable/);
  assert.equal(calls(), 4);
});
test("strict authorization retries a throttled response shared with an ordinary caller", async () => {
  const { s, calls } = session([{ packs: [{ id: "before" }] }, { retryAfter: 20 }, { packs: [] }]);
  await s.worldData();
  const [ordinary, strict] = await Promise.all([s.worldData({fresh:true}),s.worldData({requireFresh:true})]);
  assert.equal(ordinary.packs.length,1);
  assert.deepEqual(strict.packs,[]);
  assert.equal(calls(),3);
});
