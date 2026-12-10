# Native First — world actions, staging integration (Agent 3)

## Current decision (supersedes initial candidate-only status below)

PR #180 now routes existing MCP tools through typed native action "world" in native-client/actions.mjs, using existing nativeOperation, dispatcher and worker. No separate queue or arbitrary JavaScript. Enable only on a disposable Foundry 14.371 / dnd5e 6.1.0 world with #178 and the exact configured world ID. Explicit default legacy selection is temporary coexistence pending qualification, not an error fallback. On staging, unsupported operations fail closed; an executed mutation returns observed_unqualified, parent marks uncertainty and retains #178 receipt, then returns an error requiring reconciliation. Do not retry. The native worker's returned observation is not a successful commit certification. Even table roll may normalize nested tables; treat conservatively. #178 currently classifies all new world actions as mutating, including reads; use ordinary list_documents for independent observations while a receipt is pending.

| Public tool | Native route / covered operations | Remaining gap / removal condition |
|---|---|---|
| gm_combat | Combat.create, create/deleteEmbeddedDocuments, activate, startCombat, next/previousTurn, next/previousRound, rollInitiative, rollAll, setInitiative, endCombat, delete | Confirm actual native dialog signature and callbacks; qualify async recovery and core turn hooks before retiring old gm.mjs arithmetic and raw updates |
| roll_table | RollTable.roll, draw, drawMany, resetResults; table/compendium UUID, nested refs preflight, show | Player linked/nested tables and chat restricted; public/blind chat not yet qualified. Retire tables.mjs roll/weight/range/markDrawn algorithms after native parity |
| cards | Cards.draw/deal/pass/recall/shuffle, Card.flip, list projected by role | Players limited to owned hands/stacks and visible data; draw/deal/recall and all chat publication remain restricted. Verify native implicit notifications and transfer origin permission. Retire old cards algorithms after parity |
| gm_music | Playlist.playAll/playSound, stopAll/stopSound, playNext, cycleMode; volume/repeat native embedded updates | No verified pause/resume API, audio state in real clients untested. Retire old playlist state writes after browser oracle |
| add_from_compendium | exact Item/Actor UUID; fromCompendium, createDocuments/createEmbeddedDocuments; Item5e.createWithContents; Item5e.createScrollFromCompendiumSpell | Non-character actor imports; one explicit source, no arbitrary overrides, no class grants, no bulk. Cast uses system lifecycle, never manual cache construction. Retire cast.mjs/scroll.mjs after all call sites audited and parity |
| give_loot | Existing exact acquisition plan and source book policy, one quantity-1 item, native import, existing actor snapshot | Bundled inventory and multi-entry/quantity unsupported; descriptive loot remains unchanged; validate native inventory reset/stack semantics |
| gm_scene activate | Scene.activate | Other actions retain current documentary/scene routes; qualify actual canvas/playlist changes |

## Async lifecycle findings

D&D5e 6.1.0 source (tag release-6.1.0 at 0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb): Combat5e start/end and turn callbacks call _recoverUses without await. Combatant5e.recoverCombatUses awaits performBulkUpdate and createTurnMessage, then fires dnd5e.postCombatRecovery. preCombatRecovery and combatRecovery can veto; missing post hook alone is not evidence of failure. Core _manageTurnEvents is designated-GM dependent. ActivitiesTemplate.onCreateActivities invokes createEmbeddedDocuments without await; CastActivity.cachedSpell uses native source indexing and cachedFor relativeUUID, getCachedSpellData is system-owned. Same-user browser hooks may duplicate or race; local lock is not external lock.

world-lifecycle-observation.mjs intercepts only known local native methods during an operation (combat _manageTurnEvents/_recoverUses/_onExit/_onEnter; Item5e._onCreate and actor.createEmbeddedDocuments for the import actor). It drains the promises actually started, restores originals, uses timeout only to fail, and reports observation counts. Cache getter and matching cachedFor entries are re-observed. This is NOT a complete barrier: work starting later, other clients, active GM election, module side effects, and server persistence require live verification. All staging mutations retain #178 receipts even when local observations look correct. No recovery, automatic replay or queue duplication.

## Additional documentary audit

D&D5e BaseActorSheet._onDropCreateItems / _onDropSingleItem do reset, consumable stacking, advancement decisions and onDropCreate beyond document creation. Native createWithContents preserves container links; import route does not certify complete UI drop parity. Item/Actor creation hooks, references, provenance, effect/activities and compendium permissions must be compared. Existing exact inventory plan provides legal policy, native execution does not certify 2024 legality. World imports use metadata and exact UUID, not exhaustive book verification.

