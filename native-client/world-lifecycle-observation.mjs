// Version-scoped local observation of promises which the native system may detach.
// No native operation is reimplemented or called twice. This is not a distributed completion barrier.
export async function observePromises(run, targets, { timeoutMs = 15000 } = {}) {
  const pending=new Set(), events={}, undo=[];
  let rejected=false, timer;
  function observe(target,key,scope) {
    if(!target||typeof target[key]!=="function")throw new Error("Lifecycle observation unavailable: "+key);
    const original=target[key], descriptor=Object.getOwnPropertyDescriptor(target,key);
    function wrapper(...args){
      if(!scope(this,args))return Reflect.apply(original,this,args);
      const event=events[key]??={started:0,fulfilled:0,rejected:0,synchronous:0};
      event.started++;
      let result;
      try{result=Reflect.apply(original,this,args);}
      catch(error){event.rejected++;rejected=true;throw error;}
      if(!result||typeof result.then!=="function"){event.synchronous++;return result;}
      // Attach observation without replacing the original promise returned to Foundry.
      const tracked=Promise.resolve(result).then(()=>{event.fulfilled++;},()=>{event.rejected++;rejected=true;});
      pending.add(tracked);
      tracked.then(()=>pending.delete(tracked));
      return result;
    }
    Object.defineProperty(target,key,{configurable:true,writable:true,value:wrapper});
    undo.push(()=>{
      if(target[key]!==wrapper)throw new Error("Lifecycle wrapper changed during observation");
      if(descriptor)Object.defineProperty(target,key,descriptor);else delete target[key];
    });
  }
  try{
    for(const target of targets)observe(...target);
    const task=async()=>{
      const result=await run();
      // Drain only promises which actually entered a tracked method. No sleep or assumed quiet interval.
      while(pending.size)await Promise.all([...pending]);
      if(rejected)throw new Error("Observed native child mutation rejected; inspect Foundry before retrying");
      return {result,lifecycle:{scope:"local_observation_only",events,externalCompletionProven:false}};
    };
    return await Promise.race([task(),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Object.assign(new Error("Native child lifecycle timeout; inspect Foundry before retrying"),{recycle:true})),timeoutMs);
    })]);
  }finally{
    clearTimeout(timer);
    let restoreError;
    for(const restore of undo.reverse())try{restore();}catch(e){restoreError??=e;}
    if(restoreError)throw restoreError;
  }
}
export function localLifecycleTargets(runtime,config,domain,payload){
  if(runtime.version!=="14.371"||runtime.system?.version!=="6.1.0")throw new Error("Native world staging version must be Foundry 14.371 / D&D5e 6.1.0");
  if(domain==="combat"&&payload.operation!=="status"){
    const proto=config?.Combat?.documentClass?.prototype;
    const matches=doc=>payload.combatId?doc.id===payload.combatId:(typeof doc.scene==="string"?doc.scene:doc.scene?.id)===payload.sceneId;
    return ["_manageTurnEvents","_recoverUses","_onExit","_onEnter"].map(key=>[proto,key,matches]);
  }
  if(domain==="import"&&payload.actorId){
    const actor=runtime.actors.get(payload.actorId);
    if(!actor?.isOwner||!actor.canUserModify?.(runtime.user,"update"))throw new Error("Actor ownership required");
    const itemProto=config?.Item?.documentClass?.prototype;
    // The issuing client's Item5e._onCreate waits for onCreateActivities but that
    // starts actor.createEmbeddedDocuments without await. Observe both entry points.
    return [[itemProto,"_onCreate",(item,args)=>item.parent?.id===actor.id&&args[2]===runtime.user.id],
      [actor,"createEmbeddedDocuments",doc=>doc===actor]];
  }
  return [];
}
