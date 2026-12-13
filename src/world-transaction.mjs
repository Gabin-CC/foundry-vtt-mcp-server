// Process-local, conservative serialization of complete MCP operations. Not a Foundry server lock.
// Internal helper calls are reentrant only within the still-active operation. Never use for parallel child tasks.
import { mutationNeedsReconciliation } from "./mutation-outcome.mjs";
import { AsyncLocalStorage } from "node:async_hooks";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
const scope = new AsyncLocalStorage();
let tail = Promise.resolve(), pending = 0;
const MAX_PENDING = 16, WAIT_MS = 180_000;
// JavaScript permits throwing primitive values, including null and undefined.
// Never let an atypical rejection retire an acknowledged mutation as successful.
function transactionError(error) {
  return error instanceof Error ? error : new Error("MCP transaction callback rejected");
}

export async function withWorldTransaction(operation, { signal } = {}) {
  if (signal?.aborted) throw new Error("MCP operation cancelled before start.");
  const inherited = scope.getStore();
  if (inherited) {
    if (!inherited.active || inherited.closing) throw notStarted("MCP transaction scope already closed; detached work refused.");
    return operation();
  }
  if (pending >= MAX_PENDING) throw new Error("MCP transaction queue full; operation not started.");
  pending++;
  const previous = tail;
  let release;
  tail = new Promise(resolve => { release = resolve; });
  let timer, cancel;
  try {
    const turn = await Promise.race([previous.then(() => "ready"),
      new Promise(resolve => { timer = setTimeout(() => resolve("timeout"), WAIT_MS); timer.unref?.(); }),
      new Promise(resolve => { cancel = () => resolve("cancelled"); signal?.addEventListener("abort", cancel, { once: true }); })
    ]);
    if (turn !== "ready" || signal?.aborted) throw new Error("MCP transaction not started: " + (signal?.aborted ? "cancelled" : turn));
    const state = { active: true, snapshots: [], acknowledged: false, uncertain: false, attemptedLabels: [], dispatchedLabels: [], signal };
    let result, failure;
    try { result = await scope.run(state, operation); }
    catch (error) { failure = transactionError(error); }
    finally {
      // The callback must await every transport it starts. Keep the queue and
      // receipt alive if an accidentally detached transport is still settling.
      state.closing = true;
      if (state.transportDrain) {
        state.uncertain = true;
        await state.transportDrain;
        failure ??= new Error("Detached MCP mutation transport; inspect Foundry before retrying.");
      }
      state.active = false;
    }
    if (state.intent) {
      // A failure after a confirmed write, partial result, lost acknowledgement or cancellation
      // is not permission to replay. Keep the durable receipt until an operator reconciles it.
      const retain = state.uncertain || (state.acknowledged && (failure || result?.isError || signal?.aborted));
      let warning;
      const status = retain ? "uncertain" : state.acknowledged ? "acknowledged" : "not_started";
      // Persist a terminal receipt before retiring the pending world marker. A crash between
      // the two writes leaves the conservative quarantine, not permission to replay.
      try { await finishOperation(state, status); }
      catch { warning = "Mutation outcome requires reconciliation; write receipt retained: " + state.intent.id + ". Operation journal finalization failed."; }
      if (retain) warning = "Mutation outcome requires reconciliation; write receipt retained: " + state.intent.id + ". No further MCP mutations for this world until operator review.";
      else if (!warning) {
        try { await fsp.unlink(state.intent.file); await syncDir(state.intent.dir); }
        catch { warning = "Mutation receipt cleanup failed; inspect Foundry and receipt: " + state.intent.id; }
      }
      const receipt = { id: state.intent.id, status: warning ? "uncertain" : status, ...receiptScope(state) };
      if (Array.isArray(result?.content)) result = { ...result, _meta: { ...result._meta,
        "foundry/operation": receipt } };
      if (warning) {
        if (failure) failure = new Error(failure.message + " " + warning, { cause: failure });
        else if (Array.isArray(result?.content)) result = { ...result, isError: true, content: [...result.content, { type: "text", text: warning }] };
        else if (result && typeof result === "object") result = { ...result, outcome: "uncertain", mutation_receipt: state.intent.id, reconciliation: warning };
        else failure = new Error(warning);
      }
      // A revoked role or failed post-mutation observation must not expose the
      // result, but the caller still needs the opaque receipt to reconcile.
      if (failure) failure = Object.assign(new Error(failure.message, { cause: failure }), {
        operationReceipt: receipt, outcome: receipt.status === "uncertain" ? "uncertain" : failure.outcome
      });
    }
    if (failure) throw failure;
    // Never accept a tool-supplied receipt when no server transport reserved an intent.
    if (!state.intent && Array.isArray(result?.content) && Object.hasOwn(result._meta??{},"foundry/operation"))
      throw notStarted("Unexpected operation receipt without server transport.");
    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    // A cancelled or timed-out waiter must not let later calls overtake the still-running predecessor.
    previous.then(() => { pending--; release(); });
  }
}
export function noteSnapshot(id) {
  const state = scope.getStore();
  if (id && state?.active && !state.closing) state.snapshots.push(id);
}
export function transactionSnapshots() { return [...(scope.getStore()?.snapshots ?? [])]; }

