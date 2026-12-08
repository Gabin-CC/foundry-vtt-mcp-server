import { nativeAdvancement, withActorSnapshot } from "../native-advancement.mjs";
import { plan as advPlan, apply as advApply, fetchUuid, preferOfficialClass, retrofitClass } from "../advancement.mjs";
import { advancementBlueprint } from "../advancement-replay.mjs";
import { planClassSpells, applyClassSpells } from "../spells.mjs";
import { ensureCastSpells } from "../cast.mjs";
import { message } from "../i18n.mjs";
import { planAccessibleClassSpells, applyAccessibleClassSpells } from "../class-spell-access.mjs";
import { sheet, slotMax } from "../dnd5e.mjs";
import { packsOf, packIndex } from "../pack-catalog.mjs";
import { out, findActor, findItem, norm } from "../tool-context.mjs";

export async function runAdvancement({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "advance": {
      let actor = await findActor(fs, a.actor);
      if (a.engine === "native") {
        const item = a.item ? findItem(actor, a.item) : undefined;
        const args = a.choices_from ? { ...a, choices_from: (await findActor(fs, a.choices_from))._id } : a;
        return out(await withActorSnapshot(fs, actor, "advance", a.apply === true, () => nativeAdvancement(session, args, actor, item?._id)));
      }
      if (a.engine !== undefined && a.engine !== "legacy") throw new Error("Unknown advancement engine");
      const blueprint = a.replay_from ? advancementBlueprint(await findActor(fs, a.replay_from)) : null;
      if (blueprint?.actor_id === actor._id) throw new Error(message(
        "Replay source and target must be different actors.", "L'acteur source et la cible du rejeu doivent être différents."));
      const inputSource = a.source || (blueprint && !a.item ? { uuid: blueprint.class_source } : null);
      const effectiveChoices = { ...(blueprint?.choices || {}), ...(a.choices || {}) };
      // fiches créées avant que le MCP écrive advancementRoot : on le complète en remontant la chaîne d'origines
      if (a.apply !== false) {
        const byId = new Map((actor.items || []).map(i => [i._id, i]));
        const rootFor = (it, seen = new Set()) => {
          const f = it.flags?.dnd5e || {};
          if (f.advancementRoot) return f.advancementRoot;
          if (!f.advancementOrigin) return null;
          const parent = byId.get(f.advancementOrigin.split(".")[0]);
          if (!parent || seen.has(parent._id)) return f.advancementOrigin;
          seen.add(parent._id);
          return rootFor(parent, seen) ?? f.advancementOrigin;
        };
        const ups = (actor.items || []).filter(i => i.flags?.dnd5e?.advancementOrigin && !i.flags?.dnd5e?.advancementRoot)
          .map(i => ({ _id: i._id, "flags.dnd5e.advancementRoot": rootFor(i) }));
        if (ups.length) { await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`, updates: ups, diff: true, modifiedTime: Date.now() }); actor = await findActor(fs, actor._id); }
      }
      const classes = (actor.items || []).filter(i => i.type === "class");
      let root, isNew = false;
      if (inputSource?.uuid) {
        root = await fetchUuid(fs, inputSource.uuid); root.__src = inputSource.uuid; isNew = true;
      } else if (inputSource) {
        const pack = (await packsOf(fs)).find(p => p.id === inputSource.pack);
        if (!pack) throw new Error(message(`Unknown compendium: ${inputSource.pack}`, `Compendium inconnu : ${inputSource.pack}`));
        let id = inputSource.id;
        if (!id && inputSource.name) { const q = norm(inputSource.name); id = (await packIndex(fs, pack)).find(x => norm(x.name) === q || norm(x.name_fr) === q)?._id; }
        if (!id) throw new Error(message(`Not found in ${pack.id}: ${inputSource.name}`, `Introuvable dans ${pack.id} : ${inputSource.name}`));
        root = await fetchUuid(fs, `Compendium.${pack.id}.${pack.type}.${id}`);
        root.__src = `Compendium.${pack.id}.${pack.type}.${id}`; isNew = true;
      } else if (a.item) root = findItem(actor, a.item);
      else throw new Error(message("Specify 'source' (import) or 'item' (class to advance)", "Précise 'source' (import) ou 'item' (classe à faire monter)"));
      // classe d'un compendium du monde (Plutonium) sans aptitude, même reconstruite : classe officielle équivalente
      const notes = [];
      if (isNew) {
        const r = await preferOfficialClass(fs, root, root.__src);
        if (r.note) notes.push(r.note);
        if (r.root !== root) { root = r.root; root.__src = r.src; }
      }
      if (blueprint) {
        const selected = isNew ? root.__src : (root._stats?.compendiumSource || root.flags?.dnd5e?.sourceId);
        if (root.type !== "class" || selected !== blueprint.class_source)
          throw new Error(message(
            `Replay requires the original class source ${blueprint.class_source}; selected ${selected || "unknown"}. Create an empty actor and use replay_from without a different class.`,
            `Le rejeu exige la classe d'origine ${blueprint.class_source} ; source choisie : ${selected || "inconnue"}. Crée un acteur vierge et utilise replay_from sans autre classe.`));
        if (!a.hp && !blueprint.hp_mode && blueprint.level > 1)
          throw new Error(message("Source HP progression is incomplete or mixed: specify hp=avg|max.", "Progression de PV absente ou mixte : précise hp=avg|max."));
        notes.push(...blueprint.warnings);
      }
      // classe Plutonium déjà sur la fiche, importée sans ses aptitudes : avancements reconstruits à enregistrer
      let retro = null;
      if (!isNew && root.type === "class") {
        retro = await retrofitClass(fs, root);
        if (retro) root = Object.assign(retro.item, { _id: root._id });
      }
      if (root.flags?.mcp?.synthesizedAdvancement) notes.push(message(
        `${root.name}: advancements rebuilt from the Plutonium (5etools) data of the world compendiums (features, ability score improvements, subclass…).`,
        `${root.name} : avancements reconstruits depuis les données Plutonium (5etools) des compendiums du monde (aptitudes, améliorations de caractéristique, sous-classe…).`));
      const isClass = root.type === "class";
      const current = isNew ? 0 : Number(root.system?.levels) || 0;
      const charLevel = classes.reduce((t, c) => t + (Number(c.system?.levels) || 0), 0);
      // espèce / historique / don : paliers jusqu'au niveau de personnage actuel (min. 1)
      const target = isClass ? (a.level ?? blueprint?.level ?? current + 1) : Math.max(1, charLevel);
      // le paramètre spells n'est pas exposé par tous les clients : des choix « spells:… » valent spells:"all"
      const wantSpells = a.spells === "all" || Object.keys(effectiveChoices).some(k => k.startsWith("spells:"));
      const onlySpells = isClass && target <= current && wantSpells;
      if (isClass && target <= current && !onlySpells) return out(message(`${root.name} is already level ${current}`, `${root.name} est déjà niveau ${current}`));
      const isFirstClass = isClass && (isNew ? classes.length === 0 : (actor.system?.details?.originalClass ? actor.system.details.originalClass === root._id : classes[0]?._id === root._id));
      const from = isClass ? current + 1 : 0;
      // inclut les avancements de la sous-classe existante
      const { steps, pending, warnings } = onlySpells ? { steps: [], pending: [], warnings: [] }
        : await advPlan(fs, actor, root, { fromLevel: from, toLevel: target, choices: effectiveChoices, isFirstClass, skipStartingEquipment: !!a.skip_starting_equipment, preferMaintained2024: !a.replay_from });
      warnings.unshift(...notes);
      // niveaux déjà acquis d'une classe complétée : aptitudes et maîtrises reconstruites qui manquent sur la fiche
      if (retro && current > 0) {
        const past = { ...root, system: { ...root.system, advancement: retro.added.filter(x => ["ItemGrant", "Trait"].includes(x.type)) } };
        const pp = await advPlan(fs, actor, past, { fromLevel: 1, toLevel: current, choices: effectiveChoices, isFirstClass });
        const owned = new Set((actor.items || []).flatMap(i => [i._stats?.compendiumSource, i.flags?.dnd5e?.sourceId]).filter(Boolean));
        for (const s of pp.steps) if (s.kind === "grant") s.docs = s.docs.filter(d => !owned.has(d.uuid));
        steps.unshift(...pp.steps.filter(s => s.kind !== "grant" || s.docs.length));
        pending.push(...pp.pending); warnings.push(...pp.warnings);
      }
      if (isClass && !onlySpells) {
        const sub = !isNew && (actor.items || []).find(i => i.type === "subclass" && i.system?.classIdentifier === root.system?.identifier);
        // Multiclass feature levels use the *selected class* level; species
        // and background feature levels use *total character* level.
        const descendants = roots => {
          const ids = new Set(roots.filter(Boolean));
          for (let grew = true; grew;) {
            grew = false;
            for (const i of actor.items || []) {
              const parent = i.flags?.dnd5e?.advancementOrigin?.split(".")[0];
              if (parent && ids.has(parent) && !ids.has(i._id)) { ids.add(i._id); grew = true; }
            }
          }
          return ids;
        };
        const classItems = descendants([isNew ? null : root._id, sub?._id]);
        const originItems = descendants((actor.items || []).filter(i => ["race", "background"].includes(i.type)).map(i => i._id));
        for (const it of actor.items || []) {
          if (it._id === root._id || (!classItems.has(it._id) && !originItems.has(it._id))) continue;
          if (!Object.values(it.system?.advancement || {}).some(x => Number(x.level) > 0
            || (x.type === "ItemChoice" && Object.entries(x.configuration?.choices || {}).some(([lv, v]) => Number(lv) > 0 && Number(v?.count ?? v) > 0)))) continue;
          const fromLevel = originItems.has(it._id) && !classItems.has(it._id) ? charLevel + 1 : from;
          const toLevel = originItems.has(it._id) && !classItems.has(it._id) ? charLevel + target - current : target;
          const p2 = await advPlan(fs, actor, it, { fromLevel, toLevel, choices: effectiveChoices, isFirstClass,
            strictRequiredGrants: !a.replay_from && root.system?.source?.rules === "2024" });
          steps.push(...p2.steps); pending.push(...p2.pending); warnings.push(...p2.warnings);
        }
      }
      let spellPlan = null;
      if (wantSpells && isClass && root.system?.spellcasting?.progression && root.system.spellcasting.progression !== "none") {
        spellPlan = await planClassSpells(fs, actor, root, Math.max(target, current), effectiveChoices);
        pending.push(...spellPlan.pending);
      }
      if (pending.length) return out({ choix_requis: pending, rejeu_depuis: blueprint?.actor_id, avertissements: warnings.length ? warnings : undefined, rappel: message("Call 'advance' again with the same parameters + choices { id: value }. Nothing has been applied yet.", "Rappelle 'advance' avec les mêmes paramètres + choices { id: valeur }. Rien n'a encore été appliqué.") });
      if (a.apply === false) return out({ simulation: true, pret: true,
        niveau_actuel: current, niveau_cible: target,
        etapes: steps.map(s => ({ type: s.kind, niveau: s.level, objet: s.item?.name,
          ...(s.kind === "grant" ? { objets_accordes: (s.docs || []).map(d => d.doc?.name || d.uuid) } : {}) })),
        avertissements: warnings });
      // A brand-new actor needs the source's pre-class abilities, not its
      // level-12 final scores. Never overwrite an actor containing items.
      if (blueprint && isNew && isFirstClass && !(actor.items || []).length) {
        const base = Object.fromEntries(Object.entries(blueprint.base_abilities).map(([k, v]) => [`system.abilities.${k}.value`, v]));
        await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...base }], diff: true, modifiedTime: Date.now() });
        actor = await findActor(fs, actor._id);
      }
      const hadClass = (actor.items || []).some(i => i.type === "class") || (await fs.doc("get", "Item", { parentUuid: `Actor.${actor._id}`, query: { type: "class" } })).some(i => i.type === "class");
      const slotsBefore = hadClass ? slotMax(actor) : {};
      const hpBefore = hadClass ? sheet(actor).pv : { max: 0 };   // PV avant (0 sans classe) : les PV gagnés s'ajoutent aux PV courants
      if (isNew) {
        const d = structuredClone(root); delete d._id; delete d.folder; delete d.sort; delete d.ownership; delete d.__src;
        d._stats = { ...(d._stats || {}), compendiumSource: root.__src };
        d.flags = { ...(d.flags || {}), dnd5e: { ...(d.flags?.dnd5e || {}), sourceId: root.__src } };
        if (isClass) d.system.levels = target;
        const [c] = await fs.doc("create", "Item", { parentUuid: `Actor.${actor._id}`, data: [d], modifiedTime: Date.now() });
        root._id = c._id;
        const det = {};
        if (isClass && isFirstClass) det["system.details.originalClass"] = c._id;
        if (root.type === "race") det["system.details.race"] = c._id;
        if (root.type === "background") det["system.details.background"] = c._id;
        if (Object.keys(det).length) await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...det }], diff: true, modifiedTime: Date.now() });
        actor = await findActor(fs, actor._id);
      } else if (isClass) {
        const advDefs = Object.fromEntries((retro?.added || []).map(x => [`system.advancement.${x._id}`, x]));
        await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`, updates: [{ _id: root._id, "system.levels": target, ...advDefs }], modifiedTime: Date.now() });
      }
      const log = await advApply(fs, actor, root._id, steps, { hpMode: a.hp || blueprint?.hp_mode || "avg", isFirstClass });
      if (spellPlan) log.push(message("Spells — ", "Sorts — ") + await applyClassSpells(fs, await findActor(fs, actor._id), spellPlan.step, root._id));
      // Classes preparing after a Long Rest get their whole accessible class list, unprepared (default).
      if (isClass && a.class_spell_list !== false) {
        const access = (await planAccessibleClassSpells(fs, await findActor(fs, actor._id))).filter(e => e.missing.length);
        if (access.length) log.push(...await applyAccessibleClassSpells(fs, await findActor(fs, actor._id), access));
      }
      const castNew = await ensureCastSpells(fs, actor._id);   // sorts des activités « Lancer un sort » (comme Foundry)
      if (castNew.length) log.push(message("Feature spells: ", "Sorts d'aptitude : ") + castNew.join(", "));
      const fresh = await findActor(fs, actor._id);
      let after = sheet(fresh);
      // PV et emplacements de sort gagnés : ajoutés aux valeurs courantes (comme une montée de niveau dans Foundry)
      const upd = {};
      const gain = (after.pv.max || 0) - (hpBefore.max || 0);
      if (gain) {
        const cur = Number(actor.system?.attributes?.hp?.value) || 0;
        upd["system.attributes.hp.value"] = Math.min(after.pv.max, Math.max(0, cur + gain));
      }
      const slotsAfter = slotMax(fresh);
      for (const [k, m] of Object.entries(slotsAfter)) {
        if (k === "pactLevel") continue;
        const d = (Number(m) || 0) - (Number(slotsBefore[k]) || 0);
        if (d > 0) upd[`system.spells.${k}.value`] = Math.min(Number(m), (Number(fresh.system?.spells?.[k]?.value) || 0) + d);
      }
      if (Object.keys(upd).length) {
        await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...upd }], diff: true, modifiedTime: Date.now() });
        after = sheet(await findActor(fs, actor._id));
      }
      return out({ applique: log, rejeu_depuis: blueprint?.actor_id, avertissements: warnings.length ? warnings : undefined, niveau: after.niveau, pv_max: after.pv.max, caracs: after.caracs,
        rappel_sorts: isClass && root.system?.spellcasting?.progression && root.system.spellcasting.progression !== "none" ? message("Select prepared/known spells next (search_compendium + add_from_compendium), as in Foundry.", "Les sorts préparés/connus se choisissent ensuite (search_compendium + add_from_compendium), comme dans Foundry.") : undefined });
    }
    default: throw new Error("Unregistered tool in advancement handler");
  }
}
