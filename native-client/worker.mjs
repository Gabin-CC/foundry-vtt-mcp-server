import {validateQualificationConnection,installQualificationSocket,qualificationRequestScope} from "./qualification-boundary.mjs";
import {verifyWorkerQualificationEvidence} from "./qualification-network-proof.mjs";
import { bootFoundryClient } from "./foundry-client.mjs";
import { runNativeAdvancement } from "./run.mjs";
import { runSpellbook } from "./spellbook.mjs";
import { runBuild } from "./build.mjs";
import { runAction } from "./actions.mjs";
import {runWorld} from "./world-dispatch.mjs";
import {observeCompletion} from "./completion-observer.mjs";
import {setNativeCatalogue} from "./source-policy.mjs";
import {nativeProfileDigest} from "./native-projection-proof.mjs";
import {withCompletionProvenance} from "./native-completion-provenance.mjs";
import {assertRuntimeCompatibility, runtimeCompatibility, expectedMediaRejection} from "./runtime-compatibility.mjs";
import {createBrowserEnvironment} from "./browser-env.mjs";
import {register} from "node:module";

// Unknown detached rejections are not success. During boot they abort the ready wait;
// after boot they terminate the worker, leaving any dispatched mutation uncertain.
let rejectBoot = null, booting = false;
process.on("unhandledRejection", reason => {
  if (expectedMediaRejection(reason)) return;
  if (booting && rejectBoot) rejectBoot(new Error("Fatal unhandled rejection during native initialization"));
  else process.exit(1);
});
process.on("disconnect", () => process.exit(0));

let booted = null;
let userId = null;
let sessionId = null;
let qualification = null;
let qualificationFence = null;
let busy = false;

