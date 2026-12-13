# Native First — Agent B final source policy handoff

Issue #208. Baseline integration/native-first-recentered at 6bb14d0e3d624b86afbf246b9356b48e51ad876d. PR #222; no merge or production change.

## Scope and evidence

- Ordinary server-selected native-declared mode uses exact caller-visible installed 2024 documents and the four allowed declared spell books XPHB, FRHoF, AU, EFA. The four-book whitelist is spell-only. It does not certify publication or mechanics. No caller/AI-selectable mode, no fallthrough after a certified refusal.
- The independent Workspace #38 qualification remains independent. Agent A's aggregate of 444 spells (391/19/33/1) in the four allowed declarations among 1,199 archived spells is offline metadata evidence only, not a live registry or publisher/mechanical qualification.
- PR #221 is a narrow equipment-template native registry redirect. The actual resolver result and its exact admitted document matter; a canonicalized string is not a historical spell choice, a substitute certificate, or proof that two documents are mechanically identical. This branch neither merges #221 nor extends its exception to other documents.
- Discovery is not authorization. Selective choices only admit resolved, individually eligible exact candidates. A known same-identifier conflict removes the implicated option; unrelated gaps are notes. Exhaustive accessible leveled imports fail for in-scope or unknown-level gaps; high-level gaps with consistent raw/prepared identity need not block an inaccessible level. Required selection counts never shrink. Certified-mode coverage remains unchanged. An entirely unresolved UUID with no observable identifier is not attributed to an invented candidate.

## Operation audit (code and synthetic tests, not live qualification)

| Path | Observed policy or change | Remaining |
|---|---|---|
| Automatic advancements / native choice / feat / subclass grants | Native advancement source admissions and completion gates retained; exact historical record checks; #218 exact browser choices/filters and replay need consolidation with D | Transformed grants (see below); live workflow |
| Acquisition and preparation | spellbook discovery, individual source admission, exact owned source, class list and ceiling; native scale/count and slot model retained | Trusted event context outside initial build; D's orchestration |
| Import and scroll | Existing exact source admission retained; native scroll factory uses Cast referring to source spell | Real imported scroll/Cast verification |
| Cast | Exact owned parent activity and relative link; regenerate via native getCachedSpellData, compare raw mechanical payload, recheck source and ownership. Only ordinary mode and native 6.1.0; direct cached spell use refused | Live clone/effect serialization, transactions |
| Owned spells | Raw identity/provenance checks; native 6.1.0 item/activity uses.spent separated from formulas and recovery. No field-stripping for arbitrary mechanics | Legitimately transformed granted spells; native state variation |
| Wizard / pact / multiclass | Native models compute single-class slot ceilings, registry, scale, class preparation model; tests distinguish pact and shared spell slots | Live acquisition, replacement and mixed-class workflow with D |
| Rest | Native completion observation within the invocation, exact actor/result/type, cleanup even on error; preview disables autoHD before native pre-rest hook | Durable authenticated event evidence across operations; no journal invented |

## Native 6.1.0 code references

- [Actor5e.initiateRest / _rest](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/actor/actor.mjs#L2426-L2476): preRestCompleted can veto and return result; restCompleted follows awaited performBulkUpdate. Automatic hit-die spending can precede the preview hook. Completion observation is not a rest token and is not CAS.
- [AdvancementManager](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/applications/advancement/advancement-manager.mjs#L912-L938): advancementManagerComplete is after awaited native bulk update; pre hook is not proof of persistence.
- [SpellData](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/spell.mjs#L809-L849): native pre-create assigns source and preparation.
- [Spellcasting models](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/spellcasting/spellcasting-model.mjs): computeProgression and calculateSlots, not aggregate actor slots, determine class ceiling.
- [CastActivity](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/activity/cast.mjs#L118-L145): expected native cached spell has its own enchantment and sourceItem. Exact regeneration is preferable to ignoring effects.
- [ActivitiesTemplate](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/templates/activities.mjs#L305-L309), [UsesField](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/shared/uses-field.mjs#L20-L46): native spent state is distinct from max and recovery. Computed values are not raw mechanical data.
- [Spell configuration](https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/advancement/spell-config.mjs#L75-L130): applySpellChanges can set ability, method, source, preparation, recovery, consumption and generate Forward activities. A strict comparison to an unmodified source can still reject legitimate transformed grants. Do not remove those fields or equate generated IDs. A native replay/observation of the actual grant context with exact provenance is required; this remains open.

## Integration gates

- Coordinate #210 / #218 (D): merge source discovery and exact grant evidence with D's spell-plan fingerprint, exact browser, recovery suggestions and advancement receipts; do not overwrite either implementation. Outside initial build the spell preparation/acquisition context remains fail-closed until a trusted exact rest/advancement event, actor/level transition, permission, and state are bound to the operation. Never accept user claims as proof.
- Coordinate #211 (E): common baseline's legacy exact inventory path src/inventory-acquisition.mjs still invokes book2024 for nonpublisher items. Native ordinary source admission itself does not impose the four-book whitelist on other types, but this legacy route may reject unrecognized Warcraft book labels. Do not weaken unrelated legacy admission or reroute around E's native transaction boundary.
- Run a genuine D&D5e 6.1.0 isolated test world: level-one wizard with inaccessible bad level-nine entries; exact ambiguous explicit choices; full-list import; feat/subclass grants including Forward; scroll creation and use; pact/multiclass progression, acquisition and replacements; canceled versus completed rest; permissions and rollback. Confirm live registry visibility and actual source declarations separately from offline exports.
- No production access or modifications, no merge, no fabricated runtime results. All test evidence on this branch is CI/synthetic unless independently qualified by the integration operator.
