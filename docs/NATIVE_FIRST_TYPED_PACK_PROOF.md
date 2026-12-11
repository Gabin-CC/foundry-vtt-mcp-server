# Typed installation evidence — MCP child of #190 / workspace #37

Pinned MCP base: 42b1f077e7a852894aeb7f8967603300a13ee66e.
Producer: Gabin-CC/foundryvtt-dnd5e-fr-workspace@08e974fb30ca15aa09c4c02f82ffb161d1c5d5d2.

## Contract

The private installation receipt must identify the exact pack (namespace.pack), complete:true,
installationRef, file, sha256 and independently observed itemCount, folderCount, extractedCount.
The file must be a foundry-item-pack-export-v1 envelope for the same pack and documentName Item.
Only documents with exact !items!<16-character ID> matching _id, nonempty type and object system
are Items. Folder keys must be exact !folders!<16-character ID>. Duplicates within either
namespace, unknown keys, mismatched identities and legacy arrays refuse the whole operator
catalogue; no filtering or partial admission. The same ID in the two different namespaces
is legal and a Folder never contributes an Item UUID. Empty and folder-only packs are valid
inventories but do not by themselves establish any admissible source. All three safe-integer
counts are independently recomputed and must agree with the envelope, receipt and each
verified entry's evidence (exportSchema plus all three counts). Each pack's exact bytes must
match the SHA-256 receipt and entry packDigest. A pretty-print or newline change changes
the byte digest. The per-Item canonical JSON digest still includes the root key and embedded
effects/activities; the #190 native proof remains separate and unchanged.

This is an operator attestation, not proof that the capture or independent counts are truthful.
An internally consistent, falsely attested subset cannot be detected from offline files alone.
The offline producer report remains blocked from runtime admission. Independent coverage,
native projection and caller permissions are still required.

## Limits

| Input | Existing limit, retained |
|---|---:|
| operator JSON | 2,000,000 bytes |
| audit JSON | 128,000,000 bytes |
| each typed pack JSON | 128,000,000 bytes |
| each other referenced artifact | 128,000,000 bytes |
| verified catalogue entries | 10,000 |

Audit contains both inventory and provenance metadata, plus findings; pack export contains
full Items and folder keys. The reported 8,135 Items and 213 folders over 29 packs do not
measure byte sizes or bound the combined audit/decision/projection size. No real capture
sizes were supplied; measure actual files on the LXC before deciding whether to increase
limits. Do not split a complete pack into apparently complete partial receipts. The caps
are per file, not aggregate memory limits. The loader still retains parsed inventories in
memory; the sequential manifest reads reduce simultaneous byte buffers, and bounded reads
now refuse growth/shrinkage between stat and read. Oversized files refuse before allocation.
No automatic increase or silent truncation.

Private preflight (prints sizes and base names locally, not content):
```sh
wc -c /private/audit.json /private/installation.json /private/reviews.json /private/catalogue-run-001/*.json
# Add the actual full typed pack paths from the receipt, for example:
wc -c /private/packs/*.json
```

## Tests

`node --test scripts/test-operator-provenance.mjs` includes the synthetic golden file
`scripts/fixtures/workspace-37-typed-contract.json`. Its envelope and offline outputs were
computed by executing the exact pinned workspace classifier and bridge core on fictional
Items and local synthetic evidence references; the JSON strings preserve artifact bytes.
No workspace source code, installed export, book text or private world document is included.
The fixture includes a mixed pack, an empty pack, identical Item/Folder IDs in separate
namespaces, a pending unreviewed Item and producer-generated count/digest refusal reports.
The consumer also refuses rehashed/rebound malformed evidence (including independent count
and entry-proof mismatches) and oversized audit/pack files.

For an independent replay through the actual workspace converter CLI (not needed for normal
CI and no cross-repository token required in CI), use a local clean checkout at the pinned
SHA and run:
```sh
WORKSPACE_37_CHECKOUT=/path/to/pinned-workspace node --test scripts/test-operator-provenance.mjs
npm run check
MCP_LOCALE=en npm run check
```
The optional replay compares the exact report and reviewed-179 output bytes for success
and producer refusal cases; expected CLI exit 3 means offline only. CI consumes the
producer-generated fixtures, not a separately invented projection.

No production, server capture, live runtime qualification, merge or deployment.
