# Agent 2 — second increment / integration handover

This supplements the initial compliance, test matrix, legacy register and handover documents; where behavior has changed, this is the current state. PR #179 targets integration/native-first-p7. No production changes. #178 and #181 remain independent until integrated by the coordinator. All tests are offline/CI fixtures unless explicitly stated otherwise.

## Actual call paths and scope

| Path | Guard now invoked | Deliberate limit |
|---|---|---|
| build_actor | exact source admission, native choice admission before clone steps, initial spell plan admission, Wizard learning ceilings captured from native stages | declaration not publisher certification; build creation method and arbitrary historical allocations unverified |
| progress_actor / advance | exact class UUID and source, mandatory 13-class entry abilities, level 20 cap, native forward decision validation; standalone elective feat refusal | full provenance and historical acquisition not established |
| complete_actor | all planned spell source/type/level/list checks before first write, selected preparation context | existing-character selective additions/preparation refused without trusted acquisition/rest context; unprepared whole-list additions remain possible |
| edit_actor | native preview and preparation context before write | no trusted rest/level event; preparation mutation refused, not a general equipment ban |
| validate_actor | native evidence audit, exact spell lists and class-specific ceilings, known grants/cantrips; source and history diagnostics | final sheet alone cannot prove full entitlement or acquisition chronology |
| rest | prepared HP >=1, native class dice availability, short-rest dice restriction, denomination ambiguity | GM adjudicates time/interruption and long-rest interval; player commit refused without trusted context; native execution unchanged |
| use_item | character spell and Cast source admission; manual non-consumption GM-only | ordinary activities remain native; full activity/equipment/consumption evidence not established |
| imports | contract only | generic/import routes need Agent 1/3 integration; not protected by these changes |

The status codes concern only evaluated constraints. Source metadata admission is not the independent reviewed catalogue. Known unreviewed general-feat ability restrictions or repeatable special conditions may produce nonblocking UNKNOWN in this draft; this prevents certification and is an integration gate, not evidence that acquisition was lawful. Native feat prerequisites, category/minimum levels, exact repeatability and the verified Grappler and Great Weapon Master ability constraints are enforced. No generalized official feat catalogue yet. No duplicate slot table, no reimplemented advancement application, no rest healing calculator.

## Reviewed catalogue interface (Agent 6)

rules-catalogue.mjs accepts a trusted server-supplied manifest (schemaVersion:1, revision, entries). Each entry has canonical uuid, explicit aliases, type, edition, book, origin (official/verified_correction/custom/unknown), reviewRef, contentDigest; verified_correction also requires replaces and correctionReviewRef. A uniquely matching alias is required. The function only verifies the catalogue record; a trusted loader must pin revision, compare live canonical digest, check permissions, verify review references, and pass proof into the admission path. Never expose a player-supplied catalogue or treat self-declared flags as proof. Unknown/unreviewed records must not certify. Extend the agreed manifest with reviewed feat requirements (alternative/conjunctive ability predicates, acquisition category/context, repeatability conditions, and entitlement completeness), grant/choice restrictions and stable correction references; agree schema before using these fields. No official catalogue is bundled or invented.

Campaign spell books: XPHB, FRHoF/FRAiF (Forgotten Realms), AU, EFA. WoW is explicitly excluded. Applies only to spell admission; no blanket ban on other document types. Native PHB-to-SRD aliases accepted only if the pinned upstream registration is present. No same-ID or name equivalence. Agent 6 must verify book-code mapping against actual private compendiums and resolve metadata conflicts, especially other publisher formats.

## Acquisition and history

Applied operations distinguish USER_SELECTED, INFERRED (recovered candidate), DETERMINISTIC (current native automatic choice), and UNPROVEN historical fidelity. historicalEvidence supports RECORDED only when exact source, exact advancement ID, level and verified value agree; MISSING and CONFLICTING remain separate. This does not certify recovered records by final-sheet resemblance. #181 must preserve this contract for replacement/restore/reverse and earlier-level prerequisites.

## Tests and isolated server recipe

Run the repository CI and the rules compliance suite; synthetic fixtures cover all 13 primary ability sets, positive/negative multiclass directions, level cap, exact source and alias admission, native forward choice refusal, feat categories/prerequisites/repeatability, exact list/class ceiling, spell plan no-mutation before refusal, Wizard stage capacity, rest HP and dice, reviewed catalogue record, and history status. These fixtures do not establish native integration.

On an isolated copy with dnd5e 6.1 and the pinned Foundry version, after combining #178/#179/#181 and source loader:
1. Record actor/document snapshots and exact native version, module/pack revision. Try each class in both multiclass directions, including Artificer and missing/contradictory primary metadata. Verify rejection preserves documents and transaction reports no write.
2. Build all origin/background/class/subclass choices through native manager, deliberately fail an actual mandatory grant/choice, repeatable and nonrepeatable feat, ability prerequisite, level/category and epic boon. Compare native clone, final sheet, source digest and acquisition evidence.
3. Exercise Wizard levels 1,3,5 with legal/illegal sets, copying separately from level-up learning; Pact Magic, invocations and Mystic Arcanum, Eldritch Knight, Arcane Trickster, Artificer; native lists, granted/always prepared, cantrip count; verify correct source and separate class capacity.
4. Exercise trusted long/short rest and level event, legal/illegal class-specific swaps, no event and forged event. Verify once-per-event consumption and no replay after failure. Verify 0 HP, insufficient dice, same denomination classes, rest interval, interruption, native resource recovery and permissions.
5. Check armors, shield, nonproficiency penalties vs truly illegal casting, ammunition/slots/charges and actor ownership; no duplicate calculation. Validate exact imported legacy/unknown/custom/official/verified-correction/ambiguous alias and exclude WoW across every public import/casting/choice path.
6. Replay #181 explicit/automatic/recovered/conflicting cases, replacement including historical level, nested choices and missing evidence. Compare regulatory result separately from historical fidelity. Test stale references, exceptions and rollback against #178.

Regulatory references: official D&D Beyond Basic Rules 2024 (Creating a Character, Character Classes, Feats, Rules Glossary) and official Artificer class listing. For remaining paid-book-only rules, Agent 6/server reviewer must record exact book, edition, heading/page, verified rule predicate, native equivalent or required independent guard, canonical UUID/digest and tests. Specifically review feat alternatives and repeatability; Artificer entitlements; Pact Magic/Arcanum/invocations; class replacement/rest timing; origin/background ASI choices; subclass/nested grants. Do not copy entire protected books into repository.

## Explicit release gates

- Catalogue loader and reviewed predicates; full feat and mandatory entitlement completeness.
- Trusted rest/level-acquisition event bridge and class-specific replacement semantics; conservative draft blocks legitimate player rests/preparation changes absent evidence. Resolve before merge.
- #178 classification of preflight invalid_decision vs mutation/partial failures; authorization and rollback tests.
- #181 restoration/replacement paths and historical acquisition evidence; native automatic selection is not historical proof.
- Import routes and activity coverage; full semantic legacy audit remains unproved (see guard register).
- Real isolated Foundry test, not only synthetic CI.

No release readiness or full rules certification is asserted.
