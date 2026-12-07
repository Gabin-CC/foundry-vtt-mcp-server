import { AdvancementSession, installAdvancementDriver } from "./advancement-driver.mjs";

export async function runNativeAdvancement({ actorId, itemId, sourceUuid, level, choices, apply }) {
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
    const source = await fromUuid(sourceUuid);
    if (!source?.pack || !source.testUserPermission(user, "OBSERVER")) throw new Error("Source unavailable");
    if (!["class", "race", "background", "feat"].includes(source.type) || !source.system.advancement?.size) {
      throw new Error("Select a compendium source with native advancements");
    }
    const owned = actor.itemTypes[source.type];
    if (source.system.constructor.metadata?.singleton && owned.length) throw new Error("Actor already has this origin");
    if (owned.some(doc => doc._stats.compendiumSource === sourceUuid || (source.identifier && doc.identifier === source.identifier))) {
      throw new Error("Source already present on actor");
    }
    if (level !== undefined && (source.type !== "class" || level !== 1)) throw new Error("New classes start at level one");
    const data = game.items.fromCompendium(source);
    if (source.type === "class") data.system.levels = 1;
    manager = Manager.forNewItem(actor, data, options);
  }
  if (!manager.steps.length) throw new Error("dnd5e produced no advancement steps");
  const session = new AdvancementSession({actor, decisions: choices, commit: apply});
  // Start the manager on its native actor clone. A sheet drop without any steps could write directly.
  return session.run(() => manager.render(true));
}
