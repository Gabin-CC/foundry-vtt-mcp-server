import { advancementBlueprint, compareAdvancementSheets } from "../advancement-replay.mjs";
import { planActorRebuild, copyResidualItems, copyResidualActorEffects, syncRebuiltItemState, compareRebuiltItemDetails } from "../actor-rebuild.mjs";
import { planActorBuild, equipStartingItems } from "../actor-build.mjs";
import { recoverBuildChoices } from "../choice-recovery-2024.mjs";
import { planSelectedClassSpells, applyClassSpells } from "../spells.mjs";
import { spellClassIdentifier } from "../spell-class.mjs";
import { message } from "../i18n.mjs";
import { saveSnapshot, finalizeActorSnapshot } from "../snapshots.mjs";
import { captureActorState } from "../actor-progress.mjs";
import { planCompletion, stepsOf, applyCompletion, describeCompletion } from "../actor-complete.mjs";
import { validateActor2024 } from "../actor-validate.mjs";
import { planActorMigration2024 } from "../actor-migration-2024.mjs";
import { sheet } from "../dnd5e.mjs";
import { OUT, out, pick, findActor, scopedBuildValidation } from "../tool-context.mjs";
import { nativeSpellbook, nativeBuild, withActorSnapshot } from "../native-advancement.mjs";
import { nativeSheet } from "../native-actions.mjs";

