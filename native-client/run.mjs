import {refusal,issue} from "./rules-admission.mjs";
import {runtimeAdmissionReport as admitDocument,runtimeOwnedReport as admitOwned,assertRuntimeSource} from "./source-policy.mjs";
import {report,STATUS} from "./rules-compliance.mjs";
import { AdvancementSession, installAdvancementDriver, advancementTranscript } from "./advancement-driver.mjs";
import { recoveryAssessment, recoverySource } from "./recovery.mjs";
import { classProgressPreflight } from "./rules-preflight.mjs";
import {sourceDeclaration,sourceRefusal} from "./source-policy.mjs";
import {originAdvancementReadiness} from "./origin-readiness.mjs";
import {createWizardLearningContext,wizardLearningDecision} from "./wizard-level-learning.mjs";
import {assertNativeCompanionCompletion} from "./completion-observer.mjs";

// A mutating request first runs the very same manager as a read-only preview.
// The second stage repeats all source and permission preflight checks. No
// recovery inference is executed again and an uncertain mutation is not retried.
export async function replayNativeAdvancement(args, runStage) {
  if (!args.apply) return runStage(args);
  const preview = await runStage({...args, apply:false});
  if (preview.status !== "preview") return preview;
  let transcript;
  try { transcript = advancementTranscript(preview.applied); }
  catch { return {status:"invalid_decision",errors:["native_preview_transcript_unsupported"]}; }
  const choices = {...args.choices};
  for (const row of preview.applied) if (row.source === "recovered") choices[row.key] = row.value;
  const expectedLearning=args.learnSpells===undefined?null:preview.wizard_learning?.fingerprint;
  if(args.learnSpells!==undefined&&!expectedLearning)
    return {status:"invalid_decision",errors:["native_wizard_learning_preview_unverified"]};
  const result = await runStage({...args, choices, recover:undefined, hp:undefined}, transcript,expectedLearning);
  return {...result, ...(preview.recovered ? {recovered:preview.recovered} : {}),
    ...(preview.recovered_from ? {recovered_from:preview.recovered_from} : {})};
}

export async function runNativeAdvancement(args) {
  return replayNativeAdvancement(args, runAdvancementStage);
}

async function runAdvancementStage({ actorId, itemId, sourceUuid, level, choices, apply, recover, hp, learnSpells }, expectedTranscript = null, expectedLearning = null) {
  const { user } = game;
  const actor = game.actors.get(actorId);
  if (!actor || !actor.canUserModify(user, "update")) throw new Error("Actor ownership required");
  if (actor.type !== "character" || !actor.system.metadata?.supportsAdvancement) {
    throw new Error("This actor does not support character advancement");
  }
  await installAdvancementDriver();
  const Manager = dnd5e.applications.advancement.AdvancementManager;
  const options = { automaticApplication: true };
  let manager,learning=null,learningPlan=null;
  if(learnSpells!==undefined){
    if(!itemId||sourceUuid||(apply&&!expectedLearning))throw Error("Wizard learning requires the same owned class advancement");
    learning=createWizardLearningContext(actor,itemId,level,learnSpells);
  }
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
    if (!["class", "race", "background", "feat"].includes(source.type)) {
      throw new Error("Select a compendium source with native advancements");
    }
    const declaration=sourceDeclaration(source,sourceUuid,user);
    if(declaration.blocking)return sourceRefusal(declaration);
    const sourceCheck=await admitDocument(source,sourceUuid,user);
    if(sourceCheck.blocking)return refusal(sourceCheck);
    if(!source.system.advancement?.size){
      if(["race","background"].includes(source.type))return {status:"invalid_decision",errors:["native_origin_path_not_qualified"],origin_readiness:[originAdvancementReadiness(source)]};
      throw new Error("Select a compendium source with native advancements");
    }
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
  const answer = record || hp ? step => recoveryAssessment(step, record, { hp }) : null;
  const verifyFinalClone=learning?async clone=>{
    const plan=await learning.plan(clone);
    if(apply&&plan.fingerprint!==expectedLearning)throw Error("Wizard learning plan changed since preview");
    learningPlan=plan;
    return plan.current;
  }:null;
  const session = new AdvancementSession({actor, decisions: choices, commit: apply, recover: answer, expectedTranscript,verifyFinalClone});
  // Start the manager on its native actor clone. A sheet drop without any steps could write directly.
  const result = await session.run(() => manager.render(true));
  if(learning&&result.status==="preview"){
    if(!learningPlan||!learningPlan.current())return {status:"invalid_decision",errors:["native_wizard_learning_preview_unverified"]};
    if(learningPlan.status==="decision_required"||learningPlan.status==="incomplete")
      return {...result,status:learningPlan.status,wizard_learning:wizardLearningDecision(learningPlan,level)};
    result.wizard_learning={status:"preview",level,max_spell_level:learningPlan.maxLevel,learned:learningPlan.rows,fingerprint:learningPlan.fingerprint,prepared:false};
  }
  if(learning&&result.status==="committed"){
    // The session has observed native completion and its provenance boundary.
    // A later failure is uncertain through the enclosing mutation/snapshot.
    if(!learningPlan)throw Error("Native class advancement completed; Wizard learning proof missing. Inspect Foundry before retrying");
    try{
      // If the existing observer reports a detached/reconciliation-requiring
      // advancement outcome, stop before a second semantic mutation.
      await assertNativeCompanionCompletion();
      result.wizard_learning=await learning.applyAfterCompletion(expectedLearning);
    }catch{throw Error("Native class advancement completed; Wizard learning outcome uncertain. Inspect Foundry before retrying");}
  }
  const recovered = (result.applied ?? []).filter(a => a.source === "recovered");
  return recovered.length ? { ...result, recovered, ...(record ? { recovered_from: { id: record.id, name: record.name } } : {}) } : result;
}
