#!/usr/bin/env node
// Assemble the MCP rules index: SRD 5.2.1 + the selected 5etools books
// (rules for everyone) and adventures (GM-only). See rules-index/README.md.
import { readJson, assembleIndex, writeOutputs, parseOptions, optionalJson, srdIndex,
  selectionFile, editionsFile } from "./lib.mjs";
import { join } from "node:path";
import { validateIndex } from "../src/rules/rules.mjs";

const usage = `Usage: node rules-index/build.mjs --data DIR --rendered DIR --out EMPTY_DIR
       (--srd SRD_PAGES_JSON | --base INDEX_JSON) [--access ACCESS_JSON]

--data DIR       5etools data directory, e.g. Plutonium's module data   [RULES_DATA_DIR]
--rendered DIR   Output directory of rules-index/render.mjs             [RULES_RENDERED_DIR]
--out DIR        New or empty output directory                          [RULES_BUILD_DIR]
--srd FILE       SRD pages written by rules-index/srd.mjs               [RULES_SRD_PAGES]
--base FILE      Previous rules-index.json: keeps its SRD and PDF sources,
                 replaces its 5etools sources                           [RULES_BASE_INDEX]
--access FILE    Previous access.json whose non-5etools entries are kept [RULES_BASE_ACCESS]
--selection FILE Source selection (default rules-index/selection.json)
--editions FILE  Edition classification (default rules-index/editions.json)
`;

const options = parseOptions(process.argv.slice(2), { flags: ["help"], options: {
  data: "RULES_DATA_DIR", rendered: "RULES_RENDERED_DIR", out: "RULES_BUILD_DIR",
  srd: "RULES_SRD_PAGES", base: "RULES_BASE_INDEX", access: "RULES_BASE_ACCESS",
  selection: null, editions: null } });
if (options.help) { process.stdout.write(usage); process.exit(0); }
if (!options.data || !options.rendered || !options.out || Boolean(options.srd) === Boolean(options.base)) {
  process.stderr.write(usage);
  process.exit(2);
}

const base = options.base ? validateIndex(await readJson(options.base)) : srdIndex((await readJson(options.srd)).pages);
const basePolicy = options.access ? await readJson(options.access) : undefined;
const { index, policy, stats, bookPages } = await assembleIndex({ base, basePolicy,
  selection: await readJson(options.selection || selectionFile),
  editions: await readJson(options.editions || editionsFile),
  dataDir: options.data, rendered: options.rendered });
const skipped = await optionalJson(join(options.rendered, "entities-skipped.json"));
const { digest, passages } = await writeOutputs(options.out, { index, policy,
  report: { ...stats, skipped_at_render: skipped } });
const total = bucket => Object.values(stats[bucket]).flatMap(Object.values).reduce((a, b) => a + b, 0);
console.log(index.pages.length, "locators;", passages, "passages; rules-index.json sha256", digest);
console.log(bookPages, "book locators;", total("added"), "entities added;", total("prose_duplicate"),
  "already in the book text;", total("unpaginated"), "without page");
