import { nativeAdvancement, withActorSnapshot } from "../native-advancement.mjs";
import { out, findActor, findItem } from "../tool-context.mjs";

// advance: one advancement run by dnd5e's AdvancementManager in the headless client (native-client/run.mjs).
export async function runAdvancement({ fs, session, params, a }) {
  switch (params.name) {
    case "advance": {
      const actor = await findActor(fs, a.actor);
      const item = a.item ? findItem(actor, a.item) : undefined;
      // choices_from: resolved with the user's own session (an actor this user may read).
      const args = a.choices_from ? { ...a, choices_from: (await findActor(fs, a.choices_from))._id } : a;
      return out(await withActorSnapshot(fs, actor, "advance", a.apply === true, () => nativeAdvancement(session, args, actor, item?._id)));
    }
    default: throw new Error("Unregistered tool in advancement handler");
  }
}
