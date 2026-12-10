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
