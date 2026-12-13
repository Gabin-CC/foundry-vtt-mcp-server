import { nativeAdvancement, nativeSpellbook, withActorSnapshot } from "../native-advancement.mjs";
import { nativeEdit, validateNativeEdit } from "../native-actions.mjs";
import { out, findActor } from "../tool-context.mjs";

export async function runCharacterProgress({ fs, session, params, a }) {
  switch (params.name) {
    case "edit_actor": {
      // dnd5e's item documents in the headless client: equipment, quantities and spell preparation.
      const { apply } = validateNativeEdit(a);
      const actor = await findActor(fs, a.actor);
      return out(await withActorSnapshot(fs, actor, "edit_actor", apply, () => nativeEdit(session, a, actor)));
    }
    case "progress_actor": {
      // One native class level (existing class via item, or a new class via class_source), then the class
      // spellbook decisions that this level opens (answered with complete_actor).
      const { actor: ref, item, class_source, level, choices, apply, choices_from, hp, learn_spells, ...rest } = a;
      if (Object.keys(rest).length) throw new Error(`Unsupported option for progress_actor: ${Object.keys(rest).join(", ")}`);
      const actor = await findActor(fs, ref);
      // choices_from: another character's recorded choices answer the steps they designate (resolved with the
      // user's own session: an actor this user may read).
      const recover = choices_from ? (await findActor(fs, choices_from))._id : undefined;
      const owned = item ? (actor.items || []).find(i => i.type === "class" && (i._id === item || i.name === item)) : undefined;
      if (item && !owned) throw new Error(`Class not found on this actor: ${item}`);
      const args = { actor: actor._id, ...(item ? { item } : {}), ...(class_source ? { source: { uuid: class_source } } : {}),
        ...(item ? { level } : {}), choices, apply, ...(recover ? { choices_from: recover } : {}), ...(hp ? { hp } : {}) };
      if(learn_spells!==undefined&&(!owned||class_source||owned.system?.identifier!=="wizard"||
         !Array.isArray(learn_spells)||!(learn_spells.length===2||learn_spells.length===0&&apply!==true)||
         new Set(learn_spells).size!==learn_spells.length||
         learn_spells.some(u=>typeof u!=="string"||!/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9_-]+$/.test(u))))
        throw Error("learn_spells requires an owned Wizard class and two distinct compendium Item UUIDs (or [] for preview options)");
      const result = await withActorSnapshot(fs, actor, "progress_actor", apply === true, () => nativeAdvancement(session, args, actor, owned?._id,{learnSpells:learn_spells}));
      if (result.status === "committed" && learn_spells===undefined && result.outcome!=="uncertain" && !result.native_completion?.requires_reconciliation) result.spellbook = await nativeSpellbook(session,
        { actor: actor._id, ...(recover ? { choices_from: recover } : {}) }, actor);
      return out(result);
    }
    default: throw new Error("Unregistered tool in character-progress handler");
  }
}
