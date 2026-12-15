# Native First — migration matrix

> **Status:** 2026-12-15, legacy engine retired (P7, 2026-12-09) and certification layer removed (§5). "Native" means the operation runs in the headless Foundry
> client (dnd5e and allowlisted modules execute it). The MCP no longer computes or replays game mechanics: the
> character and game-action tools have no `engine` parameter and fail explicitly when the native client is disabled
> (`FOUNDRY_NATIVE_ADVANCEMENT` not `1`). The original inventory and classification of every tool are in
> [NATIVE_FIRST_AUDIT.md](NATIVE_FIRST_AUDIT.md).

## 1. Character tools

| Tool | Native path | Status |
| --- | --- | --- |
| `advance` | One advancement (new item from `source.uuid`, or the next level of an owned class), dnd5e's steps and validators | Native only |
| `progress_actor` | One class level or a new class (`class_source`, multiclass included), snapshot, then the spellbook decisions | Native only |
| `build_actor` | Species → background → class levels → spellbook; preview on in-memory clones | Native only |
| `complete_actor` | Class spellbook (lists, slot levels, preparation formula and count; Pact Magic; Wizard spellbook) | Native only |
| `actor_sheet` | dnd5e's prepared actor data serialised by the worker, historical keys | Native only |
| `edit_actor` | Rebased: equipment, quantities and spell preparation through dnd5e's item documents; preview on an in-memory clone with dnd5e's prepared counts | Native only |
| `validate_actor` | Rebased: dnd5e's preparation warnings, prepared counts against dnd5e's maximum, and the native spellbook preview (`missing_entitlement`) | Native only |
| `compare_actors` | Rebased: structural comparison of both actors' prepared data | Native only |
| `multiclass_actor` | Superseded by `progress_actor` with `class_source` | **Removed** |
| `rebuild_actor` | Superseded by `build_actor` / `progress_actor` with `choices_from`, then `compare_actors` | **Removed** |
| `advancement_blueprint` | Served `advance` `replay_from` and `rebuild_actor`; `choices_from` reads the recorded choices in the worker | **Removed** |
| `migration_blueprint_2024` | Planned inputs for the legacy rebuild (class order, ability reconstruction, 2024 equivalents). The native flow takes explicit sources and never deduces ability increases; 2014 → 2024 changes are the player's decision | **Removed** |
| `diagnose_2024_sources` | Diagnosed the legacy spell-list parser (PHB journal); class spell lists are now data (`flags.dnd5e.spellLists`) read by dnd5e | **Removed** |

### Options removed with the legacy engine

| Option | Replacement |
| --- | --- |
| `engine` on every tool above | None: the native engine is the only one |
| `advance` `replay_from` | `choices_from` |
| `advance` `source` `{pack, id}` / `{pack, name}` | `source.uuid` (from `search_compendium`) |
| `advance` / `build_actor` / `progress_actor` `spells` (`all`, `selected`), `advance` `class_spell_list` | `complete_actor`: dnd5e's lists and counts; Cleric, Druid, Paladin and Ranger receive their whole list unprepared (table policy) |
| `advance` `skip_starting_equipment`, `build_actor` `auto_equip` | `build_actor` `choices["equipment:class"]` / `choices["equipment:background"]`: the class and background starting-equipment templates of dnd5e (mode `equipment` or `wealth`, explicit selections); nothing is granted without a decision |
| `edit_actor` proficiency, shield and two-handed checks, Paladin/Ranger one-swap rule, rest-timing rule | Dropped: dnd5e applies the consequences of equipment (it does not forbid it); preparation is bounded by dnd5e's own maximum |
| `rest` "at least 1 HP" precondition | Dropped: dnd5e decides (and the `allowRests` world setting for players) |
| `use_item` `target` (free-text label) | Dropped: dnd5e's card records the real `targets` |
| `apply_damage` `chat`, `mode`, override `damage` / `healing` / `temp` | Dropped: dnd5e's damage tray sets `multiplier` and `effects`; `manual` applies explicit values |

## 2. Content (data, not code)

| Gap | Fix | Status |
| --- | --- | --- |
| Class spell lists limited to the SRD | Complete 2024 lists registered through `flags.dnd5e.spellLists` (correctifs `listes-de-sorts`) | In production (module 1.2.0) |
| Plutonium subclasses without feature grants | 42 generated native subclasses (correctifs `sous-classes-generees`) plus hand-maintained Light Domain and Bladesinger | In production (module 1.3.0) |
| Plutonium backgrounds without advancements | Generated native backgrounds | In production (module 1.4.0) |
| Subclass spells other than "always prepared" (known, innate, fixed cantrips) | Generator extension | In progress |

