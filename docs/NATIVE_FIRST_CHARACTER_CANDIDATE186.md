# Qualification of #186 — offline only, live NOT RUN

Pinned candidate b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7. #187 ecccb0fdfdf00d6cc3c2608df3b76b72af908634 contributes qualification-specific files and hooks, not its older rules/advancement/world implementations. No production or real data in CI. Workspace #188 remains a distinct gate: do not use offline preview as a reviewed catalogue.

## Namespace procedure (LXC operator)

Requires Node 22+ with the stable --permission flag (the real worker already uses it), Linux iproute2, root or CAP_NET_ADMIN in LXC, named netns support, separate dedicated non-root staging account, local Foundry installation, browser dependencies preinstalled, separate disposable data directory with exact test world already selected, no production secrets/data accessible by staging account. If ip netns add fails (common unprivileged LXC mount restrictions), stop; use a dedicated VM/LXC with appropriate namespace support, never host networking. Do not loosen a production container or disable worker/browser checks.

On LXC root, from the initial PID 1 network namespace and before entering staging, after preparing dependencies in advance. Use the existing staging account; no new capability, group membership, sudo access, filesystem read grant or child-process permission for that account or worker. The parent uses Debian iproute2 at /usr/sbin/ip and /usr/bin/ss. If these or the following mount prerequisites are unavailable, stop rather than weakening the checks.

Create a fresh, root-controlled kernel reference to the initial namespace. This is a fixed path, not a configurable path, textual inode, environment variable or model argument. Do not reuse a stale reference from an earlier run; if the directory exists, stop and follow the cleanup below after all former processes exit. Never create it from inside staging.

```sh
set -eu
test "$(id -u)" = 0
test "$(readlink /proc/self/ns/net)" = "$(readlink /proc/1/ns/net)"
test ! -e /run/foundry-character-qualification
test ! -L /run/foundry-character-qualification
install -d -o root -g root -m 0755 /run/foundry-character-qualification
install -o root -g root -m 0444 /dev/null /run/foundry-character-qualification/initial-netns
mount --bind /proc/1/ns/net /run/foundry-character-qualification/initial-netns
test "$(stat -Lc '%d:%i' /proc/1/ns/net)" = "$(stat -Lc '%d:%i' /run/foundry-character-qualification/initial-netns)"
findmnt -n -o FSTYPE,TARGET --mountpoint /run/foundry-character-qualification/initial-netns
```

The bind mount must be nsfs and must remain visible for the lifetime of the run. Its reference keeps the original namespace inode alive. Root must be trusted and must not change PID 1's network namespace or the mount during qualification. Now create the isolated namespace:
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
Require only the staging listener on TCP 30001, no 30000 and no other service, verify PID/data directory independently. In that last shell run both browser storage-state creation and the harness. The following non-mutating check must first pass, as the same unprivileged user, with the actual staging listener already running (not as root):
```sh
test "$(id -u)" != 0
# EACCES/EPERM on the next command is supported; other failures are not.
readlink /proc/1/ns/net || true
# Verify visibility of the protected nsfs mount (not just the filename).
grep ' /run/foundry-character-qualification/initial-netns ' /proc/self/mountinfo
env | grep -i proxy || true
# Remove all configured proxy variables from this shell and its descendants.
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy NODE_USE_ENV_PROXY
unset GLOBAL_AGENT_HTTP_PROXY GLOBAL_AGENT_HTTPS_PROXY npm_config_proxy npm_config_https_proxy
FOUNDRY_QUALIFICATION_NETWORK_LIVE_ORIGIN=http://127.0.0.1:30001 \
  node --test scripts/test-character-qualification-candidate.mjs
```
The optional live test forks a restricted Node child (no permission to read /proc or spawn commands) and has its parent observe the real child PID and namespace, then verifies rejection of inconsistent identity. It makes no Foundry request and changes no actor. The default offline test run skips this one case; Node 20 CI tests the equivalent experimental permission flag offline only, not the live worker. If any test fails or the mount is missing, do not launch the harness. Use a fresh checkout and repeat the original environment/consent checks. Chromium and the forked worker inherit namespace. MCP is in-process public dispatcher, not a separate HTTP server. No tunnel to host or production; use local headless browser (or isolated local display only), never remote debugging exposed externally. Use a separate staging GM storage state generated via the actual login inside namespace; keep private. Playwright CLI `codegen --save-storage "$HOME/staging-ui-state.local.json" http://127.0.0.1:30001/game` requires a local display, not headless; alternatively use operator-provided preexisting private state from the same staging world. Verify the exact distinct UI and MCP IDs in the manifest.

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

## Enforced namespace preflight (unprivileged worker)

The runner and trusted MCP parent read kernel observations: the fixed operator nsfs mount (root-owned, no group/other writable component, no symlink, actual nsfs network mount and matching inode); PID 1 directly when allowed; and their own /proc/self/ns/net. PID 1 EACCES or EPERM alone is accepted only with the verified root pin. Any other read failure, missing or wrong pin, inconsistent PID 1 observation or shared namespace fails closed.

Before every qualification IPC dispatch, including reads and initial boot, the parent obtains the PID from its actual connected ChildProcess and observes /proc/<pid>/ns/net, comparing both device and inode with its own; it checks both identities again after collecting kernel observations. It runs absolute iproute2/ss commands without inherited proxy or PATH overrides. Only an active lo, loopback addresses, local IPv4/IPv6 routes without gateway, staging TCP listeners (never port 30000), no UDP listeners and no configured proxy are allowed. The parent sends the evidence over its own fork IPC; the worker checks the receipt against its actual process.pid, the pinned policy and its own current proxy environment before boot and after boot before request execution. A successful response is rechecked by the parent; refusal before IPC is not-started and stops that worker; loss of proof after dispatch is not a successful qualification and mutation outcome stays uncertain. The runner also repeats network inspection before browser actions and public calls. No worker permission flags, environment grants, capabilities or startup fences are relaxed.

This is sampled kernel evidence, not an atomic namespace/network CAS or proof against a privileged administrator, compromised trusted parent, hostile same-UID process with unrestricted shell, or privileged changes between samples. The operator must independently verify staging listener PID, dataPath, absence of forwarding/proxy services, dedicated account and all existing world/role/socket/receipt guards. No claim is made about Unix-domain sockets, firewall or arbitrary code running with additional privileges. The namespace is not a filesystem sandbox or a server ACL. If Chromium or another dependency creates a UDP listener, refuse and investigate; do not waive the check. The checks are deliberately conservative.

After the harness, browser, worker and staging server have exited, root in the initial mount namespace can clean up:
```sh
ip netns pids foundry-qual186  # must be empty
ip netns del foundry-qual186
umount /run/foundry-character-qualification/initial-netns
rm /run/foundry-character-qualification/initial-netns
rmdir /run/foundry-character-qualification
```
If a mount cannot be created or seen from staging, or a child namespace cannot be observed by its same-UID parent, stop. Do not add CAP_SYS_PTRACE, CAP_SYS_ADMIN, relax proc restrictions or extend Node permission flags to make the harness work. Use a separately provisioned staging LXC/VM with the existing supported operator namespace setup if necessary.