// Durable pre-send intent. The file is not a Foundry lock or a distributed transaction. A process crash
// or an unacknowledged write leaves it present; a different client can still write directly to Foundry.
// Only operator reconciliation on an isolated service may remove/archive it. Never clear at startup.
const receiptDir = () => path.resolve(process.env.SNAPSHOT_DIR || fileURLToPath(new URL("../data/snapshots", import.meta.url)));
async function syncDir(dir) {
  const handle = await fsp.open(dir, "r");
  try { await handle.sync(); } finally { await handle.close(); }
}
const hash = value => createHash("sha256").update(value).digest("hex");
const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
};
const operationDir = () => path.join(receiptDir(), ".operations");
const operationFile = (session,id) => path.join(operationDir(), hash(JSON.stringify([session.world?.id, session.userId, id])) + ".json");
async function readOperation(file) {
  try { return JSON.parse(await fsp.readFile(file,"utf8")); }
  catch (e) { if (e.code === "ENOENT") return null; throw notStarted("Operation journal unreadable; no mutation started."); }
}
function checkRecorded(record, digest) {
  if (!record) return;
  if (record.digest !== digest) throw notStarted("Operation ID already recorded for a different request; no mutation started.");
  // Never replay cached data: permission and document visibility may have changed.
  throw notStarted("Operation ID already recorded (" + record.status + "); no replay. Inspect current Foundry state; if pending or uncertain, operator reconciliation required.");
}
export async function bindOperation(session, id, request) {
  const state = scope.getStore();
  if (!state?.active || state.closing) throw notStarted("Operation binding requires an active transaction.");
  if (state.binding || state.intent || state.transportActive) throw notStarted("Operation identity already bound; rebinding refused.");
  if (id !== undefined && (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{7,127}$/.test(id)))
    throw notStarted("operation_id must contain 8–128 safe characters.");
  if (!session.world?.id || !session.userId) {
    if (id !== undefined) throw notStarted("Authenticated world and user required for operation_id.");
    return;
  }
  const key = id ?? randomUUID();
  const digest = hash(JSON.stringify(canonical(request)));
  const file = operationFile(session,key);
  // Reserve the identity synchronously before journal I/O so two concurrent
  // bind attempts cannot both pass the rebinding guard.
  state.binding = identityOf(session);
  state.bindingPending = true;
  checkRecorded(await readOperation(file),digest);
  if (!state.active || state.closing) throw notStarted("MCP transaction closed during operation binding.");
  state.bindingPending = false;
  state.operation = { id:key, file, digest, user:session.userId, world:session.world.id };
}
async function createOperation(state, session, label) {
  // For internal callers, still persist a generated correlation ID.
  const op = state.operation ?? { id:state.intent.id, file:operationFile(session,state.intent.id),
    digest:hash(label), user:session.userId ?? null, world:session.world.id };
  if (op.world !== session.world.id || op.user !== (session.userId ?? null)) throw notStarted("Operation identity changed.");
  await fsp.mkdir(operationDir(), {recursive:true,mode:0o700});
  const handle = await fsp.open(op.file,"wx",0o600);
  try { await handle.writeFile(JSON.stringify({version:1,id:op.id,digest:op.digest,status:"pending",label,started:new Date().toISOString()})); await handle.sync(); }
  finally { await handle.close(); }
  await syncDir(operationDir());
  await syncDir(receiptDir());
  state.operationRecord=op;
}
// An acknowledged cold-boot transport is not an acknowledged semantic write.
// Derive scope from actual dispatched labels, never from caller metadata.
function receiptScope(state){
  return state.attemptedLabels.length===1&&state.attemptedLabels[0]==="native:boot"&&
    state.dispatchedLabels.length===1&&state.dispatchedLabels[0]==="native:boot"?{scope:"native_boot"}:{};
}
async function finishOperation(state,status) {
  const op=state.operationRecord;
  if (!op) return;
  const tmp=op.file+"."+randomUUID()+".tmp";
  try {
    const h=await fsp.open(tmp,"wx",0o600);
    try { await h.writeFile(JSON.stringify({version:1,id:op.id,digest:op.digest,status,...receiptScope(state),finished:new Date().toISOString()})); await h.sync(); }
    finally { await h.close(); }
    await fsp.rename(tmp,op.file);
    await syncDir(operationDir());
  } finally { await fsp.unlink(tmp).catch(()=>{}); }
}
export function notStarted(message) { return Object.assign(new Error(message), { outcome: "not_started" }); }
export function hasWorldTransaction() { return scope.getStore()?.active === true; }
const identityOf = session => ({
  world: session.world?.id ?? null,
  user: session.userId ?? null,
  session: session.session ?? null,
  role: session.user?.role ?? null
});
function assertIdentity(expected, session) {
  const actual = identityOf(session);
  if (expected && Object.keys(expected).some(key => expected[key] !== actual[key]))
    throw notStarted("MCP transaction identity changed; no further write sent.");
}
export function markTransactionUncertain() {
  const state = scope.getStore();
  if (state?.active && state.intent) state.uncertain = true;
}

