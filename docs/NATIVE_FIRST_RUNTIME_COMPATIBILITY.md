# Native worker runtime qualification (14.371 / dnd5e 6.1.0)

Parent: #186 b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7. Evidence: #184 docs/NATIVE_FIRST_FINAL_HANDOVER.md (11 December). The timed-out preview was read-only, not evidence of a failed mutation. Separate server and browser execution requirements.

## Audit

- https://foundryvtt.com/releases/14.371 specifies Node 24.22.3 or 26.13.1 for the server. https://foundryvtt.com/article/requirements/ also lists 24/26. This is not a guarantee of headless browser compatibility.
- https://nodejs.org/en/blog/release/v26.0.0 lists V8 14.6 Map/WeakMap upsert, Temporal and Undici 8. Node 24.22.3 lacks the reported Map method; 20/22 are older and not V14 server candidates. Feature probes, not major version alone, gate the native client. Related getOrInsertComputed is a conservative V14 requirement, not a proven second failure.
- Public tag https://github.com/foundryvtt/dnd5e/tree/release-6.1.0: system.json specifies version 6.1.0, minimum core 14.367, module dnd5e.mjs. package.json has development dependencies and build scripts, not a headless client Node engine contract; eslint.config.mjs uses ecmaVersion latest. Targeted review: [advancement-manager.mjs L741–742](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/applications/advancement/advancement-manager.mjs#L741-L742) uses Set.difference; [combat.mjs L210](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/combat.mjs#L210) uses Map.getOrInsert, and L133–149 has detached recovery calls; item.mjs L1158 awaits onCreateActivities but nested detached work is still possible (operator evidence in #184). These are direct source findings, not proof the combat call caused the preview stall. Gate Set.difference and basic Map/Set semantics too. Distributed proprietary core and actual installed module trees unavailable here; inspect on LXC; no exhaustive static audit claimed.
- Browser shim copies window globals, uses jsdom 26.1.0 private ElementInternals internals, synthetic media/canvas/worker APIs, VM classic scripts and asynchronous module.register HTTP loader. These are risks distinct from missing Map APIs. Existing browser shims are unchanged. Loader registration is deprecated in Node 26 but still callable, and requires --allow-worker under permission mode. Node 26 changes network permission behavior and fetch/Undici; keep existing flags and external isolation unchanged.
- Lockfile contains 138 entries including root; no hasInstallScript entries. Direct SDK 1.32.2, express 5.3.0, express-rate-limit 8.7.5, jsdom 26.1.0 and socket.io-client 4.8.3 advertise minimum Node versions, not a tested maximum. Node 26 removes APIs (e.g. recursive fs.rmdir), so npm ci and tests plus real worker dependency/DOM/loader smoke are needed. No dependency upgrade in this PR.
- MCP can still run its non-native functions on supported earlier Node versions; V14 native worker refuses missing capabilities. Unknown core version refuses rather than guessing. Node 26 remains a candidate pending live qualification.

## Protocol and failure decisions

Boot-only IPC has no operation, waits for authenticated ready and checks identity, then execute IPC is dispatched separately. Both share the existing 120s request deadline: only remaining time is available to execution after boot. This does not extend the transport budget; independent MCP/agent deadlines still need review. Missing capabilities refuse before fork. Fatal direct exceptions, typed jsdom/window errors, selected Foundry error hook exceptions, and unknown unhandled rejections abort boot; opaque caught errors and stalls may still reach deadline. Only media error Events on IMG/AUDIO/VIDEO/SOURCE are ignored. Unknown detached rejection or fatal browser exception after boot terminates the worker. Static import failure, signal, disconnect, send error and process exit resolve pending IPC without waiting for deadline.

| Event | code | transaction |
|---|---|---|
| capability refusal | native_runtime_incompatible | not_started |
| startup failure | native_startup_failed | not_started |
| startup timeout before mutating operation dispatch | native_timeout_before_mutation | not_started |
| startup timeout on read | native_startup_timeout | not_started |
| read timeout after dispatch | native_read_timeout | no write receipt for read |
| failure after dispatch of potential write | native_mutation_uncertain | retain receipt, no replay |
| prior worker not confirmed exited | native_worker_not_retired | not_started |

