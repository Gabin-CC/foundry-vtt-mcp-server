import { bootFoundryClient } from "./foundry-client.mjs";
import { runNativeAdvancement } from "./run.mjs";

// Browser semantics: a page reports an unhandled rejection in its console and keeps running. The Foundry
// client rejects some promises with DOM events (e.g. a media file that fails to load); under Node's default
// mode they would kill the worker. The operation itself is awaited below, so its own failures still surface.
process.on("unhandledRejection", () => {});

process.once("message", async ({ connection, request }) => {
  let response;
  try {
    await bootFoundryClient(connection);
    response = { result: await runNativeAdvancement(request) };
  } catch (error) {
    response = { error: error.message };
  }
  process.send(response, () => process.exit(0));
});
