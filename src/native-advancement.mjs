import {validateQualificationConnection} from "../native-client/qualification-boundary.mjs";
import { fork } from "node:child_process";
import {attestQualificationWorker} from "../scripts/character-qualification-network.mjs";
import { assertRuntimeCompatibility } from "../native-client/runtime-compatibility.mjs";
import { fileURLToPath } from "node:url";
import {nativeQualificationLoaderEnv} from "./native-runtime-loader.mjs";
import { FOUNDRY } from "./foundry.mjs";
import {validateSourceMode} from "../native-client/source-policy.mjs";
import {loadNativeCatalogue} from "./native-catalogue.mjs";
import { saveSnapshot, finalizeActorSnapshot } from "./snapshots.mjs";
import { captureActorState, sameActorState } from "./actor-progress.mjs";
import { levelFor, LEVEL, isStub } from "./access.mjs";
import { mutationNeedsReconciliation } from "./mutation-outcome.mjs";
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
let retiring = null;
const RETIRE_MS = 5_000;

function stop(worker) {
  if (!worker) return;
  clearTimeout(worker.idle);
  if (current === worker) current = null;
  if (worker.closed || worker.stopping) return;
  worker.stopping = true;
  const waiting = worker.exited;
  retiring = waiting;
  waiting.then(() => { if (retiring === waiting) retiring = null; });
  try { worker.child.kill("SIGKILL"); } catch { /* No new worker until exit is confirmed. */ }
}

async function awaitRetirement() {
  if (!retiring) return;
  let timer;
  try {
    await Promise.race([retiring, new Promise((_, reject) => {
      timer = setTimeout(() => reject(notStarted("[native_worker_not_retired] Previous worker exit not confirmed; no operation dispatched.")), RETIRE_MS);
    })]);
  } finally { clearTimeout(timer); }
}

// Shared by the real fork and the operator/CI dependency smoke test. Do not relax these flags.
export function nativeWorkerOptions({qualification=false}={}) {
  return {
    execArgv: ["--permission", `--allow-fs-read=${CLIENT_DIR}`, `--allow-fs-read=${MODULES_DIR}`, "--allow-worker", ...NET,
      "--max-old-space-size=640", "--max-semi-space-size=4", "--optimize-for-size"],
    env: { PATH: process.env.PATH, LANG: "C.UTF-8", ...nativeQualificationLoaderEnv(qualification) },
    // stderr goes to the service journal (private to the server operator), never to MCP clients.
    stdio: ["ignore", "ignore", "pipe", "ipc"]
  };
}

function spawn(userId, sessionId, role, worldId, qualification) {
  const child = fork(new URL("../native-client/worker.mjs", import.meta.url), nativeWorkerOptions({qualification}));
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", chunk => {
    for (const line of String(chunk).split("\n")) if (line.trim()) process.stderr.write("[native-worker] " + line.slice(0, 4000) + "\n");
  });
  let exited;
  const worker = { child, userId, sessionId, role, worldId, qualification, started: Date.now(), pending: new Map(),
    exited: new Promise(resolve => { exited = resolve; }), closed: false, ready: false };
  child.on("message", message => {
    const pending = worker.pending.get(message?.id);
    if (!pending) return;
    worker.pending.delete(message.id);
    pending(message);
  });
  const fail = (cause) => {
    for (const pending of worker.pending.values())
      pending({ error: "Native client exited without a result.", transportFailure: cause });
    worker.pending.clear();
  };
  const closed = () => {
    worker.closed = true;
    clearTimeout(worker.idle);
    if (current === worker) current = null;
    exited();
  };
  child.once("exit", (code, signal) => { fail(signal ? "signal" : "exit"); closed(); });
  child.once("error", () => { fail("process_error"); if (!child.pid) closed(); else stop(worker); });
  child.once("disconnect", () => { fail("disconnect"); stop(worker); });
  return worker;
}

export function sendNativeRequest(worker, payload, { timeoutMs = REQUEST_MS, stopWorker = stop } = {}) {
  return new Promise(resolve => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      worker.pending.delete(id);
      stopWorker(worker);
      resolve({ error: "Native operation timed out.", timeout: true, transportFailure: "timeout" });
    }, timeoutMs);
    worker.pending.set(id, message => { clearTimeout(timer); resolve(message); });
    const failed = () => {
      const pending = worker.pending.get(id);
      if (!pending) return;
      worker.pending.delete(id);
      stopWorker(worker);
      pending({ error: "Native IPC failed.", transportFailure: "ipc" });
    };
    try { worker.child.send({ ...payload, id }, error => { if (error) failed(); }); }
    catch { failed(); }
  });
}

