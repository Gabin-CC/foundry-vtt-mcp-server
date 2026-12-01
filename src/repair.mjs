/**
 * Identifiants invalides dans les données d'objets (Foundry v14 exige 16 caractères alphanumériques).
 * Un seul identifiant invalide (avancement, activité, effet) suffit pour que le navigateur rejette tout
 * l'objet : il disparaît de la fiche alors que le serveur le garde (ex. don « Résilient »).
 *
 * - fixId : remplace un identifiant invalide par un identifiant valide DÉTERMINISTE (même ancien
 *   identifiant -> même nouvel identifiant), pour que compendium et fiches restent cohérents.
 * - sanitizeItemData : corrige un objet avant sa création (import, avancement).
 * - scanAndRepair : outil MJ, contrôle (et corrige sur demande) compendiums du monde, objets du monde et fiches.
 */
import crypto from "node:crypto";
import { diffUpdates, saveSnapshot } from "./snapshots.mjs";
import { message } from "./i18n.mjs";

export const VALID_ID = /^[A-Za-z0-9]{16}$/;

export function fixId(id) {
  if (id == null || VALID_ID.test(id)) return id;
  const alnum = String(id).replace(/[^A-Za-z0-9]/g, "");
  const hash = crypto.createHash("sha1").update(String(id)).digest("hex");
  return alnum.length >= 16 ? alnum.slice(0, 12) + hash.slice(0, 4) : (alnum + hash).slice(0, 16);
}

/** Collections indexées par identifiant (clé = _id) d'un objet dnd5e. */
const KEYED = ["advancement", "activities"];

/** Problèmes d'identifiants d'un objet (source). */
export function idIssues(item) {
  const out = [];
  for (const coll of KEYED) {
    for (const [k, v] of Object.entries(item.system?.[coll] || {})) {
      if (!VALID_ID.test(k) || (v?._id && !VALID_ID.test(v._id))) out.push({ coll, id: k });
    }
  }
  for (const e of item.effects || []) if (e?._id && !VALID_ID.test(e._id)) out.push({ coll: "effects", id: e._id });
  for (const p of item.pages || []) if (p?._id && !VALID_ID.test(p._id)) out.push({ coll: "pages", id: p._id });
  return out;
}

/** Corrige en place les données d'un objet avant création. Renvoie la liste des identifiants changés. */
/** Collection stockée en liste dans certains compendiums (ex. avancements de dnd5e.origins24 / feats24) :
 *  objet indexé par _id, comme Foundry la conserve sur un objet de fiche. Sans conversion, la première
 *  mise à jour « system.advancement.<id>.value » remplace la liste par un objet ne gardant que les valeurs. */
export function keyedCollection(v) {
  if (!Array.isArray(v)) return v;
  const out = {};
  for (const e of v) if (e && typeof e === "object" && e._id) out[e._id] = e;
  return out;
}

export function sanitizeItemData(d) {
  const changed = [];
  for (const coll of KEYED) {
    if (Array.isArray(d.system?.[coll])) { d.system[coll] = keyedCollection(d.system[coll]); changed.push(`${coll}: liste -> objet`); }
    const obj = d.system?.[coll];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    let dirty = false;
    const next = {};
    for (const [k, v] of Object.entries(obj)) {
      const nk = fixId(k);
      if (nk !== k || (v?._id && v._id !== nk)) dirty = true;
      if (nk !== k) changed.push(`${coll}:${k}→${nk}`);
      next[nk] = v && typeof v === "object" ? { ...v, _id: nk } : v;
    }
    if (dirty) d.system[coll] = next;
  }
  const effMap = {};   // ancien identifiant -> nouvel identifiant (effets)
  const remap = (v) => {
    if (Array.isArray(v)) return v.map(remap);
    if (!v || typeof v !== "object") return v;
    const o = { ...v };
    if (o._id && effMap[o._id]) o._id = effMap[o._id];
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === "object") o[k] = remap(o[k]);
    return o;
  };
  // les références peuvent être préfixées du UUID de l'objet (« Item.x.ActiveEffect.y ») : on ne garde que la fin
  const keyOf = v => { const s = String(v ?? ""); return effMap[s] ? s : s.split(".").pop(); };
  for (const e of d.effects || []) if (e?._id && !VALID_ID.test(e._id)) effMap[e._id] = fixId(e._id);
  if (Object.keys(effMap).length) {
    changed.push(...Object.entries(effMap).map(([o, n]) => `effects:${o}→${n}`));
    for (const e of d.effects || []) if (e?._id && effMap[e._id]) e._id = effMap[e._id];
    for (const act of Object.values(d.system?.activities || {})) {
      if (!act?.effects) continue;
      act.effects = remap(act.effects);
      for (const r of act.effects) {
        const k = keyOf(r._id);
        if (effMap[k]) r._id = effMap[k];
        if (r.riders?.effect) r.riders.effect = r.riders.effect.map(x => effMap[keyOf(x)] || x);
      }
    }
    for (const e of d.effects || []) {
      if (e?.origin) { const k = keyOf(e.origin); if (k !== e.origin) e.origin = effMap[k]; }
      if (e?.system?.origin) e.system.origin = remap(e.system.origin);
    }
  }
  for (const p of d.pages || []) if (p?._id && !VALID_ID.test(p._id)) p._id = fixId(p._id);
  return changed;
}

