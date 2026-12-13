# Native First — Agent B: source policy, independent certification and handover

Issue #208; baseline #206 5b1f62a5380e5a15fac0997d5b56320d59190025, target integration/native-first-recentered. Review #201–#206, NATIVE_FIRST_RECENTERING.md, NATIVE_FIRST_FINAL_HANDOVER.md, coordinator #214, Workspace #38 and its batch-qualification guide. Candidate only, no merge, staging write or production change.

## Contract

- The administrator alone selects FOUNDRY_NATIVE_SOURCE_MODE. certified remains the default. A missing catalogue or a refused proof does not switch the mode. Invalid explicitly configured catalogues still refuse. No public tool argument selects a mode.
- native-declared authorizes an exact caller-visible installed 2024 Item for native use, not independently reviewed publisher content. The only spell books are XPHB, FRHoF, AU, EFA. This applies to every spell even if a grant, equipment, import, scroll or Cast path requests it in a different domain. Non-spell Items are not filtered by those four books.
- An exact typed UUID, matching pack, Item type, raw ID/type/edition, document/pack OBSERVER permission, world, identity, role and worker binding are required. Contradictory, unknown and excluded spell declarations refuse. No inferred XPHB membership from the dnd5e.spells24 pack or SRD label; no inferred relationship from same name, identifier, ID or split. Known book-label spellings are declarations, not document aliases.
- Ordinary at-use admission performs one authenticated exact server raw read, rechecks source context and permissions, compares ID/type/edition, raw identifier, modifiedTime when present, spell level and canonical declared book. It does NOT certify every mechanical field, perform triple projection, or guarantee absence of a subsequent external concurrent edit. Existing transaction, native completion, uncertain outcome and isolation protections are not altered.
- Owned Items require an exact unique lineage, current ownership, unchanged parent/Item identity and permission before and after the asynchronous source resolution and use check. Owned spells retain mechanical comparison and allowed native acquisition-state rules. No relaxed comparison after refusal.
- certified still uses operator catalogue, independently reviewed coverage, verified raw bytes, native projections and separately reviewed correction lineage; existing certified negative tests remain. Historical fidelity remains a separate unresolved question when records are missing. No aliases, replacement or certification manufactured here.

## Registry and workflows

Declared discovery uses native spell list UUIDs and the full visible document, not a catalogue or an index-only entry. Discovery is explicitly not an at-use admission. Certified discovery still uses the reviewed candidate catalogue and index consistency. Known positively classified exclusions can be filtered from the selectable list; unresolved/contradictory visible entries and ambiguous admitted duplicate identifiers refuse. Hidden packs are never resolved by the discovery adapter. No pack ranking. The final plan, apply and pre-create checks remain at the existing use points. Preparation/level/choice orchestration belongs to D; the existing restrictions are retained.

Audit of call sites at the baseline:
- build, run, rules-preflight: shared runtimeAdmissionReport/assertRuntimeSource/owned checks.
- advancement-driver: selected/automatic grants and asynchronous native completion verifier recheck shared policy.
- starting-equipment: root, exact linked sources, category registry and nested content use shared assertions.
- document-imports: exact compendium Item, scroll, nested world/actor import checks call the policy; no change to dispatch/lifecycle permissions.
- actions: owned Item, linked Cast source and owned spell rechecks are retained.
- source discovery never substitutes a corrected or legacy UUID. Native registered redirects remain relevant only as existing diagnostic/historical context, not ordinary admission equivalence.

## Coordination and integration gates

- C / #209 / #215: worker owns response propagation. Use nativeSourcePolicyMetadata() after server-selected setNativeCatalogue; it exposes mode, exact four books, certification required/not_claimed and configuration-only scope. The baseline and C candidate still have a hard-coded spell_policy:"certified" in the declared response. This is a REQUIRED integration fix, not a certification claim. B does not edit worker.
- D / #210: only spell source discovery and catalogue gate touched in spellbook.mjs. No change to orchestration, choices, acquisition counts, recovery, native writes or preparation context.
- E / #211: review ownership/context race tests and transaction boundaries. Native give_loot parent routing still calls planInventoryAcquisition, whose legacy book2024 gate can exclude WoW/AU inventory before the worker. Coordinate a server-owned declared preflight without weakening GM, exact source, type, edition, visibility, quantity, preview or transaction checks. Do not select a mode in tool arguments or fall back to legacy. B does not modify the E-owned route. Native add_from_compendium exact-source route is distinct from the old name/ranking/correction substitution handler; no changes to legacy mode.
- Workspace #38 stays independently useful for review, evidence, coverage and native projections. Its converter output is not ordinary eligibility or an operator runtime manifest by itself. Existing corrected/generated content must be selected by its exact UUID; no alias/split certification. The generated list pages merge with SRD lists: examine actual collisions privately rather than assuming equivalent entries. Coordinate official errata as dedicated content corrections, not runtime patches.

## Anomalies and errata review

Existing Workspace correction module documents Plutonium missing advancement grants, incorrect activities/effects, and manually maintained or generated copies. The same short ID across packs is NOT identity. The independent audit cited in the final handover still reports unresolved reference occurrences, including historical lineage; this PR does not resolve them by name. Verify exact current installation before changes.

Official sources consulted (12 Dec 2026):
- D&D Beyond PHB 2024 errata, 30 April 2025: https://www.dndbeyond.com/sources/dnd/sae/players-handbook — examples for review include Conjure Elemental/Fey/Minor Elementals scaling, Flaming Sphere school, Giant Insect HP scaling, transformation temporary HP duration, and Goliath/Grappler/Poisoner/Telekinetic/Shield changes.
- D&D Beyond changelog: https://www.dndbeyond.com/changelog/ — review AU spell attack display/duplicates, EFA Dragonmark prerequisites/lists, FRHoF feature-level fixes. Platform bug fixes are not necessarily printed rule errata. Do not use forum claims as rule proof.
- Foundry native spell-list registration: https://github.com/foundryvtt/dnd5e/wiki/Linking-Class-Spells.

No current installed private document was compared against an official book in this PR. No mechanical corrections, publisher-equivalence claims or catalogue entries are generated. Workspace should record exact reviewed source UUID, book/version/section, observed discrepancy and separate corrected document; verify mechanics and native list/advancement membership after the correction.

## Qualification

Synthetic tests in scripts/test-rules-compliance.mjs and scripts/test-operator-provenance.mjs cover four-book policy, excluded/unknown/contradictory metadata, exact raw identity, no catalogue in declared mode, certified refusal, invalid mode, world/role/pack/document permissions, raw read drift, ownership/lineage drift, registry ambiguity, private packs, no index dependency, and native import/scroll adapter calls. Fixtures are fictional; fake socket results are not Foundry evidence. Existing CI covers general/native runtime and both locales. See exact final PR head workflow checks for results.

Real Foundry 14.371 / D&D5e 6.1.0: NOT RUN. C reports staging blocked pending independent isolation review and actual worker qualification. Do not circumvent. Before activation: G1/G2 isolated runtime/read, G3 non-caster build/levels 2–3 with UI oracle and no preview writes, G4 declared spellcaster and actual registry/permissions/collisions, then E's world action matrix and transaction faults. Compare caller-visible real source metadata/revisions and Babele behavior. Test successful and refused sources, concurrent ownership/pack change, worker disconnect and timeouts. Never infer atomicity from a successful read or general test suite.
