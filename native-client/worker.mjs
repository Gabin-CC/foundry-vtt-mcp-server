import { bootFoundryClient } from "./foundry-client.mjs";
import { runNativeAdvancement } from "./run.mjs";
import { runSpellbook } from "./spellbook.mjs";
import { runBuild } from "./build.mjs";
import { runAction } from "./actions.mjs";

// Browser semantics: a page reports an unhandled rejection in its console and keeps running. The Foundry
// client rejects some promises with DOM events (e.g. a media file that fails to load); under Node's default
// mode they would kill the worker. The operation itself is awaited below, so its own failures still surface.
process.on("unhandledRejection", () => {});

// One headless client per worker, bound to the Foundry user it booted as. The parent serializes requests,
// reuses the worker only for that same user, and stops it when idle. Requests are answered by id.
let booted = null;
let userId = null;
let sessionId = null;

process.on("message", async ({ id, connection, request }) => {
  let response, started = false;
  try {
    if (!booted) {
      userId = connection.userId;
      sessionId = connection.session;
      booted = bootFoundryClient({ ...connection, allowModules: new Set(connection.modules ?? []) });
    } else if (connection.userId !== userId || connection.session !== sessionId) {
      throw Object.assign(new Error("Native client bound to another user"), { restart: true });
    }
    await booted;
    if (!globalThis.game?.socket?.connected) throw Object.assign(new Error("Foundry connection lost"), { restart: true });
    const run = new Map([["advancement", runNativeAdvancement], ["spellbook", runSpellbook], ["build", runBuild], ["action", runAction]]).get(request.kind);
    if (!run) throw new Error("Unknown native request kind.");
    if (globalThis.game?.user?.id !== userId ||
        (connection.role !== undefined && Number(globalThis.game.user.role) !== Number(connection.role)) ||
        (connection.worldId && globalThis.game.world?.id !== connection.worldId))
      throw Object.assign(new Error("Native session identity, role or world changed."), { restart: true });
    started = true;
    response = { id, result: await run(request) };
  } catch (error) {
    // recycle: an action stopped by its headless guard (a window waiting for a user, a timeout) may have left dnd5e
    // waiting; the parent stops this client after answering, without retrying the operation.
    response = { id, error: error.message, restart: !started && (Boolean(error.restart) || !globalThis.game?.ready), notStarted: !started, recycle: started || Boolean(error.recycle) };
  }
  process.send(response);
});
