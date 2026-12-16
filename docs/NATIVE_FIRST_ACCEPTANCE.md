# Native First — acceptance on the reference characters

> **Status:** 2026-12-16, production acceptance below (§4). Earlier: 2026-12-08, in progress (generated backgrounds now available: content module 1.4.0); method updated 2026-12-09 for the retirement of the legacy engine (P7). The eight reference characters of the campaign are identified here as
> PC1–PC8 (this repository is public). Originals are never modified; every native rebuild runs on a private
> copy of the world.

## 1. Sources and native coverage

| PC | Class(es) | Subclass(es) | Species | Background | Native coverage today |
| --- | --- | --- | --- | --- | --- |
| PC1 | Wizard 12 | Bladesinger | Elf (High Elf lineage) | Criminal | Class (dnd5e), subclass (hand-maintained correctif), background (generated); species: dnd5e's Elf |
| PC2 | Paladin 11 | Oath of Glory | Human | Noble | Class, subclass and background (generated, with dnd5e's Skilled); species: dnd5e's Human |
| PC3 | Ranger 11 | Hunter | Human | Guide | Class and subclass (dnd5e), background (generated, with dnd5e's Magic Initiate); species: dnd5e's Human. A native build of this combination passed on the private copy |
| PC4 | Cleric 11 | Light Domain | Human | Sage | **Complete**: class (dnd5e), subclass (correctif), background (dnd5e). Structural parity shown at level 12 in the proof of concept; species review |
| PC5 | Fighter 3 / Cleric 2 / Rogue 7 | Battle Master; Grave Domain; Swashbuckler | Human (Variant, 2014) | Baldur's Gate Noble (2014) | Battle Master generated. **Grave Domain and Swashbuckler are 2014 subclasses without a 2024 version**: migration needs the player's decision |
| PC6 | Druid 11 | Circle of the Moon | Half-Orc (2014) | Guide | Class, subclass and background (generated); 2014 species → dnd5e's Orc (player's decision) |
| PC7 | Paladin 8 / Warlock 3 | Oath of Vengeance; Celestial Patron | Aasimar | Guard | Classes (dnd5e), subclasses and background (generated, with dnd5e's Alert); species: Aasimar (not in the SRD; Plutonium copy grants no traits natively) |
| PC8 | Warlock 11 | Fiend Patron | Tiefling (Zariel, 2014) | Archaeologist (2014) | Class and subclass (dnd5e); 2014 species and background → 2024 choices (player's decision) |

## 2. Method

For each character:
1. List the exact sources.
2. Flag the 2014 elements (sources without a 2024 version): their replacement is the player's decision.
3. Build the native reference with `build_actor` and `choices_from` (the original's recorded choices answer dnd5e's
   steps); then `progress_actor` with `choices_from` for each further class, in the multiclass order wanted.
4. Compare with `compare_actors` (both actors' prepared data).
5. Explain every difference.

Missing historical choices are not invented: the player decides, or an explicit, reproducible scenario is
recorded.

## 3. Results

| PC | Native rebuild | Differences explained |
| --- | --- | --- |
| PC4 | Proof of concept: Cleric 1 → 12, structural parity with the earlier MCP rebuild (features, proficiencies, HP, spell slots) | Light Domain features (now the correctif), spellbook (now native), equipment (not rebuilt) |
| PC3 (sources) | Native build with the same sources (dnd5e Human, generated Guide, Ranger 3, generated subclass): every step asked by dnd5e, spellbook 4/4, commit 8.9 s | Choices made by a stand-in, not the recorded ones |
| Others | Pending: mapping of recorded choices to native steps; 2014 elements need the player's decision | — |

### 3.1 Rebuild of the eight characters (staging, 2026-12-09)

All eight were rebuilt natively with `choices_from` on a private copy of the world (P7 code): HP equal for
PC1, PC2, PC3, PC4, PC6 and PC8; abilities and skills identical where the sources are 2024. Explained differences:
AC everywhere (equipment is not rebuilt); PC5 (recorded level-1 HP and 2014 subclasses mapped to the nearest 2024
ones), PC7 (a stale stored HP on the original); feat identifiers that changed between editions (fighting styles,
Magic Initiate variants, Elven Accuracy 2014). This rebuild has not been repeated on production after the
2026-12-15 simplification; §4 covers the same engine paths on synthetic characters.

## 4. Production acceptance (2026-12-15/16)

Run on the campaign world with a trusted player account and the GM account, on synthetic `[MCP TEST]` characters
only (originals untouched), after the owner removed the certification layer. Each defect found was fixed, merged
and deployed before going on (MCP #254–#264, agent #62–#65, correctifs 1.7.1).

| Path | Result | Defect found → fix |
| --- | --- | --- |
| Player native boot | PASS (~45 s cold, then reused) | Page TypeError (chat card stylesheet) was fatal → browser semantics, CSS shims (#255); worker rebooted on every MCP session → reuse per user (#261); keep-alive socket reuse broke Babele's mapping fetch → retry (#260) |
| Player `build_actor` Fighter 1 (Human, Soldier) preview → apply | PASS: HP 12, abilities, skills, saves, Alert initiative, 3 weapon masteries, class equipment and wealth | Trait decision on a granted feat refused → replay identity check (#257); equipment catalogue resent each step → lean responses (#258) |
| Player `progress_actor` Fighter 2 and 3 (Battle Master, correctifs) | PASS: HP 20 → 28, Action Surge, Tactical Mind, subclass grants | Plutonium duplicates offered as subclasses → native copies preferred (#262). Content gap: no maneuver choice (limitation) |
| Player `use_item` (Second Wind), short rest, `validate_actor` | PASS | — |
| Player `build_actor` Cleric 1 (Human, Acolyte with Magic Initiate) | PASS: 3 cantrips, the whole level-1 list unprepared, 4 prepared | 109 spells dropped as ambiguous (SRD vs world copies) → ranked (#263); new casters had 0 slots → initial native Long Rest (#264) |
| Refusal by dnd5e (no slot) | PASS: `native_pre_execution_refused`, no world lock | Was an uncertain write locking the world → write counter (#264) |
| Long rest then spell with concentration | PASS | — |
| Permissions | PASS: a player reads an observer-visible sheet, a write to it is refused (`Actor ownership required`) | — |
| GM `apply_damage` (manual, actor UUID) | PASS: 28 → 19 HP | — |
| AI agent: player whisper → OpenCode → MCP → reply | PASS: correct HP and remaining slots | Configured free model had become paid → `nvidia/nemotron-3.5-lightning:free` (#64); state question taken for a rules question → rules gate fix (#65); OpenCode errors now journaled (#63) |

Not repeated on production: the eight-character rebuild (§3.1), multiclass progression, Warlock and Wizard
spellbooks, and world tools beyond `apply_damage`.
