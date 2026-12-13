# Native First D — final reconciliation and native source audit

Candidate #223; baseline #220 6bb14d0, exact #221 0e4ea2e included as second parent on the feature branch only. Shared completion-item-integrity is unmodified. No merge into common by D.

## Version-specific source review

Public D&D5e tag release-6.1.0 resolves to 0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb. This is a source review, not evidence that the staging installation or runtime registry matches these bytes.

- module/documents/advancement/_module.mjs exports exactly nine concrete types: AbilityScoreImprovement, HitPoints, ItemChoice, ItemGrant, ModifyItem, ScaleValue, Size, Subclass, Trait. Skills, expertise and weapon mastery are Trait modes/keys, not independent types. Seven explicit decision adapters exist; ScaleValue and ModifyItem return an empty automatic application value in native source. No custom effects or scaling computation added. ModifyItem applies native effects/riders; native persistence and permission parity NOT RUN. Unknown nonautomatic types remain refused rather than guessed.
- module/applications/advancement/advancement-manager.mjs forNewItem creates the native clone and flows. module/applications/actor/api/base-actor-sheet.mjs _onDropSingleItem uses the manager when steps exist, otherwise native onDropCreate and document creation. No-advancement is not proof of importer dependency. The current headless adapter has not qualified that direct-drop path; it explicitly refuses it without claiming the source incomplete. A size-only origin remains a limited native model observation, not an equivalence or authenticity verdict.
- The readiness diagnostic reports raw and native counts/types only. Distinguishing an importer-dependent document, actual missing mechanics, and a reviewed correction requires exact private content/importer/projection evidence and native UI comparison. Self-declared replacement or Plutonium flags alone cannot supply that evidence.
- module/data/item/templates/starting-equipment.mjs declares AND, OR, armor, tool, weapon, focus, currency, linked; native children are sorted by parent group, maximum depth 4. The native source formats repeated group quantities but has no acquisition dialog establishing repeated OR semantics. Reject unqualified repeated group acquisition instead of silently under-granting; valid independent alternatives remain selectable. Reject disconnected cycles. Preserve #221 exact mapping, selection, permission, and native acquisition checks.
- module/documents/item.mjs createWithContents recursively visits system.contents with native depth; container data retrieves children by actual pack parent ID. Existing preparation checks admission for each visited child; full real kit completeness and depth boundaries need UI and private export verification.

## Evidence and gate status

The prior #223 combined head e3de2e96 passed Checks PR 49089215260, paired PR 49089215296 and Checks push 49089199946. New changes require their own CI. These are synthetic tests, not live parity.

C #209 reported SSH read-only access but Node26/private script permission denied, no authorized session and G1 BLOCKED. The offline archive directory is visible but contents are not readable to the current account; no elevation, no staging launch, no production access. G2 and G3–G7 NOT RUN. D requests A to provide aggregate native origin inventory from the private archived exports, exact source and importer evidence, no campaign data committed.

First real run: explicitly authorized isolated Fighter 1–3, zero writes in preview, UI-created independent reference with same explicit choices, native persisted state/permissions/effects comparison after each commit, no retry after uncertain outcome. Eight historical comparisons and all 260 class-level checkpoints remain NOT RUN. No full parity, historical fidelity or release claim.
