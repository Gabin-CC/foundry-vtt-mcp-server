# Native Trait manual flow (Agent D)

Baseline common 9fd244a39d02fff3ab6fbc396019972ecdad6321. Independent of qualification-only #227. No merge or staging execution by D.

Upstream inspected: foundryvtt/dnd5e release-6.1.0 (0f69e6d56435edcafcf56cf3ef6911ef8e8ca9cb), module/applications/advancement/advancement-manager.mjs (#forward and render), trait-flow.mjs (_prepareContentContext, _handleForm), module/documents/advancement/trait.mjs (apply, automaticApplicationValue, availableChoices, unfulfilledChoices).

Previously Trait slot groups and their greedy matching were reimplemented in the MCP, including replacement pools. That could reject legitimate native alternatives or accept a batch that was not offered in that order. The new adapter uses the exact native flow:
- Clone the manager's temporary actor; verify distinct actor/Item/advancement objects and same recorded choices.
- Native manual initialization: apply(level, {}, {initial:true}), then read availableChoices().
- For each explicit ordered key, re-read native availableChoices(), invoke apply(level,{key}) just like TraitFlow, check exact recorded choice, and repeat until no selectable native key remains.
- Never synthesize a replacement pool, decide a proficiency, or calculate expertise or mastery.
- UI description exposes native initial selections, current offered keys, a native label and an advisory slot count (null if ambiguous). Existing chosen arrays still work when they include exact deterministic initial choices. The array order is now significant. A valid partial prefix returns decision_required with the newly offered keys and the complete prefix to resubmit; no persistence or automatic completion. Invalid/stale sequences are refused. A pending prefix cannot install a manager replay.
- Historical exact source/advancement/level recovery preserves recorded order; replay must validate it. Inference remains confirmation-only.
- The manager's own #forward still captures its before-Item state and applies the native operations. The single-use adapter is scoped to the exact manager clone and verifies the detached transcript; pending or failed observation prevents completion. The existing permission, source-policy, transaction and completion boundary remains unchanged.
- D&D5e automatic application is untouched. Retained restoration is not qualified by this adapter and is refused for explicit manual replay. No real UI parity claim.

Synthetic regressions cover native changing options, forced initialization, old-compatible deterministic keys, invalid/duplicate/incomplete choices, unsupported version, manager clone mismatch, context drift and transcript drift. Live G3 remains blocked until C/A approval.
