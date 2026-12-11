# Native First — typed native projection evidence

Base: #202 d461bad5525520a25af274d76900363057ae4e12. Candidate only, no deployment.

## Observations

Retained private captures: six documents each for GM and player. The native source/serialized views have explicit undefined fields, including advancement defaults. Prepared spell views additionally reported a boxed Number at /effects/0/tint in two samples. Four spell samples per role failed the prior identity check; two other samples failed strict JSON encoding. These captures report types and paths, not all complete native values, so no equivalence can be inferred.

Installed D&D5e 6.1.0 sourcemap confirms ActivitiesField extends MappingField, initializes an ActivityCollection, and that collection's toObject(source) maps document toObject(source). A mapping-to-array representation is not automatically equivalent: require the same activity IDs, then review the complete difference. AppliedEffectField.initialize also installs nonenumerable getEffect/effect/relativeUUID properties. Foundry 14.371 defines Color extends Number and ColorField.initialize uses Color.from. The earlier capture of a boxed Number does not establish exact constructor identity, prototype or all values. Do not normalize these objects, functions or properties automatically.

Historical D&D5e sourceId audit: 172 extra Actor.Item links in the eight historical characters (166 feats, six spells) all resolve to the same embedded Item itself, not a compendium. These are not provenance. Existing 664 Plutonium exact candidates and their 650/14 edition split remain investigation-only.

## New format (opt-in)

The installed CLI/raw server SHA-256 contract and v1 projection remain unchanged. V2 manifest schema is native-mechanical-projection-v2. Each record replaces the three JSON view fields with:
- valueFormat: native-plain-values-v1
- snapshots: {source, serialized, prepared}, each a canonical tagged plain-data tree.

The encoder preserves explicit undefined, null, absence, finite numbers including negative zero, strings, booleans, dense arrays and plain/null-prototype objects. It refuses accessors, nonenumerable fields (except array length), symbols, nonfinite numbers, arbitrary prototypes, boxed Number/Color, functions, cycles, shared object references and malformed encodings. It describes data values, not writable/configurable descriptor semantics. It has depth/node limits. Unknown values never silently pass via JSON.stringify, structuredClone, toJSON or valueOf.

V2 retains exact Item type/ID and activity/effect ID membership, rejects a mapping key conflicting with an explicit activity ID, and hashes every difference including shape, order and missing-vs-undefined. It requires the same independent review/evidence binding and coverage as v1. The runtime compares the same format twice around authenticated raw reads. No implicit v1/v2 fallback. Raw evidence hashing is unchanged.

Operator-only capture, using the existing authenticated native client and approved isolated environment:
```js
import {captureNativeProjectionEvidence} from "./native-client/native-projection-proof.mjs";
// raw is the verified exact server Item, doc is the caller's native Item.
const candidate = captureNativeProjectionEvidence(raw, doc._source, doc.toObject(), doc.toObject(false));
```
Capture returns blocked with per-view first unsupported path or exact identity differences, or pending_independent_review with snapshots/differences. It never writes a review, authorizes a source, starts a server, or certifies mechanical equivalence. Store private results on the LXC. Before any operator manifest, independently verify raw/installation/role/profile and review each difference using the real native profile; do not copy this example as evidence. Color and special prepared properties remain blocked until their exact types/semantics have been observed and reviewed.

The clone guard fingerprints supported native data independently of admission and returns false explicitly for an unsupported snapshot inside the synchronous advancement hook. Owned spell mechanical equality uses the typed digest only when its admitted source uses v2; it still checks the entire native source shape and all existing acquisition exceptions. No new exception for activities, effects or flags.

## Tests and limitations

Run node --test scripts/test-operator-provenance.mjs, npm run check and MCP_LOCALE=en npm run check. Synthetic cases cover roundtrip, ambiguous values, malformed tags, unsupported types, version mixing, raw/native drift, review binding, identity changes, capture refusal, synchronous completion refusal and owned spell mechanics. Actual current restricted worker and v2 native capture in isolated Foundry remain NOT RUN. The earlier execution-tool refusal is not retried or circumvented. No real content admitted and no production changes.
