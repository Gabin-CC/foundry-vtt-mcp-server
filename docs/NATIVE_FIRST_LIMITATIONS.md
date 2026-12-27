# Native First — residual limitations and justified exceptions

> **Status:** 2026-12-16, after the production acceptance (legacy engine retired 2026-12-09, certification layer removed 2026-12-15). Each item says what is missing, why, and
> what would remove it. There is no fallback engine: what the native engine cannot do is refused explicitly.

## 1. Content

| Limitation | Why | Way out |
| --- | --- | --- |
| Plutonium's class and subclass documents grant no features | Plutonium builds the grants inside its own actor importer, not in its compendium documents | Classes: dnd5e base classes. Subclasses: native versions generated from Plutonium's data (42) or maintained by hand (Light Domain, Bladesinger) in the private correctifs module |
| Plutonium backgrounds have no advancements | Same reason | Native versions generated from Plutonium's data (content module 1.4.0) |
| Content from older (2014) books is used only when no 2024 element of the same kind and name exists | PHB 2024 p. 5: the 2024 versions replace older versions of the same name; names compared without case, accents or punctuation (`native-client/same-name.mjs`). Applied to advancement options and `give_loot`; class spell lists come from the correctifs module | A 2014 element missing from every compendium (e.g. a 2014 feat Plutonium only placed on a sheet) must be imported into a world compendium first |
| Importer-only content without native advancements (e.g. a Plutonium class) | The MCP no longer reconstructs it at runtime | Refused by `advance`; fix in data (correctifs) |
| Generated subclasses grant Plutonium's merged level-3 feature items as they are | Splitting them would mean rewriting features from text | Hand-maintained correctifs where it matters (as for Light Domain) |
| Playable spells are limited to XPHB, FRHoF, AU and EFA (owner decision) | The correctifs lists (1.7.1) carry only these books; 34 AU/EFA spells were added to the world spell pack on 2026-12-15 | Import a new book's spells, then regenerate the lists |
| dnd5e's SRD class lists stay registered next to the correctifs lists (dnd5e registers them in its own `init` hook and cannot withdraw them). The SRD renamed some book spells, so the browser's spell list shows both names (e.g. Hideous Laughter and Tasha's Hideous Laughter) | The MCP spellbook and advancement spell choices (feats such as Magic Initiate) leave out spells found only in the SRD pack when campaign copies are offered; the spellbook says so in its notes | None in the browser without a module script that touches dnd5e's private registry |
| Generated Battle Master: no maneuver choice step | The generated subclass grants Plutonium's merged level-3 feature; maneuvers are not an ItemChoice | Hand-maintained correctif (as for Light Domain), or choose maneuvers on the sheet |

## 2. Engine coverage

| Limitation | Why | Way out |
| --- | --- | --- |
| `add_from_compendium` refuses classes, subclasses, species, backgrounds and features with advancements on an actor | dnd5e applies them through its advancement manager | `build_actor`, `progress_actor`, `complete_actor` |
| A new `gm_combat start` becomes the active combat (as when the GM creates an encounter in Foundry) | Native Foundry behaviour | Reactivate the previous combat in Foundry if needed |
| Maintenance tools for pack repair and synchronization still perform low-level writes | Operator-only data maintenance | Keep them out of the focused gameplay profile |
| Summon and teleport activities, token transformations, and bastion orders that need more than a size and cost confirmation | They need the canvas or a choice window without a headless answer: refused explicitly | Typed decisions for their choices, the way enchant, transform and order decisions are returned |
| Area templates are not placed by native `use_item` | Template placement needs the canvas | Targets are listed explicitly |
| Native `use_item`: a target's saving throw is rolled only when the caller owns the target | As on dnd5e's chat card, the target's owner rolls it | The GM's own call rolls every target's save |
| `validate_actor` reports only what dnd5e exposes on the prepared actor: its preparation warnings, prepared counts against its maximum, and the class spellbook still owed. Features, choices and hit points are not re-audited from the final sheet | dnd5e applies them when a level is gained (advancement manager); a final-sheet audit would mean recomputing the rules in the MCP | dnd5e's own checks at each `advance`, `progress_actor` and `build_actor`; a native audit of recorded advancement values if needed |
| `edit_actor` no longer checks proficiency, shield and two-handed conflicts, the Paladin/Ranger one-swap rule or the Long Rest timing | dnd5e does not forbid these changes (it applies their consequences); the former checks were MCP rules | Table decision; preparation stays bounded by dnd5e's maximum |
| Multiclass prerequisites (ability scores of 13) are not checked by the MCP any more (`multiclass_actor` is retired) | A table rule outside dnd5e's advancement flow | The player and GM decide; a data-driven check in the native flow if needed |
| Starting equipment is added unequipped (as dnd5e's own flow): armour counts only once equipped | dnd5e 6.1 | Equip it on the sheet or with `edit_actor` |
| Repeated starting-equipment groups (a group with a count above 1) are refused | dnd5e 6.1 has no acquisition dialog defining them | Choose wealth, or add the items with `give_loot` |
| A rebuild (`choices_from`) cannot answer what the source never recorded: ability increases without values, feats' own increases, choices modelled differently in 2014 content, spell counts that differ between editions | Ability increases are never deduced from final scores; a choice among more (or fewer) recorded options than asked belongs to the player | The player decides; the acceptance records explicit scenarios |
| dnd5e's SRD Human offers only SRD origin feats for Versatile (no Lucky, Tough…) | dnd5e's species data | A correctif Human whose choice lists every 2024 origin feat |

## 3. Justified MCP rules (not engine logic)

| Rule | Why it stays in the MCP |
| --- | --- |
| Cleric, Druid, Paladin and Ranger receive their whole accessible class list, unprepared | Table policy (complete sheets); dnd5e has no such notion |
| Wizard spellbook selection | Read the native spellbook-size scale if present. Otherwise ask for confirmation, report an unverified count, and leave copy costs to the table. |
| Content resolution: correctifs first; then dnd5e for classes and subclasses; Plutonium for feats, spells and items | Choosing between several copies of the same content is a policy; it is driven by data (`flags.vecna.custom.remplace`, identifiers) and reported |
| Snapshots before native commits | Recovery is an MCP feature |
| `edit_actor` refuses a preparation change that raises a class above dnd5e's prepared maximum, and quantity increases by non-GMs | Guard rails of the tool, on dnd5e's own count; dnd5e only displays the count |
| The `dnd5e.disableAdvancements` world setting is overridden in the worker only | Humans keep their table setting; the AI's client applies advancements |

## 4. Operations

| Limitation | Way out |
| --- | --- |
| A native client costs ~45 s to boot on the production LXC (Babele translates every compendium) and ~0.6 GB; one worker per service | It is reused per user, across the MCP's short-lived sessions (#261), and stopped after 2 min idle; a client with a 60 s tool timeout may time out on a cold boot: a preview can simply be repeated, an apply is reported uncertain and must be checked |
| Headless, some chat messages fail to render (dnd5e chat card enrichment) | Page errors are logged in the service journal and ignored, as a browser would (#255) | None needed: the chat log is not used by the tools |
| Every native boot and operation leaves one `[native]` line in the operator journal (duration, status, error) | Diagnostics (#259) | `FOUNDRY_NATIVE_DIAGNOSTICS=0` |
| An uncertain write (a write was sent and its outcome is unknown) keeps a world marker that blocks further writes | Anti-replay safety, kept on purpose | The operator checks Foundry and archives the marker; a refusal before any write is reported as not started (#264) |
| A GM worker is a client of the active GM user while it lives | No automation modules run in it; idle stop after 2 min |
| Without `FOUNDRY_NATIVE_ADVANCEMENT=1` the character and game-action tools fail explicitly (no MCP fallback) | Enabled in production and in the systemd template |
