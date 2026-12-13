import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {selectedKeys,template,keys,assertReceipt} from "./character-qualification-stream.mjs";
test("selection is explicit ordered subset, full matrix is unchanged",()=>{
 assert.equal(keys.length,21); assert.equal(template().paths.reduce((n,p)=>n+p.levels.length,0),268);
 assert.deepEqual(selectedKeys({selected_paths:["fighter"]}),["fighter"]);
 for(const paths of [[],["fighter","fighter"],["unknown"],["R01","fighter"]])assert.throws(()=>selectedKeys({selected_paths:paths}));
});
test("version-targeted locator macro templates never choose option automatically",()=>{
 const m=JSON.parse(readFileSync(new URL("./character-qualification-macros.json",import.meta.url)));
 assert.equal(m["choose-option"][0].selector,"${exact_option}");
 assert.equal(m["choose-select"][0].value,"${exact_value}");
 assert.equal(m["finish-advancement"][1].action,"wait_hidden");
});
test("uncertain native inventory and build receipt cannot continue",()=>{
 const id="operation-123";const r={_meta:{"foundry/operation":{id,status:"acknowledged"}}};
 for(const value of [{status:"committed",native_completion:{requires_reconciliation:true}},{status:"committed"},{status:"committed",actor:{partial:true},native_completion:{requires_reconciliation:false}}])assert.throws(()=>assertReceipt(r,value,id));
});

import {qualificationRequestScope} from "../native-client/qualification-boundary.mjs";
import {verifyNamespaceEvidence,verifyInitialNamespacePin,INITIAL_NAMESPACE_PIN,attestQualificationWorker,MAX_WITNESS_AGE_CS,bindQualificationWorkerTrust} from "./character-qualification-network.mjs";
import {verifyWorkerQualificationEvidence,hasProxyEnvironment} from "../native-client/qualification-network-proof.mjs";
import {spawn,spawnSync} from "node:child_process";
import {nativeQualificationLoaderEnv} from "../src/native-runtime-loader.mjs";
import {once} from "node:events";
import {fileURLToPath} from "node:url";
test("worker scope accepts exact #180 inventory route only and never permits a different fixture",()=>{
 const actor={name:"[MCP TEST] fixture"}, actors=new Map([["a",actor],["b",{name:"other"}]]);
 const connection={approvedItems:["source"],qualification:{names:[actor.name]}};
 const req={kind:"world",domain:"import",request:{operation:"inventory",sourceUuid:"source",actorId:"a"}};
 assert.equal(qualificationRequestScope(req,connection,actors),actor.name);
 for(const invalid of [{...req,domain:"import_item"},{...req,apply:false,domain:"combat"},{...req,request:{...req.request,actorId:"b"}},{...req,request:{...req.request,sourceUuid:"wrong"}},{...req,request:{...req.request,operation:"scroll"}}])assert.throws(()=>qualificationRequestScope(invalid,connection,actors));
 assert.equal(qualificationRequestScope({kind:"build",apply:false},connection,actors),null);
 assert.equal(qualificationRequestScope({kind:"build",apply:true,name:actor.name},connection,actors),actor.name);
});
const networkFixture=()=>({self:"net:[12]",init:"net:[11]",links:[{ifname:"lo",flags:["LOOPBACK","UP"]}],
  addresses:[{ifname:"lo",addr_info:[{family:"inet",local:"127.0.0.1",prefixlen:8},{family:"inet6",local:"::1",prefixlen:128}]}],
  routes:[{dev:"lo",dst:"127.0.0.0/8"},{dev:"lo",dst:"::1"}],listeners:["127.0.0.1:30001"],udpListeners:[],port:"30001",proxy:false});
