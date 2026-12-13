// Private operator diagnostic. Never exposed as an MCP tool or source admission.
import {captureNativeProjectionEvidence,nativeProfileDigest,readServerItem} from "./native-projection-proof.mjs";
import {rawItemDigest,liveItemProjection} from "./workspace-proof-preflight.mjs";
const UUID=/^Compendium\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.Item\.[A-Za-z0-9]{16}$/;
const SHA=/^[a-f0-9]{64}$/;
const exact=(v,pattern)=>typeof v==="string"&&v===v.trim()&&pattern.test(v);
export function validateCaptureRequest(request,connection){
 if(!connection?.qualification||connection.projectionCapture!==true||connection.observeCompletion!==true||
    Number(connection.role)!==4||connection.catalogue!=null||
    !Array.isArray(connection.captureUuids)||connection.captureUuids.length!==1||
    !exact(connection.captureUuids[0],UUID)||request?.kind!=="projection_capture"||
    !Object.keys(request).every(k=>["kind","uuid","contentDigest","exportKey","exportEffectKeys"].includes(k))||
    request.uuid!==connection.captureUuids[0]||!exact(request.contentDigest,SHA)||
    !(request.exportKey===null||request.exportKey==="!items!"+request.uuid.split(".").at(-1))||
    !Array.isArray(request.exportEffectKeys)||new Set(request.exportEffectKeys).size!==request.exportEffectKeys.length||
    request.exportEffectKeys.some(id=>!exact(id,/^[A-Za-z0-9]{16}$/)))
  throw Error("Private projection capture request refused");
}
export async function captureProjection({request,connection,runtime,boot,read=readServerItem,resolve=uuid=>globalThis.fromUuid(uuid)}){
 validateCaptureRequest(request,connection);
 const user=runtime.user,role=user?.role,world=runtime.world?.id,socket=runtime.socket,socketId=socket?.id;
 const packId=request.uuid.split(".").slice(1,3).join("."),pack=runtime.packs?.get(packId);
 const profile=nativeProfileDigest(runtime,boot);
 const valid=()=>user?.id===connection.userId&&Number(role)===4&&runtime.user===user&&user.role===role&&
  world===connection.worldId&&runtime.world?.id===world&&runtime.socket===socket&&socket?.connected&&socketId&&socket.id===socketId&&
  runtime.packs?.get(packId)===pack&&pack?.documentName==="Item"&&pack.testUserPermission?.(user,"OBSERVER")&&
  nativeProfileDigest(runtime,boot)===profile;
 if(!valid())throw Error("Projection capture caller or profile changed");
 const raw=await read(runtime,user,request.uuid);
 if(!valid()||rawItemDigest(liveItemProjection(raw,request))!==request.contentDigest)
  throw Error("Projection capture raw export mismatch");
 const doc=await resolve(request.uuid);
 const docValid=()=>valid()&&doc?.uuid===request.uuid&&doc.type===raw.type&&
  (doc.pack===packId||doc.pack===pack)&&doc.testUserPermission?.(user,"OBSERVER")&&typeof doc.toObject==="function";
 if(!docValid())throw Error("Projection capture exact document unavailable");
 const Color=globalThis.foundry?.utils?.Color;
 const capture=()=>captureNativeProjectionEvidence(raw,doc._source,doc.toObject(),doc.toObject(false),
  {colorContext:{Color,foundryVersion:runtime.version??runtime.release?.version,systemVersion:runtime.system?.version}});
 if(globalThis.foundry?.utils?.Color!==Color)throw Error("Projection capture native Color identity changed");
 const first=capture();
 const secondRaw=await read(runtime,user,request.uuid);
 if(!docValid()||rawItemDigest(secondRaw)!==rawItemDigest(raw))throw Error("Projection capture raw or caller changed");
 const second=capture();
 if(!docValid()||globalThis.foundry?.utils?.Color!==Color||rawItemDigest(first)!==rawItemDigest(second))throw Error("Projection capture native evidence changed");
 return {schema:"private-native-projection-observation-v1",runtimeAdmission:false,uuid:request.uuid,
  worldId:world,userId:user.id,role,profileDigest:profile,contentDigest:request.contentDigest,
  rawDigest:rawItemDigest(raw),capture:first,
  // A blocked capture reports diagnostic stability, not stability of omitted values.
  observationScope:first.status==="blocked"?"diagnostic_only":"two_raw_reads_and_two_native_snapshots"};
}
