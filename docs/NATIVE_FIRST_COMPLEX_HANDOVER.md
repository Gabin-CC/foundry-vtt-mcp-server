# Agent 4 — integration handover (draft)

PR [#181](https://github.com/Gabin-CC/foundry-vtt-mcp-server/pull/181) -> integration/native-first-p7. Baseline 40343975a4ec8db22a0c2712b3d19aa07f051ebd. No merge or deployment. Transaction #178 independent; no new transport or transaction queue.

## Delivered (two increments)

- Native conservative historical recovery, fresh ItemChoice replacement and repeatable feat/source checks; native manager remains responsible for nested synthesis; stop stale manager after session end.
- Actual starting equipment for opt-in build_actor decisions: native groups/reference/proficiency data, native createWithContents, embedded create and currency update, pending/acquired marker. No verified full native starting equipment wizard; selection orchestration is MCP-owned. Not globally idempotent for a new actor.
- Cast existing or missing cache: native detached getCachedSpellData discovery, exact actual cache callback and one native parent use; async onCreateActivities race remains a release gate.
- Enchant bounded same-actor non-self, Forward direct, simple Order native costs, self-form Transform native callback. Other variants refused, not implemented.
- Spellbook exact counts and explicit incomplete, source preflight, native states, no claim of full class chronology or 2024 coverage. No second slot calculator.
- Public tools remain build_actor/advance/complete_actor/use_item. New fields documented in protocol. Tests and audit docs; CI separate from live qualification.

## Coordination / release gates

Agent 1: review public use_item schema (cast_activity, enchantment_profile/item, order_size/quote, transform_profile), equipment choices and statuses, worker guard cleanup, mutation uncertainty, stale/external writes, source confidentiality, build partial reporting. Run integrated CI and isolated live cases with #178. Never treat a snapshot as complete for multiple docs. Review potential overlap with native-actions and tool metadata before merge.

Agent 2: require independent 2024 validation and provenance for replacements including earlier-level prerequisites (native FIXME), recovered choice origin and repeated items. No certification of the eight actors or all subclasses.

Agent 3: identify native cache creation/import and equipment lifecycle/acquisition path. This slice plans native cache without persistence, then invokes parent use; reconcile async onCreateActivities and native equipment lifecycle. Coordinate Forward, templates, scenes/token lifecycle.

Agent 5: use step/options and ID values, retain existing decisions across calls, show equipment not_requested/planned/acquired and spell incomplete, never execute a child spell separately or retry uncertain writes. No change to agent repo.

Agent 6: verify native class/background startingEquipment and wealth coverage, exact spell lists and source data, nested grants, repeatable feats and import cache. No private materials copied into this public repo.

Remaining: complete source coverage and official legality, full equipment wizard (none located), non-fixed wealth and async Cast items as equipment, broader replacement variants/earlier-level prerequisites/same-step dependency choices, native spell progression coverage and history, Summon/Teleport/region placement and complex targeting, self/scaled/foreign Enchant, other Transform modes including tokens/formless, complex craft/harvest/trade/change orders, nested Forward/Cast chains, live qualification. No claim all requested mechanisms are done. The versioned adapters use internal interfaces only at identified narrow points and need live qualification. Review integration conflicts with Agents 1/2/3: same files changed on their branches. Do not merge this PR separately before integrated CI and isolated server matrix. No production changes.

Reference docs: [advancements](NATIVE_FIRST_COMPLEX_ADVANCEMENTS.md), [activities](NATIVE_FIRST_COMPLEX_ACTIVITIES.md), [protocol](NATIVE_FIRST_DECISION_PROTOCOL.md), [tests](NATIVE_FIRST_COMPLEX_TEST_MATRIX.md). Earlier base audit/architecture/migration/limitations/handover/recipe reviewed to locate scope; full line-by-line re-audit of #177/#178, upstream core v14 and complementary repos not performed in this slice. AGENTS.md was unavailable at the base. Complementary repository README scope checked, not changed. CI does not replace manual native source and runtime verification.
