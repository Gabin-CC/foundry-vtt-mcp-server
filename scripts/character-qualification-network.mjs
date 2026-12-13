// Kernel probes run only in the trusted MCP parent / qualification runner.
import {execFileSync} from "node:child_process";
import {lstatSync,statSync,statfsSync,readFileSync,readlinkSync,openSync,fstatSync,closeSync,writeFileSync,fsyncSync,readSync,constants} from "node:fs";
import {isNetNamespace,hasProxyEnvironment,verifyNamespaceEvidence} from "../native-client/qualification-network-proof.mjs";
export {verifyNamespaceEvidence};
export const INITIAL_NAMESPACE_PIN="/run/foundry-character-qualification/initial-netns";
export const INITIAL_NAMESPACE_WITNESS="/run/foundry-character-qualification/initial-netns-witness.json";
const PIN_DIRS=["/","/run","/run/foundry-character-qualification"];
const NSFS_MAGIC=0x6e736673;
// One short operator-controlled qualification window, never auto-renewed.
export const MAX_WITNESS_AGE_CS=15*60*100;
const workerTrust=new WeakMap();
// Never permit a changed witness to become valid again for the same child.
export function bindQualificationWorkerTrust(child,trust){
  const prior=workerTrust.get(child);
  if(prior!==undefined&&prior!==trust){
    workerTrust.set(child,null);
    throw Error("Qualification witness or mount changed during worker lifetime");
  }
  if(typeof trust!=="string"||!trust)throw Error("Missing qualification worker trust evidence");
  workerTrust.set(child,trust);
}
const protectedStat=s=>s?.uid===0&&(s.mode&0o022)===0;
const same=(a,b)=>a?.dev===b?.dev&&a?.ino===b?.ino;
const validIdentity=s=>Number.isSafeInteger(s?.dev)&&s.dev>=0&&Number.isSafeInteger(s?.ino)&&s.ino>0;
const trustedDirs=directories=>Array.isArray(directories)&&directories.length===PIN_DIRS.length&&directories.every(s=>protectedStat(s)&&s.isDirectory());
const witnessKeys=["bootId","pidNamespace","userNamespace","timeNamespace","pid1StartTime","uidMap","overflowUid"];
const namespaceName=(name,kind)=>typeof name==="string"&&new RegExp("^"+kind+":\\[[1-9]\\d*\\]$").test(name);
function uptimeCs(){
  const value=readFileSync("/proc/uptime","utf8").trim().split(/\s+/)[0];
  if(!/^\d+\.\d{2}$/.test(value))throw Error("Invalid kernel uptime");
  const n=Number(value.replace(".",""));
  if(!Number.isSafeInteger(n)||n<0)throw Error("Invalid kernel uptime");
  return n;
}
function validContext(c){
  if(!c||typeof c.uidMap!=="string"||!Number.isInteger(c.overflowUid)||c.overflowUid<=0||c.overflowUid>4294967294||
     !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(c.bootId)||
     !/^pid:\[[1-9]\d*\]$/.test(c.pidNamespace)||!/^user:\[[1-9]\d*\]$/.test(c.userNamespace)||!namespaceName(c.timeNamespace,"time")||
     !Number.isSafeInteger(c.uptimeCs)||c.uptimeCs<0||
     !/^[1-9]\d*$/.test(c.pid1StartTime))return false;
  const rows=c.uidMap.split("\n");
  return rows.every(row=>/^\d+ \d+ [1-9]\d*$/.test(row))&&rows.some(row=>/^0 [1-9]\d* [1-9]\d*$/.test(row));
}
function kernelContext(){
  const stat=readFileSync("/proc/1/stat","utf8");
  const pid1StartTime=stat.slice(stat.lastIndexOf(")")+2).trim().split(/\s+/)[19];
  const overflow=readFileSync("/proc/sys/kernel/overflowuid","utf8").trim();
  if(!/^[1-9]\d*$/.test(overflow))throw Error("Invalid kernel overflow UID");
  const context={bootId:readFileSync("/proc/sys/kernel/random/boot_id","utf8").trim(),
    pidNamespace:readlinkSync("/proc/self/ns/pid"),userNamespace:readlinkSync("/proc/self/ns/user"),pid1StartTime,
    timeNamespace:readlinkSync("/proc/self/ns/time"),uptimeCs:uptimeCs(),
    uidMap:readFileSync("/proc/self/uid_map","utf8").trim().split("\n").map(row=>row.trim().replace(/\s+/g," ")).join("\n"),
    overflowUid:Number(overflow)};
  if(!validContext(context))throw Error("Invalid unprivileged user namespace context");
  return context;
}
const trustedWitnessStat=s=>protectedStat(s)&&s.isFile()&&s.nlink===1&&(s.mode&0o777)===0o444&&s.size>0&&s.size<=4096;
function readWitness(){
  const before=lstatSync(INITIAL_NAMESPACE_WITNESS);
  if(!trustedWitnessStat(before))throw Error("Untrusted root namespace witness");
  const fd=openSync(INITIAL_NAMESPACE_WITNESS,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const opened=fstatSync(fd);
    if(!trustedWitnessStat(opened)||!same(before,opened))throw Error("Namespace witness substituted");
    // A regular file is bounded; check metadata and path again after reading.
    const buffer=Buffer.alloc(4097);
    let used=0;
    while(used<buffer.length){
      const count=readSync(fd,buffer,used,buffer.length-used,null);
      if(!count)break;
      used+=count;
    }
    if(used>4096||used!==opened.size)throw Error("Namespace witness size changed");
    const n=buffer.subarray(0,used).toString("utf8");
    const after=fstatSync(fd),path=lstatSync(INITIAL_NAMESPACE_WITNESS);
    if(!trustedWitnessStat(after)||!trustedWitnessStat(path)||!same(opened,after)||!same(after,path)||
       after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||after.ctimeMs!==opened.ctimeMs)
      throw Error("Namespace witness changed");
    return {stat:after,record:JSON.parse(n)};
  }finally{closeSync(fd);}
}
export function verifyOverflowNamespaceWitness(pin,context,witness,directIdentity){
  const record=witness?.record;
  if(!validContext(context)||pin?.uid!==context.overflowUid||(pin.mode&0o777)!==0o444||
     !validIdentity(pin)||!trustedWitnessStat(witness?.stat)||record?.version!==2||!namespaceName(record.operatorMountNamespace,"mnt")||
     !validContext(record.context)||!witnessKeys.every(k=>record.context[k]===context[k])||
     context.uptimeCs<record.context.uptimeCs||context.uptimeCs-record.context.uptimeCs>MAX_WITNESS_AGE_CS||
     !validIdentity(record.initial)||!same(pin,record.initial)||record.initial.name!=="net:["+pin.ino+"]"||
     directIdentity&&(!validIdentity(directIdentity)||!same(pin,directIdentity)||directIdentity.name!==record.initial.name))
    throw Error("Overflow-owned nsfs pin lacks matching independent root witness");
}

