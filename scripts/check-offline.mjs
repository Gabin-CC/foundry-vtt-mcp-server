// Keep the offline allowlist explicit. No live Foundry probe or write harness can be auto-discovered.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

function node(...args) {
  const run = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}

for (const dir of ["src", "native-client", "rules-index", "scripts"]) {
  for (const file of readdirSync(dir, {recursive:true}).sort()) {
    if (file.endsWith(".mjs")) node("--check", join(dir,file));
  }
}
node("scripts/check-tools.mjs");

const offline = [
  "scripts/test-tool-dispatch.mjs",
  "scripts/test-chat-incremental.mjs",
  "scripts/test-oauth.mjs",
  "scripts/test-server-http.mjs",
  "scripts/test-security.mjs",
  "scripts/test-item-integrity.mjs",
  "scripts/test-snapshot-order.mjs",
  "scripts/test-dice-editions.mjs",
  "scripts/test-english-metadata.mjs",
  "scripts/test-gm-i18n.mjs",
  "scripts/test-response-aliases.mjs",
  "scripts/test-integration-gates.mjs",
  "scripts/test-campaign-findings.mjs",
  "scripts/test-i18n-remaining.mjs",
  "scripts/test-rules-mcp.mjs",
  "scripts/test-rules-editions.mjs",
  "scripts/test-rules-glossary.mjs",
  "scripts/test-rules-json-sources.mjs",
  "scripts/test-rules-index-build.mjs",
  "scripts/test-world-rate-limit.mjs",
  "scripts/test-book-sources.mjs",
  "scripts/test-native-advancement.mjs",
  "scripts/test-target-visibility.mjs",
  "scripts/test-native-resolution.mjs",
  "scripts/test-native-recovery.mjs",
  "scripts/test-native-actions.mjs",
  "scripts/test-native-queue.mjs",
  "scripts/test-native-audit.mjs",
  "scripts/test-character-writes.mjs",
];
node("--test", ...offline);
// Isolate global catalogue checks and the native worker from the parallel batch.
node("--test", "scripts/test-candidate-profiles.mjs");
node("--test", "scripts/test-native-runtime.mjs");
