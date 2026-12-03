#!/usr/bin/env node
// Pack an unpacked backup back into LevelDB databases (Foundry MUST be stopped).
//
//   node restore.mjs <backup-world-dir> <new-world-dir> [--passwords-from <old-world-dir>]
//
// <backup-world-dir>  worlds/<world>/ in the backup repository (data/, packs/, world.json...)
// <new-world-dir>     an EMPTY or missing directory; it receives the rebuilt world.
// --passwords-from    a previous copy of the world whose data/users LevelDB still
//                     holds the password hashes. The backup does not contain them:
//                     missing passwords block promotion unless --offline-allow-passwordless is explicitly set.
import fs from "node:fs";
import path from "node:path";
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import { ClassicLevel } from "classic-level";
import { createPasswordRestoreGuard } from "./restore-policy.mjs";

const args = process.argv.slice(2);
const i = args.indexOf("--passwords-from");
const passwordsFrom = i >= 0 ? args.splice(i, 2)[1] : null;
const allowIndex = args.indexOf("--offline-allow-passwordless");
const allowPasswordless = allowIndex >= 0;
if (allowPasswordless) args.splice(allowIndex, 1);
const [src, dest] = args;
if (args.length !== 2 || !src || !dest || (i >= 0 && !passwordsFrom)) {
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

const guard = createPasswordRestoreGuard(hashes);
// Build in a sibling temporary directory, never in the final world path.
// Promotion occurs only after all packs compile and credentials pass the gate.
const final = path.resolve(dest);
fs.mkdirSync(path.dirname(final), { recursive: true });
const staging = fs.mkdtempSync(path.join(path.dirname(final), ".foundry-restore-"));
try {
  for (const entry of fs.readdirSync(src)) {
    if (entry === "data" || entry === "packs") continue;
    fs.cpSync(path.join(src, entry), path.join(staging, entry), { recursive: true });
  }
  for (const group of ["data", "packs"]) {
    const root = path.join(src, group);
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root).sort()) {
      const dir = path.join(root, name);
      if (!fs.statSync(dir).isDirectory()) continue;
      await compilePack(dir, path.join(staging, group, name), { transformEntry: guard.transformEntry });
      console.log(`${group}/${name}: packed`);
    }
  }
  guard.assertSafe({ allowPasswordless });
  if (guard.missing.length) console.warn("OFFLINE ONLY: set passwords for every reported account before opening Foundry.");
  if (fs.existsSync(final)) fs.rmdirSync(final); // refuses a nonempty destination
  fs.renameSync(staging, final);
} finally {
  if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true, force: true });
}