test("namespace preflight rejects shared namespace, unaddressed links, nonlocal addresses/routes, extra ports and proxies",()=>{
 const x=networkFixture();
 assert.equal(verifyNamespaceEvidence(x).netNamespace,x.self);
 for(const invalid of [{init:x.self},{links:[...x.links,{ifname:"veth0"}]},{links:[{ifname:"lo",flags:["LOOPBACK"]}]},
   {addresses:[{ifname:"lo",addr_info:[...x.addresses[0].addr_info,{family:"inet",local:"10.1.2.3",prefixlen:24}]}]},
   {addresses:[{ifname:"lo",addr_info:[]}]},{routes:[{dev:"lo",dst:"default"}]},{routes:[{dev:"eth0",dst:"10.0.0.0/8"}]},
   {routes:[{dev:"lo",dst:"10.0.0.0/8"}]},{routes:[{dev:"lo",dst:"127.0.0.1",gateway:"127.0.0.2"}]},
   {routes:[{dev:"lo",dst:"127.0.0.0/7"}]},{routes:[{dev:"lo",dst:"::/0"}]},
   {listeners:[...x.listeners,"127.0.0.1:30000"]},{listeners:[]},{udpListeners:["127.0.0.1:5353"]},
   {proxy:true},{proxy:undefined},{port:"30000"},{port:"65536"}])assert.throws(()=>verifyNamespaceEvidence({...x,...invalid}));
});
const dir=(uid=0,mode=0o755)=>({uid,mode,isDirectory:()=>true});
const pin=(uid=0,mode=0o444,ino=11)=>({uid,mode,ino,isFile:()=>true});
const mount=(root="net:[11]",type="nsfs",path=INITIAL_NAMESPACE_PIN)=>"42 1 0:4 "+root+" "+path+" rw - "+type+" nsfs rw\n";
const pinFixture=()=>({directories:[dir(),dir(),dir()],pin:pin(),fsType:0x6e736673,mountinfo:mount(),direct:"net:[11]"});
test("operator pin corroborates PID 1; only permission-denied permits the independently pinned fallback",()=>{
 const x=pinFixture();
 assert.deepEqual(verifyInitialNamespacePin(x),{initNamespace:"net:[11]",initSource:"pid1+operator-pin"});
 for(const code of ["EACCES","EPERM"])
   assert.deepEqual(verifyInitialNamespacePin({...x,direct:undefined,directError:code}),{initNamespace:"net:[11]",initSource:"operator-pin"});
 for(const code of ["ENOENT","EIO","UNKNOWN"])
   assert.throws(()=>verifyInitialNamespacePin({...x,direct:undefined,directError:code}));
 assert.throws(()=>verifyInitialNamespacePin({...x,direct:"net:[12]"}));
 assert.throws(()=>verifyInitialNamespacePin({...x,directError:"EACCES"}));
});
test("untrusted path, regular file, symlink, wrong namespace type/inode and writable anchor refuse even on EACCES",()=>{
 const x={...pinFixture(),direct:undefined,directError:"EACCES"};
 for(const bad of [{directories:[dir(),dir(),dir(1000)]},{directories:[dir(),dir(0,0o777),dir()]},
   {directories:[dir(),dir(),{...dir(),isDirectory:()=>false}]},{pin:pin(1000)},{pin:pin(0,0o666)},
   {pin:{...pin(),isFile:()=>false}},{fsType:0xef53},{mountinfo:""},{mountinfo:mount("net:[11]","nsfs","/tmp/model-chosen")},
   {mountinfo:mount("mnt:[11]")},{mountinfo:mount("net:[12]")},{mountinfo:mount("net:[11]","tmpfs")},
   {mountinfo:mount()+mount("net:[12]")}])assert.throws(()=>verifyInitialNamespacePin({...x,...bad}));
});
const policy={origin:"http://127.0.0.1:30001",netNamespace:"net:[12]",initNamespace:"net:[11]"};
const receipt=()=>({...verifyNamespaceEvidence(networkFixture()),workerPid:123,workerNamespace:policy.netNamespace,initSource:"operator-pin"});
test("worker requires a fresh parent receipt bound to its own PID and both independently observed namespace identities",()=>{
 const r=receipt();
 assert.doesNotThrow(()=>verifyWorkerQualificationEvidence(policy,r,123,{}));
 for(const bad of [null,{...r,workerPid:124},{...r,workerNamespace:"net:[13]"},{...r,netNamespace:"net:[13]"},
   {...r,initNamespace:"net:[12]"},{...r,initNamespace:"net:[10]"},{...r,initSource:"model"},
   {...r,links:[...r.links,{ifname:"eth0"}]},{...r,listeners:["127.0.0.1:30000"]},{...r,udpListeners:["*:53"]}])
   assert.throws(()=>verifyWorkerQualificationEvidence(policy,bad,123,{}));
 assert.throws(()=>verifyWorkerQualificationEvidence({...policy,origin:"http://127.0.0.1:30002"},r,123,{}));
 for(const key of ["HTTP_PROXY","https_proxy","ALL_PROXY","NODE_USE_ENV_PROXY","GLOBAL_AGENT_HTTP_PROXY","npm_config_proxy"]){
   assert.equal(hasProxyEnvironment({[key]:"1"}),true);
   assert.throws(()=>verifyWorkerQualificationEvidence(policy,r,123,{[key]:"1"}));
 }
 assert.equal(hasProxyEnvironment({NO_PROXY:"localhost",HTTP_PROXY:""}),false);
});
const proofUrl=new URL("../native-client/qualification-network-proof.mjs",import.meta.url).href;
const clientDir=fileURLToPath(new URL("../native-client/",import.meta.url));
const stablePermission=process.allowedNodeEnvironmentFlags.has("--permission");
// Node 20 offline CI exercises the equivalent experimental permission model.
// Live probe must use the exact stable flag of the real worker (Node 22+).
const sandboxArgs=[stablePermission?"--permission":"--experimental-permission","--allow-fs-read="+clientDir,"--allow-worker",
 ...(process.allowedNodeEnvironmentFlags.has("--allow-net")?["--allow-net"]:[]),"--input-type=module","-e"];