Scene.activate merits native migration; simple journal, chat message, ActiveEffect and generic embedded CRUD can remain documentary when permission/hooks parity is established. Doors are Wall documents with door/ds fields: direct edits are not evidence of native door interaction or collision checks. Token placement is distinct from movement; canvas, collision and vision are not simulated. Scene activation is staged; token movement and doors require live investigation. No additional modules allowlisted. PlaylistSound playback may depend on local audio service; browser shared state is the oracle, no audio engine added.

## Contract and safety

Conditional tool schemas only in staging. Exact IDs or unique exact names (not fuzzy); combat end requires confirm=true; player session remains player. Table chat GM/self only, default off; cards chat option false, exact card IDs, hidden face/ID redaction, implicit native notifications require live test. Imports one source UUID, no overrides/class grants, quantities limited; no silent fallback. Staging is intentionally not normal multi-action play: receipt retained per mutation, stop/reconcile with #178 procedure. Public tool result may be error even if operation was persisted: this is deliberate.

See NATIVE_FIRST_WORLD_SERVER_RECIPE.md, NATIVE_FIRST_WORLD_TEST_MATRIX.md and NATIVE_FIRST_WORLD_HANDOVER.md. Initial inventory preserved below for provenance; historical descriptions of isolated candidates are superseded by this section.

# Native First — world actions (Agent 3, initial draft)

Base 40343975a4ec8db22a0c2712b3d19aa07f051ebd; independent transaction branch #178 at 9795f40dc2b91c143b957f4c00a256cb0007ce24. PR #180 targets integration/native-first-p7. No server, no merge. AGENTS.md returned 404 at base. This is a preliminary source inventory, not exhaustive line-by-line qualification. References: [P7 audit](NATIVE_FIRST_AUDIT.md), [transaction PR](https://github.com/Gabin-CC/foundry-vtt-mcp-server/pull/178), Foundry [Combat](https://foundryvtt.com/api/v14/classes/foundry.documents.Combat.html), [RollTable](https://foundryvtt.com/api/v14/classes/foundry.documents.RollTable.html), [Cards](https://foundryvtt.com/api/v14/classes/foundry.documents.Cards.html), [Playlist](https://foundryvtt.com/api/v14/classes/foundry.documents.Playlist.html). D&D5e tag release-6.1.0 resolved to 0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb; exact installed core patch still requires server verification.

## Inventory and migration decision

NATIVE_COVERED = existing native path; NATIVE_MIGRATION_REQUIRED = native equivalent with meaningful behavior difference; WRAPPER_REQUIRED = authorization, resolution, data policy or transport adaptation; MCP_SPECIFIC = MCP feature; UNSUPPORTED_NATIVE_RUNTIME = demonstrably blocked by current runtime; UNKNOWN = more evidence needed. Candidate adapters are not routed by worker or dispatcher, and are not qualified.

