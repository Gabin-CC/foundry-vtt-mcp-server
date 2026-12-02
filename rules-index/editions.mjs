#!/usr/bin/env node
// Complete rules-index/editions.json: classify every selected 5etools source
// by rules edition. The 2024 rules line starts with the Player's Handbook
// (2024), published on 2024-09-17. Earlier books and adventures use the 2014
// rules; a few products from other game lines are only "2014-compatible".
// Existing entries are kept.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { editionsFile, parseOptions, readJson, selectionFile } from "./lib.mjs";

const CUTOFF = "2024-09-17";
const OVERRIDES = Object.freeze({
  "book-wow.json": "2014-compatible",
  "book-xscreenwow.json": "2014-compatible",
  "adventure-dde.json": "2014-compatible",
  "adventure-icc.json": "2014-compatible"
});

const options = parseOptions(process.argv.slice(2), { flags: ["help"], options: { data: "RULES_DATA_DIR" } });
if (options.help || !options.data) {
  process.stdout.write("Usage: node rules-index/editions.mjs --data DIR   (5etools data directory) [RULES_DATA_DIR]\n");
  process.exit(options.help ? 0 : 2);
}
const selection = await readJson(selectionFile);
const editions = await readJson(editionsFile);
for (const kind of ["book", "adventure"]) {
  const catalogue = JSON.parse(await readFile(join(options.data, `${kind}s.json`), "utf8"))[kind];
  for (const entry of catalogue) {
    const file = `${kind}-${entry.id.toLowerCase()}.json`;
    if (!(selection.common[file] || selection.gm[file]) || selection.excluded[file]) continue;
    const fallback = entry.published >= CUTOFF ? "2024" : "2014";
    editions[file] = OVERRIDES[file] || editions[file] || fallback;
  }
}
const ordered = Object.fromEntries(Object.entries(editions).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(editionsFile, `${JSON.stringify(ordered, null, 2)}\n`);
const counts = {};
for (const edition of Object.values(ordered)) counts[edition] = (counts[edition] || 0) + 1;
console.log(`${Object.keys(ordered).length} sources`, counts);
