// Native advancement entry point: disabled by default, strict arguments, no worker started on bad input.
import test from "node:test";
import assert from "node:assert/strict";
import { nativeAdvancement, nativeSpellbook, nativeBuild } from "../src/native-advancement.mjs";

const session = { session: "s", userId: "u" };
const actor = { _id: "a" };
const CLASS = "Compendium.dnd5e.classes24.Item.phbclcCleric0000";

test("refused unless the service enables it", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeAdvancement(session, { actor: "a", source: { uuid: CLASS } }, actor), /disabled/);
});

test("arguments are validated before any worker starts", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    const bad = [
      [{ actor: "a", source: { uuid: CLASS }, replay_from: "b" }, /Unsupported option/],
      [{ actor: "a" }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", source: { uuid: "Item.abc" } }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", source: { uuid: CLASS }, item: "c" }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", item: "c", level: 1 }, /Explicit target class level/],
      [{ actor: "a", item: "c", level: 21 }, /Explicit target class level/],
      [{ actor: "a", source: { uuid: CLASS }, apply: "yes" }, /apply must be a boolean/],
      [{ actor: "a", source: { uuid: CLASS }, choices_from: "Some Name" }, /choices_from must be an actor ID/],
      [{ actor: "a", source: { uuid: CLASS }, hp: "roll" }, /hp must be "avg" or "max"/]
    ];
    for (const [args, error] of bad) await assert.rejects(nativeAdvancement(session, args, actor, "c"), error);
    await assert.rejects(nativeAdvancement({}, { actor: "a", source: { uuid: CLASS } }, actor), /Authenticated Foundry session/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("native spellbook: disabled by default and strict arguments", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeSpellbook(session, { actor: "a" }, actor), /disabled/);
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    await assert.rejects(nativeSpellbook(session, { actor: "a", level: 3 }, actor), /Unsupported option/);
    await assert.rejects(nativeSpellbook(session, { actor: "a", apply: 1 }, actor), /apply must be a boolean/);
    await assert.rejects(nativeSpellbook(session, { actor: "a", choices: ["x"] }, actor), /choices must be an object/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("native build: strict sources and arguments", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    const ok = { name: "X", class_source: CLASS, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
    await assert.rejects(nativeBuild(session, { ...ok, class_source: "Item.x" }), /class_source must be a compendium item UUID/);
    await assert.rejects(nativeBuild(session, { ...ok, species_source: 3 }), /species_source must be a compendium item UUID/);
    await assert.rejects(nativeBuild(session, { ...ok, abilities: null }), /abilities must be an object/);
    await assert.rejects(nativeBuild(session, { ...ok, spells: "all" }), /Unsupported option/);
    await assert.rejects(nativeBuild(session, { ...ok, folder: "../x" }), /folder must be a folder ID/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("the engine parameter is gone: no legacy fallback can be selected", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    for (const engine of ["legacy", "native"]) {
      await assert.rejects(nativeAdvancement(session, { actor: "a", engine, source: { uuid: CLASS } }, actor), /Unsupported option.*engine/);
      await assert.rejects(nativeSpellbook(session, { actor: "a", engine }, actor), /Unsupported option.*engine/);
    }
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});
