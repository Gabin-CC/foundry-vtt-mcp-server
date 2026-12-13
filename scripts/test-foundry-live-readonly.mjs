#!/usr/bin/env node
/**
 * Explicitly targeted, strictly read-only production smoke test for Foundry v14.
 * This is NOT a disposable-world write test. It never calls apply=true or
 * creates/deletes a Foundry document, chat message, token or snapshot.
 *
 * Required: FOUNDRY_URL, FOUNDRY_AUTH, FOUNDRY_READONLY_WORLD_ID,
 *           FOUNDRY_READONLY_WORLD_TITLE.
 * Optional: FOUNDRY_READONLY_ACTOR_ID (exact visible character ID),
 *           FOUNDRY_READONLY_TARGET_LEVEL (preview only, single class).
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assertReadonlyWorld, parseFoundryAuth, protectSessionDocuments } from "./integration-guard.mjs";

if (process.argv.length > 2) throw new Error("This read-only harness accepts no arguments or write flags");
if (!process.env.FOUNDRY_URL) throw new Error("Set FOUNDRY_URL explicitly");
const { username, password } = parseFoundryAuth(process.env.FOUNDRY_AUTH);
process.env.NO_LISTEN = "1";
process.env.MCP_LOCALE = "fr";

async function run() {
  let session, temporary;
  try {
    const { FoundrySession } = await import("../src/foundry.mjs");
    session = await FoundrySession.login(username, password);
    if (!session) throw new Error("Foundry login failed (check the configured account)");
    const selected = assertReadonlyWorld(process.env, session.world);
    // Fail closed at the lowest document transport layer, even if a future
    // change accidentally routes a mutating tool through this harness.
    protectSessionDocuments(session, { writes: false });
    temporary = await mkdtemp(path.join(os.tmpdir(), "foundry-mcp-readonly-"));
    process.env.SNAPSHOT_DIR = path.join(temporary, "snapshots");
    const { handleTool } = await import("../src/server.mjs");
    const call = async (name, args = {}) => {
      const answer = await handleTool(session, { name, arguments: args });
      if (answer.isError) throw new Error(`${name}: ${answer.content?.[0]?.text || "unknown error"}`);
      try { return JSON.parse(answer.content?.[0]?.text || ""); }
      catch { throw new Error(`${name} returned a non-JSON result`); }
    };

    const info = await call("world_info");
    assert.equal(info.world.id, selected.id);
    assert.equal(info.world.title, selected.title);
    const packs = await call("list_packs");
    assert.ok(Array.isArray(packs));
    const actors = await call("list_documents", { type: "Actor", limit: 1,
      fields: ["_id", "name", "type"] });
    assert.ok(Array.isArray(actors.documents));
    console.log(`✓ ${selected.title} (Foundry ${info.world.coreVersion}): world, ${packs.length} packs, ${actors.total} visible actors`);

    const actorId = String(process.env.FOUNDRY_READONLY_ACTOR_ID || "").trim();
    const targetLevel = String(process.env.FOUNDRY_READONLY_TARGET_LEVEL || "").trim();
    if (targetLevel && !actorId) throw new Error("FOUNDRY_READONLY_TARGET_LEVEL requires FOUNDRY_READONLY_ACTOR_ID");
    if (!actorId) {
      console.log("○ Set FOUNDRY_READONLY_ACTOR_ID for the actor audit and progression preview");
      return;
    }
    if (!/^[A-Za-z0-9]{16}$/.test(actorId))
      throw new Error("FOUNDRY_READONLY_ACTOR_ID must be an exact 16-character document ID");
    const original = await call("get_document", { type: "Actor", id: actorId });
    assert.equal(original._id, actorId);
    assert.equal(original.type, "character", "The selected smoke-test actor must be a character");
    const sheet = await call("actor_sheet", { actor: actorId });
    assert.ok(typeof sheet.nom === "string" && sheet.nom.length > 0);
    const audit = await call("validate_actor", { actor: actorId });
    assert.equal(audit.read_only, true);
    assert.equal(audit.actor.id, actorId);
    assert.ok(["passed_native_checks", "review", "incomplete", "issues"].includes(audit.status));
    assert.equal(audit.diagnostics.length,
      audit.summary.errors + audit.summary.warnings + audit.summary.unverified);
    console.log(`✓ ${original.name}: actor sheet, validate_actor ${audit.status} ` +
      `(${audit.summary.errors} errors, ${audit.summary.warnings} warnings, ${audit.summary.unverified} unverified)`);

    const classes = original.items?.filter(item => item.type === "class") || [];
    const gear = original.items?.find(item => typeof item.system?.equipped === "boolean");
    if (gear) {
      // Preview only: dnd5e's item documents on an in-memory clone, nothing written.
      const preview = await call("edit_actor", { actor: actorId, equipment: { [gear._id]: !gear.system.equipped } });
      assert.equal(preview.status, "preview");
      assert.equal(preview.changes.length, 1);
      console.log("✓ Equipment change preview (zero writes)");
    }
    if (targetLevel) {
      const level = Number(targetLevel);
      if (!Number.isInteger(level) || level < 2 || level > 20 || classes.length !== 1 ||
          level !== Number(classes[0].system?.levels) + 1)
        throw new Error("FOUNDRY_READONLY_TARGET_LEVEL must be exactly one above the selected single-class level (up to 20)");
      const preview = await call("progress_actor", { actor: actorId, item: classes[0]._id, level, apply: false });
      assert.ok(["preview", "decision_required"].includes(preview.status), JSON.stringify(preview));
      console.log(`✓ Progression preview to level ${level} (zero writes)`);
    }
    const current = await call("get_document", { type: "Actor", id: actorId });
    assert.deepEqual(current, original, "The entire selected character must remain identical after smoke tests");
    console.log("✓ Exact actor state unchanged; read-only socket guard active");
  } finally {
    session?.close();
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
}

try { await run(); }
catch (error) { console.error("Foundry read-only smoke failed:", error.message); process.exitCode = 1; }
