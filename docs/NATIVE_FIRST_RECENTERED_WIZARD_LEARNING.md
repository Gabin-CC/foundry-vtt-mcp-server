# Native First — Wizard level learning in the same native advancement
Agent B #208, PR #238, baseline #232 9c9548d4500ee070aec2f912cc5d1f9b7f5fcd5a. No production changes or merge.

## Scope and rules
[D&D 2024 Wizard](https://www.dndbeyond.com/sources/dnd/br-2024/character-classes): every Wizard level after the first grants two levelled Wizard spells, whose levels are reachable by that class. Optional progress_actor learn_spells accepts two distinct exact Item UUIDs; only existing Wizard and next class level. Use [] in a preview to receive two required choices from the existing native spellbook discovery policy. No exact direct UUID bypass of ambiguous or contradictory discovery; insufficient choices return incomplete without reducing the required two. Not an entitlement repair: even an old spellbook with extra copied spells or missing historical learning receives exactly two. No prepared spell changes, cantrips, new multiclass Wizard level 1, copying from scrolls, subclass-specific Savant grant, or other class replacements. Native advancements still process their own grants separately. No relaxation to complete_actor or standalone edit_actor.

## Native path
1. Capture current actor, user role, exact 2024 owned Wizard and ordinary class spell identity inventory. Unknown or duplicate ordinary spell identity refuses; grants/cache remain independent only when their raw/prepared sourceItem and lineage agree. Raw and prepared exact source claims must match.
2. On native manager final preview clone, resolve the same class at next level and use native class-specific progression and spell list, not pooled multiclass slots. Reuse the shared spellbook discovery and coverage rules for exact choices and the options menu. Exact four-book source admissions, raw/prepared identity, no same source or identifier duplicates.
3. Fingerprint actual clone facts, selected raw source identities/mechanics and initial ordinary inventory. The optional internal verifyFinalClone callback runs at the first native completion database boundary; existing completion provenance still checks all native change sets and permissions. Replay must match both native decision transcript and learning fingerprint.
4. Only after same AdvancementSession observes verified native manager completion, replan on actual actor at the expected next level. If the optional existing completion observer is active, its checkpoint drains tracked promises and refuses observed errors or reconciliation-requiring hooks before any learning write. An inactive observer does not establish external completion. The operation-local closure must have observed a matching plan; no durable proof or accepted user-supplied event assertion.
5. Native fromCompendium + createEmbeddedDocuments, unprepared class spells. Exact creation acknowledgement, native owned source recheck and actual inventory verification. Any failure after level completion is uncertain; no automatic retry or rollback.
6. Existing snapshot and world transaction enclose this single worker request. Do not trigger a second spellbook read when combined learning requested or advancement outcome uncertain. Existing ordinary progress behavior otherwise unchanged.

Synthetic example:
```json
{"actor":"<actor ID>","item":"<owned Wizard class ID>","level":3,"choices":{},"learn_spells":["Compendium.synthetic.spells.Item.AAAAAAAAAAAAAAAA","Compendium.synthetic.spells.Item.BBBBBBBBBBBBBBBB"],"apply":false}
```
Native advancement decisions still required. Preview only; when decisions are complete, explicit apply=true. This does not claim atomicity against external clients or prove historical legality. Existing native completion observer may classify created Items as requiring reconciliation; preserve that result rather than promoting it to success.

## Qualification
Synthetic tests cover exact choice count, preview/commit fingerprint propagation, post-level-only acquisition, old deficits, no reuse, duplicates, excluded books, levels, source/list/role drift and wrong acknowledgement. Real Foundry clone serialization, installed classes and spell lists, module hooks and native item lifecycle must be qualified in G4. G1 BLOCKED, G4 NOT RUN. Requires A/D/E review of shared AdvancementSession and run.mjs delta and combined CI.
