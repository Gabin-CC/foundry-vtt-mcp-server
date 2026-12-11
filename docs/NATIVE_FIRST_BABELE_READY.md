# Native First — Babele readiness and outstanding projection proof

Base: MCP #201, cec5b96ade65012ca221e40e2d4e30dc902c66ba. Staging candidate only.

## Actual observations, previous installed profile

The retained private Node 26 probe captured six documents per role (four spell books, a class and a species). Native client ready was observed in 22,585 ms (GM), 22,881 ms (player). Four spells matched the restored raw CLI storage keys on each role; two other documents did not. All six had stable second raw reads on each role. All twelve projection attempts refused: four activity/effect identity failures and two non-JSON native snapshot failures per role. Capture also recorded undefined fields, boxed Number values in two prepared spell views, non-cloneable spell views, and detached rejections. These are previous direct-client observations, not proof of the current restricted worker. Do not extrapolate to other documents.

The prior preview observer captured two backend Setting updates, rejected both and observed no created actor. The recorded stack leads to Babele TranslationSources.shareTranslationFiles and shareGlobalMappingFiles, called by applyRuntimeTranslationsToFoundry. Installed Babele 2.9.1 registers the two lists as world-scoped settings. Its asynchronous ready hook requests shareSources:true and emits babele.ready only after the native initialization callback succeeds. Foundry's own ready notification is not Babele readiness.

## Candidate correction

For the reviewed installed Babele 2.9.1 facade and actual loaded entrypoint, set the existing native shareSources option false within the headless client, retain the native translation application and wait for the real Babele ready notification. No fake setting acknowledgement, role change, alternative engine, skipped translations, or permission expansion. A version or facade mismatch, failed native application, absent readiness, or modified adapter refuses admission. The adapter identity is included in the projection profile fingerprint; previous fingerprints must not qualify this new profile. No general assertion that every boot hook or unrelated module is read-only. Independent live observation is still required.

The new adapter is exercised with synthetic native-facade hooks and a separate loopback HTTP fixture using the actual restricted fork. They do not execute the installed Babele package, actual Foundry scripts or campaign. Node 26 actual staging validation must show core ready, native Babele ready, zero world-setting writes and no detached errors, then actor sheet and a read-only build refusal or preview with zero writes. Failure remains blocked; do not broaden the adapter to other world settings.

## Remaining projection evidence

Retain exact native activity/effect identity and canonical JSON admission checks. Do not treat JSON.stringify (which drops undefined properties), structuredClone failure, a matching raw digest, or native defaults as mechanical equivalence. A separate, lossless versioned representation for actual native non-JSON values may be necessary, but must be designed from full private snapshots and exact native type/identity observations. Unknown types, clone failures, unexpected effects, missing activities and unresolved raw differences remain refused. No new content admissions are claimed here.

The operator's previous real-isolated launch was refused by the execution-tool security control. This continuation does not retry or circumvent that launch. The actual live boot, independent projection review and production cutover remain separate gates.
