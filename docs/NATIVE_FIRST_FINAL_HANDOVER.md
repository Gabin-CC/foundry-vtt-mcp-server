# Native First release qualification

## Server checkpoint, 10 December 2026

Production runs Foundry 14.371, dnd5e 6.1.0, Plutonium 2.20.7.v14, Babele 2.9.1, French content 1.14.2 and correctifs 1.6.0. The installed MCP revision is `c83a2153069d499367acb93d51537299e3dafffc` and the agent revision is `fd9aaab4094f6cacae2480834d0442685a805961`. Node is 24.22.3 and OpenCode is 2.4.2. The LXC has 2,560 MiB of RAM.

At 21:49 CET the production join roster contained the automation account alone. The sole established game connection was on loopback. The production Foundry, MCP and agent services were active. The staging service was stopped. Repeat both presence checks before work that shares host resources with the game.

The previous staging instance had its own service account, data tree, loopback listener and port. Its world manifest still used the campaign world ID. Its installed versions were Plutonium 2.20.6.v14, Babele 2.9.1, French content 1.14.0 and an unpublished correctifs 1.7.0. The operator preserved this world offline, including the state left by a timed-out build. A fresh copy of the scheduled 04:31 CET backup was restored into a separate directory with staging authentication. Private operator records locate the backup, old world, restored copy, logs and patches.

## Sources and decision record

| Component | Qualification input |
|---|---|
| MCP | #182 `abbbb31674777d43f5720c1d917ffb66b1b35fd7`. #177 and #178 are ancestors. At inventory, 39 commits on #179, five on #180 and eight on #181 were missing. The #180 transaction test branch is a comparison reference. |
| Rules, world and complex advancement heads | #179 `565422f3f4dd10063afe7c17df4b9097776c7aff`, #180 `5061d061fd0bd9c70190467a922551ee99635c14`, #181 `5ddab6b8942e7035af8e335c9f4b5f0cb24fa9be`. |
| Agent | #56 `c4f9440f081e2c0b673613a6c9961fe70bb30381`. |
| Content workspace | #32 `039d3297d1c4000968083dd025c2a7f12653ed40`, based on main `c6bae759dc067fc77632a2d2dd5949b5bbb382d2`. |

The owner selected dnd5e advancements, structured Plutonium content, the correctifs module and client-local advancement settings for the AI. Playable spells come from XPHB, FRHoF, AU and EFA. The owner authorized missing imports. Existing Warcraft documents are retained. The spell policy applies only to spells. Historical player decisions require evidence or an explicit player choice. Production cutover requires separate owner approval.

Local working diffs, statuses, branch tips, available unpublished history and old acceptance reports were preserved privately. Earlier results apply to their original versions. The old P7 report recorded eight native builds. Its comparison still contained equipment, spell, historical decision and HP differences. The later four-book run timed out on the first character and returned transport errors on the remaining seven. An operator must reconcile the old world before attributing a persistent result to the first write.

## Acceptance register

| Scope | Status | Evidence or gate |
|---|---|---|
| Production inventory and initial occupancy | PASS | Process, service, package manifests, join roster and game sockets checked over SSH. |
| Restoring scheduled backup into a new directory | PASS | Restore completed and produced the users and spell-pack LevelDBs. Logical content comparison is a separate check. |
| Previous staging clone as a mutation target | BLOCKED | Same internal world ID as production. Keep the old copy for reconciliation. |
| Latest historical four-book character run | FAIL | Zero verified completions. First mutation outcome uncertain. |
| Four books on current Plutonium | NOT RUN | Previous staging recorded 34 imports with activities on 2.20.6.v14. Recheck against the restored pack and 2.20.7.v14. |
| Integrated MCP and compatible agent | BLOCKED | Final combined revision and live qualification outstanding. |
| Transactions, recovery and permissions | NOT RUN | Check multiple processes, human changes, lost replies, recovery, durable receipts and asynchronous native writes. Keep automatic online rollback disabled. |
| Actor and class parity | NOT RUN | Compare eight historical actors against recorded choices, and run all 260 class-level checkpoints plus independent subclass and gear cases. |
| World actions and activities | NOT RUN | Use controlled native UI and MCP scenarios and compare persisted state, permissions and side effects. |
| Real model qualification and performance | NOT RUN | Run repeated trials through OpenCode with separate identities, inspect Foundry state, measure real usage, cost and latency. |
| Cutover | BLOCKED | Requires reproducible releases, restored backup, qualifying receipts, rollback rehearsal, maintenance window and owner approval. |

