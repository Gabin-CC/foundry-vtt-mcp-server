# Offline character origin inventory (D, diagnostic only)

The archive is inaccessible to the current unprivileged SSH account. No real origin counts or mechanical conclusions are claimed. This script allows the authorized operator to examine existing typed exports without a Foundry login, without starting staging, and without sending campaign data to GitHub.

Use the exact workspace typed export schema (foundry-item-pack-export-v1). Create an operator-private manifest with mode 0600. The pack descriptors contain the real paths and SHA-256 digests of the exported bytes; do not generate hypothetical source rows. Example schema with empty pack inventory (not runnable until filled from actual exports):

```json
{"format":"native-character-origin-audit-input-v1","packs":[]}
```

Each packs entry has pack, path (absolute or relative to manifest), sha256. Run from the reviewed checkout:

```sh
node scripts/audit-character-origins.mjs --manifest /private/origin-input.json --output /private/origin-report.json
```

Output must be a new file, mode 0600. stdout contains only aggregate counters; exact UUIDs and dependency references are confined to the private report. Keep both files out of the repository. No installer files or rules text are copied into the report.

Interpretation:
- Raw advancement count/types, absent/empty/limited/malformed/unknown: observed export data, not live prepared models. Exact raw ItemGrant and ItemChoice references and linked equipment targets are examined independently. ModifyItem local effects are observed; external effect references need separate evidence.
- A target not found in the supplied export is not proof of absence from the actual installation. The narrowly known PHB equipment24 candidate is only an offline observation, never admission or a live redirect claim.
- Plutonium metadata and correction declarations are flags for review only. They never establish dependency or mechanical equivalence. Actual importer dependency requires the exact installed importer implementation and a native/UI comparison. Actual incomplete mechanics require an independent expected-content/native comparison. A verified correction requires the existing workspace/operator lineage and proof contract.
- No book allowlist on origins; this is not B's spell policy or workspace certification converter. No automatic selection of same-name/identifier alternatives, no code mutation. A can use aggregate counters and retain precise gaps privately to choose real synthetic Fighter fixture sources for G3. All real runtime tests remain NOT RUN.

The script is tested with synthetic typed exports, malformed identity, duplicate packs, wrong hash, private non-overwriting output, and independent missing alternatives. It is not a replacement for the existing converter or A's actual archive audit.

## Indexed advancement storage follow-up

Operator aggregate from the actual 29 exports: 360 origin documents, of which 219 contain indexed objects (1,097 advancements), 106 are empty, and 35 use arrays (381 advancements). The initial audit recognized arrays only; that is a limitation of the earlier report, not a deficiency of the installed content. This patch observes arrays, empty objects, contiguous numeric index objects and ID-keyed objects, with exact key/document identity checks. Mixed/sparse indexes and key/ID mismatches are separately reported; no missing IDs are manufactured. The raw shape and count remain separate from the actual native model. Operator must rerun the hash-verified audit on the archive; no actual new counts claimed from this patch.
