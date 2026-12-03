#!/usr/bin/env bash
# Automatic deployment of a git checkout served by a systemd unit
# (foundry-vtt-mcp-server and foundry-ai-agent use the same script).
#
#   foundry-deploy [--config FILE] [--dry-run] [--force]
#
# 1. refuse if tracked files were modified by hand (untracked files are ignored);
# 2. fetch origin/BRANCH; nothing to do when already up to date;
# 3. fast-forward only; `npm ci --omit=dev` if package.json/package-lock.json changed;
# 4. CHECK_CMD (default `npm test`), then restart SERVICE and health check;
# 5. on any failure: back to the previous commit (and its dependencies), restart,
#    remember the bad commit so the timer does not retry it every 5 minutes
#    (--force retries it).
#
# Runs as root (systemctl restart); git and npm run as the owner of the checkout.
# Configuration comes from the environment (systemd EnvironmentFile) or --config FILE:
#   REPO_DIR, SERVICE            required
#   BRANCH=main REMOTE=origin    branch to follow
#   CHECK_CMD="npm test"         quick checks before restarting ("" = none)
#   HEALTH=service|mcp           mcp = also probe the MCP HTTP endpoint
#   HEALTH_TIMEOUT=60            seconds to wait for a healthy service
#   HEALTH_SETTLE=20             seconds the service must stay up without restarting
#   MCP_URL                      default: http://HOST:PORT/mcp read from the unit
#   MCP_AUTH_FILE                optional curl config file (mode 600) with a line
#                                `user = "account:password"` for an authenticated initialize
#   STATE_DIR=/var/lib/foundry-deploy   CACHE_DIR=/var/cache/foundry-deploy
# Output goes to journald ("<N>" prefixes are syslog priorities).
set -euo pipefail

main() {
  local dry_run=0 force=0
  while (($#)); do
    case "$1" in
      --dry-run) dry_run=1 ;;
      --force) force=1 ;;
      --config)
        [[ -f "${2:-}" ]] || die "--config needs a file"
        set -a
        # shellcheck disable=SC1090
        . "$2"
        set +a
        shift ;;
      -h|--help) sed -n '2,27p' "${BASH_SOURCE[0]}"; return 0 ;;
      *) die "unknown option: $1" ;;
    esac
    shift
  done

  REPO_DIR="${REPO_DIR:?set REPO_DIR}"
  SERVICE="${SERVICE:?set SERVICE}"
  BRANCH="${BRANCH:-main}"
  REMOTE="${REMOTE:-origin}"
  CHECK_CMD="${CHECK_CMD-npm test}"
  HEALTH="${HEALTH:-service}"
  HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-60}"
  HEALTH_SETTLE="${HEALTH_SETTLE:-20}"
  STATE_DIR="${STATE_DIR:-/var/lib/foundry-deploy}"
  CACHE_DIR="${CACHE_DIR:-/var/cache/foundry-deploy}"

  [[ -d "$REPO_DIR/.git" ]] || die "$REPO_DIR is not a git checkout"
  OWNER="$(stat -c %U "$REPO_DIR/.git")"
  OWNER_HOME="$CACHE_DIR/$OWNER"
  install -d -m 755 "$STATE_DIR" "$CACHE_DIR"
  install -d -m 700 -o "$OWNER" "$OWNER_HOME"

  exec 9>"$STATE_DIR/$SERVICE.lock"
  flock -n 9 || { log 5 "another deployment of $SERVICE is running"; return 0; }

  local branch
  branch="$(as_owner git symbolic-ref --short -q HEAD || true)"
  [[ "$branch" == "$BRANCH" ]] || die "$REPO_DIR is on '${branch:-detached HEAD}', expected '$BRANCH'"

  local dirty
  dirty="$(as_owner git status --porcelain --untracked-files=no)"
  if [[ -n "$dirty" ]]; then
    die "$REPO_DIR has local modifications, refusing to deploy (commit them to the repository or 'git stash'):
