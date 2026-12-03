#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/deploy.sh"
CI_REPO=Gabin-CC/example CI_WORKFLOW=check.yml BRANCH=main
target=0123456789012345678901234567890123456789
curl() { printf '%s' "$fixture"; }
fixture='{"workflow_runs":[{"id":1,"head_sha":"0123456789012345678901234567890123456789","head_branch":"main","event":"push","status":"completed","conclusion":"success"}]}'
ci_approved "$target"
fixture='{"workflow_runs":[{"id":2,"head_sha":"0123456789012345678901234567890123456789","head_branch":"main","event":"push","status":"in_progress","conclusion":null}]}'
if ci_approved "$target"; then exit 1; fi
fixture='{"workflow_runs":[]}'
if ci_approved "$target"; then exit 1; fi
fixture='invalid'
if ci_approved "$target"; then exit 1; fi
