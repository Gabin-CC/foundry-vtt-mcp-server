# Native First — decision protocol (draft, Agent 4)

Reuse existing tools and native flow contracts; no new generic execution tool. No JavaScript accepted. A pending decision is data, not a running transaction.

| State | Meaning / next action |
|---|---|
| decision_required | No persistent mutation by this decision-discovery stage. Supply the offered decision and existing request context; never assume a prior successful mutation should be replayed. |
| invalid_decision | Option missing/ambiguous/refused before application; inspect the returned options/errors and revise. |
| preview | Native advancement clone result; not persistent, no claim of independent 2024 legality. |
| used / committed | Native operation result; inspect returned data and any proposal, no blind replay. |
| error / partial / timeout / uncertain | Stop, inspect #178 receipt and actual state with Agent 1. No automatic retry or rollback. |
| acquisition_unavailable | Read-only starting_equipment subresult, not a successful equipment grant. |

Existing advancement key scheme remains advId@level plus occurrence suffix. For fresh ItemChoice replacement, step.replacement_options offers {level,uuid,name}; submit choices[step.key]={replace:{level,uuid}} without selected to discover post-removal options, then resend same request with choices[step.key]={replace:{level,uuid},selected:[...],ability:...} (only if ability required). Omit replace or pass null to retain the original. No edit of an already-applied replacement in this adapter. IDs refer to source identity, not clone-generated IDs. The second round reconstructs the native state and validates against it. Old options that are no longer available are refused. No explicit revision/CAS or persistent token is introduced; external concurrent edits still need integration handling. Prior choices and nested order are replayed through existing build/manager contracts.

For use_item: if several usable activities, result.step={key:"activity:<itemId>",type:"activity",item:{id,name},options:[{id,name,type}],decision:{activity:"activity ID"}}. Resubmit same actor/item and choose ID. For Cast, type is cast_activity and key includes parent item and activity ID; step.source_activity identifies parent, step.item identifies cached spell. Resubmit both parent activity and cast_activity plus other original inputs. Child is not a separate use_item invocation. Output activity denotes effective native activity; source_activity and linked_spell distinguish Cast. Native ownership and availability are checked again. Do not keep a dialog or global lock open between calls. Unchanged single simple activity still executes immediately, so this is not a generic preview endpoint.

Existing use action remains classified as mutating by #178, including its no-write decision rounds. Agent 1 may later prove a distinct read-only discovery contract; no exemption added here. The short-lived callback is instance-local for advancement and scoped to the worker invocation for Cast, restored by guard on timeout. A timeout after a possible write remains uncertain. No cross-process lock, no rollback, no deduced idempotency key. A cached spell appearing/disappearing through another client is an external-write race, not a guarantee of refusal before every possible write.

Agent 2 owns provenance/legality and the distinction between recorded, uniquely inferred, missing, contradictory and explicit decisions; existing recovered marker alone is not sufficient. Agent 5 should consume structured step/options and retain prior choices, use native IDs and stop on uncertain outcomes. Agent 6 supplies valid documents, not alternative hardcoded pools. No private source content in this public contract.

Version gates: replacement and linked Cast use exact 6.1.0 (protected adapter points: _prepareContentContext, flow.retained, native apply, ActivityChoiceDialog.create). Verify the next native version before expanding. Foundry core API [v14](https://foundryvtt.com/api/v14/) and dnd5e [advancement guide](https://github.com/foundryvtt/dnd5e/wiki/Advancement-User-Guide) are reference; source at exact release is authoritative for implementation. 
