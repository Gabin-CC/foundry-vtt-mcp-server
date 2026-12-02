#!/usr/bin/env node
// Unpack a COPY of a Foundry world (LevelDB) into one JSON file per primary
// document, with the official @foundryvtt/foundryvtt-cli.
//
//   node unpack.mjs <copied-world-dir> <output-dir> [--keep-passwords]
//
// <copied-world-dir> must be a copy (never the live world: opening a LevelDB
// takes its LOCK). Every LevelDB under data/ and packs/ is unpacked to
// <output-dir>/data/<collection>/ and <output-dir>/packs/<pack>/. Other files of
// the world (world.json, assets/, scenes/...) are copied by backup.sh, not here.
//
// User password hashes (password, passwordSalt) are removed unless
// --keep-passwords is given: restore.mjs carries them over from the live world.
import fs from "node:fs";
import path from "node:path";
import { extractPack } from "@foundryvtt/foundryvtt-cli";

const args = process.argv.slice(2);
const keepPasswords = args.includes("--keep-passwords");
const [src, out] = args.filter(a => !a.startsWith("--"));
if (!src || !out) {
  console.error("usage: node unpack.mjs <copied-world-dir> <output-dir> [--keep-passwords]");
  process.exit(2);
}

const isLevelDB = dir => fs.existsSync(path.join(dir, "CURRENT"));
const safe = s => String(s).replace(/[^a-zA-Z0-9À-ÿ._-]+/g, "_").slice(0, 80);

// Stable, readable file names: "<name>_<id>.json", or "<id>.json" without a name.
const transformName = doc => {
  const label = doc.name ?? doc.key;
  return `${label ? `${safe(label)}_` : ""}${doc._id}.json`;
};

const transformEntry = keepPasswords ? undefined : (doc, { documentType } = {}) => {
  if (documentType === "User") { delete doc.password; delete doc.passwordSalt; }
};

let total = 0;
for (const group of ["data", "packs"]) {
  const root = path.join(src, group);
  if (!fs.existsSync(root)) continue;
  for (const name of fs.readdirSync(root).sort()) {
    const db = path.join(root, name);
    if (!fs.statSync(db).isDirectory()) continue;
    if (!isLevelDB(db)) { console.warn(`<4>skip ${group}/${name}: not a LevelDB`); continue; }
    const dest = path.join(out, group, name);
    await extractPack(db, dest, { clean: true, jsonOptions: { space: 2 }, transformName, transformEntry });
    const n = fs.readdirSync(dest).length;
    total += n;
    console.log(`${group}/${name}: ${n} documents`);
  }
}
console.log(`unpacked ${total} documents`);
