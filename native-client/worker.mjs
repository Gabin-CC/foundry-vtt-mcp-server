import {validateQualificationConnection,installQualificationSocket} from "./qualification-boundary.mjs";
import { bootFoundryClient } from "./foundry-client.mjs";
import { runNativeAdvancement } from "./run.mjs";
import { runSpellbook } from "./spellbook.mjs";
import { runBuild } from "./build.mjs";
import { runAction } from "./actions.mjs";
import {runWorld} from "./world-dispatch.mjs";
import {observeCompletion} from "./completion-observer.mjs";
import {setNativeCatalogue} from "./source-policy.mjs";

// Browser semantics: a page reports an unhandled rejection in its console and keeps running. The Foundry
// client rejects some promises with DOM events (e.g. a media file that fails to load); under Node's default
// mode they would kill the worker. The operation itself is awaited below, so its own failures still surface.
process.on("unhandledRejection", () => {});

// One headless client per worker, bound to the Foundry user it booted as. The parent serializes requests,
// reuses the worker only for that same user, and stops it when idle. Requests are answered by id.
let booted = null;
let userId = null;
let sessionId = null;
let qualification = null;
let qualificationFence = null;

process.on("message", async ({ id, connection, request }) => {
  let response, started = false;
  try {
    if(connection.qualification)validateQualificationConnection(connection.qualification,connection);
    if(booted&&JSON.stringify(connection.qualification??null)!==JSON.stringify(qualification))throw Error("Qualification policy changed");
    if (!booted) {
      qualification=connection.qualification??null;
      userId = connection.userId;
      sessionId = connection.session;
      booted = bootFoundryClient({ ...connection, allowModules: new Set(connection.modules ?? []) });
    } else if (connection.userId !== userId || connection.session !== sessionId) {
      throw Object.assign(new Error("Native client bound to another user"), { restart: true });
    }
    await booted;
    if(qualification&&!qualificationFence)qualificationFence=installQualificationSocket(qualification,globalThis.game);
    if(qualificationFence){
      const read=request.kind==="action"&&request.action==="sheet"||["build","advancement","spellbook"].includes(request.kind)&&request.apply===false||request.kind==="action"&&request.action==="edit"&&request.apply===false;
      const importGear=request.kind==="world"&&request.domain==="import"&&request.request?.operation==="inventory"&&connection.approvedItems?.includes(request.request?.sourceUuid);
      const name=request.kind==="build"?request.name:globalThis.game.actors.get(importGear?request.request.actorId:request.actorId)?.name;
      if(!read&&!importGear&&(!["build","advancement","spellbook","action"].includes(request.kind)||request.kind==="action"&&request.action!=="edit"||request.apply!==true))throw Error("Qualification request kind refused");
      if(!read&&!name)throw Error("Qualification target missing");
      qualificationFence.scope(read?null:name);
    }
    if (!globalThis.game?.socket?.connected) throw Object.assign(new Error("Foundry connection lost"), { restart: true });
    const run = new Map([["advancement", runNativeAdvancement], ["spellbook", runSpellbook], ["build", runBuild], ["action", runAction], ["world",r=>runWorld(r,{approvedItems:connection.approvedItems??[]})]]).get(request.kind);
    if (!run) throw new Error("Unknown native request kind.");
    if (globalThis.game?.user?.id !== userId ||
        (connection.role !== undefined && Number(globalThis.game.user.role) !== Number(connection.role)) ||
        (connection.worldId && globalThis.game.world?.id !== connection.worldId))
      throw Object.assign(new Error("Native session identity, role or world changed."), { restart: true });
    if(request.kind==="world" && (!connection.observeCompletion || Number(game.user.role)!==4))throw new Error("Native world staging required.");
    setNativeCatalogue(connection.catalogue??null,game.world.id);
    started = true;
    if(connection.observeCompletion) {
      if((game.version??game.release?.version)!=="14.371" || game.system.version!=="6.1.0")throw new Error("Completion observer requires Foundry 14.371 and dnd5e 6.1.0.");
      const mayWrite = request.kind==="world" ? !(request.domain==="combat"&&request.request.operation==="status") && !(request.domain==="table"&&request.request.operation==="show") && !(request.domain==="cards"&&request.request.operation==="list") && !(request.domain==="playlist"&&request.request.operation==="list")
        : request.kind==="action" ? request.action!=="sheet" && (!["edit","rest"].includes(request.action)||request.apply!==false) : request.apply===true;
      const observed=await observeCompletion({backend:CONFIG.DatabaseBackend,combatPrototype:CONFIG.Combat.documentClass.prototype,itemPrototype:CONFIG.Item.documentClass.prototype,mayWrite},()=>run(request));
      // Known turn transitions may run on another client or after the observed scope: never retire on outer promise alone.
      if(request.kind==="world" && request.domain==="combat" && ["begin","next","previous","next_round","previous_round","end","delete"].includes(request.request.operation))observed.completion.requires_reconciliation=true;
      response={id,...observed};
    } else response = { id, result: await run(request) };
    if(qualificationFence)qualificationFence.scope(null);
  } catch (error) {
    try{qualificationFence?.scope(null);}catch{}
    // recycle: an action stopped by its headless guard (a window waiting for a user, a timeout) may have left dnd5e
    // waiting; the parent stops this client after answering, without retrying the operation.
    response = { id, error: error.message, restart: !started && (Boolean(error.restart) || !globalThis.game?.ready), notStarted: !started, recycle: started || Boolean(error.recycle) };
  }
  process.send(response);
});
