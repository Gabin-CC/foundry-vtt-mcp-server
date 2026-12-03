import { fetchUuid, spellLists } from "../advancement.mjs";
import { ensureCastSpells } from "../cast.mjs";
import { sanitizeItemData } from "../repair.mjs";
import { applyPatches } from "../patches.mjs";
import { resolveImportEntry } from "../edition.mjs";
import { message } from "../i18n.mjs";
import { scrollFromSpell } from "../scroll.mjs";
import { render } from "../paging.mjs";
import { diffUpdates, saveSnapshot } from "../snapshots.mjs";
import { translations, translateDoc, refreshUnits, localizeItem, actorTranslationContext, actorMetricUpdates } from "../dnd5e.mjs";
import { isStub, limitedError } from "../access.mjs";
import { packsOf, packIndex } from "../pack-catalog.mjs";
import { getPath, out, findActor, applyOverrides, randomId, norm, setPath } from "../tool-context.mjs";

export async function runCompendium({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "list_packs": {
      const packs = (await packsOf(fs)).filter(p => !a.type || p.type === a.type);
      const res = [];
      for (const p of packs) res.push({ id: p.id, nom: p.label, type: p.type,
        // Read-only diagnostic for Foundry 14 compendium-owner changes.
        packageName: p.packageName ?? null,
        entrees: p.index?.length ?? null, fr: !!(await translations(p.id)) });
      return out(res);
    }
    case "diagnose_2024_sources": {
      const w = await fs.worldData();
      const ids = new Set(["dnd5e.content24", "dnd5e.rules", "dnd5e.classes24",
        "dnd5e.feats24", "dnd5e.spells24", "world.sors"]);
      const compendiums = (w.packs || []).filter(p => ids.has(p.id))
        .map(p => ({ id: p.id, type: p.type, packageName: p.packageName ?? null,
          entrees: p.index?.length ?? null }));
      const classes = ["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard"];
      let journal;
      try {
        const docs = await fs.doc("get", "JournalEntry", {
          pack: "dnd5e.content24", query: { _id: "phbSpells0000000" } });
        const found = (Array.isArray(docs) ? docs : []).find(j => j._id === "phbSpells0000000");
        const pages = Array.isArray(found?.pages) ? found.pages : Object.values(found?.pages || {});
        journal = { documents: Array.isArray(docs) ? docs.length : null,
          trouve: !!found, pages: pages.length,
          listes: classes.map(id => ({ classe: id, sorts: pages.filter(pg => pg.type === "spells" &&
            pg.system?.type === "class" && pg.system?.identifier === id)
            .reduce((n, pg) => n + (pg.system?.spells?.length || 0), 0) })) };
      } catch (e) { journal = { erreur: String(e.message || e).slice(0, 300) }; }
      let interpretees;
      try {
        const lists = await spellLists(fs);
        interpretees = classes.map(id => ({ classe: id, sorts: lists.get(`class:${id}`)?.size || 0 }));
      } catch (e) { interpretees = { erreur: String(e.message || e).slice(0, 300) }; }
      return out({ monde: fs.world?.id ?? null, compendiums, journal, listes_interpretees: interpretees });
    }
    case "search_compendium": {
      const q = norm(a.query);
      const packs = (await packsOf(fs)).filter(p => !a.pack || p.id === a.pack);
      // priorité 2024 : à score égal, une entrée « 2024 » (monde ou dnd5e.*24) passe avant une version 2014
      const rank = e => (String(e.system?.source?.rules || e.flags?.plutonium?.source || "") === "2024" ? 0 : 1);
      const packRank = id => /24$/.test(String(id)) ? 0 : 1;
      const hits = [];
      for (const p of packs) {
        for (const e of await packIndex(fs, p)) {
          if (a.item_type && e.type !== a.item_type) continue;
          if (a.level != null && e.system?.level !== a.level) continue;
          const nf = norm(e.name_fr), ne = norm(e.name);
          const score = nf === q || ne === q ? 3 : nf.startsWith(q) || ne.startsWith(q) ? 2 : nf.includes(q) || ne.includes(q) ? 1 : 0;
          if (score) hits.push({ score, pack: p.id, _id: e._id, nom: e.name_fr || e.name, nom_en: e.name, type: e.type, niveau: e.system?.level, rarete: e.system?.rarity || undefined,
            _r: rank(e), _p: packRank(p.id) });
        }
      }
      hits.sort((x, y) => y.score - x.score || x._r - y._r || x._p - y._p || x.nom.localeCompare(y.nom));
      const rules = hits.length && hits[0]._r === 0 && hits.some(h => h._r === 1)
        ? message("2024 preferred (a 2014 version also exists)", "2024 privilégié (une version 2014 existe aussi)") : undefined;
      return out({ total: hits.length, ...(rules ? { note: rules } : {}),
        resultats: hits.slice(0, a.limit || 25).map(({ score, _r, _p, ...h }) => h) });
    }
    case "get_compendium_entry": {
      const pack = (await packsOf(fs)).find(p => p.id === a.pack);
      if (!pack) return out(message(`Unknown compendium: ${a.pack}`, `Compendium inconnu : ${a.pack}`));
      const d = (await fs.doc("get", pack.type, { pack: pack.id, query: { _id: a.id } })).find(x => x._id === a.id);
      if (!d) return out(message("Entry not found", "Entrée introuvable"));
      if (isStub(d) && a.path && !(a.path.split(".")[0] in d)) throw limitedError(d.name);
      return out(getPath(await translateDoc(pack.id, d), a.path));
    }
    case "localize_actor": {
      const act = await findActor(fs, a.actor);
      await refreshUnits(fs);
      const items = await fs.doc("get", "Item", { parentUuid: `Actor.${act._id}`, query: {} });
      const updates = [], noms = [], effUps = [];
      // acteur venu d'un compendium d'acteurs (monstre…) : ses objets se traduisent par l'entrée de l'acteur source
      const actorCtx = await actorTranslationContext(act, fs);
      for (const it of items) {
        const fromActor = actorCtx?.forItem(it);
        const up = await localizeItem(it, fs, fromActor ? { entry: fromActor.entry, sourceEffects: fromActor.sourceEffects } : {});
        if (up.__effects) { effUps.push([it._id, up.__effects]); noms.push(`${up.name || it.name} : ${up.__effects.length} effet(s)`); }
        if (Object.keys(up).length) { updates.push({ _id: it._id, ...up }); noms.push(up.name ? `${it.name} → ${up.name}` : `${it.name} (${up["system.description.value"] ? "description" : up["system.materials.value"] ? "composantes" : "unités"})`); }
      }
      const aup = actorMetricUpdates(act);
      // avant/après de chaque champ (aperçu en simulation, instantané de restauration sinon)
      const itemDiff = diffUpdates(items, updates);
      const actorDiff = diffUpdates([act], Object.keys(aup).length ? [{ _id: act._id, ...aup }] : []);
      const effDiffs = effUps.map(([iid, eu]) => [iid, diffUpdates(items.find(i => i._id === iid)?.effects || [], eu)]);
      if (a.dry_run) return out({ acteur: act.name, simulation: true, objets: itemDiff.preview, acteur_modifie: actorDiff.preview,
        effets: effDiffs.flatMap(([iid, d]) => d.preview.map(p => ({ objet: iid, ...p }))) });
      let snap = null;
      if (!a.dry_run) {
        snap = await saveSnapshot(fs, "localize_actor", `traduction/unités de ${act.name}`, [
          { action: "update", type: "Item", parent: `Actor.${act._id}`, entries: itemDiff.entries },
          { action: "update", type: "Actor", entries: actorDiff.entries },
          ...effDiffs.map(([iid, d]) => ({ action: "update", type: "ActiveEffect", parent: `Actor.${act._id}.Item.${iid}`, entries: d.entries }))]);
        for (let i = 0; i < updates.length; i += 50) await fs.doc("update", "Item", { parentUuid: `Actor.${act._id}`, updates: updates.slice(i, i + 50), diff: true, recursive: true, modifiedTime: Date.now(), render: true });
        if (Object.keys(aup).length) await fs.doc("update", "Actor", { updates: [{ _id: act._id, ...aup }], diff: true, recursive: true, modifiedTime: Date.now(), render: true });
        for (const [iid, eu] of effUps)
          await fs.doc("update", "ActiveEffect", { parentUuid: `Actor.${act._id}.Item.${iid}`, updates: eu, diff: true, recursive: true, modifiedTime: Date.now(), render: true });
      }
      return out({ acteur: act.name, objets_modifies: updates.length, effets_modifies: effUps.reduce((n, [, e]) => n + e.length, 0), acteur_modifie: Object.keys(aup), detail: noms, simulation: !!a.dry_run, instantane: snap || undefined });
    }
    case "add_from_compendium": {
      const actor = a.actor ? await findActor(fs, a.actor) : null;
      const packs = await packsOf(fs);
      const byType = {};
      const missing = [], enchants = [], notes0 = [];
      for (const e of a.entries) {
        if (e.scroll) {
          const d = await scrollFromSpell(fs, e.scroll);
          if (e.quantity != null) d.system.quantity = e.quantity;
          for (const [k, v] of Object.entries(e.overrides || {})) setPath(d, k, v);
          (byType.Item ??= []).push(d);
          continue;
        }
        if (e.uuid) {
          const d = structuredClone(await fetchUuid(fs, e.uuid));
          delete d._id; delete d.folder; delete d.sort; delete d.ownership;
          d._stats = { ...(d._stats || {}), compendiumSource: e.uuid };
          if (e.quantity != null && d.system) d.system.quantity = e.quantity;
          if (e.equipped != null && d.system) d.system.equipped = e.equipped;
          delete d.__pack;
          applyOverrides(d, e.overrides);
          const t = d.items || d.prototypeToken ? "Actor" : "Item";
          (byType[t] ??= []).push(d);
          if (e.enchant) { d._id = randomId(); enchants.push({ type: t, id: d._id, ...e.enchant }); }
          continue;
        }
        const selected = await resolveImportEntry(fs, packs, e, p => packIndex(fs, p));
        if (selected.missing) { missing.push(selected.missing); continue; }
        const { pack, source: src, id } = selected;
        const d = await translateDoc(pack.id, src);
        delete d._id; delete d.folder; delete d.sort; delete d.ownership;
        d._stats = { ...(d._stats || {}), compendiumSource: `Compendium.${pack.id}.${pack.type}.${id}` };
        if (e.quantity != null && d.system) d.system.quantity = e.quantity;
        if (e.equipped != null && d.system) d.system.equipped = e.equipped;
        if (d.type === "class" && e.levels) {
          d.system.levels = e.levels;
          const isFirst = !(actor?.items || []).some(i => i.type === "class");
          const advList = Array.isArray(d.system.advancement) ? d.system.advancement : Object.values(d.system.advancement || {});
          const hpAdv = advList.find(x => x.type === "HitPoints");
          if (hpAdv) { hpAdv.value = {}; for (let l = 1; l <= e.levels; l++) hpAdv.value[l] = l === 1 && isFirst ? "max" : "avg"; }
          if (isFirst && actor) {
            const saves = advList.filter(x => x.type === "Trait" && (x.level ?? 1) <= 1)
              .flatMap(x => x.configuration?.grants || []).filter(g => g.startsWith("saves:")).map(g => g.split(":")[1]);
            if (saves.length) {
              await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...Object.fromEntries(saves.map(k => [`system.abilities.${k}.proficient`, 1])) }], diff: true, modifiedTime: Date.now() });
              e._note = `Sauvegardes maîtrisées : ${saves.join(", ")}`;
            }
          }
        }
        applyOverrides(d, e.overrides);
        (byType[pack.type] ??= []).push(d);
        if (e.enchant) { d._id = randomId(); enchants.push({ type: pack.type, id: d._id, ...e.enchant }); }
      }
      for (const list of Object.values(byType)) for (const d of list) if (d.system) {
        const r = applyPatches(d);   // entrées de compendium à structure incomplète (cantrips d'arme…)
        Object.keys(d).forEach(k => delete d[k]); Object.assign(d, r.doc);
        sanitizeItemData(d);
        if (actor && d.system.container) d.system.container = null;
        if (r.appliques.length) notes0.push(`${d.name} : ${r.appliques.join(", ")}`);
      }
      const created = [], createdBy = {};
      for (const [type, data] of Object.entries(byType)) {
        if (actor && type !== "Item") throw new Error(message(`Cannot add a ${type} to an actor`, `Impossible d'ajouter un ${type} à un acteur`));
        if (!actor && a.folder) data.forEach(d => d.folder = a.folder);
        const r = await fs.doc("create", type, { data, keepId: data.some(d => d._id), modifiedTime: Date.now(), ...(actor ? { parentUuid: `Actor.${actor._id}` } : {}) });
        createdBy[type] = r;
        created.push(...r.map(x => ({ _id: x._id, nom: x.name, type: x.type })));
      }
      // Enchantements : équivalent d'EnchantActivity#applyEnchantment de dnd5e (copie de l'effet
      // d'enchantement sur l'objet cible, activé, origin = l'activité source).
      for (const en of enchants) {
        // Foundry ne renvoie pas forcément les documents créés dans l'ordre envoyé : on retrouve la cible par son _id
        const target = (createdBy[en.type] || []).find(x => x._id === en.id);
        if (!target || en.type !== "Item") continue;
        const src = await fetchUuid(fs, en.uuid);
        const acts = Object.values(src.system?.activities || {}).filter(x => x.type === "enchant");
        const q = norm(String(en.effect || ""));
        const pool = (src.effects || []).filter(x => x.type === "enchantment" && acts.some(ac => (ac.effects || []).some(r => r._id === x._id)));
        const eff = pool.find(x => x._id === en.effect) || pool.find(x => norm(x.name) === q) || pool.find(x => q && norm(x.name).endsWith(q))
          || (pool.length === 1 ? pool[0] : null);
        if (!eff) throw new Error(message(`Enchantment "${en.effect}" not found in ${en.uuid} (available: ${pool.map(x => x.name).join(", ")})`, `Enchantement « ${en.effect} » introuvable dans ${en.uuid} (disponibles : ${pool.map(x => x.name).join(", ")})`));
        const act = acts.find(ac => (ac.effects || []).some(r => r._id === eff._id));
        const ed = structuredClone(eff); delete ed._id; delete ed._stats; delete ed.folder;
        // gabarit de nom en mots anglais (« {} of the War Mage, +1 ») : la traduction ne couvre pas les changements ;
        // on prend le nom traduit de l'enchantement s'il commence par le nom de l'objet (« Baguette du mage de guerre +1 »).
        for (const ch of ed.system?.changes || []) {
          if (ch.key !== "name" || typeof ch.value !== "string" || !ch.value.includes("{}")) continue;
          const words = ch.value.replace("{}", "").replace(/[+\d\s,()-]/g, "");
          const base = String(target.name || "");
          if (words && eff.name && base && eff.name.toLowerCase().startsWith(base.toLowerCase())) ch.value = "{}" + eff.name.slice(base.length);
        }
        // dnd5e 6 / Foundry v14 : l'origine d'un enchantement appliqué est system.origin.activity
        ed.disabled = false;
        // DAE (si actif) rattache la clé « name » à « token.name » (phase finale) et écarte alors le
        // changement de nom de l'objet (« {} +2 ») : phaseStamped lui fait respecter la phase de dnd5e.
        ed.flags = { ...(ed.flags || {}), dnd5e: { ...(ed.flags?.dnd5e || {}), enchantmentProfile: eff._id }, dae: { ...(ed.flags?.dae || {}), phaseStamped: true } };
        ed.system = { ...(ed.system || {}), origin: { ...(ed.system?.origin || {}), activity: `${en.uuid}.Activity.${act._id}`, profile: eff._id } };
        const parentUuid = actor ? `Actor.${actor._id}.Item.${target._id}` : `Item.${target._id}`;
        const [ench] = await fs.doc("create", "ActiveEffect", { parentUuid, data: [ed], modifiedTime: Date.now() });
        // « riders » du profil d'enchantement (dnd5e : EnchantmentData, à la création de l'enchantement, côté
        // navigateur) : effets et activités de l'objet source recopiés sur l'objet enchanté, dépendants de l'enchantement.
        const profile = (act.effects || []).find(r => r._id === eff._id) || {};
        const riderEffects = [];
        for (const id of profile.riders?.effect || []) {
          const se = (src.effects || []).find(x => x._id === id);
          if (!se || (se.type && se.type !== "base")) continue;
          const r = structuredClone(se); delete r._id; delete r._stats; delete r.folder;
          if (r.flags?.dnd5e) delete r.flags.dnd5e.rider;
          r.system = { ...(r.system || {}), origin: { ...(ed.system?.origin || {}) } };
          r.flags = { ...(r.flags || {}), dnd5e: { ...(r.flags?.dnd5e || {}), dependentOn: ench?._id } };
          riderEffects.push(r);
        }
        if (riderEffects.length) await fs.doc("create", "ActiveEffect", { parentUuid, data: riderEffects, modifiedTime: Date.now() });
        const riderActs = {};
        for (const id of profile.riders?.activity || []) {
          const sa = src.system?.activities?.[id];
          if (!sa) continue;
          const na = structuredClone(sa); na._id = randomId();
          na.flags = { ...(na.flags || {}), dnd5e: { ...(na.flags?.dnd5e || {}), dependentOn: ench?._id } };
          riderActs[na._id] = na;
        }
        if (Object.keys(riderActs).length) await fs.doc("update", "Item", { parentUuid: actor ? `Actor.${actor._id}` : undefined,
          updates: [{ _id: target._id, ...Object.fromEntries(Object.entries(riderActs).map(([k, v]) => [`system.activities.${k}`, v])) }], diff: true, modifiedTime: Date.now() });
        const c = created.find(x => x._id === target._id); if (c) c.enchantement = eff.name;
      }
      const notes = [...notes0, ...a.entries.map(e => e._note).filter(Boolean)];
      if (created.some(c => c.type === "class")) notes.push(message(
        "Level-up wizard not run (headless): add class features, chosen skills and proficiencies using search_compendium/add_from_compendium/update_documents.",
        "Assistant de niveau non exécuté (headless) : ajoute aptitudes de classe, compétences et maîtrises au choix via search_compendium/add_from_compendium/update_documents."));
      if (missing.length) notes.push(message(`Not found in compendium: ${missing.join(", ")}`, `Introuvables dans le compendium : ${missing.join(", ")}`));
      if (actor) { const cn = await ensureCastSpells(fs, actor._id); if (cn.length) notes.push(message(`Feature spells added: ${cn.join(", ")}`, "Sorts d'aptitude ajoutés : " + cn.join(", "))); }
      return out({ ajoutes: created, a: actor ? actor.name : "monde", notes });
    }
    default: throw new Error("Unregistered tool in compendium handler");
  }
}
