# Native First — migration matrix

> **Status:** 2026-12-09. "Native" means the operation runs in the headless Foundry client (dnd5e and allowlisted
> modules execute it); "legacy" means the MCP computes or replays it itself. The full inventory and the
> classification of every tool are in [NATIVE_FIRST_AUDIT.md](NATIVE_FIRST_AUDIT.md).

## 1. Character tools

| Tool | Native path | Status | Next step |
| --- | --- | --- | --- |
| `advance` | `engine: "native"`: one advancement (new item or next class level), dnd5e's steps and validators | Merged | Native by default (2026-12-09); legacy retirement (P7) |
| `progress_actor` | `engine: "native"`: one class level or a new class, snapshot, then the spellbook decisions | Merged | Same |
| `build_actor` | `engine: "native"`: species → background → class levels → spellbook; preview on in-memory clones | Merged | Starting equipment; then default to native |
| `complete_actor` | `engine: "native"`: class spellbook (lists, slot levels, preparation formula and count; Pact Magic; Wizard spellbook) | Merged | Owed features/choices beyond spells |
| `multiclass_actor` | Covered by `progress_actor` native (`class_source`) | Native path available | Retire after parity |
| `rebuild_actor` | `build_actor` / `progress_actor` engine `native` with `choices_from`: the source's recorded choices answer dnd5e's steps, then dnd5e's checks | Native path available | Retire after the reference-character acceptance |
| `advancement_blueprint`, `compare_actors` | — | Legacy | Comparison on prepared data (native read model) |
| `actor_sheet` | `engine: "native"`: dnd5e's prepared actor data serialised by the worker, legacy keys | Native path available | Native by default (2026-12-09); legacy retirement (P7) |
| `validate_actor`, `edit_actor` | — | Legacy | Native read model (prepared actor data from the worker) |

## 2. Content (data, not code)

| Gap | Fix | Status |
| --- | --- | --- |
| Class spell lists limited to the SRD | Complete 2024 lists registered through `flags.dnd5e.spellLists` (correctifs `listes-de-sorts`) | In production (module 1.2.0) |
| Plutonium subclasses without feature grants | 42 generated native subclasses (correctifs `sous-classes-generees`) plus hand-maintained Light Domain and Bladesinger | In production (module 1.3.0) |
| Plutonium backgrounds without advancements | Generated native backgrounds | In progress |
| Subclass spells other than "always prepared" (known, innate, fixed cantrips) | Generator extension | In progress |

## 3. Game actions and world tools

| Area | Status | Native target |
| --- | --- | --- |
| `use_item`, `apply_damage` | Native path available (`engine: "native"`): `Activity#use` without dialogs, the activity's own attack/damage/healing/save rolls, proposals from dnd5e's attack card and damage tray, application by `Actor5e#applyDamage` and the effect tray; #156 targeting kept. Enchant, summon, transform, teleport and order activities are refused (not headless-safe) | Native by default (2026-12-09); legacy retirement (P7) |
| `rest` | Native path available (`engine: "native"`): `Actor5e#shortRest` / `longRest` without dialogs, Hit Point Dice by `Actor5e#rollHitDie`, preview through `dnd5e.preRestCompleted`, snapshot | Native by default (2026-12-09); legacy retirement (P7) |
| `roll`, `check` | Native path available (`engine: "native"`): `BasicRoll`; `Actor5e#rollAbilityCheck` / `rollSavingThrow` / `rollSkill` / `rollToolCheck`; initiative for existing combatants | Native by default (2026-12-09); legacy retirement (P7) |
| `roll_table`, `cards`, `gm_combat`, `gm_music` | Legacy | `RollTable`, `Cards`, `Combat`, `Playlist` |
| Generic CRUD, snapshots, rules corpus, paging | MCP specific | Keep |

## 4. Retirement plan (P7)

When the native engine is the default for the character tools and the reference characters pass, the following
are removed:
- `advancement.mjs` plan/apply and its spell-list and trait pools;
- `synth.mjs` (runtime reconstruction of imported content), `cast.mjs` and `choice-recovery-2024` replays;
- the MCP's slot, HP and AC calculators, once the native read model serves the read tools.

Since 2026-12-09 the native engine is the default wherever the service enables it (`FOUNDRY_NATIVE_ADVANCEMENT=1`, as in production); `engine: "legacy"` is explicit and temporary until the retirement above.
