import { planHitDice, rollHitDice, restHpMaximum } from "../rest-hit-dice.mjs";
import { captureActorState, sameActorState } from "../actor-progress.mjs";
import { saveSnapshot, finalizeActorSnapshot } from "../snapshots.mjs";
import { message } from "../i18n.mjs";
import { resolveTarget, propose, redactRow, resultVisibility } from "../targets.mjs";
import { isGM } from "../access.mjs";
import { actorRollData, spentAfterRest } from "../uses.mjs";
import { rollFormula, checkBonus, sheet, slotMax, useItem, withEffects } from "../dnd5e.mjs";
import { num0, out, findActor, findItem, postChat, esc } from "../tool-context.mjs";
import { nativeRoll, nativeCheck, nativeUse, nativeRest, prepareNativeRest } from "../native-actions.mjs";
import { withActorSnapshot } from "../native-advancement.mjs";

// engine "native": the action runs in the headless Foundry client (dnd5e); "legacy" (default): the MCP's own code.
function engineOf(a) {
  if (a.engine === undefined || a.engine === "legacy") return "legacy";
  if (a.engine === "native") return "native";
  throw new Error("Unknown engine (legacy or native)");
}

export async function runCombat({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "roll": {
      if (engineOf(a) === "native") return out(await nativeRoll(session, a, a.actor ? await findActor(fs, a.actor) : null));
      const actor = a.actor ? await findActor(fs, a.actor) : null;
      const r = rollFormula(a.formula, { flavor: a.flavor });
      await postChat(fs, { actor, flavor: a.flavor || a.formula, rolls: [r], mode: a.mode });
      return out({ total: r.total, formule: r.formula, des: r.dice });
    }
    case "check": {
      if (engineOf(a) === "native") return out(await nativeCheck(session, a, await findActor(fs, a.actor)));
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
      const viewer = { _id: session.userId, role: session.user?.role };
      // Native: dnd5e uses the activity; targets follow the same player targeting rules (#156).
      if (engineOf(a) === "native") return out(await nativeUse(session, a, actor, item, ref => resolveTarget(session, ref, { viewer })));
      for (const ref of (typeof a.targets === "string" ? [a.targets] : a.targets || [])) tgts.push(await resolveTarget(session, ref, { viewer }));   // erreurs avant toute consommation
      const res = useItem(actor, item, { activityId: a.activity, slotLevel: a.slot_level, advantage: a.advantage, disadvantage: a.disadvantage, consume: a.consume !== false, versatile: a.versatile });
      // activité sur soi (portée/cible « soi ») avec effets : proposée à l'acteur lui-même, sans exiger targets
      const selfTarget = !tgts.length && res.activity?.self && res.activity.effects.length;
      if (selfTarget) tgts.push(await resolveTarget(session, `Actor.${actor._id}`, { viewer }));
      const prop = tgts.length ? await propose(session, { attacker: actor, item, res, targets: tgts, mode: a.mode }) : null;
      if (prop && !isGM(viewer) && tgts.some(t => !t.observed)) {
        // Players read target results as dnd5e shows them (attack/challenge visibility settings); the full
        // proposal stays server-side, and Foundry still decides who may apply it.
        const visibility = await resultVisibility(session);
        prop.saveRolls = res.save && visibility.challenge !== "all" ? prop.saveRolls.filter((_, i) => tgts[i].observed) : prop.saveRolls;
        prop.rows = prop.rows.map((row, i) => tgts[i].observed ? row : redactRow(row, visibility, res));
      }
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
      if (engineOf(a) === "native") {
        // dnd5e's rest; the actor state is saved first (recoverable snapshot), except for a preview.
        const { apply } = prepareNativeRest(session, a);
        return out(await withActorSnapshot(fs, actor, "rest", apply, () => nativeRest(session, a, actor)));
      }
      if (!["long", "court"].includes(a.type)) throw new Error(message("Invalid rest type.", "Type de repos invalide."));
      const s = actor.system, upd = {}, lines = [];
      const hp = s?.attributes?.hp?.value;
      if (typeof hp !== "number" || !Number.isFinite(hp) || hp < 1)
        throw new Error(message("A creature must have at least 1 HP to start a rest (2024 rules).", "Une créature doit avoir au moins 1 PV pour commencer un repos (règles 2024)."));
      if (a.hit_dice !== undefined && a.type !== "court") throw new Error("Hit Point Dice can be spent only during a Short Rest.");
      if (a.apply !== undefined && typeof a.apply !== "boolean") throw new Error("apply must be a boolean.");
      const dicePlan=a.hit_dice===undefined?null:planHitDice(actor,a.hit_dice);
      const longRestMax=a.type==="long"?restHpMaximum(actor):null;
      if(a.apply===false)return out({simulation:true,repos:a.type,pret:true,
        ...(longRestMax!==null?{pv_avant:hp,pv_max:longRestMax}:{}),
        ...(dicePlan?{des_de_vie:dicePlan.dice.map(d=>({class_id:d.id,die:d.die})),pv_avant:hp,pv_max:dicePlan.max}:{}),
        note:"No dice rolled and no rest effects applied."});
      const before=dicePlan?captureActorState(actor):null;
      if(before&&!sameActorState(before,captureActorState(await findActor(fs,actor._id))))throw new Error("Actor changed during rest preflight.");
      const diceResult=dicePlan?rollHitDice(dicePlan):null;
      if(diceResult?.details.length){
        upd["system.attributes.hp.value"]=diceResult.hp;
        lines.push(message(`Hit Point Dice: ${diceResult.details.length}; HP restored to ${diceResult.hp}`, `Dés de vie : ${diceResult.details.length} ; PV restaurés à ${diceResult.hp}`));
      }
      if (a.type === "long") {
        upd["system.attributes.hp.value"] = longRestMax; upd["system.attributes.hp.temp"] = 0;
        for (const [k, m] of Object.entries(slotMax(actor))) if (k !== "pactLevel") upd[`system.spells.${k}.value`] = m;
        const exhaustion = s.attributes?.exhaustion;
        if (Number.isInteger(exhaustion) && exhaustion > 0) {
          upd["system.attributes.exhaustion"] = exhaustion - 1;
          lines.push(message("Exhaustion reduced by one level", "Épuisement réduit d’un niveau"));
        }
        lines.push(message(`HP restored to ${longRestMax}`, `PV restaurés à ${longRestMax}`),
          message("Spell slots restored", "Emplacements de sort restaurés"));
      } else {
        const mx = slotMax(actor); if (mx.pact) { upd["system.spells.pact.value"] = mx.pact; lines.push(message("Pact slots restored", "Emplacements de pacte restaurés")); }
      }
      const per = a.type === "long" ? ["lr", "sr", "day"] : ["sr"];
      const rd = actorRollData(withEffects(actor));
      const iu = [];
      for (const i of actor.items || []) {
        const u = {};
        const spent = spentAfterRest(i.system?.uses, rd, per);
        if (spent !== null) u["system.uses.spent"] = spent;
        // D&D 2024: recover every spent class Hit Point Die on a Long Rest.
        if (i.type === "class" && a.type === "long" && num0(i.system?.hd?.spent) > 0) u["system.hd.spent"] = 0;
        if(diceResult?.spent.has(i._id))u["system.hd.spent"]=diceResult.spent.get(i._id);
        for (const [aid, act] of Object.entries(i.system?.activities || {})) {
          const aSpent = spentAfterRest(act.uses, rd, per);
          if (aSpent !== null) u[`system.activities.${aid}.uses.spent`] = aSpent;
        }
        if (Object.keys(u).length) iu.push({ _id: i._id, ...u });
      }
      const snapshot=before&&(Object.keys(upd).length||iu.length)?await saveSnapshot(fs,"rest",actor.name+": Short Rest",
        [{action:"actor_state",type:"Actor",actor_id:actor._id,before}]):null;
      let finalized=false;
      try{
        if(Object.keys(upd).length)await fs.doc("update","Actor",{updates:[{_id:actor._id,...upd}],diff:true,modifiedTime:Date.now()});
        if(iu.length){await fs.doc("update","Item",{parentUuid:`Actor.${actor._id}`,updates:iu,diff:true,modifiedTime:Date.now()});
          lines.push(message(`${iu.length} item(s)/feature(s) updated`,`${iu.length} objet(s)/aptitude(s) mis à jour`));}
        if(snapshot){
          const fresh=await findActor(fs,actor._id);
          await finalizeActorSnapshot(snapshot,actor._id,captureActorState(fresh));finalized=true;
          if(diceResult.details.length&&fresh.system?.attributes?.hp?.value!==diceResult.hp)throw new Error("Rest HP verification failed.");
          for(const [id,spent] of diceResult.spent)
            if(fresh.items.find(i=>i._id===id)?.system?.hd?.spent!==spent)throw new Error("Rest Hit Point Dice verification failed.");
        }
      }catch(e){
        if(!snapshot)throw e;
        if(!finalized){try{await finalizeActorSnapshot(snapshot,actor._id,captureActorState(await findActor(fs,actor._id)));finalized=true;}catch{}}
        return out({erreur:e.message,instantane:snapshot,restauration_disponible:finalized});
      }
      const restEn = a.type === "long" ? "long" : "short";
      await postChat(fs, { actor, flavor: message(`${restEn === "long" ? "Long" : "Short"} rest`, `Repos ${a.type}`),
        content: message(`<p>${esc(actor.name)} takes a ${restEn} rest.</p>`, `<p>${esc(actor.name)} prend un repos ${a.type}.</p>`)
          + `<ul>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>`, rolls:diceResult?.rolls||[], mode: a.mode });
      return out({ repos: a.type, effets: lines, ...(diceResult?{des_de_vie:diceResult.details,pv_apres:diceResult.hp}:{}), ...(snapshot?{instantane:snapshot}:{}) });
    }
    default: throw new Error("Unregistered tool in combat handler");
  }
}
