# Workspace #34 runtime proof consumer — child of #186

Producer [workspace #34](https://github.com/Gabin-CC/foundryvtt-dnd5e-fr-workspace/pull/34), snapshot 4c062af384ba9d1ae08842ad108662b69a3d9d6d. Parent #186 b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7. Keep this PR draft until live qualification. No actual private installation, book review, or Foundry runtime supplied in this PR.

## Separate operator contract (private server configuration)

Set FOUNDRY_NATIVE_CATALOGUE_PATH to the private operator JSON, never to the workspace offline preview. Legacy version 1 (metadata only), extracted previews and offline wrappers are rejected directly. The workspace converter remains non-authorizing. Its schemaVersion:1 reviewed179 projection is consumed as evidence only, not rewritten into a v1 catalogue. Canonical book codes XPHB, FRHoF, AU, EFA apply to spells only, not other Items. FRAiF is not silently FRHoF.

Operator document shape (schematic; all paths and hashes must come from real local evidence, no example is an authorization):

```json
{
  "schema": "native-catalogue-operator-v1",
  "world_id": "exact-isolated-world-id",
  "captureRef": "exact-capture-reference",
  "revision": "64-lowercase-hex-from-producer",
  "files": {
    "projection": {"file":"offline/reviewed-179.json","sha256":"actual-sha256"},
    "report": {"file":"offline/report.json","sha256":"actual-sha256"},
    "installation": {"file":"installation.json","sha256":"actual-sha256"},
    "reviews": {"file":"reviews.json","sha256":"actual-sha256"},
    "audit": {"file":"audit.json","sha256":"actual-sha256"}
  },
  "coverage": {
    "sources": {"status":"pending"},
    "grants": {"status":"pending"},
    "equipment": {"status":"pending"},
    "spells": {"status":"pending"},
    "imports": {"status":"pending"}
  }
}
```

All artifacts stay inside the operator file's directory (including resolved symlinks); each is nonempty, bounded, and not group/world writable. Use a private 0700 directory and umask 077. No artifact body or filesystem path is sent to the worker or committed. Use sha256sum on the actual files. Installation/review evidence paths are relative to their manifests; other paths are relative to the operator file. The loader recomputes artifact and installed pack bytes, producer revision over canonical installation/entries/decisions, raw per-Item digest, independent review fields and all referenced evidence files. It checks exact audit/installed identity, split roots and components, explicit correction relationship, original official review, single replacement and original digest. Pending/refused decisions and split relationships remain in the internal catalogue.

A completed domain requires an independently reviewed coverage artifact:
```json
{
  "status":"reviewed_complete",
  "evidence":{"file":"coverage/sources.json","sha256":"actual-sha256"}
}
```
The referenced file has schema native-domain-coverage-v1, domain, world_id, captureRef, revision, reviewer, reviewRef, uuids (exact approved UUIDs), unresolved (every pending/refused UUID in the producer report), inventory (one record for every report decision, with uuid, disposition admit/outside_scope/excluded_policy, and a reason). Policy exclusion must have a matching producer policy reason; never mark an unresolved in-scope source outside_scope merely to achieve completeness. The scope and reason are operator-reviewed, not inferred from counts. Pending domains allow no admissions. Spell items need spell coverage even when used under grants/imports; spell list identifiers without a verified accessible option remain explicitly incomplete. Independent evidence and coverage attestations are trusted operator inputs; hash verification proves integrity, not the truth of a review or completeness of a source list. Do not invent coverage, book or review evidence.

## Canonical raw Item projection

Producer digest unchanged: SHA-256 UTF-8 JSON.stringify(canonical(raw export)), keys recursively sorted, arrays kept in order, all fields included. The only proposed bridge for CLI storage metadata is an exact root _key equal to !items!<exact _id>. Loader validates the original exported value; worker reconstructs it from the exact native Item _id when absent, or requires exact equality when present. If export has no _key, the native raw must also have none. No removal of nested keys, _stats, flags, effects, advancements, activities, descriptions or default values. Any remaining discrepancy is a refusal, not a normalization. This exact key format is a hypothesis pending operator's real snapshot and native document comparison; alternative CLI formats and migration differences are NOT authorized. Verify the raw projection independently on the isolated world before release.

## Runtime paths / test matrix

Parent verifies all private bytes on every native request, passes only checked entries, coverage and decision references. Worker binds world, Foundry/system version, user ID and role; every admission checks current pack and Item OBSERVER permission and live _source digest. Domain scopes are independently checked. No metadata-only v1 admission, alias matching or same-ID fallback. Corrections require the original full live native document in cache; absence or mismatch refuses. No guarantee that the current live Foundry client has been refreshed against an external concurrent human mutation; use isolated staging and retain transaction receipts.

| Path | Runtime enforcement | Qualification |
|---|---|---|
| build_actor source | build.mjs source(), fresh(), class step, re-read before Actor.create | synthetic + CI; live pending |
| advancement entry / existing multiclass | run.mjs exact source/owned, rules-preflight.mjs exact existing class source, re-read before manager | synthetic + CI; live pending |
| ItemChoice, ItemGrant, ASI feat, Subclass | advancement-driver.mjs explicit validation, automatic application value recheck, completion hook | synthetic component tests; live pending |
| automatic grants | completion hook: every new/changed embedded source, full native cached Item, grant/source domain, spell policy; refuse index-only | live automatic hook parity pending |
| starting equipment | plan source and selected physical Items, native nested transforms, row-count guard, re-read sources and origin before embedded write / wealth update | synthetic nested/unchecked-child tests; live pending |
| learned spell | spellbook.mjs native registry candidate/full document and each creation batch | synthetic source and coverage tests; live pending |
| owned spell / preparation | checkRuntimeOwned, source digest, exact spell mechanical comparison, re-read before each preparation batch | synthetic changed activity test; live pending |
| use_item / owned spells & items | actions.mjs exact source, caller and ownership, recheck before use/card/order; unreviewed sources refuse | synthetic component tests; live pending |
| Cast cached / uncached | linked exact spell source, owned/cache mechanics, cachedFor exact relative activity UUID, recheck before native use and choice callback | strict refusal on unexplained native transformations; actual cache parity pending |
| edit_actor / spell preparation | recheck owned target and source before update | live pending |
| add_from_compendium / give_loot | document-imports.mjs exact Item + import domain, nested container/Cast references, re-read before native write; existing staged allowlist only supplemental | synthetic import delegation; live pending |
| scroll | exact source spell, both imports and spells coverage, re-read before final create | synthetic factory delegation; live pending |
| world Actor import | refused before write: workspace proof covers Item only | deliberately unsupported |
| raw document CRUD, read-only audit, generic world operations | no claim of catalogue admission; existing public character-write, staging and role gates remain | outside this proof contract; not certified |

Owned spell comparison preserves raw system mechanics/effects/flags, apart from explicitly handled native class acquisition/preparation and lineage fields. Method/sourceItem changes require the native actor class's spellcasting method; prepared state must be a native enumerated state. Unknown cached transformation, effect IDs or other source differences fail closed. This is not a character legality certificate, proof of historical acquisition, or a full native coverage certificate.

## Tests and isolated operator acceptance

Run:
```sh
npm ci --ignore-scripts
node --test scripts/test-operator-provenance.mjs scripts/test-native-completion.mjs scripts/test-native-resolution.mjs scripts/test-native-world-actions.mjs
npm run check
MCP_LOCALE=en npm run check
```
Only synthetic fixtures in the repository. The test creates temporary actual artifact files, verifies byte hashes, canonical _key projection, changed activity/effect/flag/unknown field, missing/tampered proof, pack and document permissions, session role, pending/missing coverage, split rejection and unchecked nested equipment. No live PASS is inferred. Operator must use real isolated exports and independently reviewed pieces, confirm projection equivalence with native _source, then test positive/negative requests under each actual role and compare native state/receipts. Retain the existing #186 world, transaction, snapshot, uncertain-result gates. No merge to main, no campaign writes or release authorization.
