// Foundry's completion hook is synchronous. Do not treat cached data or a Promise
// returned to that hook as proof. Register checks for the next native database
// boundary. The backend remains the writer; no replacement engine or CAS.
let active=null;
export function registerCompletionProof(verify){
 if(!active||typeof verify!=="function")throw new Error("Async native completion provenance boundary unavailable");
 const token={verified:0,failed:false,verify,release:()=>active?.delete(token)};
 active.add(token);return token;
}
export async function withCompletionProvenance(backend,invoke){
 if(active)throw new Error("Overlapping native completion provenance scopes");
 const pending=new Set(),restore=[];
 active=pending;
 try{
  for(const key of ["create","update","delete","modifyDocumentBatch"]){
   if(typeof backend?.[key]!=="function")throw new Error("Native provenance boundary unavailable: "+key);
   const original=backend[key],descriptor=Object.getOwnPropertyDescriptor(backend,key);
   if(descriptor&&(!descriptor.configurable||!("value" in descriptor)))throw new Error("Native provenance boundary not configurable: "+key);
   Object.defineProperty(backend,key,{configurable:true,writable:true,value:async function(...args){
    for(const token of [...pending]){
     try{
      if(token.failed)throw new Error("Native completion provenance previously refused");
      await token.verify();
      if(!pending.has(token))throw new Error("Native completion provenance scope closed");
      token.verified++;
     }catch(error){token.failed=true;throw error;}
    }
    return original.apply(this,args);
   }});
   restore.push(()=>descriptor?Object.defineProperty(backend,key,descriptor):delete backend[key]);
  }
  return await invoke();
 }finally{for(const undo of restore.reverse())undo();active=null;}
}
