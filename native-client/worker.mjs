import {nativeRequestMayWrite} from "./request-write-policy.mjs";
import {validateQualificationConnection,installQualificationSocket,qualificationRequestScope} from "./qualification-boundary.mjs";
import {verifyWorkerQualificationEvidence} from "./qualification-network-proof.mjs";
import { bootFoundryClient } from "./foundry-client.mjs";
import {formatBabeleDiagnostic} from "./babele-readiness.mjs";
import {closeQualificationClient} from "./qualification-shutdown.mjs";
import { runNativeAdvancement } from "./run.mjs";
import { runSpellbook } from "./spellbook.mjs";
import { runBuild } from "./build.mjs";
import { runAction } from "./actions.mjs";
import {runWorld} from "./world-dispatch.mjs";
import {observeCompletion} from "./completion-observer.mjs";
import {setNativeCatalogue,validateSourceMode,nativeSourcePolicyMetadata} from "./source-policy.mjs";
import {captureProjection,validateCaptureRequest} from "./projection-capture.mjs";
import {nativeProfileDigest} from "./native-projection-proof.mjs";
import {withCompletionProvenance} from "./native-completion-provenance.mjs";
import {assertRuntimeCompatibility, runtimeCompatibility, expectedMediaRejection, formatNativeFatalDiagnostic} from "./runtime-compatibility.mjs";
import {createBrowserEnvironment} from "./browser-env.mjs";
import {register} from "node:module";

// Unknown detached rejections are not success. During boot they abort the ready wait;
// after boot they terminate the worker, leaving any dispatched mutation uncertain.
let rejectBoot = null, booting = false;
// Browser semantics: a detached rejection in page code is reported (operator journal), not fatal.
// The requested operation's own promise still decides its result. Sandbox violations stay fatal.
process.on("unhandledRejection", reason => {
  if (expectedMediaRejection(reason)) return;
  if (reason?.code !== "ERR_ACCESS_DENIED") { console.error("unhandled rejection:", reason?.stack ?? String(reason)); return; }
  if (booting && rejectBoot) rejectBoot("unhandled_rejection",reason);
  else process.exit(1);
});
process.on("disconnect", () => process.exit(0));

let booted = null;
let userId = null;
let sessionId = null;
let qualification = null;
let qualificationFence = null;
let captureBinding = null;
let sourceModeBinding = null;
let busy = false;

