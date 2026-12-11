// Kernel probes run only in the trusted MCP parent / qualification runner.
import {execFileSync} from "node:child_process";
import {lstatSync,statSync,statfsSync,readFileSync,readlinkSync} from "node:fs";
import {isNetNamespace,hasProxyEnvironment,verifyNamespaceEvidence} from "../native-client/qualification-network-proof.mjs";
export {verifyNamespaceEvidence};
export const INITIAL_NAMESPACE_PIN="/run/foundry-character-qualification/initial-netns";
const PIN_DIRS=["/","/run","/run/foundry-character-qualification"];
const NSFS_MAGIC=0x6e736673;
const protectedStat=s=>s?.uid===0&&(s.mode&0o022)===0;

// Fixed root-controlled nsfs bind mount, not a string or a path from the model,
// manifest, environment or IPC. Pinning also prevents recycling its inode.
export function verifyInitialNamespacePin({directories,pin,fsType,mountinfo,direct,directError}){
  if(!Array.isArray(directories)||directories.length!==PIN_DIRS.length||
    directories.some(s=>!protectedStat(s)||!s.isDirectory())||
    !protectedStat(pin)||!pin.isFile()||fsType!==NSFS_MAGIC)
    throw Error("Missing or untrusted operator initial namespace pin");
  const name="net:["+pin.ino+"]";
  const mounts=mountinfo.split("\n").map(line=>line.split(" ")).filter(fields=>fields[4]===INITIAL_NAMESPACE_PIN);
  if(!isNetNamespace(name)||!mounts.length||mounts.some(fields=>{
    const separator=fields.indexOf("-");
    return separator<6||fields[separator+1]!=="nsfs"||fields[3].replace(/^\//,"")!==name;
  }))throw Error("Operator pin is not a mounted network namespace");
  if(directError!==undefined){
    if(direct!==undefined||!["EACCES","EPERM"].includes(directError))throw Error("Initial namespace observation failed");
    return {initNamespace:name,initSource:"operator-pin"};
  }
  if(!isNetNamespace(direct)||direct!==name)throw Error("Operator pin disagrees with PID 1 network namespace");
  return {initNamespace:name,initSource:"pid1+operator-pin"};
}

function initialNamespace(){
  let direct,directError;
  try{direct=readlinkSync("/proc/1/ns/net");}
  catch(error){directError=error.code??"UNKNOWN";}
  const pin=lstatSync(INITIAL_NAMESPACE_PIN);
  return {...verifyInitialNamespacePin({directories:PIN_DIRS.map(p=>lstatSync(p)),pin,
    fsType:statfsSync(INITIAL_NAMESPACE_PIN).type,mountinfo:readFileSync("/proc/self/mountinfo","utf8"),direct,directError}),
    dev:pin.dev,ino:pin.ino};
}
function observeNamespace(path){
  const name=readlinkSync(path),s=statSync(path);
  if(!isNetNamespace(name)||name!=="net:["+s.ino+"]"||statfsSync(path).type!==NSFS_MAGIC)
    throw Error("Invalid kernel network namespace observation");
  return {name,dev:s.dev,ino:s.ino};
}
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
export function inspectQualificationNamespace(origin,workerPid){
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
  if(!same(initial,finalInitial)||!same(self,observeNamespace("/proc/self/ns/net"))||
    workerPath&&!same(worker,observeNamespace(workerPath)))
    throw Error("Qualification network namespace changed during inspection");
  return {...evidence,initSource:initial.initSource,...(worker?{workerPid,workerNamespace:worker.name}:{})};
}

// This is called by the actual parent using its own ChildProcess object just
// before dispatch, and again after a response. No request can choose a PID.
export function attestQualificationWorker(child,policy){
  if(!child?.connected||child.exitCode!==null||child.signalCode!==null)
    throw Error("Qualification worker is not connected");
  const evidence=inspectQualificationNamespace(policy.origin,child.pid);
  if(!child.connected||child.exitCode!==null||child.signalCode!==null||
    evidence.netNamespace!==policy.netNamespace||evidence.initNamespace!==policy.initNamespace)
    throw Error("Qualification worker or operator namespace identity changed");
  return evidence;
}
