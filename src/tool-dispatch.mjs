import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { GM_ROLE, handleGm } from "./gm.mjs";
import { message } from "./i18n.mjs";
import { responseAliases } from "./response-aliases.mjs";
import { render } from "./paging.mjs";
import { serverInstructions } from "./instructions.mjs";
import { refreshUnits } from "./dnd5e.mjs";
import { restrictedSession } from "./access.mjs";
import { TOOLS } from "./tool-definitions.mjs";
import { OUT,out,pageOwner,rulesOnlyTool,sharedRulesOnly } from "./tool-context.mjs";
import { SERVER_VERSION } from "./server-version.mjs";
import { DEFAULT_TOOL_PROFILE, parseToolProfile, toolVisible } from "./tool-profiles.mjs";
import { assertCharacterWriteBoundary } from "./character-write-boundary.mjs";
import { bridgeReplyOnly, assertBridgeReplyBoundary } from "./chat-privacy.mjs";
import { parseMetricsInterval, startToolUsageMetrics, observeToolCall } from "./tool-usage-metrics.mjs";
import { runRules } from "./tools/rules.mjs";
import { runDocuments } from "./tools/documents.mjs";
import { runWorldActions } from "./tools/world-actions.mjs";
import { runCharacterBuild } from "./tools/character-build.mjs";
import { runCombat } from "./tools/combat.mjs";
import { runCompendium } from "./tools/compendium.mjs";
import { runWorldMisc } from "./tools/world-misc.mjs";
import { runCharacterProgress } from "./tools/character-progress.mjs";
import { runAdvancement } from "./tools/advancement.mjs";
import { assertNativeEnabled } from "./native-advancement.mjs";
import {STAGING_WORLD_TOOL,stagingWorldEnabled,dispatchNativeWorld} from "./native-world.mjs";
import {selectsNativePublicWorld,planNativePublicWorld} from "./native-world-routing.mjs";
import { withWorldTransaction, transactionSnapshots, markTransactionUncertain, bindOperation } from "./world-transaction.mjs";
const handlers = new Map([
  ["rules_list_sources", runRules],
  ["rules_search", runRules],
  ["rules_read_page", runRules],
  ["world_info", runDocuments],
  ["list_documents", runDocuments],
  ["next_page", runDocuments],
  ["get_document", runDocuments],
  ["create_documents", runDocuments],
  ["update_documents", runDocuments],
  ["delete_documents", runDocuments],
  ["apply_damage", runWorldActions],
  ["roll_table", runWorldActions],
  ["cards", runWorldActions],
  ["audit_translation", runWorldActions],
  ["search_text", runWorldActions],
  ["find_references", runWorldActions],
  ["snapshots", runWorldActions],
  ["actor_sheet", runCharacterBuild],
  ["validate_actor", runCharacterBuild],
  ["complete_actor", runCharacterBuild],
  ["compare_actors", runCharacterBuild],
  ["build_actor", runCharacterBuild],
  ["roll", runCombat],
  ["check", runCombat],
  ["use_item", runCombat],
  ["rest", runCombat],
  ["list_packs", runCompendium],
  ["search_compendium", runCompendium],
  ["get_compendium_entry", runCompendium],
  ["localize_actor", runCompendium],
  ["add_from_compendium", runCompendium],
  ["give_loot", runWorldMisc],
  ["upload_file", runWorldMisc],
  ["send_chat", runWorldMisc],
  ["edit_actor", runCharacterProgress],
  ["progress_actor", runCharacterProgress],
  ["advance", runAdvancement],
]);
// Character and game-action tools run only on the native engine (headless Foundry client running dnd5e): without
// it they fail explicitly, before any snapshot or Foundry write.
export const NATIVE_TOOLS = Object.freeze(new Set(["advance", "progress_actor", "build_actor", "complete_actor", "actor_sheet",
  "validate_actor", "compare_actors", "edit_actor", "roll", "check", "rest", "use_item", "apply_damage"]));
