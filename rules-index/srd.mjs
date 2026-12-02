#!/usr/bin/env node
// Extract the official English SRD 5.2.1 PDF into page records for build.mjs.
// The PDF must match the pinned SHA-256: no other content is ever attributed
// to the SRD. Requires Poppler's pdftotext.
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { SOURCE, SOURCE_SHA256 } from "../src/rules/rules.mjs";
import { parseOptions, sha256, srdIndex, srdPagesFromText, SRD_PAGES_FILENAME } from "./lib.mjs";

const usage = `Usage: node rules-index/srd.mjs --out FILE [--pdf SRD_CC_v5.2.1.pdf] [--cache DIR]

--out FILE    Output page file for build.mjs --srd             [RULES_SRD_PAGES]
--pdf FILE    Local copy of the official PDF (no download)     [RULES_SRD_PDF]
--cache DIR   Keeps/reuses srd-5.2.1-en.pdf when downloading   [RULES_SRD_CACHE]
`;
const MAX_BYTES = 35_000_000;
const options = parseOptions(process.argv.slice(2), { flags: ["help"],
  options: { out: "RULES_SRD_PAGES", pdf: "RULES_SRD_PDF", cache: "RULES_SRD_CACHE" } });
if (options.help) { process.stdout.write(usage); process.exit(0); }
if (!options.out) { process.stderr.write(usage); process.exit(2); }

const cached = options.cache ? join(options.cache, "srd-5.2.1-en.pdf") : null;
let pdf = options.pdf ? await readFile(options.pdf)
  : cached ? await readFile(cached).catch(() => null) : null;
if (!pdf || (!options.pdf && sha256(pdf) !== SOURCE_SHA256)) {
  console.log("Downloading the official SRD 5.2.1 PDF");
  const response = await fetch(SOURCE, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`SRD download failed (HTTP ${response.status})`);
  pdf = Buffer.from(await response.arrayBuffer());
}
if (pdf.length > MAX_BYTES || pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("Not a valid-sized PDF");
if (sha256(pdf) !== SOURCE_SHA256) {
  throw new Error("The PDF differs from the pinned official SRD 5.2.1; refusing to attribute its content.");
}
let input = options.pdf;
const temporary = !input && !options.cache ? await mkdtemp(join(tmpdir(), "srd-")) : null;
if (!input) {
  const directory = options.cache || temporary;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  input = join(directory, "srd-5.2.1-en.pdf");
  await writeFile(input, pdf, { mode: 0o600 });
}
let stdout;
try {
  // -raw keeps the reading order of the two-column pages; -layout interleaves them.
  ({ stdout } = await promisify(execFile)("pdftotext", ["-raw", "-enc", "UTF-8", input, "-"],
    { encoding: "utf8", maxBuffer: 80 * 1024 * 1024, timeout: 120000 }));
} finally {
  if (temporary) await rm(temporary, { recursive: true, force: true });
}
const index = srdIndex(srdPagesFromText(stdout));
await writeFile(options.out, JSON.stringify(index), { mode: 0o600 });
console.log(`${index.pages.length} SRD pages -> ${options.out} (default name: ${SRD_PAGES_FILENAME})`);
