# Native First P7 — file-level review and regression register

Scope: #173 (31dd775527f3d457980cde4faee26dc2e577fd61 against a050b76083a50d1e37cd6dcdb5e3b0041fa8ace4), #177 (40343975a4ec8db22a0c2712b3d19aa07f051ebd), and transaction follow-up #178. 107/107 changed paths enumerated; all available patches scanned, and the five unavailable patch bodies examined through base/head file retrieval (deleted test-actor-validate, tool-definitions, tool-dispatch, tool-english, tool-profiles). This is static, file-level review and risk triage, **not an independent exhaustive manual line-by-line proof**. Counts of removed test declarations are lexical, not a count of lost assertions. No live Foundry executed here.

## Decisions and release gates

| Protection | Retained/native candidate or gap | Owner / required proof |
|---|---|---|
| Role, ownership, restricted docs, target visibility, player-only rules | MCP boundary + native caller identity; native visibility must be checked, not assumed | Integration + C: hidden/off-scene, observer, revoked ownership and role mid-call; no private data in errors |
| No engine fallback, strict public tool profile | 13 native-only, 5 retired, #177 rejects stale tools; 22/41/48 focused/maintenance counts | Integration/D: discovery + direct call tests, maintenance only for authorized GM. Legacy discovery can allow generic writes; do not use it as normal agent profile |
| Exact edition/type/pack source, forged metadata and same-ID substitutions | **Gap:** removed root-sources/validate guards; compendium-fetch retains same-ID fallback for generic reads. Native run/build checks type/permission/advancement but native does not guarantee official 2024 provenance | A/E/B: canonical UUID + source evidence, no silent substitute, unknown/ambiguous explicit |
| Mandatory grants, future-level decisions, nested lineage, feat prerequisites/acquisition date | Native AdvancementManager validates applied choices; final native audit does not verify all recorded history | A/C: typed diagnostic from native advancement values; no guessed ASI/order, distinguish candidate vs recorded |
| Multiclass all-class prerequisites, max level, class-specific spell access | Native slot computation is engine-owned; strict rule gates and chronology evidence not fully covered | A/C: both entry directions, illegal ability, 20 total cap, shared slots not class eligibility |
| Equipment and preparation | Native applies Item updates and prepared maximum; shield/two-handed legality, proficiency consequences, spell swaps and timing not guaranteed | A/C: rule evidence, prepared count per class, invalid swaps, legitimate untrained equipment consequences |
| Resource consumption, damage, HP, rests | Native methods are reference, not old calculator; old validation included insufficient resources, min HP, per-class Hit Point Dice and recovery | C/A: manual native comparison plus legal/invalid rules cases, no duplicate consumption |
| Spell grants and content | Registry + native content; imported source data may lack grants, choice activities, exact class source or edition | E/C/A: module 1.6.2+, Artificer and advanced options; preserve spell origin and true missing data |
| Build partial and duplicate actors | Build can create real actor before later advancement returns error. Current native build may throw before returning created ID or not check final spellbook status. Duplicate name protection removed; no immutable client idempotency key | C/Integration: explicit partial actor receipt, unique operation identity; do not delete arbitrary actors |
| Restoration, concurrency, failed write evidence | #178 full process-local serialization, durable pre-send receipt, observed after state, online restore refused; not server CAS | Integration: test external race, late acknowledgements, multiple processes, restart and offline recovery |
| Damage proposal | #178 world-bound, in-flight/uncertain proposals cannot be forced; successful force intentionally reapplies and must be authorized | Integration/C: real partial target failure and stale target reauthorization |
| Source resolution, translations, native world operations | Remaining nonnative imports, Cast cache, scrolls, tables, cards, combat, playlists, translation/unit wrappers | B/E: native lifecycle and authorization parity; no mechanical reimplementation |
| Response contract | Native output keys differ from retired legacy aliases; validate_actor no longer full certification | Integration/D: fresh tool discovery, explicit errors and model-facing wording |
| Security of worker | Typed IPC, individual user/session/role/world, allowlisted modules, Node permission model; no arbitrary JS. Worker boot/core hooks and shared-user browser side effects not yet disproved | Integration: no hidden side effects, permission/rotation tests, network/module allowlist, no production evidence |

