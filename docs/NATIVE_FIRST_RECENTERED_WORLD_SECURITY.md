# Recentered — Agent E / #211: functional parity and security

Base `5b1f62a5380e5a15fac0997d5b56320d59190025`, Foundry 14.371 / dnd5e 6.1.0 target. No production action, no live staging call, no automatic merge. This is a static review of the pinned MCP source and its existing installed-source investigation (WORLD_ACTIONS, COMPLEX_ACTIVITIES, FINAL_HANDOVER), plus candidate corrections and synthetic regressions. API names below are the calls present in the implementation or documented in the prior source audit, not independently witnessed GUI calls on the installed instance. All actual UI/MCP comparison cases remain NOT RUN.

## Status definitions

- NATIVE: reachable existing native route, live parity NOT RUN. Does not mean release qualified.
- STAGED: typed public tool -> parent planner -> native worker -> adapter is connected, restricted to operator fixture world/full GM; mutations intentionally observed_unqualified with quarantine.
- PARTIAL: a native path exists only for a subset, with explicit limitations.
- BLOCKED: no demonstrated native route for the case. No substitute mechanics authorized.
- Legacy coexistence is not a fallback on native failure. Do not select or reintroduce the legacy route to circumvent a native refusal. Retire only after a proven replacement and review by A.

## Functional coverage (workstream 7)

| ID | Operation | Actual path / native entry or documented candidate | Static status | Independent UI oracle and remaining gap |
|---|---|---|---|---|
| E01 | Combat create/start/activate | gm_combat → world/combat → Combat.create, activate, createEmbeddedDocuments(Combatant) | STAGED | scene, active flags, token/actor links, hidden/duplicate members, native initial turn; compare raw DB |
| E02 | Combatant add/remove | world-combat → create/deleteEmbeddedDocuments(Combatant) | STAGED | IDs, hidden/defeated fields, encounter ordering, linked/synthetic actors; invalid ID zero writes |
| E03 | Turns/rounds/end/delete | startCombat, next/previousTurn, next/previousRound, endCombat dialog, delete | STAGED | turn/round, game time, start/end events, recovery and chat; distinguish end/delete |
| E04 | Initiative | rollInitiative, rollAll, setInitiative; actor native check initiative | STAGED / NATIVE | individual/group NPCs, ties/0/null, existing rolls, active turn, secrecy |
| E05 | Turn/round resources | Combat5e _recoverUses, _manageTurnEvents, _onEnter/_onExit observation | PARTIAL | real designated GM, detached writes, same-user browser, veto hooks; no complete barrier |
| E06 | Attack | use_item → actions.useActivity → Activity.use and rollAttack/rollDamage | NATIVE | hit/crit/miss, ammo, versatile, attack visibility, card recipients and native damage tray |
| E07 | Saving throws/checks | Actor5e.rollSavingThrow/rollAbilityCheck/rollSkill/rollToolCheck; card-selected owned targets | NATIVE | native DC, owner rolls, pending non-owned targets, changed target permissions |
| E08 | Damage/healing/temp HP | apply_damage → Actor5e.applyDamage, damage-application tray | NATIVE | resistance/immunity, rounding, temp HP, healing cap, explicit proposal/override, lost reply |
| E09 | Spell use | Activity.use, native usage dialog context/scaling, consumption and concentration | NATIVE | all four books, slots/pact/free use/ritual; B policy gates separate, real casts not verified |
| E10 | Cast activity | Cast.use, ActivityChoiceDialog, cachedSpell/getCachedSpellData, actual cache binding | PARTIAL | cached/uncached, multiple activities, no duplicate, charge/slot, cachedFor, invalid/private spell, late writes |
| E11 | Resource consumption | native Activity.use and ActorDeltasField; native slot options | NATIVE | charge, item/ammo, actor resources, slot level, cancellation, GM-only no-consume |
| E12 | Active effects/concentration | usageMessage.system.getEffects, effect-application._applyEffectToActor | PARTIAL | effect lifecycle, source/target permission, concentration replacement, linked actors and late hooks |
| E13 | Summon | activities rejected as canvas-dependent in actions/activitySupported | BLOCKED | identify actual Summon placement dialog/Token creation workflow from installed system; token ownership, scene/regions, cleanup; no raw create substitute |
| E14 | Teleport | activities rejected as canvas-dependent | BLOCKED | identify installed Teleport dialog and native movement path; grid, collision, elevation, combat, regions; no coordinate patch substitute |
| E15 | Transform | complex-activities planForm/applyNativeForm invokes original card callback | PARTIAL | self-form only; removal; actor/token replacement, multi-target/canvas/profile changes unqualified |
| E16 | Enchant | planEnchantment/applyNativeEnchantment, native card/eligible item workflow | PARTIAL | bounded non-self/unscaled owned item; self/scaled/external or canvas target missing; concentration, permission and effect deletion |
| E17 | Order | planOrder uses native usage costs/dialog, activity.use and observed progress | PARTIAL | bounded facility order; payment, bastion turns and complex decisions separate; compare exact costs/progress |
| E18 | Templates/regions | headless use suppresses template placement; no demonstrated native region action | BLOCKED | real canvas placement/region behaviors/hooks, cancellation, visibility; do not model geometry manually |
| E19 | Native targeting | parent targets.mjs exact scene/token/actor resolution; TargetsField.getDescriptors; worker reauthorization | PARTIAL | scene/actor access, hidden tokens, target context changes; headless cannot certify sight, collision or canvas targeting |
| E20 | Inventory/stack | give_loot exact preview → staged import/inventory; native consumable stack adapter; edit_actor embedded updates | PARTIAL | quantity-1 staged subset, stack vs separate, charged/nonstackable, NPC/PC, transfer/container/bundle/quantity/equipment; native drop parity |
| E21 | Compendium import | document-imports → fromCompendium, createDocuments/createEmbeddedDocuments, createWithContents where supported | STAGED / PARTIAL | item/actor/contents, source lineage, native drop reset/advancement/Cast hooks; actor/pack permissions, quantity/equip; exact operator fixture |
| E22 | Scroll creation | Item5e.createScrollFromCompendiumSpell → native item creation | STAGED | levels 0/1/9, native DC/activity/charges, source/translation, no hidden writes; character scroll restriction |
| E23 | Roll tables | RollTable.roll/draw/drawMany/resetResults, graph authorization | STAGED | recursive formula/ref normalization, replacement/exhaustion, private graph and chat; roll classified mutating conservatively |
| E24 | Cards | Cards._drawCards/pass/deal/shuffle/recall, Card.flip | STAGED | private hands, faces, origin, counts, implicit notifications, player restrictions; no player enabling without evidence |
| E25 | Playlists | Playlist.playAll/playSound, stopAll/stopSound, playNext, cycleMode, embedded sound updates | STAGED / PARTIAL | actual audio state, sequence/shuffle/repeat/volume; pause/resume not implemented/verified |
| E26 | Rests | Actor5e.shortRest/longRest, rollHitDie, preRestCompleted for preview | NATIVE | hit dice, short/long recovery, slots/HP/exhaustion, zero preview persistence including chat and late writes |
| E27 | Scene activate | Scene.activate | STAGED | linked playlists, scene view, prior active state; token movement and region actions not covered |