async function beginMutation(state, session, label) {
  const world = session.world?.id;
  if (typeof world !== "string" || !world) throw notStarted("Authenticated world identity required for MCP mutation.");
  if (state.closing || state.bindingPending) throw notStarted("MCP transaction closing or identity binding incomplete; no further write sent.");
  assertIdentity(state.binding, session);
  assertIdentity(state.intent?.identity, session);
  if (state.signal?.aborted) throw notStarted("MCP operation cancelled before mutation.");
  if (state.uncertain) throw notStarted("Previous mutation outcome uncertain; no further writes in this operation.");
  if (state.intent) {
    if (state.intent.world !== world) throw notStarted("MCP transaction cannot span worlds.");
    return;
  }
  const identity = identityOf(session);
  const dir = receiptDir();
  const file = path.join(dir, ".mutation-" + createHash("sha256").update(world).digest("hex") + ".pending");
  const id = state.operation?.id ?? randomUUID();
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  let handle;
  try { handle = await fsp.open(file, "wx", 0o600); }
  catch (error) {
    if (error.code === "EEXIST") throw notStarted("Unresolved MCP mutation receipt for this world. Operator reconciliation required before any further mutation.");
    throw notStarted("Could not create durable MCP mutation receipt; no write sent.");
  }
  try {
    await handle.writeFile(JSON.stringify({ version: 1, id, world, label, started: new Date().toISOString(), snapshots: [...state.snapshots] }));
    await handle.sync();
  } catch { throw notStarted("Could not persist MCP mutation receipt; no write sent. Inspect receipt storage."); }
  finally { await handle.close(); }
  try { await syncDir(dir); }
  catch { throw notStarted("Could not sync MCP mutation receipt; no write sent. Inspect receipt storage."); }
  state.intent = { id, world, dir, file, identity };
  // Recheck under the exclusive pending marker, including another MCP sharing this directory.
  try {
    if(state.operation) checkRecorded(await readOperation(state.operation.file),state.operation.digest);
    await createOperation(state,session,label);
  } catch(error) {
    if(error.outcome==="not_started") throw error;
    state.uncertain=true;
    throw notStarted("Operation journal could not be persisted; no write sent. Operator reconciliation required.");
  }
}

/** Call immediately before an actual remote mutation, not at discovery or preview time.
 * Standalone users of the exported FoundrySession (outside MCP dispatcher) remain external writers.
 * Acknowledged deterministic refusals must explicitly carry outcome=not_started. Everything else is conservative.
 */
export function withMutationTransport(session, label, operation) {
  const state = scope.getStore();
  // Standalone FoundrySession clients are external writers. An inherited but
  // expired MCP scope is NOT standalone: a late callback must never bypass the journal.
  if (!state) return Promise.resolve().then(operation);
  if (!state.active || state.closing) return Promise.reject(notStarted("MCP transaction scope already closed; detached mutation refused."));
  state.attemptedLabels.push(label);
  if (state.transportActive) return Promise.reject(notStarted("Parallel mutation inside one MCP operation refused."));
  state.transportActive = true;
  const task = (async () => {
    try {
      await beginMutation(state, session, label);
      // Journal creation/fsync awaits I/O: cancellation, scope closure or
      // authentication changes during that interval must prevent transmission.
      if (state.closing || state.signal?.aborted) throw notStarted("MCP operation cancelled or closed before transmission.");
      assertIdentity(state.binding, session);
      assertIdentity(state.intent?.identity, session);
      state.dispatchedLabels.push(label);
      try {
        const result = await operation();
        state.acknowledged = true;
        // A fulfilled transport may explicitly report an incomplete mutation.
        if (mutationNeedsReconciliation(result)) state.uncertain = true;
        return result;
      } catch (error) {
        const failure = transactionError(error);
        if (failure.outcome !== "not_started") state.uncertain = true;
        throw failure;
      }
    } finally { state.transportActive = false; state.transportDrain = null; }
  })();
  // Observe settlement even if a buggy caller forgets to await the returned
  // promise. Do not convert the returned rejection into success.
  state.transportDrain = task.then(() => {}, () => {});
  return task;
}

export { nativeRequestMayWrite } from "../native-client/request-write-policy.mjs";
