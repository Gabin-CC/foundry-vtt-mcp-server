import {validateQualificationConnection} from "../native-client/qualification-boundary.mjs";
import { fork } from "node:child_process";
import {attestQualificationWorker} from "../scripts/character-qualification-network.mjs";
import { fileURLToPath } from "node:url";
import { FOUNDRY } from "./foundry.mjs";
import {loadNativeCatalogue} from "./native-catalogue.mjs";
import { saveSnapshot, finalizeActorSnapshot } from "./snapshots.mjs";
import { captureActorState, sameActorState } from "./actor-progress.mjs";
import { levelFor, LEVEL, isStub } from "./access.mjs";
import { withWorldTransaction, withMutationTransport, nativeRequestMayWrite, notStarted, markTransactionUncertain } from "./world-transaction.mjs";

// A booted headless client costs ~15 s and ~0.7–0.8 GB: keep at most one, for one Foundry user, while it is
// in use. It is reused only for the same user, stopped after an idle delay or a maximum age, and never
// shared between users. Requests are serialized (one native operation at a time on this service).
const IDLE_MS = Number(process.env.FOUNDRY_NATIVE_IDLE_MS) || 120_000;
const MAX_AGE_MS = Number(process.env.FOUNDRY_NATIVE_MAX_AGE_MS) || 600_000;
const REQUEST_MS = 120_000;
const CLIENT_DIR = fileURLToPath(new URL("../native-client/", import.meta.url));
// Its dependencies (jsdom) are regular MCP dependencies, installed by the usual `npm ci` of the deploy.
const MODULES_DIR = fileURLToPath(new URL("../node_modules/", import.meta.url));
// Node >= 25 also gates the network under --permission; older versions do not know the flag.
const NET = process.allowedNodeEnvironmentFlags.has("--allow-net") ? ["--allow-net"] : [];
// Modules whose code the headless client runs: translations only by default. Automation, socket and UI modules
// would otherwise act as one more client of the user (e.g. GM-side automation running twice).
const MODULES = (process.env.FOUNDRY_NATIVE_MODULES ?? "lib-wrapper,babele,dnd5e_fr-FR,foundryvtt-dnd5e-fr")
  .split(",").map(s => s.trim()).filter(Boolean);
// One native operation at a time per service (one worker); the others wait their turn in arrival order, within limits.
const QUEUE_MAX = Number(process.env.FOUNDRY_NATIVE_QUEUE_MAX) || 8;
const QUEUE_WAIT_MS = Number(process.env.FOUNDRY_NATIVE_QUEUE_WAIT_MS) || 180_000;
const queue = createQueue({ max: QUEUE_MAX, waitMs: QUEUE_WAIT_MS });
let current = null;
let sequence = 0;

function stop(worker) {
  if (!worker) return;
  clearTimeout(worker.idle);
  worker.child.kill("SIGKILL");
  if (current === worker) current = null;
}

function spawn(userId, sessionId, role, worldId) {
  const child = fork(new URL("../native-client/worker.mjs", import.meta.url), {
    // Node permission model: module code runs here with Node APIs, so the worker may only read its own
    // directory (no MCP configuration or secrets), write nothing and start no process. Network stays open
    // (it must reach Foundry). Bounded heap: ~0.7–0.8 GB RSS measured with these V8 limits.
    // --allow-worker: the ESM loader hooks (module.register) run on an internal thread, under the same limits.
    execArgv: ["--permission", `--allow-fs-read=${CLIENT_DIR}`, `--allow-fs-read=${MODULES_DIR}`, "--allow-worker", ...NET,
      "--max-old-space-size=640", "--max-semi-space-size=4", "--optimize-for-size"],
    env: { PATH: process.env.PATH, LANG: "C.UTF-8" },
    stdio: ["ignore", "ignore", "ignore", "ipc"]
  });
  const worker = { child, userId, sessionId, role, worldId, started: Date.now(), pending: new Map() };
  child.on("message", message => {
    const pending = worker.pending.get(message?.id);
    if (!pending) return;
    worker.pending.delete(message.id);
    pending(message);
  });
  const fail = () => {
    for (const pending of worker.pending.values()) // Never retried: the worker may have died in the middle of a commit.
      pending({ error: "Native client exited without a result. Verify its dependencies and inspect the actor before retrying a commit." });
    worker.pending.clear();
    if (current === worker) current = null;
  };
  child.once("exit", fail);
  child.once("error", fail);
  return worker;
}