References: [prior world audit](NATIVE_FIRST_WORLD_ACTIONS.md), [world test matrix](NATIVE_FIRST_WORLD_TEST_MATRIX.md), [complex activities](NATIVE_FIRST_COMPLEX_ACTIVITIES.md), [transaction design](NATIVE_FIRST_TRANSACTION_SAFETY.md), [release handover](NATIVE_FIRST_FINAL_HANDOVER.md), [core Combat API](https://foundryvtt.com/api/v14/classes/foundry.documents.Combat.html), [core RollTable API](https://foundryvtt.com/api/v14/classes/foundry.documents.RollTable.html), [core Cards API](https://foundryvtt.com/api/v14/classes/foundry.documents.Cards.html), [core Playlist API](https://foundryvtt.com/api/v14/classes/foundry.documents.Playlist.html). Prior audit pins dnd5e tag release-6.1.0 at 0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb; verify installed source before claims of GUI parity.

## Security workstream 8

| ID | Control / finding | Candidate action | Adversarial acceptance |
|---|---|---|---|
| S01 | MJ/player | preserve dispatcher role checks, restricted session and full-GM staging guard | role downgrade before/after, worker role mismatch; no output or write beyond current authority |
| S02 | Ownership | retain worker document ownership and applyDamage permission; source proof is not authorization | revoke actor/item/pack ownership between planning and execution |
| S03 | Visibility | exact worker target UUID, bare actor observer, hidden token and active/authorized combat scene checks; parent re-resolves saved proposal UUIDs | invisible actor, hidden token, inactive/private scene, wrong UUID; denied before write |
| S04 | Identity/session | transaction binds world/user/session/role; proposal binds hashed login session and role, in addition to world/user; no cookie in journal | same account new login, different world/role, concurrent bind/rebind, wrong transport identity |
| S05 | Transactions | expired AsyncLocalStorage context refuses both mutation and transaction reentry; closing scope drains outstanding transport before retiring marker | detached callback after return; active transport escapes callback; no overtaking |
| S06 | Snapshots | keep pre-write snapshots, no automatic restore; snapshot cannot prove exclusive writes | unrelated human edit before/after capture, revoked ownership, failed finalize |
| S07 | Human concurrency | process-local lock is not server lock; no CAS or distributed barrier demonstrated | same-user browser/other GM update actor/scene during snapshot and native action; retain quarantine where ambiguous |
| S08 | Process concurrency | exclusive pending marker only coordinates processes using same trusted receipt directory and world ID | child OS process using shared dir denied; different dirs/hosts not coordinated: release blocker until deployment topology proved |
| S09 | Interruptions/timeouts | recheck cancellation and scope after durable journal creation before transport; do not release queue during escaped in-flight write | pre-send cancellation, worker/socket lost reply, late callback, process death, restart |
| S10 | Partial results | preserve unknown outcomes; do not issue usable proposal on uncertain native completion; mark existing proposal uncertain on reconciliation metadata | apply partial damage/effect, native child fault, completion metadata, ack mismatch; no replay |
| S11 | Idempotence | existing persistent request digest + operation ID; refuse rebind and use before bind complete; exact user/world journal; no cached result replay | duplicate ID, changed digest, simultaneous processes, force cannot override uncertain proposal |
| S12 | Restore | no automatic online restore; preserve receipts and snapshots for operator reconciliation | changed fields, ID reuse, external edits, manual offline procedure only |

Synthetic tests added to existing CI test files, not a real Foundry run. No removal of legacy logic, source gates, network controls, journal entries or staged uncertainty gates. Do not use source policy changes as reason to widen Foundry role or ownership checks.

## Agent B review (first published increment)

The first increment on feat/recentered-source-policy changes rules-admission, rules-catalogue, source-policy and spellbook; source declarations are distinguished from certification, exact UUID and pack/document observer checks remain, raw type/ID/edition and four books are enforced in declared mode. No direct change to role, session, transactions or worker permissions observed. This is a static review, not a security sign-off. Check B's final SHA again before integration. Require synthetic and staging adversarial tests of revoked pack permission, contradictory raw/prepared metadata, nested/Cast/scroll spells, spoofable caller-writable source packs, and no new permissions/approval of homebrew. Do not treat caller-visible editable metadata as independent authenticity evidence. Worker response currently announces spell_policy certified in declared mode: B already coordinated its correction with C/A; do not change worker in E.

## Staging recipe and coordination

Prerequisite: C publishes exact qualified runtime, isolated world ID/endpoint, private evidence of no production connection and no boot writes, approved synthetic fixtures, distinct player/GM sessions, and a reserved exclusive slot; A approves combined candidate. Until then live status BLOCKED / NOT RUN. Do not start a second worker, change network/boot, or test the production world. Follow existing WORLD_SERVER_RECIPE, TRANSACTION_SAFETY, FINAL_HANDOVER. Every write that returns observed_unqualified stops the sequence: preserve receipt, inspect persisted state offline and only resume through authorized operator reconciliation. Never delete a journal to make tests pass.

For E01–E27 record test ID, exact commit and runtime versions, fixture hash, user/role, permission/visibility state, native GUI action and selected options, pre-state docs, persisted post-state docs, effects/resources/chat, operation ID and transport acknowledgements, completion status, external actors/clients, receipt and outcome. Compare GUI on one disposable fixture with MCP on an equivalent independently restored fixture. Random rolls compare native formulas/options/invariants, not coincidental identical values. Use isolated synthetic accounts and no campaign content. For S01–S12 inject each fault before dispatch, after dispatch/before reply, after ack/before finalization and during asynchronous child activity where relevant. Collect independently persisted state and non-leakage evidence; mark PASS only with matching behavior and permission boundaries. FAIL for demonstrated mismatch; BLOCKED for missing environment/unsafe execution; NOT RUN for unexecuted cases. Preserve logs privately, publish only aggregate results.

A owns integration and release gates, B source authorization and declarations, C runtime and exclusive staging, D character progression, F agent behavior and uncertainty handling. E changes remain scoped to world security/transaction and the associated tests. No production cutover or merge is requested.

## Independent upstream source check, pinned D&D5e 6.1.0

The public Git tree at [0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb](https://github.com/foundryvtt/dnd5e/tree/0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb) was inspected independently of the MCP. This establishes concrete native mechanisms, not installed-runtime equivalence.

- E13 Summon: [SummonActivity](https://github.com/foundryvtt/dnd5e/blob/0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb/module/documents/activity/summon.mjs#L121) checks TOKEN_CREATE and system allowSummoning; _prepareUsageConfig depends on canvas.scene; _finalizeUsage calls placeSummons. placeSummons resolves profile/actor, calls preSummon, getPlacement → TokenPlacement.place, computes getChanges/getTokenData per token and fires preSummonToken/summonToken/postSummon around native scene token creation. The native method catches some errors; a fulfilled use promise does not imply summons exist. A correct adapter must preserve native placement, source access, token creation permissions, callbacks and exact count/acknowledgements. BLOCKED on actual canvas service, not on independent content certification.
- E14 Teleport: [TeleportActivity.planTeleport](https://github.com/foundryvtt/dnd5e/blob/0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb/module/documents/activity/teleport.mjs#L80) uses controlled/scene targets and native canvas grid, invokes preTeleport/teleport/postTeleport; the card callback invokes the planner, not a document coordinate update. BLOCKED without a real authorized canvas and its selected tokens/movement workflow.
- E18 Regions: [TemplatePlacement.fromActivity](https://github.com/foundryvtt/dnd5e/blob/0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb/module/canvas/template-placement.mjs#L87) uses native unit conversion, TemplatePlacement.place → canvas.regions.placeRegions, token-attached shapes, level ID and native creation hooks before Region documents are created. A raw Region document is not a replacement for GUI placement. BLOCKED on real canvas.
- E25 Pause/resume: core v14 [PlaylistSound](https://foundryvtt.com/api/v14/classes/foundry.documents.PlaylistSound.html) exposes pausedTime state and [Sound](https://foundryvtt.com/api/v14/classes/foundry.audio.Sound.html) has audio playback pause/play; [Playlist](https://foundryvtt.com/api/v14/classes/foundry.documents.Playlist.html) exposes playSound. These do not alone prove distributed pause from a headless client with no real playback position. Do not fabricate pausedTime or equate stop/start with pause/resume. Inspect installed GUI callback and actual browser audio before implementing.

## Integration checkpoints

- E first draft PR #216, head 3d91b0db7d8a43d240ee428c576449c1af461b11, PR workflow 48905762408: five jobs succeeded (Node 20/22/24.22.3/26.14.0, backup roundtrip). This confirms synthetic regressions at that head, not Foundry.
- B #213 head 23113d40c3f894c703f2909bd1f9bc11a71c8f2c: reviewed updated source-policy at exact SHA, including one authenticated raw read at use, exact current metadata, repeated pack/document and owned item checks. No direct permission widening in inspected changes. Raw metadata remains declaration, not authenticity; require negative tests for caller-writable/spoofed sources and the remaining post-check race. No final security approval.
- C #215 head 0238144b344d1a73e899d83472183acd1c8eddf6: agent reports synthetic CI success but SSH errors; no qualified live staging. Overflow UID witness is separately root-controlled with kernel context and exact inode checks; this is a design change requiring independent operator/kernel proof in actual LXC, not approval of UID 65534 itself.
- C/E2 classification: parent nativeRequestMayWrite and worker observer agree for valid explicit action requests; qualificationRequestScope additionally denies all world operations except approved inventory, and rest preview is not in its read allowlist. That is a staging qualification restriction, not a missing public dispatch adapter. Do not remove it to simulate passing tests. Jointly review exact scope per fixture/action, worker read/write classification, boot-write audit before treating any boot error as proof of no mutation, and read/preview late writes. No change to boot/network/worker scope in E.

## Final review increment (base 6bb14d0e3d624b86afbf246b9356b48e51ad876d)

Independent #215 verdict: BLOCKED for real qualification, see #215 comment 7669226632. Root witness improves file identity but does not bind mount namespace or exclusive session freshness; establish operator trust, PID1 stability and service identity independently. No production action.

Transport and completion observer now share request-write-policy.mjs; the qualification fixture allowlist remains separate and stricter, intentionally. Fulfilled transport results explicitly reporting partial/uncertain or reconciliation are quarantined at transport level, preventing subsequent sends and new mutation IDs from bypassing the pending world marker. Tests added to test-native-queue.mjs; execution not yet observed. This is not a server lock or atomicity guarantee. Existing process-local serialization, shared-directory exclusive marker, identity and persistent operation journal remain intact.

Inventory review: editItems and useActivity require checkRuntimeOwned even for non-spell existing items; this can reject legitimate native-created items lacking exact compendium lineage. B notified on #213 comment 7669300084. No unilateral removal of source gates; spell/Cast/scroll rules unchanged.

Completion integrity #219/#220 checks clone and serialized native change set, plus current source permissions. It does not guard concurrent persistent actor changes with CAS, nor prove that every later native write is identical to the first payload. Preserve transaction reconciliation and real concurrent UI tests.

All E01–E27 and S01–S12 real cases remain NOT RUN/BLOCKED pending exclusive staging approval. No new functionality declared qualified. E13/E14/E18 need real canvas, E25 playback pause/resume needs native audio evidence; no simulated success. Remaining work includes review #218/#221, boot-write uncertainty with C, server-side concurrency and permission changes, inventory policy with B, and real parity.
