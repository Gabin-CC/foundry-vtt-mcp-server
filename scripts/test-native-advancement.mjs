// Native advancement entry point: disabled by default, strict arguments, no worker started on bad input.
import test from "node:test";
import assert from "node:assert/strict";
import { nativeAdvancement, nativeSpellbook, nativeBuild, engineOf } from "../src/native-advancement.mjs";

const session = { session: "s", userId: "u" };
const actor = { _id: "a" };
const CLASS = "Compendium.dnd5e.classes24.Item.phbclcCleric0000";

test("refused unless the service enables it", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeAdvancement(session, { actor: "a", engine: "native", source: { uuid: CLASS } }, actor), /disabled/);
});

test("arguments are validated before any worker starts", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    const bad = [
      [{ actor: "a", engine: "native", source: { uuid: CLASS }, replay_from: "b" }, /Unsupported option/],
      [{ actor: "a", engine: "native" }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", engine: "native", source: { uuid: "Item.abc" } }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", engine: "native", source: { uuid: CLASS }, item: "c" }, /Select one owned class or a compendium item UUID/],
      [{ actor: "a", engine: "native", item: "c", level: 1 }, /Explicit target class level/],
      [{ actor: "a", engine: "native", item: "c", level: 21 }, /Explicit target class level/],
      [{ actor: "a", engine: "native", source: { uuid: CLASS }, apply: "yes" }, /apply must be a boolean/],
      [{ actor: "a", engine: "native", source: { uuid: CLASS }, choices_from: "Aurel" }, /choices_from must be an actor ID/],
      [{ actor: "a", engine: "native", source: { uuid: CLASS }, hp: "roll" }, /hp must be "avg" or "max"/]
    ];
    for (const [args, error] of bad) await assert.rejects(nativeAdvancement(session, args, actor, "c"), error);
    await assert.rejects(nativeAdvancement({}, { actor: "a", engine: "native", source: { uuid: CLASS } }, actor), /Authenticated Foundry session/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("native spellbook: disabled by default and strict arguments", async () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  await assert.rejects(nativeSpellbook(session, { actor: "a", engine: "native" }, actor), /disabled/);
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    await assert.rejects(nativeSpellbook(session, { actor: "a", engine: "native", level: 3 }, actor), /Unsupported option/);
    await assert.rejects(nativeSpellbook(session, { actor: "a", engine: "native", apply: 1 }, actor), /apply must be a boolean/);
    await assert.rejects(nativeSpellbook(session, { actor: "a", engine: "native", choices: ["x"] }, actor), /choices must be an object/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("native build: strict sources and arguments", async () => {
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    const ok = { name: "X", engine: "native", class_source: CLASS, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
    await assert.rejects(nativeBuild(session, { ...ok, class_source: "Item.x" }), /class_source must be a compendium item UUID/);
    await assert.rejects(nativeBuild(session, { ...ok, species_source: 3 }), /species_source must be a compendium item UUID/);
    await assert.rejects(nativeBuild(session, { ...ok, abilities: null }), /abilities must be an object/);
    await assert.rejects(nativeBuild(session, { ...ok, spells: "all" }), /Unsupported option/);
    await assert.rejects(nativeBuild(session, { ...ok, folder: "../x" }), /folder must be a folder ID/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});

test("engine: native by default when the service enables it, legacy otherwise; explicit values kept", () => {
  delete process.env.FOUNDRY_NATIVE_ADVANCEMENT;
  assert.equal(engineOf({}), "legacy");
  assert.equal(engineOf({ engine: "native" }), "native");
  process.env.FOUNDRY_NATIVE_ADVANCEMENT = "1";
  try {
    assert.equal(engineOf({}), "native");
    assert.equal(engineOf({ engine: "legacy" }), "legacy");
    assert.throws(() => engineOf({ engine: "auto" }), /Unknown engine/);
  } finally { delete process.env.FOUNDRY_NATIVE_ADVANCEMENT; }
});
