# G4 spell affiliation and evidence — B #208, dependent on #242

This is a qualification-only candidate based on exact #242 a1a7d82789e40f3e6d993490f04f2062fd064b20, retaining D's independently implemented indexed advancement and persistent origin observations. Review against the #242 candidate branch; never merge it independently into the common runtime or G1/G2 candidate. No runtime, tool or write-path changes.

Existing spell scenario rows compared UUID, level, preparation and method, but omitted stored sourceItem, ability and spell grant/Cast origin. Equal aggregate prepared counts are not proof that two spells belong to the same class. Native 6.1.0 SpellData exposes classIdentifier and countsPrepared, which can differ legitimately from raw storage after native grants/enchantments. The independent browser records both exact raw affiliation and actual prepared model per spell; server-side raw parser separately resolves exact owned parent source and native advancement or Cast activity IDs. No generic alias, no guessing, no synthesis, no assertion raw == prepared. The persisted comparison additionally preserves sourceItem and ability. Same spell on multiple classes remains distinct; ambiguous parent source, unresolved exact lineage, missing evidence refuses.

Old caster scenarios must be regenerated privately from real native UI observations with source_item, ability, grant_origin, grant_root and cached_for. Missing raw fields or prepared per-item observations do not pass; noncaster empty spell lists retain compatibility. The browser does not import server parser. This does not independently certify the history or mechanics of spells; all previous gates remain in force. A source admitted by runtime can still lack enough evidence for the stricter parity comparison.

## First G4 checkpoints (operator only; NOT RUN)
Use existing private stream tooling after G1/G2, reviewed #242 and chosen gameplay deltas, explicit exclusive authorization from A/C. Select one Wizard path first, levels 1–3, real exact origin/spell sources and native UI actions. No invented IDs, choices, locators or expected spell values. Compare actual raw/persistent spell affiliation and native prepared count for both distinct UI/MCP actors. Preserve actual receipts and independent write evidence; stop on uncertainty. Then select other isolated fixtures, not a combined all-level run:
- Cleric or Druid: full-list accessible imports, granted always-prepared vs ordinary, completed vs preview rest (#235).
- Wizard: same-invocation two learning choices (#238), wrong source/duplicate/over-level refusal, old spellbook deficit does not grant entitlement.
- Warlock: native pact ceiling and preparation count, mixed-class ceiling distinct from pooled slots; #243 is read-only and cannot be qualified as mutation.
- Multiclass spell attribution: same exact source on different classes, compare per-item raw and prepared class attribution, no collapsing on UUID. Existing single-class stream rows cannot qualify a multiclass claim; use separately reviewed isolated checkpoint.
- Grant/Forward and Cast: exact parent/advancement/activity and source, preserve native derived effects; #244 scroll import remains staging-only and cache completion independently unqualified.
- Four-book exclusions and contradictory metadata; certified negative tests, no fallback. Do not equate synthetic fixtures with installed pack evidence.

No live test, production change or autonomous merge. G1 BLOCKED, G4 NOT RUN.
