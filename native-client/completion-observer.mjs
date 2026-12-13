// Version-pinned instrumentation of existing native promises, NOT a game engine or server lock.
// Observe local work already initiated; never infer completion from an elapsed delay.
// Other clients, timers not yet started, and core/module paths outside these APIs remain unqualified.
export async function observeCompletion({backend, combatPrototype, itemPrototype, mayWrite}, invoke) {
  const pending=new Set(), restore=[], errors=[];
  let writes=0, recoveries=0, itemCreates=0, forbidden=0;
  function wrap(target,key,category) {
    if (!target || typeof target[key] !== "function") throw new Error("Native completion observation unavailable: "+key);
    const original=target[key], descriptor=Object.getOwnPropertyDescriptor(target,key);
    if (descriptor && (!descriptor.configurable || !("value" in descriptor))) throw new Error("Native completion hook not configurable: "+key);
    Object.defineProperty(target,key,{configurable:true,writable:true,value:function(...args){
      if(category==="write") {
        // Only actual database APIs are observed; updateSource/temporary clone operations are untouched.
        if(!mayWrite) { forbidden++; throw new Error("Persistent database mutation forbidden during native preview/read."); }
        writes++;
      } else if(category==="recover") recoveries++;
      else itemCreates++;
      let result;
      try { result=original.apply(this,args); } catch(error) { errors.push(error); throw error; }
      if(result && typeof result.then==="function") {
        const observed=Promise.resolve(result).then(()=>{},error=>{errors.push(error);});
        pending.add(observed);
        observed.then(()=>pending.delete(observed));
      } else if(category!=="item") errors.push(new Error("Native completion promise missing: "+key));
      return result;
    }});
    restore.push(()=>descriptor?Object.defineProperty(target,key,descriptor):delete target[key]);
  }
  let result, failure, failed=false;
  try {
    for(const key of ["create","update","delete","modifyDocumentBatch"]) wrap(backend,key,"write");
    wrap(combatPrototype,"_recoverUses","recover");
    wrap(itemPrototype,"_onCreate","item");
    try { result=await invoke(); } catch(error) { failure=error; failed=true; }
    // A tracked hook can launch more native writes while its promise is pending.
    // Wait on observed promises themselves; the parent's hard deadline bounds a stuck promise.
    while(pending.size) await Promise.all([...pending]);
    if(forbidden || errors.length) throw new Error("Native completion observation failed; inspect Foundry before retrying.");
    if(failed) throw failure;
    return {result, completion:{scope:"local_tracked_promises_only",database_calls:writes,combat_recoveries:recoveries,item_create_hooks:itemCreates,
      external_completion_verified:false, requires_reconciliation:mayWrite && (recoveries>0 || itemCreates>0)}};
  } finally { for(const undo of restore.reverse()) undo(); }
}
