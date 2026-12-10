# Native First — rules stream handover

Draft Agent 2 increment, target integration/native-first-p7 only. No merge/deployment. The branch is intentionally not ready for release. See NATIVE_FIRST_RULES_COMPLIANCE.md and NATIVE_FIRST_RULES_TEST_MATRIX.md.

## Agent 1 integration
- run.mjs has two small hooks into rules-preflight.mjs; merge carefully with Agent 4. No dispatcher/worker/schema changes. Predicate module lives under native-client because #178 worker allows only its own directory plus installed modules.
- Verify invalid_decision is recognized as non-mutating when returned before manager construction. Do not infer native atomicity or prevent browser writes with MCP lock. Validate within transaction using requesting session, not a privileged global catalogue lookup. Keep preflight and commit evidence consistent; human concurrent edits still need explicit risk handling.
- validate_actor adds compliance; legacy native status remains for compatibility. Decide versioned public contract together. The internal sheet action accepts a compliance flag from nativeValidate only, reads actual evidence under OBSERVER, and returns redacted unknowns for inaccessible sources. Coordinate this additive internal action with Agent 3; test owner, observer and permission changes on staging. No raw private evidence in player responses.

## Agent 4 complex advancements
- Reuse predicates only from the actual native clone/step, before applying choices and again before commit. Native driver already validates option/count, ASI caps and native feat prerequisites, but pool options bypass assertPrerequisites in one branch. Check that pool membership cannot bypass prerequisites and canonical source restrictions.
- FeatData.validatePrerequisites returns Map; supplement reviewed official ability/category/repeatability predicates with actual acquisition level and clone state. Do not treat final score as historic proof.
- For grants compare canonical mandatory config and actual embedded IDs, source UUID and advancementOrigin. Determine source defect vs incomplete advancement vs missing evidence. Do not create features here.
- Record explicit history provenance per choice; name/trait matching and heuristic feat ordering are INFERRED, not RECORDED. HP mode is a new decision. Distinguish legal reconstruction from exact history.
- Spell selection use native registry and slot model, exact grant lineage and class source. Rest/level-up change restrictions require trusted event evidence; native max alone is insufficient.

## Agent 6 content
- Provide reviewed canonical UUID/type/edition/book/alias mappings and correction lineage (exact replaces UUID, reviewed version, reviewed rule coverage). Self-declared source.rules or sourceId is insufficient; no name-only or same-ID fallback.
- Confirm class.primaryAbility.value/all for all 12 classes and 2024 Artificer. Published Artificer primary ability INT is verified; exact source and secondary grants need staging/book verification.
- Verify canonical native feature advancement graphs, category/repeatability and official ability predicates for feats. Report missing Human/background/subclass grants and imported spell coverage. Campaign spell book IDs in prototype are normalized contract placeholders; map actual source codes, do not expand spell allowlist to all item types.
- No generator or pack changes made by Agent 2.

## Agents 3 and 5
- Agent 3: imports must preserve exact identity and provenance; do not make a generic raw import a way around legal or permission checks. Native equipment penalties and activity/rest eligibility need real tests.
- Agent 5: interpret compliance.status, diagnostic codes, blocking, evidence and corrective action. passed_native_checks is not legal certification. Do not turn NON_VERIFIABLE into CONFORME, retry refused/uncertain operations, or invent missing choices. USER_SELECTED is valid new input, never proof of old choice. Ask for explicit MJ decision when context requires it.

## Outstanding
The first increment wires declared multiclass/level cap, exact source lookup on advancement and independent read-only audit including actual native source/record consistency. A reviewed official catalogue, acquisition-time feat checks, full advancement coverage, spell and rest event evidence, and explicit history provenance in choices_from still require wiring. The register lists 121 literal call sites in the two deleted audits; exhaustive review of other legacy guards and all official-rule checks remains open. Native server staging, actual permissions, all 8 historical reconstructions and Artificer remain unverified. AGENTS.md at the MCP baseline returned 404; CONTRIBUTING.md applies. The environment could not resolve github.com for git clone; commits were written through the authorized GitHub connector. No Foundry/SSH access. No proprietary content copied.


## Second increment update

See [current implementation, test matrix, catalogue and integration gates](NATIVE_FIRST_RULES_SECOND_INCREMENT.md) and [additional legacy guard review](NATIVE_FIRST_RULES_GUARDS.md). These supplement and supersede outdated first-increment implementation status; no live-server certification is implied.
