# Native First — same-invocation preparation after Long Rest
Agent B #208, PR #235. Base #232 9c9548d4500ee070aec2f912cc5d1f9b7f5fcd5a. #229 already merged.

## Scope
Existing rest tool, optional prepared_spells (owned Item IDs mapped to true/false). Explicit apply=true/false required for the combined operation; default behavior without this field is unchanged. No token, separate tool or later assertion of completed rest. Actual rest remains subject to existing GM adjudication of duration/interruption/interval. No automatic GM override.

2024 official [Spell Preparation by Class](https://www.dndbeyond.com/sources/dnd/br-2024/spells): Cleric/Druid/Wizard can replace any number after Long Rest, Paladin/Ranger at most one. Other classes and short-rest special features are not implemented here. Restrict to existing full ordinary class preparation lists and balanced replacements, not new acquisitions, Wizard copying, cantrips, always-prepared/granted/cache spells, or subclass-specific acquisition. A multiclass actor must satisfy each participating class independently; class-specific reachable spell levels and exact membership come from native registry/model, never pooled spell slots. No new spell count or slot formula.

Example (synthetic IDs):
```json
{"actor":"<owned actor ID>","type":"long","apply":false,"prepared_spells":{"AAAAAAAAAAAAAAAA":false,"BBBBBBBBBBBBBBBB":true}}
```
Review preview, then explicit apply=true with the same choices and new operation ID. The combined operation is not a promise of atomicity against external Foundry users.

## Execution
1. Exact source/provenance admission for each ordinary target and class, raw/prepared identity agreement, duplicate refusal and current owner.
2. Native clone preview and native preparation counts; validate timing/replacement constraint only.
3. Preview uses existing preRestCompleted veto with autoHD/chat/time/bastion disabled. No preparation write.
4. Commit observes actual matching dnd5e.restCompleted and returned result from the same invocation, then replans and compares semantic fingerprint. Check caller role/ownership and relevant state across async boundaries.
5. Native Item updateEmbeddedDocuments; re-observe actual target identity and prepared state. Existing snapshot and world transaction enclose the entire operation. If rest completed but replacement failed or outcome is unknown, throw through the mutation-uncertain path; inspect actor, do not replay rest, do not auto-restore.

No changes to certified source admission, existing edit_actor standalone restrictions, cross-call evidence, initial build, or progression. No CAS claim. GM-only rest adjudication is not independent proof of game-world elapsed time.

## Evidence and remaining work
Synthetic tests use mock native hooks/clone/models; no real Foundry qualification. G1 BLOCKED and G4 NOT RUN. The public optional field requires A/D/E integration review. Remaining: actual G4 rest and native item writes, native learning/level replacements, short-rest Wizard feature if exact native entitlement established, persisted event authorization only if necessary. No staging/production change or merge.
