# Native First — acceptance on the reference characters

> **Status:** 2026-12-08, in progress (generated backgrounds now available: content module 1.4.0); method updated 2026-12-09 for the retirement of the legacy engine (P7). The eight reference characters of the campaign are identified here as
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
