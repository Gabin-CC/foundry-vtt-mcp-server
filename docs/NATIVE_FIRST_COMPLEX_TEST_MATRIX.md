# Native First — complex decision test matrix

Status: existing/new unit mocks plus GitHub CI only; **all live cases NOT RUN**. Do not promote mocks to native parity.

| Case | Expected test and oracle |
|---|---|
| H1 historical ambiguity | Unit recovery rejects multiple feats, surplus choices and contradictory records. Live eight characters: compare known native records, separately list unknown/contradictory history. |
| A1 class/background equipment | Read-only entries exactly match document including grouping, count, linked, category and wealth; private link omitted; no actor/currency creation. Equipment opt-in: native Item.createWithContents, class/history OR/AND, categories and fixed wealth; compare full inventory, nested IDs/quantities and currency; pending/acquired marker and repeat on same actor. |
| A2 fresh ItemChoice replacement | Same level and documents, manual radio then selection vs MCP; assert native apply calls/order, old removed only after completed manager, native added/replaced records, other items/effects preserved. Include level with 0 normal picks and level with 1+ picks. |
| A3 invalid or abandoned replacement | Invalid UUID, duplicate same-level UUID, ineligible new choice, missing option, already selected swap, expired/stale actor, close/interrupt before commit. No persistent changes in discovery; no auto rollback after real writes. |
| A4 nested and repeated | Species->feat->trait, feat->spell, subclass->multiple options, invocation->capability, nested removed item with advancement; verify native synthesis and exact key occurrence for repeated feat, repeated advancement ID, multiple levels and #174–176 owned mastery. Compare actor IDs by source lineage, not temporary IDs. |
| S1 spells | Native sources: cantrip/known/prepared/always prepared/granted/innate, wizard, pact/Mystic Arcanum, subclass, EK, AT, Artificer, multiclass; permitted/refused replacement and class-specific choice. Validate with Agent 2 and list registry Agent 6; no WoW choices, no extra hardcoded lists. |
| C1 multiple | Two usable activities plus unavailable one, duplicate localized names, exact ID, invalid ID, omitted ID. No resource or chat in decision round; execute one selected native activity only. |
| C2 Cast | Native owned cache with two usable children; direct parent vs native UI; assert pre/post linked hooks, child identity in message, resource/slot consumption exactly once and effect lineage. Uncached native getCachedSpellData preview => no persistence; actual Cast.use creates cache only on execution. Invalid child/hidden cache/complex child => refusal. Native cache lifecycle races and single consumption must be measured. |
| C3 P1 types | Native Enchant non-self, Forward direct, simple Order and self-form Transform use the original methods; compare actual effect/profile/origin, child consumption, quoted costs/progress and native form changes. Unsupported variants, Summon, Teleport and unknown types fail before use. No claim of live qualification. |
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

## Additional mandatory live cases

| Case | Oracle / fault injection |
|---|---|
| A5 acquisition | Class/background sources with exact linked docs, OR choice, category with proficiency, 2 kits, quantity >1, fixed wealth. Compare native document IDs and nested containment, source, balance. Repeat grant to same actor; stop after marker, after item ack, before currency ack. Confirm no replay with #178. |
| A6 repeated / dependencies | Repeatable feat chosen twice from same source, nonrepeatable denied, spell beyond native max denied, unreadable pool/mandatory grant. Verify all recorded native choices, nested advancement occurrence, other effects/resources retained. Same-step dependency unlock and earlier-level prerequisites remain explicit gates. |
| S2 insufficient options | Deliberately omit class spell entries, no lowered count, status incomplete before any spell mutation; compare ordinary class spell vs grant and always preparation. Test every relevant subclass, pact and multiclass source. |
| C5 linked no cache | Delete cache in isolated copy, discovery selects child without write, execution native creates exactly one cache, correct child, one consumption. Interrupt between cache and choice, stale child/permission, native onCreateActivities race. |
| C6 complex | Enchant two profiles, target invalid/foreign, concentration ended, apply hook cancelled; await real persisted effect. Forward direct and chain rejection, exact consumption. Order build native size change, stale quote, valid simple order and unsupported trade; payment remains separate. Transform self-form profile change, compare native effect origin and dependent concentration; active-token and other modes rejected. |
| C7 canvas | Summon, Teleport, template Region/RegionBehavior: record native calls, placement, coordinates, scene/grid/levels, attached token and permission. Current headless path blocked. |
| T4 late completion | Expire advancement before/after #forward and #complete; late manager hooks refused, worker recycled, after-write state quarantined by #178. No claim that a sent write can be cancelled. |

Unit mocks cover the new source resolution/choice counts/permission cases, cache discovery, actual method dispatch, equipment nested creation and duplicate grant guard, native cost quote and form callback. They are not tests with a loaded Foundry server. All real cases remain NOT RUN.
