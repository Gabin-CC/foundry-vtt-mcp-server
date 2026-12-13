# Legacy guard disposition — second increment, Agent 2

Reference: pre-retirement tree [a050b760](https://github.com/Gabin-CC/foundry-vtt-mcp-server/tree/a050b76083a50d1e37cd6dcdb5e3b0041fa8ace4). In addition to the 121 literal diagnostics previously inventoried, the following review covers non-diagnostic guards, filters, early returns, eligibility and solver constraints. File/line ranges refer to that tree. This is a semantic grouping, not a claim that every individual branch has been proved equivalent on a running server. NATIVE = native implementation inspected; REDUNDANT = no independent rule check needed; WRONG = do not reinstate as written; REQUIRED = independent guard needed; UNKNOWN = proof missing. Native inspection is not live certification.

| Legacy file / lines | Guard / restriction | Disposition | Replacement or unresolved proof |
|---|---|---|---|
| actor-multiclass.mjs:16–55 | level cap, existing class identities, ordered acquisition, entry scores both directions | REQUIRED | rules-preflight: all 13 primary ability sets, exact class source, both directions, cap; order/duplicate consistency requires integrated tests |
| actor-edit.mjs:32–51 | armor/shield and weapon prohibition | WRONG / UNKNOWN | nonproficiency is not a blanket prohibition; separate spellcasting restrictions and contextual penalties; native activity handling requires proof |
| actor-edit.mjs:57–99 | owner, quantity integer, GM increase, container integrity | NATIVE / REQUIRED (transport) | retain authorization/schema; not rules-engine calculations; integrated permission tests Agent 1 |
| actor-edit.mjs:100–131 | class origin, preparation max, spell level, rest/one swap | REQUIRED | native count + class-list audit; edit preparation blocked absent event; class-specific replacement context not yet available |
| actor-build.mjs:21–54 | build name, base ability bounds, UUID, choices | REQUIRED | existing input checks, exact source admission, pre-origin bounds 3–18; creation method/point-buy or rolled evidence missing |
| actor-build.mjs:91 | casting class required for spells | NATIVE / REQUIRED | native class registry + spell plan admission |
| actor-build.mjs:118–140 | heuristic auto-equip | WRONG | no invented choice; explicit native decision |
| actor-complete.mjs:46–111 | mandatory grants, pending choices, use values, full spell list | REQUIRED / NATIVE | native advancement data and grant audit, spellbook plan checks; no auto-repair, full entitlement graph still unproved |
| actor-multiclass-spells.mjs:37–155 | spell identity, class-specific max, count, third-caster replacements | REQUIRED / REDUNDANT | use native single-class progression and registry, not combined slots; replacement event and specific class timing outstanding |
| ability-constraints.mjs:12–77 | historical allocations and eligibility at acquisition | REQUIRED | native choice state + recorded evidence; complete feat prerequisites and point-buy method outstanding |
| ability-constraints.mjs:92–159 | reconstruct score distribution by solver/pruning | WRONG | no historical inference as proof |
| class-spell-access.mjs:28–71 | spell list membership, slot model, full list | REQUIRED / REDUNDANT | native exact registry and class model; no name fallback or independent slot table |
| rest-hit-dice.mjs:10–30 | HP, class eligibility, dice availability | REQUIRED / NATIVE | restEligibility checks HP, prepared dice, same-denomination ambiguity; native rollHitDie consumes and heals; time context GM adjudication |
| book-sources.mjs:29–72 | source declared vs fallback, ambiguous metadata | REQUIRED / WRONG | exact UUID, native registered publisher aliases only; declaration != proof; reviewed catalogue needed |
| root-sources-2024.mjs:15–38 | edition/publisher/correction | REQUIRED | rules-admission + reviewed catalogue contract (loader/digest verification pending) |
| advancement.mjs:36–50,130–137 | UUID fallback and synthetic grants | WRONG | refuse unresolved identity; never synthesize documents |
| advancement.mjs:234–289,355–357 | equipment, proficiency, mastery and primary/secondary class | NATIVE | native advancements; verify actual definitions and actor preparation |
| advancement.mjs:379 | Mystic Arcanum spell level | REQUIRED | native choice restriction if encoded; official entitlement and replacement proof pending |
| advancement.mjs:396–496 | feat/spell pools, exact source, selection | REQUIRED | choiceAdmission checks actual forward choices and native restrictions; reviewed prerequisites pending |
| advancement.mjs:527–727 | due/class restriction, mandatory choice/trait/ASI counts and type | REQUIRED / NATIVE | native advancement manager, grant evidence; absence of pool not proof of no mandatory choice |
| advancement.mjs:737–738 | ambiguous spellcasting ability | REQUIRED | native choice; ambiguity must remain explicit |
| spells.mjs:40–44 | cantrips granted separately | REQUIRED | grant record inspection and native scale; complete grant eligibility pending |
| spells.mjs:68–146 | list, name fallback, selection | WRONG / REQUIRED | exact UUID registry and source; no name equivalence |
| spells.mjs:161–244 | UUID, learned/prepared capacity | REQUIRED | native class progression, Wizard acquisition capacity by native stage ceilings; historical learning/copy context not proved |
| spells.mjs:263–293 | spend/apply/create | NATIVE | use activity/document native mechanisms |
| subclass-spells.mjs:33–36,60–65 | source identity, nested grant | REQUIRED | recorded grant audit; full official nested entitlement coverage pending |
| imported-2024-spells.mjs:33–35,93–112 | registry, feat spell list and level | REQUIRED | actual native restriction + book admission; catalogue and missing restriction metadata pending |
| actor-rebuild.mjs:17–40,81 | singleton roots, exact source, inventory roots | REQUIRED | audit source and explicit choices; preserve replay and root-integrity tests |
| actor-rebuild.mjs:128–181 | effect and record rebinding | NATIVE / UNKNOWN | native application; no manual replay reconstruction; integrated evidence needed |
| choice-recovery-2024.mjs:19–300 | ambiguous names, eligibility, recorded choices | REQUIRED | #181 rejects ambiguity; rules-history separates inferred/recovered from recorded and current decision |
| migration-chronology.mjs:9–42 | acquisition order | REQUIRED | no guessed timeline; recorded evidence only |
| uses.mjs:19–133 | resource calculation and consumption | NATIVE | native activities, no calculator; explicit override authorization |
| ability-reconstruction.mjs:18–178 | solver, recorded acquisition, source | WRONG / REQUIRED | no solver as proof, historicalEvidence exact source/id/level/value; full wiring pending |
| advancement-replay.mjs:27–169,180–230 | lineage, conflicting evidence, reconstruction | REQUIRED | operation provenance and historical fidelity separated, #181 integration pending |

Remaining unknown: dynamic guards outside these inspected files, native hook behaviors, equipment effects and activity context, all exact official feat restrictions, replacement timing and class-specific prerequisites, import paths and source completeness. Do not equate this register with a complete behavioral equivalence proof. The prior literal register remains available. Run isolated server protocol in NATIVE_FIRST_RULES_SECOND_INCREMENT.md.