// Boot receives no executable request, but initialization can have its own effects.
// A failed boot IPC is not evidence that no persistent write took place.
export function nativeFailure(message, phase, mayWrite) {
  if (phase === "boot_dispatched") return Object.assign(
    new Error("[native_boot_effects_uncertain] " + message.error + " (requested operation not dispatched; initialization effects unverified; inspect Foundry before retrying)"),
    { code: "native_boot_effects_uncertain", outcome: "uncertain", requestedOperationDispatched: false });
  if (phase === "boot") {
    const code = message.timeout ? (mayWrite ? "native_timeout_before_mutation" : "native_startup_timeout") : "native_startup_failed";
    return Object.assign(notStarted(`[${code}] ${message.error} (operation not dispatched)`), { code });
  }
  if (mayWrite) return Object.assign(new Error("[native_mutation_uncertain] " + message.error + " (outcome uncertain; inspect Foundry before retrying)"), { code: "native_mutation_uncertain", outcome: "uncertain" });
  if (message.notStarted && !message.transportFailure) return notStarted("[native_pre_execution_refused] " + message.error);
  const code = message.timeout ? "native_read_timeout" : "native_read_failed";
  return Object.assign(new Error(`[${code}] ${message.error}`), { code, outcome: "read_failed" });
}

function diagnostic(phase, metrics) {
  if (process.env.FOUNDRY_NATIVE_DIAGNOSTICS === "1")
    console.error(JSON.stringify({ native_runtime: phase, ...metrics }));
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

export async function nativeAdvancement(session, args, actor, itemId, {learnSpells} = {}) {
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
  if(learnSpells!==undefined&&(!itemId||!args.item||args.source||
      !Array.isArray(learnSpells)||!(learnSpells.length===2||learnSpells.length===0&&args.apply!==true)||
      new Set(learnSpells).size!==learnSpells.length||
      learnSpells.some(u=>typeof u!=="string"||!/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9_-]+$/.test(u))))
    throw Error("learn_spells requires an owned class and two distinct compendium Item UUIDs (or [] for preview options)");
  return runNative(session, { kind: "advancement", actorId: actor._id, sourceUuid: uuid, itemId, choices: args.choices, apply: args.apply === true, level: args.level,
    ...(learnSpells!==undefined?{learnSpells}:{}),...recovery });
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

// A mutating request already owns its transport receipt. For a cold read,
// reserve the same durable world marker around initialization. This is boot
// acknowledgement, not evidence that initialization performed zero writes.
export function runNativeBootWithReceipt(session, mayWrite, initialize) {
  return mayWrite ? initialize() : withMutationTransport(session, "native:boot", initialize);
}

async function runNativeNow(session, request) {
  const staging = process.env.FOUNDRY_NATIVE_WORLD_STAGING === "1" &&
    session.world?.id === process.env.FOUNDRY_TEST_WORLD_ID &&
    session.world?.title === process.env.FOUNDRY_TEST_WORLD_TITLE &&
    session.world?.title?.startsWith("[MCP TEST]") && session.world?.coreVersion === "14.371" &&
    process.env.FOUNDRY_TEST_WRITE === "yes" && session.world?.id === process.env.FOUNDRY_TEST_CONFIRM_WORLD_ID;
  let catalogue,sourceMode;
  try {
    sourceMode=validateSourceMode(process.env.FOUNDRY_NATIVE_SOURCE_MODE??"certified");
    catalogue=await loadNativeCatalogue(session.world?.id);
  }
  catch { throw notStarted("Native source catalogue invalid or unavailable; no native request sent."); }
  const payload = { connection: { coreVersion: session.world?.coreVersion, url: FOUNDRY, session: session.session, userId: session.userId, role: session.user?.role, worldId: session.world?.id, modules: MODULES,
    observeCompletion:staging, catalogue, sourceMode, approvedItems:staging?(process.env.FOUNDRY_NATIVE_WORLD_APPROVED_ITEMS??"").split(",").map(x=>x.trim()).filter(Boolean):[] }, request };
  if(process.env.FOUNDRY_CHARACTER_QUALIFICATION_POLICY){
    const policy=JSON.parse(process.env.FOUNDRY_CHARACTER_QUALIFICATION_POLICY);
    validateQualificationConnection(policy,payload.connection);
    if(session.world?.title!==policy.title)throw notStarted("Qualification world title mismatch");
    payload.connection.qualification=policy;
  }
  const qualification=Boolean(payload.connection.qualification);
  try {
    if (current && (current.qualification!==qualification || current.userId !== session.userId || current.sessionId !== session.session || current.role !== session.user?.role || current.worldId !== session.world?.id || Date.now() - current.started > MAX_AGE_MS)) stop(current);
    const deadline = performance.now() + REQUEST_MS;
    const mayWrite = nativeRequestMayWrite(request);
    try { assertRuntimeCompatibility(session.world?.coreVersion); }
    catch (error) { throw Object.assign(notStarted("[native_runtime_incompatible] " + error.message), {code:"native_runtime_incompatible"}); }
    await awaitRetirement();
    let worker = current;
    if (worker) clearTimeout(worker.idle);
    let bootedThisCall = false;
    const policy = payload.connection.qualification;
    function attestBefore() {
      if (!policy) return {};
      try { return {qualificationNetwork:attestQualificationWorker(worker.child,policy)}; }
      catch (error) { stop(worker); throw notStarted("Qualification network refused before IPC: "+error.message); }
    }
    function attestAfter(dispatchedWrite) {
      if (!policy) return;
      try { attestQualificationWorker(worker.child,policy); }
      catch (error) {
        stop(worker);
        if(dispatchedWrite) {
          markTransactionUncertain();
          throw nativeFailure({error:"Qualification network changed or unavailable after IPC; inspect Foundry, do not retry."},"execute",true);
        }
        throw Error("Qualification network changed or unavailable after IPC; inspect Foundry.");
      }
    }
    if (!worker?.ready) {
      // Even a read-only request may initialize modules with persistent side
      // effects. Reserve a receipt before fork/boot, not after a lost reply.
      await runNativeBootWithReceipt(session, mayWrite, async () => {
      if (!worker) {
        try { current = worker = spawn(session.userId, session.session, session.user?.role, session.world?.id, qualification); }
        catch { throw notStarted("[native_startup_failed] Could not launch native worker; no operation dispatched."); }
      }
      // Do not send the catalogue or an executable request during initialization.
      const { catalogue: _catalogue, approvedItems: _approvedItems, ...bootConnection } = payload.connection;
      const boot = await sendNativeRequest(worker, { connection: bootConnection, bootOnly: true, ...attestBefore() }, { timeoutMs: Math.max(1, Math.floor(deadline - performance.now())) });
      if (boot.error || boot.result?.ready !== true || worker.closed || worker.stopping) {
        stop(worker);
        throw nativeFailure({ ...boot, error: boot.error ?? "Native boot acknowledgement missing or worker exited." }, "boot_dispatched", mayWrite);
      }
      try { attestAfter(false); }
      catch { throw nativeFailure({error:"Qualification network changed or unavailable after boot IPC."},"boot_dispatched",mayWrite); }
      worker.ready = true;
      diagnostic("boot", boot.result.metrics);
      return boot.result;
      });
      bootedThisCall = true;
    }
    const begin = performance.now();
    const remaining = Math.floor(deadline - begin);
    if (remaining <= 0) {
      stop(worker);
      throw nativeFailure({error:"Native deadline exhausted before operation dispatch.", timeout:true}, bootedThisCall ? "boot_dispatched" : "boot", mayWrite);
    }
    let evidence;
    try { evidence = attestBefore(); }
    catch (error) {
      // The requested action was not sent, but a completed cold initialization
      // earlier in this call is not a proven zero-write operation.
      if (bootedThisCall) throw nativeFailure({error:"Qualification refused after cold boot, before operation dispatch."},"boot_dispatched",mayWrite);
      throw error;
    }
    const message = await sendNativeRequest(worker, {...payload,...evidence}, {timeoutMs: remaining});
    if (!message.error) attestAfter(mayWrite);
    diagnostic("operation", { elapsed_ms: Math.round(performance.now() - begin), status: message.error ? "error" : "response", memory: message.memory });
    if (message.recycle || message.restart || message.error || !message.result) stop(worker);
    if (message.error || !message.result)
      throw nativeFailure({ ...message, error: message.error ?? "Missing native result." }, "execute", mayWrite);
    if(message.completion?.requires_reconciliation)markTransactionUncertain();
    if(message.completion)message.result={...message.result,native_completion:message.completion};
    if (nativeRequestMayWrite(request) && mutationNeedsReconciliation(message.result))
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
      if(mutationNeedsReconciliation(result)) {
        markTransactionUncertain();
        return {...result,snapshot,snapshot_status:"not_finalized",automatic_restore:false,outcome:"uncertain"};
      }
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