const RETIRED_TOOLS = new Set(["multiclass_actor", "rebuild_actor", "advancement_blueprint", "migration_blueprint_2024", "diagnose_2024_sources"]);
export const HANDLED_TOOL_NAMES = Object.freeze([...handlers.keys()]);
const metricsInterval = parseMetricsInterval(process.env.MCP_TOOL_METRICS_INTERVAL_SECONDS);
const metrics = process.env.NO_LISTEN === "1" ? null : startToolUsageMetrics(TOOLS.map(t=>t.name), metricsInterval);

export function makeServer(fs, rulesAudience, profile = process.env.MCP_TOOL_PROFILE ? DEFAULT_TOOL_PROFILE : "focused", {bridgeReplies=false} = {}) {
  const replyOnly=bridgeReplyOnly(fs,bridgeReplies);
  parseToolProfile(profile);
  const server = new Server({ name: "foundry-vtt", version: SERVER_VERSION },
    { capabilities: { tools: {} }, instructions: serverInstructions() });
  server.setRequestHandler(ListToolsRequestSchema, async () => { await assertCurrentRole(fs); return { tools: [...TOOLS.filter(t => toolVisible(t, fs, rulesAudience, profile) && (!replyOnly || t.name !== "send_chat")), ...(!replyOnly && !sharedRulesOnly(fs,rulesAudience) && stagingWorldEnabled(fs)?[STAGING_WORLD_TOOL]:[])].map(({ gm, ...t }) => rulesOnlyTool(t.name) ? t : ({ ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, operation_id: { type:"string", minLength:8, maxLength:128, description:"Optional stable operation ID; use a new ID for a new authorized mutation, never retry uncertain execution." } } } })) }; });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => observeToolCall(metrics, params.name, () => handleTool(fs, params, { rulesAudience, profile, bridgeReplies:replyOnly, signal:extra?.signal })));
  return server;
}

async function assertCurrentRole(fs) {
  if (fs.session && typeof fs.alive === "boolean") {
    if (!fs.alive) throw new Error("Foundry session disconnected; inspect any in-flight operation before retrying.");
    const users = await fs.doc("get", "User", { query: { _id: fs.userId } });
    const role = Number(users?.find(u => u._id === fs.userId)?.role);
    if (!role || role !== Number(fs.user?.role)) throw new Error("Foundry role changed; reauthenticate and inspect any in-flight operation before retrying.");
  }
}

export async function handleTool(fs, params, context = {}) {
  try {
    return await withWorldTransaction(async () => {
      // HTTP leases verify the role when acquired; queued calls must verify it again before authorization.
      await assertCurrentRole(fs);
      const response = await handleToolLocked(fs, params, context);
      // Do not release potentially privileged output if the role was revoked during an operation.
      await assertCurrentRole(fs);
      return response;
    }, { signal: context.signal });
  } catch (e) { return { isError: true, content: [{ type: "text", text: e.message }] }; }
}

