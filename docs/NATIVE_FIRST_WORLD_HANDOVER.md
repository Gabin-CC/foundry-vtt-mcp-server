# Agent 3 — world actions handover (staging integration)

PR #180 targets integration/native-first-p7; #178 required for staging. No production, common branch changes, or merge. Existing public routes now reach the typed native worker action. No fallback on native error. See inventory, test matrix and server recipe. Current CI is mocked/static; live qualification is not run.

**Agent 1 (blocking for normal use):** review local promise observation and retained-receipt protocol. Combat5e._recoverUses and ActivitiesTemplate.onCreateActivities detach promises; Combatant5e.recoverCombatUses awaits performBulkUpdate and createTurnMessage then fires dnd5e.postCombatRecovery (can be vetoed by earlier hooks). Same-user browser/active GM/core/module tasks remain external. The observer only waits actual local promises; no time-based success. For action=world keep mutation classification conservative, independently recognize observed_unqualified in native transport, preserve receipt, consider worker recycle and full request/ack trace; authorize read classification only after no-write proof. Staging public routing marks uncertainty and throws. Never treat outer promise as completion, never restore/replay automatically. Integrate conditional tool schemas with your #178 schema changes.

**Agent 2:** exact give_loot policy reused; native imports and compendium metadata are not exhaustive legality certification. Review world actor/item source provenance, reference validation, character restrictions and native container semantics.

**Agent 4:** Cast imports use system _onCreate/onCreateActivities and native cachedSpell; no synthetic caches. Coordinate use/cast activity, spell consumption and duplicate cache tests. BaseActorSheet drop has reset/stack/advancement/onDropCreate behavior not fully replicated by CRUD; do not port algorithms. Class grants/overrides remain blocked.

**Agent 5:** conditional staging public contract: combat create/start/begin/turn/round/initiative/add/remove/end(confirm)/delete/status; table private modes only, card exact IDs/chat disabled, import exact one UUID, give_loot quantity 1. Error with receipt means mutation might have happened; stop/reconcile, never retry or fallback raw. Legacy mode temporary explicit default until qualification.

**Agent 6:** broken source UUID/Plutonium data gaps are content problems; exact native source, no same-ID fallback and no fabricated cached spells. Translation allowlist unchanged.

**Release gates:** live W01–W18 and #178 T01–T16, external mutation/permissions tests, native dialog signature, native audio browser parity, player linked tables/cards and chat, full drop/stack semantics, complete legacy caller inventory and actual removals after parity. No production release on CI alone.