Only publish aggregate measurements and versioned code. Keep documents, source-book text, credentials, personal identities, snapshots and operation receipts in operator storage. Record a new dated entry after each live qualification. Before cutover, pin all artifacts and rehearse the offline return procedure using the pre-change world, module and service revisions.

## 11 December 2026, 08:03 CET

The production roster and sockets again showed only the automation account on loopback. The campaign and its services were active. The qualification Foundry instance was stopped. The previous day's logical restore round trip reproduced **6,424 of 6,424 documents**, including their fields, after excluding password hashes. There were zero additions and zero omissions.

The new qualification world has ID `mcp-test-native-first`, its own manifest, separate on-disk databases, a loopback-only listener and synthetic account IDs. The first bootstrap omitted the Foundry CLI collection key from the synthetic users. Preflight rejected the login before spell import. After correcting the fixture and reading the users back from LevelDB, the operator verified the three credentials and roles. A production presence monitor stopped the test service on uncertainty or a human connection.

| Scope | Status | Observed result |
|---|---|---|
| MCP integration history | PASS | #186 `b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7` contains the exact final #179, #180, #181 and #182 heads. Each branch has zero commits missing from its history. |
| Restored baseline | PASS | The four-book spell manifest found 410 present and 34 missing. Eleven TCE and 85 XGE documents were outside the playable spell policy. |
| Isolated Plutonium import | PASS | On 2.20.7.v14 the installed spell importer planned 34, imported 34 through its native pack route and returned 34 distinct acknowledgements. Each receipt matched an added UUID on disk. |
| Persistence and repeat planning | PASS | After stopping Foundry, all 506 original spell documents were structurally identical. The 34 additions all have activities and collectively 22 effects. The second plan reported 444 present and zero missing. |
| Regenerated module | PASS | Candidate 1.7.1 contains nine class pages and two subclass pages. The list generator's check, LevelDB verification and the policy audit passed. Counts were 391 XPHB, 19 FRHoF, 33 AU and one EFA, with zero unlinked entries. |
| Workspace test suite | FAIL | 181 of 183 tests passed at first regeneration. Two assertions expected the old snapshot to contain WoW or an unlinked ninth-level wizard spell. Keep the historical tests on their historical fixture and validate current coverage separately. |
| Catalogue and raw references | BLOCKED | Across 29 installed Item packs and repository correction metadata, the audit inspected 8,348 UUIDs. One missing compendium origin occurs in an effect's metadata on a system monster feature. 776 other reference occurrences are unresolved within this scope. Reviewed catalogue admission and legal/historical parity require independent evidence. |
| Agent service sandbox | PASS | Actual unprivileged LXC preflight passed filesystem and PID isolation and direct and PTY launches of OpenCode 2.4.2 with Bubblewrap 0.12.0. Repeated on #58 `2f8950360dcd0bb76ffec2cf813ea5f9b5628794`. No provider invocation in these tests. |
| Previous timed-out character | BLOCKED | The preserved, stopped previous world contained zero actors under the eight exact target names. Other possible side effects of the uncertain first commit remain unreconciled. |
| End-to-end models, character and transaction matrices | NOT RUN | The #187 character driver includes #185. The operator is qualifying the #186 MCP and #58 agent. #188 `43a110c9466a7869954626d1dfc7148f1e2d87cd` provides a non-authorizing proof predicate. |

Installed dnd5e source confirms detached calls to combat recovery on turn/round hooks and an unawaited embedded Item creation in `onCreateActivities`. The installed server backend uses LevelDB write batches and stamps modification times. An atomic, caller-visible conditional update has not been demonstrated. Keep online restoration disabled.

For module cutover, preserve the native import UUIDs or regenerate against a newly verified index. Never install a staging-specific list against a different pack without resolving every UUID. Asset backups, import receipts, local source captures and pack exports remain in the private operator directory. The owner designated the server operator to merge reviewed PRs and reserved separate approval for production cutover.

## 11 December 2026, afternoon server qualification

The operator verified the campaign roster and the single loopback connection before starting the occupancy-monitored qualification service. Production remained on the revisions recorded above. The isolated Foundry instance uses a distinct service account, world, data tree and authentication. The qualification MCP listens on a second loopback port and reuses its private transaction directory across process restarts.