export function sendNativeRequest(worker, payload, { timeoutMs = REQUEST_MS, stopWorker = stop } = {}) {
  return new Promise(resolve => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      worker.pending.delete(id);
      stopWorker(worker);
      resolve({ error: "Native operation timed out. Inspect the actor before retrying a commit.", timeout: true });
    }, timeoutMs);
    worker.pending.set(id, message => { clearTimeout(timer); resolve(message); });
    const failed = () => {
      const pending = worker.pending.get(id);
      if (!pending) return;
      worker.pending.delete(id);
      stopWorker(worker);
      pending({ error: "Native IPC failed; operation outcome uncertain. Inspect Foundry before retrying." });
    };
    try { worker.child.send({ id, ...payload }, error => { if (error) failed(); }); }
    catch { failed(); }
  });
}

// Recovery options: choices_from is an actor ID that the tool handler resolved with the user's own session (only
// actors the user may read); the worker checks the permission again. hp answers hit point steps the record lacks.
function recoveryOptions(args) {
  if (args.choices_from !== undefined && (typeof args.choices_from !== "string" || !/^[A-Za-z0-9]{16}$/.test(args.choices_from))) {
    throw new Error("choices_from must be an actor ID");
  }
  if (args.hp !== undefined && !["avg", "max"].includes(args.hp)) throw new Error('hp must be "avg" or "max"');
  return { recover: args.choices_from, hp: args.hp };
}

export function assertNativeEnabled(session) {
  if (process.env.FOUNDRY_NATIVE_ADVANCEMENT !== "1") {
    throw new Error("The native client is disabled on this MCP service (FOUNDRY_NATIVE_ADVANCEMENT=1 is required): character and game-action tools run only on the native engine.");
  }
  if (!session.session || !session.userId) throw new Error("Authenticated Foundry session required");
}

/** Class spellbook completion (native-client/spellbook.mjs): lists, slots and preparation counts from dnd5e. */
export async function nativeSpellbook(session, args, actor) {
  assertNativeEnabled(session);
  const allowed = new Set(["actor", "choices", "apply", "choices_from"]);
  if (Object.keys(args).some(key => !allowed.has(key))) throw new Error(`Unsupported option for the native spellbook: ${Object.keys(args).filter(key => !allowed.has(key)).join(", ")}`);
  const { recover } = recoveryOptions(args);
  if (args.apply !== undefined && typeof args.apply !== "boolean") throw new Error("apply must be a boolean");
  if (args.choices !== undefined && (typeof args.choices !== "object" || args.choices === null || Array.isArray(args.choices))) {
    throw new Error("choices must be an object");
  }
  return runNative(session, { kind: "spellbook", actorId: actor._id, choices: args.choices ?? {}, apply: args.apply === true, recover });
}

/** New character built natively (native-client/build.mjs): species, background, class levels, spellbook. */
export async function nativeBuild(session, args) {
  assertNativeEnabled(session);
  const allowed = new Set(["name", "class_source", "species_source", "background_source", "level", "abilities", "choices", "apply", "folder",
    "choices_from", "hp"]);
  if (Object.keys(args).some(key => !allowed.has(key))) throw new Error(`Unsupported option for the native build: ${Object.keys(args).filter(key => !allowed.has(key)).join(", ")}`);
  const recovery = recoveryOptions(args);
  const uuid = /^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9_-]+$/;
  for (const key of ["class_source", "species_source", "background_source"]) {
    if ((key === "class_source" || args[key] !== undefined) && (typeof args[key] !== "string" || !uuid.test(args[key]))) {
      throw new Error(`${key} must be a compendium item UUID`);
    }
  }
  if (args.apply !== undefined && typeof args.apply !== "boolean") throw new Error("apply must be a boolean");
  if (args.abilities === null || typeof args.abilities !== "object" || Array.isArray(args.abilities)) throw new Error("abilities must be an object");
  if (args.choices !== undefined && (typeof args.choices !== "object" || args.choices === null || Array.isArray(args.choices))) {
    throw new Error("choices must be an object");
  }
  if (args.folder !== undefined && (typeof args.folder !== "string" || !/^[A-Za-z0-9]{16}$/.test(args.folder))) throw new Error("folder must be a folder ID");
  return runNative(session, { kind: "build", name: args.name, level: args.level ?? 1, abilities: args.abilities, choices: args.choices ?? {},
    apply: args.apply === true, folder: args.folder, ...recovery,
    sources: { class: args.class_source, species: args.species_source, background: args.background_source } });
}