| Surface / current code | Classification | Native alternative, gap, boundary |
|---|---|---|
| gm_combat start, next, previous, end, status / src/gm.mjs handleGm, combatantLabels | NATIVE_MIGRATION_REQUIRED | CONFIG.Combat.documentClass.create, createEmbeddedDocuments, activate, startCombat, nextTurn, previousTurn, nextRound, previousRound, native turns; current arithmetic skips recovery and native ordering, chooses unrelated first combat when inactive. endCombat is dialog; delete is not equivalent to endCombat5e. |
| check initiative / native-client/actions.mjs rollInitiative | NATIVE_COVERED | Existing actor check; compare with Combat5e.rollInitiative(ids array), rollAll, setInitiative, group and defeated semantics. Do not duplicate Agent 4/2. |
| roll_table / src/tables.mjs resolveTable, normalized, rollOnce, markDrawn, handleTable | NATIVE_MIGRATION_REQUIRED | RollTable.roll, draw, drawMany, resetResults; custom random retries/normalization, manual nested writes and chat. Native recursive authorization not proven. |
| cards / src/tables.mjs handleCards, move helpers | NATIVE_MIGRATION_REQUIRED | destination.draw(source, n, {how}), source.deal(destinations,n,...), source.pass(dest,ids,...), shuffle, recall; reset() only resets in-memory data. Candidate GM-only; player hand secrecy unqualified. |
| gm_music / src/gm.mjs | NATIVE_MIGRATION_REQUIRED | playAll, playSound, stopAll, stopSound, playNext, native playbackOrder; old sets playing and selects first by sort. Volume is documentary but native update beneficial. Audio events/headless support unknown. |
| add_from_compendium / src/tools/compendium.mjs | NATIVE_MIGRATION_REQUIRED | game.items.fromCompendium / actor.createEmbeddedDocuments / collection.importFromCompendium as applicable; source resolution/translation policy stays; raw create bypasses preCreate; old class-save mutation and hand-built enchantments require Agents 2/4. |
| fetchUuid / src/compendium-fetch.mjs | WRAPPER_REQUIRED | fromUuid + exact pack and document permission; existing same-ID fallback must not establish provenance. Keep generic reads separate. |
| ensureCastSpells / src/cast.mjs | NATIVE_MIGRATION_REQUIRED | Item5e._onCreate -> ActivitiesTemplate.onCreateActivities -> native Cast cache. Old polls, manually builds effect, deletes duplicate caches and swallows invalid references. No new synthetic algorithm. |
| scrollFromSpell / src/scroll.mjs | NATIVE_MIGRATION_REQUIRED | Item5e.createScrollFromCompendiumSpell(uuid,{dialog:false,explanation:"reference"}) returns temporary Item5e; createEmbeddedDocuments later. Native factory computes challenge and activities; candidate only prepares data. |
| give_loot exact / src/inventory-acquisition.mjs | NATIVE_MIGRATION_REQUIRED + WRAPPER_REQUIRED | Preserve existing 2024 book checks, GM, snapshot and exact source policy; use native item creation; do not bypass current quantity/attunement/advancement policy. Candidate ordinary import not a drop-in replacement. |
| give_loot descriptive and currency / src/tools/world-misc.mjs | WRAPPER_REQUIRED | Keep explicit currency delta as MCP policy, native actor.update and embedded item create; no encumbrance computation. Chat after acquisition is separate effect. Transfers/container/bundles need native workflow. |
| edit_actor equipment/quantity / native-client/actions.mjs editItems | NATIVE_COVERED | Native actor embedded update; legal constraints Agent 2. |
| gm_scene activate / src/gm.mjs | NATIVE_MIGRATION_REQUIRED | Scene.activate; verify activation changes other scenes, playlist and view hooks. |
| gm_scene pull/darkness | WRAPPER_REQUIRED / UNKNOWN | pull socket for connected clients; darkness scene field update may be adequate, test transition hooks. |
| gm_token place/move/hide/show/remove/list | WRAPPER_REQUIRED / UNKNOWN | Scene.createEmbeddedDocuments, TokenDocument update/delete, native movement APIs; do not claim collision/vision parity. Native canvas movement requires investigation; raw coordinates remain explicit placement, not movement simulation. |
| gm_tile | WRAPPER_REQUIRED | Scene.createEmbeddedDocuments("Tile",...), confirm field migration and scene rendering; no graphical engine. |
| gm_show journals/images/scenes | WRAPPER_REQUIRED | Current explicit targeted broadcasts and preview; native journal show/image share may have dialogs or changed visibility, preserve force and recipient checks. |
| gm_permissions / src/gm.mjs permissionsOf, access.mjs | WRAPPER_REQUIRED | Native testUserPermission and compendium ownership, visibility mapping and projection; keep MCP boundary. |
| gm_pause | WRAPPER_REQUIRED | Native game.togglePause/broadcast parity TBD; no inferred state from missing ack. |
| create/update/delete_documents / src/tools/documents.mjs | WRAPPER_REQUIRED | Simple CRUD may remain where parity proven. Item/Actor/ActiveEffect, ChatMessage, Scene special mutations need lifecycle review; preserve keepId, snapshots, character write boundary. |
| list/get documents, world_info, next_page / documents.mjs, document-read.mjs | WRAPPER_REQUIRED / MCP_SPECIFIC | Native collections, pack index and ownership where helpful; projection, pagination, role/cursor bindings remain. |
| send_chat / src/tools/world-misc.mjs, tool-context.mjs, chat-privacy.mjs | WRAPPER_REQUIRED | ChatMessage.create and native visibility modes; preserve restricted whisper recipient policy, never expose other users' private messages. |
| localize_actor, gm_sync_items, gm_check_ids, gm_patch_items | MCP_SPECIFIC / WRAPPER_REQUIRED | Maintenance policies remain; native lifecycle for writes evaluated separately, content defects Agent 6. |
| upload_file | WRAPPER_REQUIRED | Existing file upload restrictions and acknowledgements; not gameplay. |
| audit_translation, search_text, find_references | MCP_SPECIFIC | No new gameplay engine. |
| snapshots | MCP_SPECIFIC | Agent 1; no online restore, do not claim reversible world transactions. |
| doors, walls, lights, conditions, active effects, folder and journal page | UNKNOWN / WRAPPER_REQUIRED | Generic document CRUD entry points; inspect per-document lifecycle and native scene/UI dependencies; no separate public tool assumed. |
| use_item/apply_damage/rest/roll/build/progress | NATIVE_COVERED | Existing worker; Agents 2/4 cover outstanding rules and complex choices. |

