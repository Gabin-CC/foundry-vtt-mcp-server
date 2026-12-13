# Character automation roadmap (D&D 2024)

> **2026-12-09 — superseded by Native First.** The milestones below describe the MCP's former rules engine. That
> engine is retired (P7): characters are built, advanced, audited and edited by dnd5e itself in a headless Foundry
> client, and `multiclass_actor`, `rebuild_actor`, `advancement_blueprint`, `migration_blueprint_2024` and
> `diagnose_2024_sources` no longer exist. The current plan and limits are in
> [NATIVE_FIRST_MIGRATION.md](NATIVE_FIRST_MIGRATION.md) and [NATIVE_FIRST_LIMITATIONS.md](NATIVE_FIRST_LIMITATIONS.md);
> this page is kept as history.

The earlier four-step plan was **feature-oriented**; its proposed PR numbers no longer match the actual GitHub history. Track capabilities by their behavior, not by a reused PR number.

| Capability | Status | Implemented / next milestone |
| --- | --- | --- |
| Rebuild an existing character from verifiable recorded choices | Available | `advancement_blueprint`, `rebuild_actor`, and orphaned-choice recovery (through PRs #22–#23) |
| Create a new character with class, species, background, advancements and equipment | Available | `build_actor` in PR #24; concrete Trait choices and replay validation in PRs #25–#26 |
| Finish a new character ready to play | Available | Equip starting gear and select an exact official spell set (`spells=selected`); PR #27, live-tested with a Paladin 2024 level 8 (AC 19, seven selected spells) |
| Level an existing single-class 2024 character with preview and rollback | Available | `progress_actor`, write-free `advance` preflight and recoverable snapshots; PR #28, live-tested 8→9→8 |
| Edit owned equipment and prepared class spells | Available | `edit_actor` previews state changes and validates equipment/spell constraints, with restorable snapshots; PR #29 |
| Multiclass progression | Available | `multiclass_actor`: verified D&D 2024 class prerequisites, one level at a time, secondary-class proficiencies, preview and recoverable snapshots; PR #30 |
| Multiclass spell acquisition | Available (PR #33) | Class-scoped verified 2024 cantrip/prepared selections, Wizard spellbook entry/growth, independent Pact Magic and shared multiclass slots; subclass third-casters and spell replacement rules remain out of scope |
| Read-only D&D 2024 sheet audit | Available (PR #34) | `validate_actor`: source-aware class/spell/equipment checks with errors, warnings and explicitly unverified cases. Does not claim global rules certification |
| Subclass spell evidence and verified third-casters | Available (PR #35) | Trace mandatory always-prepared spells through official subclass feature grants; check official 2024 subclass sources, Fighter/rogue third-caster scales and the Wizard spell list. Select and optionally replace third-caster spells on later level-ups with preview and rollback. Missing official subclass sources remain unverified |
| Recorded advancement and feat audit | Available (PR #36) | Compare persisted class/subclass choices to exact official advancements: ASI allocation, feat source and numeric level prerequisite, subclass choice, mandatory ItemGrant features and choices recorded past current level. Preserve uncertainty for historical attributes, stale item IDs and incomplete source data |
| Species and background 2024 advancement audit | Available (PR #37) | Verify official origin source, saved value-only advancement keys, origin ASI/size, exact single-pool trait choices and mandatory grants. Leave custom and ambiguous choices explicitly unverified |
| Nested official feat selections | Available (PR #38) | Verify recorded `ItemChoice` feature grants (Fighting Style, Human Versatile): choice count, allowed feat type/subtype, provenance and current numeric prerequisite. Respect open recommended pools and leave conditional/history checks unverified |
| Historical feat level prerequisites | Available (PR #39) | Prove acquisition timing from single-class official advancement levels or exact recorded ItemGrant provenance, including origin-at-creation feats. Respect multiclass lower bounds and mark undecidable historical totals unverified |
| Scoped audit false-positive cleanup | Available (PR #40) | Do not require a baseline cantrip scale for verified 2024 Paladin without ordinary cantrips; prove Fighting Style feat prerequisite only from the exact official feature and saved ItemGrant, retaining all unknown cases. Verified live after deployment: 0 errors, 0 warnings, 0 unverified on the level-8 test Paladin |
| Exact official compendium provenance | Available (PR #41) | Reject world-pack or wrong-pack same-ID fallbacks as class/subclass rules evidence; keep nested feature and always-prepared spell grants unverified unless they resolve from their exact official packs. Live verification: 4 explicitly unverified Devotion oath spells because `dnd-players-handbook.spells` is not installed |
| Verified 2024 spellcasting progression | Available (PR #42) | Detect embedded class/subclass caster progression contradicting its exact official source, and use verified progressions for class spell audits and expected spell slots. Live verification: 0 errors, 0 warnings, same 4 explicitly unverified missing-PHB spells |
| Saved ItemGrant object-ID provenance | Available (PR #43) | Check the exact owned ID and compendium UUID for recorded class/subclass/origin ItemGrant additions (mandatory and optional). Live verification: 0 errors, 0 warnings, same 4 missing-PHB unverified spell grants |
| Class spell attribution gaps | Available (PR #44) | Normalize owned spell `sourceClass` casing consistently for spell limits; report unexplained spells attributed to a class without verified spellcasting as unverified. Live verification: 0 errors, 0 warnings, same 4 missing-PHB unverified grants |
| Unattributed owned spell provenance | Available (PR #45) | Flag spells with blank/missing `sourceClass` as unverified; exempt exact, verified always-prepared subclass grants. Live verification: 10 unverified (4 missing-PHB oath grants + 6 missing class attributions), 0 errors/warnings |
| Class-granted spells and source diagnostic deduplication | Available (PR #46) | Trace mandatory always-prepared class spell grants through exact official feature packs, including Paladin Smite/Steed. Live verification: 0 errors, 0 warnings, 6 unverified due to the absent PHB spell pack; all duplicated attribution warnings removed |
| Exact official levels for ordinary class spells | Available (PR #47) | Detect owned spells whose recorded level contradicts their exact official 2024 source index, preventing lower-level/cantrip disguise bypasses. Live verification: 0 errors, 0 warnings, same 6 missing-PHB grant uncertainties |
| Official spell-slot baseline vs sheet overrides | Available (PR #48) | Report independent official class-table slot maxima when all class/subclass sources are verified; keep existing override-aware maxima, flag unsupported slot overrides and excess remaining slots as unverified, reject negative/noninteger remaining counts. Live verification: 0 errors, 0 warnings, 6 explicit missing-PHB grant uncertainties |
| Blank spell-slot override normalization | Available (PR #49) | Treat Foundry's empty-string slot overrides as unset for both shared class slots and Pact Magic; preserve explicit numeric overrides, audit consistency and read-only behavior. Live verification: 0 errors/warnings, 6 missing-PHB grant uncertainties |
| Pact Magic / Spellcasting multiclass boundary | Available (PR #50) | Exclude Pact Magic from the number of classes granting Spellcasting, preserving the single-class slot progression of an Eldritch Knight/Arcane Trickster or half-caster paired only with a Warlock. Keep Pact slots independent; regression-test the shared calculator and verified 2024 audit. Live Paladin check: 0 errors/warnings, 6 missing-PHB uncertainties |
| Remaining slots with redundant maximum override | Available (PR #51) | A sheet override equal to the verified official maximum must not hide more remaining slots than the table allows. Mark resource excess unverified for numeric or numeric-string equal overrides; retain one explanatory diagnostic for differing overrides. Live Paladin check: 0 errors/warnings, 6 missing-PHB uncertainties |
| Permanent preparation provenance per class | Available (PR #52) | Prevent an arbitrary `prepared: 2` flag from silently bypassing class spell audits when official grant chains are complete; preserve valid always-prepared grants and class-specific ownership without duplicating unknown-source diagnostics. Live Paladin check: 0 errors/warnings, 6 missing-PHB grant uncertainties |
| Official levels of always-granted spells | Available (PR #53) | Verify the recorded level of fully proven class/subclass always-prepared spells against their exact official 2024 compendium index; reject mismatches, retain uncertainty when the index is unavailable, and avoid re-checking unproven grants. Live Paladin check: 0 errors/warnings, 6 missing-PHB uncertainties |
| Missing spell index document type | Available (PR #54; live verification pending) | Distinguish absent/empty index type (unverified) from explicit non-spell type (error) for both ordinary class spells and proven class/subclass grants, avoiding false source-type contradictions. Foundry server offline at the time of merge |
| 2014 vs 2024 half-caster Spellcasting unlock | Available (PR #55; live verification pending) | 2014 Paladin/Ranger gain Spellcasting at level 2, while 2024 gains it at level 1. Exclude unacquired level-1 2014 features from slots and multiclass caster counts; verify edition boundaries with deterministic offline tests. Merged while Foundry was offline |
| Malformed official spell-limit scales | Available (PR #56; live verification pending) | Require a nonnegative integer from the official 2024 cantrip/prepared progression scale before issuing a proven excess-spell error. Empty or malformed source values are unverified; real numeric zero remains enforceable. Merged while Foundry was offline |
| Per-session official spell-list evidence | Available (PR #57; live verification pending) | Isolate official class spell-list and selectable spell-pool caches by Foundry session so that installed books in one world cannot silently certify spells or choices in another. Merged while Foundry was offline |
| Per-session equipment and feat indexes | Available (PR #58; live verification pending) | Avoid reusing another world's cached equipment and feat indexes when resolving 2024 weapon-masteries, gaming tools, feat choices or starting equipment. Merged while Foundry was offline |
| Authenticated compendium corpus isolation | Available (PR #59) | Scope cached compendium text to the authenticated session and role. A later role reduction cannot reuse a former GM corpus; offline regression-tested. Production read-only checks with distinct GM/player accounts verified private compendium isolation |
| Offline Foundry v14 MCP contract fixture | Available (PR #60) | Synthetic actor/compendium fixture and read-only tool contract tests without a live game server |
| Failed-write recovery and snapshot permission matrix | Available (PR #61) | Check prior durable snapshots after unsuccessful update/delete and deny another account's snapshot operations |
| Exact compendium provenance for character creation | Available (PR #62) | Fix wrong-compendium same-ID fallback for class, species and background sources, with regression cases proving no creation on source mismatch |
| Sequential advancement and rollback | Available (PR #63) | Exercise successive level-ups, restored advancement choices, level boundaries and exact rollback offline |
| Multiclass spell-slot boundary matrix | Available (PR #64) | Test 2014/2024 half- and third-caster thresholds, multiple caster classes and independent Pact Magic slots |
| Spell preparation and equipment edit safety | Available (PR #65) | Verify spell-slot unlocks and rejection of foreign-class/cantrip choices or conflicting equipment with no partial writes |
| Role, pagination and embedded-document privacy | Available (PR #66) | Four-role visibility matrix, cursor pagination and refusal to expose embedded items or journal pages behind protected parents |
| Audit severity and missing-source behavior | Available (PR #67) | Verify report status/summary as evidence shifts among pass, warning, unverified and proven error, preserving read-only behavior |
| Certify *every* D&D 2024 rule and historical decision | Separate future scope | The supported audit verifies only deterministic checks grounded in installed exact sources. Historical choices, custom content and absent official compendiums cannot be universally certified; do not turn uncertainty into a rules error |

## Production acceptance — 2026-11-30

- `main` through PR #67 was deployed to Foundry world `vecna`, with reported
  `coreVersion: 14.370` and system `dnd5e`.
- The combined branch passed `npm run check` and `MCP_LOCALE=en npm run check`:
  **321/321 offline tests in each locale** (all PR #54–#67 merged).
- Separate authenticated GM and trusted-player MCP connections both returned
  the correct world and user roles. The player saw **37** actors versus **49**
  for the GM; a GM-only actor was found by the GM and hidden from the player.
- The GM listed **25** Item compendiums, the player **21**. An entry from a
  campaign-only compendium was readable by the GM and reported as unknown to
  the player. No confidential campaign details were returned to the player.
- `validate_actor` was callable in both accounts, returned `read_only: true`
  and produced **no proven errors or warnings** on the dedicated Paladin 2024
  level-8 test actor: **6 unverified** mandatory spell grants (4 subclass + 2
  class) owing to unavailable exact official PHB spell provenance. Another
  older Paladin fixture had 11 source/advancement uncertainties; these are
  not automatically illegal character choices.
- Read-only previews succeeded for Paladin 8→9 progression, Paladin 8 / new
  Sorcerer 1 multiclassing (including 2024 prerequisites and shared slot
  baseline), `edit_actor`, `build_actor` and `rebuild_actor`. The rebuild
  correctly requested unresolved background/advancement choices rather than
  inventing them. Snapshot listing was readable.
- **No live mutation or rollback was performed for this sign-off**. Actual
  write/restore integration remains covered by the isolated disposable-world
  harness and older dedicated live tests, not by a new production write test.

**V1 feature roadmap complete.** The above is a scoped operational smoke
check, not universal rules certification or a claim that every possible
third-party Foundry compendium behavior has been exercised. Use
[`integration-foundry-v14.md`](integration-foundry-v14.md) for repeatable
read-only production checks and separately guarded disposable-world writes.

## V2 — Actual 2024 migration of existing player characters

**2024 spell availability correction (proposed V2 update):** The core
`dnd5e.spells24` SRD index does not contain every PHB 2024 spell. The campaign
has `Aura de vitalité` (`aura-of-vitality`), level 3 for Cleric/Druid/Paladin,
under `Compendium.world.sors.Item.ks2EIy3ngVLAObid` with Plutonium XPHB
metadata. Strict selected-spell creation and multiclass preparation now allow
an **exact** `world.sors` item only if its edition, PHB 2024 book/page, XPHB
hash, class declarations, spell level, and fetched compendium pack agree with
its index. They retain installed official class lists as a prerequisite and
warn that imported world metadata does not independently certify provenance.
This avoids arbitrarily replacing a legitimate 2024 character spell merely
because that spell was omitted from the SRD bundle. Offline acceptance covers
selection, multiclassing, wrong-edition/hash/class and wrong-pack fallback.
The next 2024 advancement follow-up applies the same checks to spell choices
*inside* feats such as the Guide background's Magic Initiate, preventing an
official 2024 feat from silently granting older-edition spells through legacy
journal options. It filters candidates by exact class, edition and spell level
and refuses mismatched selections before any character write.
Another 2024 safeguard fixes Warlock Eldritch Invocation and Fighting Style
choices: a Foundry advancement can still suggest a same-named **2014** feature.
The engine now limits these two standardized feat subtypes to 2024 system
sources, validates the exact fetched source/level/subtype, and blocks duplicate
non-repeatable choices. Custom feature categories are not falsely certified.
The same safeguard filters 2024 Warlock Mystic Arcanum selections at class
levels 11/13/15/17 to the respective exact 2024 Warlock level-6/7/8/9 list.

Live post-deployment V2 preflight exposed intermittently empty official spell
lists after a large bulk read of all `dnd5e.content24` journals. The subsequent
fix loads the exact PHB 2024 Spells journal and refuses to cache incomplete
class-list evidence. Regression simulates an oversized bulk request failing
while the single exact journal is accessible.

The V1 `rebuild_actor` recreates a single-class character from its **recorded**
choices. It cannot convert a 2014 character to 2024 and it cannot replay
multiclass history. Consequently, a successful 2024 `validate_actor` result is
not a sufficient migration procedure. A 2014-to-2024 rules change may cause
legitimate differences in class features, species, subclass, spells, feats,
ability boosts or HP; differences must be explained, not automatically treated
as defects. The original character must stay unchanged.

V2 first adds `migration_blueprint_2024`, a read-only inventory of every class
(including multiclass), subclass, species and background. It searches only the
**exact installed official 2024 compendium indexes** for candidate UUIDs,
distinguishes an old item's missing provenance from the verified provenance of
a proposed new item, and lists separate unverified XPHB world-import candidates.
It also identifies advancements, spells and equipment that cannot be copied
without checking rules and choices. It never writes or claims the character is
already reconstructed.

Next milestones before any live `* AI v2` actor is created:

1. Establish exact authorized 2024 subclass/background/species sources for all
   eight originals, particularly options absent from the installed SRD (e.g.
   Bladesinger, Light, Glory, Moon, Swashbuckler, Grave, Battle Master, Noble,
   Guide, Guard and Archaeologist). An imported world compendium by itself is
   **not** official provenance. Preserve or explicitly replace character
   concepts according to the players' decisions; do not silently substitute an
   SRD-only subclass or background.
2. Implement a separate migration replay engine that handles multiple 2024
   classes, their actual acquisition order and new advancement IDs. Ask for
   any lost choices, track background ability increases, feat eligibility,
   subclass acquisition and HP. Do not copy obsolete 2014 grants.
3. Implement edition-aware reconciliation for exact 2024 spells and cantrips,
   equipment, magic items, currencies, feats, resources and player ownership,
   with previewed differences and source evidence.
4. Preflight every required choice, perform guarded create-only writes of a
   separate uniquely named actor, verify against the new 2024 sources, audit
   with `validate_actor`, and keep a recoverable partial-target report if an
   intermediate Foundry write fails. Exercise multi-class and unavailable-
   compendium cases offline and on a disposable Foundry world before applying
   to any of the eight player characters.

The deployed V1 server can be used to inspect originals and official sources;
the new migration inventory becomes available only after its PR is merged and
deployed. No production characters were modified by this planning milestone.

## Principles

1. Choices the rules leave to a player or GM are **requested**, never invented. Automatically resolve a choice only when the underlying source and saved decision make it unambiguous.
2. Preview first; write to Foundry only after all required choices have been validated and the caller explicitly requests `apply: true`.
3. Keep spell selection **bounded** to the authorized class list and level. `spells=all` remains a legacy convenience option and is not a rules-legality certification.
4. Preserve the source character and its items during a rebuild; an update-in-place workflow must save the state **before** writing and reject rollback if later edits make it unsafe.
5. Distinguish **structural correctness** (required items and fields exist) from **rules legality** (the character follows all relevant D&D 2024 rules). Do not claim the latter until the corresponding checks are implemented and tested.

## Acceptance checks for the upcoming update-and-rules milestones

- New character: Paladin 2024 / Human / Soldier level 8, exact advancement choices, armor/shield/weapon equipped, and seven explicitly selected class spells without importing the entire class list.
- Progress existing character: level 8 to 9 in preview and apply modes, with changes limited to the chosen actor and a recorded recovery snapshot; restore and failed intermediate writes tested. PR #28 was also validated live: Paladin 8→9 (68→76 HP, 54→57 items) and rollback 9→8 with no inventory differences.
- Modify existing character: swap equipped items and prepared class spells with a read-only preview; reject two-handed weapon/shield conflicts, excessive preparation and 2014-only spells; warn about missing training without inventing a prohibition; restore exact prior item states.
- Rules validation: reject a spell outside the class list or above the unlocked slot level, duplicate or excess prepared spells, incompatible rule editions, and impossible equipment combinations.
- Compare post-update values (HP, saves, class level, subclass, features, spell slots, mastery, armor class and spells) with independently computed expectations.
