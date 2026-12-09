# Focused character write boundary

The `focused` profile and the non-full-GM `maintenance` profile reject direct
generic creation/deletion of character sheets, generic character mechanical
updates (including embedded documents) and character-targeted generic
compendium imports. Direct name and image updates are allowed. The complete
Actor batch is checked before writes. NPC, vehicle and group workflows remain
available; Actor types cannot be changed through generic updates in these profiles.

The full GM maintenance profile and legacy profile retain the existing raw
operations for migrations, repairs and backward compatibility. This is a
workflow guard, not a comprehensive sandbox or a replacement for Foundry
ownership enforcement. Generic synthetic token mechanics and bulk scene-token replacement are blocked; normal token placement and movement remain available. Historical generic snapshot restores use the same boundary, and new snapshots are bound to their world. World compendium imports also preflight their resolved document types. This does not claim module-specific or arbitrary indirect behavior is sandboxed.

## Inventory

`edit_actor` accepts `quantities`, a map of exact owned item IDs to positive
integer quantities, next to `equipment` and `prepared_spells`. It runs on the
native engine: the changes go through dnd5e's item documents in the headless
client, previewed by default on an in-memory clone, with a pre-write snapshot on
apply. Players may reduce stock; a GM may increase it. Spell preparation is
bounded by dnd5e's own prepared maximum per class; always-prepared spells and
spells whose spellcasting method does not prepare are refused. Former MCP rules
(Paladin/Ranger one swap per call, Long Rest timing, proficiency and shield
checks) were retired with the legacy engine.

In focused mode, `give_loot` targeting a character is limited to descriptive
loot and integer standard currency changes, rather than fabricated functional
items. Use give_loot with compendium_items (exact Item UUID and quantity) for GM-authorized 2024 functional item acquisition. This route previews by default, saves a snapshot on apply, does not accept overrides, verifies the source book and exact pack, and leaves equipment unequipped. Currency and descriptive loot are separate calls. Containers are acquired individually; bundled grants and last-item deletion still require maintenance. Do not enable focused mode
globally until live acceptance and client migration have been completed.
