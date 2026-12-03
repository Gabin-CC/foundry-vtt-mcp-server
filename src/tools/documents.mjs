import { chatTimestamp, compareChatMessages } from "../chat-history.mjs";
import { GM_ROLE } from "../gm.mjs";
import { sanitizeItemData, itemWarnings, planKeepIds } from "../repair.mjs";
import { message } from "../i18n.mjs";
import { render, nextPage, scopeForCursor, MAX_OUT } from "../paging.mjs";
import { diffUpdates, saveSnapshot, currentDocs } from "../snapshots.mjs";
import { currentRulesCursorScope } from "../rules-api.mjs";
import { isStub, limitedError } from "../access.mjs";
import { ROLES, getPath, out, pick, matches, parentOpt, norm, pageOwner } from "../tool-context.mjs";

export async function runDocuments({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "world_info": {
      const users = await fs.doc("get", "User", { query: {} });
      return out({ world: { id: fs.world.id, title: fs.world.title, system: fs.world.system, coreVersion: fs.world.coreVersion },
        connecte_en_tant_que: { ...fs.user, role: ROLES[fs.user.role] },
        utilisateurs: users.map(u => ({ _id: u._id, name: u.name, role: ROLES[u.role], character: u.character })) });
    }
    case "list_documents": {
      const incrementalChat = a.since_timestamp !== undefined;
      if (incrementalChat && (a.type !== "ChatMessage" || typeof a.since_timestamp !== "number" ||
          !Number.isFinite(a.since_timestamp) || a.since_timestamp < 0)) {
        throw new Error("since_timestamp requires ChatMessage and a non-negative finite Unix timestamp (ms)");
      }
      const query = incrementalChat ? { timestamp: { $gte: a.since_timestamp } } : {};
      let docs = await fs.doc("get", a.type, { query, ...parentOpt(a.parent, a.pack) });
      // Also enforce the filter locally: Foundry v14 may silently ignore $gte.
      if (incrementalChat) docs = docs.filter(d => (chatTimestamp(d) ?? -1) >= a.since_timestamp);
      if (a.name_contains) docs = docs.filter(d => (d.name || "").toLowerCase().includes(a.name_contains.toLowerCase()));
      if (a.filter) docs = docs.filter(d => matches(d, a.filter));
      // pagination stable : ordre par _id (ordre de Foundry), curseur = dernier _id renvoyé (insensible aux
      // créations/suppressions entre deux pages) ou offset ; la page s'arrête avant de dépasser la taille max.
      docs.sort(incrementalChat ? compareChatMessages : (x, y) => (x._id < y._id ? -1 : x._id > y._id ? 1 : 0));
      const total = docs.length;
      const latestTimestamp = incrementalChat ? docs.reduce((t, d) => Math.max(t, chatTimestamp(d) ?? -1), -1) : -1;
      const fields = a.fields?.length ? a.fields : incrementalChat
        ? ["timestamp", "_stats.createdTime", "user", "whisper", "content"] : ["name", "type", "folder"];
      let start = Math.max(0, Number(a.offset) || 0);
      if (a.cursor) {
        if (incrementalChat) {
          const match = /^t:(\d+):([A-Za-z0-9]+)$/.exec(a.cursor);
          if (!match) throw new Error("Invalid incremental ChatMessage cursor");
          const t = Number(match[1]), id = match[2];
          start = docs.findIndex(d => chatTimestamp(d) > t || (chatTimestamp(d) === t && d._id > id));
        } else start = docs.findIndex(d => d._id > a.cursor);
        if (start < 0) start = total;
      }
      const limit = Math.max(1, Math.min(Number(a.limit) || 200, 5000));
      const page = [];
      let size = 200;
      for (let i = start; i < total && page.length < limit; i++) {
        const p = pick(docs[i], fields), n = JSON.stringify(p, null, 1).length + 3;
        if (page.length && size + n > MAX_OUT * 0.9) break;
        page.push(p); size += n;
      }
      const end = start + page.length;
      return out({ total, offset: start, count: page.length,
        next_cursor: end < total ? incrementalChat
          ? `t:${chatTimestamp(docs[end - 1])}:${docs[end - 1]._id}` : page.at(-1)._id : null,
        next_offset: end < total ? end : null, documents: page,
        ...(incrementalChat ? { latest_timestamp: latestTimestamp < 0 ? null : latestTimestamp } : {}) });
    }
    case "next_page": {
      const owner = pageOwner(fs, rulesAudience);
      const storedScope = scopeForCursor(a.cursor, owner);
      if (storedScope === null && Number(fs.user?.role) < GM_ROLE)
        throw new Error(message("Cached world pages cannot be reauthorized after ownership changes; use list_documents with next_cursor or get_document with path.", "Les pages du monde en cache ne peuvent pas être réautorisées après un changement de droits ; utilise list_documents avec next_cursor ou get_document avec path."));
      const scope = storedScope === null ? null : await currentRulesCursorScope();
      return out(nextPage(a.cursor, owner, scope), scope);
    }
    case "get_document": {
      // le filtre _id n'est pas appliqué par Foundry sur les collections embarquées : on filtre ici
      const d = (await fs.doc("get", a.type, { query: { _id: a.id }, ...parentOpt(a.parent, a.pack) })).find(x => x._id === a.id);
      if (!d) return out(message(`Not found: ${a.type} ${a.id}`, `Introuvable : ${a.type} ${a.id}`));
      if (isStub(d) && a.path && !(a.path.split(".")[0] in d)) throw limitedError(d.name);
      return out(getPath(d, a.path));
    }
    case "create_documents": {
      // comme un import de compendium : identifiants d'avancement/activité/effet corrigés avant création
      // (Foundry v14 exige 16 alphanumériques ; un seul identifiant invalide fait disparaître l'objet de la fiche).
      const changed = [];
      const seen = new Set();
      const eachItem = (obj, fn) => {
        if (!obj || typeof obj !== "object" || seen.has(obj)) return;
        seen.add(obj);
        if (obj.system) fn(obj);
        for (const it of obj.items || []) eachItem(it, fn);
        for (const e of obj.effects || []) eachItem(e, fn);
        for (const p of obj.pages || []) eachItem(p, fn);
      };
      for (const d of a.data) eachItem(d, x => changed.push(...sanitizeItemData(x)));
      // _id fournis des documents principaux : conservés s'ils sont valides et libres (monde comme compendium)
      const askedIds = a.data.map(d => d?._id).filter(id => typeof id === "string" && /^[A-Za-z0-9]{16}$/.test(id));
      const taken = askedIds.length ? (await currentDocs(fs, { type: a.type, pack: a.pack, parent: a.parent }, askedIds)).map(d => d._id) : [];
      const ids = planKeepIds(a.data, taken);
      const r = await fs.doc("create", a.type, { data: a.data, ...(ids.keepId ? { keepId: true } : {}), modifiedTime: Date.now(), render: true, renderSheet: false, ...parentOpt(a.parent, a.pack) });
      // objets créés sans activité ni effet (typiquement écrits à la main) : proposer une source de compendium
      const warns = [];
      if (a.type === "Item" || a.type === "Actor") {
        const created = Array.isArray(r) ? r : [r];
        const pools = {};
        const fill = async p => { if (!pools[p]) { try { pools[p] = await fs.doc("get", "Item", { pack: p, query: {}, index: true, indexFields: ["name"] }); } catch { pools[p] = []; } } return pools[p]; };
        for (const d of created) {
          // acteur : seuls ses objets sont contrôlés (« aucune activité » ne concerne pas l'acteur lui-même)
          for (const it of (a.type === "Actor" ? (d.items || []) : [d])) {
            const w0 = itemWarnings(it);
            if (!w0.length) continue;
            const byName = [];
            for (const p of (a.warn_packs || ["world.capacites-de-classe", "world.sors", "world.objets", "world.dons", "world.classes-and-sous-classes", "dnd5e.classes24", "dnd5e.spells24", "dnd5e.equipment24"])) {
              if (byName.length) break;
              const hit = (await fill(p)).filter(x => norm(x.name) === norm(it.name));
              if (hit.length) byName.push({ pack: p, _id: hit[0]._id, name: it.name, type: hit[0].type });
            }
            const label = `${it.name} (${it.type}) : ${w0.join(", ")}`;
            if (byName.length) warns.push(message(`${label} — possible source: ${byName.map(b => `${b.pack}.${b.type}.${b._id}`).join(", ")} (add_from_compendium {pack, id} or gm_sync_items)`, `${label} — source possible : ${byName.map(b => `${b.pack}.${b.type}.${b._id}`).join(", ")} (add_from_compendium {pack, id} ou gm_sync_items)`));
            else if (w0.some(w => w.includes(message("no activity", "aucune activité")))) warns.push(label);
          }
        }
      }
      return out({ crees: r.map(d => ({ _id: d._id, name: d.name })),
        ...(changed.length ? { identifiants_corriges: [...new Set(changed)] } : {}),
        ...(ids.dropped.length ? { _id_ignores: ids.dropped } : {}),
        ...(warns.length ? { a_verifier: warns } : {}) });
    }
    case "update_documents": {
      const o = { type: a.type, pack: a.pack, parent: a.parent };
      const diff = diffUpdates(await currentDocs(fs, o, a.updates.map(u => u._id)), a.updates);
      if (a.dry_run) return out({ simulation: true, documents: diff.preview });
      if (diff.preview.some(p => p.erreur)) throw new Error(message(
        "Document update aborted: original document unavailable for snapshot",
        "Mise à jour des documents interrompue : document d'origine introuvable pour l'instantané"));
      if (!diff.entries.length) return out({ modifies: 0, resultat: [], note: message("No changes necessary", "Aucune modification nécessaire") });
      const snap = await saveSnapshot(fs, "update_documents", `${a.type} : ${diff.entries.map(e => e.nom || e._id).slice(0, 5).join(", ")}${diff.entries.length > 5 ? "…" : ""}`, [{ action: "update", ...o, entries: diff.entries }]);
      if (!snap) throw new Error(message("Document update aborted: no recovery snapshot was created",
        "Mise à jour des documents interrompue : aucun instantané de restauration créé"));
      const r = await fs.doc("update", a.type, { updates: a.updates, diff: true, recursive: true, modifiedTime: Date.now(), render: true, ...parentOpt(a.parent, a.pack) });
      return out({ modifies: r.length, instantane: snap, resultat: r });
    }
    case "delete_documents": {
      const o = { type: a.type, pack: a.pack, parent: a.parent };
      const docs = await currentDocs(fs, o, a.ids);
      if (a.dry_run) return out({ simulation: true, seraient_supprimes: docs.map(d => ({ _id: d._id, nom: d.name, type: d.type })), introuvables: a.ids.filter(id => !docs.some(d => d._id === id)) });
      if (docs.length !== new Set(a.ids).size) throw new Error(message(
        "Document deletion aborted: original document unavailable for snapshot",
        "Suppression des documents interrompue : document d'origine introuvable pour l'instantané"));
      const snap = await saveSnapshot(fs, "delete_documents", `suppression ${a.type} : ${docs.map(d => d.name || d._id).slice(0, 5).join(", ")}`, [{ action: "delete", ...o, docs }]);
      if (!snap) throw new Error(message("Document deletion aborted: no recovery snapshot was created",
        "Suppression des documents interrompue : aucun instantané de restauration créé"));
      const r = await fs.doc("delete", a.type, { ids: a.ids, modifiedTime: Date.now(), render: true, ...parentOpt(a.parent, a.pack) });
      return out({ supprimes: r, instantane: snap });
    }
    default: throw new Error("Unregistered tool in documents handler");
  }
}
