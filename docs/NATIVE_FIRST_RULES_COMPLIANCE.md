# Native First — independent 2024 rules compliance (increment 1)

Status: draft, based on 40343975a4ec8db22a0c2712b3d19aa07f051ebd. Not a release or certification. Scope: Agent 2. P7 review in #178 is the architectural baseline. No server, production, module or compendium changes.

## Contract

The native system executes actions, prepares data and applies advancements. Compliance consumes native facts, canonical source evidence and reviewed official constraints. It does not construct an actor, recalculate HP/AC/slots, grant features, apply effects, resolve choices or repair documents.

Each finding has code, status, severity, rule, blocking and optional document, evidence, observed, constraint and corrective_action. Status: CONFORME (only the specified check), NON_CONFORME, NON_VERIFIABLE, DECISION_MJ_NECESSAIRE. An empty or incomplete set cannot certify a character. A confirmed violation dominates unknowns; unknowns dominate an unresolved context. Blocking is conservative for preflight; audit is read-only and has no write permission implications. Never turn a source declaration into evidence of official legality.

The existing validate_actor status/summary still describes native mechanical checks; the new compliance section is independent and deliberately reports NON_VERIFIABLE where canonical/history evidence is missing. A consumer must inspect both, not read passed_native_checks as a certificate. No new public tool or dispatcher parameter.

## Sources

