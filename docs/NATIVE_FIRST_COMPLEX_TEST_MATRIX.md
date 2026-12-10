# Native First — complex decision test matrix

Status: existing/new unit mocks plus GitHub CI only; **all live cases NOT RUN**. Do not promote mocks to native parity.

| Case | Expected test and oracle |
|---|---|
| H1 historical ambiguity | Unit recovery rejects multiple feats, surplus choices and contradictory records. Live eight characters: compare known native records, separately list unknown/contradictory history. |
| A1 class/background equipment | Read-only entries exactly match document including grouping, count, linked, category and wealth; private link omitted; no actor/currency creation. Native acquisition remains unavailable. |
| A2 fresh ItemChoice replacement | Same level and documents, manual radio then selection vs MCP; assert native apply calls/order, old removed only after completed manager, native added/replaced records, other items/effects preserved. Include level with 0 normal picks and level with 1+ picks. |
| A3 invalid or abandoned replacement | Invalid UUID, duplicate same-level UUID, ineligible new choice, missing option, already selected swap, expired/stale actor, close/interrupt before commit. No persistent changes in discovery; no auto rollback after real writes. |
| A4 nested and repeated | Species->feat->trait, feat->spell, subclass->multiple options, invocation->capability, nested removed item with advancement; verify native synthesis and exact key occurrence for repeated feat, repeated advancement ID, multiple levels and #174–176 owned mastery. Compare actor IDs by source lineage, not temporary IDs. |
| S1 spells | Native sources: cantrip/known/prepared/always prepared/granted/innate, wizard, pact/Mystic Arcanum, subclass, EK, AT, Artificer, multiclass; permitted/refused replacement and class-specific choice. Validate with Agent 2 and list registry Agent 6; no WoW choices, no extra hardcoded lists. |
| C1 multiple | Two usable activities plus unavailable one, duplicate localized names, exact ID, invalid ID, omitted ID. No resource or chat in decision round; execute one selected native activity only. |
| C2 Cast | Native owned cache with two usable children; direct parent vs native UI; assert pre/post linked hooks, child identity in message, resource/slot consumption exactly once and effect lineage. Invalid child/hidden cache/complex child/no cache => refusal; no implicit cache creation for choices. |
| C3 P1 types | Enchant, Summon, Transform, Teleport, Order, Forward, unrecognized types fail explicitly prior to use. Candidate future adapters compare native profile selection, lifecycle, duration, costs, flags and effects. No claim migrated. |
| C4 targeting and template | Target single/multiple/allied/opposed/self, hidden target/nonobservable actor, unavailable scene, owner saving throws. Template disabled explicitly; no geometry claim. |
| T1 cancellation and interruption | No global transaction held awaiting a choice. Drop response before mutation, cancel before commit, worker dies before/after first write, timeout, lost acknowledgment, restart; #178 receipt and no automatic replay. |
| T2 external writes and permissions | Concurrent human/client modification between discovery and execution, role/ownership changes and private source. Validate as caller; fail closed if stale known option. Record unresolved races rather than claiming external lock. |
| T3 partial multi-document | Use chat/effects/consumption, build partial spellbook, nested grants; uncertain outcome surfaced, no snapshot pretending to cover all writes, no automatic restore. |
| M1 modules | Compare same allowlisted modules and versions; native hook traces and persisted data, check double execution / native user browser differences. |

## Reproducible server recipe (Agent 1/server)

1. Use isolated clone of the reference world, exact commit and installed 14.371/6.1.0, disposable GM and player identities, backup before testing. Keep production untouched. Apply common + #178 + approved Agent 4 changes only after review.
2. Select identical source UUIDs and decisions for manual and MCP cases. Snapshot relevant source docs and all affected documents, resources, flags, effects, tokens, scenes, templates and chat messages; never publish private data.
3. Record native method calls/arguments, hooks, actual user identity and server write acknowledgments; compare prepared values and underlying native data. Deterministic fixtures for dice, or compare invariants. A matching sheet alone is insufficient.
4. For missing/invalid decision, compare before/after world hashes excluding unrelated user actions; ensure no new chat, effects, resources or tokens. For commit, compare manual and MCP state and side effects, including resource/slot totals and nested synthetic steps.
5. Interrupt via isolated worker/service at controlled boundaries; record persistent mutation receipt and refusal on replay, reconcile with actual world state before any new action. Recheck permissions in both sessions; external writers are not locked by MCP. No automatic online restoration.
6. Record PASS/FAIL/BLOCKED/NOT RUN for each case with evidence, native logs and exact commit. Report absent features separately. A draft PR and green CI are not a server test.

New automated tests extend scripts/test-native-recovery.mjs, scripts/test-native-actions.mjs and scripts/test-native-resolution.mjs. The adapter tests exercise selection, callback scoping/cleanup, two native calls, replacement record and restricted equipment metadata with mocks; actual runtime integration, timeout fault injection and live parity are not run here. See PR #181 checks for final SHA.
