#!/usr/bin/env node
// Pack an unpacked backup back into LevelDB databases (Foundry MUST be stopped).
//
//   node restore.mjs <backup-world-dir> <new-world-dir> [--passwords-from <old-world-dir>]
//
// <backup-world-dir>  worlds/<world>/ in the backup repository (data/, packs/, world.json...)
// <new-world-dir>     an EMPTY or missing directory; it receives the rebuilt world.
// --passwords-from    a previous copy of the world whose data/users LevelDB still
//                     holds the password hashes. The backup does not contain them:
//                     users not found there get NO password and are listed.
import fs from "node:fs";
import path from "node:path";
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import { ClassicLevel } from "classic-level";

const args = process.argv.slice(2);
const i = args.indexOf("--passwords-from");
const passwordsFrom = i >= 0 ? args.splice(i, 2)[1] : null;
const [src, dest] = args;
if (!src || !dest || (i >= 0 && !passwordsFrom)) {
  console.error("usage: node restore.mjs <backup-world-dir> <new-world-dir> [--passwords-from <old-world-dir>]");
  process.exit(2);
}
if (fs.existsSync(dest) && fs.readdirSync(dest).length) {
  console.error(`refusing: ${dest} is not empty`);
  process.exit(1);
}

// Old password hashes, by user id.
const hashes = new Map();
if (passwordsFrom) {
  const db = new ClassicLevel(path.join(passwordsFrom, "data", "users"),
    { keyEncoding: "utf8", valueEncoding: "json", createIfMissing: false });
  for await (const [, u] of db.iterator()) {
    if (u.password) hashes.set(u._id, { password: u.password, passwordSalt: u.passwordSalt });
  }
  await db.close();
}

const noPassword = [];
const transformEntry = (doc, { documentType } = {}) => {
  if (documentType !== "User" || doc.password) return;
  const h = hashes.get(doc._id);
  if (h) Object.assign(doc, h);
  else noPassword.push(doc.name);
};

// Copy everything that is not an unpacked database (world.json, assets/, scenes/...).
fs.mkdirSync(dest, { recursive: true });
for (const entry of fs.readdirSync(src)) {
  if (entry === "data" || entry === "packs") continue;
  fs.cpSync(path.join(src, entry), path.join(dest, entry), { recursive: true });
}

for (const group of ["data", "packs"]) {
  const root = path.join(src, group);
  if (!fs.existsSync(root)) continue;
  for (const name of fs.readdirSync(root).sort()) {
    const dir = path.join(root, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    await compilePack(dir, path.join(dest, group, name), { transformEntry });
    console.log(`${group}/${name}: packed`);
  }
}
if (noPassword.length) {
  console.warn(`WARNING: no password hash for ${noPassword.length} user(s): ${noPassword.join(", ")}`);
  console.warn("They can log in WITHOUT a password: set one in Foundry (Configure Players) before opening the world to players.");
}
