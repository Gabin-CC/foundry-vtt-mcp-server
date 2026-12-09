import { resolveTarget } from "../targets.mjs";
import { out, findActor, findItem } from "../tool-context.mjs";
import { nativeRoll, nativeCheck, nativeUse, nativeRest, prepareNativeRest } from "../native-actions.mjs";
import { withActorSnapshot } from "../native-advancement.mjs";

// Rolls, checks, activity use and rests: run by dnd5e in the headless client (native-client/actions.mjs).
export async function runCombat({ fs, session, params, a }) {
  switch (params.name) {
    case "roll": return out(await nativeRoll(session, a, a.actor ? await findActor(fs, a.actor) : null));
    case "check": return out(await nativeCheck(session, a, await findActor(fs, a.actor)));
    case "use_item": {
      const actor = await findActor(fs, a.actor);
      const item = findItem(actor, a.item);
      const viewer = { _id: session.userId, role: session.user?.role };
      // Targets follow the player targeting rules (#156).
      return out(await nativeUse(session, a, actor, item, ref => resolveTarget(session, ref, { viewer })));
    }
    case "rest": {
      // dnd5e's rest; the actor state is saved first (recoverable snapshot), except for a preview.
      const { apply } = prepareNativeRest(session, a);
      const actor = await findActor(fs, a.actor);
      return out(await withActorSnapshot(fs, actor, "rest", apply, () => nativeRest(session, a, actor)));
    }
    default: throw new Error("Unregistered tool in combat handler");
  }
}