No automatic retry, fallback, online restore, or extension of sandbox permissions. Not dispatched means the requested operation was not sent, not proof of no unrelated boot/module effects. Existing staging completion instrumentation applies after dispatch; it cannot prove absence of detached native effects. Worker SIGKILL on timeout is not remote cancellation; confirm persisted world independently. Parent refuses replacement until prior worker exit is confirmed; parent crash/blocked native code and external service process group cleanup remain operator concerns. Heap caps unchanged (640 MiB old space, 4 MiB semi-space); RSS includes DOM, buffers, loader thread and native memory; historical 0.7–0.8 GB estimate not a bound.

## Operator procedure (no deployment)

Use independent candidate checkout with pinned lockfile; verified absolute paths to both binaries. Never execute against production. Recheck roster and sockets; require distinct disposable world, staging roles and operator-approved profile. Keep external network isolation, service user, permissions and sandbox identical. Do not enable inspector or run worker outside its restrictions. Do not add polyfills. Stop qualification if production activity or memory pressure is detected.

```sh
# Run offline as existing worker/service user from candidate checkout:
NODE24=/absolute/path/to/verified/node24
NODE26=/absolute/path/to/verified/node26
"$NODE24" scripts/native-runtime-diagnostic.mjs
"$NODE26" scripts/native-runtime-diagnostic.mjs
# Expect exit 2 for missing capability; exit 0 only for successful smoke.
# Check dependencies separately under each runtime using its own npm and clean checkout:
# npm ci --ignore-scripts; node --test scripts/test-native-runtime.mjs; npm run check; MCP_LOCALE=en npm run check
# Read cgroup counters from the actual LXC/service cgroup, before/during/after:
for f in memory.current memory.max memory.peak memory.events memory.pressure; do
  [ ! -r "/sys/fs/cgroup/$f" ] || { printf '%s\n' "$f"; cat "/sys/fs/cgroup/$f"; }
done
# For known service/worker PIDs only (no command lines, environment or credentials):
ps -o pid,ppid,rss,vsz,etime,stat -p "$MCP_PID,$WORKER_PID,$FOUNDRY_PID"
```

Record actual service cgroup path if not the root, and deltas of oom/oom_kill/high/max. In the private installed source tree, use ripgrep counts for getOrInsert, getOrInsertComputed, Temporal, Iterator.concat, Uint8Array.fromBase64, Promise.withResolvers, Set.prototype operations and browser-only APIs; review matching call sites and syntax, not counts alone. Do not publish source text or paths. No source modification.

Set FOUNDRY_NATIVE_DIAGNOSTICS=1 in staging MCP only: parent emits JSON boot phase totals, operation latency and memory (bytes) to stderr on responses; startup errors have phase category, not private URL or stack. For stalls sample worker RSS and CPU externally and inspect private Foundry logs. Compare exact Node 24.22.3 and 26.14.0, same build, modules, fixture and isolation. Node24 preflight refusal is expected; do not bypass it just to benchmark. Run cold then warm read-only preview on Node26 at least three times; collect boot/login/scripts/ready, operation duration, RSS peak, cgroup deltas, response category, Foundry socket state and unchanged actor count/receipt state. Test allowed module profile differences only as explicit separate operator experiments; never disable a required protection. Test controlled startup failure, timeout and worker interruption on synthetic fixtures before any write, then a synthetic staged mutation with lost reply and reconciliation. Keep raw logs, source and receipts private, publish aggregates only. Do not change heap or timeout simply to mask failures; coordinate transport budgets with agent/E2E driver and operation decoder (stable bracketed codes). No production qualification from CI alone.

Synthetic CI starts the real worker with existing flags, imports the actual locked dependencies and exercises its DOM and loader setup. A synthetic loopback HTTP page tests direct and detached boot exceptions and refusal of execution without boot; no Foundry server or world is involved. Receipt tests use a temporary private directory. Node 20 may lack the existing --permission alias: the probe is skipped only in that case, and the worker is refused rather than weakening flags. Source and manifest evidence do not certify every browser-only API or operation.