$dirty"
  fi

  as_owner git fetch -q "$REMOTE" "$BRANCH"
  local prev target
  prev="$(as_owner git rev-parse HEAD)"
  target="$(as_owner git rev-parse "$REMOTE/$BRANCH")"
  if [[ "$prev" == "$target" ]]; then
    [[ "$dry_run" == 1 ]] && log 6 "$SERVICE: up to date (${prev:0:7})"
    return 0
  fi
  as_owner git merge-base --is-ancestor "$prev" "$target" \
    || die "local commits not on $REMOTE/$BRANCH (${prev:0:7}): fast-forward impossible"

  local failed_file="$STATE_DIR/$SERVICE.failed"
  if [[ "$force" == 0 && -f "$failed_file" && "$(cat "$failed_file")" == "$target" ]]; then
    log 4 "$SERVICE: ${target:0:7} already failed to deploy; waiting for a new commit (or run with --force)"
    return 0
  fi

  if [[ "${REQUIRE_CI:-0}" == 1 ]] && ! ci_approved "$target"; then
    log 4 "$SERVICE: waiting for successful push CI for ${target:0:7}; no checkout changed"
    return 0
  fi

  local deps=0
  if ! as_owner git diff --quiet "$prev" "$target" -- package.json package-lock.json \
     || [[ ! -d "$REPO_DIR/node_modules" ]]; then
    deps=1
  fi
  log 6 "$SERVICE: deploying ${prev:0:7} -> ${target:0:7} (dependencies: $([[ $deps == 1 ]] && echo yes || echo no))"
  as_owner git log --oneline "$prev..$target" | sed 's/^/  /'
  if [[ "$dry_run" == 1 ]]; then log 6 "dry run: nothing changed"; return 0; fi

  as_owner git merge -q --ff-only "$target"
  if deploy_steps "$deps"; then
    rm -f "$failed_file"
    log 5 "$SERVICE: deployed ${target:0:7}"
    return 0
  fi

  log 3 "$SERVICE: deployment of ${target:0:7} failed, rolling back to ${prev:0:7}"
  echo "$target" > "$failed_file"
  as_owner git reset -q --hard "$prev"
  if [[ "$deps" == 1 ]]; then as_owner npm ci --omit=dev --no-audit --no-fund || log 2 "npm ci failed during rollback"; fi
  systemctl restart "$SERVICE" || true
  if health_check; then
    log 4 "$SERVICE: rolled back to ${prev:0:7}, service healthy"
  else
    log 2 "$SERVICE: UNHEALTHY even after rollback to ${prev:0:7}: check 'journalctl -u $SERVICE'"
  fi
  return 1
}

log() { local p="$1"; shift; printf '<%s>%s\n' "$p" "$*"; }
die() { log 3 "ERROR: $*"; exit 1; }

as_owner() {
  (cd "$REPO_DIR" && runuser -u "$OWNER" -- env HOME="$OWNER_HOME" \
    npm_config_cache="$OWNER_HOME/npm" npm_config_update_notifier=false "$@")
}

ci_approved() {
  local target="$1"
  [[ "${CI_REPO:-}" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ && "${CI_WORKFLOW:-}" =~ ^[A-Za-z0-9_.-]+[.]ya?ml$ ]] || return 1
  [[ "$target" =~ ^[a-f0-9]{40}$ ]] || return 1
  curl -fsS --proto '=https' --max-time 15 \
    "https://api.github.com/repos/$CI_REPO/actions/workflows/$CI_WORKFLOW/runs?head_sha=$target&event=push&per_page=10" |
    node -e 'let s=""; process.stdin.on("data", c=>s+=c); process.stdin.on("end",()=>{
      try {
        const [sha, branch] = process.argv.slice(1);
        const runs=JSON.parse(s).workflow_runs.filter(r=>r.head_sha===sha && r.head_branch===branch && r.event==="push");
        const latest=runs.sort((a,b)=>b.id-a.id)[0];
        process.exitCode=latest?.status==="completed" && latest.conclusion==="success"?0:1;
      } catch { process.exitCode=1; }
    });' "$target" "$BRANCH"
}

