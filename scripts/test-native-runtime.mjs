import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withWorldTransaction, withMutationTransport } from "../src/world-transaction.mjs";
import {runtimeCompatibility, assertRuntimeCompatibility, expectedMediaRejection} from "../native-client/runtime-compatibility.mjs";
import {nativeFailure, nativeWorkerOptions, sendNativeRequest} from "../src/native-advancement.mjs";

test("Foundry 14 preflight refuses absent upsert APIs without modifying globals", () => {
  const realm = { ...globalThis, Map: class {}, Set: class {}, fetch, structuredClone, AbortSignal, Headers };
  const report = runtimeCompatibility("14.371", realm);
  assert.equal(report.compatible, false);
  assert.ok(report.missing.includes("Map.prototype.getOrInsert"));
  assert.ok(report.missing.includes("Set.prototype.difference"));
  assert.throws(() => assertRuntimeCompatibility("14.371", realm), /Native runtime incompatible/);
  assert.equal(realm.Map.prototype.getOrInsert, undefined);
});
test("unknown core version refuses admission", () => {
  assert.ok(runtimeCompatibility(undefined).missing.includes("Foundry core version"));
});
test("boot failures are startup failures; only dispatched writes are uncertain", () => {
  const timeout = {error:"timeout",timeout:true,transportFailure:"timeout"};
  assert.equal(nativeFailure(timeout,"boot",true).code,"native_timeout_before_mutation");
  assert.equal(nativeFailure(timeout,"boot",true).outcome,"not_started");
  assert.equal(nativeFailure(timeout,"boot",false).code,"native_startup_timeout");
  assert.equal(nativeFailure({error:"exit"},"boot",true).code,"native_startup_failed");
  for(const mayWrite of [true,false]){
    const error=nativeFailure(timeout,"boot_dispatched",mayWrite);
    assert.equal(error.code,"native_startup_failed");
    assert.equal(error.outcome,"not_started");
    assert.equal(error.requestedOperationDispatched,false);
  }
  assert.equal(nativeFailure(timeout,"execute",false).code,"native_read_timeout");
  assert.equal(nativeFailure(timeout,"execute",true).outcome,"uncertain");
  // The worker asserts that no database write was sent: a refusal, not an uncertain write.
  assert.equal(nativeFailure({error:"no slot",notStarted:true},"execute",true).outcome,"not_started");
  // A lost transport stays uncertain whatever the last report said.
  assert.equal(nativeFailure({error:"exit",notStarted:true,transportFailure:"exit"},"execute",true).outcome,"uncertain");
  assert.equal(nativeFailure({error:"IPC failed"},"execute",false).code,"native_read_failed");
  assert.equal(expectedMediaRejection(new Error("fatal")),false);
});
test("boot IPC contains no executable operation; timeout removes pending request", async () => {
  let sent, killed = 0;
  const worker = {pending:new Map(),child:{send(value,cb){sent=value;cb(null);}}};
  const result = await sendNativeRequest(worker,{bootOnly:true,connection:{}},{timeoutMs:10,stopWorker:()=>{killed++;}});
  assert.equal(sent.request,undefined);
  assert.equal(result.timeout,true);
  assert.equal(killed,1);
  assert.equal(worker.pending.size,0);
});
test("real worker imports dependencies and probes browser realm under unchanged permission flags", {timeout:30000}, async t => {
  const report=runtimeCompatibility("14.371");
  if (!process.allowedNodeEnvironmentFlags.has("--permission")) {
    assert.equal(report.compatible,false);
    return t.skip("Node does not support the existing worker permission flag");
  }
  const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions());
  const worker={child,pending:new Map()};
  const receive=message=>{const callback=worker.pending.get(message.id);worker.pending.delete(message.id);callback?.(message);};
  child.on("message",receive);
  const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exit"});worker.pending.clear();};
  child.once("exit",fail);child.once("error",fail);
  try {
    const response=await sendNativeRequest(worker,{probeOnly:true,connection:{coreVersion:"14.371"}},{timeoutMs:20000,stopWorker:()=>child.kill("SIGKILL")});
    assert.ok(response.result, response.error);
    assert.deepEqual(response.result.before.missing,report.missing);
    assert.deepEqual(response.result.after.missing,report.missing);
    if(Number(process.versions.node.split(".")[0])===26) assert.equal(response.result.after.compatible,true);
  } finally {child.kill("SIGKILL");}
});

