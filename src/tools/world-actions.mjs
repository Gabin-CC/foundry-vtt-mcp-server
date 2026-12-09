import { assertCharacterWriteBoundary, enforceCharacterBoundary } from "../character-write-boundary.mjs";
import { GM_ROLE } from "../gm.mjs";
import { assertBridgeReplyBoundary } from "../chat-privacy.mjs";
import { message } from "../i18n.mjs";
import { auditTranslation, searchText, findReferences } from "../corpus.mjs";
import { handleTable, handleCards } from "../tables.mjs";
import { applyDamage, resolveTarget } from "../targets.mjs";
import { nativeApplyDamage } from "../native-actions.mjs";
import { listSnapshots, showSnapshot, restoreSnapshot } from "../snapshots.mjs";
import { packsOf, packIndex } from "../pack-catalog.mjs";
import { out, postChat } from "../tool-context.mjs";

export async function runWorldActions({ fs, session, params, a, rulesAudience, runTool, profile = "legacy", bridgeReplies = false }) {
  switch (params.name) {
    case "apply_damage": {
      if (a.engine === "native") {
        const viewer = { _id: session.userId, role: session.user?.role };
        return out(await nativeApplyDamage(session, a, ref => resolveTarget(session, ref, { viewer })));
      }
      if (a.engine !== undefined && a.engine !== "legacy") throw new Error("Unknown engine (legacy or native)");
      if (typeof a.proposal === "string" && /^n[0-9a-f]{10}$/.test(a.proposal)) {
        throw new Error(message("This proposal comes from use_item engine native: apply it with engine \"native\".",
          "Cette proposition vient de use_item engine native : l'appliquer avec engine \"native\"."));
      }
      return out(await applyDamage(session, a, { postChat }));
    }
    case "roll_table": return out(await handleTable(fs, a, { postChat }));
    case "cards": return out(await handleCards(fs, a, { postChat }));
    case "audit_translation": return out(await auditTranslation(fs, a, { packsOf, packIndex }));
    case "search_text": return out(await searchText(fs, a, { packsOf }));
    case "find_references": return out(await findReferences(fs, a, { packsOf }));
    case "snapshots": {
      const isGM = (Number(fs.user?.role) || 0) >= GM_ROLE;
      const strict = enforceCharacterBoundary(profile,fs.user?.role);
      if (!a.action || a.action === "list") return out(await listSnapshots(fs, isGM, { limit: a.limit || 30, tool: a.tool, strict }));
      if (!a.id) throw new Error(message("Specify 'id'", "Préciser 'id'"));
      if (a.action === "show") return out(await showSnapshot(fs, isGM, a.id, { strict }));
      if (a.action === "restore") return out(await restoreSnapshot(fs, isGM, a.id, { dryRun: !!a.dry_run, strict, requireGenericAuthorization:bridgeReplies, authorizeGeneric: async (name,args)=>{assertBridgeReplyBoundary(bridgeReplies,name,args);await assertCharacterWriteBoundary(fs,name,args,profile);} }));
      throw new Error(message(`Unknown action: ${a.action}`, `Action inconnue : ${a.action}`));
    }

    default: throw new Error("Unregistered tool in world-actions handler");
  }
}
