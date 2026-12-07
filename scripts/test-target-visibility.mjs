// Players target like in Foundry (visible tokens of the scenes they can look at, actors they can observe) and
// read target results as dnd5e's visibility settings allow; GMs keep full access.
import test from "node:test";
import assert from "node:assert/strict";
import { resolveTarget, redactRow } from "../src/targets.mjs";

const id = c => c.repeat(16);
const PLAYER = { _id: id("p"), role: 1 };
const GM = { _id: id("g"), role: 4 };
const world = {
  Scene: [{ _id: id("A"), name: "Active", active: true }, { _id: id("B"), name: "Elsewhere", active: false }],
  Combat: [],
  Actor: [
    { _id: id("n"), name: "Ogre", ownership: { default: 0 }, system: { attributes: { hp: { value: 59 } } } },
    { _id: id("h"), name: "Heroine", ownership: { default: 0, [PLAYER._id]: 3 }, system: { attributes: { hp: { value: 20 } } } }
  ],
  Token: {
    [id("A")]: [
      { _id: id("1"), name: "Ogre", actorId: id("n"), actorLink: true, hidden: false },
      { _id: id("2"), name: "Lurker", actorId: id("n"), actorLink: true, hidden: true },
      { _id: id("3"), name: "Heroine", actorId: id("h"), actorLink: true, hidden: false }
    ],
    [id("B")]: [{ _id: id("4"), name: "Far Ogre", actorId: id("n"), actorLink: true, hidden: false }]
  }
};
const fs = { doc: async (action, type, op = {}) => {
  if (type === "Token") return world.Token[op.parentUuid.split(".")[1]] ?? [];
  const list = world[type] ?? [];
  return op.query?._id ? list.filter(d => d._id === op.query._id) : list;
} };

test("a player only targets visible tokens of the active or combat scenes", async () => {
  const ogre = await resolveTarget(fs, "Ogre", { viewer: PLAYER });
  assert.equal(ogre.uuid, `Scene.${id("A")}.Token.${id("1")}`);
  assert.equal(ogre.observed, false);
  assert.equal((await resolveTarget(fs, "Heroine", { viewer: PLAYER })).observed, true);
  await assert.rejects(resolveTarget(fs, "Lurker", { viewer: PLAYER }), /introuvable|not found/i);
  await assert.rejects(resolveTarget(fs, id("2"), { viewer: PLAYER }), /introuvable|not found/i);
  await assert.rejects(resolveTarget(fs, `Scene.${id("A")}.Token.${id("2")}`, { viewer: PLAYER }), /introuvable|not found/i);
  await assert.rejects(resolveTarget(fs, id("4"), { viewer: PLAYER }), /introuvable|not found/i);
  await assert.rejects(resolveTarget(fs, `Scene.${id("B")}.Token.${id("4")}`, { viewer: PLAYER }), /introuvable|not found/i);
});

test("a player references only actors they can observe", async () => {
  await assert.rejects(resolveTarget(fs, `Actor.${id("n")}`, { viewer: PLAYER }), /introuvable|not found/i);
  assert.equal((await resolveTarget(fs, `Actor.${id("h")}`, { viewer: PLAYER })).observed, true);
});

test("the GM keeps full targeting", async () => {
  assert.equal((await resolveTarget(fs, "Lurker", { viewer: GM })).observed, true);
  assert.equal((await resolveTarget(fs, id("4"), { viewer: GM })).scene._id, id("B"));
  assert.equal((await resolveTarget(fs, `Actor.${id("n")}`, { viewer: GM })).label, "Ogre");
});

test("results on unobserved targets follow dnd5e's visibility settings", () => {
  const row = { cible: "Ogre", uuid: "u", pv: "59/59", ca: 11, attaque: "17 contre CA 11 : touché",
    sauvegarde: "CON 4 contre DD 14 : ratée", degats: 7, detail_degats: "7 feu (résistance)", effets: ["Brûlure"] };
  const res = { attack: { total: 17, crit: false } };
  assert.deepEqual(redactRow(row, { attack: "none", challenge: "player" }, res), { cible: "Ogre", uuid: "u", attaque: "17" });
  assert.deepEqual(redactRow(row, { attack: "hideAC", challenge: "player" }, res), { cible: "Ogre", uuid: "u", attaque: "17 : touché" });
  assert.deepEqual(redactRow(row, { attack: "all", challenge: "all" }, res),
    { cible: "Ogre", uuid: "u", attaque: "17 contre CA 11 : touché", sauvegarde: "CON 4 contre DD 14 : ratée" });
});
