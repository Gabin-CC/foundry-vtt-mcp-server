# Native First — complex activities (Agent 4)

Exact [dnd5e 6.1.0 activity exports](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/_module.mjs). 13 activity types, including Forward. All evidence is source inspection, not server execution. See [test matrix](NATIVE_FIRST_COMPLEX_TEST_MATRIX.md).

| Type | Native entry / UI | Assessment |
|---|---|---|
| Attack | Activity.use; rollAttack, rollDamage | Existing; native roll parameters, targets, ammunition and attack configuration still require parity cases. |
| Save | Activity.use, rollDamage and owned target save | Existing; other owners roll their own; target/visibility checks unchanged. |
| Damage | Activity.use, rollDamage | Existing; proposal, not automatic application. |
| Heal | Activity.use, rollDamage | Existing; native healing via proposal. |
| Utility | Activity.use, rollFormula | Existing; effects via proposal. |
| Check | Activity.use and native actor check methods | Existing; verify multiple selectable abilities/skills. |
| Cast | CastActivity.use -> linked Item5e.use -> ActivityChoiceDialog.create -> child Activity.use | New versioned decision adapter, existing owned cached spell only; simple child types. |
| Enchant | EnchantActivity.applyEnchantment(profileId,item,{chatMessage,concentration,strict}) | Native candidate; drop-zone, profile, strict validation, effects and creation; blocked in MCP pending transaction-safe adapter. |
| Summon | SummonActivity.placeSummons(options) | Canvas scene required explicitly, native placement/token creation; no independent headless placement established. |
| Transform | TransformActivity._prepareUsageConfig, _finalizeUsage, actor.transformInto | Profile and CompendiumBrowser query; form mode private #transformToForm, target handling. Post-use decisions can occur after writes; blocked. |
| Teleport | TeleportActivity.planTeleport | Canvas controlled tokens / grid / scene target handling. Native planner dependency not resolved. |
| Order | OrderActivity._prepareUsageConfig, _finalizeUsage | Bastion build/craft/harvest/enlarge/trade, costs, native facility updates; always requires configuration. Blocked pending typed options and validation. |
| Forward | ForwardActivity.use | Delegates to another activity with consumption overrides; now explicitly refused, including as linked child. Must validate entire native chain before enabling. |

## Multiple and linked activities

[Item5e.use](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/item.mjs) uses canUse and [ActivityChoiceDialog.create](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/applications/activity/activity-choice-dialog.mjs). Existing name selection was first-match; new activity-decisions.mjs returns structured options and refuses ambiguous names/IDs no longer usable. Exact ID has priority; no selection if several. Unsupported types explicitly fail closed. No dialog is opened to discover options. Only caller-owned item is accessed.

[CastActivity.use](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/cast.mjs) fires preUseLinkedSpell, may create cached spell if missing, calls spell.use and fires postUseLinkedSpell. Cache creation is a real write before the next choice; do not invoke Cast.use for discovery. This slice deliberately refuses missing cache (including previous single-child uncached cases), pending Agent 3's native import/lifecycle path. It reads cachedSpell, requires exact ownership/embedded identity and a usable simple child. cast_activity supplies child selection separately from activity. The adapter scopes ActivityChoiceDialog.create to the exact cached item and selected current usable activity, forces chooseActivity and restores the original callback both on normal completion and outer guard cleanup. Cast.use is invoked once, not the child independently. Effective child supplies slot validation; the usage card must identify that child and cache. No duplicate calls to native consumption. Actual charge/slot/effect equivalence and exact message attribution remain release gates. If a hook changes cache or invokes another prompt during use, treat errors as potentially uncertain, not as clean cancellation.

## P1 source findings

- [enchant.mjs](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/enchant.mjs): config.enchantmentProfile and availableEnchantments, canEnchant, native ActiveEffect.forApplication and preApplyEnchantment/applyEnchantment hooks. Compendium targets may invoke Item.createWithContents and createDocuments. Self-enchantment deletes an old effect and _triggerSubsequentActions invokes applyEnchantment without awaiting it: require native completion evidence before advertising success. Never assign flat bonuses in MCP.
- [summon.mjs](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/summon.mjs): create.summons depends on canSummon and canvas.scene; placeSummons begins by requiring both and creates tokens through canvas.scene. Need native profile, amount, scaling, ownership, duration, removal and placement/ack tests. No arbitrary actor creation from descriptions.
- [transform.mjs](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/transform.mjs): transform.profile, availableProfiles, queryActor via native CompendiumBrowser; _finalizeUsage can ask after use. Actual form mode calls a private method; other modes use native transformInto with settings on selected actor(s). Verify revertOriginalForm and token ownership, not snapshot restoration.
- [teleport.mjs](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/teleport.mjs): planTeleport reads canvas tokens, scene targets and grid. Direct token coordinate mutation is not equivalent to teleport execution.
- [order.mjs](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/order.mjs): native config sets consume false and requires dialog; finalization applies costs and facility updates. Need real decision schema for facility/trade modes, not guess by activity name.
- [forward.mjs](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/forward.mjs): forwards cause.activity and resource/spellSlot consumption defaults to referenced activity. No unguarded recursion.
- Templates: existing create.measuredTemplate=false; no placement, shape geometry, line of sight or automatic area targeting. A measured template document alone is not target coverage. Need inspect native v14 MeasuredTemplate/Document and dnd5e template workflow before implementing coordinate choices. Do not introduce parallel geometry or a browser.
- Complex targets: use existing targetDocuments and server-side target resolution. Recheck ownership, hidden tokens, scene permissions and target visibility in live tests. Other owners' rolls remain their responsibility.

## Mutation inventory

Activity.use may write resource pools, items, actor, concentration/effects and chat; follow-up rolls write messages; damage/effect application modifies target actors. Cast may also create a cache (refused for discovery). Enchant may write other embedded items/actors; Summon and Transform may create actors/tokens, effects, scenes; Teleport updates tokens; Order updates facility and resource/cost data. These are not actor-only snapshots. Never assume a return value proves all asynchronous hooks completed. Use #178 guarded transport; no parallel transaction queue. Allowlisted module and UI hooks must be compared with manual native use, including double execution. Do not change the module allowlist.
