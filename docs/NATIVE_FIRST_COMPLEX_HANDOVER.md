# Agent 4 — integration handover (draft)

PR [#181](https://github.com/Gabin-CC/foundry-vtt-mcp-server/pull/181) -> integration/native-first-p7. Baseline 40343975a4ec8db22a0c2712b3d19aa07f051ebd. No merge or deployment. Transaction #178 independent; no new transport or transaction queue.

## Delivered

- Recovery: refuse ambiguous surplus/feat/contradictory history; recorded replacement left explicit. Existing provenance marker still insufficient.
- ItemChoice: native two-stage fresh replacement adapter on isolated preflight clone and manager flow, stable prior source/level; no synthetic deletion/update to actual actor.
- Multiple activities: structured choice and exact IDs, fail on ambiguity; allowlisted types. Linked Cast: native parent use and scoped native choice callback with owned existing cache, no duplicated consumption call. Refuse Forward and unknown types.
- Starting equipment: source-only native metadata, restricted linked refs, explicit acquisition_unavailable. No grant.
- Build: non-committed spellbook outcome reports partial actor instead of false success.
- Tests and audit docs. CI results in PR; no real server access.

## Coordination / release gates

Agent 1: review public schema cast_activity and statuses, worker guard cleanup, mutation uncertainty, stale/external writes, source confidentiality, build partial reporting. Run integrated CI and isolated live cases with #178. Never treat a snapshot as complete for multiple docs. Review potential overlap with native-actions and tool metadata before merge.

Agent 2: require independent 2024 validation and provenance for replacements including earlier-level prerequisites (native FIXME), recovered choice origin and repeated items. No certification of the eight actors or all subclasses.

Agent 3: identify native cache creation/import and equipment lifecycle/acquisition path. This slice rejects missing Cast cache instead of creating one before a decision. Coordinate Forward, templates, scenes/token lifecycle.

Agent 5: use step/options and ID values, retain existing decisions across calls, show acquisition unavailable, never execute a child spell separately or retry uncertain writes. No change to agent repo.

Agent 6: verify native class/background startingEquipment and wealth coverage, exact spell lists and source data, nested grants, repeatable feats and import cache. No private materials copied into this public repo.

Remaining: native full equipment acquisition, additional replacement variants and cancellation of already-applied replacement, complete spell progression and historical evidence, nested real tests, complex activities and canvas placement/collision/targeting, module hooks and permission/fault tests. P1 remains refused except existing basic native pathways. No claim that all requested mechanisms are done. The versioned adapters use internal interfaces only at the identified narrow points and need live qualification.

Reference docs: [advancements](NATIVE_FIRST_COMPLEX_ADVANCEMENTS.md), [activities](NATIVE_FIRST_COMPLEX_ACTIVITIES.md), [protocol](NATIVE_FIRST_DECISION_PROTOCOL.md), [tests](NATIVE_FIRST_COMPLEX_TEST_MATRIX.md). Earlier base audit/architecture/migration/limitations/handover/recipe reviewed to locate scope; full line-by-line re-audit of #177/#178, upstream core v14 and complementary repos not performed in this slice. AGENTS.md was unavailable at the base. Complementary repository README scope checked, not changed. CI does not replace manual native source and runtime verification.