async function handleToolLocked(fs, params, context) {
  const profile = parseToolProfile(context.profile ?? DEFAULT_TOOL_PROFILE);
  const replyOnly=bridgeReplyOnly(fs,context.bridgeReplies);
  try { assertBridgeReplyBoundary(replyOnly,params.name,params.arguments||{}); }
  catch(e){ return {isError:true,content:[{type:"text",text:e.message}]}; }
  // A stale client must never interpret a retired tool as a successful operation.
  if (!sharedRulesOnly(fs, context.rulesAudience) && RETIRED_TOOLS.has(params.name))
    return { isError: true, content: [{ type: "text", text: "Tool retired: " + params.name + ". Rediscover tools and use the native workflows." }] };
  // Public entry point only: internal domain calls keep the established role and
  // audience checks in runTool, but need not expose the underlying primitives.
  const stagedWorld=params.name===STAGING_WORLD_TOOL.name;
  if(stagedWorld && (replyOnly || sharedRulesOnly(fs,context.rulesAudience) || !stagingWorldEnabled(fs)))return {isError:true,content:[{type:"text",text:"Native world staging unavailable."}]};
  if (!stagedWorld && !sharedRulesOnly(fs, context.rulesAudience)) {
    const tool = TOOLS.find(t => t.name === params.name);
    if (!tool && profile === "legacy") return {isError:true,content:[{type:"text",text:message(`Unknown tool: ${params.name}`, `Outil inconnu : ${params.name}`)}]};
    if (profile === "legacy" && tool?.gm && Number(fs.user?.role)<3) return {isError:true,content:[{type:"text",text:message("This tool is restricted to Gamemaster or Assistant Gamemaster accounts.", "Outil réservé aux comptes MJ ou assistant MJ.")}]};
    if (!tool || !toolVisible(tool, fs, context.rulesAudience, profile))
      return { isError: true, content: [{ type: "text", text: message("Tool unavailable in this profile.", "Outil indisponible dans ce profil.") }] };
  }
  if (!sharedRulesOnly(fs, context.rulesAudience) && !rulesOnlyTool(params.name)) {
    const {operation_id, ...args}=params.arguments??{};
    await bindOperation(fs,operation_id,{name:params.name,arguments:args,profile,audience:context.rulesAudience??null,bridgeReplies:replyOnly});
    params={...params,arguments:args};
  }
  if (!sharedRulesOnly(fs, context.rulesAudience)) {
    try { await assertCharacterWriteBoundary(restrictedSession(fs), params.name, params.arguments || {}, profile); }
    catch (e) { return { isError: true, content: [{ type: "text", text: e.message }] }; }
  }
  const r = await runTool(fs, params, {...context,profile,bridgeReplies:replyOnly});
  if (!r?.[OUT]) {
    const snapshots = transactionSnapshots();
    if (r?.isError && snapshots.length) return { ...r, content: [...r.content, { type: "text", text: "Recovery snapshots: " + snapshots.join(", ") + ". Inspect current state before retrying; automatic restore is unavailable." }] };
    return r;
  }
  if (r.value?.outcome === "uncertain" || r.value?.status === "error" || r.value?.acteur_partiel || r.value?.erreur || r.value?.actor?.partial)
    markTransactionUncertain();
  return { content: [{ type: "text", text: r.value === undefined ? message("(empty)", "(vide)") : render(responseAliases(params.name, r.value), pageOwner(fs, context.rulesAudience), r.scope) }] };
}

async function runTool(session, params, { rulesAudience, profile = DEFAULT_TOOL_PROFILE, bridgeReplies = false } = {}) {
  // comptes non MJ : lectures filtrées selon les droits Foundry (voir access.mjs) ; `session` (non filtrée) ne sert
  // qu'au calcul des cibles de use_item / apply_damage (CA, sauvegardes), qui ne renvoie pas les fiches des cibles.
  if (sharedRulesOnly(session, rulesAudience) && !rulesOnlyTool(params.name)) return { isError: true, content: [{ type: "text", text: "Player requests with shared GM credentials are restricted to rules lookup; use the player’s own Foundry credentials for world operations." }] };
  const fs = restrictedSession(session);
  if (!params.name.startsWith("rules_")) {
    try { await refreshUnits(fs); } catch { /* pas bloquant */ }
  }
    const a = params.arguments || {};
    try {
      if(params.name===STAGING_WORLD_TOOL.name)return out(await dispatchNativeWorld(fs,session,a));
      if(selectsNativePublicWorld(params.name,a)){
        if(!stagingWorldEnabled(session))throw new Error("Native world staging unavailable.");
        return out(await dispatchNativeWorld(fs,session,await planNativePublicWorld(fs,params.name,a)));
      }
      const handler = handlers.get(params.name);
      if (NATIVE_TOOLS.has(params.name)) assertNativeEnabled(session);
      if (handler) return await handler({fs,session,params,a,rulesAudience,runTool,profile,bridgeReplies});
          if (params.name.startsWith("gm_")) {
            if ((Number(fs.user?.role) || 0) < GM_ROLE) return out(message("This tool is restricted to Gamemaster or Assistant Gamemaster accounts.", "Outil réservé aux comptes MJ ou assistant MJ."));
            return out(await handleGm(fs, params.name, a));
          }
          return out(message(`Unknown tool: ${params.name}`, `Outil inconnu : ${params.name}`));
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: message(`Foundry error: ${e.message}`, `Erreur Foundry : ${e.message}`) }] };
    }
}

