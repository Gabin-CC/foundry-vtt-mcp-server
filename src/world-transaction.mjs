// Process-local, conservative serialization of complete MCP operations. Not a Foundry server lock.
// Internal helper calls are reentrant only within the still-active operation. Never use for parallel child tasks.
import { AsyncLocalStorage } from "node:async_hooks";
const scope = new AsyncLocalStorage();
let tail = Promise.resolve(), pending = 0;
const MAX_PENDING = 16, WAIT_MS = 180_000;
export async function withWorldTransaction(operation, { signal } = {}) {
  if (signal?.aborted) throw new Error("MCP operation cancelled before start.");
  if (scope.getStore()?.active) return operation();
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
    const state = { active: true, snapshots: [] };
    try { return await scope.run(state, operation); }
    finally { state.active = false; }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    // A cancelled or timed-out waiter must not let later calls overtake the still-running predecessor.
    previous.then(() => { pending--; release(); });
  }
}
export function noteSnapshot(id) {
  const state = scope.getStore();
  if (id && state?.active) state.snapshots.push(id);
}
export function transactionSnapshots() { return [...(scope.getStore()?.snapshots ?? [])]; }