/** Avertissements sur un objet (copie d'acteur ou source) : activité, effet ou avancement vide. */
export function itemWarnings(item, sources = []) {
  const warnings = [];
  const acts = Object.values(item.system?.activities || {});
  const advs = Object.values(item.system?.advancement || {});
  const desc = String(item.system?.description?.value || "");
  if (!acts.length && item.type !== "equipment" && item.type !== "container" && item.type !== "loot"
    && item.type !== "consumable" && item.type !== "tool" && item.type !== "weapon" && item.type !== "armor") {
    warnings.push(message(`no activity (${item.type})`, `aucune activité (${item.type})`));
  }
  for (const s of sources) {
    if (!s || s._id === item._id) continue;
    const sActs = Object.values(s.system?.activities || {}).length;
    const sEff = (s.effects || []).length, sAdv = Object.values(s.system?.advancement || {}).length;
    const eff = (item.effects || []).length, adv = advs.length;
    if (sActs > acts.length) warnings.push(message(`${sActs} ${sActs === 1 ? "activity" : "activities"} in source "${s.name || s._id}", ${acts.length} here`, `${sActs} activité(s) dans la source « ${s.name || s._id} », ${acts.length} ici`));
    if (sEff > eff) warnings.push(message(`${sEff} ${sEff === 1 ? "effect" : "effects"} in source "${s.name || s._id}", ${eff} here`, `${sEff} effet(s) dans la source « ${s.name || s._id} », ${eff} ici`));
    if (sAdv > adv) warnings.push(message(`${sAdv} ${sAdv === 1 ? "advancement" : "advancements"} in source, ${adv} here`, `${sAdv} avancement(s) dans la source, ${adv} ici`));
  }
  if (!acts.length && !(item.effects || []).length && desc.length > 80 && !warnings.length) warnings.push(message("item without activity or effect: can be imported from a compendium", "objet sans activité ni effet : importable depuis un compendium"));
  return [...new Set(warnings)];
}

/** Mise à jour Foundry (renommage des clés invalides : suppression + ajout) pour un objet existant. */
function repairUpdate(item) {
  const up = { _id: item._id };
  let n = 0;
  for (const coll of KEYED) {
    for (const [k, v] of Object.entries(item.system?.[coll] || {})) {
      const nk = fixId(k);
      if (nk === k && (!v?._id || v._id === k)) continue;
      if (nk !== k) up[`system.${coll}.-=${k}`] = null;
      up[`system.${coll}.${nk}`] = { ...v, _id: nk };
      n++;
    }
  }
  return n ? up : null;
}

/**
 * Contrôle les identifiants des objets : compendiums d'objets du monde, objets du monde, objets des fiches.
 * apply=true : corrige avancements et activités (les effets à identifiant invalide sont seulement signalés :
 * l'identifiant d'un document ne peut pas être modifié).
 */