| Scope | Status | Server or release evidence |
|---|---|---|
| Workspace regression suite | PASS | #36 passed 185 workspace tests in the operator checkout. #36 was merged into #35, then #35 into the #32 qualification branch at `dd9df7b3898b56e9d90eecc42a376cbb0b89b0c3`. |
| Four books in the actual game registry | PASS | Staging loaded correctifs 1.7.1. With the native client and with French module scripts, the world UUIDs for all eleven lists matched the generated pages. All 444 spells had activities. Counts included 127 for cleric, 85 for artificer, 289 for wizard and 171 each for Eldritch Knight and Arcane Trickster. |
| Stopped 1.7.1 pack capture | PASS | The copied file hashes matched the stopped source databases. #37 exported 29 typed packs. Counting LevelDB keys separately reproduced 8,135 Items, 213 Folders and 2,530 embedded effect keys. The earlier total of 8,348 included folders. |
| Offline provenance bridge with real input | PASS | #37's 18 targeted tests passed on the LXC. The private audit and converter covered 8,135 Items with zero pack evidence errors. Running with an empty independent review batch produced 3,966 pending and 4,169 refused decisions, zero admissions, exit 3. #37 merged into #34 at `ff57fbb7605d6a96556bc9c348beaf7112136341`, #34 into #32 at `55439db428081dbb091c1d9137e80458c8c6546c`. |
| Runtime provenance | BLOCKED | MCP #190 `42b1f077e7a852894aeb7f8967603300a13ee66e` builds on #188 `b8e643322eb16e512c9fed5b4595f3b21fc86aae`. Its operator loader still requires an array for a pack export. #37 produces a typed object with separate folders and receipt counts. The real spell socket and CLI agree on all 540 raw Items with the two storage key forms restored. Root-key restoration alone matches only 13 native serializations. |
| Dedicated MCP and agent identity | PASS | #186 and #58 served the expected GM and player identities and tool profiles on staging. A real player process in Bubblewrap authenticated to the temporary session gateway, listed 21 permitted tools and read its own world identity. Separate OpenCode CLI discovery and real model use require further tests. |
| Headless build with the installed Node 24.22.3 | FAIL | A read-only native build preview hit the 120 second worker timeout. An independent query found zero matching created actors and the staging receipt directory was empty. Foundry initialization reported missing Map.getOrInsert in the installed JavaScript engine. The E2E decoder did not classify the generic timeout suffix as uncertain. An isolated Node 26.14.0 binary was signature- and checksum-verified for comparison. |
| Historical evidence | PASS | The operator captured eight original actor documents from the restored backup. Seven contain Items marked 2014, including the classes of one multiclass character. Edition markers guide review. Final reconstruction and historical choice reconciliation remain open. |
| Character and real-model parity | NOT RUN | The #189 driver `137c343347ac49677756a12e406e1ee6f6ada7f3` covers 260 level checkpoints and eight historical comparisons. A loopback-only nested Linux namespace was demonstrated. Playwright Chromium and its dependencies were extracted into test storage. No model provider was called for these checks. |

The clean spell-pack and stopped staging captures, full receipts, private operator evidence and synthetic credentials are kept outside the repository. The next server gates are actual GM/player projection reads under the worker's module profile, resolution of the preview timeout and OpenCode discovery, then native-write completion on synthetic fixtures. A separate clean-copy deployment rehearsal must verify the 34 assigned UUIDs before production cutover.

## Consolidation continuation — 2026-12-11

- PASS: production repository heads remain MCP c83a2153069d499367acb93d51537299e3dafffc and Agent fd9aaab4094f6cacae2480834d0442685a805961. No service restart, production configuration or campaign mutation was requested or performed.
- PASS: isolated integration based on #193; #197, #194, #195, #196, #198, #200 incorporated; #199 differs in tests/docs, retains identical worker; its operator recipe is copied without duplicate merge. The separate boot and execute protocol retains parent attestation before each dispatch, worker-side proof, post-acknowledgement checks, identity/profile binding, completion provenance and fixture scope cleanup. No permission expansion. A mutation dispatched before proof loss remains uncertain.
- PASS: both Node 24.22.3 npm check suites (FR and EN), each 427 passed / 0 failed / 1 live network test skipped. Source-admission requirements retained; new stacking tests use the existing independent synthetic provenance fixture. Actual Agent #59 gateway/dispatcher synthetic transport tests pass. Agent pinned dependency 08ad8ae6ce29b14d9829dbd54d90a6d200044282 remains a separate review gate.
- FAIL (expected incompatibility): Node 24 parent and restricted worker both lack Map.prototype.getOrInsert and getOrInsertComputed; diagnostic exits 2. PASS: previously verified Node 26.14.0 binary, using its isolated libatomic and private mount namespace ld.so.cache, passes parent and restricted worker diagnostic; no missing capabilities. 10/10 focused runtime and paired Agent #59 tests pass on Node 26.14.0. No production library or runtime changes.
- PASS: exact installed OpenCode CLI reports 2.4.2 with a separate empty HOME; actual discovery and models NOT RUN. No provider calls.
- BLOCKED: command-line push lacks GitHub HTTPS write authentication; publish candidate via authorized connector if available. Privileged helper intermittently returns unavailable despite ordinary SSH commands working; do not disable its safeguards.
- NOT RUN: live native build, projection qualification, independent catalogue review, 268 character checkpoints, world/transaction matrix, full agent suite under Node 26, deployment rehearsal. The existing private evidence remains untouched. Next: qualify real isolated worker before admitting any source, and keep production approval separate. Green offline tests are not deployment approval.