deploy_steps() {
  local deps="$1"
  if [[ "$deps" == 1 ]]; then
    as_owner npm ci --omit=dev --no-audit --no-fund || { log 3 "npm ci failed"; return 1; }
  fi
  if [[ -n "$CHECK_CMD" ]]; then
    # shellcheck disable=SC2086 # CHECK_CMD is a command line, split on purpose
    as_owner timeout 600 $CHECK_CMD > "$STATE_DIR/$SERVICE.check.log" 2>&1 || {
      log 3 "checks failed ($CHECK_CMD), last lines:"
      tail -n 30 "$STATE_DIR/$SERVICE.check.log" | sed 's/^/  /'
      return 1
    }
    log 6 "checks passed ($CHECK_CMD)"
  fi
  systemctl restart "$SERVICE" || { log 3 "systemctl restart $SERVICE failed"; return 1; }
  health_check
}

unit_env() { # value of an Environment= variable of the unit (drop-ins included)
  systemctl show -p Environment --value "$SERVICE" | tr ' ' '\n' | sed -n "s/^$1=//p" | tail -n 1
}

mcp_probe() {
  local url="$1" body code
  [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "${url%/mcp}/mcp-health")" == 200 ]] || return 1
  body='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"foundry-deploy","version":"1"}}}'
  local -a auth=()
  if [[ -n "${MCP_AUTH_FILE:-}" ]]; then auth=(-K "$MCP_AUTH_FILE"); fi # keeps the password out of `ps`
  code="$(curl -s -o "$STATE_DIR/$SERVICE.probe" -w '%{http_code}' --max-time 20 ${auth[@]+"${auth[@]}"} \
    -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
    --data "$body" "$url")"
  if [[ -n "${MCP_AUTH_FILE:-}" ]]; then
    [[ "$code" == 200 ]] && grep -q '"serverInfo"' "$STATE_DIR/$SERVICE.probe" || return 1
    curl -fsS --max-time 20 "${auth[@]}" \
      -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
      --data '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"world_info","arguments":{}}}' "$url" |
      node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{
        const r=JSON.parse(s); if(r.error||r.result?.isError)throw Error();
        const t=JSON.parse(r.result.content.find(c=>c.type==="text").text);
        process.exitCode=typeof t.world?.id==="string"&&(!process.argv[1]||t.world.id===process.argv[1])?0:1;
      }catch{process.exitCode=1;}});' "${MCP_EXPECTED_WORLD:-}"
  else
    [[ "${REQUIRE_MCP_AUTH:-0}" != 1 && "$code" == 401 ]] # anonymous probe is explicitly optional
  fi
}

health_check() {
  local url="" deadline restarts
  if [[ "$HEALTH" == mcp ]]; then
    url="${MCP_URL:-}"
    if [[ -z "$url" ]]; then
      local host port
      host="$(unit_env HOST)"; port="$(unit_env PORT)"
      case "${host:-127.0.0.1}" in 0.0.0.0|::|"") host=127.0.0.1 ;; esac
      url="http://${host:-127.0.0.1}:${port:-8808}/mcp"
    fi
  fi
  deadline=$((SECONDS + HEALTH_TIMEOUT))
  until systemctl is-active -q "$SERVICE" && { [[ -z "$url" ]] || mcp_probe "$url"; }; do
    if ((SECONDS >= deadline)); then
      log 3 "$SERVICE not healthy after ${HEALTH_TIMEOUT}s${url:+ ($url)}"
      journalctl -u "$SERVICE" -n 20 --no-pager -o cat | sed 's/^/  /' || true
      return 1
    fi
    sleep 2
  done
  # It must also stay up: a crash loop (Restart=always) looks "active" between restarts.
  restarts="$(systemctl show -p NRestarts --value "$SERVICE")"
  sleep "$HEALTH_SETTLE"
  if ! systemctl is-active -q "$SERVICE" || [[ "$(systemctl show -p NRestarts --value "$SERVICE")" != "$restarts" ]]; then
    log 3 "$SERVICE restarted or stopped within ${HEALTH_SETTLE}s"
    journalctl -u "$SERVICE" -n 20 --no-pager -o cat | sed 's/^/  /' || true
    return 1
  fi
  log 6 "$SERVICE healthy${url:+ ($url)}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; exit $?; fi
