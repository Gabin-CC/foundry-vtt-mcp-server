#!/usr/bin/env bash
# Daily backup of Foundry VTT worlds to a PRIVATE git repository.
#
# - copies each world's LevelDB databases to WORK_DIR (on disk, never /tmp),
#   checks that the copy is consistent (retries once), unpacks it to one JSON
#   file per document with @foundryvtt/foundryvtt-cli (unpack.mjs);
# - copies world.json and the other world files, plus DATA_PATHS (e.g. images);
# - never copies Config/ (licence key, admin password), music, modules, systems;
# - commits only when something changed and pushes over SSH with a deploy key,
#   after checking that the GitHub repository is NOT public.
#
# Configuration: environment variables (systemd EnvironmentFile), see backup.env.example.
# Runs as an unprivileged user that can read FOUNDRY_DATA (world-readable).
set -euo pipefail

main() {
  local FOUNDRY_DATA="${FOUNDRY_DATA:-/opt/foundry/data/Data}"
  local WORLDS="${WORLDS:-}"                       # empty = every world in Data/worlds
  local DATA_PATHS="${DATA_PATHS:-images}"         # relative to FOUNDRY_DATA, space separated
  local WORK_DIR="${WORK_DIR:-/var/lib/foundry-backup}"
  local TOOL_DIR="${TOOL_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
  local GIT_REMOTE="${GIT_REMOTE:?set GIT_REMOTE, e.g. git@github.com:OWNER/foundry-backup.git}"
  local GITHUB_REPO="${GITHUB_REPO:?set GITHUB_REPO, e.g. OWNER/foundry-backup}"
  local GIT_BRANCH="${GIT_BRANCH:-main}"
  local SSH_KEY="${SSH_KEY:-$WORK_DIR/.ssh/foundry-backup_ed25519}"
  local KNOWN_HOSTS="${KNOWN_HOSTS:-$WORK_DIR/.ssh/known_hosts}"
  local MAX_FILE_MB="${MAX_FILE_MB:-95}"
  local KEEP_PASSWORD_HASHES="${KEEP_PASSWORD_HASHES:-0}"
  local PUSH="${PUSH:-1}"                          # 0 = commit locally only (tests)

  local repo="$WORK_DIR/repo" copy="$WORK_DIR/copy"
  export TMPDIR="$WORK_DIR/tmp"                    # foundryvtt-cli writes to os.tmpdir()
  export GIT_SSH_COMMAND="ssh -i $SSH_KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$KNOWN_HOSTS -o BatchMode=yes"

  mkdir -p "$WORK_DIR" "$TMPDIR"
  exec 9>"$WORK_DIR/.lock"
  flock -n 9 || { log 4 "another backup is running"; return 0; }

  check_data_paths "$DATA_PATHS"
  if [[ -z "$WORLDS" ]]; then
    local w
    for w in "$FOUNDRY_DATA"/worlds/*/world.json; do
      if [[ -f "$w" ]]; then w="${w%/world.json}"; WORLDS+="${w##*/} "; fi
    done
  fi
  [[ "${WORLDS// }" ]] || die "no world found in $FOUNDRY_DATA/worlds"

  init_repo
  # Rebuild the tree from scratch each time; git only records real changes.
  find "$repo" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +

  local world
  for world in $WORLDS; do
    [[ "$world" =~ ^[A-Za-z0-9._-]+$ ]] || die "invalid world name: $world"
    backup_world "$world"
  done

  local p
  for p in $DATA_PATHS; do
    if [[ -e "$FOUNDRY_DATA/$p" ]]; then
      mkdir -p "$repo/Data/$(dirname "$p")"
      cp -R "$FOUNDRY_DATA/$p" "$repo/Data/$p"
    else
      log 4 "skip Data/$p: not found"
    fi
  done
  rm -rf "$copy" "${TMPDIR:?}"/*

  size_guard
  git -C "$repo" add -A
  if git -C "$repo" diff --cached --quiet; then
    log 6 "no change since the last backup"
  else
    git -C "$repo" commit -q -m "Sauvegarde $(date '+%Y-%m-%d %H:%M')" \
      -m "$(git -C "$repo" diff --cached --shortstat HEAD 2>/dev/null || echo 'premier instantané')"
    log 6 "committed $(git -C "$repo" rev-parse --short HEAD)"
  fi

  [[ "$PUSH" == 1 ]] || { log 5 "PUSH=0: not pushing"; return 0; }
  if [[ "$(git -C "$repo" rev-parse HEAD)" == "$(git -C "$repo" rev-parse -q --verify "origin/$GIT_BRANCH" || true)" ]]; then
    log 6 "remote already up to date"
    return 0
  fi
  assert_private_repo
  git -C "$repo" push -q origin "HEAD:refs/heads/$GIT_BRANCH"
  git -C "$repo" fetch -q origin "$GIT_BRANCH"
  log 6 "pushed to $GITHUB_REPO ($GIT_BRANCH)"
}

# journald reads "<N>" prefixes as syslog priorities.
log() { local p="$1"; shift; printf '<%s>%s\n' "$p" "$*"; }
die() { log 3 "ERROR: $*"; exit 1; }

check_data_paths() {
  local p
  for p in $1; do
    case "/$p/" in
      */../*|*/./*|//*) die "DATA_PATHS entry must be a plain relative path: $p" ;;
    esac
    case "${p%%/*}" in
      Config|music|modules|systems|worlds) die "DATA_PATHS must not include $p (forbidden in a git backup)" ;;
    esac
  done
}

init_repo() {
  if [[ ! -d "$repo/.git" ]]; then
    rm -rf "$repo"
    git init -q -b "$GIT_BRANCH" "$repo"
    git -C "$repo" remote add origin "$GIT_REMOTE"
    if [[ "$PUSH" == 1 ]]; then
      # 0 = branch exists (continue its history), 2 = empty repository, else = no access.
      local rc=0
      git -C "$repo" ls-remote --exit-code origin "refs/heads/$GIT_BRANCH" >/dev/null || rc=$?
      if [[ $rc == 0 ]]; then
        git -C "$repo" fetch -q origin "$GIT_BRANCH"
        git -C "$repo" reset -q --soft "origin/$GIT_BRANCH"
      elif [[ $rc != 2 ]]; then
        rm -rf "$repo"
        die "cannot read $GIT_REMOTE (deploy key, known_hosts?)"
      fi
    fi
  fi
  git -C "$repo" config user.name "${GIT_AUTHOR_NAME:-Foundry backup}"
  git -C "$repo" config user.email "${GIT_AUTHOR_EMAIL:-foundry-backup@localhost}"
  git -C "$repo" config core.quotePath false
  # Belt and braces: even if a path slipped through, never commit these.
  printf '%s\n' 'Config/' 'Data/music/' 'Data/modules/' 'Data/systems/' '*.ldb' 'LOCK' > "$repo/.git/info/exclude"
}

# Signature of the stable part of a LevelDB directory: CURRENT, the MANIFEST
# and the immutable .ldb tables. The .log (write-ahead log) is excluded: it is
# appended to continuously and LevelDB tolerates a truncated last record.
ldb_signature() {
  local d f
  for d in "$1"/data/* "$1"/packs/*; do
    [[ -f "$d/CURRENT" ]] || continue
    printf '%s %s\n' "$d" "$(cat "$d/CURRENT")"
    for f in "$d"/*.ldb "$d"/MANIFEST-*; do
      if [[ -f "$f" ]]; then printf '%s %s\n' "${f##*/}" "$(wc -c < "$f")"; fi
    done
  done
}