### Continuation: published candidate and real offline qualification, 11 December 2026

- PASS — PR #201, tested integration commit `40c04f791427bd43a137993677af920036c0fc39`, tree `692310a1ac29b2ef3b732fef34ae85745766bcb9`. Fetched back on LXC and compared with local tested tree; all seven input heads are ancestors. Draft only. All 11 jobs passed: [Checks](https://github.com/Gabin-CC/foundry-vtt-mcp-server/actions/runs/48834435938) and [Paired native contract](https://github.com/Gabin-CC/foundry-vtt-mcp-server/actions/runs/48834435943), including Node 26.14.0, FR/EN paired Agent #59 and synthetic backup roundtrip.
- PASS — Agent #59 `2064944bfe93b9093838e8bfab29806486f5e8a7`: independent clean dependency installation and 171/171 standalone tests under absolute verified Node 26.14.0 executable, staging account and private loader cache. No changes to production runtime or permissions. Production service account cannot execute the isolated Node26 installation; installation/permissions must be designed and tested before upgrade, not relaxed ad hoc. The direct dependency pin remains separate from the gateway pairing. Real OpenCode discovery and models NOT RUN.
- PASS (planning only) — Workspace #38 `888ec6e6816bbcb2a0d9553ffdbab0659eadf3a1`: four exact CLI scripts transferred via authorized GitHub connector, Git blob hashes checked on LXC. Existing 29 typed pack exports, 8,135 items, and independent installation manifest processed. Exit 3 as specified. Zero pack issues; 3,966 pending, 4,169 refused; 46 candidate batches; zero independently reviewed admissions. Initial scope: 13 class groups, 148 class/subclass candidates and 444 permitted spell roots. 776 audit reference occurrences remain, not 776 distinct missing documents.
- PASS — eight historical actor identities matched current user assignments to restored backup. Second private scope: 911 embedded items, 850 without an exact direct typed compendium UUID, 53 distinct exact structured references, seven of eight actor scopes nonempty. The second plan covers all five declared candidate domains but none is independently reviewed; 116 scope UUIDs lack a decision, priorities 0/1/2/3: 48/753/290/7044. Historical spells outside the 444 playable roots are investigation targets, not additions to the policy. Do not infer sources or historical choices. Plans and mapping remain root-private on LXC; no raw campaign data or UUIDs published. No runtime catalogue created.
- BLOCKED — real isolated worker launch: operator command refused by execution-tool security control. No circumvention. Root helper also intermittently returned unavailable; some commands nevertheless completed, so always inspect recorded outcomes before retry. Fresh production roster showed only automation account, one loopback game connection. Final service check: Foundry, MCP and Agent active, staging and diagnostic unit inactive; 2,039 MiB available. Scheduled backup service reported success; no new archive integrity/restore verification beyond prior evidence. Prior uncertain mutation/receipts preserved.
- NOT RUN — live actor sheet / build preview, actual new worker namespace proof, native projection and independent review, eight historical comparisons, 260 class-level checkpoints, world activities, transaction fault scenarios, real model windows and production rehearsal. No paid calls, no production deployment or approval requested. Next: use approved isolated operator execution route for read-only native diagnostics; complete independent provenance and resolve missing direct refs without invented aliases; qualify runtime, content, paired MCP/Agent separately; only then propose authorized maintenance window. This follow-up commit changes documentation only; tested code remains that of the integration commit above.
