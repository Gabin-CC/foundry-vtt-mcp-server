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
