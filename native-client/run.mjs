import {refusal,issue} from "./rules-admission.mjs";
import {runtimeAdmissionReport as admitDocument,runtimeOwnedReport as admitOwned,assertRuntimeSource} from "./source-policy.mjs";
import {report,STATUS} from "./rules-compliance.mjs";
import { AdvancementSession, installAdvancementDriver } from "./advancement-driver.mjs";
import { recoverDecision, recoverySource } from "./recovery.mjs";
import { classProgressPreflight } from "./rules-preflight.mjs";
import {sourceDeclaration,sourceRefusal} from "./source-policy.mjs";

export async function runNativeAdvancement({ actorId, itemId, sourceUuid, level, choices, apply, recover, hp }) {
  const { user } = game;
  const actor = game.actors.get(actorId);
  if (!actor || !actor.canUserModify(user, "update")) throw new Error("Actor ownership required");
  if (actor.type !== "character" || !actor.system.metadata?.supportsAdvancement) {
    throw new Error("This actor does not support character advancement");
  }
  await installAdvancementDriver();
  const Manager = dnd5e.applications.advancement.AdvancementManager;
  const options = { automaticApplication: true };
  let manager;
  if (itemId) {
    const item = actor.items.get(itemId);
    if (item?.type !== "class") throw new Error("Select an owned class item");
    if (level !== item.system.levels + 1) throw new Error("Request the next class level explicitly");
    const uuid=item._stats?.compendiumSource;
    let canonical;
    try{if(uuid)canonical=await fromUuid(uuid);}catch{}
    const declaration=sourceDeclaration(canonical,uuid,user);
    if(declaration.blocking)return sourceRefusal(declaration);
    if(canonical.type!=="class"||canonical.identifier!==item.identifier||item._source?.system?.source?.rules!=="2024")return sourceRefusal({code:"owned_class_source_unverified",status:"NON_VERIFIABLE",blocking:true});
    const sourceCheck=await admitOwned(item,user,fromUuid);
    if(sourceCheck.blocking)return refusal(sourceCheck);
    const denied = await classProgressPreflight(actor);
    if (denied) return denied;
    const current=await admitOwned(item,user,fromUuid);
    if(current.blocking)return refusal(current);
    manager = Manager.forLevelChange(actor, item.id, 1, options);
  } else {
    const source = await fromUuid(sourceUuid);
    if (!source?.pack || source.uuid !== sourceUuid || !source.testUserPermission(user, "OBSERVER")) throw new Error("Source unavailable");
    if (!["class", "race", "background", "feat"].includes(source.type) || !source.system.advancement?.size) {
      throw new Error("Select a compendium source with native advancements");
    }
    const declaration=sourceDeclaration(source,sourceUuid,user);
    if(declaration.blocking)return sourceRefusal(declaration);
    const sourceCheck=await admitDocument(source,sourceUuid,user);
    if(sourceCheck.blocking)return refusal(sourceCheck);
    if(source.type==="feat"&&source.system?.type?.value==="feat")return refusal(report([issue("feat_acquisition_context_missing",STATUS.UNKNOWN,"D&D 2024 feat acquisition")]));
    const owned = actor.itemTypes[source.type];
    if (source.system.constructor.metadata?.singleton && owned.length) throw new Error("Actor already has this origin");
    if (owned.some(doc => doc._stats.compendiumSource === sourceUuid || (source.identifier && doc.identifier === source.identifier)) && !(source.type === "feat" && source.system.prerequisites?.repeatable === true)) {
      throw new Error("Source already present on actor");
    }
    if (source.type==="feat") source.system.assertPrerequisites?.(actor,{throwError:true});
    if (level !== undefined && (source.type !== "class" || level !== 1)) throw new Error("New classes start at level one");
    if (source.type === "class") {
      const denied = await classProgressPreflight(actor, source);
      if (denied) return denied;
    }
    const current=await fromUuid(sourceUuid);
    await assertRuntimeSource(current,sourceUuid,user,"sources",source.type);
    const data = game.items.fromCompendium(current);
    if (source.type === "class") data.system.levels = 1;
    manager = Manager.forNewItem(actor, data, options);
  }
  if (!manager.steps.length) throw new Error("dnd5e produced no advancement steps");
  // Steps the caller did not decide may be answered from another character's recorded choices (recover) or the
  // hit point mode (hp), after the same checks as a decision (native-client/recovery.mjs).
  if (recover === actorId) throw new Error("choices_from must be another character");
  const record = recoverySource(recover);
  const answer = record || hp ? step => recoverDecision(step, record, { hp }) : null;
  const session = new AdvancementSession({actor, decisions: choices, commit: apply, recover: answer});
  // Start the manager on its native actor clone. A sheet drop without any steps could write directly.
  const result = await session.run(() => manager.render(true));
  const recovered = (result.applied ?? []).filter(a => a.source === "recovered");
  return recovered.length ? { ...result, recovered, ...(record ? { recovered_from: { id: record.id, name: record.name } } : {}) } : result;
}
