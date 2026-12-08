import { GM_ROLE } from "../gm.mjs";
import { nativeAdvancement, nativeSpellbook, withActorSnapshot } from "../native-advancement.mjs";
import { fetchUuid, requireBuildableClass2024 } from "../advancement.mjs";
import { loadRoot2024 } from "../root-sources-2024.mjs";
import { applyClassSpells, spellKey } from "../spells.mjs";
import { spellClassIdentifier } from "../spell-class.mjs";
import { message } from "../i18n.mjs";
import { saveSnapshot, finalizeActorSnapshot } from "../snapshots.mjs";
import { captureActorState, summarizeLevelPlan } from "../actor-progress.mjs";
import { planMulticlass } from "../actor-multiclass.mjs";
import { planMulticlassSpells } from "../actor-multiclass-spells.mjs";
import { recoverBuildChoices } from "../choice-recovery-2024.mjs";
import { planActorEdits } from "../actor-edit.mjs";
import { slotMax } from "../dnd5e.mjs";
import { OUT, out, findActor } from "../tool-context.mjs";

export async function runCharacterProgress({ fs, session, params, a, rulesAudience, runTool, allowSingle = false }) {
  switch (params.name) {
    case "edit_actor": {
      const actor = await findActor(fs, a.actor);
      const plan = planActorEdits(actor, { equipment: a.equipment, prepared_spells: a.prepared_spells, quantities: a.quantities }, { allowIncrease: Number(fs.user?.role) >= GM_ROLE });
      if (!a.apply || !plan.modifications.length) return out({ ...plan,
        ...(a.apply && !plan.modifications.length ? { note: "No changes required; no snapshot was created." } : {}) });
      const before = captureActorState(actor);
      const snapshot = await saveSnapshot(fs, "edit_actor", `${actor.name}: equipment, spell preparation and inventory`,
        [{ action: "actor_state", type: "Actor", actor_id: actor._id, before }]);
      let finalized = false;
      try {
        await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`,
          updates: plan.modifications, diff: true, modifiedTime: Date.now() });
        const fresh = await findActor(fs, actor._id);
        await finalizeActorSnapshot(snapshot, actor._id, captureActorState(fresh));
        finalized = true;
        const byId = new Map((fresh.items || []).map(i => [i._id, i]));
        for (const update of plan.modifications) {
          const item = byId.get(update._id);
          if (!item || Object.entries(update).some(([k, v]) => k !== "_id" &&
            (k === "system.equipped" ? !!item.system?.equipped !== v : Number(item.system?.[k === "system.quantity" ? "quantity" : "prepared"]) !== v)))
            throw new Error(`Item ${update._id} did not retain the requested state.`);
        }
        return out({ simulation: false, acteur: plan.acteur,
          changements: plan.changements, preparation: plan.preparation,
          objets_modifies: plan.modifications.length, avertissements: plan.avertissements,
          instantane: snapshot,
          rappel: "Use snapshots show/restore with the returned instantane to inspect or revert these edits." });
      } catch (error) {
        if (!finalized) {
          try { await finalizeActorSnapshot(snapshot, actor._id,
            captureActorState(await findActor(fs, actor._id))); finalized = true; } catch { /* report below */ }
        }
        return out({ erreur: error.message, acteur_partiel: plan.acteur,
          instantane: snapshot, restauration_disponible: finalized,
          note: finalized ? "Review snapshots.restore with dry_run=true before reverting this partial edit."
            : "Snapshot post-state is unavailable; inspect the actor before attempting recovery." });
      }
    }
    case "progress_actor": {
      const actor = await findActor(fs, a.actor);
      if (a.engine === "native") {
        // One native class level (existing class via item, or a new class via class_source), then the class
        // spellbook decisions that this level opens (answered with complete_actor engine "native").
        const { engine, actor: _actor, item, class_source, level, choices, apply, choices_from, hp, ...rest } = a;
        if (Object.keys(rest).length) throw new Error(`Unsupported option for the native progression: ${Object.keys(rest).join(", ")}`);
        // choices_from: another character's recorded choices answer the steps they designate (resolved with the
        // user's own session: an actor this user may read).
        const recover = choices_from ? (await findActor(fs, choices_from))._id : undefined;
        const owned = item ? (actor.items || []).find(i => i.type === "class" && (i._id === item || i.name === item)) : undefined;
        if (item && !owned) throw new Error(`Class not found on this actor: ${item}`);
        const args = { actor: actor._id, engine, ...(item ? { item } : {}), ...(class_source ? { source: { uuid: class_source } } : {}),
          ...(item ? { level } : {}), choices, apply, ...(recover ? { choices_from: recover } : {}), ...(hp ? { hp } : {}) };
        const result = await withActorSnapshot(fs, actor, "progress_actor", apply === true, () => nativeAdvancement(session, args, actor, owned?._id));
        if (result.status === "committed") result.spellbook = await nativeSpellbook(session,
          { actor: actor._id, engine: "native", ...(recover ? { choices_from: recover } : {}) }, actor);
        return out(result);
      }
      if (a.engine !== undefined && a.engine !== "legacy") throw new Error("Unknown progression engine");
      const classes = (actor.items || []).filter(i => i.type === "class");
      if(a.choices_from){
        const original=await findActor(fs,a.choices_from);
        if(original._id===actor._id)throw Error("choices_from must be a distinct source actor.");
        const {choices_from,...request}=a;
        // A recovered progression always uses the existing one-level,
        // class-scoped planner. It cannot invent multiclass chronology.
        if(!request.item&&!request.class_source&&classes.length===1)request.item=classes[0]._id;
        const preview=await recoverBuildChoices(fs,original,request,async(_fs,input)=>{
          const r=await runCharacterProgress({fs,session,params:{name:"progress_actor"},a:{...input,apply:false},rulesAudience,runTool,allowSingle});
          if(!r[OUT])throw Error(r.content?.[0]?.text||"Progression preview failed.");
          return r.value;
        });
        if(!a.apply||!preview.pret)return out(preview);
        const applied=await runCharacterProgress({fs,session,params:{name:"progress_actor"},a:{...request,choices:preview.choices,apply:true},rulesAudience,runTool,allowSingle});
        return applied[OUT]?out({...applied.value,recuperation_choix:preview.recuperation_choix}):applied;
      }
      // The public progress_actor is the canonical entry point. Explicit
      // class selection or strict spell choices use the one-level planner.
      // Keep the historical single-class bulk/no-spells contract intact.
      if (a.spells !== undefined && !["none", "selected"].includes(a.spells))
        throw new Error("spells must be none or selected.");
      if (a.item !== undefined || a.class_source !== undefined || a.spells === "selected") {
        const routed = { ...a, actor: actor._id };
        if (routed.item === undefined && routed.class_source === undefined && classes.length === 1)
          routed.item = classes[0]._id;
        return runCharacterProgress({ fs, session, params: { name: "multiclass_actor" },
          a: routed, rulesAudience, runTool, allowSingle: true });
      }
      if (actor.type !== "character" || classes.length !== 1)
        throw new Error("progress_actor requires an existing single-class character.");
      const cls = classes[0];
      const oldLevel = Number(cls.system?.levels) || 0;
      if (!Number.isInteger(a.level) || a.level <= oldLevel || a.level > 20)
        throw new Error(`Target class level must be an integer from ${oldLevel + 1} to 20.`);
      if (cls.system?.source?.rules !== "2024")
        throw new Error("progress_actor requires a D&D 2024 class.");
      if (a.hp !== undefined && !["avg", "max"].includes(a.hp)) throw new Error("hp must be avg or max.");
      if (!a.choices || typeof a.choices !== "object" || Array.isArray(a.choices)) {
        if (a.choices != null) throw new Error("choices must be an object.");
      }
      if (Object.keys(a.choices || {}).some(k => k.startsWith("spells:")))
        throw new Error("progress_actor does not yet change manually prepared class spells; use separate spell tools.");
      const params = { actor: actor._id, item: cls._id, level: a.level, choices: a.choices || {},
        hp: a.hp || "avg", spells: "none" };
      const preflight = await runTool(session, { name: "advance", arguments: { ...params, apply: false } });
      if (!preflight[OUT]) return preflight;
      const preview = summarizeLevelPlan(actor, a.level, preflight.value);
      if (!a.apply || !preview.pret) return out(preview);
      const before = captureActorState(actor);
      const snapshot = await saveSnapshot(fs, "progress_actor", `${actor.name} ${oldLevel}→${a.level}`,
        [{ action: "actor_state", type: "Actor", actor_id: actor._id, before }]);
      let finalized = false;
      try {
        const applied = await runTool(session, { name: "advance", arguments: { ...params, apply: true } });
        if (!applied[OUT]) throw new Error(applied.content?.[0]?.text || "Advancement failed.");
        if (applied.value?.choix_requis?.length) throw new Error("Unresolved choices on apply; review actor state.");
        const fresh = await findActor(fs, actor._id);
        await finalizeActorSnapshot(snapshot, actor._id, captureActorState(fresh));
        finalized = true;
        const current = fresh.items.find(i => i._id === cls._id);
        if (Number(current?.system?.levels) !== a.level)
          throw new Error(`Class level mismatch after apply: expected ${a.level}, got ${current?.system?.levels}.`);
        return out({ simulation: false, acteur: { id: fresh._id, name: fresh.name },
          niveau_avant: oldLevel, niveau_apres: a.level, applique: applied.value?.applique || [],
          avertissements: applied.value?.avertissements || [], instantane: snapshot,
          rappel: `The pre-advancement state can be reviewed/restored using snapshots show/restore with id ${snapshot}.` });
      } catch (error) {
        if (!finalized) {
          try { await finalizeActorSnapshot(snapshot, actor._id,
            captureActorState(await findActor(fs, actor._id))); finalized = true; } catch { /* See note below. */ }
        }
        return out({ erreur: error.message, acteur_partiel: { id: actor._id, name: actor.name },
          instantane: snapshot, restauration_disponible: finalized,
          note: finalized ? "Use snapshots.restore after previewing it to revert the partial progression."
            : "Snapshot exists but post-state finalization failed; automatic restore is unavailable; inspect the actor." });
      }
    }
    case "multiclass_actor": {
      const actor = await findActor(fs, a.actor);
      if (!!a.class_source === !!a.item)
        throw new Error("Specify exactly one of class_source (new class) or item (existing class ID).");
      if (a.hp !== undefined && !["avg", "max"].includes(a.hp)) throw new Error("hp must be avg or max.");
      if (a.spells !== undefined && !["none", "selected"].includes(a.spells))
        throw new Error("spells must be none or selected.");
      if (a.choices != null && (typeof a.choices !== "object" || Array.isArray(a.choices)))
        throw new Error("choices must be an object.");
      if (a.spells !== "selected" && Object.keys(a.choices || {}).some(k => k.startsWith("spells:")))
        throw new Error("Spell choices require spells=selected; no implicit spell import.");
      const classes = (actor.items || []).filter(i => i.type === "class");
      let incoming, src;
      if (a.class_source) {
        if (!/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/.test(a.class_source))
          throw new Error("class_source must be an exact Item UUID in a compendium.");
        src = a.class_source;
        ({doc:incoming}=await loadRoot2024(fs,src,{type:"class",load:fetchUuid}));
        await requireBuildableClass2024(fs,incoming,src);
      } else {
        incoming = classes.find(c => c._id === a.item);
        if (!incoming) throw new Error("item must be the exact embedded ID of an existing class.");
      }
      const plan = planMulticlass(actor, { incoming, existingItem: a.item, level: a.level, allowSingle });
      // `advance` historically treats ANY spells:* choice as spells=all,
      // even if spells=none. Keep spell selections exclusively in this
      // class-scoped multiclass planner to avoid implicit bulk imports.
      const advanceChoices = Object.fromEntries(Object.entries(a.choices || {})
        .filter(([key]) => !key.startsWith("spells:")));
      const params = { actor: actor._id, ...(src ? { source: { uuid: src } } : { item: a.item }),
        level: plan.newLevel, hp: a.hp || "avg", choices: advanceChoices, spells: "none",
        skip_starting_equipment: true };
      const preflight = await runTool(session, { name: "advance", arguments: { ...params, apply: false } });
      if (!preflight[OUT]) return preflight;
      const spellPlan = a.spells === "selected"
        ? await planMulticlassSpells(fs, actor, incoming, plan.newLevel, a.choices || {}) : null;
      const choicesNeeded = [...(preflight.value?.choix_requis || []), ...(spellPlan?.pending || [])];
      const ready = !!preflight.value?.pret && choicesNeeded.length === 0;
      const projectedItems = a.item
        ? (actor.items || []).map(i => i._id === a.item ? { ...i, system: { ...i.system, levels: plan.newLevel } } : i)
        : [...(actor.items || []), { ...incoming, system: { ...incoming.system, levels: plan.newLevel } }];
      const preview = { simulation: true, pret: ready,
        acteur: { id: actor._id, name: actor.name },
        classe: { name: incoming.name, identifiant: incoming.system?.identifier,
          ...(a.item ? { id: a.item } : { source: src }) },
        niveau_classe_avant: plan.oldLevel, niveau_classe_apres: plan.newLevel,
        niveau_total_avant: plan.totalBefore, niveau_total_apres: plan.totalAfter,
        prerequis: plan.requirements, choix_requis: choicesNeeded,
        etapes: preflight.value?.etapes || [], avertissements: [
          ...(preflight.value?.avertissements || []), ...(spellPlan?.warnings || []) ],
        emplacements_apres: slotMax({ ...actor, items: projectedItems }),
        ...(spellPlan ? { sorts: { classe: incoming.system?.identifier, selections: spellPlan.counts,
          remplacements: spellPlan.step.replacements?.length || 0,
          niveau_max_classe: spellPlan.maxLevel, emplacements_classe: spellPlan.classSlots } } : {}),
        rappel: "Resolve every advancement and class-specific spell choice before apply=true. Shared slots never unlock higher-level spells for an individual class." };
      if (!a.apply || !ready) return out(preview);

      const before = captureActorState(actor);
      const snapshot = await saveSnapshot(fs, "multiclass_actor",
        `${actor.name} ${incoming.name} ${plan.oldLevel}→${plan.newLevel}`,
        [{ action: "actor_state", type: "Actor", actor_id: actor._id, before }]);
      let finalized = false;
      try {
        const applied = await runTool(session, { name: "advance", arguments: { ...params, apply: true } });
        if (!applied[OUT]) throw new Error(applied.content?.[0]?.text || "Multiclass advancement failed.");
        if (applied.value?.choix_requis?.length) throw new Error("Unresolved choices during multiclass apply.");
        let fresh = await findActor(fs, actor._id);
        const afterClasses = (fresh.items || []).filter(i => i.type === "class");
        const selected = afterClasses.filter(c => c.system?.identifier === incoming.system?.identifier);
        if (selected.length !== 1 || Number(selected[0].system?.levels) !== plan.newLevel ||
            afterClasses.reduce((n, c) => n + (Number(c.system?.levels) || 0), 0) !== plan.totalAfter ||
            plan.existingClasses.some(c => Number(afterClasses.find(x => x._id === c.id)?.system?.levels) !==
              (c.id === a.item ? plan.newLevel : c.level)))
          throw new Error("Class levels after advancement differ from the verified multiclass plan.");
        let spellsApplied = null;
        if (spellPlan) {
          spellsApplied = await applyClassSpells(fs, fresh,
            { ...spellPlan.step, cls: selected[0] }, selected[0]._id);
          fresh = await findActor(fs, actor._id);
          const ownSpells = (fresh.items || []).filter(i => i.type === "spell" &&
            spellClassIdentifier(i, fresh.items) === incoming.system?.identifier);
          const sources = new Set(ownSpells.map(i => i._stats?.compendiumSource || i.flags?.dnd5e?.sourceId));
          if (spellPlan.selectedUuids.some(uuid => !sources.has(uuid)))
            throw new Error("Some selected 2024 class spells were not imported; inspect and restore the partial actor.");
          if ([...spellPlan.step.prepared].some(key => !ownSpells.some(s =>
            spellKey(s.system?.identifier || s.name) === key && Number(s.system?.prepared) === 1)))
            throw new Error("Selected class prepared spells were not prepared; inspect and restore the partial actor.");
          if ((spellPlan.step.replacements || []).some(r =>
            ownSpells.some(s => s._id === r.from) || !ownSpells.some(s =>
              (s._stats?.compendiumSource || s.flags?.dnd5e?.sourceId) === r.to.uuid &&
              (r.kind !== "prepared" || Number(s.system?.prepared) === 1))))
            throw new Error("A third-caster spell replacement was not applied as planned; inspect and restore the partial actor.");
        }
        await finalizeActorSnapshot(snapshot, actor._id, captureActorState(fresh));
        finalized = true;
        return out({ ...preview, simulation: false, pret: true, choix_requis: [],
          acteur: { id: fresh._id, name: fresh.name },
          classe: { id: selected[0]._id, name: selected[0].name, identifiant: selected[0].system?.identifier },
          applique: [...(applied.value?.applique || []), ...(spellsApplied ? [spellsApplied] : [])],
          avertissements: [ ...(applied.value?.avertissements || []), ...(spellPlan?.warnings || []) ],
          instantane: snapshot,
          rappel: "Review/restore this state using snapshots; spell selections were verified for this class, separately from shared spell slots." });
      } catch (error) {
        if (!finalized) {
          try { await finalizeActorSnapshot(snapshot, actor._id,
            captureActorState(await findActor(fs, actor._id))); finalized = true; } catch { /* note below */ }
        }
        return out({ erreur: error.message, acteur_partiel: { id: actor._id, name: actor.name },
          instantane: snapshot, restauration_disponible: finalized,
          note: finalized ? "Preview snapshots.restore before reverting this partial multiclass operation."
            : "Snapshot finalization failed; inspect the actor manually before recovery." });
      }
    }
    default: throw new Error("Unregistered tool in character-progress handler");
  }
}