test("pure worker validation runs under its unchanged Node read/process restrictions",()=>{
 const code="import {verifyWorkerQualificationEvidence} from "+JSON.stringify(proofUrl)+";"+
   "import {readFileSync} from 'node:fs'; import {execFileSync} from 'node:child_process';"+
   "import assert from 'node:assert/strict';"+
   "assert.throws(()=>readFileSync('/proc/self/status'),{code:'ERR_ACCESS_DENIED'});"+
   "assert.throws(()=>execFileSync('/usr/bin/true'),{code:'ERR_ACCESS_DENIED'});"+
   "verifyWorkerQualificationEvidence("+JSON.stringify(policy)+",{..."+JSON.stringify(receipt())+",workerPid:process.pid},process.pid,process.env);";
 const child=spawnSync(process.execPath,[...sandboxArgs,code],{env:{PATH:process.env.PATH,LANG:"C.UTF-8",...nativeQualificationLoaderEnv(true)},encoding:"utf8",timeout:10000});
 assert.equal(child.status,0,child.error?.message??child.stderr);
});
test("live non-root parent attests actual restricted child; wrong policy refuses",{
 skip:!process.env.FOUNDRY_QUALIFICATION_NETWORK_LIVE_ORIGIN,timeout:30000
},async()=>{
 assert.equal(process.platform,"linux");
 assert.equal(stablePermission,true,"real worker requires Node with --permission (Node 22+)");
 assert.notEqual(process.getuid(),0,"run as the existing unprivileged staging account");
 const {inspectQualificationNamespace}=await import("./character-qualification-network.mjs");
 const origin=process.env.FOUNDRY_QUALIFICATION_NETWORK_LIVE_ORIGIN;
 const pre=inspectQualificationNamespace(origin),p={origin,netNamespace:pre.netNamespace,initNamespace:pre.initNamespace};
 const code="import {verifyWorkerQualificationEvidence} from "+JSON.stringify(proofUrl)+";"+
   "process.on('message',({policy,receipt})=>{try{verifyWorkerQualificationEvidence(policy,receipt,process.pid,process.env);process.send({ok:true,pid:process.pid});}catch(e){process.send({ok:false,error:e.message});}});";
 const child=spawn(process.execPath,[...sandboxArgs,code],{env:{PATH:process.env.PATH,LANG:"C.UTF-8",...nativeQualificationLoaderEnv(true)},stdio:["ignore","ignore","ignore","ipc"]});
 try{
   const proof=attestQualificationWorker(child,p);
   assert.equal(proof.workerPid,child.pid);
   assert.equal(proof.workerNamespace,pre.netNamespace);
   assert.throws(()=>attestQualificationWorker(child,{...p,netNamespace:p.initNamespace}));
   const message=once(child,"message");
   child.send({policy:p,receipt:proof});
   const [result]=await message;
   assert.deepEqual(result,{ok:true,pid:child.pid});
   const refused=once(child,"message");child.send({policy:p,receipt:{...proof,workerPid:1}});
   assert.equal((await refused)[0].ok,false);
 }finally{child.kill("SIGKILL");}
});


