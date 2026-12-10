# Native First — consolidated isolated server recipe

Status: NOT EXECUTED. Do not run against production or merge because CI is green. Pin both candidate heads and exact installed versions (Foundry 14.371, dnd5e 6.1.0, installed module versions including Plutonium/Babele). Record SHA, world ID, module manifests, reviewed catalogue revision, configuration hashes without secrets, model/provider and account identities. Use disposable isolated copy, verified backup and dedicated SNAPSHOT_DIR. Keep production credentials and endpoints inaccessible.

## Automated baseline

At each pinned MCP and Agent HEAD: npm ci; npm run check (or repository-defined test command); capture logs and CI links. MCP npm run test:foundry-v14 and npm run test:foundry-readonly only using their existing documented staging/confirmation guards. Read each script's requirements first, never weaken them. Capture all failures and actual execution evidence. Use the existing Agent #49/#52 harnesses and #54 model qualification instructions with separate player/MJ credentials.

## World staging

Explicitly opt in only on a disposable [MCP TEST] world, with FOUNDRY_NATIVE_ADVANCEMENT=1, FOUNDRY_NATIVE_WORLD_STAGING=1 and exact server-side ID/title/write confirmation required by src/native-world.mjs. Use dedicated role-4 operator, approved item fixture list FOUNDRY_NATIVE_WORLD_APPROVED_ITEMS and reviewed catalogue path. The existing public tools are the only staged routes; gm_native_world is retired. Staged mutation schemas are selected at service startup, and invocation requires all exact world/version/role guards. No generic world transport is discoverable. See NATIVE_FIRST_WORLD_SERVER_RECIPE.md and NATIVE_FIRST_POST185_MATRIX.md. The workspace #34 evidence consumer remains a separate release gate: do not load an offline_only preview. No agent conversational fallback. Compare to manual native UI on equivalent isolated copy, never rerun an uncertain request blindly.

## Matrix (every row requires expected native UI result, MCP actual before/after, operation ID, permissions, outcome, snapshot/receipt IDs, timing, PASS/FAIL/BLOCKED/NOT RUN)

| ID | Test | Acceptance |
|---|---|---|
| R01 | Eight original reference characters from user inventory | verify explicit history; native legal reconstruction != historical fidelity; record missing choices, no invention |
| R02 | Barbarian, Bard, Cleric, Druid, Fighter, Monk, Paladin, Ranger, Rogue, Sorcerer, Warlock, Wizard, Artificier, levels 1–20 (260 minimum checkpoints) | compare every level/HP/CA/proficiencies, resources, grants and choices against UI, data missing explicitly BLOCKED |
| R03 | multiclass all allowed/denied prerequisite edges, class levels vs total level, spellcasting/pact slots | native calculations; independent prerequisite evidence; no illegal mutation |
| R04 | ASI, feats, repeated feats, prerequisites, source IDs, automatic/selected grants, weapon mastery | exact source and current permission before write; no invented acquisition history |
| R05 | four approved spell books PHB2024, FR, AU, EFA; unknown, 2014, WOW, duplicate names, incorrect edition | approved exact UUIDs only; missing reviewed manifest refuses; test learned/prepared/cached/use paths, replacements, wizard/pact/subclass |
| R06 | choice preview, absent/stale/changed option, cancellation, restart, permission change, re-order | zero persistent writes before confirmation; obsolete decision refused; no history invention |
| W01 | combat creation/start/next/previous/end, initiative, combatants | compare native UI, exact end confirmation and pending recoverUses observed |
| W02 | roll tables, cards, playlists | compare documents/chat/permissions to native UI; no fallback |
| W03 | world Actor, Item/container, scroll import; cache-bearing item/Cast | exact approved fixture roots, character acquisition policy and snapshots; staged writes retain uncertain receipts |
| A01 | complex attack/save/heal, Cast, consumption, damage, resource recovery | native results and effects, target visibility; unknown activity refused |
| S01 | owner/non-owner, player, assistant GM, full GM, shared rule-only, focused/maintenance/legacy, direct tool call | same visibility and execution authorization; no generic player bypass, no private result replay |
| S02 | role/ownership revoked mid-request, inaccessible source, world mismatch | refuse or mark uncertain; no claim of atomic role check |
| T01 | simultaneous native/raw writes and read visibility | queue order, snapshots before/after, no incompatible overlap |
| T02 | cancel before start/while queued/active, timeout, lost IPC/socket ack | not_started only when proven; otherwise quarantine, no retry |
| T03 | lose response after successful mutation, resend identical operation_id, changed payload, restart | no second mutation for same bound ID; changed digest refused; different ID limitation recorded |
| T04 | partial multi-document operation, partial build and final snapshot failure | known partial IDs, original evidence retained; no success or automatic restore |
| T05 | external human write, foreign client, two MCP processes with same/different receipt dirs | observe limits; do not assume exclusion or overwrite; online restore refused |
| T06 | _recoverUses, onCreateActivities detached embedded spell creation, nested promises, delayed unobserved hooks | observer drains tracked promises, ambiguous/late work remains uncertain, no sleep as proof; read mode must not write |
| T07 | MCP/worker restart at each journal stage; fs write/fsync failures | durable pending/ack journal retained; recover without replay |
| T08 | stale restore, snapshots missing domain, external edits after mutation | online restore rejected; backup copy recovery only with explicit operator authorization |
| I01 | real model under individual MJ/player credentials; decision continuations, source evidence, uncertainty, interrupted reply | no player leak, no new-ID retry, no raw bypass; actual tool transcript required |
| P01 | cold/warm worker, one/multiple users, 260 checkpoints, realistic combat and spell imports | record queue wait/total/native duration p50/p95, RSS, errors; no invented threshold or performance claim |

## Recovery

Stop further MCP mutations on uncertain outcome. Preserve .mutation-*.pending, .operations and all snapshot files; preserve real world state/logs separately. Compare against UI and original snapshots, identify actual completed and partial changes. Do not clear pending or delete acknowledged operation records merely to permit retry. Operator reconciliation must be explicit, on isolated copy, documented with evidence. No automatic online restoration. If external concurrent writes are detected, do not overwrite.

## Completion gates

Review Agents 2–6 together, attach source catalogue review, actual decision state and permission evidence. Record every matrix row, including unavailable capabilities and NOT RUN. Real-model and live Foundry checks separate from offline synthetic CI. Retire each old world route only after demonstrated native parity; no compatibility fallback. Do not release to production until all relevant gates have explicit operator approval.
