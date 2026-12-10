// Server-controlled discovery profiles. Never select a profile from HTTP headers
// or client tool arguments. Foundry document authorization remains mandatory.
import { GM_ROLE } from "./gm.mjs";
import { sharedRulesOnly, rulesOnlyTool } from "./tool-context.mjs";

const player = new Set([
  "world_info","list_documents","next_page","get_document","actor_sheet",
  "roll","check","use_item","apply_damage","rest","list_packs",
  "search_compendium","rules_list_sources",
  "rules_search","rules_read_page","send_chat","progress_actor",
  "edit_actor","validate_actor","complete_actor","build_actor",
  "snapshots"
]);
const gm = new Set([
  "create_documents","update_documents","delete_documents","add_from_compendium",
  "give_loot","upload_file","roll_table","cards","search_text","find_references",
  "localize_actor","compare_actors",
  "gm_scene","gm_music","gm_show","gm_tile","gm_token","gm_combat","gm_pause"
]);
const maintenance = new Set([
  "audit_translation",
  "gm_permissions","gm_check_ids","gm_sync_items","gm_patch_items","advance","get_compendium_entry"
]);

export function toolCategory(name) {
  const groups = [["player",player],["gm",gm],["maintenance",maintenance]];
  const matches = groups.filter(([,names]) => names.has(name));
  if (matches.length !== 1) throw new Error("Unclassified or multiply classified tool: "+name);
  return matches[0][0];
}

export function parseToolProfile(value) {
  if (!["legacy","focused","maintenance"].includes(value))
    throw new Error("MCP_TOOL_PROFILE must be legacy, focused or maintenance");
  return value;
}
export const DEFAULT_TOOL_PROFILE = parseToolProfile(process.env.MCP_TOOL_PROFILE ?? "legacy");

export function toolVisible(tool, session, audience, profile=DEFAULT_TOOL_PROFILE) {
  parseToolProfile(profile);
  const role = Number(session.user?.role) || 0;
  if (tool.gm && role < GM_ROLE) return false;
  if (sharedRulesOnly(session,audience)) return rulesOnlyTool(tool.name);
  if (profile === "legacy" && role === 4) return true;
  // Compatibility for explicitly selected legacy read-only tools: normal Foundry permission filtering still applies.
  if (profile === "legacy" && role >= 1 && ["get_compendium_entry","search_text","find_references"].includes(tool.name)) return true;
  if (profile === "maintenance" && role === 4) return true;
  if (role < 1) return false;
  const category = toolCategory(tool.name);
  return category === "player" || (category === "gm" && role >= GM_ROLE);
}
