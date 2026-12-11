# Native First — combined proof and qualification candidate

Staging only; no release, no deployment, no main merge. Live NOT RUN.

## Pinned parents
- Common base #186: b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7
- Provenance #188 → #190 → #191: 46142af1c5acdc7d7764cfcfa576fcff6cfe2dda
- Character qualification #189 → #192: ce1f86e8d03cce6685507a93f5fe283deb38ad3a
- Agent #58 (separate repository; paired candidate, not qualified): 2f8950360dcd0bb76ffec2cf813ea5f9b5628794

Recursive Git trees were compared at the three pinned SHAs. Exactly two conflicting paths: native-client/worker.mjs and package.json. All other changes retain their original blob and mode; qualification additions are overlaid on #191. Worker keeps namespace proof before boot and after boot, per-request fixture socket scope, caller/profile binding, provenance write boundary, completion observation and scope cleanup. Both test suites remain in npm check; added synthetic tests for raw socket reads through qualification fence and nested observer/provenance ordering. No worker privilege change.

## Contract and release gates
1. The source of authority is the native Foundry engine. The reviewed operator catalogue is separate from offline projection. Raw bytes, typed Item/Folder pack evidence and native projection must match. A legacy v1 catalogue must fail; no fallback to labels. Coverage is per domain; spell restrictions are not applied to other item types.
2. Journal/receipt semantics from #186 retained. No automatic replay or online restore, no distributed lock or CAS claim. A lost response, partial write, unobserved callback or stale identity is not success. Observed local promises are not proof that all remote effects finished. Check operation ID and persisted outcome before further writes.
3. Before staging, operator must supply the fixed protected namespace pin, validate listener/dataPath and isolated identities, install reviewed catalogue and exact profile; see NATIVE_FIRST_TYPED_PACK_PROOF.md, NATIVE_FIRST_RAW_NATIVE_PROJECTION.md and NATIVE_FIRST_CHARACTER_CANDIDATE186.md. A missing proof is BLOCKED, never a successful qualification. The UI oracle is an independent manually checked native execution; socket guard is not a server ACL.
4. Use the existing character manifest and streaming recipe for 13 classes × 20 levels plus eight references; separate multiclass, feats, four Vecna spell books, equipment, prepared vs known spells, ambiguous history, native UI parity. Stop on uncertainty. Retain private evidence locally only. No private artifacts in Git.
5. Apply NATIVE_FIRST_WORLD_SERVER_RECIPE.md separately to combat, tables, cards, playlists and document imports. Character-only fixture fence does not qualify world writes. Test delayed _recoverUses, cached Cast, external human/other MCP mutation, lost acknowledgement, restart, permission change, timeout and partial write. Keep unknown outcomes quarantined.
6. Agent #58 has a trusted loopback gateway, not a network sandbox. Re-audit actual exposed tools in every profile and both languages, operation ID and receipt shapes, personal identity and sandbox bypass before real OpenCode v2.4.2 paired tests. Compare normal/uncertain/replay/restart cases for GM and player. Record performance by phase, p50/p95, timeouts, and queue delay; do not weaken safety to optimize.
7. Offline CI must be checked at the actual combined commit. Existing CI from #186, #191, #192 and #58 cannot certify this combination. Native server qualification, private installation review and actual model calls remain operator tasks.

## Cross-contract correction after initial combined CI

The original character qualifier read the old metadata-only `kind` and legacy book IDs; the operator loader returns typed `type` and producer IDs (XPHB, FRHoF, AU, EFA). It also cached source documents across checkpoints. Both qualification runners now require the loaded v2 operator catalogue, exact typed entry, reviewed native projection descriptor, reviewed coverage, and a fresh authenticated raw document matching the installation digest with only the verified storage-key projection. Correction originals are fetched and checked independently. This is read-side qualification evidence, not a substitute for runtime native admission or a guarantee of no concurrent changes. The actual loaded operator fixture is exercised in the offline tests. A missing/partial public raw response remains BLOCKED; no fallback to labels or synthetic data. The streaming manifest keeps #186 as its pinned ancestry baseline and records the actual combined checkout SHA separately.

## Paired agent protocol gate

The dedicated `Paired native contract` workflow checks out agent #58 at `2f8950360dcd0bb76ffec2cf813ea5f9b5628794` and executes its actual gateway, mutation guard and identity adapter against the actual MCP discovery/dispatcher and durable transaction journal. The Foundry document transport alone is a synthetic fixture. It tests all three profiles, GM/player identities, French/English, actual local HTTP receipt, duplicate rejection, role revocation, and simulated lost response after a recorded mutation plus agent restart. It does not qualify the installed agent dependency, OpenCode, live models, the native worker or Foundry permissions on an actual server. The agent's package still pins older MCP SHA `08ad8ae6ce29b14d9829dbd54d90a6d200044282`; the installed dependency and standalone listener must be reviewed separately. No dependency is changed here.
