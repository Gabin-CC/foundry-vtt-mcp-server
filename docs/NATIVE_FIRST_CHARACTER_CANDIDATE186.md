# Qualification of #186 — offline only, live NOT RUN

Pinned candidate b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7. #187 ecccb0fdfdf00d6cc3c2608df3b76b72af908634 contributes qualification-specific files and hooks, not its older rules/advancement/world implementations. No production or real data in CI. Workspace #188 remains a distinct gate: do not use offline preview as a reviewed catalogue.

## Namespace procedure (LXC operator)

Requires Linux iproute2, root or CAP_NET_ADMIN in LXC, named netns support, separate dedicated non-root staging account, local Foundry installation, browser dependencies preinstalled, separate disposable data directory with exact test world already selected, no production secrets/data accessible by staging account. If ip netns add fails (common unprivileged LXC mount restrictions), stop; use a dedicated VM/LXC with appropriate namespace support, never host networking. Do not loosen a production container or disable worker/browser checks.

On LXC root, after preparing dependencies in advance:
```sh
export NS=foundry-qual186
ip netns add "$NS"
ip -n "$NS" link set lo up
ip -n "$NS" -br link
ip -n "$NS" route show table all
ip netns exec "$NS" readlink /proc/self/ns/net
readlink /proc/1/ns/net
```
Only lo, no veth, no NAT, no proxy, no default route; distinct namespace inode. In terminal A, launch the actual staging server with locally installed Node, correct entrypoint and disposable dataPath:
```sh
ip netns exec "$NS" runuser -u "$STAGING_USER" -- node "$FOUNDRY_MAIN" --dataPath="$STAGING_DATA" --port=30001
```
Set the three variables to verified absolute paths/account before use; configure staging options beforehand and verify actual selected world and version. Never reuse production dataPath or configuration. In terminal B (root):
```sh
NS=foundry-qual186
ip netns exec "$NS" ss -lntp
ip netns exec "$NS" curl --noproxy '*' -fsS http://127.0.0.1:30001/ >/dev/null
ip netns exec "$NS" runuser -u "$STAGING_USER" -- bash --noprofile --norc
```
Require only the staging listener on TCP 30001, no 30000 and no other service, verify PID/data directory independently. In that last shell run both browser storage-state creation and the harness. Chromium and the forked worker inherit namespace. MCP is in-process public dispatcher, not a separate HTTP server. No tunnel to host or production; use local headless browser (or isolated local display only), never remote debugging exposed externally. Use a separate staging GM storage state generated via the actual login inside namespace; keep private. Playwright CLI `codegen --save-storage "$HOME/staging-ui-state.local.json" http://127.0.0.1:30001/game` requires a local display, not headless; alternatively use operator-provided preexisting private state from the same staging world. Verify the exact distinct UI and MCP IDs in the manifest.

Follow NATIVE_FIRST_CHARACTER_STREAM.md for env, private manifest, npm ci/check performed before network isolation, and launch command:
```sh
umask 077
npm run test:characters:prepare -- "$HOME/character-plan.local.json" "$HOME/character-stream.local.json"
npm run test:characters:stream -- --manifest "$HOME/character-stream.local.json" --evidence "$HOME/character-evidence-new"
```
Set candidate_sha to b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7, checkout_sha to git rev-parse HEAD of this PR, exact reviewed catalogue revision; all previous consent/world/role/receipt and isolation guards remain mandatory. No retries, no resume, no cleanup after an uncertain mutation; preserve all receipts and actors.

## Macros and explicit decisions

scripts/character-qualification-macros.json contains operator-parameterized DOM action templates for Foundry 14.371/dnd5e 6.1.0; selectors are NOT observed on real installation. Copy templates into plan.macros, fill each call.with using actual captured selectors and values. Native dialog opening, drag source, choose option, confirm and finish are distinct; wait_hidden does not establish async completion. Capture real UI selectors and socket envelope from LXC before claiming usability. No raw JS mutation, automatic choice or fabricated oracle. Class/background starting equipment must be explicitly present in build choices (equipment:class, equipment:background); mode equipment with selections keyed by real entry ID, or fixed wealth with no selections. This is native #181 acquisition, not an equivalent give_loot list. Native dnd5e 6.1.0 does not supply a complete starting-equipment acquisition dialog; reference side must independently perform the documented UI acquisition/currency choices and capture them, or block. Supplemental give_loot is exact-source quantity one through #180 domain import, operation inventory, never raw inventory write. Bundled unsupported cases remain blocked. #186's completion observer intentionally flags item creation and recoveries; may stop at first level, even on acknowledged-looking result. No waiver.

## Partial qualification

Set manifest.selected_paths to an ordered nonempty subset of canonical keys, e.g. ["fighter"]; supply only those complete class paths (20 levels each) or selected historical paths. Full template unchanged (268). Every unselected row is NOT_RUN/outside_selected_scope; exit zero means selected scope all PASS only, summary PARTIAL_SCOPE_PASS is not FULL_PASS. Any missing comparison/receipt, uncertain mutation or failed UI stops all further writes even across classes; remaining selected rows NOT_RUN. Distinct fresh run_id/evidence directory per independent attempt, never retry uncertain fixture. No runtime claims from synthetic tests.

## Enforced namespace preflight
The runner now checks actual kernel link list (including unaddressed interfaces), both IPv4/IPv6 route tables, TCP listeners and proxy environment using iproute2 and ss before login. Only an active lo and local routes to lo, staging TCP port alone, distinct network namespace from PID 1 and no proxy configuration are permitted. It records the preflight evidence in the private journal; the worker independently checks its namespace inode before boot and each request. Set/unset proxy variables before starting the private shell; no proxy is required. The listener process and disposable dataPath still require operator verification. The namespace is not a filesystem sandbox or a server ACL.
