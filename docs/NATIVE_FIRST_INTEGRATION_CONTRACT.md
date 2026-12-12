# Native First — integration contract and acceptance gates

Integration baseline: `integration/native-first-recentered`, 5b1f62a5380e5a15fac0997d5b56320d59190025.
Coordinator: issue #207. Workstreams B–F: #208–#212. This is a review/acceptance contract, not evidence that a feature works in Foundry.

## ADR: native execution first, assurance at the correct boundary

Use the installed Foundry/D&D5e mechanisms with the requesting user's identity. Keep three independent questions explicit:

1. Can this user perform the requested operation on these documents now? Mandatory identity, visibility, ownership, permissions, world isolation, mutation boundaries and exact request scope.
2. Is the operation legal under the selected D&D 2024 policy? Enforce demonstrated rules and explicit choices; delegate mechanics to native APIs. Unknown required facts remain unknown, not permission to invent choices or assert compliance.
3. Is the source independently certified? This is a separate assurance level, not a substitute for authorization or native behavior.

The deployment administrator selects the policy. Keep certified as the existing default until the release is approved. A public tool, player, prompt, failed verification, missing catalogue, timeout or request parameter must not select a weaker policy. Ordinary native eligibility must never be reported as independent certification. Preserve all existing certified-mode negative tests. The four spell books XPHB, FRHoF, AU, EFA are mandatory in both modes; do not extend the restriction to non-spell Items. No legacy edition substitution, fabricated equivalence, or homebrew rule. Retain the independent Workspace review pipeline without requiring all 8135 installed Items to be certified before an ordinary operation. An explicit unresolved mandatory dependency may still block the specific operation.

## Route audit at the pinned baseline

| Route | Current gates and concrete follow-up | Owner |
|---|---|---|
| Actor sheet | src/native-actions.mjs nativeSheet/nativeSheetData -> nativeOperation -> actions.mjs readSheet. Runtime/identity are prerequisites; no need to certify the actor's entire inventory merely to read it. Check compliance output does not imply certification. | C/E |
| Character build | build.mjs source checks, steps, AdvancementManager, equipment, spellbook, native completion. Non-spell declaration mode exists in #206 but end-to-end execution not proven. | B/D |
| Existing class advancement | run.mjs exact embedded source and classProgressPreflight; rules-preflight.mjs checks multiclass prerequisites. Separate current source eligibility from absent historical choices, without making up ancestry. | B/D |
| Automatic/selected grants | advancement-driver.mjs checks grants before application and at completion. Preserve authorization for actual changed documents; avoid requiring proof of whole prepared document equivalence just to establish that a clone remained unchanged. | B/D/E |
| Starting equipment | starting-equipment.mjs source roots, nested contents, recheck at commit. Test native choices and resulting items, quantities/currency, ownership and unknown/ambiguous options. | B/D |
| Spell acquisition/preparation | spellbook.mjs requires nativeCatalogueRevision and reviewedSpellCandidate; rules-spells.mjs uses older declaration helper and native registry. Coordinate B/D before altering either path. | B/D |
| Owned Item use / Cast / preparation | actions.mjs checks checkRuntimeOwned, linked spell admission, then execution; source-policy.mjs compares owned spell mechanics. Preserve linked-source policy and permission checks, distinguish mutable native state from source provenance. | B/E |
| Native world actions | src/native-world.mjs has staging-only gate, worker observes completion, withActorSnapshot on actor writes. Real native parity and role-specific checks are required before broadening exposure; no fallback to raw mechanical mutations. | C/E |
| Model tool loop | Agent #59 paired synthetic contract. Verify actual gateway profile, decision loops, outcome classification and real free-model transcript. | F |

## Specific integration findings and assigned remedies