process.on("message", async ({ id, connection, request, bootOnly, probeOnly, shutdownOnly, qualificationNetwork }) => {
  if (busy) process.exit(1);
  busy = true;
  let response, started = false, phase = "startup", babeleDiagnostic, fatalDiagnostic;
  try {
    if(shutdownOnly!==undefined&&(shutdownOnly!==true||!booted||!qualification||!connection?.qualification||
       request!==undefined||bootOnly||probeOnly||connection.projectionCapture))throw Error("Invalid qualification shutdown request");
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
      const sourceMode=validateSourceMode(connection.sourceMode??"certified");
      if(booted&&sourceMode!==sourceModeBinding)throw Object.assign(Error("Native source policy changed; restart required"),{restart:true});
      const captureMode=connection.projectionCapture===true;
      if(captureMode&&sourceMode!=="certified")throw Error("Private capture requires certified diagnostic profile");
      if(captureMode&&(!connection.qualification||connection.catalogue!=null||
         !Array.isArray(connection.captureUuids)||connection.captureUuids.length!==1||
         !/^Compendium\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.Item\.[A-Za-z0-9]{16}$/.test(connection.captureUuids[0])))
        throw Error("Private projection capture requires isolated qualification");
      const binding=captureMode?JSON.stringify([connection.url,connection.userId,connection.role,connection.worldId,connection.modules,connection.captureUuids]):null;
      if(booted&&binding!==captureBinding)throw Error("Projection capture binding changed");
      if (bootOnly === true) {
        if (booted || request !== undefined) throw new Error("Invalid native boot request");
        assertRuntimeCompatibility(connection.coreVersion);
        qualification=connection.qualification??null;
        captureBinding=binding;
        sourceModeBinding=sourceMode;
        userId = connection.userId;
        sessionId = connection.session;
        booting = true;
        const fatal = new Promise((_, reject) => {
          rejectBoot = (origin, reason) => {
            if(fatalDiagnostic)return;
            // Full error to stderr: the parent writes it to the operator's service journal only.
            console.error("native boot fatal ("+origin+"):",reason?.stack??String(reason));
            // Bind the first fatal observation to the stage at that instant.
            // A later hook or callback must not rewrite this failure's evidence.
            fatalDiagnostic={phase,babele:babeleDiagnostic,suffix:formatNativeFatalDiagnostic(origin,reason)};
            reject(new Error("Fatal native initialization error"));
          };
        });
        try {
          booted = await Promise.race([bootFoundryClient({ ...connection, allowModules: new Set(connection.modules ?? []),
            onPhase: value => { phase = value; }, onBabeleDiagnostic:value=>{babeleDiagnostic=value;}, onFatal: (error,origin) => {
              if (booting && rejectBoot) rejectBoot(origin,error);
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
      if(shutdownOnly===true){
        response={id,result:closeQualificationClient({socket:globalThis.game.socket,dom:booted.dom,fence:qualificationFence})};
      } else if (bootOnly === true) {
        response = {id, result:{ready:true, metrics:{...booted.metrics, memory:process.memoryUsage()}}};
      } else if(captureMode){
        validateCaptureRequest(request,connection);
        if(!qualificationFence)throw Error("Projection capture fence unavailable");
        qualificationFence.scope(null);
        const before=qualificationFence.check();
        started=true;
        const observed=await observeCompletion({backend:CONFIG.DatabaseBackend,combatPrototype:CONFIG.Combat.documentClass.prototype,itemPrototype:CONFIG.Item.documentClass.prototype,mayWrite:false},
          ()=>captureProjection({request,connection,runtime:game,boot:booted}));
        const after=qualificationFence.check();
        if(before.writes!==after.writes||after.active!==null||observed.completion.database_calls!==0)
          throw Error("Projection capture write detected");
        const result={...observed.result,completion:observed.completion};
        if(Buffer.byteLength(JSON.stringify(result))>4*1024*1024)throw Error("Projection capture output too large");
        response={id,result};
      } else {
    if(request.kind==="projection_capture")throw Error("Private projection capture requires isolated qualification");
    if(qualificationFence)qualificationFence.scope(qualificationRequestScope(request,connection,globalThis.game.actors));
    const boot = booted;
    const run = new Map([["advancement", runNativeAdvancement], ["spellbook", runSpellbook], ["build", runBuild], ["action", runAction], ["world",r=>runWorld(r,{approvedItems:connection.approvedItems??[]})]]).get(request.kind);
    if (!run) throw new Error("Unknown native request kind.");
    if(request.kind==="world" && (!connection.observeCompletion || Number(game.user.role)!==4))throw new Error("Native world staging required.");
    setNativeCatalogue(connection.catalogue??null,game.world.id,{userId,role:connection.role??game.user.role,profileDigest:nativeProfileDigest(game,boot),worldId:game.world.id},sourceMode);
    started = true;
    await withCompletionProvenance(CONFIG.DatabaseBackend,async()=>{
    if(connection.observeCompletion) {
      if((game.version??game.release?.version)!=="14.371" || game.system.version!=="6.1.0")throw new Error("Completion observer requires Foundry 14.371 and dnd5e 6.1.0.");
      const mayWrite = nativeRequestMayWrite(request);
      const observed=await observeCompletion({backend:CONFIG.DatabaseBackend,combatPrototype:CONFIG.Combat.documentClass.prototype,itemPrototype:CONFIG.Item.documentClass.prototype,mayWrite},()=>run(request));
      // Known turn transitions may run on another client or after the observed scope: never retire on outer promise alone.
      if(request.kind==="world" && request.domain==="combat" && ["begin","next","previous","next_round","previous_round","end","delete"].includes(request.request.operation))observed.completion.requires_reconciliation=true;
      response={id,...observed};
    } else response = { id, result: await run(request) };
    });
    if(qualificationFence)qualificationFence.scope(null);
    if(sourceMode==="native-declared"&&response.result&&typeof response.result==="object"&&!Array.isArray(response.result))
      response.result={...response.result,source_policy:nativeSourcePolicyMetadata()};
      }
    }
  } catch (error) {
    if (bootOnly) console.error("native boot failed:", error?.stack ?? String(error));
    try{qualificationFence?.scope(null);}catch{}
    // recycle: an action stopped by its headless guard (a window waiting for a user, a timeout) may have left dnd5e
    // waiting; the parent stops this client after answering, without retrying the operation.
    const diagnosticPhase=fatalDiagnostic?.phase??phase;
    const diagnosticBabele=fatalDiagnostic?fatalDiagnostic.babele:babeleDiagnostic;
    response = { id, error: bootOnly ? (!fatalDiagnostic && !diagnosticBabele && diagnosticPhase==="startup" && error?.code === "native_runtime_incompatible" ? error.message : "Native initialization failed at " + diagnosticPhase + " (" + (error instanceof TypeError ? "TypeError" : error instanceof SyntaxError ? "SyntaxError" : "error") + ")" + formatBabeleDiagnostic(diagnosticBabele,error)+(fatalDiagnostic?.suffix??"")) : String(error?.message ?? "Native operation failed"), restart: !started && (Boolean(error?.restart) || !globalThis.game?.ready), notStarted: !started, recycle: started || Boolean(error?.recycle) };
  }
  response.memory = process.memoryUsage();
  if (!process.connected) process.exit(1);
  busy = false; // Work is complete before the response is sent; the next request may arrive immediately.
  process.send(response, error => { if (error) process.exit(1); });
});
