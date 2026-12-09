import assert from "node:assert/strict";
import { test } from "node:test";
import { book2024 } from "../src/book-sources.mjs";

process.env.NO_LISTEN = "1";
const { handleTool } = await import("../src/server.mjs");
// Fictitious fixtures: generic names, no book text.
const id = n => (n + "0000000000000000").slice(0, 16);
const item = (rules, book, code) => ({ system: { source: { rules, book } }, flags: code ? { plutonium: { source: code } } : {} });

test("the book, not the carrying compendium, decides 2024 provenance", () => {
  assert.deepEqual(book2024(item("2024", "PHB 2024", "XPHB")), { ok: true, book: "PHB 2024" });
  assert.equal(book2024(item("2024", "FRHoF", "FRHoF")).book, "FRHoF");
  assert.equal(book2024(item("2024", "", "XPHB")).ok, true, "an import code alone identifies the book");
  assert.match(book2024(item("2014", "PHB 2024", "XPHB")).reason, /not 2024/);
  assert.match(book2024(item("2024", "", "")).reason, /no identified 2024 book/);
  assert.match(book2024(item("2024", "PHB", "XPHB")).reason, /contradictory/);
  assert.match(book2024(item("2024", "PHB 2024", "XDMG")).reason, /contradictory/);
});

test("an original import embedded on an actor is a book source; a copy of another item is not", async () => {
  const { verifiedSource2024 } = await import("../src/book-sources.mjs");
  const original = { _id: id("origtrait"), name: "Trait", type: "feat", system: { source: { rules: "2024", book: "PHB 2024" } },
    flags: { plutonium: { source: "XPHB" } }, _stats: { compendiumSource: null } };
  const copy = { ...structuredClone(original), _id: id("copytrait"), _stats: { compendiumSource: `Actor.${id("other")}.Item.${id("x")}` } };
  const fs = { async worldData() { return { packs: [] }; },
    async doc(action, type, opts = {}) { return opts.parentUuid === `Actor.${id("holder")}` ? structuredClone([original, copy]) : []; } };
  assert.equal((await verifiedSource2024(fs, `Actor.${id("holder")}.Item.${original._id}`)).ok, true);
  assert.match((await verifiedSource2024(fs, `Actor.${id("holder")}.Item.${copy._id}`)).reason, /copy/);
});