- B1: rules-admission.mjs spellBookDeclaration presently includes FRAiF while workspace-proof-preflight.mjs permits exactly four books. Do not copy the wider helper into ordinary spell eligibility. Make one consistent policy across native list selection, grant, import, use, Cast and owned spell paths. Test unknown, contradictory, excluded, legacy, permitted and duplicate sources. Native publisher redirect is not independently reviewed equivalence.
- B2: source-policy.mjs checkDeclaredNative currently relies on caller-visible native document/pack and declared metadata; it is not an authenticated fresh raw read. Define and test exact current document resolution, expected type and edition checks at the mutation boundary. Do not reintroduce triple native projection certification for ordinary mode. Existing checkRuntimeOwned checks ownership before an async resolve; recheck current ownership/identity after resolution and before dispatch. Coordinate E on race limits; do not claim atomicity.
- B3/C1: worker.mjs currently emits source_policy with hard-coded spell_policy:"certified" in native-declared mode. B owns policy semantics; C owns worker propagation and lifecycle. Agree on accurate server-generated response metadata, including mixed or unknown cases, before enabling declared spell selection. Bind configuration to worker lifecycle and refuse policy drift. F consumes it without equating eligibility to official certification.
- D1/E1: AdvancementSession.onPreComplete currently fingerprints every clone Item using nativeValueDigest, looks up cached exact source, and registers an asynchronous verifier before database writes. Unsupported native snapshot values can refuse before reaching the declaration policy. Separate operation-scoped change integrity from independent certification, but retain the asynchronous guard, permission/source recheck, and no success on unobserved completion. Never drop a problematic field merely to make hashes equal. Show unchanged/changed/automatic grants and refusal-before-write in tests. D owns hook and flow; E reviews integrity/transaction behavior.
- D2: rules-spells.mjs preparationContext currently refuses selective non-initial-build changes absent trusted acquisition/rest evidence. A native rest/level-up path or other demonstrated legal context is needed; no caller-supplied "I rested" assertion. Review alongside progression and native UI comparison. Distinguish legitimately inapplicable operations from implementation blockers.
- C2/E2: worker installs the qualification socket fence after boot, so zero writes in an operation does not prove zero boot writes. Audit boot under actual Babele and other loaded modules. Keep pre-dispatch vs dispatched-write outcomes distinct; failure of post-execution observation cannot become a safe retry. Compare parent nativeRequestMayWrite, worker completion classification, public dispatcher and agent result interpretation for every route. No qualification bypass for an unprivileged LXC.
- C3: existing nsfs trust refusal (owner appears as UID 65534 under the user namespace) remains a blocker. A compatible independently trusted environment or a reviewed security design with adversarial tests is needed; do not simply accept an overflow UID.
- E3: world actions are currently staging-gated, not generally released. Validate actual permissions and native result parity for each action individually; keep unsupported actions explicit, never substitute a raw approximation.
- F1: distinguish not_started (operation not dispatched or independently proven not written), uncertain (inspect and reconcile), decision_required (no invented selection), invalid_decision, preview, committed and error/partial. Retain operation receipt and identity bindings; no automated retry with a new operation ID. A boot error may still require investigating boot side effects.

## Interfaces and merge order

B owns source-policy and source declaration semantics; D owns advancement and spellbook orchestration. Changes to shared spellbook/rules-spells interfaces must be agreed before concurrent edits. C owns native runtime, worker, boot and qualification transport; E owns permissions, mutation integrity, world action adapters and transaction semantics. C and E jointly review changes to write classification. F owns the separate agent repository and consumes pinned MCP contracts. A owns integration, acceptance and release decisions.

Develop independently, open PRs against the common branch, record exact head and base, changed interface names, callers, tests and residual limitations. Integrate small coherent increments after reviewing the diff, exact-head CI and security invariants. Preserve ancestry. Re-run combined CI after integration; branch CI alone is insufficient. Pair the integrated MCP with the actual Agent candidate. Do not auto-merge into main. No independent agent changes shared production configuration or publishes private evidence. Keep Workspace review separately versioned.

## Real acceptance gates — minimal path before breadth

| Gate | Required evidence | Status at baseline |
|---|---|---|
| G0 — candidate | pinned integrated heads, exact CI, clean install, paired contract | baseline CI passed; integrated new contributions pending |
| G1 — runtime | authorized isolated staging, independent network/identity proof, actual Node26 restricted worker, Babele ready, boot write observation, resources and clean shutdown | BLOCKED at nsfs preflight; actual worker NOT RUN |
| G2 — read | actual permitted actor sheet and forbidden actor/source refused; no persistent operation writes | NOT RUN on this candidate |
| G3 — non-caster | exact installed 2024 sources; preview no writes; explicit decisions; actual level 1 commit then levels 2 and 3; native UI oracle on equivalent fixture, matching native mechanics | NOT RUN |
| G4 — spellcaster | same path with ordinary/native-declared spell policy; four books, exact registry, known exclusions, ambiguous choices, legitimate preparation, slots/pact/grimoire; certified negative tests | NOT RUN |
| G5 — world and security | real public-tool parity for supported actions, owner/non-owner and GM/player boundaries, fault injection, concurrency and uncertain receipt reconciliation | NOT RUN |
| G6 — model | real OpenCode/provider invocation, authorized free model, actual tool transcript, decision continuation, player confidentiality and no unsafe retry | NOT RUN |
| G7 — breadth | eight historical characters (recorded fidelity separate from legal reconstruction), thirteen classes x twenty levels, remaining action matrix, resource measurements, restore rehearsal | NOT RUN |

Use the detailed R/W/A/S/T/I/P matrix in NATIVE_FIRST_CANDIDATE_SERVER_RECIPE.md rather than inventing another engine or requiring a second exhaustive certification for G2–G3. The older matrix's mandatory reviewed-manifest rule for every spell remains correct for certified mode; add separate ordinary-mode cases only after B's implementation is reviewed. Preserve distinct statuses PASS, FAIL, BLOCKED, NOT RUN and label synthetic versus live evidence. Record exact pinned SHA, profile, versions, caller role, before/after state, UI oracle, operation receipts, timing and memory; keep private documents and secrets off GitHub.

## Release and rollback

Prepare separate reversible change sets for runtime, content correction, MCP, Agent; no production changes during this integration. The real acceptance gates above must be evaluated before main/release approval. Keep the prior deployed SHAs, backup integrity and restore rehearsal, deployment timer behavior and explicit owner approval in the final plan. No auto-restore of an uncertain online mutation. If a candidate cannot be qualified, report the exact blocker rather than claiming completion.

At baseline: #201–#206 are ancestors of the common branch; their CI is green. Agent #59 and Workspace #38 are independently versioned. No new B–F commit was published at the initial branch inspection. All subsequent contributions require fresh review.
