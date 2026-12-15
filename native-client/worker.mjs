import { bootFoundryClient } from "./foundry-client.mjs";
import { runNativeAdvancement } from "./run.mjs";
import { runSpellbook } from "./spellbook.mjs";
import { runBuild } from "./build.mjs";
import { runAction } from "./actions.mjs";
import { assertRuntimeCompatibility, runtimeCompatibility, expectedMediaRejection } from "./runtime-compatibility.mjs";
import { createBrowserEnvironment } from "./browser-env.mjs";
import { register } from "node:module";

// One headless Foundry client per worker, logged in as one Foundry user. The parent serializes requests, reuses the
// worker only for that same user/session/role/world, and stops it when idle. Requests are answered by id.
// stderr goes to the MCP service journal (operator only), never to MCP clients.

// Browser semantics: a detached rejection in page code is reported, the page keeps running. The requested operation's
// own promise still decides its result. A sandbox (permission model) violation is fatal.
let rejectBoot = null;
process.on("unhandledRejection", reason => {
  if (expectedMediaRejection(reason)) return;
  if (reason?.code !== "ERR_ACCESS_DENIED") { console.error("unhandled rejection:", reason?.stack ?? String(reason)); return; }
  if (rejectBoot) rejectBoot(reason);
  else process.exit(1);
});
process.on("disconnect", () => process.exit(0));

let booted = null;
let identity = null;
let busy = false;

const RUNNERS = new Map([["advancement", runNativeAdvancement], ["spellbook", runSpellbook], ["build", runBuild], ["action", runAction]]);

process.on("message", async ({ id, connection, request, bootOnly, probeOnly }) => {
  if (busy) process.exit(1);
  busy = true;
  let response, started = false, phase = "startup";
  try {
    if (probeOnly === true) {
      // Dependency and permission smoke test (CI, operator diagnostic): no Foundry connection.
      if (booted || request !== undefined || bootOnly) throw new Error("Invalid runtime probe");
      const before = runtimeCompatibility(connection.coreVersion);
      const { dom } = createBrowserEnvironment({ url: "http://127.0.0.1/" });
      const after = runtimeCompatibility(connection.coreVersion);
      register("./http-loader-hooks.mjs", import.meta.url, { data: { origin: "http://127.0.0.1" } });
      dom.window.close();
      response = { id, result: { before, after, memory: process.memoryUsage() } };
    } else {
    if (bootOnly === true) {
      if (booted || request !== undefined) throw new Error("Invalid native boot request");
      assertRuntimeCompatibility(connection.coreVersion);
      identity = { userId: connection.userId, session: connection.session, role: connection.role, worldId: connection.worldId };
      const fatal = new Promise((_, reject) => { rejectBoot = reason => reject(reason); });
      try {
        booted = await Promise.race([bootFoundryClient({ ...connection, allowModules: new Set(connection.modules ?? []),
          onPhase: value => { phase = value; },
          onFatal: error => { if (rejectBoot) rejectBoot(error); else process.exit(1); } }), fatal]);
      } finally { rejectBoot = null; }
    } else {
      if (!booted) throw new Error("Native worker not booted");
      if (connection.userId !== identity.userId || connection.session !== identity.session)
        throw Object.assign(new Error("Native client bound to another user"), { restart: true });
    }
    const game = globalThis.game;
    if (!game?.socket?.connected) throw Object.assign(new Error("Foundry connection lost"), { restart: true });
    if (game.user?.id !== identity.userId ||
        (connection.role !== undefined && Number(game.user.role) !== Number(connection.role)) ||
        (connection.worldId && game.world?.id !== connection.worldId))
      throw Object.assign(new Error("Native session identity, role or world changed."), { restart: true });
    if (bootOnly === true) response = { id, result: { ready: true, metrics: { ...booted.metrics, memory: process.memoryUsage() } } };
    else {
      const run = RUNNERS.get(request?.kind);
      if (!run) throw new Error("Unknown native request kind.");
      started = true;
      response = { id, result: await run(request) };
    }
    }
  } catch (error) {
    if (bootOnly) console.error("native boot failed at " + phase + ":", error?.stack ?? String(error));
    // recycle: an action stopped by its headless guard (a window waiting for a user, a timeout) may have left dnd5e
    // waiting; the parent stops this client after answering, without retrying the operation.
    response = { id,
      error: bootOnly ? (phase === "startup" && error?.code === "native_runtime_incompatible" ? error.message : "Native initialization failed at " + phase + " (details in the server journal)")
        : String(error?.message ?? "Native operation failed"),
      restart: !started && (Boolean(error?.restart) || !globalThis.game?.ready), notStarted: !started, recycle: started || Boolean(error?.recycle) };
  }
  response.memory = process.memoryUsage();
  if (!process.connected) process.exit(1);
  busy = false; // Work is complete before the response is sent; the next request may arrive immediately.
  process.send(response, error => { if (error) process.exit(1); });
});
