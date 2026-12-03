import { message } from "../i18n.mjs";
import { resolveTarget, propose } from "../targets.mjs";
import { actorRollData, spentAfterRest } from "../uses.mjs";
import { rollFormula, derive, checkBonus, sheet, slotMax, useItem, withEffects } from "../dnd5e.mjs";
import { num0, out, findActor, findItem, postChat, esc } from "../tool-context.mjs";

export async function runCombat({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "roll": {
      const actor = a.actor ? await findActor(fs, a.actor) : null;
      const r = rollFormula(a.formula, { flavor: a.flavor });
      await postChat(fs, { actor, flavor: a.flavor || a.formula, rolls: [r], mode: a.mode });
      return out({ total: r.total, formule: r.formula, des: r.dice });
    }
    case "check": {
      const actor = await findActor(fs, a.actor);
      const { bonus, label } = checkBonus(actor, a.kind, a.key);
      const d20 = a.advantage && !a.disadvantage ? "2d20kh1" : a.disadvantage && !a.advantage ? "2d20kl1" : "1d20";
      const r = rollFormula(`${d20}${bonus >= 0 ? "+" : ""}${bonus}`, { flavor: label });
      const flavor = `${label}${a.advantage ? " (avantage)" : a.disadvantage ? " (désavantage)" : ""}`;
      await postChat(fs, { actor, flavor, rolls: [r], mode: a.mode });
      if (a.kind === "initiative") {
        const combats = await fs.doc("get", "Combat", { query: {} });
        for (const c of combats.filter(c => c.active)) {
          const cb = (c.combatants || []).find(x => x.actorId === actor._id);
          if (cb) await fs.doc("update", "Combatant", { parentUuid: `Combat.${c._id}`, updates: [{ _id: cb._id, initiative: r.total }], modifiedTime: Date.now() });
        }
      }
      return out({ jet: flavor, total: r.total, formule: r.formula, des: r.dice });
    }
    case "use_item": {
      const actor = await findActor(fs, a.actor);
      const item = findItem(actor, a.item);
      const tgts = [];
      for (const ref of (typeof a.targets === "string" ? [a.targets] : a.targets || [])) tgts.push(await resolveTarget(session, ref));   // erreurs avant toute consommation
      const res = useItem(actor, item, { activityId: a.activity, slotLevel: a.slot_level, advantage: a.advantage, disadvantage: a.disadvantage, consume: a.consume !== false, versatile: a.versatile });
      // activité sur soi (portée/cible « soi ») avec effets : proposée à l'acteur lui-même, sans exiger targets
      const selfTarget = !tgts.length && res.activity?.self && res.activity.effects.length;
      if (selfTarget) tgts.push(await resolveTarget(session, `Actor.${actor._id}`));
      const prop = tgts.length ? await propose(session, { attacker: actor, item, res, targets: tgts, mode: a.mode }) : null;
      if (prop) { res.rolls.push(...prop.saveRolls); for (const r of prop.rows) res.lignes.push(`${r.cible} : ${[r.attaque, r.sauvegarde].filter(Boolean).join(" ; ") || "ciblé"}`); }
      if (Object.keys(res.actorUpdate).length) await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...res.actorUpdate }], diff: true, modifiedTime: Date.now() });
      if (res.deleteItem) await fs.doc("delete", "Item", { parentUuid: `Actor.${actor._id}`, ids: [item._id], modifiedTime: Date.now() });
      else if (Object.keys(res.itemUpdate).length) await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`, updates: [{ _id: item._id, ...res.itemUpdate }], diff: true, modifiedTime: Date.now() });
      if (res.extraItemUpdates?.length) await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`, updates: res.extraItemUpdates, diff: true, modifiedTime: Date.now() });
      if (res.deleteItems?.length) await fs.doc("delete", "Item", { parentUuid: `Actor.${actor._id}`, ids: res.deleteItems, modifiedTime: Date.now() });
      const desc = item.system?.description?.value || "";
      const card = `<div class="dnd5e2 chat-card"><h3><img src="${esc(item.img)}" width="32" height="32" style="vertical-align:middle;border:none"> ${esc(item.name)}${a.slot_level ? message(` (lvl. ${a.slot_level})`, ` (niv. ${a.slot_level})`) : ""}</h3>`
        + (a.target || tgts.length ? `<p><b>${message("Target:", "Cible :")}</b> ${esc([a.target, ...tgts.map(t => t.label)].filter(Boolean).join(", "))}</p>` : "")
        + `<ul>${res.lignes.map(l => `<li>${esc(l)}</li>`).join("")}</ul>`
        + (desc ? `<details><summary>${message("Description", "Description")}</summary>${desc}</details>` : "") + `</div>`;
      await postChat(fs, { actor, flavor: item.name, content: card, rolls: res.rolls, mode: a.mode });
      return out({ objet: item.name, resultats: res.lignes, ...(prop ? { proposition: prop.id, cibles: prop.rows,
        validation: selfTarget
          ? message(`Self effect not applied yet: apply_damage {proposal: "${prop.id}"} applies it to ${actor.name}.`,
            `Effet sur soi pas encore appliqué : apply_damage {proposal: "${prop.id}"} l'applique à ${actor.name}.`)
          : message(`Nothing has been applied to targets yet: apply_damage {proposal: "${prop.id}"} (use targets for a subset, overrides to adjust).`,
          `Rien n'est encore appliqué aux cibles : apply_damage {proposal: "${prop.id}"} (option targets pour un sous-ensemble, overrides pour corriger).`) } : {}) });
    }
    case "rest": {
      const actor = await findActor(fs, a.actor);
      const s = actor.system, d = derive(actor), upd = {}, lines = [];
      const sh = sheet(actor);
      if (a.type === "long") {
        upd["system.attributes.hp.value"] = sh.pv.max; upd["system.attributes.hp.temp"] = 0;
        for (const [k, m] of Object.entries(slotMax(actor))) if (k !== "pactLevel") upd[`system.spells.${k}.value`] = m;
        lines.push(message(`HP restored to ${sh.pv.max}`, `PV restaurés à ${sh.pv.max}`),
          message("Spell slots restored", "Emplacements de sort restaurés"));
      } else {
        const mx = slotMax(actor); if (mx.pact) { upd["system.spells.pact.value"] = mx.pact; lines.push(message("Pact slots restored", "Emplacements de pacte restaurés")); }
      }
      await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...upd }], diff: true, modifiedTime: Date.now() });
      const per = a.type === "long" ? ["lr", "sr", "day"] : ["sr"];
      const rd = actorRollData(withEffects(actor));
      const iu = [];
      for (const i of actor.items || []) {
        const u = {};
        const spent = spentAfterRest(i.system?.uses, rd, per);
        if (spent !== null) u["system.uses.spent"] = spent;
        if (i.type === "class" && a.type === "long") { const spent = Math.max(0, num0(i.system.hd?.spent) - Math.max(1, Math.floor(num0(i.system.levels) / 2))); u["system.hd.spent"] = spent; }
        for (const [aid, act] of Object.entries(i.system?.activities || {})) {
          const aSpent = spentAfterRest(act.uses, rd, per);
          if (aSpent !== null) u[`system.activities.${aid}.uses.spent`] = aSpent;
        }
        if (Object.keys(u).length) iu.push({ _id: i._id, ...u });
      }
      if (iu.length) { await fs.doc("update", "Item", { parentUuid: `Actor.${actor._id}`, updates: iu, diff: true, modifiedTime: Date.now() }); lines.push(message(`${iu.length} item(s)/feature(s) recharged`, `${iu.length} objet(s)/aptitude(s) rechargé(s)`)); }
      const restEn = a.type === "long" ? "long" : "short";
      await postChat(fs, { actor, flavor: message(`${restEn === "long" ? "Long" : "Short"} rest`, `Repos ${a.type}`),
        content: message(`<p>${esc(actor.name)} takes a ${restEn} rest.</p>`, `<p>${esc(actor.name)} prend un repos ${a.type}.</p>`)
          + `<ul>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>`, mode: a.mode });
      return out({ repos: a.type, effets: lines });
    }
    default: throw new Error("Unregistered tool in combat handler");
  }
}
