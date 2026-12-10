# Native First — complex advancements (Agent 4)
  
Baseline: integration/native-first-p7 at 40343975a4ec8db22a0c2712b3d19aa07f051ebd. Target: Foundry 14.371, dnd5e 6.1.0, Node/jsdom, original session. All changes are a draft, not live-certified. See the [handover](NATIVE_FIRST_COMPLEX_HANDOVER.md).

## Driver map

| Tool | Current native entry | Decisions / limitations |
|---|---|---|
| build_actor | AdvancementManager.forNewItem / forLevelChange, preAdvancementManagerComplete, Actor.create then replay | Clone chain, exact source and six scores; species/background/class, then spellbook. Real creation can be partial. Starting equipment read-only below. |
| progress_actor / advance | Same manager, one native level change / item acquisition | Native automaticApplicationValue and apply, explicit decisions through flow; native synthesis of added/removed items. No assumption of external-writer atomicity. |
| complete_actor | spellbookFor; native prepared actor values, spell list registry and embedded creation | Explicit cantrips/prepared/grimoire choices; not an advancement manager. Wizard quota remains a pre-existing MCP calculation. Do not extend it as a new rules engine. |
| edit_actor | Native Item update (equipped/prepared/quantity) | Not an advancement or spell replacement; does not establish legality. |
| use_item | Native Activity.use and native roll methods | See activity matrix. |
| apply_damage / rest | Native Actor.applyDamage/effect tray; shortRest/longRest, hit-die handling | Existing proposal and preview contracts; no new transaction mechanism. |
| choices_from | recoverySource, recordFrom, recoverDecision; same driver validator | Observed advancement data / sheet candidates, not a certificate. Ambiguity now refused. |

Driver: native-client/advancement-driver.mjs, build.mjs, recovery.mjs, spellbook.mjs, run.mjs and actions.mjs. Worker orchestration and transport are Agent 1 scope. The existing advancement hooks intercept the flow, query native context/browser, submit through the native automatic channel, and stop persistence at preAdvancementManagerComplete for preview. Existing #174/#175/#176 stepKey registry remains unchanged. Repeated ID occurrences are still distinguished by #2/#3; order changes between previews must be tested, not assumed stable in all content. Nested synthesis belongs to AdvancementManager's private #synthesizeSteps, not a duplicate MCP algorithm.

## Starting equipment (P0)

Exact tag evidence: [StartingEquipmentTemplate](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/templates/starting-equipment.mjs), [StartingEquipmentConfig](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/applications/item/config/starting-equipment-config.mjs), [character sheet](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/applications/actor/character-sheet.mjs). Both class and background use the template. The recursive tag tree returned the template, config editor, detail template and rules content, not an acquisition flow named for starting equipment. The template supplies OR/AND groups, linked items, category picks (armor/tool/weapon/focus), currency, count, sort, proficiency constraint and wealth formula. Its getStartingEquipmentDescription renders text. The config app edits the *source Item*, not the actor's inventory. The reviewed actor sheet contains no startingEquipment reference. No full native equipment acquisition API was established in these sources. This is a bounded negative finding, not proof that no module or differently named API provides one.

New starting-equipment.mjs projects native data for the already-authorized class/background during build_actor. No invented kit, currency roll, choice validation, container expansion or creation. Unreadable linked documents are represented as unavailable without their UUID/name. Empty source data is explicit. Response starting_equipment.status = acquisition_unavailable; a successful character advancement build is not a fully equipped character. No acquisition on replay or level-up. Agent 3 must confirm any native acquisition path or module integration; Agent 6 must verify data coverage. Do not equate Item.createWithContents, a generic native lifecycle API, with an entire native equipment choice and grant workflow. A real grant needs provenance/idempotence, access and currency checks.

## ItemChoice replacement (P0 draft)

Exact sources: [ItemChoiceFlow](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/applications/advancement/item-choice-flow.mjs), [ItemChoiceAdvancement](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/advancement/item-choice.mjs), [AdvancementManager](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/applications/advancement/advancement-manager.mjs).

Native radio selection calls apply(level, {replace: embeddedId, previousItems: flow.retained}). Native getCounts adds a slot; the next apply(level,{selected}) records the replacement item. Clearing uses reverse(level,{clearReplacement:true,previousItems}); this draft does not expose clearing an already selected replacement. Native manager captures its before-item set inside #forward and uses it to synthesize nested grants/reversals. Mutating the manager clone early would hide removals from this process.

Adapter supports a fresh ItemChoice step, no current selections or existing replacement, exact dnd5e 6.1.0. It describes prior options from native context, identifies them by {level,uuid} (unique only; random embedded IDs do not cross preview/commit), and uses a separate actor clone and flow for discovery and preflight. It executes native replacement + selection on that copy before configuring one instance-local apply adapter on the real manager flow; the manager captures its native baseline, then the adapter calls the original native apply twice and verifies the native record, selected documents and count. It does not write items directly. If only replace is submitted, return the native post-removal choices with the same step key, no persistent mutation. Omit replace for no swap. An unsupported or ambiguous replacement is refused. Pre-existing unrelated choices remain engine-owned, not copied from the old engine. Test the actual pseudo-document references after reset, manager lifecycle and nested synthetic steps on the server; mocks cannot prove them. Earlier-level prerequisite dependencies are explicitly a FIXME in the native flow; Agent 2 must validate them. No claim that all spell or feat replacement mechanisms use ItemChoice.

## Type matrix

| Native type | Assessment |
|---|---|
| ItemGrant | Existing native auto/optional/ability path; verify mandatory grants and nested documents. |
| ItemChoice | Existing native selection; fresh replacement adapter draft; ambiguous/repeated prior UUID, already in-progress or undo unsupported. |
| Trait | Existing native unfulfilledChoices and representedTraits, including replacement for owned proficiencies; verify #174–176 cases. |
| HitPoints | Existing native flow; ambiguous source records now refused. |
| AbilityScoreImprovement | Existing native flow + validation; inferred feat only when one candidate; no historical certification. |
| ScaleValue | Native automatic data; no MCP calculation added. |
| Subclass | Native browser and source selection; missing grants are source defects. |
| Size | Native choice; conflicting records refused. |
| ModifyItem | Exported by 6.1.0. No new adapter; automatic native path only if engine provides it, else explicit unsupported decision. |
| Future types | No synthetic implementation or arbitrary invocation. |

## Recovery and spells

The corrected recovery declines conflicting HP, size, spell ability, trait and feat candidates, and surplus items even if more levels offer the same choice. A recorded replacement is not silently replayed as an ordinary selection. If the history cannot establish a replacement decision, request the user. Source matching remains loose/name-based in parts of the existing implementation; exact origin, edition and evidence status are Agent 2 contract requirements. No claims for the eight reference characters.

Existing spellbook uses the registry and prepared data, with explicit choices and native creation. Verify cantrips, known/prepared/always prepared, innate and grant source, wizard book, pact slots, Mystic Arcanum, Eldritch Knight, Arcane Trickster, Artificer and multiclass against native documents and 2024 content. The new ItemChoice adapter applies where these choices are actually encoded as ItemChoice; it does not replace a spell by deleting it from the sheet. No separate source list added. Agent 6 owns list completeness and Agent 2 legality. A committed build now reports partial error when the final spellbook returns a non-committed status. Missing history and unimplemented spellbook paths remain open.