export async function runCharacterBuild({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "actor_sheet": {
      // Native read model: dnd5e's prepared data, serialised by the headless client (no MCP calculators).
      if (a.engine === "native") return out(await nativeSheet(session, a, await findActor(fs, a.actor)));
      if (a.engine !== undefined && a.engine !== "legacy") throw new Error("Unknown engine (legacy or native)");
      // unités par défaut d'un acteur sans unités de mouvement : réglage « unités métriques » de dnd5e
      const metric = await fs.doc("get", "Setting", { query: { key: "dnd5e.metricLengthUnits" } })
        .then(r => { const v = r?.find(x => x.key === "dnd5e.metricLengthUnits")?.value; try { return JSON.parse(v); } catch { return v; } }).catch(() => null);
      return out(sheet(await findActor(fs, a.actor), { defaultUnits: metric === true || metric === "true" ? "m" : "ft" }));
    }
    case "validate_actor": return out(await validateActor2024(fs, await findActor(fs, a.actor)));
    case "complete_actor": {
      const actor = await findActor(fs, a.actor);
      if (actor.type !== "character") throw new Error("complete_actor requires a character.");
      if (a.engine === "native") {
        // choices_from: resolved with the user's own session (an actor this user may read).
        const args = a.choices_from ? { ...a, choices_from: (await findActor(fs, a.choices_from))._id } : a;
        return out(await withActorSnapshot(fs, actor, "complete_actor", a.apply === true, () => nativeSpellbook(session, args, actor)));
      }
      if (a.engine !== undefined && a.engine !== "legacy") throw new Error("Unknown completion engine");
      const completion = await planCompletion(fs, actor);
      const planned = await stepsOf(fs, actor, completion, a.choices || {});
      const preview = { simulation: true, acteur: { id: actor._id, name: actor.name }, ...describeCompletion(completion),
        choix_requis: planned.pending, avertissements: planned.warnings.length ? planned.warnings : undefined,
        pret: planned.pending.length === 0,
        rappel: message("Pass the requested choices, then apply=true. Choices belong to the player: never pick at random.",
          "Fournis les choix demandés, puis apply=true. Les choix appartiennent au joueur : ne jamais choisir au hasard.") };
      if (!a.apply || planned.pending.length) return out(preview);
      if (!completion.missing.length) return out({ ...preview, note: message("Nothing is missing; no snapshot was created.", "Rien ne manque ; aucun instantané créé.") });
      const before = captureActorState(actor);
      const snapshot = await saveSnapshot(fs, "complete_actor", `${actor.name}: completion`,
        [{ action: "actor_state", type: "Actor", actor_id: actor._id, before }]);
      let log = [];
      try { log = await applyCompletion(fs, actor, completion, planned, { findActor }); }
      finally { await finalizeActorSnapshot(snapshot, actor._id, captureActorState(await findActor(fs, actor._id))); }
      const fresh = await findActor(fs, actor._id);
      const remaining = await planCompletion(fs, fresh);
      return out({ simulation: false, acteur: { id: actor._id, name: actor.name }, applique: log,
        manques_restants: remaining.missing, instantane: snapshot,
        rappel: message("Run validate_actor to confirm.", "Lance validate_actor pour confirmer.") });
    }
    case "migration_blueprint_2024": return out(await planActorMigration2024(fs, await findActor(fs, a.actor), a));
    case "advancement_blueprint": return out(advancementBlueprint(await findActor(fs, a.actor)));
    case "compare_actors": {
      const source = await findActor(fs, a.source), target = await findActor(fs, a.target);
      return out({ source: { id: source._id, name: source.name }, target: { id: target._id, name: target.name },
        ...compareAdvancementSheets(sheet(source), sheet(target)) });
    }
    case "build_actor": {
      if (a.engine === "native") {
        const args = a.choices_from ? { ...a, choices_from: (await findActor(fs, a.choices_from))._id } : a;
        return out(await nativeBuild(session, args));
      }
      if (a.engine !== undefined && a.engine !== "legacy") throw new Error("Unknown build engine");
      const newName = String(a.name || "").trim();
      if (!newName || newName.length > 100) throw new Error(message(
        "A new actor name (1–100 characters) is required.", "Un nom de fiche (1 à 100 caractères) est nécessaire."));
      const existing = (await fs.doc("get", "Actor", { query: {} }))
        .filter(x => x.name?.trim().toLowerCase() === newName.toLowerCase());
      if (existing.length) throw new Error(message(
        `An actor named "${newName}" already exists; choose a distinct name.`,
        `Une fiche « ${newName} » existe déjà ; choisis un autre nom.`));
      const plan = a.choices_from ? await recoverBuildChoices(fs,await findActor(fs,a.choices_from),a,planActorBuild) : await planActorBuild(fs,a);
      const preview = { simulation: !a.apply || !plan.pret, cible: plan.nom, niveau: plan.niveau,
        caracteristiques_initiales: plan.caracteristiques_initiales, etapes: plan.etapes,
        parametres_requis: plan.parametres_requis, choix_requis: plan.choix_requis,
        avertissements: plan.avertissements, pret: plan.pret,
        ...(plan.recuperation_choix?{recuperation_choix:plan.recuperation_choix,choices:plan.choices}:{}),
        rappel: "Supply exact 2024 compendium UUIDs and pre-background ability scores; pass the requested choices and apply=true only when ready." };
      if (!a.apply || !plan.pret) return out(preview);
      const actorData = { name: newName, type: "character",
        ...(a.folder ? { folder: a.folder } : {}),
        system: { abilities: Object.fromEntries(Object.entries(plan.caracteristiques_initiales)
          .map(([key, value]) => [key, { value }])) } };
      const [created] = await fs.doc("create", "Actor", { data: [actorData], modifiedTime: Date.now() });
      if (!created?._id) throw new Error("Foundry did not return an actor ID after creation.");
      const log = [];
      // advance interprets any spells:* choice as an implicit spells=all.
      // Defer spell choices until after class and origin features exist.
      const coreChoices = Object.fromEntries(Object.entries(plan.choices || a.choices || {})
        .filter(([key]) => !key.startsWith("spells:")));
      try {
        let exactSpellUuids = [];
        for (const stage of plan.etapes) {
          const result = await runTool(session, { name: "advance", arguments: {
            actor: created._id, source: { uuid: stage.source },
            ...(stage.type === "class" ? { level: plan.niveau } : {}),
            choices: coreChoices, hp: a.hp || "avg", spells: "none"
          } });
          if (!result[OUT]) throw new Error(result.content?.[0]?.text || "Advancement failed.");
          if (result.value?.choix_requis?.length)
            throw new Error(`Unresolved choices after preflight: ${result.value.choix_requis.map(x => x.id).join(", ")}`);
          log.push({ type: stage.type, nom: stage.nom, applique: result.value?.applique || [] });
        }
        if (a.spells === "all") {
          const progressed = await findActor(fs, created._id);
          const cls = (progressed.items || []).find(x => x.type === "class");
          if (!cls) throw new Error("Imported class is missing before spell selection.");
          const spellsResult = await runTool(session, { name: "advance", arguments: {
            actor: created._id, item: cls._id, level: plan.niveau,
            choices: plan.choices || a.choices || {}, hp: a.hp || "avg", spells: "all"
          } });
          if (!spellsResult[OUT]) throw new Error(spellsResult.content?.[0]?.text || "Spell import failed.");
          if (spellsResult.value?.choix_requis?.length)
            throw new Error(`Unresolved spell choices: ${spellsResult.value.choix_requis.map(x => x.id).join(", ")}`);
          log.push({ type: "spells", nom: cls.name, applique: spellsResult.value?.applique || [] });
        }
        if (a.spells === "selected") {
          const progressed = await findActor(fs, created._id);
          const cls = (progressed.items || []).find(x => x.type === "class");
          if (!cls) throw new Error("Imported class is missing before spell selection.");
          const selected = await planSelectedClassSpells(fs, progressed, cls, plan.niveau, plan.choices || a.choices || {});
          if (selected.pending.length)
            throw new Error(`Unresolved spell choices after preflight: ${selected.pending.map(x => x.id).join(", ")}`);
          const detail = await applyClassSpells(fs, progressed, selected.step, cls._id);
          exactSpellUuids = [...selected.step.cantrips, ...selected.step.leveled].map(s => s.uuid);
          const after = await findActor(fs, created._id);
          // Prepared selections must be prepared; Wizard spellbook entries
          // (selected but not prepared) only need to be present.
          const mustPrepare = new Set(selected.step.leveled.filter(s => selected.step.prepared.has(s.key)).map(s => s.uuid));
          const ownSelected = (after.items || []).filter(i => i.type === "spell" &&
            spellClassIdentifier(i, after.items) === cls.system?.identifier);
          const srcOf = i => i._stats?.compendiumSource || i.flags?.dnd5e?.sourceId;
          const present = new Set(ownSelected.map(srcOf));
          const ready = new Set(ownSelected.filter(i => Number(i.system?.level) === 0 || Number(i.system?.prepared) === 1).map(srcOf));
          if (exactSpellUuids.some(uuid => !present.has(uuid) || (mustPrepare.has(uuid) && !ready.has(uuid))))
            throw new Error("One or more selected class spells were not imported and (where applicable) prepared; review the partial actor.");
          log.push({ type: "spells", nom: cls.name, applique: [detail] });
        }
        let equipment = [];
        if (a.auto_equip !== false) {
          equipment = await equipStartingItems(fs, await findActor(fs, created._id));
          log.push({ type: "equipment", nom: "Starting equipment", applique: equipment.map(i => i.name) });
        }
        const target = await findActor(fs, created._id);
        if (equipment.some(i => !(target.items || []).some(x => x._id === i.id && x.system?.equipped)))
          throw new Error("Starting equipment was not marked equipped; review the partial actor.");
        const fiche = sheet(target);
        if (fiche.niveau !== plan.niveau)
          throw new Error(`Rebuilt class level mismatch: expected ${plan.niveau}, got ${fiche.niveau}.`);
        const rulesValidation = await scopedBuildValidation(fs, target);
        return out({ simulation: false, status: rulesValidation.status === "passed_scoped_checks" ? "success" : "validation_required",
          mode: "build_2024", rules_validation: rulesValidation, acteur: { id: target._id, name: target.name },
          niveau: fiche.niveau, etapes_appliquees: log, fiche, equipement_porte: equipment,
          verification: { objets_equipes: equipment.length, sorts_choisis_importes: exactSpellUuids.length },
          avertissements: plan.avertissements,
          note: "The class/species/background advancements were applied. This is a structural build, not a complete rules-legality certification." });
      } catch (e) {
        return out({ status: "partial_failure", mode: "build_2024", erreur: e.message, acteur_partiel: { id: created._id, name: newName },
          note: "Character creation stopped. Review the partial target before continuing; no existing actor was modified." });
      }
    }
    case "rebuild_actor": {
      const source = await findActor(fs, a.source);
      const newName = String(a.name || "").trim();
      if (!newName || newName.length > 100) throw new Error(message(
        "A new actor name (1–100 characters) is required.", "Un nom de fiche (1 à 100 caractères) est nécessaire."));
      const existing = (await fs.doc("get", "Actor", { query: {} })).filter(x => x.name?.trim().toLowerCase() === newName.toLowerCase());
      if (existing.length) throw new Error(message(
        `An actor named "${newName}" already exists; choose a distinct name.`,
        `Une fiche « ${newName} » existe déjà ; choisis un autre nom.`));
      const plan = await planActorRebuild(fs, source, a);
      const preview = { simulation: true, status: plan.ready ? "preview_ready" : "choices_required", mode: "faithful_rebuild", source: { id: source._id, name: source.name },
        cible: newName, niveau: plan.blueprint.level, caracteristiques_initiales: plan.blueprint.pre_origin_abilities,
        etapes: plan.stages, choix_recuperes: plan.recorded.length, choix_requis: plan.pending,
        choix_recuperes_via_provenance: plan.recorded.filter(x => x.recovered_from_item_origin)
          .map(x => ({ objet: x.item, id: x.key, identifiant_historique: !!x.recovered_from_stale_origin })),
        avertissements: plan.warnings, objets_source: plan.items_to_reconcile, notes: plan.notes };
      if (!a.apply || !plan.ready) return out(preview);
      const base = Object.fromEntries(Object.entries(plan.blueprint.pre_origin_abilities).map(([k, v]) => [k, { value: v }]));
      const actorData = { name: newName, type: "character", img: source.img,
        ...(a.folder || source.folder ? { folder: a.folder || source.folder } : {}),
        system: { abilities: base } };
      const [created] = await fs.doc("create", "Actor", { data: [actorData], modifiedTime: Date.now() });
      if (!created?._id) throw new Error("Foundry did not return an actor ID after creation.");
      const log = [];
      try {
        for (const stage of plan.stages) {
          const result = await runTool(session, { name: "advance", arguments: {
            actor: created._id, source: { uuid: stage.source },
            ...(stage.type === "class" ? { level: stage.level } : {}),
            choices: plan.choices, hp: a.hp || plan.blueprint.hp_mode || "avg",
            skip_starting_equipment: true
          } });
          if (!result[OUT]) throw new Error(result.content?.[0]?.text || "Advancement failed.");
          if (result.value?.choix_requis?.length) throw new Error(
            `Unresolved choices after preflight: ${result.value.choix_requis.map(x => x.id).join(", ")}`);
          log.push({ type: stage.type, name: stage.name, applique: result.value?.applique || [] });
        }
        const progressed = await findActor(fs, created._id);
        const inventory = await copyResidualItems(fs, source, progressed);
        const actorEffects = await copyResidualActorEffects(fs, source, await findActor(fs, created._id), inventory.mapping);
        const etatsRestaures = await syncRebuiltItemState(fs, source, await findActor(fs, created._id), inventory.mapping);
        // Restore session state (spent spell slots, gold and current HP),
        // not derived attributes or proficiency values.
        const upd = { _id: created._id };
        if (source.system?.currency) upd["system.currency"] = structuredClone(source.system.currency);
        if (source.system?.spells) upd["system.spells"] = structuredClone(source.system.spells);
        if (source.system?.resources) upd["system.resources"] = structuredClone(source.system.resources);
        if (source.system?.bonuses) upd["system.bonuses"] = structuredClone(source.system.bonuses);
        const descriptiveKeys = ["biography", "alignment", "faith", "ideal", "bond", "flaw",
          "personality", "appearance", "age", "height", "weight", "eyes", "hair", "skin", "notes", "xp"];
        for (const key of descriptiveKeys) if (source.system?.details?.[key] !== undefined)
          upd[`system.details.${key}`] = structuredClone(source.system.details[key]);
        for (const key of ["exhaustion", "inspiration", "death"]) if (source.system?.attributes?.[key] !== undefined)
          upd[`system.attributes.${key}`] = structuredClone(source.system.attributes[key]);
        const maxHp = sheet(await findActor(fs, created._id)).pv.max;
        const hp = Number(source.system?.attributes?.hp?.value);
        if (Number.isFinite(hp)) upd["system.attributes.hp.value"] = Math.min(maxHp, Math.max(0, hp));
        if (Object.keys(upd).length > 1) await fs.doc("update", "Actor", {
          updates: [upd], diff: true, modifiedTime: Date.now()
        });
        const target = await findActor(fs, created._id);
        const rapport = compareAdvancementSheets(sheet(source), sheet(target));
        const details = compareRebuiltItemDetails(source, target);
        rapport.integrite_objets = details;
        rapport.conforme = rapport.conforme && details.conforme;
        const rulesValidation = await scopedBuildValidation(fs, target);
        return out({ simulation: false, status: !rapport.conforme ? "validation_failed" : rulesValidation.status === "passed_scoped_checks" ? "success" : "validation_required",
          mode: "faithful_rebuild", rules_validation: rulesValidation, acteur: { id: target._id, name: target.name },
          source: { id: source._id, name: source.name }, niveau: sheet(target).niveau,
          etapes_appliquees: log, objets_copies: inventory.counts,
          effets_acteur_copies: actorEffects, etats_objets_restaures: etatsRestaures,
          objets_generes_sans_equivalent: inventory.additional,
          rapport,
          avertissements: plan.warnings });
      } catch (e) {
        // Do not silently remove partially rebuilt actors: the deletion
        // endpoint may be unavailable, and the GM must retain an audit trail.
        return out({ status: "partial_failure", mode: "faithful_rebuild", erreur: e.message, acteur_partiel: { id: created._id, name: newName },
          note: message("Rebuild interrupted; inspect this target before retrying. The source was not modified.",
            "Reconstruction interrompue ; inspecte cette fiche avant de réessayer. La source n'a pas été modifiée.") });
      }
    }
    default: throw new Error("Unregistered tool in character-build handler");
  }
}