export async function nativeAdvancement(session, args, actor, itemId) {
  assertNativeEnabled(session);
  const allowed = new Set(["actor", "source", "item", "choices", "level", "apply", "choices_from", "hp"]);
  if (Object.keys(args).some(key => !allowed.has(key))) throw new Error(`Unsupported option for native advancement: ${Object.keys(args).filter(key => !allowed.has(key)).join(", ")}`);
  const recovery = recoveryOptions(args);
  if (recovery.recover === actor._id) throw new Error("choices_from must be another character");
  const uuid = args.source?.uuid;
  if (Boolean(args.source) === Boolean(args.item) ||
      (args.source && (typeof uuid !== "string" || !/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9_-]+$/.test(uuid)))) {
    throw new Error("Select one owned class or a compendium item UUID");
  }
  if (args.item && (!Number.isInteger(args.level) || args.level <= 1 || args.level > 20)) {
    throw new Error("Explicit target class level (2–20) required");
  }
  if (args.apply !== undefined && typeof args.apply !== "boolean") throw new Error("apply must be a boolean");
  return runNative(session, { kind: "advancement", actorId: actor._id, sourceUuid: uuid, itemId, choices: args.choices, apply: args.apply === true, level: args.level,
    ...recovery });
}

/**
 * Serialize async operations: each runs after the previous one, in arrival order. At most `max` may wait; one that
 * waits longer than `waitMs` is refused without running (the order of the others is kept).
 */
export function createQueue({ max, waitMs }) {
  let tail = Promise.resolve(), pending = 0;   // operations enqueued and not finished (the running one included)
  return async function enqueue(operation) {
    if (pending > max) throw new Error(`${pending - 1} native operations are already waiting. Retry later.`);
    pending++;
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    let timer;
    const turn = await Promise.race([previous.then(() => true),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), waitMs); timer.unref?.(); })]);
    clearTimeout(timer);
    if (!turn) {
      pending--;
      previous.then(release);
      throw new Error(`Native operation not started: waited more than ${Math.round(waitMs / 1000)} s for the previous ones.`);
    }
    try { return await operation(); } finally { pending--; release(); }
  };
}

function runNative(session, request) {
  return withWorldTransaction(() => queue(() => nativeRequestMayWrite(request)
    ? withMutationTransport(session, "native:" + (request.action ?? request.kind), () => runNativeNow(session, request))
    : runNativeNow(session, request)));
}

async function runNativeNow(session, request) {
  const staging = process.env.FOUNDRY_NATIVE_WORLD_STAGING === "1" &&
    session.world?.id === process.env.FOUNDRY_TEST_WORLD_ID &&
    session.world?.title === process.env.FOUNDRY_TEST_WORLD_TITLE &&
    session.world?.title?.startsWith("[MCP TEST]") && session.world?.coreVersion === "14.371" &&
    process.env.FOUNDRY_TEST_WRITE === "yes" && session.world?.id === process.env.FOUNDRY_TEST_CONFIRM_WORLD_ID;
  let catalogue;
  try { catalogue=await loadNativeCatalogue(session.world?.id); }
  catch { throw notStarted("Native source catalogue invalid or unavailable; no native request sent."); }
  const payload = { connection: { url: FOUNDRY, session: session.session, userId: session.userId, role: session.user?.role, worldId: session.world?.id, modules: MODULES,
    observeCompletion:staging, catalogue, approvedItems:staging?(process.env.FOUNDRY_NATIVE_WORLD_APPROVED_ITEMS??"").split(",").map(x=>x.trim()).filter(Boolean):[] }, request };
  if(process.env.FOUNDRY_CHARACTER_QUALIFICATION_POLICY){
    const policy=JSON.parse(process.env.FOUNDRY_CHARACTER_QUALIFICATION_POLICY);
    validateQualificationConnection(policy,payload.connection);
    if(session.world?.title!==policy.title)throw notStarted("Qualification world title mismatch");
    payload.connection.qualification=policy;
  }
  try {
    if (current && (current.userId !== session.userId || current.sessionId !== session.session || current.role !== session.user?.role || current.worldId !== session.world?.id || Date.now() - current.started > MAX_AGE_MS)) stop(current);
    let message;
    for (let attempt = 0; attempt < 2; attempt++) {
      current ??= spawn(session.userId, session.session, session.user?.role, session.world?.id);
      clearTimeout(current.idle);
      // The worker has no /proc or child-process permission. The trusted parent
      // observes the kernel namespace of its actual child, not a PID from tools.
      const worker=current, policy=payload.connection.qualification;
      let qualificationNetwork;
      if(policy){
        try{qualificationNetwork=attestQualificationWorker(worker.child,policy);}
        catch(error){stop(worker);throw notStarted("Qualification network refused before IPC: "+error.message);}
      }
      message = await sendNativeRequest(worker,policy?{...payload,qualificationNetwork}:payload);
      if(policy&&!message.error){
        try{attestQualificationWorker(worker.child,policy);}
        catch(error){
          stop(worker);
          if(nativeRequestMayWrite(request))markTransactionUncertain();
          throw Error("Qualification network changed or unavailable after IPC; inspect Foundry, do not retry: "+error.message);
        }
      }
      // A lost connection or a client bound elsewhere is restarted once; operation errors are not retried.
      if (nativeRequestMayWrite(request) || !message.notStarted || !message.restart || message.timeout) break;
      stop(current);
    }
    // An action stopped by the worker's headless guard is answered, then its client is replaced (never retried).
    if (message.recycle || message.restart || message.error) stop(current);
    if (message.error) {
      if (message.notStarted && !nativeRequestMayWrite(request)) throw notStarted(message.error + " (operation not started)");
      throw new Error(message.error + " (outcome uncertain; inspect Foundry before retrying)");
    }
    if (!message.result) throw new Error("Missing native result; inspect Foundry before retrying.");
    if(message.completion?.requires_reconciliation)markTransactionUncertain();
    if(message.completion)message.result={...message.result,native_completion:message.completion};
    if (nativeRequestMayWrite(request) && (message.result.status === "error" || message.result.actor?.partial ||
        (Array.isArray(message.result.applied) && message.result.applied.some(row => row.error))))
      markTransactionUncertain();
    return message.result;
  } finally {
    if (current) {
      const worker = current;
      worker.idle = setTimeout(() => stop(worker), IDLE_MS);
      worker.idle.unref?.();
    }
  }
}

