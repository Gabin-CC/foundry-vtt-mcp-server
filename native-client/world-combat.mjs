// Candidate native world adapter. No MCP dispatch until the transaction/hook drain gate is qualified.
// The caller must supply the authenticated runtime, never an impersonated GM.
const ID = /^[A-Za-z0-9]{16}$/;
const OPS = Object.freeze({
  status: [], create: ["sceneId", "tokenIds", "activate"], activate: [], add: ["tokenIds"],
  remove: ["combatantIds"], begin: [], next: [], previous: [], next_round: [], previous_round: [],
  initiative: ["combatantIds"], initiative_all: [], set_initiative: ["combatantId", "value"],
  delete: [], end: ["confirm"]
});
function id(value, label) {
  if (typeof value !== "string" || !ID.test(value)) throw new Error("Invalid " + label);
  return value;
}
function ids(value, label, optional = false) {
  if (optional && value === undefined) return [];
  if (!Array.isArray(value) || !value.length || value.length > 200) throw new Error("Invalid " + label);
  const out = value.map(v => id(v, label));
  if (new Set(out).size !== out.length) throw new Error("Duplicate " + label);
  return out;
}
export function validateWorldCombat(request) {
  if (!request || typeof request !== "object" || Array.isArray(request) ||
      typeof request.operation !== "string" || !Object.hasOwn(OPS, request.operation)) throw new Error("Unknown combat operation");
  const op = request.operation;
  const allowed = ["operation", ...(op === "create" ? [] : ["combatId"]), ...OPS[op]];
  if (Object.keys(request).some(k => !allowed.includes(k))) throw new Error("Unknown combat argument");
  if (op === "create") {
    id(request.sceneId, "scene ID"); ids(request.tokenIds, "token IDs", true);
    if(request.activate!==undefined && typeof request.activate!=="boolean") throw new Error("Invalid activate flag");
  } else {
    id(request.combatId, "combat ID");
  }
  if (op === "add") ids(request.tokenIds, "token IDs");
  if (["remove", "initiative"].includes(op)) ids(request.combatantIds, "combatant IDs");
  if (op === "set_initiative") {
    id(request.combatantId, "combatant ID");
    if (typeof request.value !== "number" || !Number.isFinite(request.value)) throw new Error("Invalid initiative");
  }
  return request;
}
function requireGM(runtime) {
  if (!runtime?.user || ![3, 4].includes(Number(runtime.user.role))) throw new Error("GM or Assistant GM required");
}
function writable(doc, user, action = "update") {
  if (!doc || !doc.canUserModify?.(user, action)) throw new Error("Combat mutation not authorized");
}
function sceneFor(runtime, sceneId) {
  const scene = runtime.scenes.get(sceneId);
  if (!scene?.testUserPermission?.(runtime.user, "OBSERVER")) throw new Error("Scene not accessible");
  return scene;
}
function tokenData(scene, tokenIds) {
  return tokenIds.map(tokenId => {
    const t = scene.tokens.get(tokenId);
    if (!t?.actor || !t.actorId) throw new Error("Token or actor unavailable");
    return { tokenId: t.id, sceneId: scene.id, actorId: t.actorId, hidden: Boolean(t.hidden) };
  });
}
function memberIds(combat, ids) {
  for (const id of ids) if (!combat.combatants.get(id)) throw new Error("Combatant not found in encounter");
  return ids;
}
function method(object, name) {
  if (typeof object?.[name] !== "function") throw new Error("Native combat method unavailable: " + name);
  return object[name].bind(object);
}
function state(combat) {
  if (!Array.isArray(combat.turns)) throw new Error("Native combat order unavailable");
  return { combatId: combat.id, round: combat.round, tour: combat.turn,
    ordre: combat.turns.map(c => ({ id: c.id, name: c.name, initiative: c.initiative, hidden: Boolean(c.hidden) })) };
}
function acknowledged(result, label) {
  if (result === undefined || result === null || result === false) throw new Error(label + ": missing acknowledgement; inspect Foundry before retrying");
  return result;
}
function acknowledgedBatch(result, count, label) {
  if (!Array.isArray(result) || result.length !== count) throw new Error(label + ": incomplete acknowledgement; inspect Foundry before retrying");
}
export async function executeWorldCombat(request, { runtime = globalThis.game, config = globalThis.CONFIG } = {}) {
  const a = validateWorldCombat(request);
  requireGM(runtime);
  if (a.operation === "end" && a.confirm !== true) throw new Error("Native endCombat requires explicit confirmation of dialog");
  if (a.operation === "create") {
    const scene = sceneFor(runtime, a.sceneId);
    const data = tokenData(scene, a.tokenIds ?? []);
    const Combat = config?.Combat?.documentClass;
    if (!Combat?.canUserCreate?.(runtime.user)) throw new Error("Combat creation not authorized");
    const combat = acknowledged(await method(Combat, "create")({ scene: scene.id, active: false }), "Combat creation");
    if (data.length) {
      writable(combat, runtime.user);
      acknowledgedBatch(await method(combat, "createEmbeddedDocuments")("Combatant", data), data.length, "Combatant creation");
    }
    if(a.activate===true){ writable(combat,runtime.user); acknowledged(await method(combat,"activate")(),"Combat activation"); }
    return { status: "committed", ...state(combat) };
  }
  const combat = runtime.combats.get(a.combatId);
  if (!combat || !combat.testUserPermission?.(runtime.user, "OBSERVER")) throw new Error("Combat not accessible");
  const sceneId = typeof combat.scene === "string" ? combat.scene : combat.scene?.id;
  if (sceneId) sceneFor(runtime, sceneId);
  if (a.operation === "status") return { status: "read", ...state(combat) };
  writable(combat, runtime.user, ["delete","end"].includes(a.operation) ? "delete" : "update");
  switch (a.operation) {
    case "add": {
      if (!sceneId) throw new Error("Explicit scene-linked encounter required for token addition");
      const data = tokenData(sceneFor(runtime, sceneId), a.tokenIds);
      for (const t of data) if ([...combat.combatants].some(c => c.tokenId === t.tokenId && c.sceneId === t.sceneId))
        throw new Error("Token already in combat");
      acknowledgedBatch(await method(combat, "createEmbeddedDocuments")("Combatant", data), data.length, "Combatant creation");
      break;
    }
    case "remove": {
      const ids = memberIds(combat, a.combatantIds);
      acknowledgedBatch(await method(combat, "deleteEmbeddedDocuments")("Combatant", ids), ids.length, "Combatant removal");
      break;
    }
    case "activate": acknowledged(await method(combat, "activate")(), "Combat activation"); break;
    case "begin": acknowledged(await method(combat, "startCombat")(), "Combat start"); break;
    case "next": acknowledged(await method(combat, combat.started ? "nextTurn" : "startCombat")(), "Combat turn"); break;
    case "previous": acknowledged(await method(combat, "previousTurn")(), "Previous turn"); break;
    case "next_round": acknowledged(await method(combat, "nextRound")(), "Next round"); break;
    case "previous_round": acknowledged(await method(combat, "previousRound")(), "Previous round"); break;
    case "initiative": acknowledged(await method(combat, "rollInitiative")(memberIds(combat, a.combatantIds)), "Initiative"); break;
    case "initiative_all": acknowledged(await method(combat, "rollAll")(), "Initiative"); break;
    case "set_initiative":
      memberIds(combat, [a.combatantId]);
      // Public API returns Promise<void>; inspect observed state, not an invented acknowledgement.
      await method(combat, "setInitiative")(a.combatantId, a.value);
      if (combat.combatants.get(a.combatantId)?.initiative !== a.value) throw new Error("Initiative state not observed; inspect Foundry before retrying");
      break;
    case "end":
      await confirmedEnd(combat,runtime);
      if(runtime.combats.get(a.combatId))throw new Error("End combat deletion not observed; inspect Foundry before retrying");
      return {status:"committed",combatId:a.combatId,deleted:true};
    case "delete":
      acknowledged(await method(combat, "delete")(), "Combat deletion");
      return { status: "committed", combatId: a.combatId, deleted: true };
  }
  return { status: "committed", ...state(combat) };
}

// Version-pinned, one-shot decision adapter. Only the exact native end-combat confirmation callback is
// accepted; other dialogs fail closed. Native Combat5e.endCombat still owns the lifecycle.
export async function confirmedEnd(combat,runtime,Dialog=globalThis.foundry?.applications?.api?.DialogV2){
  if(runtime.version!=="14.371"||runtime.system?.version!=="6.1.0"||typeof Dialog?.confirm!=="function")
    throw new Error("Native end-combat dialog adapter not qualified for this version");
  const original=Dialog.confirm;
  let accepted=false;
  const title=runtime.i18n.localize("COMBAT.EndTitle");
  const content="<p>"+runtime.i18n.localize("COMBAT.EndConfirmation")+"</p>";
  Dialog.confirm=async function(options){
    if(accepted||!["COMBAT.EndTitle",title].includes(options?.window?.title)||options?.content!==content||typeof options?.yes?.callback!=="function")
      throw new Error("Unexpected native combat confirmation dialog");
    accepted=true;
    return options.yes.callback();
  };
  try{
    await method(combat,"endCombat")();
    if(!accepted)throw new Error("Expected native combat confirmation was not observed");
  }finally{Dialog.confirm=original;}
}
