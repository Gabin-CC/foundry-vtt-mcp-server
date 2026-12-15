import { AdvancementSession, installAdvancementDriver, advancementTranscript } from "./advancement-driver.mjs";
import { recoveryAssessment, recoverySource } from "./recovery.mjs";
import { readableDocument } from "./source-ref.mjs";

// A mutating request first runs the very same manager as a read-only preview, then commits with the preview's
// decisions (recovered ones included); the commit must apply exactly the previewed steps. Never retried.
export async function replayNativeAdvancement(args, runStage) {
  if (!args.apply) return runStage(args);
  const preview = await runStage({...args, apply:false});
  if (preview.status !== "preview") return preview;
  const transcript = advancementTranscript(preview.applied);
  const choices = {...args.choices};
  for (const row of preview.applied) if (row.source === "recovered") choices[row.key] = row.value;
  const result = await runStage({...args, choices, recover:undefined, hp:undefined}, transcript);
  return {...result, ...(preview.recovered ? {recovered:preview.recovered} : {}),
    ...(preview.recovered_from ? {recovered_from:preview.recovered_from} : {})};
}

export async function runNativeAdvancement(args) {
  return replayNativeAdvancement(args, runAdvancementStage);
}

async function runAdvancementStage({ actorId, itemId, sourceUuid, level, choices, apply, recover, hp }, expectedTranscript = null) {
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
    manager = Manager.forLevelChange(actor, item.id, 1, options);
  } else {
    const source = await readableDocument(sourceUuid, user);
    if (!source?.pack) throw new Error("Source unavailable");
    if (!["class", "race", "background", "feat"].includes(source.type) || !source.system.advancement?.size) {
      throw new Error("Select a compendium source with native advancements");
    }
    const owned = actor.itemTypes[source.type];
    if (source.system.constructor.metadata?.singleton && owned.length) throw new Error("Actor already has this origin");
    if (owned.some(doc => doc._stats.compendiumSource === sourceUuid || (source.identifier && doc.identifier === source.identifier)) && !(source.type === "feat" && source.system.prerequisites?.repeatable === true)) {
      throw new Error("Source already present on actor");
    }
    if (source.type==="feat") source.system.assertPrerequisites?.(actor,{throwError:true});
    if (level !== undefined && (source.type !== "class" || level !== 1)) throw new Error("New classes start at level one");
    const data = game.items.fromCompendium(source);
    if (source.type === "class") data.system.levels = 1;
    manager = Manager.forNewItem(actor, data, options);
  }
  if (!manager.steps.length) throw new Error("dnd5e produced no advancement steps");
  // Steps the caller did not decide may be answered from another character's recorded choices (recover) or the
  // hit point mode (hp), after the same checks as a decision (native-client/recovery.mjs).
  if (recover === actorId) throw new Error("choices_from must be another character");
  const record = recoverySource(recover);
  const answer = record || hp ? step => recoveryAssessment(step, record, { hp }) : null;
  const session = new AdvancementSession({actor, decisions: choices, commit: apply, recover: answer, expectedTranscript});
  // Start the manager on its native actor clone. A sheet drop without any steps could write directly.
  const result = await session.run(() => manager.render(true));
  const recovered = (result.applied ?? []).filter(a => a.source === "recovered");
  return recovered.length ? { ...result, recovered, ...(record ? { recovered_from: { id: record.id, name: record.name } } : {}) } : result;
}
