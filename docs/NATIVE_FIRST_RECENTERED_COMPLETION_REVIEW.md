# Native First — advancement completion integrity follow-up

Integration baseline: cd55631c90d6c5dedc67c08b800dbe952681ff90 (#217).
D's branch remained at the original 5b1f62a baseline at inspection; this is a narrow A-owned follow-up for coordination with D and E, not completion of their missions.

## Installed native contract

The installed D&D5e 6.1.0 source map, module/applications/advancement/advancement-manager.mjs, shows that #complete calls clone.toObject(), extracts items, partitions them into create/update/delete, calls dnd5e.preAdvancementManagerComplete synchronously with those exact arguments, then awaits actor.performBulkUpdate. The native manager remains the writer. Foundry 14.371 DataModel.toObject(source=true) uses the source serializer. No new mechanical computation or generic serialization fallback.

## Changes

- Ordinary mode checks the native serialized Item rows supplied by the manager against each clone Item's native toObject(). Compare the entire returned representation, without dropping fields or custom coercion. An unchanged serialized Item does not require independent source qualification. New/changed Items still require exact typed compendium lineage and current source admission.
- Certified mode retains strict _source fingerprints and certified source admission. Both modes use asynchronous exact UUID resolution rather than requiring a previously cached pack document.
- Guard all clone membership, identity, lineage and fingerprints during source reads; reject role, permission or session drift. Recheck source document and pack visibility after asynchronous checks. At the first native database boundary also verify the original native change-set fingerprint. Subsequent native operations may consume those arguments, so guard clone and source identities rather than claim the original payload stays immutable across all native writes.
- Native completion callback and database provenance barrier remain unchanged. No writes in preview. No claim of atomicity against concurrent external Foundry clients; no substitute certification or automatic retry.
- Strict nativeValueDigest still rejects unsupported serialized values. The synthetic fixture deliberately distinguishes internal values from the actual native serialized data; this is NOT evidence that real Color or other complex types serialize into supported representations. Real D&D5e clone/payload equality, normal native hook modifications and performance with large actors must be tested. A false refusal may still occur; do not strip fields or relax security to pass.

## Acceptance

New synthetic regression tests: ordinary serialized payload vs internal representation; malformed or incomplete change sets; exact asynchronous resolution; clone, role, lineage, document and pack visibility drift; first-write refusal on changed payload. Full automated tests and paired CI must pass before integration. Actual Foundry level 1–3 preview/commit, UI oracle and no-write observation remain NOT RUN. The independent namespace trust design is still pending live qualification; no staging service started and no production modifications.

## Consolidation with D #218

D published 4435a7bc8a7650d67ca31ef7eeddda65bc28bf11 while this review was underway. The combined candidate preserves both PR parents and D's exact preview/commit decision transcript check and qualification matrix, using one shared capture/assert implementation in completion-item-integrity.mjs instead of duplicate implementations. Replacing the manager's clone is also refused. Both original regression suites run against that shared implementation. The D qualification document's description of strict raw snapshots applies to certified mode; ordinary mode checks the native serialized change set, as described above. Neither mode is yet live-qualified. D's remaining class/choice/rest/history work stays open.
