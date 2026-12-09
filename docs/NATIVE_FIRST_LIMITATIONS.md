# Native First — residual limitations and justified exceptions

> **Status:** 2026-12-09. Each item says what is missing, why, and what would remove it.

## 1. Content

| Limitation | Why | Way out |
| --- | --- | --- |
| Plutonium's class and subclass documents grant no features | Plutonium builds the grants inside its own actor importer, not in its compendium documents | Classes: dnd5e base classes. Subclasses: native versions generated from Plutonium's data (42) or maintained by hand (Light Domain, Bladesinger) in the private correctifs module |
| Plutonium backgrounds have no advancements | Same reason | Native versions generated from Plutonium's data (in progress) |
| Some species advancements look incomplete (e.g. Human: no Skillful/Versatile choice) | Plutonium imports | Under review; fix in data, not in code |
| Generated subclasses grant Plutonium's merged level-3 feature items as they are | Splitting them would mean rewriting features from text | Hand-maintained correctifs where it matters (as for Light Domain) |
| Spells of the 2024 lists that are not imported in the world (AU, EFA, WoW) | Not imported by Plutonium | Listed as unlinked entries; import them with Plutonium, then regenerate the lists |

## 2. Engine coverage

| Limitation | Why | Way out |
| --- | --- | --- |
| Native actions are opt-in (`engine: "native"`); combat management (`gm_combat`) is not migrated | Coexistence until parity runs | Make native the default, then retire the MCP calculators |
| Activities that need the canvas or a choice window (enchant, summon, transform, teleport, order; Cast of a spell with several activities) | No headless answer: refused explicitly | Typed decisions for their choices, the way advancement decisions are returned |
| Area templates are not placed by native `use_item` | Template placement needs the canvas | Targets are listed explicitly |
| Native `use_item`: a target's saving throw is rolled only when the caller owns the target | As on dnd5e's chat card, the target's owner rolls it | The GM's own call rolls every target's save |
| `validate_actor` and `compare_actors` still compute derived data | Not migrated yet | Feed them the native read model (`actor_sheet` engine `native`) |
| ItemChoice replacements (swap a previous choice at level up) are refused | Decision schema not extended yet | Extend the decision schema with dnd5e's replacement flow |
| Starting equipment is not applied by the native build | Not mapped yet | dnd5e's starting-equipment data on classes and backgrounds |
| A rebuild (`choices_from`) cannot answer what the source never recorded: ability increases without values, feats' own increases, choices modelled differently in 2014 content, spell counts that differ between editions | Ability increases are never deduced from final scores; a choice among more (or fewer) recorded options than asked belongs to the player | The player decides; the acceptance records explicit scenarios |
| dnd5e's SRD Human offers only SRD origin feats for Versatile (no Lucky, Tough…) | dnd5e's species data | A correctif Human whose choice lists every 2024 origin feat |

## 3. Justified MCP rules (not engine logic)

| Rule | Why it stays in the MCP |
| --- | --- |
| Cleric, Druid, Paladin and Ranger receive their whole accessible class list, unprepared | Table policy (complete sheets); dnd5e has no such notion |
| Wizard spellbook size: 6 at level 1, +2 per Wizard level | PHB rule that dnd5e does not track |
| Content resolution: correctifs first; then dnd5e for classes and subclasses; Plutonium for feats, spells and items | Choosing between several copies of the same content is a policy; it is driven by data (`flags.vecna.custom.remplace`, identifiers) and reported |
| Snapshots before native commits | Recovery is an MCP feature |
| The `dnd5e.disableAdvancements` world setting is overridden in the worker only | Humans keep their table setting; the AI's client applies advancements |

## 4. Operations

| Limitation | Way out |
| --- | --- |
| A native client costs ~14–18 s to boot and ~0.7–0.8 GB; one worker per service | It is reused per user (under 1 s per call afterwards) and stopped when idle |
| A GM worker is a client of the active GM user while it lives | No automation modules run in it; idle stop after 2 min |
| The native engine is disabled in production until enabled on the service (`FOUNDRY_NATIVE_ADVANCEMENT=1`) | Enable after the operator's go |
