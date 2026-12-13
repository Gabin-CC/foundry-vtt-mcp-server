# Native First — native Fighter equipment link resolution

Baseline #220: 6bb14d0e3d624b86afbf246b9356b48e51ad876d.

## Actual offline evidence

Rechecked hashes of all 29 archived typed exports (8135 Items). Two Fighter class documents declare rules 2024:

- world.classes-and-sous-classes: 6 raw advancement entries; no level 1–3 ItemGrant refs and no native starting equipment entries. Do not select this simply because its identifier matches.
- dnd5e.classes24: 24 raw advancement entries; all 5 direct level 1–3 ItemGrant refs exist exactly in the archived exports, and all declare rules 2024. Level 3 Subclass advancement is present. The 17 starting equipment entries include 12 linked entries, all referring to dnd-players-handbook.equipment, absent as a pack in this export.
- 10 explicit-2024 Fighter subclass documents; five have level-3 direct ItemGrant refs and all five have their exact direct refs in the archived exports. No subclass decision made.

Installed D&D5e 6.1.0 source map, module/module-registration.mjs, registers the exact native mapping Compendium.dnd-players-handbook.equipment -> Compendium.dnd5e.equipment24 when the publisher module is inactive. All 12 corresponding exact equipment24 targets exist in the archived bytes and declare 2024. No inference of publisher equivalence or independent certification. The actual live registry and caller-visible resolution remain unobserved on this candidate. Private exact reference report retained on LXC (not committed).

## Narrow candidate correction

Native starting-equipment template links previously required the resolved UUID to be literally equal to the old link, even when Foundry resolved it through its own configured redirect. In server-selected native-declared mode only, follow that exact known D&D5e equipment mapping if the current native registry registers it and the original PHB module is not active. The native resolver must actually return that exact destination. Revalidate mapping after authenticated admission of the destination; persist and compare the exact destination UUID in the equipment plan. Do not admit or certify the absent original source, invent an alias, search by short ID, accept a caller-supplied replacement, or use a fallback after a refusal. Preview displays only matching readable resolutions. The existing certified mode and all other source paths retain exact UUID semantics. Category selection, nested containers, quantity/proficiency, permissions, transaction handling, native acquisition and the four spell books remain unchanged.

Synthetic tests cover positive native-linked destination, absence of the mapping, wrong mapping, active publisher module, unrelated resolution, certified mode refusal and pack permission denial. Actual Fighter origin/class/subclass/equipment preview and UI comparison remain NOT RUN. The equipment target metadata alone does not establish nested container completeness, real native choice availability, source freshness or mechanical equivalence. No production or staging changes.