export async function scanAndRepair(fs, { apply = false, actors = true, items = true, packs = true } = {}) {
  const report = { compendiums: [], objets_du_monde: [], fiches: [], effets_a_refaire: [], corriges: 0 };
  const tasks = [];
  const handle = (list, where, opts, bucket) => {
    const ups = [];
    for (const it of list) {
      const iss = idIssues(it);
      if (!iss.length) continue;
      bucket.push({ ou: where, objet: it.name, _id: it._id, ids: iss.map(i => `${i.coll}:${i.id}`) });
      for (const i of iss) if (i.coll === "effects") report.effets_a_refaire.push(`${where} / ${it.name} : ${i.id}`);
      const u = repairUpdate(it);
      if (u) ups.push(u);
    }
    if (ups.length) tasks.push({ list, opts, updates: ups, label: where, count: ups.length });
    return ups;
  };
  if (packs) {
    const world = ((await fs.worldData()).packs || []).filter(p => p.type === "Item" && String(p.id).startsWith("world."));
    for (const p of world) {
      const docs = await fs.doc("get", "Item", { pack: p.id, query: {} });
      handle(docs, p.id, { pack: p.id }, report.compendiums);
    }
  }
  if (items) handle(await fs.doc("get", "Item", { query: {} }), "monde", {}, report.objets_du_monde);
  if (actors) {
    for (const a of await fs.doc("get", "Actor", { query: {} })) {
      const its = await fs.doc("get", "Item", { parentUuid: `Actor.${a._id}`, query: {} });
      const ups = handle(its, a.name, { parentUuid: `Actor.${a._id}` }, report.fiches);
      // références d'avancement des autres objets de la fiche (« objet.avancement ») renommées de la même façon
      if (ups.length) {
        const refUps = [];
        for (const it of its) {
          const f = it.flags?.dnd5e || {}, u = { _id: it._id };
          for (const key of ["advancementOrigin", "advancementRoot"]) {
            const [iid, aid] = String(f[key] || "").split(".");
            if (aid && fixId(aid) !== aid) u[`flags.dnd5e.${key}`] = `${iid}.${fixId(aid)}`;
          }
          if (Object.keys(u).length > 1) refUps.push(u);
        }
        if (refUps.length) tasks.push({ list: its, opts: { parentUuid: `Actor.${a._id}` }, updates: refUps, label: a.name, count: 0 });
      }
    }
  }
  report.total = report.compendiums.length + report.objets_du_monde.length + report.fiches.length;
  report.simulation = !apply;
  if (apply && tasks.length) {
    // Plan the entire migration and capture all originals before any Foundry mutation.
    const ops = tasks.map(t => {
      const diff = diffUpdates(t.list, t.updates);
      if (diff.entries.length !== t.updates.length)
        throw new Error(message(`Item ID repair aborted: cannot snapshot every update in ${t.label}`,
          `Réparation des identifiants d'objets interrompue : impossible de sauvegarder toutes les mises à jour dans ${t.label}`));
      return { action: "update", type: "Item", ...(t.opts.pack ? { pack: t.opts.pack } : {}),
        ...(t.opts.parentUuid ? { parent: t.opts.parentUuid } : {}), entries: diff.entries };
    });
    const snapshot = await saveSnapshot(fs, "gm_check_ids", "Item ID repair", ops);
    if (!snapshot) throw new Error(message("Item ID repair aborted: no recovery snapshot was created",
      "Réparation des identifiants d'objets interrompue : aucun instantané de restauration créé"));
    report.instantane = snapshot;
    for (const task of tasks) {
      for (let i = 0; i < task.updates.length; i += 50) {
        await fs.doc("update", "Item", { ...task.opts, updates: task.updates.slice(i, i + 50),
          diff: true, modifiedTime: Date.now() });
      }
      report.corriges += task.count;
    }
  }
  return report;
}

/**
 * _id fournis pour les documents principaux d'une création : un _id valide (16 alphanumériques) et libre
 * est conservé (keepId) ; un _id invalide, déjà pris ou en double est retiré (Foundry en génère un).
 * `taken` : identifiants déjà présents dans la collection cible. Modifie `data` sur place.
 */
export function planKeepIds(data, taken) {
  const used = new Set(taken || []);
  const dropped = [];
  let keepId = false;
  for (const d of data || []) {
    if (!d || typeof d !== "object" || !("_id" in d)) continue;
    const id = d._id;
    if (typeof id === "string" && /^[A-Za-z0-9]{16}$/.test(id) && !used.has(id)) { used.add(id); keepId = true; continue; }
    if (id != null && id !== "") dropped.push(String(id));
    delete d._id;
  }
  return { keepId, dropped };
}
