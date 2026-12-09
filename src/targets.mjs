/**
 * Targets of use_item and apply_damage: tokens (UUID Scene.x.Token.y, _id or name on the active / combat scene, _id
 * on any scene) or actors, resolved with the caller's targeting rules (#156). The native engine then hands their UUIDs
 * to dnd5e in the headless client, which computes and applies everything (native-client/actions.mjs).
 */
import { message } from "./i18n.mjs";
import { norm } from "./texts.mjs";
import { isGM, levelFor, LEVEL } from "./access.mjs";

const isObj = v => v && typeof v === "object" && !Array.isArray(v);
function merge(base, over) {
  if (!isObj(over)) return over === undefined ? base : over;
  const r = isObj(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(over)) r[k] = isObj(v) ? merge(r[k], v) : v;
  return r;
}

/** Acteur effectif d'un jeton (acteur de base + delta pour un jeton non lié). */
function syntheticActor(base, token) {
  if (!token || token.actorLink || !token.delta) return base;
  const d = token.delta;
  const a = { ...base, name: d.name || token.name || base.name, system: merge(base.system, d.system || {}) };
  if (Array.isArray(d.items) && d.items.length) { const ids = new Set(d.items.map(i => i._id)); a.items = [...(base.items || []).filter(i => !ids.has(i._id)), ...d.items]; }
  if (Array.isArray(d.effects) && d.effects.length) { const ids = new Set(d.effects.map(e => e._id)); a.effects = [...(base.effects || []).filter(e => !ids.has(e._id)), ...d.effects]; }
  return a;
}

/** Résout une cible → { label, uuid, actor, token, scene, write: {type, parentUuid, _id, prefix} }. */
export async function resolveTarget(fs, ref, { viewer } = {}) {
  ref = String(ref || "").trim();
  // A player targets like in Foundry: a token they can see (not hidden, on the active or combat scene), or an
  // actor they can observe. Anything else answers "not found", without revealing whether it exists.
  const restricted = !!viewer && !isGM(viewer);
  const hiddenTo = t => restricted && !!t?.hidden;
  let m = /^Scene\.([A-Za-z0-9]{16})\.Token\.([A-Za-z0-9]{16})$/.exec(ref);
  let scene, token;
  if (m) {
    scene = (await fs.doc("get", "Scene", { query: { _id: m[1] } })).find(s => s._id === m[1]);
    token = scene && (await fs.doc("get", "Token", { parentUuid: `Scene.${m[1]}`, query: {} })).find(t => t._id === m[2]);
    if (token && restricted && (hiddenTo(token) || !(await playerScenes(fs)).some(s => s._id === scene._id))) token = null;
    if (!token) throw new Error(message(`Token not found: ${ref}`, `Jeton introuvable : ${ref}`));
  } else if ((m = /^Actor\.([A-Za-z0-9]{16})$/.exec(ref))) {
    const actor = (await fs.doc("get", "Actor", { query: { _id: m[1] } })).find(a => a._id === m[1]);
    if (!actor || (restricted && levelFor(actor, viewer) < LEVEL.OBSERVER)) throw new Error(message(`Actor not found: ${ref}`, `Acteur introuvable : ${ref}`));
    return { label: actor.name, uuid: ref, actor, observed: true, write: { type: "Actor", _id: actor._id, parentUuid: null } };
  } else {
    // jeton par _id ou nom : scène active, puis scène du combat en cours ; un _id est aussi cherché sur les
    // autres scènes (unique dans le monde en pratique), un nom non (homonymes probables d'une scène à l'autre).
    const scenes = await fs.doc("get", "Scene", { query: {} });
    const active = scenes.find(s => s.active);
    let combatScenes = [];
    try {
      const combats = await fs.doc("get", "Combat", { query: {} });
      const ids = [...combats.filter(c => c.active), ...combats.filter(c => !c.active)].map(c => c.scene).filter(Boolean);
      combatScenes = ids.map(id => scenes.find(s => s._id === id)).filter(Boolean);
    } catch { /* combats illisibles */ }
    const priority = [...new Set([active, ...combatScenes].filter(Boolean))];
    const others = scenes.filter(s => !priority.includes(s));
    const tokensOf = async sc => (await fs.doc("get", "Token", { parentUuid: `Scene.${sc._id}`, query: {} }).catch(() => [])).filter(t => !hiddenTo(t));
    for (const sc of priority) {
      const tokens = await tokensOf(sc);
      const byId = tokens.find(t => t._id === ref);
      if (byId) { scene = sc; token = byId; break; }
      const named = tokens.filter(t => norm(t.name) === norm(ref));
      if (named.length > 1) throw new Error(message(`Multiple tokens match "${ref}": ${named.map(t => `Scene.${sc._id}.Token.${t._id}`).join(", ")}`, `Plusieurs jetons « ${ref} » : ${named.map(t => `Scene.${sc._id}.Token.${t._id}`).join(", ")}`));
      if (named.length) { scene = sc; token = named[0]; break; }
    }
    if (!token && !restricted && /^[A-Za-z0-9]{16}$/.test(ref)) {
      for (const sc of others) {
        const t = (await tokensOf(sc)).find(x => x._id === ref);
        if (t) { scene = sc; token = t; break; }
      }
    }
    if (!token) {
      if (!priority.length) throw new Error(message(`No active scene or combat to find token "${ref}": provide its UUID (Scene.x.Token.y)`, `Aucune scène active ni combat pour trouver le jeton « ${ref} » : donner son UUID (Scene.x.Token.y)`));
      throw new Error(message(`Token "${ref}" not found on the active scene or the combat scene (${priority.map(s => s.name).join(", ")})`, `Jeton « ${ref} » introuvable sur la scène active ni sur celle du combat (${priority.map(s => s.name).join(", ")})`));
    }
  }
  const base = token.actorId ? (await fs.doc("get", "Actor", { query: { _id: token.actorId } })).find(a => a._id === token.actorId) : null;
  if (!base) throw new Error(message(`Token ${token.name} has no actor`, `Le jeton ${token.name} n'a pas d'acteur`));
  const actor = syntheticActor(base, token);
  const tokenUuid = `Scene.${scene._id}.Token.${token._id}`;
  const write = token.actorLink ? { type: "Actor", _id: base._id, parentUuid: null }
    : { type: "ActorDelta", _id: token.delta?._id || token._id, parentUuid: tokenUuid, effectsParent: `${tokenUuid}.ActorDelta.${token.delta?._id || token._id}` };
  const observed = !restricted || levelFor(base, viewer) >= LEVEL.OBSERVER;
  return { label: token.name || actor.name, uuid: tokenUuid, actor, token, scene, observed, write };
}

/** Scenes a player can be looking at: the active scene and the scenes of combats. */
async function playerScenes(fs) {
  const scenes = await fs.doc("get", "Scene", { query: {} });
  const combats = await fs.doc("get", "Combat", { query: {} }).catch(() => []);
  const ids = new Set([...scenes.filter(s => s.active).map(s => s._id), ...combats.map(c => c.scene).filter(Boolean)]);
  return scenes.filter(s => ids.has(s._id));
}
