# Exact build links and source identity (Agent D)

Base #232 9c9548d4500ee070aec2f912cc5d1f9b7f5fcd5a. Independent from #234 and C/E changes. B notified; no spellbook/rest/progression authorization changes.

Upstream D&D5e 6.1.0 at 0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb:
- module/data/item/race.mjs and background.mjs each use _onCreate to issue an unawaited actor.update of system.details.race or background.
- module/data/actor/character.mjs defines background as LocalDocumentField; creature schema has race. A prepared fallback resolving an Item is not proof of the raw stored link.
- module/applications/actor/api/base-actor-sheet.mjs _onDropSingleItem sends an actual manager only when its steps.length is nonzero. Otherwise it calls the type model onDropCreate and the ordinary Item5e.createDocuments lifecycle.

The prior build bridge linked species only and selected subsequent class levels by identifier. The replacement explicitly checks the sole owned origin/class Item against exact source UUID, raw/prepared type, actor and collection identity. Both origin links are checked and the exact missing LocalDocumentField pointer is mirrored on a temporary clone. On persisted build the existing race-only fallback is generalized to the background pointer: an absent link may be set through actor.update only with current actor ownership, and exact acknowledgement/raw/prepared link is required. Conflicting links are refused, never overwritten. This is a narrow lifecycle bridge, not a reconstruction of rules. Additional persistent link update must remain visible to the native completion observer; real behavior not yet qualified. Each stage re-resolves the exact source, and class levels use exact owned identity and raw/prepared level. Empty managers close with native_direct_drop_path_not_qualified rather than rendering, guessing or creating directly.

No direct-drop commit is enabled: the ordinary document lifecycle may run native hooks or importer behavior; actual zero-write preview and matching native creation acknowledgement must be established on authorized staging first. No additional content certification requirement. The raw origin audit remains independent. G1 BLOCKED and G3 NOT RUN.

Tests are synthetic native-shaped objects; no claim of real Foundry execution. 