process.on("message", async ({ id, connection, request, bootOnly, probeOnly, qualificationNetwork }) => {
  if (busy) process.exit(1);
  busy = true;
  let response, started = false, phase = "startup";
  try {
    if (probeOnly === true) {
      if (booted || connection.qualification || qualificationNetwork !== undefined || request !== undefined || bootOnly) throw Error("Invalid runtime probe");
      const before = runtimeCompatibility(connection.coreVersion);
      const {dom} = createBrowserEnvironment({url:"http://127.0.0.1/"});
      const after = runtimeCompatibility(connection.coreVersion);
      register("./http-loader-hooks.mjs", import.meta.url, {data:{origin:"http://127.0.0.1"}});
      dom.window.close();
      response = {id, result:{before, after, memory:process.memoryUsage()}};
    } else {
      if(connection.qualification){
        validateQualificationConnection(connection.qualification,connection);
        if(process.platform!=="linux")throw Error("Qualification worker requires Linux");
        verifyWorkerQualificationEvidence(connection.qualification,qualificationNetwork,process.pid,process.env);
      }else if(qualificationNetwork!==undefined)throw Error("Unexpected qualification network evidence");
      if(booted&&JSON.stringify(connection.qualification??null)!==JSON.stringify(qualification))throw Error("Qualification policy changed");
      if (bootOnly === true) {
        if (booted || request !== undefined) throw new Error("Invalid native boot request");
        assertRuntimeCompatibility(connection.coreVersion);
        qualification=connection.qualification??null;
        userId = connection.userId;
        sessionId = connection.session;
        booting = true;
        const fatal = new Promise((_, reject) => { rejectBoot = reject; });
        try {
          booted = await Promise.race([bootFoundryClient({ ...connection, allowModules: new Set(connection.modules ?? []),
            onPhase: value => { phase = value; }, onFatal: () => {
              if (booting && rejectBoot) rejectBoot(new Error("Fatal browser initialization error"));
              else process.exit(1);
            } }), fatal]);
        } finally { booting = false; rejectBoot = null; }
      } else {
        if (!booted) throw new Error("Native worker not booted");
        if (connection.userId !== userId || connection.session !== sessionId)
          throw Object.assign(new Error("Native client bound to another user"), { restart: true });
      }
      if(qualification)verifyWorkerQualificationEvidence(qualification,qualificationNetwork,process.pid,process.env);
      if(qualification&&!qualificationFence)qualificationFence=installQualificationSocket(qualification,globalThis.game);
      if (!globalThis.game?.socket?.connected) throw Object.assign(new Error("Foundry connection lost"), { restart: true });
      if (globalThis.game?.user?.id !== userId ||
          (connection.role !== undefined && Number(globalThis.game.user.role) !== Number(connection.role)) ||
          (connection.worldId && globalThis.game.world?.id !== connection.worldId))
        throw Object.assign(new Error("Native session identity, role or world changed."), { restart: true });
      if (bootOnly === true) {
        response = {id, result:{ready:true, metrics:{...booted.metrics, memory:process.memoryUsage()}}};
      } else {
    if(qualificationFence)qualificationFence.scope(qualificationRequestScope(request,connection,globalThis.game.actors));
    const boot = booted;
    const run = new Map([["advancement", runNativeAdvancement], ["spellbook", runSpellbook], ["build", runBuild], ["action", runAction], ["world",r=>runWorld(r,{approvedItems:connection.approvedItems??[]})]]).get(request.kind);
    if (!run) throw new Error("Unknown native request kind.");
    if(request.kind==="world" && (!connection.observeCompletion || Number(game.user.role)!==4))throw new Error("Native world staging required.");
    setNativeCatalogue(connection.catalogue??null,game.world.id,{userId,role:connection.role??game.user.role,profileDigest:nativeProfileDigest(game,boot)});
    started = true;
    await withCompletionProvenance(CONFIG.DatabaseBackend,async()=>{
    if(connection.observeCompletion) {
      if((game.version??game.release?.version)!=="14.371" || game.system.version!=="6.1.0")throw new Error("Completion observer requires Foundry 14.371 and dnd5e 6.1.0.");
      const mayWrite = request.kind==="world" ? !(request.domain==="combat"&&request.request.operation==="status") && !(request.domain==="table"&&request.request.operation==="show") && !(request.domain==="cards"&&request.request.operation==="list") && !(request.domain==="playlist"&&request.request.operation==="list")
        : request.kind==="action" ? request.action!=="sheet" && (!["edit","rest"].includes(request.action)||request.apply!==false) : request.apply===true;
      const observed=await observeCompletion({backend:CONFIG.DatabaseBackend,combatPrototype:CONFIG.Combat.documentClass.prototype,itemPrototype:CONFIG.Item.documentClass.prototype,mayWrite},()=>run(request));
      // Known turn transitions may run on another client or after the observed scope: never retire on outer promise alone.
      if(request.kind==="world" && request.domain==="combat" && ["begin","next","previous","next_round","previous_round","end","delete"].includes(request.request.operation))observed.completion.requires_reconciliation=true;
      response={id,...observed};
    } else response = { id, result: await run(request) };
    });
    if(qualificationFence)qualificationFence.scope(null);
      }
    }
  } catch (error) {
    try{qualificationFence?.scope(null);}catch{}
    // recycle: an action stopped by its headless guard (a window waiting for a user, a timeout) may have left dnd5e
    // waiting; the parent stops this client after answering, without retrying the operation.
    response = { id, error: bootOnly ? (error.code === "native_runtime_incompatible" ? error.message : "Native initialization failed at " + phase + " (" + (error instanceof TypeError ? "TypeError" : error instanceof SyntaxError ? "SyntaxError" : "error") + ")") : String(error?.message ?? "Native operation failed"), restart: !started && (Boolean(error.restart) || !globalThis.game?.ready), notStarted: !started, recycle: started || Boolean(error.recycle) };
  }
  response.memory = process.memoryUsage();
  if (!process.connected) process.exit(1);
  busy = false; // Work is complete before the response is sent; the next request may arrive immediately.
  process.send(response, error => { if (error) process.exit(1); });
});
