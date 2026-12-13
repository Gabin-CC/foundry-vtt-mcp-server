# Native First — native Color observation and remaining real-environment gates

Base: #204, 2c2fe484c3ff88571c103cede53aeaf7a1aeb0c1.

## Evidence obtained by the operator on 11 December 2026

A real qualification preflight ran against the isolated staging environment. It refused before forking because the kernel reports the bound nsfs initial-network-namespace inode owner as UID 65534. The container maps internal UID 0 to external UID 100000; the fixed directory chain is owned by root, mode 0755, and the inode mode is 0444. The operator recorded a matching PID 1 device and inode. This confirms the observed incompatibility, not a successful independent attestation by the actual non-root parent.

Preserve the strict root-owned pin contract. No blanket acceptance of overflow UID, no fabricated evidence, no changed permissions, no alternate unverified execution path. A separately authorized operator must choose and qualify a trusted environment satisfying the existing contract, or commission a reviewed trust design for an unprivileged user namespace. Test both positive and adversarial cases before using it. The preflight failed, zero workers were started, and no new projection or Babele readiness was measured.

The operator also examined the real installed Foundry 14.371 Color class under Node 26.14.0, offline: three samples were valid boxed numbers, with zero own properties; the native JSON conversion returned strings, and the current v2 plain-data encoder correctly refused their prototype. This is a type observation, not an actual restricted-worker projection.

## Candidate diagnostic extension

The existing private capture retains exact encoded snapshots of supported views even when another view fails. This detects drift in the observed subset rather than comparing just the failure category. No partial snapshot is an admission proof.

If the first unsupported path is an embedded ActiveEffect tint, the capture may report a separate native_color_rgb24 observation. It requires the already booted runtime's actual foundry.utils.Color constructor, exact prototype (not a subclass), Foundry 14.371 and D&D5e 6.1.0, no own properties, a genuine Number internal slot and an integer in the valid RGB24 range. No arbitrary valueOf or toJSON method, no accessor invocation, no coercion of other objects, no invented constructor. Unsupported values still block the v2 projection. Changes in observed numeric value or successful partial snapshots change the private diagnostic digest.

The separate Color observation is explicitly not a v2 value tag and cannot satisfy the admission manifest. Mechanical equivalence of prepared effects still requires independently reviewed actual restricted-worker evidence. Other non-plain types and hidden properties remain refused.

## Content discrepancy: Flaming Sphere

The operator compared one installed PHB 2024 spell with its exact Plutonium identity and observed different schools. The official Player's Handbook errata, page 275 (Flaming Sphere), specifies Evocation. The current D&D Beyond 2024 spell entry likewise specifies Evocation, while the older Basic Rules description still shows Conjuration at the time of research. The installed Conjuration value is therefore inconsistent with the current erratum.

Public references checked 11 December 2026:
- https://www.dndbeyond.com/sources/dnd/sae/players-handbook
- https://www.dndbeyond.com/spells/2618919-flaming-sphere
- https://www.dndbeyond.com/sources/dnd/br-2024/spell-descriptions

Do not change production or claim whole-spell equivalence. Record this as a source correction candidate, retain the previous raw digest, review exact native mechanics and regenerate private installation/qualification evidence after any separately authorized staging correction. The four-book scope remains spells only.

## Gates

- Actual #204 network preflight: FAIL, before fork.
- Real restricted-worker boot, capture, Babele readiness and zero boot writes: NOT RUN.
- Offline installed Color type evidence: observed; restricted-worker Color evidence not yet measured.
- Exact raw mismatch in the previously sampled class and species: unresolved, no admission.
- No content admission, no player qualification, no real-model calls or production deployment.