backup_world() {
  local world="$1" src="$FOUNDRY_DATA/worlds/$1" out="$repo/worlds/$1" attempt before after
  local -a opts=()
  if [[ "$KEEP_PASSWORD_HASHES" == 1 ]]; then opts+=(--keep-passwords); fi
  [[ -f "$src/world.json" ]] || die "world not found: $src"
  for attempt in 1 2; do
    rm -rf "$copy" "${TMPDIR:?}"/* "$out"
    mkdir -p "$copy" "$out"
    before="$(ldb_signature "$src")"
    cp -R "$src" "$copy/$world"
    after="$(ldb_signature "$src")"
    find "$copy/$world" -name LOCK -delete
    if [[ "$before" == "$after" ]] && node "$TOOL_DIR/unpack.mjs" "$copy/$world" "$out" ${opts[@]+"${opts[@]}"}; then
      # Everything else of the world (world.json, assets/, scenes/ thumbnails...).
      local entry
      for entry in "$copy/$world"/*; do
        case "${entry##*/}" in data|packs) continue ;; esac
        cp -R "$entry" "$out/"
      done
      log 6 "world $world unpacked (attempt $attempt)"
      return 0
    fi
    log 4 "world $world: copy changed during backup or unpack failed (attempt $attempt)"
    sleep 15
  done
  die "world $world: no consistent copy after 2 attempts"
}

size_guard() {
  local big
  big="$(find "$repo" -path "$repo/.git" -prune -o -type f -size +"${MAX_FILE_MB}"M -print)"
  [[ -z "$big" ]] || die "file(s) larger than ${MAX_FILE_MB} MB, refusing to commit: $big"
}

# Safest check without a token: an anonymous API call sees ONLY public repos.
# 404 = private (or missing: the push then fails); 200 = PUBLIC -> refuse;
# anything else (network, rate limit) -> refuse too (fail closed).
assert_private_repo() {
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 \
    -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$GITHUB_REPO" || true)"
  case "$code" in
    404) return 0 ;;
    200) die "$GITHUB_REPO is PUBLIC: refusing to push the world backup" ;;
    *) die "cannot verify that $GITHUB_REPO is private (HTTP $code): not pushing" ;;
  esac
}

main "$@"; exit $?
