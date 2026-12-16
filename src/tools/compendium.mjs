import { searchCompendium } from "../compendium-search.mjs";
import { assertCharacterWriteBoundary } from "../character-write-boundary.mjs";
import { assertBridgeReplyBoundary } from "../chat-privacy.mjs";
import { readDocument } from "../document-read.mjs";
import { resolveImportEntry } from "../edition.mjs";
import { nativeAcquire } from "../native-actions.mjs";
import { message } from "../i18n.mjs";
import { render } from "../paging.mjs";
import { diffUpdates, saveSnapshot } from "../snapshots.mjs";
import { translations, translateDoc, refreshUnits, localizeItem, actorTranslationContext, actorMetricUpdates } from "../dnd5e.mjs";
import { packsOf, packIndex } from "../pack-catalog.mjs";
import { out, findActor, norm } from "../tool-context.mjs";

export async function runCompendium({ fs, session, params, a, rulesAudience, runTool, profile = "legacy", bridgeReplies = false }) {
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
    case "search_compendium": return out(await searchCompendium(fs, a));
    case "get_compendium_entry": return out(await readDocument(fs, { pack: a.pack, id: a.id, path: a.path, translate: true }, { legacyCompendium: true }));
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
      // The MCP only resolves each entry to an exact document; Foundry and dnd5e create it in the headless client
      // (fromCompendium, createWithContents, createScrollFromSpell, applyEnchantment, Cast activity spells).
      const actor = a.actor ? await findActor(fs, a.actor) : null;
      if (!Array.isArray(a.entries) || !a.entries.length || a.entries.length > 50) throw new Error("entries must be an array of 1 to 50 entries");
      const packs = await packsOf(fs);
      const entries = [], missing = [];
      for (const e of a.entries) {
        if (e.levels !== undefined) throw new Error(message("Class levels are applied by dnd5e's advancement manager: use build_actor or progress_actor",
          "Les niveaux de classe passent par le gestionnaire d'avancement de dnd5e : utiliser build_actor ou progress_actor"));
        const common = { quantity: e.quantity, equipped: e.equipped, overrides: e.overrides, enchant: e.enchant };
        if (e.scroll) { entries.push({ ...common, scroll: e.scroll }); continue; }
        if (e.uuid) { entries.push({ ...common, uuid: e.uuid }); continue; }
        const selected = await resolveImportEntry(fs, packs, e, p => packIndex(fs, p));
        if (selected.missing) { missing.push(selected.missing); continue; }
        entries.push({ ...common, uuid: `Compendium.${selected.pack.id}.${selected.pack.type}.${selected.id}` });
      }
      if (!entries.length) throw new Error(message(`Not found in compendium: ${missing.join(", ")}`, `Introuvables dans le compendium : ${missing.join(", ")}`));
      if (!actor) {
        for (const type of ["Item", "Actor"]) assertBridgeReplyBoundary(bridgeReplies, "create_documents", { type });
        await assertCharacterWriteBoundary(fs, "create_documents", { type: "Item", data: [] }, profile);
      }
      const result = await nativeAcquire(session, { actorId: actor?._id ?? null, entries, folder: a.folder });
      if (missing.length) result.notes = [...(result.notes ?? []), message(`Not found in compendium: ${missing.join(", ")}`, `Introuvables dans le compendium : ${missing.join(", ")}`)];
      return out(result);
    }
    default: throw new Error("Unregistered tool in compendium handler");
  }
}
