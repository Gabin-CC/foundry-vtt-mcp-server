# Native First — private restricted-worker projection diagnostic

Base #203 d44e2f0fc76ac4bf7549ca121ab6e5faa449620c. Not a public MCP tool, release or source review.

The previous real staging launch was refused by the execution-tool security control. This contribution does not start a server, create namespaces, change service permissions or bypass that control. Only use the operator's separately approved isolated staging environment.

## Operator contract

Run scripts/capture-native-projection.mjs with one new output filename in an existing private (0700) directory, as the operator account, inside the already approved isolated network namespace. Supply a JSON object with connection and request on stdin from the operator's private authenticated session workflow; never put the session in argv, logs, git or chat. No password collection or authentication fallback is implemented.

Connection must contain exact url, session, userId, role (4), worldId, coreVersion (14.371), modules, observeCompletion (true), and the existing qualification policy. The policy must pass the existing world/title/fixture checks and independently pinned kernel namespace checks. The request has kind projection_capture, one exact typed compendium Item uuid, contentDigest, exportKey and exportEffectKeys derived from the verified installed export. This is diagnostic selection, not approval of the source. It is not a request accepted by any public MCP dispatcher. The parent starts the same restricted fork, independently attests its actual PID before and after each IPC, and stops it after the observation. It does not expose a server or accept other operation kinds in capture mode.

The worker binds the capture to the selected UUID, caller, world, session and module profile. It performs an authenticated raw read, checks the installed export digest, resolves the exact caller-visible native document, captures the three views, reads raw again and repeats the capture. Raw or observable native drift refuses. A blocked report proves only stable diagnostic observations, not the contents of omitted unsupported values. Profile/permission drift refuses. The existing qualification socket fence is scoped to no writes during the capture; the native completion observer separately forbids database writes and checks observed promises. Output is bounded to 4 MiB and saved without overwriting an existing file, with 0600 permissions. It never writes a catalogue or independent review.

Scope limitation: the current fence installs after boot, as in #201. Zero observed database writes covers the capture operation only; startup side effects must still be independently monitored in staging. The existing qualification policy is GM-only; actual player projection parity remains unqualified. A separate design is required for a strictly read-only player qualification mode, not a role override. The report remains private and cannot be treated as a v2 review manifest. The complex native Color, nonenumerable methods and other unsupported types remain blocked until reviewed with actual evidence.

## Tests

Synthetic tests cover exact selection, nonqualification refusal, wrong role, mutation request, invalid export descriptor, two raw reads, native drift, missing exact document, unsupported typed view and raw mismatch. The actual restricted fork rejects capture boot without the existing qualification policy before contacting a server. Real staged capture remains NOT RUN; no real source admitted or production deployment.
