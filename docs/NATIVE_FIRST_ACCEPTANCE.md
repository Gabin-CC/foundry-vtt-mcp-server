# Native First — acceptance on the reference characters

> **Status:** 2026-12-08, in progress. The eight reference characters of the campaign are identified here as
> PC1–PC8 (this repository is public). Originals are never modified; every native rebuild runs on a private
> copy of the world.

## 1. Sources and native coverage

| PC | Class(es) | Subclass(es) | Species | Background | Native coverage today |
| --- | --- | --- | --- | --- | --- |
| PC1 | Wizard 12 | Bladesinger | Elf (High Elf lineage) | Criminal | Class (dnd5e), subclass (hand-maintained correctif), species (Plutonium, to review); background generated (pending) |
| PC2 | Paladin 11 | Oath of Glory | Human | Noble | Class, subclass (generated); background generated (pending); species review (Human choices missing) |
| PC3 | Ranger 11 | Hunter | Human | Guide | Class and subclass (dnd5e); background generated (pending); species review |
| PC4 | Cleric 11 | Light Domain | Human | Sage | **Complete**: class (dnd5e), subclass (correctif), background (dnd5e). Structural parity shown at level 12 in the proof of concept; species review |
| PC5 | Fighter 3 / Cleric 2 / Rogue 7 | Battle Master; Grave Domain; Swashbuckler | Human (Variant, 2014) | Baldur's Gate Noble (2014) | Battle Master generated. **Grave Domain and Swashbuckler are 2014 subclasses without a 2024 version**: migration needs the player's decision |
| PC6 | Druid 11 | Circle of the Moon | Half-Orc (2014) | Guide | Class, subclass (generated); 2014 species → 2024 Orc (player's decision); background generated (pending) |
| PC7 | Paladin 8 / Warlock 3 | Oath of Vengeance; Celestial Patron | Aasimar | Guard | Classes (dnd5e), subclasses (generated); background generated (pending) |
| PC8 | Warlock 11 | Fiend Patron | Tiefling (Zariel, 2014) | Archaeologist (2014) | Class and subclass (dnd5e); 2014 species and background → 2024 choices (player's decision) |

## 2. Method

For each character:
1. List the exact sources.
2. List the recorded choices (`advancement_blueprint`).
3. Flag the 2014 elements (`migration_blueprint_2024`).
4. Build the native reference with `build_actor` engine `native` and the recorded choices mapped to dnd5e's
   steps; then `progress_actor` for multiclass orders.
5. Compare with `compare_actors`.
6. Explain every difference.

Missing historical choices are not invented: the player decides, or an explicit, reproducible scenario is
recorded.

## 3. Results

| PC | Native rebuild | Differences explained |
| --- | --- | --- |
| PC4 | Proof of concept: Cleric 1 → 12, structural parity with the earlier MCP rebuild (features, proficiencies, HP, spell slots) | Light Domain features (now the correctif), spellbook (now native), equipment (not rebuilt) |
| Others | Pending: generated backgrounds, species review, mapping of recorded choices to native steps | — |