**Cross-repo dependencies:** A = 2024 compliance; B = native world APIs; C = complex advancements/activities; D = AI agent; E = compendiums/translations. Integration owns dispatcher, public schemas, permissions/session coordination, worker IPC, receipts/snapshots. No domain work implemented in #178 beyond narrow transaction/receipt changes. Prior CI success does not replace these gates.

## All changed files in #173

| File | Disposition / owner |
|---|---|
| `README.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `deploy/foundry-mcp.service` | Integration — native enablement; verify actual installed unit, profile, credentials, worker version and receipt storage. |
| `docs/NATIVE_FIRST_ACCEPTANCE.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/NATIVE_FIRST_ARCHITECTURE.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/NATIVE_FIRST_AUDIT.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/NATIVE_FIRST_LIMITATIONS.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/NATIVE_FIRST_MIGRATION.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/NATIVE_FIRST_TEST_MATRIX.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/README.fr.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/ROADMAP.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/character-certification.md` | Integration/A — deleted legacy certification; replace with native manual oracle and isolation gate. |
| `docs/character-write-boundary.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/integration-foundry-v14.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/internationalization.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/server-architecture.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `docs/tool-surface-rationalization.md` | Integration/D — migration/architecture/usage documentation; prior results are historical; reconcile live acceptance and current restore contract. |
| `native-client/actions.mjs` | C/A — native edit action and cap; removed equipment/preparation restrictions not all guaranteed by native UI. |
| `package.json` | Integration — check script removes old suites, adds native audit/character writes. CI passes but reduced coverage is not parity. |
| `scripts/certify-characters.mjs` | Integration/A — deleted legacy certification; replace with native manual oracle and isolation gate. |
| `scripts/test-ability-constraints.mjs` | A/C — 9 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-actor-build.mjs` | C/A — 33 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-actor-edit.mjs` | A/C/Integration — 15 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-actor-migration-2024.mjs` | A/C/E — 16 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-actor-multiclass.mjs` | A/C — 24 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-actor-progress.mjs` | C/Integration — 8 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-actor-rebuild.mjs` | C/A/B — 20 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-actor-validate.mjs` | A — 96 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-advancement-replay.mjs` | C/A — 5 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-book-sources.mjs` | A/E — 6 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-campaign-findings.mjs` | C/Integration — 1 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-character-writes.mjs` | Integration — Changed/new coverage; CI is synthetic; verify live semantics separately. |
| `scripts/test-choice-recovery-2024.mjs` | C/A — 11 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-dice-editions.mjs` | C/A — 4 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-dnd-i18n.mjs` | Integration/D/E — 6 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-english-metadata.mjs` | Integration/D — 1 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-foundry-live-readonly.mjs` | Integration/D — Changed/new coverage; CI is synthetic; verify live semantics separately. |
| `scripts/test-foundry-v14.mjs` | Integration/C — Changed/new coverage; CI is synthetic; verify live semantics separately. |
| `scripts/test-full-class-lists.mjs` | C/A/E — 11 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-granted-spell-origin.mjs` | A/C/E — 6 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-i18n-remaining.mjs` | Integration/D/E — 2 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-imported-2024-spells.mjs` | A/E/C — 18 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-item-integrity.mjs` | B/E — 1 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-native-actions.mjs` | C/Integration — 3 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-native-advancement.mjs` | C/Integration — Changed/new coverage; CI is synthetic; verify live semantics separately. |
| `scripts/test-native-audit.mjs` | A — Changed/new coverage; CI is synthetic; verify live semantics separately. |
| `scripts/test-numeric-formulas.mjs` | C — 6 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-plutonium-classes.mjs` | E/C — 12 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-response-aliases.mjs` | Integration/D — 1 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-root-sources-2024.mjs` | A/E — 6 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-rules-mcp.mjs` | Integration/D — Changed/new coverage; CI is synthetic; verify live semantics separately. |
| `scripts/test-security.mjs` | Integration — 2 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-spell-class.mjs` | A/C/E — 7 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-synth-species.mjs` | E/C — 3 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-target-visibility.mjs` | Integration/C — 1 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-tool-dispatch.mjs` | Integration — Changed/new coverage; CI is synthetic; verify live semantics separately. |
| `scripts/test-uses-consumption.mjs` | C/Integration — 17 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `scripts/test-wizard-spellbook.mjs` | C/A — 3 removed test declaration(s); retain behavior assertions in native/compliance/transport tests where applicable, not legacy implementation. |
| `src/ability-constraints.mjs` | A/C — remove solver as engine; retain prerequisites, explicit score-method validation and unverified history. |
| `src/ability-reconstruction.mjs` | A/C — no inference as historical evidence; explicit compatible scenario only. |
| `src/actor-build.mjs` | C/A — native build; preserve source legality, name collision, exact preflight and partial actor reporting. |
| `src/actor-complete.mjs` | C/A — native spellbook does not repair missing historical grants; audit separately. |
| `src/actor-edit.mjs` | A/C — native Item updates; equipment/edition/swap rules and timing remain compliance gaps. |
| `src/actor-migration-2024.mjs` | A/E/C — replace planner with explicit source inventory, edition checks and decisions; not automatic substitution. |
| `src/actor-multiclass-spells.mjs` | C/A — native slots/lists; verify per-class ceilings, selections and replacement. |
| `src/actor-multiclass.mjs` | A/C — native progression; all-class entry prerequisites and max level must be validated. |
| `src/actor-progress.mjs` | Integration — snapshot state capture/restore; #178 prevents online restore, atomic server CAS absent. |
| `src/actor-rebuild.mjs` | C/A/B — native build/progress; exact inventory, effects, chronology and uncertainty still separate. |
| `src/actor-validate.mjs` | A — native audit reduced to prepared counts/warnings/owed spells; restore legality evidence and unknown diagnostics. |
| `src/advancement-audit.mjs` | A/C — native recorded advancement values; missing/forged/future grants and dates must be audited. |
| `src/advancement-replay.mjs` | C/A — typed native choices; exact evidence vs inferred candidates; no historic guessing. |
| `src/advancement.mjs` | C/E/A — native AdvancementManager and content fixes; preserve type/edition/choice gates, no runtime synthesis. |
| `src/book-sources.mjs` | A/E — import redirected to compendium-fetch; verify exact approved source, never accept same-ID fallback as provenance. |
| `src/cast.mjs` | B/E — remaining cached Cast emulation, migrate acquisition lifecycle. |
| `src/character-certification.mjs` | A/Integration — replace deleted certification by native manual oracle, explicit evidence and isolated-world guard. |
| `src/character-hp.mjs` | C — native prepared HP; compare manual UI, distinguish recorded vs derived. |
| `src/choice-recovery-2024.mjs` | C/A — recovery lineage, ambiguity and chronological choice evidence; #176 heuristics not proof. |
| `src/class-spell-access.mjs` | C/A — native registry + product policy; whole-list unprepared, correct per-class limits. |
| `src/compendium-fetch.mjs` | B/E/A — new stored-data reads, same-ID fallback is not exact identity; provenance callers must fail closed. |
| `src/dnd5e.mjs` | C/B/E — delete redundant calculations; retain translation/unit helpers until native migration. |
| `src/formula-numeric.mjs` | C — use native formula engine; malformed/unbounded input and resource validation must still fail safely. |
| `src/imported-2024-spells.mjs` | A/E/C — native registry with approved edition and exact source evidence. |
| `src/migration-chronology.mjs` | C/A — explicit level order; never infer historical interleaving. |
| `src/native-actions.mjs` | Integration/C — typed input validation, native actions and proposal isolation. #178 adds uncertain replay guard; native visibility/ownership parity pending. |
| `src/native-advancement.mjs` | Integration/C — native-only dispatcher, worker IPC, session binding, snapshot lifecycle. #178 serializes and journals; real lifecycle unqualified. |
| `src/native-audit.mjs` | A — prepared-data structural audit only; source/advancement legality and historical fidelity not certified. |
| `src/response-aliases.mjs` | Integration/D — removed legacy result aliases for native actions; verify consumer discovery and stable actor-sheet keys. |
| `src/rest-hit-dice.mjs` | C/A — native rest/dice; verify 2024 eligibility including minimum HP, ordering, spending, recovery. |
| `src/reviewed-feat-rules.mjs` | A/E — feat requirements via approved native metadata + official rules when system incomplete. |
| `src/root-sources-2024.mjs` | A/E — strict exact 2024 root/source validation must replace removed gate. |
| `src/scroll.mjs` | B/E — fetchUuid import redirect; migrate native scroll creation, exact source check. |
| `src/spell-class.mjs` | A/C/E — native sourceItem attribution; orphan, forged or missing lineage is unverified. |
| `src/spells.mjs` | C/A/E — native spellbook; per-class access, exact selection, preparation and learned/copy history still audit. |
| `src/subclass-spells.mjs` | A/C/E — native grants; verify exact always-prepared spell source and class lineage. |
| `src/synth.mjs` | E/C — delete runtime fabricated grants; fix importer-only data in private module. |
| `src/targets.mjs` | Integration/C — keep target resolution, native attack/damage/save calculations; verify hidden/off-scene/visibility and ownership under live settings. |
| `src/tool-context.mjs` | Integration/A — deleted scoped legacy build validation; native validation limited; keep restricted session, privacy and paging. |
| `src/tool-definitions.mjs` | Integration/D — five retired tools, no engine param, no GM flag change; defaults and error schemas must be migration-tested. |
| `src/tool-dispatch.mjs` | Integration — native-only 13 tool gate, five retired handlers; #177 protocol error, #178 complete transaction and role recheck. |
| `src/tool-english.mjs` | Integration/D — public EN descriptions/defaults, remove legacy engine/replay aliases; restore contract updated in #178. |
| `src/tool-profiles.mjs` | Integration/D — discovery counts 22 player/41 focused GM/48 maintenance; legacy is profile only, not engine. Test direct calls. |
| `src/tools/advancement.mjs` | C/Integration — native typed progression, existing actor snapshot, ownership/source legality. |
| `src/tools/character-build.mjs` | C/A/Integration — native sheet/audit/build/spellbook; partial creation and source/legality gaps. |
| `src/tools/character-progress.mjs` | C/A/Integration — native progress/edit; multiclass gate removed, post-commit spellbook failure requires receipt; no engine fallback. |
| `src/tools/combat.mjs` | C/A/Integration — native rolls/rest/use; rest eligibility, target redaction and snapshot coverage need proof. |
| `src/tools/compendium.mjs` | B/E/A — retire journal parser diagnostic; keep stored data/import, exact source and lifecycle gates. |
| `src/tools/world-actions.mjs` | B/C/Integration — native damage; world tables/cards and snapshots distinct. #178 safe refusal/receipt. |
| `src/uses.mjs` | C — native consumption and recovery; verify insufficient quantity/slots/resource, no partial/duplicate side effects. |

Lexical count of removed test declarations across the provided patches plus deleted validate file: **354**. Many tested old mechanics rather than native behavior; re-use their behavioral intent, not the legacy algorithm. Tests with removed security assertions or source/legality checks must be replaced or tracked as explicit blockers. The five removed tools, rather than a silent fallback, are replaced by native typed workflows.

## #177 additions and #178 delta

#177 preserves #174/#175 in history, #176 native driver/recovery/test blobs and README conflict; dispatcher rejects all five retired tool names and instructions distinguish native checks from certification. #178 corrects the transaction scope, marks post-states as observations, disables unsafe online restoration, guards native/raw mutations with durable receipts, and refuses uncertain replay. Live module/Foundry compatibility, role/ownership races, external modification and exact isolated recovery still require server evidence. No server access or production changes.
