# Automatic deployment

`deploy.sh` keeps a server checkout in sync with `main`. A systemd timer runs it
every 5 minutes, so **merging a pull request into `main` deploys it**.

What one run does (logs in journald: `journalctl -u foundry-deploy@foundry-mcp`):

1. refuses to deploy if tracked files of the checkout were modified by hand
   (untracked/ignored files such as `node_modules/`, `data/`, `.env` are fine);
   fix it by committing the change to the repository, or `git stash`;
2. `git fetch origin main`; nothing to do when already up to date;
3. fast-forward only (local commits = refusal);
4. `npm ci --omit=dev` when `package.json` or `package-lock.json` changed;
5. `npm test` (about 5 s, 130 MB of RAM), restart of the service, health check:
   service active, `GET /mcp-health` = 200 and an unauthenticated
   `POST /mcp initialize` = 401 (the MCP handler answers), then still up
   without restart 20 s later;
6. on failure: back to the previous commit (and its dependencies), restart,
   and that commit is remembered in `/var/lib/foundry-deploy/<service>.failed`
   so the timer does not retry it every 5 minutes. A new commit on `main`
   (or `foundry-deploy --force`) tries again.

The same `deploy.sh` and `foundry-deploy@.service/.timer` files are used by
[foundry-ai-agent](https://github.com/Gabin-CC/foundry-ai-agent) (instance
`foundry-agent`). Root runs an installed copy (`/usr/local/sbin/foundry-deploy`),
never the file from the checkout: a merge cannot change what root executes.
`git` and `npm` run as the owner of the checkout (`foundrymcp`).

## Install (as root on the Foundry server)

```bash
cd /opt/foundry-vtt-mcp-server
git status --short --untracked-files=no   # must print nothing
rm -rf .npm                               # stray npm cache (HOME of foundrymcp is the checkout)

install -m 755 deploy/deploy.sh /usr/local/sbin/foundry-deploy
install -m 644 deploy/foundry-deploy@.service deploy/foundry-deploy@.timer /etc/systemd/system/
install -d -m 755 /etc/foundry-deploy
install -m 644 deploy/foundry-mcp.deploy.env /etc/foundry-deploy/foundry-mcp.env
systemctl daemon-reload

# Dry run, then a real run (no-op when already up to date), then the timer.
foundry-deploy --config /etc/foundry-deploy/foundry-mcp.env --dry-run
systemctl start foundry-deploy@foundry-mcp.service
journalctl -u foundry-deploy@foundry-mcp -n 20 --no-pager
systemctl enable --now foundry-deploy@foundry-mcp.timer
systemctl list-timers 'foundry-deploy@*'
```

Update the installed script after a change of `deploy/deploy.sh`:
`install -m 755 deploy/deploy.sh /usr/local/sbin/foundry-deploy`.

## Day to day

- Pause automatic deployment: `systemctl stop foundry-deploy@foundry-mcp.timer`.
- Deploy now: `systemctl start foundry-deploy@foundry-mcp.service`.
- Retry a commit that failed: `foundry-deploy --config /etc/foundry-deploy/foundry-mcp.env --force`.
- Manual rollback: revert the commit on GitHub (PR "Revert"), the timer deploys the revert.
- Never patch files in `/opt/foundry-vtt-mcp-server`: the deployment stops until
  the change is committed upstream or stashed.

See also [backup/README.md](backup/README.md) for the daily world backup.

### CI and authenticated health gate

Update the installed root-owned deploy script and `/etc/foundry-deploy/*.env` together. Set `REQUIRE_CI=1`, `CI_REPO` and `CI_WORKFLOW` as in the example to require a successful push workflow for the exact candidate SHA. Pending, failed or unavailable CI leaves the checkout unchanged; `--force` does not bypass this gate. Public GitHub API access is required. With an MCP authentication file the probe now performs a read-only `world_info` tool call; `REQUIRE_MCP_AUTH=1` refuses anonymous-only probes and `MCP_EXPECTED_WORLD` optionally checks world identity. A successful agent liveness check still does not certify dialogue functionality.

### Persistent rules corpus

The shipped `foundry-mcp.service` uses `RULES_DIR=/var/lib/foundry-mcp/rules`.
For a new installation, provision this directory for the service user and
install the index, sidecar and access policy following
[the rules-index instructions](../rules-index/README.md).
The deployment timer must never regenerate or delete this data.

For an existing installation, inspect the effective configuration with
`systemctl cat foundry-mcp`. Keep existing host-specific drop-ins; explicit
`RULES_INDEX_PATH`, `RULES_ACCESS_FILE` and `RULES_EDITIONS_FILE` settings take
precedence over the derived defaults. Do not copy an old unit over a customized
service. If the existing corpus is elsewhere, back it up and deliberately
migrate it or preserve its location with a drop-in before changing the unit.
A repository update does not install a changed systemd template automatically.

Before restarting, verify that the effective service user can read
`rules-index.json`, `search-v1.json` and `access.json` in the configured
location. After `systemctl daemon-reload` and restart, check the rules tools
with both GM and player identities (including a denied GM-only source).
An HTTP liveness check alone does not establish rules availability.
