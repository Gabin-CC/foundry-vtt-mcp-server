import {execFileSync} from "node:child_process";
import {readlinkSync} from "node:fs";
export function verifyNamespaceEvidence({self,init,links,routes,listeners,port,proxy}){
  if(typeof self!=="string"||!/^net:\[\d+\]$/.test(self)||!/^net:\[\d+\]$/.test(init)||self===init||
    !Array.isArray(links)||links.length!==1||links[0].ifname!=="lo"||
    !links[0].flags?.includes("LOOPBACK")||!links[0].flags?.includes("UP")||
    !Array.isArray(routes)||routes.some(r=>r.dev!=="lo"||r.dst==="default")||
    !/^[1-9]\d{1,4}$/.test(port)||Number(port)>65535||port==="30000"||
    !Array.isArray(listeners)||!listeners.length||listeners.some(s=>!["127.0.0.1:"+port,"0.0.0.0:"+port,"[::]:"+port,"[::1]:"+port,"*:"+port].includes(s))||proxy)
      throw Error("Namespace must have only active loopback, local routes, staging TCP listener and no proxy");
  return {netNamespace:self,initNamespace:init,links:links.map(x=>x.ifname),routes,listeners};
}
export function inspectQualificationNamespace(origin){
  if(process.platform!=="linux")throw Error("Linux network namespace required");
  const run=(cmd,args)=>execFileSync(cmd,args,{encoding:"utf8",timeout:5000,maxBuffer:1048576}).trim();
  const proxy=Object.entries(process.env).some(([k,v])=>/^(https?_proxy|all_proxy|node_use_env_proxy|global_agent_http_proxy|global_agent_https_proxy)$/i.test(k)&&v);
  const links=JSON.parse(run("ip",["-j","link","show"]));
  const routes=[...JSON.parse(run("ip",["-j","-4","route","show","table","all"])),...JSON.parse(run("ip",["-j","-6","route","show","table","all"]))];
  const listeners=run("ss",["-H","-ltn"]).split("\n").filter(Boolean).map(s=>s.trim().split(/\s+/)[3]);
  return verifyNamespaceEvidence({self:readlinkSync("/proc/self/ns/net"),init:readlinkSync("/proc/1/ns/net"),links,routes,listeners,port:new URL(origin).port,proxy});
}
