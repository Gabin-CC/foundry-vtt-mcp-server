// Pure qualification policy shared by the trusted MCP parent and restricted worker.
import {isIP} from "node:net";

export const isNetNamespace=value=>typeof value==="string"&&/^net:\[[1-9]\d*\]$/.test(value);
export const hasProxyEnvironment=env=>Object.entries(env).some(([k,v])=>Boolean(v)&&
  (/proxy/i.test(k)&&! /^(no_proxy|global_agent_no_proxy|npm_config_noproxy)$/i.test(k)));
const loopback4=ip=>isIP(ip)===4&&ip.startsWith("127.");
function localDestination(dst){
  if(typeof dst!=="string")return false;
  const [ip,prefix,...extra]=dst.split("/");
  if(extra.length)return false;
  if(loopback4(ip))return prefix===undefined||/^(?:[89]|[12]\d|3[012])$/.test(prefix);
  return ip==="::1"&&(prefix===undefined||prefix==="128");
}
export function verifyNamespaceEvidence({self,init,links,addresses,routes,listeners,udpListeners,port,proxy}){
  const validPort=typeof port==="string"&&/^[1-9]\d{1,4}$/.test(port)&&Number(port)<=65535&&port!=="30000";
  if(!isNetNamespace(self)||!isNetNamespace(init)||self===init||
    !Array.isArray(links)||links.length!==1||links[0]?.ifname!=="lo"||
    !Array.isArray(links[0].flags)||!links[0].flags.includes("LOOPBACK")||!links[0].flags.includes("UP")||
    !Array.isArray(addresses)||addresses.length!==1||addresses[0]?.ifname!=="lo"||
    !Array.isArray(addresses[0].addr_info)||!addresses[0].addr_info.some(a=>a?.family==="inet"&&a.local==="127.0.0.1")||
    addresses[0].addr_info.some(a=>!(a?.family==="inet"&&loopback4(a.local)&&Number.isInteger(a.prefixlen)&&a.prefixlen>=8&&a.prefixlen<=32||
      a?.family==="inet6"&&a.local==="::1"&&a.prefixlen===128))||
    !Array.isArray(routes)||routes.some(r=>r?.dev!=="lo"||!localDestination(r.dst)||r.gateway!==undefined||r.via!==undefined||r.nexthops!==undefined)||
    !validPort||!Array.isArray(listeners)||!listeners.length||
    listeners.some(s=>!["127.0.0.1:"+port,"0.0.0.0:"+port,"[::]:"+port,"[::1]:"+port,"*:"+port].includes(s))||
    !Array.isArray(udpListeners)||udpListeners.length!==0||proxy!==false)
    throw Error("Namespace must have only active loopback, local addresses/routes, staging TCP listener, no UDP listeners and no proxy");
  return {netNamespace:self,initNamespace:init,links,addresses,routes,listeners,udpListeners,port,proxy};
}

// The receipt is supplied by the actual MCP parent over fork IPC, never by a tool
// argument. The worker has no /proc reads or subprocess permission. It additionally
// checks its own PID and current environment, and repeats pure policy validation.
export function verifyWorkerQualificationEvidence(policy,receipt,pid,env){
  if(!policy||!receipt||receipt.workerPid!==pid||!Number.isSafeInteger(pid)||pid<=1||
    receipt.workerNamespace!==receipt.netNamespace||
    receipt.netNamespace!==policy.netNamespace||receipt.initNamespace!==policy.initNamespace||
    !["pid1+operator-pin","operator-pin","operator-pin+root-witness"].includes(receipt.initSource)||
    receipt.port!==new URL(policy.origin).port||hasProxyEnvironment(env))
    throw Error("Qualification worker network evidence missing or mismatched");
  verifyNamespaceEvidence({...receipt,self:receipt.workerNamespace,init:receipt.initNamespace});
}