The MCP no longer reconstructs Plutonium classes at runtime (`synth.mjs` is deleted): `add_from_compendium` imports
documents as stored, and `advance` refuses sources without native advancements instead of approximating them.

## 3. Game actions and world tools

| Area | Status | Native target |
| --- | --- | --- |
| `use_item`, `apply_damage` | Native only: `Activity#use` without dialogs, the activity's own attack/damage/healing/save rolls, proposals from dnd5e's attack card and damage tray, application by `Actor5e#applyDamage` and the effect tray; #156 targeting kept. Enchant (profile and target item), Forward, self-form Transform and simple bastion orders take their native decisions as arguments; summon and teleport are refused (canvas) | Done |
| `rest` | Native only: `Actor5e#shortRest` / `longRest` without dialogs, Hit Point Dice by `Actor5e#rollHitDie`, preview through `dnd5e.preRestCompleted`, snapshot | Done |
| `roll`, `check` | Native only: `BasicRoll`; `Actor5e#rollAbilityCheck` / `rollSavingThrow` / `rollSkill` / `rollToolCheck`; initiative for existing combatants | Done |
| `roll_table`, `cards`, `gm_combat`, `gm_music` | MCP implementation (not character mechanics) | `RollTable`, `Cards`, `Combat`, `Playlist` |
| `add_from_compendium` "Cast" activity spells (`cast.mjs`) | MCP copy of dnd5e's cached Cast spells for documents written outside a client | Import through the native client |
| Generic CRUD, snapshots, rules corpus, paging, `give_loot` | MCP specific | Keep |

## 4. Retirement (P7) — done

Removed on 2026-12-09:
- the MCP advancement engine (`advancement.mjs` plan/apply), its spell-list and trait pools, `advancement-replay`,
  `advancement-audit`, `choice-recovery-2024`, `root-sources-2024`, `imported-2024-spells`, `class-spell-access`,
  `spells`, `subclass-spells`, `spell-class`;
- the runtime reconstruction of imported content (`synth.mjs`, `reviewed-feat-rules`);
- the build, rebuild, multiclass, migration, completion, edit and validation planners (`actor-build`,
  `actor-rebuild`, `actor-multiclass`, `actor-multiclass-spells`, `actor-migration-2024`, `migration-chronology`,
  `ability-constraints`, `ability-reconstruction`, `actor-complete`, `actor-edit`, `actor-validate`) and the private
  certification runner (`character-certification`, `scripts/certify-characters.mjs`);
- the MCP's sheet, slot, HP, AC, uses, item-use, rest and damage calculators (`dnd5e.mjs` sheet/useItem/checkBonus/
  slotMax, `character-hp`, `formula-numeric`, `uses`, `rest-hit-dice`, `targets.mjs` proposals and application).

Kept: `captureActorState` (snapshots), `resolveTarget` (player targeting, #156), the dice of `roll_table`, the
translation and unit helpers, and the MCP policies listed in [NATIVE_FIRST_LIMITATIONS.md](NATIVE_FIRST_LIMITATIONS.md) §3.

## 5. Certification layer removed — 2026-12-15

Between 2026-12-10 and 2026-12-15 a source-certification and qualification layer was added on top of the native
engine: a reviewed source catalogue (`certified` / `native-declared` modes), provenance, projection and completion
proofs, rules-admission gates, staging-only native world actions, qualification harnesses, and a world-wide quarantine
whenever the headless client failed to start. In production it refused ordinary use (no approved catalogue) and every
failed boot locked the world until an offline reconciliation. On the owner's decision of 2026-12-15 it was removed:

- Native execution is gated only by Foundry: the caller's own session, document permissions and roles, dnd5e's
  validators. Sources must be readable by the caller; there is no catalogue, review or book admission step.
- Spells come from the native class spell lists (dnd5e plus the correctifs module, which limits playable spells to
  XPHB, FRHoF, AU and EFA). No separate four-book gate.
- The headless client follows browser semantics: page errors are written to the operator's service journal and the
  client keeps running; startup fails only when Foundry never becomes ready or on a permission-model violation. A failed
  startup is `native_startup_failed` (nothing sent), never an uncertain write.
- The write journal (operation IDs, uncertain outcomes) is kept for real writes only.
- `validate_actor` reports dnd5e's warnings and missing entitlements; it no longer emits certification diagnostics.
- Removed with the layer: `rest` `prepared_spells` (use `edit_actor` after the rest) and `progress_actor`
  `learn_spells` (the Wizard's new spells are the `complete_actor` decisions returned after the level).
- `gm_combat`, `gm_music`, `roll_table`, `cards`, `gm_scene`, `add_from_compendium` and `give_loot` keep their MCP
  implementations; the staging-only native route for them was removed.
