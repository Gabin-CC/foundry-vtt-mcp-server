// Opt-in qualification boundary; no production behavior change.
export function validateQualificationConnection(p,c) {
  if(!p||p.version!==1||!/^http:\/\/127\.0\.0\.1:[1-9]\d{1,4}$/.test(p.origin)||new URL(p.origin).port==="30000"||
    c.url!==p.origin||c.worldId!==p.worldId||c.userId!==p.userId||Number(c.role)!==4||c.observeCompletion!==true||
    !p.worldId||!p.title?.startsWith("[MCP TEST] ")||!Array.isArray(p.names)||!p.names.length||
    p.names.some(n=>typeof n!=="string"||!n.startsWith("[MCP TEST] ")||n.length>100)||new Set(p.names).size!==p.names.length)
    throw Error("Qualification connection refused");
}
// Self-contained so the same guard can be installed in the real browser.
// Only fixture creation, updates and embedded Item/ActiveEffect changes are allowed.
// Unknown/batched writes fail closed; this is not a server-side ACL.
export function installQualificationSocket(p,g) {
  const identity=()=> {
    if(g.world.id!==p.worldId||g.world.title!==p.title||g.user.id!==p.userId||Number(g.user.role)!==4||
       (g.version??g.release?.version)!=="14.371"||g.system.id!=="dnd5e"||g.system.version!=="6.1.0")
      throw Error("Qualification runtime changed");
  };
  identity();
  const socket=g.socket;
  if(!socket?.connected||typeof socket.emit!=="function")throw Error("Qualification socket unavailable");
  if(socket.__qualificationGuard)throw Error("Qualification socket already guarded");
  const names=new Set(p.names);
  let active=null, violations=0, writes=0;
  const deny=message=>{violations++;throw Error(message);};
  const own=id=>{const a=g.actors.get(id);return a?.type==="character"&&active===a.name&&names.has(a.name)&&[...g.actors].filter(x=>x.name===a.name).length===1;};
  const ids=x=>Array.isArray(x)&&x.length>0&&x.every(v=>typeof v==="string"&&/^[A-Za-z0-9]{16}$/.test(v));
  const emit=socket.emit;
  const guard=function(event,...args){
    identity();
    if(violations)throw Error("Qualification socket quarantined");
    if(event==="modifyDocument"){
      const {type,action,operation:o} = args[0]??{};
      if(!o||typeof o!=="object")deny("Unrecognized database envelope");
      if(action!=="get"){
        let ok=false;
        if(!o.pack&&type==="Actor"&&!o.parentUuid){
          if(action==="create")ok=Array.isArray(o.data)&&o.data.length===1&&o.data.every(d=>d.type==="character"&&active===d.name&&names.has(d.name)&&
            !d._id&&![...g.actors].some(a=>a.name===d.name));
          if(action==="update")ok=ids(o.updates?.map(u=>u._id))&&o.updates.every(u=>own(u._id)&&
            Object.keys(u).every(k=>!/^ownership(?:\.|$)|^permission(?:\.|$)|^type$|^name(?:\.|$)|^folder(?:\.|$)/.test(k)));
        }
        if(!o.pack&&["Item","ActiveEffect"].includes(type)&&typeof o.parentUuid==="string"){
          const match=/^Actor\.([A-Za-z0-9]{16})(?:\.Item\.[A-Za-z0-9]{16})?$/.exec(o.parentUuid);
          ok=Boolean(match&&own(match[1])&&["create","update","delete"].includes(action));
        }
        if(!ok)deny("Qualification write outside active fixture or unsupported envelope");
        writes++;
      }
    }else if(!["world","session","userActivity","getUserActivity","ping"].includes(event)){
      deny("Unapproved qualification socket event");
    }
    return emit.call(this,event,...args);
  };
  socket.emit=guard;
  Object.defineProperty(socket,"__qualificationGuard",{value:true});
  if(socket.emit!==guard)throw Error("Qualification socket guard installation failed");
  const check=()=>{identity();if(socket.emit!==guard||g.socket!==socket||violations)throw Error("Qualification socket fence lost or violated");};
  return Object.freeze({
    scope(name=null){check();if(name!==null&&!names.has(name))deny("Fixture not authorized");active=name;},
    check(){check();return {writes,violations,active};}
  });
}
// Restrict Web APIs before Foundry scripts execute. Namespace is still required:
// native modules may use other Node APIs; this is not a complete network sandbox.
export function qualificationOrigin(origin,target,websocket=false){
  const u=new URL(target,origin);
  const expected=new URL(origin);
  if(websocket){if(u.protocol!=="ws:"||u.host!==expected.host||u.pathname!=="/socket.io/")throw Error("Qualification websocket origin/path refused");}
  else if(u.origin!==expected.origin)throw Error("Qualification HTTP origin refused");
  return u.href;
}

/** Return null for explicitly read-only native requests; otherwise a fixture name. */
export function qualificationRequestScope(request,connection,actors){
  const read=request.kind==="action"&&request.action==="sheet"||
    ["build","advancement","spellbook"].includes(request.kind)&&request.apply===false||
    request.kind==="action"&&request.action==="edit"&&request.apply===false;
  if(read)return null;
  const importGear=request.kind==="world"&&request.domain==="import"&&request.request?.operation==="inventory"&&
    connection.approvedItems?.includes(request.request?.sourceUuid);
  if(!importGear&&(!["build","advancement","spellbook","action"].includes(request.kind)||
    request.kind==="action"&&request.action!=="edit"||request.apply!==true))throw Error("Qualification request kind refused");
  const name=request.kind==="build"?request.name:actors.get(importGear?request.request.actorId:request.actorId)?.name;
  if(!name||!connection.qualification?.names.includes(name))throw Error("Qualification target missing or unapproved");
  return name;
}