test("real worker refuses execution without boot, fails on a direct startup error and survives detached page errors", {timeout:30000}, async t => {
  if (!runtimeCompatibility("14.371").compatible) return t.skip("Foundry 14 features unavailable (expected preflight refusal)");
  let html = "";
  const server=createServer((_req,res)=>{res.setHeader("Content-Type","text/html");res.end(html);});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const connection={coreVersion:"14.371",url:"http://127.0.0.1:"+server.address().port,session:"synthetic",userId:"synthetic"};
  const request = async (payload) => {
    const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions());
    const worker={child,pending:new Map()};
    child.on("message",m=>{const callback=worker.pending.get(m.id);worker.pending.delete(m.id);callback?.(m);});
    const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exited"});worker.pending.clear();};
    child.once("exit",fail);child.once("error",fail);
    try {return await sendNativeRequest(worker,payload,{timeoutMs:5000,stopWorker:()=>child.kill("SIGKILL")});}
    finally {child.kill("SIGKILL");}
  };
  try {
    const premature=await request({connection,request:{kind:"build",apply:true}});
    assert.match(premature.error,/not booted/);
    assert.equal(premature.notStarted,true);
    html='<script>throw new TypeError("synthetic direct failure")</script>';
    const direct=await request({connection,bootOnly:true});
    assert.match(direct.error,/initialization failed at scripts/);
    assert.equal(direct.timeout,undefined);
    html='<script>globalThis.Hooks={once(){},on(){},off(){}};setTimeout(()=>Promise.reject(new Error("synthetic rejection")),10)</script>';
    // Browser semantics: a detached rejection is reported, not fatal. Without a ready hook, boot times out.
    const detached=await request({connection,bootOnly:true});
    assert.equal(detached.timeout,true);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("pre-dispatch refusal and failed boot clear the operation receipt; a dispatched mutation retains it", async () => {
  const prior=process.env.SNAPSHOT_DIR;
  const dir=await mkdtemp(join(tmpdir(),"native-runtime-receipts-"));
  process.env.SNAPSHOT_DIR=dir;
  const session={world:{id:"synthetic-runtime"}};
  const timedOut={error:"timeout",timeout:true,transportFailure:"timeout"};
  const pending=async()=>(await readdir(dir)).filter(n=>n.endsWith(".pending"));
  const invoke=(phase,world=session)=>withWorldTransaction(()=>withMutationTransport(world,"native:build",async()=>{throw nativeFailure(timedOut,phase,true);}));
  try {
    await assert.rejects(invoke("boot"),/native_timeout_before_mutation/);
    assert.equal((await pending()).length,0);
    await assert.rejects(invoke("boot_dispatched"),/native_startup_failed/);
    assert.equal((await pending()).length,0);
    await assert.rejects(invoke("execute",{world:{id:"synthetic-runtime-2"}}),/reconciliation/);
    assert.equal((await pending()).length,1);
  } finally {
    if(prior===undefined)delete process.env.SNAPSHOT_DIR;else process.env.SNAPSHOT_DIR=prior;
    await rm(dir,{recursive:true,force:true});
  }
});

import {waitForBabele} from "../native-client/babele-readiness.mjs";
function babeleFixture({version="2.9.1", reject=false, initMode="success"}={}) {
  const events=new Map(), calls=[];
  const hooks={
    once(name,fn){events.set(name,fn);return fn;},
    off(name,fn){if(events.get(name)===fn)events.delete(name);},
    emit(name,...args){const fn=events.get(name);events.delete(name);fn?.(...args);}
  };
  class Facade {
    async init(callback){
      if(initMode==="load_failure")return false;
      if(initMode==="reject")throw new TypeError("PRIVATE_INIT_DETAIL");
      hooks.emit("babele.dataLoaded");
      if(initMode==="after_data_failure")return false;
      try{await callback?.(this);}catch{return false;}
      return true;
    }
    async applyRuntimeTranslations(options) {
      calls.push({self:this,options});
      if(reject)throw Error("synthetic Babele failure");
      return "native";
    }
  }
  const babele=new Facade();
  const game={babele,modules:new Map([["babele",{id:"babele",active:true,version}]]),version:"14.371",system:{version:"6.1.0"}};
  return {game,babele,hooks,calls,events};
}
test("Babele boot uses native shareSources=false and waits for its own ready hook",async()=>{
  const f=babeleFixture(), gate=waitForBabele(f.hooks);
  let ready=false;
  gate.ready.then(()=>{ready=true;});
  f.hooks.emit("babele.init",f.babele);
  assert.equal(await f.babele.init(async babele=>{
    assert.equal(await babele.applyRuntimeTranslations({shareSources:true,notify:false}),"native");
  }),true);
  assert.deepEqual(f.calls,[{self:f.babele,options:{shareSources:false,notify:false}}]);
  await Promise.resolve();
  assert.equal(ready,false);
  f.hooks.emit("babele.ready");
  await gate.ready;
  gate.close();
  assert.equal(Object.hasOwn(f.babele,"init"),false);
});
test("Babele native failure is not readiness and the error propagates",async()=>{
  const f=babeleFixture({reject:true}), gate=waitForBabele(f.hooks);
  f.hooks.emit("babele.init",f.babele);
  await assert.rejects(f.babele.applyRuntimeTranslations({shareSources:true}),/synthetic Babele failure/);
  await assert.rejects(gate.ready,/synthetic Babele failure/);
  assert.equal(f.calls[0].options.shareSources,false);
  gate.close();
});

test("restricted worker waits for Babele native application before acknowledging boot", {timeout:30000}, async t=>{
  if(!runtimeCompatibility("14.371").compatible)return t.skip("Foundry 14 features unavailable");
  let mode="success", settingsWrites=0;
  const inline=`<script>
    globalThis.Hooks={
      listeners:new Map(),
      once(n,fn){return this.add(n,fn,true)},
      on(n,fn){return this.add(n,fn,false)},
      add(n,fn,once){const a=this.listeners.get(n)??[];a.push({fn,once});this.listeners.set(n,a);return fn;},
      off(n,fn){this.listeners.set(n,(this.listeners.get(n)??[]).filter(x=>x.fn!==fn));},
      callAll(n,...args){for(const x of [...(this.listeners.get(n)??[])]){if(x.once)this.off(n,x.fn);x.fn(...args);}}
    };
  </script><script src="/modules/babele/script/babele.js"></script>`;
  const script=()=>`
    class Facade{
      async init(callback){
        if(${JSON.stringify(mode)}==="load_failure")return false;
        if(${JSON.stringify(mode)}.startsWith("fatal_")){
          setTimeout(()=>{
            if(${JSON.stringify(mode)}==="fatal_detached")Promise.reject(new Error("PRIVATE_ASYNC",{cause:Object.assign(new Error("PRIVATE_NETWORK"),{code:"ECONNRESET"})}));
            if(${JSON.stringify(mode)}==="fatal_window")window.dispatchEvent(new ErrorEvent("error",{error:new ReferenceError("PRIVATE_WINDOW")}));
            if(${JSON.stringify(mode)}==="fatal_hook"){
              Hooks.callAll("error","PRIVATE_LOCATION",new TypeError("PRIVATE_HOOK"));
              // A later synchronous observation must not rewrite the first fatal snapshot.
              Hooks.callAll("babele.dataLoaded");
              window.dispatchEvent(new ErrorEvent("error",{error:new SyntaxError("PRIVATE_LATER")}));
            }
            if(${JSON.stringify(mode)}==="fatal_dom"){
              document.addEventListener("synthetic-failure",()=>{throw new RangeError("PRIVATE_DOM");},{once:true});
              document.dispatchEvent(new Event("synthetic-failure"));
            }
          },30);
          await new Promise(resolve=>setTimeout(resolve,80));
        }
        if(${JSON.stringify(mode)}==="form_controls"){
          await new Promise(resolve=>setTimeout(resolve,30));
          if(globalThis.formControlsVerified!==true)return false;
          const response=await fetch("/synthetic-dom-verified",{signal:new AbortController().signal});
          if(!response.ok)return false;
        }
        Hooks.callAll("babele.dataLoaded");
        try{await callback(this);return true;}catch{return false;}
      }
      async applyRuntimeTranslations(options){
        if(options.shareSources)await fetch("/synthetic-setting",{method:"POST"});
        await new Promise(resolve=>setTimeout(resolve,60));
        if(${JSON.stringify(mode)}==="failure")throw Object.assign(Error("synthetic Babele application failure"),{code:"native_runtime_incompatible"});
        await fetch("/synthetic-applied");
      }
    }
    Hooks.once("init",()=>{game.babele=new Facade();Hooks.callAll("babele.init",game.babele);});
    Hooks.once("ready",async()=>{
      const initialized=await game.babele.init(babele=>babele.applyRuntimeTranslations({shareSources:true}));
      if(initialized)Hooks.callAll("babele.ready");
    });
    document.addEventListener("DOMContentLoaded",()=>{
      globalThis.game={user:{id:"synthetic",role:4},world:{id:"synthetic"},socket:{connected:true},modules:new Map([["babele",{version:"2.9.1"}]])};
      Hooks.callAll("init");Hooks.callAll("ready");
      if(${JSON.stringify(mode)}==="form_controls"){
        const require=(ok,label)=>{if(!ok)throw Error("DOM regression: "+label);};
        // This synthetic custom control follows the installed Foundry form
        // contract without copying proprietary source or any campaign data.
        class SyntheticControl extends HTMLElement{
          static formAssociated=true;
          constructor(){super();this.internals=this.attachInternals();}
          get form(){return this.internals.form;}
          get disabled(){return this.matches(":disabled");}
          connectedCallback(){
            this.controller=new AbortController();
            this.calls=0;
            this.disabledAtConnect=this.disabled;
            this.addEventListener("synthetic",{handleEvent:()=>this.calls++},Object.freeze({signal:this.controller.signal}));
            this.connectedOK=true;
          }
          disconnectedCallback(){this.controller?.abort();}
        }
        customElements.define("synthetic-control",SyntheticControl);
        const fieldset=document.createElement("fieldset");
        const legend=document.createElement("legend");
        const first=document.createElement("synthetic-control");
        const second=document.createElement("synthetic-control");
        const native=document.createElement("input");
        legend.append(first);fieldset.append(legend,second,native);
        fieldset.disabled=true;
        document.body.append(fieldset);
        require(first.connectedOK&&second.connectedOK,"connected");
        require(!first.disabledAtConnect&&second.disabledAtConnect,"fieldset first legend");
        require(!first.disabled&&first.matches(":enabled"),"enabled custom");
        require(second.disabled&&second.matches(":disabled"),"disabled custom");
        require(fieldset.querySelectorAll("synthetic-control:disabled").length===1,"compound selector");
        require(native.matches(":disabled"),"native fieldset");
        first.setAttribute("disabled","");
        require(first.disabled&&!first.matches(":enabled"),"own disabled attribute");
        first.removeAttribute("disabled");
        fieldset.disabled=false;
        require(!second.disabled&&!native.matches(":disabled"),"toggle fieldset");
        const nested=document.createElement("fieldset");
        nested.disabled=true;
        const inner=document.createElement("synthetic-control");
        nested.append(inner);legend.append(nested);
        require(inner.disabled,"independent inner fieldset");
        second.dispatchEvent(new Event("synthetic"));
        second.controller.abort();
        second.dispatchEvent(new Event("synthetic"));
        require(second.calls===1,"native signal abort");
        const aborted=new AbortController();aborted.abort();
        let calls=0;
        second.addEventListener("preaborted",()=>calls++,{signal:aborted.signal});
        second.dispatchEvent(new Event("preaborted"));
        require(calls===0,"preaborted");
        const c=new AbortController(), callback=()=>calls++;
        second.addEventListener("once",callback,{once:true,capture:true,signal:c.signal});
        second.dispatchEvent(new Event("once"));second.dispatchEvent(new Event("once"));
        require(calls===1,"once");
        second.addEventListener("remove",callback,{capture:true,signal:c.signal});
        second.removeEventListener("remove",callback,true);
        second.dispatchEvent(new Event("remove"));
        require(calls===1,"remove with capture");
        const options={get capture(){return false},get once(){return false},get passive(){return false},get signal(){return c.signal}};
        window.addEventListener("window-signal",callback,options);
        window.dispatchEvent(new Event("window-signal"));
        c.abort();window.dispatchEvent(new Event("window-signal"));
        require(calls===2,"window signal");
        const real=document.defaultView;
        const domController=new real.AbortController();
        second.addEventListener("dom-signal",callback,{signal:domController.signal});
        domController.abort();second.dispatchEvent(new Event("dom-signal"));
        require(calls===2,"DOM signal unchanged");
        fieldset.remove();
        globalThis.formControlsVerified=true;
      }
    },{once:true});
  `;
  let applications=0,domVerified=0;
  const server=createServer((req,res)=>{
    const url=req.url;
    if(url==="/synthetic-setting"){settingsWrites++;res.end("ok");}
    else if(url==="/synthetic-applied"){applications++;res.end("ok");}
    else if(url==="/synthetic-dom-verified"){domVerified++;res.end("ok");}
    else if(url==="/modules/babele/script/babele.js"){res.setHeader("Content-Type","text/javascript");res.end(script());}
    else{res.setHeader("Content-Type","text/html");res.end(inline);}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const connection={coreVersion:"14.371",url:"http://127.0.0.1:"+server.address().port,session:"synthetic",userId:"synthetic",role:4,worldId:"synthetic"};
  const request=async()=>{
    const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions());
    const worker={child,pending:new Map()};
    child.on("message",m=>{const callback=worker.pending.get(m.id);worker.pending.delete(m.id);callback?.(m);});
    const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exited"});worker.pending.clear();};
    child.once("exit",fail);child.once("error",fail);
    try{return await sendNativeRequest(worker,{connection:{...connection,modules:["babele"]},bootOnly:true},{timeoutMs:8000,stopWorker:()=>child.kill("SIGKILL")});}
    finally{child.kill("SIGKILL");}
  };
  try{
    const good=await request();
    assert.equal(good.result?.ready,true,good.error);
    assert.equal(good.result.metrics.babele,true);
    assert.deepEqual(good.result.metrics.loadedModules,["babele"]);
    assert.equal(applications,1);
    assert.equal(settingsWrites,0);
    mode="failure";
    const failed=await request();
    assert.equal(failed.result,undefined);
    assert.match(failed.error,/initialization failed at babele_ready/);
    assert.equal(failed.timeout,undefined);
    mode="load_failure";
    const load=await request();
    assert.equal(load.result,undefined);
    assert.equal(load.timeout,undefined);
    assert.match(load.error,/initialization failed at babele_ready/);
    // Browser semantics: detached, window, hook and DOM callback errors are reported, the client keeps booting.
    for(const failure of ["fatal_detached","fatal_window","fatal_hook","fatal_dom"]){
      mode=failure;
      const survived=await request();
      assert.equal(survived.result?.ready,true,failure+": "+survived.error);
    }
    assert.equal(settingsWrites,0);
    assert.equal(applications,5);
    mode="form_controls";
    const form=await request();
    assert.equal(form.result?.ready,true,form.error);
    assert.equal(form.result.metrics.babele,true);
    assert.equal(domVerified,1);
    assert.equal(applications,6);
    assert.equal(settingsWrites,0);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("a cold read boot creates no world receipt",async()=>{
  const {runNativeBootWithReceipt}=await import("../src/native-advancement.mjs");
  const prior=process.env.SNAPSHOT_DIR;
  const dir=await mkdtemp(join(tmpdir(),"native-read-boot-"));
  process.env.SNAPSHOT_DIR=dir;
  const session={world:{id:"read-boot"},userId:"reader"};
  try {
    await assert.rejects(withWorldTransaction(()=>runNativeBootWithReceipt(session,false,async()=>{
      throw nativeFailure({error:"lost boot reply"},"boot_dispatched",false);
    })),/native_startup_failed/);
    assert.deepEqual((await readdir(dir).catch(()=>[])).filter(n=>n.endsWith(".pending")),[]);
    assert.equal(await withWorldTransaction(()=>runNativeBootWithReceipt(session,false,async()=>({ready:true}))).then(x=>x.ready),true);
  } finally {
    if(prior===undefined)delete process.env.SNAPSHOT_DIR;else process.env.SNAPSHOT_DIR=prior;
    await rm(dir,{recursive:true,force:true});
  }
});

test("constructable stylesheets: replaceSync and adoptedStyleSheets exist headless (dnd5e custom elements)", async () => {
  const { createBrowserEnvironment } = await import("../native-client/browser-env.mjs");
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  try {
    const { window } = createBrowserEnvironment({ url: "http://127.0.0.1/" });
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(":host { display: inline-block; } svg { fill: currentColor; }");
    assert.equal(sheet.cssRules.length, 2);
    assert.equal(await sheet.replace("a { color: red; }"), sheet);
    assert.equal(sheet.cssRules.length, 1);
    const host = window.document.createElement("div");
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [sheet];
    assert.deepEqual(root.adoptedStyleSheets, [sheet]);
    window.close();
  } finally {
    for (const key of Object.keys(Object.getOwnPropertyDescriptors(globalThis))) if (!(key in saved)) delete globalThis[key];
    for (const [key, desc] of Object.entries(saved)) { try { Object.defineProperty(globalThis, key, desc); } catch {} }
  }
});
