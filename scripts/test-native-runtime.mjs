import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withWorldTransaction, withMutationTransport } from "../src/world-transaction.mjs";
import {runtimeCompatibility, assertRuntimeCompatibility, expectedMediaRejection, formatNativeFatalDiagnostic} from "../native-client/runtime-compatibility.mjs";
import {nativeFailure, nativeWorkerOptions, sendNativeRequest} from "../src/native-advancement.mjs";
import {nativeQualificationLoaderEnv,validateNativeLoaderDirectory} from "../src/native-runtime-loader.mjs";
import {closeQualificationClient} from "../native-client/qualification-shutdown.mjs";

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
test("timeout and loss distinguish boot from dispatched writes and reads", () => {
  const timeout = {error:"timeout",timeout:true,transportFailure:"timeout"};
  assert.equal(nativeFailure(timeout,"boot",true).code,"native_timeout_before_mutation");
  assert.equal(nativeFailure(timeout,"boot",true).outcome,"not_started");
  assert.equal(nativeFailure(timeout,"boot",false).code,"native_startup_timeout");
  assert.equal(nativeFailure({error:"exit"},"boot",true).code,"native_startup_failed");
  for(const mayWrite of [true,false]){
    const error=nativeFailure(timeout,"boot_dispatched",mayWrite);
    assert.equal(error.code,"native_boot_effects_uncertain");
    assert.equal(error.outcome,"uncertain");
    assert.equal(error.requestedOperationDispatched,false);
  }
  assert.equal(nativeFailure(timeout,"execute",false).code,"native_read_timeout");
  assert.equal(nativeFailure(timeout,"execute",true).outcome,"uncertain");
  assert.equal(nativeFailure({error:"exit",notStarted:true},"execute",true).outcome,"uncertain");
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
  const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions({qualification:true}));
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

test("real worker refuses execution without boot and reports fatal direct/detached startup errors promptly", {timeout:30000}, async t => {
  if (!runtimeCompatibility("14.371").compatible) return t.skip("Foundry 14 features unavailable (expected preflight refusal)");
  let html = "";
  const server=createServer((_req,res)=>{res.setHeader("Content-Type","text/html");res.end(html);});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const connection={coreVersion:"14.371",url:"http://127.0.0.1:"+server.address().port,session:"synthetic",userId:"synthetic"};
  const request = async (payload) => {
    const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions({qualification:true}));
    const worker={child,pending:new Map()};
    child.on("message",m=>{const callback=worker.pending.get(m.id);worker.pending.delete(m.id);callback?.(m);});
    const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exited"});worker.pending.clear();};
    child.once("exit",fail);child.once("error",fail);
    try {return await sendNativeRequest(worker,payload,{timeoutMs:5000,stopWorker:()=>child.kill("SIGKILL")});}
    finally {child.kill("SIGKILL");}
  };
  try {
    const shutdown=await request({connection,shutdownOnly:true});
    assert.match(shutdown.error,/Invalid qualification shutdown/);
    assert.equal(shutdown.notStarted,true);
    const premature=await request({connection,request:{kind:"build",apply:true}});
    assert.match(premature.error,/not booted/);
    assert.equal(premature.notStarted,true);
    html='<script>throw new TypeError("synthetic direct failure")</script>';
    const direct=await request({connection,bootOnly:true});
    assert.match(direct.error,/initialization failed at scripts/);
    assert.equal(direct.timeout,undefined);
    html='<script>globalThis.Hooks={once(){},on(){},off(){}};setTimeout(()=>Promise.reject(new Error("synthetic rejection")),10)</script>';
    const detached=await request({connection,bootOnly:true});
    assert.match(detached.error,/initialization failed at ready_hook/);
    assert.match(detached.error,/native_fatal origin=unhandled_rejection kind=error causeKind=none/);
    assert.doesNotMatch(detached.error,/synthetic rejection/);
    assert.equal(detached.timeout,undefined);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("pre-dispatch refusal clears operation receipt; failed boot IPC or dispatched mutation retains it", async () => {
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
    await assert.rejects(invoke("boot_dispatched"),error=>error.operationReceipt?.status==="uncertain"&&/native_boot_effects_uncertain.*reconciliation/.test(error.message));
    assert.equal((await pending()).length,1);
    await assert.rejects(invoke("execute",{world:{id:"synthetic-runtime-2"}}),/reconciliation/);
    assert.equal((await pending()).length,2);
  } finally {
    if(prior===undefined)delete process.env.SNAPSHOT_DIR;else process.env.SNAPSHOT_DIR=prior;
    await rm(dir,{recursive:true,force:true});
  }
});

import {waitForBabele,BABELE_ADAPTER,formatBabeleDiagnostic} from "../native-client/babele-readiness.mjs";
import {nativeProfileDigest} from "../native-client/native-projection-proof.mjs";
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
  const f=babeleFixture(), gate=waitForBabele(f.hooks,()=>f.game);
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
  assert.equal(await gate.ready,BABELE_ADAPTER);
  gate.check();
  const boot={loaded:["/modules/babele/script/babele.js"],skipped:[]};
  assert.notEqual(nativeProfileDigest(f.game,boot),nativeProfileDigest(f.game,{...boot,adapters:[BABELE_ADAPTER],checkAdapters:()=>gate.check()}));
  f.babele.applyRuntimeTranslations=()=>{};
  assert.throws(()=>gate.check(),/changed/);
  gate.close();
});
test("Babele gate refuses unsupported version and premature ready",async()=>{
  for(const [version,emitInit] of [["2.9.2",true],["2.9.1",false],["2.9.1",true]]) {
    const f=babeleFixture({version}), gate=waitForBabele(f.hooks,()=>f.game);
    if(emitInit)f.hooks.emit("babele.init",f.babele);
    f.hooks.emit("babele.ready");
    await assert.rejects(gate.ready,/Unsupported|not independently observed/);
    gate.close();
    assert.equal(f.calls.length,0);
  }
});
test("Babele native failure is not readiness and the error propagates",async()=>{
  const f=babeleFixture({reject:true}), gate=waitForBabele(f.hooks,()=>f.game);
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
          await new Promise(()=>{});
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
    const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions({qualification:true}));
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
    assert.equal(good.result.metrics.babeleReady,true);
    assert.equal(good.result.metrics.babeleVersion,"2.9.1");
    assert.deepEqual(good.result.metrics.babeleDiagnostic,{initHook:true,dataLoaded:true,applicationEntered:true,applicationResolved:true,readyHook:true,initResult:"true",category:"none",errorKind:"none"});
    assert.deepEqual(good.result.metrics.loadedModules,[{id:"babele",version:"2.9.1"}]);
    assert.equal(applications,1);
    assert.equal(settingsWrites,0);
    mode="failure";
    const failed=await request();
    assert.equal(failed.result,undefined);
    assert.match(failed.error,/initialization failed at babele_ready/);
    assert.match(failed.error,/initHook=1 dataLoaded=1 applicationEntered=1 applicationResolved=0 readyHook=0/);
    assert.match(failed.error,/category=application_error/);
    assert.doesNotMatch(failed.error,/synthetic Babele application failure/);
    mode="load_failure";
    const load=await request();
    assert.equal(load.result,undefined);
    assert.equal(load.timeout,undefined);
    assert.match(load.error,/initHook=1 dataLoaded=0 applicationEntered=0 applicationResolved=0 readyHook=0 initResult=false category=init_false_before_data/);
    for(const [failure,expected] of [
      ["fatal_detached",/native_fatal origin=unhandled_rejection kind=error causeKind=connection_reset/],
      ["fatal_window",/native_fatal origin=window_error kind=reference_error causeKind=none/],
      ["fatal_hook",/native_fatal origin=foundry_hook_error kind=type_error causeKind=none/],
      ["fatal_dom",/native_fatal origin=(window_error|jsdom_error) kind=(range_error|error)/]
    ]){
      mode=failure;
      const fatal=await request();
      assert.equal(fatal.result,undefined);
      assert.equal(fatal.timeout,undefined);
      assert.equal(fatal.notStarted,true);
      assert.match(fatal.error,/initHook=1 dataLoaded=0 applicationEntered=0 applicationResolved=0 readyHook=0 initResult=pending category=boot_aborted/);
      assert.match(fatal.error,expected);
      assert.doesNotMatch(fatal.error,/PRIVATE_/);
      assert.equal(nativeFailure(fatal,"boot_dispatched",false).code,"native_boot_effects_uncertain");
    }
    assert.equal(settingsWrites,0);
    assert.equal(applications,1);
    mode="form_controls";
    const form=await request();
    assert.equal(form.result?.ready,true,form.error);
    assert.equal(form.result.metrics.babeleReady,true);
    assert.equal(domVerified,1);
    assert.equal(applications,2);
    assert.equal(settingsWrites,0);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("real worker refuses private capture boot outside existing qualification", {timeout:10000}, async t=>{
 if(!process.allowedNodeEnvironmentFlags.has("--permission"))return t.skip("Node does not support the existing worker permission flag");
 const child=fork(new URL("../native-client/worker.mjs",import.meta.url),nativeWorkerOptions({qualification:true}));
 const worker={child,pending:new Map()};
 child.on("message",m=>{const callback=worker.pending.get(m.id);worker.pending.delete(m.id);callback?.(m);});
 const fail=()=>{for(const callback of worker.pending.values())callback({error:"worker exited"});worker.pending.clear();};
 child.once("exit",fail);child.once("error",fail);
 try{
  // No network access or credentials: reject the mode before boot.
  const connection={coreVersion:"14.371",projectionCapture:true,captureUuids:["Compendium.synthetic.items.Item.AAAAAAAAAAAAAAAA"],role:4,observeCompletion:true};
  const result=await sendNativeRequest(worker,{connection,bootOnly:true},{timeoutMs:5000,stopWorker:()=>child.kill("SIGKILL")});
  assert.equal(result.result,undefined);
  assert.equal(result.notStarted,true);
  assert.match(result.error,/Native initialization failed at startup/);
 }finally{child.kill("SIGKILL");}
});

test("qualification loader never forwards ambient or arbitrary library environment",()=>{
 assert.deepEqual(nativeQualificationLoaderEnv(false,{LD_LIBRARY_PATH:"/tmp/evil",LD_PRELOAD:"/tmp/evil.so"}),{});
 const key="FOUNDRY_NATIVE_QUALIFICATION_LIBATOMIC_DIR";
 for(const [env,platform,version] of [[{[key]:"/x",LD_LIBRARY_PATH:"/y"},"linux","26.14.0"],[{[key]:"/x",LD_LIBRARY_PATH:"/x"},"linux","24.22.3"],[{[key]:"/x",LD_LIBRARY_PATH:"/x"},"darwin","26.14.0"],[{[key]:"/tmp:/x",LD_LIBRARY_PATH:"/tmp:/x"},"linux","26.14.0"]])
   assert.throws(()=>nativeQualificationLoaderEnv(true,env,platform,version));
 assert.throws(()=>nativeQualificationLoaderEnv(false,{[key]:"/x",LD_LIBRARY_PATH:"/x"},"linux","26.14.0"),/ordinary worker/);
});
test("qualification loader accepts only a root-controlled single-library directory",()=>{
 const p="/var/lib/test-loader";
 const dir={uid:0,mode:0o755,isDirectory:()=>true};
 const file={uid:0,mode:0o444,isFile:()=>true,nlink:1,size:123};
 const fs=(override={},names=["libatomic.so.1"])=>({lstatSync:path=>override[path]??(path.endsWith("libatomic.so.1")?file:dir),readdirSync:()=>names});
 assert.equal(validateNativeLoaderDirectory(p,fs()),p);
 for(const path of ["relative","/","/var/../test","/a:b","/a;b","/a b","/a/"]){assert.throws(()=>validateNativeLoaderDirectory(path,fs()));}
 for(const path of ["/","/var","/var/lib",p])for(const stat of [{...dir,uid:994},{...dir,mode:0o777},{...dir,isDirectory:()=>false}])assert.throws(()=>validateNativeLoaderDirectory(p,fs({[path]:stat})));
 for(const stat of [{...file,uid:994},{...file,mode:0o666},{...file,nlink:2},{...file,size:0},{...file,isFile:()=>false}])assert.throws(()=>validateNativeLoaderDirectory(p,fs({[p+"/libatomic.so.1"]:stat})));
 assert.throws(()=>validateNativeLoaderDirectory(p,fs({},["libatomic.so.1","libc.so.6"])));
});

test("cold read boot is journaled before initialization; lost boot reply quarantines the world",async()=>{
  const {runNativeBootWithReceipt}=await import("../src/native-advancement.mjs");
  const prior=process.env.SNAPSHOT_DIR;
  const dir=await mkdtemp(join(tmpdir(),"native-read-boot-receipt-"));
  process.env.SNAPSHOT_DIR=dir;
  const pending=async()=>(await readdir(dir)).filter(n=>n.endsWith(".pending"));
  const session={world:{id:"read-boot"},userId:"reader"};
  let attempts=0;
  try {
    await assert.rejects(withWorldTransaction(()=>runNativeBootWithReceipt(session,false,async()=>{
      attempts++;
      assert.equal((await pending()).length,1);
      throw nativeFailure({error:"lost boot reply"},"boot_dispatched",false);
    })),error=>error.operationReceipt?.status==="uncertain"&&/native_boot_effects_uncertain/.test(error.message));
    assert.equal((await pending()).length,1);
    await assert.rejects(withWorldTransaction(()=>runNativeBootWithReceipt(session,false,async()=>{attempts++;})),/Unresolved MCP mutation receipt/);
    assert.equal(attempts,1);
    assert.equal(await withWorldTransaction(async()=>42),42);
    const fresh={world:{id:"fresh-boot"},userId:"reader"};
    assert.equal(await withWorldTransaction(()=>runNativeBootWithReceipt(fresh,false,async()=>({ready:true}))).then(x=>x.ready),true);
    assert.equal((await pending()).length,1);
    await withWorldTransaction(()=>withMutationTransport(fresh,"native:edit",()=>runNativeBootWithReceipt(fresh,true,async()=>({ready:true}))));
    assert.equal((await pending()).length,1);
  } finally {
    if(prior===undefined)delete process.env.SNAPSHOT_DIR;else process.env.SNAPSHOT_DIR=prior;
    await rm(dir,{recursive:true,force:true});
  }
});


test("boot-only receipt scope is bound to the exact operation, never mixed transports",async()=>{
  const {runNativeBootWithReceipt}=await import("../src/native-advancement.mjs");
  const {bindOperation}=await import("../src/world-transaction.mjs");
  const prior=process.env.SNAPSHOT_DIR,dir=await mkdtemp(join(tmpdir(),"native-boot-scope-"));
  process.env.SNAPSHOT_DIR=dir;
  const session={world:{id:"synthetic-boot-scope"},userId:"reader"};
  const invoke=(id,work)=>withWorldTransaction(async()=>{
    await bindOperation(session,id,{name:"actor_sheet",arguments:{actor:"fixture"}});
    await work();return {content:[{type:"text",text:"{}"}]};
  });
  try{
    const boot=await invoke("read-boot-001",()=>runNativeBootWithReceipt(session,false,async()=>({ready:true})));
    assert.deepEqual(boot._meta["foundry/operation"],{id:"read-boot-001",status:"acknowledged",scope:"native_boot"});
    const warm=await invoke("read-warm-001",async()=>{});assert.equal(warm._meta,undefined);
    const mixed=await invoke("read-mixed-001",async()=>{
      await runNativeBootWithReceipt(session,false,async()=>({ready:true}));
      await withMutationTransport(session,"native:edit",async()=>({status:"committed"}));
    });assert.deepEqual(mixed._meta["foundry/operation"],{id:"read-mixed-001",status:"acknowledged"});
    const reverse=await invoke("read-reverse-001",async()=>{
      await withMutationTransport(session,"native:edit",async()=>({status:"committed"}));
      await runNativeBootWithReceipt(session,false,async()=>({ready:true}));
    });assert.equal(reverse._meta["foundry/operation"].scope,undefined);
    const refused=await invoke("read-refused-001",async()=>{
      await runNativeBootWithReceipt(session,false,async()=>({ready:true}));
      await assert.rejects(withMutationTransport({...session,userId:"changed"},"native:edit",async()=>assert.fail("wrong identity")));
    });assert.equal(refused._meta["foundry/operation"].scope,undefined);
    const twice=await invoke("read-twice-001",async()=>{
      await runNativeBootWithReceipt(session,false,async()=>({ready:true}));
      await runNativeBootWithReceipt(session,false,async()=>({ready:true}));
    });assert.equal(twice._meta["foundry/operation"].scope,undefined);
    const {readFile}=await import("node:fs/promises");
    const journal=await Promise.all((await readdir(join(dir,".operations"))).map(async f=>JSON.parse(await readFile(join(dir,".operations",f),"utf8"))));
    assert.equal(journal.find(x=>x.id==="read-boot-001").scope,"native_boot");
    assert.equal(journal.find(x=>x.id==="read-mixed-001").scope,undefined);
    await assert.rejects(withWorldTransaction(async()=>({content:[],_meta:{"foundry/operation":{id:"fake",scope:"native_boot",status:"acknowledged"}}})),/Unexpected operation receipt/);
    for(const [id,world,work] of [["read-posterror-001","posterror",async()=>{throw Error("post-boot error");}],["read-revoke-001","revoke",async()=>{throw Error("role revoked");}]]){
      const actor={...session,world:{id:world}};
      await assert.rejects(withWorldTransaction(async()=>{await bindOperation(actor,id,{name:"actor_sheet"});await runNativeBootWithReceipt(actor,false,async()=>({ready:true}));await work();}),e=>e.operationReceipt?.scope==="native_boot"&&e.operationReceipt.status==="uncertain");
    }
    await assert.rejects(invoke("read-uncertain-001",()=>runNativeBootWithReceipt(session,false,async()=>{throw Error("lost");})),e=>e.operationReceipt?.scope==="native_boot"&&e.operationReceipt.status==="uncertain");
    assert.equal((await readdir(dir)).filter(n=>n.endsWith(".pending")).length,3);
  }finally{if(prior===undefined)delete process.env.SNAPSHOT_DIR;else process.env.SNAPSHOT_DIR=prior;await rm(dir,{recursive:true,force:true});}
});

test("qualification shutdown acknowledges only an actual disconnect and browser close",()=>{
 const calls=[],socket={connected:true,disconnect(){calls.push("disconnect");this.connected=false;}};
 const dom={window:{close(){calls.push("close");}}},fence={check(){calls.push("fence");}};
 assert.deepEqual(closeQualificationClient({socket,dom,fence}),{shutdown:true,socketDisconnected:true,browserClosed:true});
 assert.deepEqual(calls,["fence","disconnect","close"]);
 const refused={connected:true,disconnect(){}};
 assert.throws(()=>closeQualificationClient({socket:refused,dom,fence}),/did not disconnect/);
 assert.throws(()=>closeQualificationClient({socket:{connected:true,disconnect(){this.connected=false;}},dom:{window:{close(){throw Error("close failed");}}},fence}),/close failed/);
 assert.throws(()=>closeQualificationClient({socket:{connected:true,disconnect(){throw Error("must not reach");}},dom,fence:{check(){throw Error("fence refused");}}}),/fence refused/);
});

test("Babele diagnostics observe native callback false/rejection without changing result or leaking details",async()=>{
 for(const [initMode,category] of [["load_failure","init_false_before_data"],["after_data_failure","init_false_after_data"],["reject","init_rejected"]]){
   const f=babeleFixture({initMode}), reports=[],gate=waitForBabele(f.hooks,()=>f.game,value=>reports.push(value));
   const nativeInit=f.babele.init;
   f.hooks.emit("babele.init",f.babele);
   if(initMode==="reject")await assert.rejects(f.babele.init(()=>{}),/PRIVATE_INIT_DETAIL/);
   else assert.equal(await f.babele.init(()=>{}),false);
   await assert.rejects(gate.ready);
   const report=gate.diagnostic();
   assert.equal(report.category,category);
   assert.equal(report.readyHook,false);
   assert.equal(report.applicationEntered,false);
   assert.doesNotMatch(JSON.stringify(reports)+formatBabeleDiagnostic(report),/PRIVATE_INIT_DETAIL/);
   gate.close();
   assert.equal(f.babele.init,nativeInit);
 }
 const f=babeleFixture(), gate=waitForBabele(f.hooks,()=>f.game);
 f.hooks.emit("babele.init",f.babele);
 assert.equal(await f.babele.init(),true);
 assert.equal(gate.diagnostic().initResult,"not_observed");
 assert.equal(await f.babele.init(babele=>babele.applyRuntimeTranslations({shareSources:true})),true);
 f.hooks.emit("babele.ready");
 assert.equal(await gate.ready,BABELE_ADAPTER);gate.check();gate.close();
 assert.equal(f.calls[0].options.shareSources,false);
 assert.equal(formatBabeleDiagnostic({...gate.diagnostic(),category:"PRIVATE_VALUE"}),"");
});


test("Babele readiness requires exactly one completed successful native callback",async()=>{
 for(const mode of ["no_callback","pending","concurrent","repeated"]){
  const f=babeleFixture(), gate=waitForBabele(f.hooks,()=>f.game);
  f.hooks.emit("babele.init",f.babele);
  if(mode==="no_callback"){
    await f.babele.applyRuntimeTranslations({shareSources:true});
    f.hooks.emit("babele.ready");
    await assert.rejects(gate.ready,/not independently observed/);
  }else if(mode==="repeated"){
    assert.equal(await f.babele.init(b=>b.applyRuntimeTranslations({shareSources:true})),true);
    assert.equal(await f.babele.init(()=>{}),true);
    await assert.rejects(gate.ready,/repeated or concurrent/);
    assert.equal(gate.diagnostic().category,"init_multiple_callbacks");
  }else{
    let release,entered;
    const pending=new Promise(resolve=>{release=resolve;});
    const applied=new Promise(resolve=>{entered=resolve;});
    const first=f.babele.init(async b=>{await b.applyRuntimeTranslations({shareSources:true});entered();await pending;});
    await applied;
    try{
      if(mode==="concurrent"){
        assert.equal(await f.babele.init(()=>{}),true);
        await assert.rejects(gate.ready,/repeated or concurrent/);
      }else{
        f.hooks.emit("babele.ready");
        await assert.rejects(gate.ready,/not independently observed/);
      }
    }finally{release();await first;}
  }
  f.hooks.emit("babele.ready");
  assert.throws(()=>gate.check(),/changed/);
  gate.close();
  assert.equal(f.calls[0].options.shareSources,false);
 }
});

test("native fatal metadata is closed, handles wrapped jsdom causes and never reads cause getters",()=>{
  const inner=Object.assign(new Error("PRIVATE_PATH"),{code:"ERR_ACCESS_DENIED"});
  assert.equal(formatNativeFatalDiagnostic("jsdom_error",Object.assign(new Error("PRIVATE_WRAPPER"),{detail:inner})),
    " [native_fatal origin=jsdom_error kind=error causeKind=permission_denied]");
  assert.equal(formatNativeFatalDiagnostic("window_error",new Error("PRIVATE_OUTER",{cause:new TypeError("PRIVATE_INNER")})),
    " [native_fatal origin=window_error kind=error causeKind=type_error type=unknown frame=unknown caller=unknown]");
  const unknown=Object.assign(new Error("PRIVATE"),{code:"PRIVATE_CODE"});
  Object.defineProperty(unknown,"cause",{get(){throw Error("PRIVATE_GETTER");}});
  assert.equal(formatNativeFatalDiagnostic("unhandled_rejection",unknown),
    " [native_fatal origin=unhandled_rejection kind=error causeKind=none]");
  assert.equal(formatNativeFatalDiagnostic("PRIVATE_ORIGIN",inner),"");
  assert.equal(formatNativeFatalDiagnostic("unhandled_rejection","PRIVATE_REASON"),
    " [native_fatal origin=unhandled_rejection kind=non_error causeKind=none]");
});


test("TypeError diagnostic uses only closed category and frame families",()=>{
 const err=new TypeError("Failed to execute 'addEventListener': member signal is not of type 'AbortSignal'. PRIVATE");
 Object.defineProperty(err,"stack",{value:"TypeError: PRIVATE\n    at convert (/private/node_modules/jsdom/lib/jsdom/living/generated/AbortSignal.js:1:2)\n    at add (/private/native-client/dom-compatibility.mjs:4:5)\n    at init (http://127.0.0.1:30000/scripts/foundry.mjs:6:7)"});
 assert.equal(formatNativeFatalDiagnostic("window_error",err)," [native_fatal origin=window_error kind=type_error causeKind=none type=abort_signal_brand frame=webidl caller=dom_shim]");
 assert.equal(formatNativeFatalDiagnostic("jsdom_error",Object.assign(new Error("PRIVATE"),{detail:err}))," [native_fatal origin=jsdom_error kind=error causeKind=type_error type=abort_signal_brand frame=webidl caller=dom_shim]");
 for(const [message,category] of [
  ["parameter 1 is not of type 'Event'","dom_brand"],["Illegal invocation","receiver_brand"],
  ["thing is not a function","missing_callable"],["Cannot read properties of undefined (reading 'private')","nullish_access"],
  ["value is not iterable","not_iterable"],["Cannot assign to read only property 'private'","readonly_assignment"],
  ["Failed to execute 'private' on 'private'","webidl_operation"],["PRIVATE","unknown"]
 ]){
  assert.match(formatNativeFatalDiagnostic("window_error",new TypeError(message)),new RegExp(" type="+category+" frame="));
 }
});

test("TypeError hints refuse arbitrary getters and custom stack formatting",()=>{
 const error=new TypeError("PRIVATE");
 let called=0;
 Object.defineProperty(error,"stack",{get(){called++;throw Error("PRIVATE_GETTER");}});
 Object.defineProperty(error,"message",{get(){called++;throw Error("PRIVATE_GETTER");}});
 assert.match(formatNativeFatalDiagnostic("window_error",error),/type=unknown frame=unknown caller=unknown/);
 assert.equal(called,0);
 const old=Object.getOwnPropertyDescriptor(Error,"prepareStackTrace");
 const fresh=new TypeError("PRIVATE");
 const data=new TypeError("PRIVATE");
 Object.defineProperty(data,"stack",{value:"TypeError: PRIVATE\n    at convert (/private/node_modules/jsdom/lib/jsdom/living/generated/AbortSignal.js:1:2)"});
 let freshResult,dataResult;
 try{
  Error.prepareStackTrace=()=>{called++;throw Error("PRIVATE_PREPARE");};
  freshResult=formatNativeFatalDiagnostic("window_error",fresh);
  dataResult=formatNativeFatalDiagnostic("window_error",data);
 }finally{if(old)Object.defineProperty(Error,"prepareStackTrace",old);else delete Error.prepareStackTrace;}
 assert.match(freshResult,/type=unknown frame=unknown caller=unknown/);
 assert.match(dataResult,/type=unknown frame=unknown caller=unknown/);
 assert.equal(called,0);

});

test("TypeError family detects an actual jsdom WebIDL brand refusal",async()=>{
 const {JSDOM}=await import("jsdom");
 const dom=new JSDOM("");
 try{
  let failure;
  try{dom.window.document.addEventListener("test",()=>{},{signal:new AbortController().signal});}
  catch(e){failure=e;}
  assert.ok(failure instanceof TypeError);
  const closed=formatNativeFatalDiagnostic("window_error",failure);
  assert.match(closed,/type=abort_signal_brand frame=webidl/);
  assert.doesNotMatch(closed,/addEventListener|node_modules|AbortSignal|\.js:/);
 }finally{dom.window.close();}
});


test("TypeError stack inspection refuses modified prototype formatting before access",()=>{
 let called=0,result;
 const error=new TypeError("PRIVATE");
 const old=Object.getOwnPropertyDescriptor(TypeError.prototype,"name");
 try{
  Object.defineProperty(TypeError.prototype,"name",{configurable:true,get(){called++;throw Error("PRIVATE_NAME");}});
  result=formatNativeFatalDiagnostic("window_error",error);
 }finally{Object.defineProperty(TypeError.prototype,"name",old);}
 assert.match(result,/type=unknown frame=unknown caller=unknown/);
 assert.equal(called,0);
 const fresh=new TypeError("PRIVATE");
 const oldToString=Object.getOwnPropertyDescriptor(Error.prototype,"toString");
 try{
  Object.defineProperty(Error.prototype,"toString",{...oldToString,value(){called++;throw Error("PRIVATE_FORMAT");}});
  result=formatNativeFatalDiagnostic("window_error",fresh);
 }finally{Object.defineProperty(Error.prototype,"toString",oldToString);}
 assert.match(result,/type=unknown frame=unknown caller=unknown/);
 assert.equal(called,0);
});