/** Native game action (native-client/actions.mjs); its arguments are validated first by src/native-actions.mjs. */
export async function nativeWorldOperation(session, domain, request) {
  assertNativeEnabled(session);
  return runNative(session,{kind:"world",domain,request});
}

export async function nativeOperation(session, request) {
  assertNativeEnabled(session);
  return runNative(session, { ...request, kind: "action" });
}

/**
 * Run a native operation; a commit (apply=true) is wrapped in the MCP's recoverable actor snapshot. Previews and decision rounds write nothing and take no snapshot.
 */
export async function withActorSnapshot(fs, actor, tool, apply, operation) {
  return withWorldTransaction(async () => {
    if (!apply) return operation();
    const read = async () => {
      if (fs.session && typeof fs.alive === "boolean") {
        if (!fs.alive) throw new Error("Foundry session disconnected.");
        const users = await fs.doc("get", "User", { query: { _id: fs.userId } });
        if (Number(users?.find(u => u._id === fs.userId)?.role) !== Number(fs.user?.role))
          throw new Error("Foundry role changed; snapshot observation refused.");
      }
      const fresh = (await fs.doc("get", "Actor", { query: { _id: actor._id } }))?.find(x => x._id === actor._id);
      if (!fresh || isStub(fresh) || levelFor(fresh, { _id: fs.userId, role: fs.user?.role }) < LEVEL.OWNER)
        throw new Error("Actor unavailable or ownership revoked.");
      return fresh;
    };
    const before = captureActorState(await read());
    const snapshot = await saveSnapshot(fs, tool, `${actor.name}: native ${tool}`,
      [{ action: "actor_state", type: "Actor", actor_id: actor._id, before }]);
    // Recheck after durable capture. This detects some external edits, not an atomic server CAS.
    try {
      if (!sameActorState(before, captureActorState(await read())))
        throw new Error("Actor changed during snapshot capture");
    } catch (error) {
      throw notStarted(error.message + "; operation not started. Snapshot: " + snapshot);
    }
    let result;
    try {
      result = await operation();
      if(result?.native_completion?.requires_reconciliation)
        return {...result,snapshot,snapshot_status:"not_finalized",automatic_restore:false,outcome:"uncertain"};
      const after = captureActorState(await read());
      if (["preview", "decision_required", "invalid_decision", "no_change"].includes(result?.status)) {
        if (!sameActorState(before, after)) throw new Error("Non-commit result but actor changed; inspect actor.");
        await finalizeActorSnapshot(snapshot, actor._id, after);
        return { ...result, snapshot, snapshot_status: "observed_no_change", automatic_restore: false };
      }
      if (!["committed", "rested"].includes(result?.status))
        throw new Error("Unexpected native result: " + (result?.status ?? "missing") + "; inspect actor.");
      await finalizeActorSnapshot(snapshot, actor._id, after);
      return { ...result, snapshot, snapshot_status: "observed", automatic_restore: false };
    } catch (error) {
      // Never promote a post-error read to an authoritative post-commit state.
      if (error.outcome === "not_started") throw notStarted(error.message + " Recovery snapshot: " + snapshot);
      markTransactionUncertain();
      throw new Error("Native operation outcome uncertain. Recovery snapshot: " + snapshot + ". Inspect Foundry before retrying. " + error.message);
    }
  });
}
