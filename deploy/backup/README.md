# Daily world backup to a private GitHub repository

`backup.sh` (systemd timer, every day at 04:30) saves the Foundry worlds as
**one JSON file per document**, so the history of the git repository shows what
changed (an actor, a journal page, a scene...) and any version can be rebuilt.

| Saved | Not saved |
|---|---|
| `Data/worlds/<world>/data/*` (actors, items, journal, scenes, chat, settings, users...) unpacked to JSON | `Config/` (licence key, admin password) — never, also made unreachable by the unit |
| `Data/worlds/<world>/packs/*` (world compendiums) unpacked to JSON | `Data/music` (3.6 GB) |
| `world.json` and the other world files (`assets/`, `scenes/` thumbnails) | `Data/modules`, `Data/systems` (reinstallable) |
| `DATA_PATHS` of `Data/` (default `images assets`) | user password hashes (removed, see Restore) |

How it works:

1. copies each world to `/var/lib/foundry-backup/copy` (on disk, never `/tmp`)
   while Foundry runs; the copy is accepted if `CURRENT`, the `MANIFEST` and the
   `.ldb` tables did not change during the copy and it opens cleanly, otherwise
   it retries once 15 s later, then gives up without committing;
2. unpacks every LevelDB with the official
   [`@foundryvtt/foundryvtt-cli`](https://github.com/foundryvtt/foundryvtt-cli)
   3.0.5 (same `classic-level` 3 as Foundry 14), `TMPDIR` on disk;
3. refuses to commit a file larger than `MAX_FILE_MB` (95 MB);
4. commits only if something changed, then pushes over SSH with a **deploy key
   restricted to this repository**;
5. before every push, asks the GitHub API **anonymously** for the repository:
   an anonymous call only sees public repositories, so `404` = private → push,
   `200` = **public → refuse**, anything else (network, rate limit) → refuse
   (fail closed). No token is stored on the server.

The chat log, whispers and journal entries are in the backup: keep the
repository private and limit its collaborators.

## One-time setup

### On GitHub (owner of the account)

1. Create an **empty private** repository, e.g. `Gabin-CC/foundry-backup`
   (no README, so the first push starts its history).
2. After step 3 below: repository → Settings → Deploy keys → *Add deploy key*,
   title `foundry-backup@foundry`, paste the public key printed by the server,
   tick **Allow write access**. This key can only access this repository.

### On the Foundry server (as root)

```bash
# 1. Dedicated unprivileged user (can read Data/, cannot write it).
useradd --system --create-home --home-dir /var/lib/foundry-backup \
  --shell /usr/sbin/nologin foundry-backup
#    If a parent of Data/ is not traversable (e.g. /opt/foundry is 700), grant
#    traversal only to this user, without opening it to others:
apt-get install -y acl && setfacl -m u:foundry-backup:x /opt/foundry

# 2. Tool: an installed copy (root-owned) of deploy/backup with its dependencies.
install -d -m 755 /opt/foundry-backup
install -m 755 /opt/foundry-vtt-mcp-server/deploy/backup/backup.sh /opt/foundry-backup/
install -m 644 /opt/foundry-vtt-mcp-server/deploy/backup/{unpack.mjs,restore.mjs,restore-policy.mjs,package.json,package-lock.json} /opt/foundry-backup/
(cd /opt/foundry-backup && npm ci --omit=dev --no-audit --no-fund)

# 3. Deploy key and GitHub host key.
install -d -m 700 -o foundry-backup -g foundry-backup /var/lib/foundry-backup/.ssh
runuser -u foundry-backup -- ssh-keygen -t ed25519 -N '' -C 'foundry-backup@foundry (deploy key)' \
  -f /var/lib/foundry-backup/.ssh/foundry-backup_ed25519
ssh-keyscan -t ed25519 github.com > /var/lib/foundry-backup/.ssh/known_hosts
ssh-keygen -lf /var/lib/foundry-backup/.ssh/known_hosts
#    must show SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU (GitHub's published key)
chown foundry-backup: /var/lib/foundry-backup/.ssh/known_hosts
cat /var/lib/foundry-backup/.ssh/foundry-backup_ed25519.pub   # -> GitHub deploy key (write access)

# 4. Configuration (edit GITHUB_REPO and GIT_REMOTE).
install -d -m 755 /etc/foundry-backup
install -m 644 /opt/foundry-vtt-mcp-server/deploy/backup/backup.env.example /etc/foundry-backup/backup.env
sed -i 's#OWNER/foundry-backup#Gabin-CC/foundry-backup#' /etc/foundry-backup/backup.env

# 5. Check access (after adding the deploy key), first run, then the timer.
runuser -u foundry-backup -- env GIT_SSH_COMMAND='ssh -i /var/lib/foundry-backup/.ssh/foundry-backup_ed25519 -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/var/lib/foundry-backup/.ssh/known_hosts' \
  git ls-remote git@github.com:Gabin-CC/foundry-backup.git && echo "access OK"
install -m 644 /opt/foundry-vtt-mcp-server/deploy/backup/foundry-backup.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl start foundry-backup.service      # first run: ~130 MB to push
journalctl -u foundry-backup -n 40 --no-pager
systemctl enable --now foundry-backup.timer
```

To update the tool after a change of `deploy/backup/`, repeat step 2.

## Restore a world

The backup holds JSON; `restore.mjs` packs it back into LevelDB with the same
CLI. **Foundry must be stopped** (LevelDB is locked by the running server).
The backup has no password hashes: `--passwords-from` takes them from the world
being replaced (matched by user id). Missing passwords or salts block promotion
by default, as does a missing users database or absent GM account.

```bash
WORLD=vecna
REV=HEAD          # or a commit from: runuser -u foundry-backup -- git -C /var/lib/foundry-backup/repo log --oneline
DATA=/opt/foundry/data/Data/worlds
OLD="$DATA/$WORLD.before-restore-$(date +%F-%H%M)"
SRC=/var/lib/foundry-backup/restore-$(date +%F-%H%M)
# 1. Extract that version of the backup (if the server was lost: clone the
#    repository on any machine with access and copy worlds/<world> over).
install -d -o foundry-backup "$SRC"
runuser -u foundry-backup -- sh -c "git -C /var/lib/foundry-backup/repo archive $REV worlds/$WORLD Data | tar -x -C $SRC"
# 2. Stop Foundry and keep the current world aside.
systemctl stop foundry
mv "$DATA/$WORLD" "$OLD"
# 3. Rebuild the world, then give it back to the foundry user.
node /opt/foundry-backup/restore.mjs "$SRC/worlds/$WORLD" "$DATA/$WORLD" --passwords-from "$OLD"
chown -R foundry:foundry "$DATA/$WORLD"
# 4. Images, only if they were lost: cp -R "$SRC/Data/images/." /opt/foundry/data/Data/images/ && chown -R foundry: /opt/foundry/data/Data/images
systemctl start foundry
# 5. Once checked in Foundry: rm -rf "$SRC" (and later "$OLD").
```

Known, harmless differences after a round trip (tested on a copy of the real
world, 35,684 LevelDB entries): the CLI adds an empty `templates: []` to scenes
and `cards: []` to cards in a hand/deck; Foundry ignores these unknown fields.
Every other entry is identical.

## Configuration

`/etc/foundry-backup/backup.env` (see `backup.env.example`): worlds, `DATA_PATHS`,
repository, key path, `MAX_FILE_MB`, `KEEP_PASSWORD_HASHES` (default `0`).
`PUSH=0` commits locally without pushing (tests).

### Safe restoration gate

Restoration compiles into a sibling temporary directory and promotes it only after successful compilation and password checks. Missing credentials fail closed. For an isolated, network-disconnected recovery only, `--offline-allow-passwordless` explicitly permits promotion; configure passwords before serving the world. The old world must remain stopped and retained until a smoke test succeeds.

### Non-production recovery test

CI exercises the real LevelDB unpack/restore round trip using only synthetic
users and an actor, including credential removal, recovery, failed promotion
and the explicit offline exception. Run locally with `cd deploy/backup && npm ci && node --test test-roundtrip.mjs`.
This does not certify the current production backup. For a real recovery drill,
use a separate offline environment, an exported backup revision, a copied
password database if available, and a fresh destination outside live Data/.
Verify document counts, embedded data, module versions and boot/login before
considering an actual recovery. Never replace the live world for a drill.
