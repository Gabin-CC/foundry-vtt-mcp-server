# Runtime raw / native projection — child of #188

Base: b8e643322eb16e512c9fed5b4595f3b21fc86aae.
Operator observations (not a synthetic test result): Foundry 14.371/dnd5e 6.1.0; 540 spell raw responses match CLI except root Item keys and 320 embedded effect keys. All 2,530 effect keys across 29 packs use !items.effects!<parent-id>.<effect-id>. Only 13/540 Item.toObject() serializations match CLI even after root restoration. No raw installation or private documents committed.

## Two independent evidence layers

- CLI export digest stays unchanged. The loader derives root and per-effect storage descriptors from the verified exported document. Restore only missing keys at those positions, exact parent and effect identities; duplicate, missing, unexpected keys or other fields are not normalized. Folder records are not Item evidence.
- A full exact-ID get over the already-authenticated native worker socket is required, with caller, pack, response and permissions checked. No GM fallback, cached _source as server raw, index-only read, or generic key stripping. Two reads bracket native projection verification; a mismatch refuses. The documented v14 response envelope (action/type/userId/operation/result) is required; confirm it on real LXC with both roles.
- Native source, toObject() and toObject(false) are separately captured, including all JSON fields. A native projection must preserve activity and effect identities. Differences from raw (after removing only proven storage metadata for this separate comparison) are exact JSON pointers plus before/after hashes. Every difference must have an explicit operator-reviewed reason and the reviewer must attest mechanical equivalence in the qualified environment. No blanket exception for defaults, activities, midi fields, flags, effects or advancements. If dropped midi parameters matter in the actual active worker module profile, do not approve the record.
- Operator qualification is independent of the offline workspace projection, bound to world, capture, producer revision, Foundry/system versions, actual loaded/skipped scripts and active module IDs/versions. This is a profile fingerprint, not a package-code attestation. Missing qualification denies use, even for an unchanged CLI digest. Only hashes and reviewed references reach the worker.

Add an optional files.nativeProjection {file,sha256} to the private operator JSON. Its absence is non-admitting. The referenced private JSON shape:
```json
{
 "schema":"native-mechanical-projection-v1",
 "world_id":"exact staging world",
 "captureRef":"same installation capture",
 "revision":"same producer revision",
 "foundryVersion":"14.371",
 "systemVersion":"6.1.0",
 "profileDigest":"actual nativeProfileDigest(runtime,boot)",
 "evidenceFiles":[{"ref":"independent-review","file":"native-review.json","sha256":"actual byte SHA-256"}],
 "entries":[{
   "uuid":"exact Item UUID",
   "contentDigest":"verified CLI Item digest",
   "source":{},
   "serialized":{},
   "prepared":{},
   "reviewer":"actual reviewer",
   "reviewRef":"independent-review",
   "reviewDigest":"actual review evidence SHA-256",
   "mechanicalEquivalenceReviewed":true,
   "reviewedDifferences":[{"view":"serialized","path":"/system/example","before":null,"after":"actual value digest","reason":"actual independent justification"}]
 }]
}
```
Example values are placeholders, not an admissible manifest. Capture with the same actual worker boot profile, not a browser with different modules. In a private staging harness using the existing authenticated bootFoundryClient:
```js
import {nativeProfileDigest,readServerItem,nativeProjection} from "./native-client/native-projection-proof.mjs";
const runtime=boot.game;
const raw=await readServerItem(runtime,runtime.user,uuid);
const doc=await fromUuid(uuid);
const source=structuredClone(doc._source),serialized=doc.toObject(),prepared=doc.toObject(false);
const report=nativeProjection(raw,source,serialized,prepared);
const profileDigest=nativeProfileDigest(runtime,boot);
// Compare raw to the verified CLI export using liveItemProjection first.
// Review every report.differences row; never auto-fill reasons or equivalence.
// Keep raw, native snapshots and review files privately on the LXC.
```

## Use boundaries and concurrency

All async admission call sites of #188 now await both checks (build, class progress, explicit and automatic choice validation, equipment/container callbacks, learned spells, owned and cached spell source checks, item/scroll imports). Completion hooks are synchronous: preview answers wait for proof; commit registers a scoped async pre-write guard on the native backend create/update/delete/modifyDocumentBatch methods, preserving native write methods and existing completion observer. No guard or no full cached document -> refuse. Guard checks clone fingerprints and caller/source proof before each observed write; failures prevent that native call, previous writes may already have occurred. A native completion result without the boundary observed is an error requiring inspection. No retry or rollback is added.

These reads and guards detect observed drift; they are not compare-and-swap or a server lock. A human or module can change state between the last check and the write. A prior write cannot be undone safely just because a later verification fails. Keep #186 uncertainty/transaction protections and isolated staging. The actual native backend coverage, lifecycle ordering, prepared actor-specific values and module equivalence remain live qualification requirements; no release authorization. In particular #188's owned-spell acquisition state exceptions and nonspell embedded source/identifier checks are not a full certificate of arbitrary actor-specific mechanics.

## Synthetic checks and acceptance

Run:
```sh
npm ci --ignore-scripts
node --test scripts/test-operator-provenance.mjs scripts/test-native-completion.mjs scripts/test-native-resolution.mjs scripts/test-native-world-actions.mjs
npm run check
MCP_LOCALE=en npm run check
```
Use both actual player and GM sessions; test hidden pack, permission loss, reconnect, role change, stale cache, changed raw effect/activity/midi field, unexplained default, missing native projection, changed prepared object, and an external modification during the completion guard. Confirm the full actual response envelope and the capture's profile; do not approve a projection based on count or automatic native serialization alone. No production calls, campaign writes, private content or fabricated live PASS.
