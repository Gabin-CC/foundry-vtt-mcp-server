import { fork } from "node:child_process";
import { FOUNDRY } from "./foundry.mjs";

let running = false;

export async function nativeAdvancement(session, args, actor, itemId) {
  if (process.env.FOUNDRY_NATIVE_ADVANCEMENT !== "1") {
    throw new Error("The native advancement client is disabled on this MCP service.");
  }
  if (!session.session || !session.userId) throw new Error("Authenticated Foundry session required");
  const allowed = new Set(["actor", "engine", "source", "item", "choices", "level", "apply"]);
  if (Object.keys(args).some(key => !allowed.has(key))) throw new Error("Unsupported option for native advancement");
  const uuid = args.source?.uuid;
  if (Boolean(args.source) === Boolean(args.item) ||
      (args.source && (typeof uuid !== "string" || !/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9_-]+$/.test(uuid)))) {
    throw new Error("Select one owned class or a compendium item UUID");
  }
  if (args.item && (!Number.isInteger(args.level) || args.level <= 1 || args.level > 20)) {
    throw new Error("Explicit target class level (2–20) required");
  }
  if (args.apply !== undefined && typeof args.apply !== "boolean") throw new Error("apply must be a boolean");
  if (running) throw new Error("Another native advancement client is running. Retry after it completes.");
  running = true;
  try {
    return await new Promise((resolve, reject) => {
      const worker = fork(new URL("../native-client/worker.mjs", import.meta.url), {
        // Bounded heap: the headless client measured ~0.7–0.8 GB RSS with these V8 limits.
        execArgv: ["--max-old-space-size=640", "--max-semi-space-size=4", "--optimize-for-size"],
        env: { PATH: process.env.PATH, LANG: "C.UTF-8" },
        stdio: ["ignore", "ignore", "ignore", "ipc"]
      });
      const timeout = setTimeout(() => {
        worker.kill("SIGKILL");
        reject(new Error("Native operation timed out. Inspect the actor before retrying a commit."));
      }, 120_000);
      worker.once("error", reject);
      worker.once("exit", () => {
        clearTimeout(timeout);
        reject(new Error("Native client exited without a result. Verify its dependencies and inspect the actor before retrying a commit."));
      });
      worker.once("message", message => {
        if (message.error) reject(new Error(message.error));
        else resolve(message.result);
      });
      worker.send({
        connection: { url: FOUNDRY, session: session.session, userId: session.userId },
        request: { actorId: actor._id, sourceUuid: uuid, itemId, choices: args.choices, apply: args.apply === true, level: args.level }
      });
    });
  } finally { running = false; }
}
