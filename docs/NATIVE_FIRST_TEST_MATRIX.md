# Native First — test matrix and acceptance results

> **Status:** 2026-12-09. All runs are on a private copy of the production world (Foundry v14.371, dnd5e 6.1.0,
> 22 active modules, private content module `correctifs-dnd5e-2024` 1.3.0) reached through loopback only.
> Decisions were made by a stand-in that picks among the options dnd5e lists, so these runs prove coverage and
> native execution, not character optimisation.

## 1. Class coverage, levels 1 → 20 (native engine)

Each run starts from a blank character. dnd5e's `AdvancementManager` adds the class (`forNewItem`) and then
every level (`forLevelChange`). The native spellbook (`complete_actor` engine `native`) follows.

| Class (dnd5e base) | Reached | Time | Subclass used | Decisions answered | Spellbook |
| --- | --- | --- | --- | --- | --- |
| Barbarian | 20/20 | 10.8 s | Path of the Berserker (dnd5e) | Trait 5, HP, Subclass, ASI 6 | — |
| Bard | 20/20 | 16.4 s | College of Lore (dnd5e) | Trait 5, ItemChoice 15, HP, Subclass, ASI 5 | 22/22 prepared |
| Cleric | 20/20 | 11.8–15.2 s | Light Domain (correctif), War Domain (generated) | Trait, ItemChoice 2, HP, Subclass, ASI 5 | 22/22 prepared, full list unprepared |
| Druid | 20/20 | 13–13.9 s | Circle of the Land (dnd5e), Circle of the Moon (generated) | Trait, ItemChoice 2–3, HP, Subclass, ASI 5 | 22/22 prepared, full list unprepared |
| Fighter | 20/20 | 9.9–10.1 s | Champion (dnd5e), Banneret (generated) | Trait 5, ItemChoice 20–21, HP, Subclass, ASI 7 | — |
| Monk | 20/20 | 12.3 s | Warrior of the Open Hand (dnd5e) | Trait 2, HP, Subclass, ASI 6 | — |
| Paladin | 20/20 | 18.9 s | Oath of Devotion (dnd5e) | Trait 2, ItemChoice 2, HP, Subclass, ASI 5 | 15/15 prepared, full list unprepared |
| Ranger | 20/20 | 16.6 s | Hunter (dnd5e) | Trait 5, ItemChoice 2, HP, Subclass, ASI 5 | 15/15 prepared, full list unprepared |
| Rogue | 20/20 | 8.6–9.7 s | Thief (dnd5e), Soulknife (generated) | Trait 5, HP, Subclass, ASI 6 | — |
| Sorcerer | 20/20 | 18.6 s | Draconic Sorcery (dnd5e) | Trait, ItemChoice 20, HP, Subclass, ASI 5 | 22/22 prepared |
| Warlock | 20/20 | 44–48 s | The Fiend (dnd5e), Archfey (generated) | Trait 2, ItemChoice 49 (invocations, Mystic Arcanum), HP, Subclass, ASI 5 | 15/15 prepared, Pact Magic |
| Wizard | 20/20 | 5.7–6.3 s | Bladesinger (correctif), Abjurer (generated) | Trait 2–3, HP, Subclass, ASI 5 | 44 spellbook + 5 cantrips, 25/25 prepared |

The Warlock's time is dominated by invocation choices: each option's prerequisites are checked by dnd5e.

## 2. Native mechanics exercised

| Mechanism | Evidence |
| --- | --- |
| Feature grants by class and subclass level | All rows above. Generated subclasses grant Plutonium's feature items; correctifs grant split features. |
| Trait, ItemChoice, ASI, HitPoints, Subclass, Size validation | dnd5e's own validators, run before any decision is applied. Invalid decisions are refused (e.g. an invocation without its pact). |
| Usage scale values | Light Domain: Warding Flare recovers on a long rest, then on a short rest from level 6. |
| Activity use | `activity.use()` of Radiance of the Dawn consumes one Channel Divinity use, recorded on the server. |
| Spell lists | The complete 2024 lists (correctifs) are merged by dnd5e with its SRD lists. `SpellList.has()` accepts Plutonium spells. |
| Spell creation | `SpellData#_preCreate` and the document lifecycle; preparation counts from the class formula. |
| Character creation | `build_actor` (native) with a Plutonium species, the SRD Sage, Cleric 1 → 3; preview on in-memory clones, then commit (5.5 s). |
| Progression | `progress_actor` (native) to level 4: ASI, snapshot, then the spellbook decisions it opens. |
| Game actions (34 live checks, GM and player) | `actor_sheet`, `check` (save, skill with advantage, tool, initiative), `roll`, `rest` (preview, Hit Point Dice, long rest), `use_item` (attack cantrip, upcast save spell, healing, concentration, versatile weapon, self effects) and `apply_damage` (proposal and typed manual damage) run by dnd5e with dialogs disabled. dnd5e applied what the MCP calculators miss: Exhaustion on d20 tests, Bless's 1d4, fire resistance, half damage on a successful save, Exhaustion reduced by the long rest. A probe opening a dialog is stopped by the headless guard (1–62 ms). |

## 3. Security and identity

| Test | Result |
| --- | --- |
| A player advances a GM's actor | Refused: the actor is not visible to the player |
| A player advances their own actor | Committed under the player's identity |
| A player targets a hidden token or a token on another scene (`use_item`) | "Not found" (#156) |
| A player reads an unobserved target's HP, AC or defences | Hidden; hit/miss and saves follow dnd5e's visibility settings (#156), also on the native engine |
| A player damages an NPC they do not own (`apply_damage` native) | Refused per target: Foundry does not let them update it |
| A player's save spell on an NPC (`use_item` native) | The NPC's save is left to its owner, as on dnd5e's card |
| The worker reads MCP files outside its directory or `node_modules` | Denied by the Node permission model (#157) |
| Module code running in the worker | Allowlisted translation modules only (#157) |

## 4. Not covered yet

- The eight reference characters (P6 §13.1): native rebuilds and comparisons are pending.
- Multiclass progressions beyond a smoke test.
- Combat management (`gm_combat`) on the native engine.
- Agent end-to-end runs with the native engine enabled (GM and player profiles).
