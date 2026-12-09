import { out, findActor } from "../tool-context.mjs";
import { nativeSpellbook, nativeBuild, withActorSnapshot } from "../native-advancement.mjs";
import { nativeSheet } from "../native-actions.mjs";
import { nativeValidate, nativeCompare } from "../native-audit.mjs";

export async function runCharacterBuild({ fs, session, params, a }) {
  switch (params.name) {
    // Native read model: dnd5e's prepared data, serialised by the headless client (no MCP calculators).
    case "actor_sheet": return out(await nativeSheet(session, a, await findActor(fs, a.actor)));
    case "validate_actor": return out(await nativeValidate(session, a, await findActor(fs, a.actor)));
    case "compare_actors": return out(await nativeCompare(session, a, await findActor(fs, a.source), await findActor(fs, a.target)));
    case "complete_actor": {
      const actor = await findActor(fs, a.actor);
      if (actor.type !== "character") throw new Error("complete_actor requires a character.");
      // choices_from: resolved with the user's own session (an actor this user may read).
      const args = a.choices_from ? { ...a, choices_from: (await findActor(fs, a.choices_from))._id } : a;
      return out(await withActorSnapshot(fs, actor, "complete_actor", a.apply === true, () => nativeSpellbook(session, args, actor)));
    }
    case "build_actor": {
      const args = a.choices_from ? { ...a, choices_from: (await findActor(fs, a.choices_from))._id } : a;
      return out(await nativeBuild(session, args));
    }
    default: throw new Error("Unregistered tool in character-build handler");
  }
}