function verifyPinMount(pin,mountinfo){
  const name="net:["+pin.ino+"]";
  const mounts=mountinfo.split("\n").map(line=>line.split(" ")).filter(fields=>fields[4]===INITIAL_NAMESPACE_PIN);
  if(!isNetNamespace(name)||mounts.length!==1||mounts.some(fields=>{
    const separator=fields.indexOf("-");
    return separator<6||fields[separator+1]!=="nsfs"||fields[3].replace(/^\//,"")!==name;
  }))throw Error("Operator pin is not a mounted network namespace");
  return name;
}

// Fixed root-controlled nsfs bind mount, not a string or a path from the model,
// manifest, environment or IPC. Pinning also prevents recycling its inode.
export function verifyInitialNamespacePin({directories,pin,fsType,mountinfo,direct,directError,directIdentity,context,witness}){
  if(!trustedDirs(directories)||!pin?.isFile()||(pin.mode&0o022)!==0||fsType!==NSFS_MAGIC)
    throw Error("Missing or untrusted operator initial namespace pin");
  const overflow=pin.uid!==0;
  if(overflow)verifyOverflowNamespaceWitness(pin,context,witness,directIdentity);
  if(!overflow&&!protectedStat(pin))
    throw Error("Missing or untrusted operator initial namespace pin");
  const name=verifyPinMount(pin,mountinfo);
  if(directError!==undefined){
    if(direct!==undefined||!["EACCES","EPERM"].includes(directError))throw Error("Initial namespace observation failed");
    return {initNamespace:name,initSource:overflow?"operator-pin+root-witness":"operator-pin"};
  }
  if(!isNetNamespace(direct)||direct!==name||overflow&&!directIdentity)throw Error("Operator pin disagrees with PID 1 network namespace");
  return {initNamespace:name,initSource:"pid1+operator-pin"};
}

function initialNamespace(){
  let direct,directError,directIdentity;
  const pin=lstatSync(INITIAL_NAMESPACE_PIN);
  try{
    direct=readlinkSync("/proc/1/ns/net");
    if(pin.uid!==0)directIdentity=observeNamespace("/proc/1/ns/net");
  }catch(error){directError=error.code??"UNKNOWN";}
  const extra=pin.uid===0?{}:{context:kernelContext(),witness:readWitness(),directIdentity};
  const mountinfo=readFileSync("/proc/self/mountinfo","utf8");
  const mountNamespace=readlinkSync("/proc/self/ns/mnt");
  if(!namespaceName(mountNamespace,"mnt"))throw Error("Invalid parent mount namespace");
  // PID 1 mount identity is independently checked whenever the kernel allows it.
  if(extra.witness){
    let directMount;
    try{directMount=readlinkSync("/proc/1/ns/mnt");}
    catch(error){if(!["EACCES","EPERM"].includes(error.code))throw error;}
    if(directMount!==undefined&&directMount!==extra.witness.record.operatorMountNamespace)
      throw Error("Operator mount namespace changed");
  }
  const verdict=verifyInitialNamespacePin({directories:PIN_DIRS.map(p=>lstatSync(p)),pin,
    fsType:statfsSync(INITIAL_NAMESPACE_PIN).type,mountinfo,direct,directError,...extra});
  const w=extra.witness;
  const trust=JSON.stringify([mountNamespace,mountinfo.split("\n").filter(l=>l.split(" ")[4]===INITIAL_NAMESPACE_PIN),
    pin.dev,pin.ino,pin.uid,pin.mode,verdict.initSource,
    w&&[w.stat.dev,w.stat.ino,w.stat.mtimeMs,w.stat.ctimeMs,w.record],
    extra.context&&witnessKeys.map(k=>extra.context[k])]);
  return {...verdict,dev:pin.dev,ino:pin.ino,trust};
}
function observeNamespace(path){
  const name=readlinkSync(path),s=statSync(path);
  if(!isNetNamespace(name)||name!=="net:["+s.ino+"]"||statfsSync(path).type!==NSFS_MAGIC)
    throw Error("Invalid kernel network namespace observation");
  return {name,dev:s.dev,ino:s.ino};
}
// Run by the trusted operator in the initial network namespace only, before
// launching staging. No mount creation, permission changes or namespace entry.
export function createInitialNamespaceWitness(){
  if(process.platform!=="linux"||process.getuid()!==0)throw Error("Root operator in initial network namespace required");
  const context=kernelContext(),directories=PIN_DIRS.map(p=>lstatSync(p));
  const self=observeNamespace("/proc/self/ns/net"),initial=observeNamespace("/proc/1/ns/net");
  const pin=lstatSync(INITIAL_NAMESPACE_PIN);
  if(!trustedDirs(directories)||!same(self,initial)||!same(pin,initial)||!pin.isFile()||
     pin.uid!==context.overflowUid||(pin.mode&0o777)!==0o444||statfsSync(INITIAL_NAMESPACE_PIN).type!==NSFS_MAGIC)
    throw Error("Cannot witness initial namespace");
  // Check mount type/root and live device/inode before creating the separate witness.
  const operatorMountNamespace=readlinkSync("/proc/self/ns/mnt");
  if(!namespaceName(operatorMountNamespace,"mnt")||operatorMountNamespace!==readlinkSync("/proc/1/ns/mnt"))
    throw Error("Root operator must use the PID 1 mount namespace");
  const record={version:2,context,initial,operatorMountNamespace};
  if(verifyPinMount(pin,readFileSync("/proc/self/mountinfo","utf8"))!==initial.name)throw Error("Initial namespace mount disagrees with PID 1");
  if(!same(initial,observeNamespace("/proc/1/ns/net"))||!same(pin,lstatSync(INITIAL_NAMESPACE_PIN))||
     operatorMountNamespace!==readlinkSync("/proc/self/ns/mnt")||operatorMountNamespace!==readlinkSync("/proc/1/ns/mnt"))
    throw Error("Initial namespace changed before witness creation");
  const fd=openSync(INITIAL_NAMESPACE_WITNESS,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o444);
  try{writeFileSync(fd,JSON.stringify(record)+"\n");fsyncSync(fd);}
  finally{closeSync(fd);}
  const checked=readWitness();
  verifyOverflowNamespaceWitness(lstatSync(INITIAL_NAMESPACE_PIN),kernelContext(),checked,observeNamespace("/proc/1/ns/net"));
}
function inspectQualificationNamespaceInternal(origin,workerPid){
  if(process.platform!=="linux")throw Error("Linux network namespace required");
  if(workerPid!==undefined&&(!Number.isSafeInteger(workerPid)||workerPid<=1||workerPid===process.pid))
    throw Error("Invalid actual worker PID");
  const initial=initialNamespace(),self=observeNamespace("/proc/self/ns/net");
  const workerPath=workerPid===undefined?null:"/proc/"+workerPid+"/ns/net";
  const worker=workerPath?observeNamespace(workerPath):null;
  if(self.dev!==initial.dev||same(self,initial)||worker&&!same(worker,self))
    throw Error("Qualification parent or worker network namespace mismatch");
  const run=(cmd,args)=>execFileSync(cmd,args,{encoding:"utf8",timeout:5000,maxBuffer:1048576,
    env:{PATH:"/usr/sbin:/usr/bin:/sbin:/bin",LANG:"C",LC_ALL:"C"}}).trim();
  const ip=(...args)=>JSON.parse(run("/usr/sbin/ip",["-j",...args]));
  const sockets=(flag)=>run("/usr/bin/ss",["-H",flag]).split("\n").filter(Boolean).map(s=>s.trim().split(/\s+/)[3]);
  const links=ip("link","show"),addresses=ip("address","show");
  const routes=[...ip("-4","route","show","table","all"),...ip("-6","route","show","table","all")];
  const evidence=verifyNamespaceEvidence({self:self.name,init:initial.initNamespace,links,addresses,routes,
    listeners:sockets("-ltn"),udpListeners:sockets("-lun"),port:new URL(origin).port,proxy:hasProxyEnvironment(process.env)});
  // Detect observable changes during the scan. This is not an atomic kernel snapshot.
  const finalInitial=initialNamespace();
  if(!same(initial,finalInitial)||initial.trust!==finalInitial.trust||!same(self,observeNamespace("/proc/self/ns/net"))||
    workerPath&&!same(worker,observeNamespace(workerPath)))
    throw Error("Qualification network namespace changed during inspection");
  return {evidence:{...evidence,initSource:initial.initSource,...(worker?{workerPid,workerNamespace:worker.name}:{})},trust:initial.trust};
}
export function inspectQualificationNamespace(origin,workerPid){
  return inspectQualificationNamespaceInternal(origin,workerPid).evidence;
}

// This is called by the actual parent using its own ChildProcess object just
// before dispatch, and again after a response. No request can choose a PID.
export function attestQualificationWorker(child,policy){
  if(!child?.connected||child.exitCode!==null||child.signalCode!==null)
    throw Error("Qualification worker is not connected");
  const {evidence,trust}=inspectQualificationNamespaceInternal(policy.origin,child.pid);
  if(!child.connected||child.exitCode!==null||child.signalCode!==null||
    evidence.netNamespace!==policy.netNamespace||evidence.initNamespace!==policy.initNamespace)
    throw Error("Qualification worker or operator namespace identity changed");
  bindQualificationWorkerTrust(child,trust);
  return evidence;
}