// Synthetic facts only; none of these are evidence from the operator's LXC.
const overflowContext=()=>({bootId:"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",pidNamespace:"pid:[42]",userNamespace:"user:[43]",timeNamespace:"time:[44]",uptimeCs:100000,pid1StartTime:"100",uidMap:"0 100000 65536",overflowUid:65534});
const overflowFixture=()=>{
 const context=overflowContext(),initial={name:"net:[11]",dev:4,ino:11};
 return {...pinFixture(),pin:{...pin(65534),dev:4},direct:undefined,directError:"EACCES",context,
   witness:{stat:{uid:0,mode:0o444,nlink:1,size:300,isFile:()=>true},record:{version:2,context:{...context},initial,operatorMountNamespace:"mnt:[45]"}}};
};
test("mapped LXC accepts a separately root-owned, current, exact namespace witness, never overflow UID alone",()=>{
 const x=overflowFixture();
 assert.deepEqual(verifyInitialNamespacePin(x),{initNamespace:"net:[11]",initSource:"operator-pin+root-witness"});
 assert.deepEqual(verifyInitialNamespacePin({...x,direct:"net:[11]",directError:undefined,directIdentity:{name:"net:[11]",dev:4,ino:11}}),{initNamespace:"net:[11]",initSource:"pid1+operator-pin"});
 assert.throws(()=>verifyInitialNamespacePin({...x,witness:undefined}));
 assert.throws(()=>verifyInitialNamespacePin({...x,context:undefined}));
 assert.throws(()=>verifyInitialNamespacePin({...x,direct:"net:[11]",directError:undefined}));
 assert.throws(()=>verifyInitialNamespacePin({...x,direct:"net:[12]",directError:undefined,directIdentity:{name:"net:[12]",dev:4,ino:12}}));
 assert.throws(()=>verifyInitialNamespacePin({...x,direct:"net:[11]",directError:undefined,directIdentity:{name:"net:[11]",dev:5,ino:11}}));
 assert.throws(()=>verifyInitialNamespacePin({...x,directError:"ENOENT"}));
});
test("overflow witness refuses substitution, stale kernel context, wrong owner and mount drift",()=>{
 const x=overflowFixture(), w=x.witness;
 for(const change of [{uid:65534},{uid:1000},{mode:0o666},{nlink:2},{size:4097},{isFile:()=>false}])
   assert.throws(()=>verifyInitialNamespacePin({...x,witness:{...w,stat:{...w.stat,...change}}}));
 for(const change of [{bootId:"bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee"},{pidNamespace:"pid:[44]"},{userNamespace:"user:[44]"},{timeNamespace:"time:[46]"},{pid1StartTime:"101"},{uidMap:"0 0 65536"},{overflowUid:65533}])
   assert.throws(()=>verifyInitialNamespacePin({...x,context:{...x.context,...change}}));
 for(const change of [{dev:5},{ino:12},{name:"net:[12]"}])
   assert.throws(()=>verifyInitialNamespacePin({...x,witness:{...w,record:{...w.record,initial:{...w.record.initial,...change}}}}));
 for(const change of [{mountinfo:mount("net:[12]")},{fsType:0xef53},{pin:{...x.pin,mode:0o644}},{pin:{...x.pin,uid:1000}},{directories:[dir(),dir(),dir(1000)]}])
   assert.throws(()=>verifyInitialNamespacePin({...x,...change}));
 assert.doesNotThrow(()=>verifyWorkerQualificationEvidence(policy,{...receipt(),initSource:"operator-pin+root-witness"},123,{}));
});

test("overflow witness expires on kernel uptime and refuses old versions or future evidence",()=>{
 const x=overflowFixture(),w=x.witness;
 const at=uptimeCs=>({...x,context:{...x.context,uptimeCs}});
 assert.doesNotThrow(()=>verifyInitialNamespacePin(at(x.context.uptimeCs+MAX_WITNESS_AGE_CS)));
 for(const n of [x.context.uptimeCs-1,x.context.uptimeCs+MAX_WITNESS_AGE_CS+1,NaN,-1])assert.throws(()=>verifyInitialNamespacePin(at(n)));
 for(const change of [{version:1},{operatorMountNamespace:undefined},{operatorMountNamespace:"net:[45]"}])
   assert.throws(()=>verifyInitialNamespacePin({...x,witness:{...w,record:{...w.record,...change}}}));
});

test("a changed trust fingerprint permanently invalidates the same worker object",()=>{
 const child={},other={};
 assert.doesNotThrow(()=>bindQualificationWorkerTrust(child,"proof-a"));
 assert.doesNotThrow(()=>bindQualificationWorkerTrust(child,"proof-a"));
 assert.throws(()=>bindQualificationWorkerTrust(child,"proof-b"));
 assert.throws(()=>bindQualificationWorkerTrust(child,"proof-a"));
 assert.throws(()=>bindQualificationWorkerTrust(child,"proof-b"));
 assert.doesNotThrow(()=>bindQualificationWorkerTrust(other,"proof-b"));
 assert.throws(()=>bindQualificationWorkerTrust({},undefined));
});