## Staged implementation

- native-client/world-combat.mjs: strict operation enum and explicit IDs; native document create/embedded create/delete, native turn methods, initiative, native turns projection. No automatic scene selection or UI confirmation bypass. Explicit deletion not equivalent to ending an encounter.
- native-client/document-imports.mjs: exact Item UUID, pack and document permission, native fromCompendium, native scroll factory; ordinary GM embedded import candidate; no Cast/container/grant handling. Existing policy and original acquisition plan must be reused before public integration. Native preparation is not proof of persistence.
- native-client/world-misc.mjs: limited GM table evaluation/draw/reset (no nested, world tables only, private publication), cards shuffle/recall/draw/deal/pass, playlist play/stop/next. Not exposed to players or dispatcher; no new public tool and no fallback. Not all options supported.

## Critical transaction evidence and contract

D&D5e 6.1.0 source [Combat5e](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/combat.mjs): startCombat, endCombat, _onEndTurn, _onStartRound and _onStartTurn call _recoverUses without await. [ActivitiesTemplate](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/templates/activities.mjs) onCreateActivities awaits cache data then calls actor.createEmbeddedDocuments without await. [Item5e](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/item.mjs) _onCreate calls system handler. A resolved outer native call does not prove all side effects have completed. Same-user browser can run originating-user hooks too. Core active-GM election, audio/canvas callbacks and modules may add asynchronous writes.

Agent 1 must qualify a completion barrier on native transport/hook side effects; no timer/polling used as proof, no independent transaction queue, no synthetic recovery, no arbitrary JS, no manual retry. Record actual remote writes and acks, retain uncertainty receipt on failure, include all affected docs. Avoid exposing a new operation until tested with #178. Until then the public path remains as at base; this is temporary coexistence, not an automatic fallback. Native adapter itself never calls old implementation.

| Operation | Mutation scope / potential effects | Ack / uncertainty |
|---|---|---|
| create/add/remove/activate | Combat, Combatant, other active combats, token movement histories, effects | multi-step; count/IDs and native result; inspect all affected docs |
| begin/next/previous/round/end/delete | Combat, effects, actor item uses, game time, token histories and module hooks | detached recovery/exit; outer result insufficient |
| initiative | Combatants, chat, recovery, grouped combatants | actual array IDs, native ordering, private rolls; no retry |
| table roll/draw/reset | results, nested tables, chat; normalize can write | roll explicitly normalize:false; draw and reset mutating; verify nested and compendium handling |
| cards | source/dest/origin stacks, chat/hook notifications | multi-document partial moves, return counts plus persisted comparison; no replay |
| playlist | playlists/sounds, audio events to clients | actual shared state and audio events; no simulated playback |
| item import | actor, item, effects, activities, source links, possible cached spells | native create ack not complete lifecycle; do not fabricate caches |
| scroll preparation | temporary item, native hook calls | no persistence intended; confirm hooks do not write; treat as mutating until proven |
| raw CRUD/loot/chat | docs, snapshots, chat/other side effects | retain existing #178 guarded transport; native replacement requires equivalent protections |

## Retirement and coordination

Public contracts unchanged in this draft. Proposed mapping: gm_combat start -> native create+activate (round 0); next on unstarted -> startCombat; subsequent next -> nextTurn; status must preserve legacy presentation or announce structured change; explicit combat ID/selection and token defaults in MCP wrapper; end requires qualified dialog-free native path, not delete substitution. All public name/UUID resolution, mode mapping, localization and role checks in MCP wrapper. Agent 5 to review before switch. Agent 2 to retain approved 2024 source/legality checks; Agent 4 handles enchantments/class grants; Agent 6 handles broken source UUID/translation. Do not turn on more modules or patch Foundry/dnd5e files. Once server oracle and transaction gates pass, replace public handlers and remove old turn arithmetic, table/card algorithms, playlist flag simulation, scroll construction and cast cache emulation; check imports of old functions and remove only when no callers remain.

## Status

Draft candidates and simulated tests only. No live Foundry, no verified audio/canvas, no module parity, no player-world migration, no public switch, no release approval. Further investigation needed on all UNKNOWN rows and on exact v14.371 runtime behavior.