- [2024 Basic Rules, Creating a Character, Level Advancement and Multiclassing](https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character): maximum level 20; entry to a new class requires the relevant primary abilities of current and incoming classes, threshold 13; class-specific access is independent of combined slots.
- [2024 Basic Rules, Character Classes](https://www.dndbeyond.com/sources/dnd/br-2024/character-classes): primary ability conditions, initial versus multiclass proficiencies, class-specific spell lists and replacement timing.
- [2024 Basic Rules, Feats](https://www.dndbeyond.com/sources/dnd/br-2024/feats): category, prerequisites, repeatability, ASI cap; individual exceptions differ.
- [Official class catalogue](https://www.dndbeyond.com/classes): Forge of the Artificer lists Intelligence as primary ability. Exact book section and complete class mechanics remain server verification.
- [D&D5e 6.1.0 ClassData](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/class.mjs): primaryAbility.value (Set), all (boolean).
- [D&D5e 6.1.0 FeatData](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/feat.mjs): validatePrerequisites(context) returns Map with level, items, repeatability checks; assertPrerequisites wraps native predicates. Neither covers all ability-score prerequisites or cross-UUID equivalence.
- [Advancement documentation](https://github.com/foundryvtt/dnd5e/wiki/Advancement): use recorded advancement values, not a feature-by-level table.

## Audit of P7 removed controls

Classification is about replacement of the *guarantee*, not fidelity to legacy code. See [companion diagnostic register](NATIVE_FIRST_RULES_LEGACY_REGISTER.md) for 121 extracted old diagnostic call sites. Native code and static review do not demonstrate live parity. UNKNOWN entries stay unresolved.

| Legacy file/function or group | Prior guarantee / rule | Native/module evidence and gap | Classification | Priority / test |
|---|---|---|---|---|
| actor-multiclass.planMulticlass | all current and incoming class ability minimum, level ceiling, first/secondary entry | ClassData.primaryAbility, prepared level, native grants; entry check added; canonical coverage and chronology pending | VALIDATION_REQUIRED | P0 M01–M06 |
| actor-multiclass-spells, class-spell-access.classMaxSpellLevel | per-class spell access and shared slots | spellbookFor uses native slot model and registry; no duplicate slot formula | NATIVE_COVERED for calculations, VALIDATION_REQUIRED for source/access evidence | P0 S01–S04 |
| actor-build, advancement, root-sources-2024.rootEvidence2024/loadRoot2024/discoverRootSources2024 | exact root edition, class/species/background sources and allowed choices | native type/permission and manager; edition and reviewed lineage not native guaranteed | VALIDATION_REQUIRED | P0 P01–P06 |
| book-sources, imported-2024-spells, compendium-fetch | canonical identity and official catalogue | generic same-ID fallback cannot prove identity; agent 6 approved mapping required | MODULE_COVERED only after proof, otherwise UNKNOWN | P0 P01–P06 |
| actor-migration-2024, migration-chronology | select 2024 replacements and historical order | user selects order/content, no automatic inference | ADJUDICATION_REQUIRED | P0 H01–H04 |
| ability-constraints.validateForward/solveAbilityConstraints, ability-reconstruction | historical increases and prerequisite solving | native current ASI driver checks slots/caps; solving historical score allocations is not historical proof | VALIDATION_REQUIRED for evidence, REDUNDANT for re-solving execution | P0 F04/H01 |
| reviewed-feat-rules, advancement-audit.verifyFeatChoice/checkFeat/checkItemChoice | acquisition level, category, ability, repeatability, restrictions | native FeatData validates declared level/item/repeatability, ItemChoice/ASI driver checks offered options; complete official metadata absent | VALIDATION_REQUIRED | P0 F01–F06 |
| advancement-audit.checkAdvancement | mandatory class/subclass/species/background grants, trait/ASI choice completeness | native manager applies grants; canonical source can be incomplete, embedded values may be missing | VALIDATION_REQUIRED | P0 A01–A04 |
| advancement-replay, choice-recovery-2024, actor-rebuild | replay recorded choices and order | current recovery infers by owned names/traits/feat order; not proven historical choices | VALIDATION_REQUIRED | P0 H01–H04 |
| actor-complete, actor-validate.validateActor2024 | final feature/choice audit, spell entitlements | native audit checks preparation and spellbook; no full legality guarantee | VALIDATION_REQUIRED | P0 A/F/H/S |
| actor-validate.scaleAt and spell slots, character-hp, dnd5e calculators, formula-numeric | derived HP/CA/slots/scales/bonuses | prepared values and native slot models; no legacy recalculation | NATIVE_COVERED subject to manual parity | P1 N01 |
| actor-edit.preparedMax/planActorEdits | count, timing, replacement | native prepared max enforced on edit; rest/level-up permissions not established by max | VALIDATION_REQUIRED | P1 S05–S07 |
| actor-edit.checkEquipment, actor-validate.equipmentKind | armor/weapons/shields and prohibited combinations | untrained equipment not inherently forbidden; consequences/context require live check | INVALID_LEGACY_RULE for blanket prohibition; ADJUDICATION_REQUIRED for ambiguous action | P1 E01–E03 |
| spells, spell-class.spellClassIdentifier/setSpellClass, subclass-spells, actor-validate.recordedGrantOrigin | sourceItem, list, class, always-prepared, grants, cantrips and spellbook | native registry and sourceItem; canonical lineage, prepared exceptions and copy/replacement history need evidence | VALIDATION_REQUIRED | P1 S01–S07 |
| synth | synthesize missing grants from importer-only items | must fix compendium native advancement data | INVALID_LEGACY_RULE as execution approach; MODULE_COVERED after verification | P0 A03 |
| rest-hit-dice, uses, legacy combat helpers | consumption, eligible rest, resources, damage | native execution; confirm legality/context and no partial writes; transport agent owns replay | NATIVE_COVERED for execution, UNKNOWN for live contextual coverage | P1 E03/N01 |
| character-certification, compareActors, advancement-replay | structural equality and certification | compareNativeSheets only compares prepared structure, not history | VALIDATION_REQUIRED | P0 H04 |
| src/tool-context, src/tools/*, native-advancement, native-actions | preflight/snapshots/permissions | Agent 1 #178 transaction and identity, agent 3 native imports | REDUNDANT to duplicate transport | P0 X01–X03 |

## Implementation status and exact limitations

* Implemented and wired in native run: level cap before adding/increasing a class; entry requirements from incoming class and exact caller-visible source of each current class (no name matching), missing metadata/edition/score evidence blocks entry as NON_VERIFIABLE. If prepared and source scores differ across threshold, do not choose one silently. Initial class has no multiclass gate. This is a gate on *declared class constraints*, not an independently reviewed catalogue. The old 2014 source is not deemed legal by technical compatibility. Missing source lineage may block legitimate legacy actors; reconstruct from verified content instead of bypassing.
* Implemented and wired in native audit: prepared count/level range and explicit unknowns for absent evidence; caller-scoped exact source identity, edition declaration, old-system-pack detection, type/identifier/spell-level/subclass linkage, native ItemGrant records and embedded lineage, selected ASI/Subclass/ItemChoice/Trait record presence and same-source non-repeatable feat duplicates. The audit never mistakes a recorded choice or matching UUID for official legality. Mechanical native result stays separate. Native evidence uses an opt-in internal sheet read, not a public argument; lookup budget 512 documents, cached with batches of eight; inaccessible source details are not returned.
* Implemented, not fully wired to live facts: reviewed official source/correction catalogue evidence, reviewed feat ability/category/alias repeatability predicates, native prerequisite map at acquisition, ASI constraints, independently verified mandatory grants, historical choice statuses in recovery, spell list/access/replacement, equipment consequence. These functions require trusted facts, not direct user input. Do not present synthetic tests as integration.
* Provenance contract: exact canonical UUID, edition, kind, reviewed official/import/correction origin; correction requires replaces UUID and review reference. Placeholder canonical book IDs PHB2024/FR/AU/EFA must be mapped by Agent 6 to actual reviewed book/source codes (including both authorized Forgotten Realms books if applicable); policy only for spells. WoW is excluded. No numerical target catalogue asserted. Native version and translated name are insufficient. No private text or catalogue in public repo.
* History: RECORDED and DETERMINISTIC require evidence reference; INFERRED, USER_SELECTED, MISSING, CONFLICTING cannot certify original choice. Even proven listed choices do not establish completeness. The current recovery output "recovered" is not equivalent to RECORDED. Structural comparison and legal scenario acceptance are separate.
* No independent proof of subclass timing, secondary proficiencies, complete grant graph, repeatable feat secondary conditions, actual ability changes, spell replacement/rest context, Artificer data, or actual permissions/concurrency in staging yet. See handover.

## Integration boundary

runNativeAdvancement checks after ownership and source checks, before Manager.forLevelChange/forNewItem; return invalid_decision with compliance diagnostics, no document mutation. Compatible in principle with #178's recognized non-commit status; verify actual combined branch. No internal lock claim against human edits. Agent 1 must ensure native preflight is inside the same scoped transaction, verify no quarantine on proven refusal and avoid stale evidence. No arbitrary code execution or new permission grants. Need Agent 4 to use same validators on native clone before commit for every choice; Agent 6 to provide canonical source evidence. Do not merge this draft until those gaps are resolved and actual server recipe passes.


## Second increment update

See [current implementation, test matrix, catalogue and integration gates](NATIVE_FIRST_RULES_SECOND_INCREMENT.md) and [additional legacy guard review](NATIVE_FIRST_RULES_GUARDS.md). These supplement and supersede outdated first-increment implementation status; no live-server certification is implied.
