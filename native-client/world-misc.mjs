// Staged Foundry v14 adapters. Not an IPC/public tool entry point.
// Only GM sessions are permitted in this candidate; no public/chat disclosure by default.
const ID = /^[A-Za-z0-9]{16}$/;
const modes = new Set(["gm", "self"]);
function gm(runtime) { if (![3, 4].includes(Number(runtime?.user?.role))) throw new Error("GM required for staged world actions"); }
function only(a, keys) {
  if (!a || typeof a !== "object" || Array.isArray(a) || Object.keys(a).some(k => !keys.includes(k))) throw new Error("Invalid world action arguments");
}
function get(collection, id, runtime, write = false) {
  if (typeof id !== "string" || !ID.test(id)) throw new Error("Invalid document ID");
  const doc = collection?.get(id);
  if (!doc?.testUserPermission?.(runtime.user, "OBSERVER") || (write && !doc.canUserModify?.(runtime.user, "update")))
    throw new Error("Document unavailable or not authorized");
  return doc;
}
async function call(doc, name, ...args) {
  if (typeof doc?.[name] !== "function") throw new Error("Native method unavailable: " + name);
  return doc[name](...args);
}
function ack(result) {
  if (!result) throw new Error("Native acknowledgement missing; inspect Foundry before retrying");
  return result;
}
function count(n) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 100) throw new Error("Count must be 1–100");
  return n;
}
function uniqueIds(value, limit = 100) {
  if (!Array.isArray(value) || !value.length || value.length > limit || value.some(x => typeof x !== "string" || !ID.test(x)) || new Set(value).size !== value.length)
    throw new Error("Invalid or duplicate document IDs");
  return value;
}
// Resolve the graph for authorization only; native RollTable owns actual recursion and dice.
async function tableReference(uuid,runtime,resolve){
  if(typeof uuid!=="string")throw new Error("Exact table UUID required");
  let doc;
  const m=/^RollTable\.([A-Za-z0-9]{16})$/.exec(uuid);
  if(m)doc=runtime.tables.get(m[1]);
  else {
    const p=/^Compendium\.([^.]+)\.([^.]+)\.RollTable\.([A-Za-z0-9]{16})$/.exec(uuid);
    const pack=p&&runtime.packs?.get(p[1]+"."+p[2]);
    if(!pack?.testUserPermission?.(runtime.user,"OBSERVER")||typeof resolve!=="function")throw new Error("Table not available");
    doc=await resolve(uuid);
  }
  if(!doc||doc.uuid!==uuid||doc.documentName!=="RollTable"||!doc.testUserPermission?.(runtime.user,"OBSERVER"))throw new Error("Table not available");
  return doc;
}
async function authorizeGraph(table,runtime,resolve,{write=false,visited=new Set(),depth=0,budget={count:0}}={}){
  if(depth>5||visited.has(table.uuid))throw new Error("Nested table cycle or depth limit");
  if(++budget.count>100)throw new Error("Table graph too large");
  visited.add(table.uuid);
  if(write&&!table.pack&&!table.replacement&&!table.canUserModify?.(runtime.user,"update"))throw new Error("Table draw not authorized");
  const player=![3,4].includes(Number(runtime.user?.role));
  for(const result of table.results){
    if(++budget.count>1000)throw new Error("Table result graph too large");
    const ref=result.documentUuid;
    if(!ref)continue;
    // Player documentary references and enriched inline content need separate confidentiality proof.
    if(player)throw new Error("Player table document references not qualified");
    if(typeof resolve!=="function")throw new Error("Native document resolver unavailable");
    const doc=await resolve(ref);
    if(!doc||doc.uuid!==ref||!doc.testUserPermission?.(runtime.user,"OBSERVER"))throw new Error("Table result reference unavailable");
    if(doc.pack&&!runtime.packs?.get(doc.pack)?.testUserPermission?.(runtime.user,"OBSERVER"))throw new Error("Table result pack unavailable");
    if(doc.documentName==="RollTable")await authorizeGraph(doc,runtime,resolve,{write,visited,depth:depth+1,budget});
  }
  visited.delete(table.uuid);
}
export async function executeWorldTable(a,runtime=globalThis.game,resolve=globalThis.fromUuid){
  only(a,["operation","tableUuid","tableId","count","chat","mode"]);
  if(![1,2,3,4].includes(Number(runtime?.user?.role)))throw new Error("Authenticated user required");
  if(!["roll","draw","reset","show"].includes(a.operation))throw new Error("Unknown table operation");
  const table=await tableReference(a.tableUuid??("RollTable."+a.tableId),runtime,resolve);
  const player=![3,4].includes(Number(runtime.user.role));
  if(a.operation==="reset"){
    if(player||table.pack||!table.canUserModify?.(runtime.user,"update"))throw new Error("Table reset not authorized");
    ack(await call(table,"resetResults"));return {status:"committed",tableId:table.id};
  }
  if(a.chat!==undefined&&typeof a.chat!=="boolean")throw new Error("Invalid chat option");
  if(a.mode!==undefined&&!modes.has(a.mode))throw new Error("Only private chat is qualified in staged adapter");
  if(player&&a.chat===true)throw new Error("Player chat publication pending qualification");
  if(player&&a.operation==="draw"&&!table.canUserModify?.(runtime.user,"update"))throw new Error("Player draw requires ownership");
  await authorizeGraph(table,runtime,resolve,{write:a.operation==="draw"});
  if(player&&[...table.results].some(r=>/[@<]/.test(String(r.description??r.text??"")+String(r.name??""))))throw new Error("Player enriched table content pending qualification");
  const view=r=>({id:r.id,name:r.name,description:r.description??r.text,documentUuid:r.documentUuid,drawn:r.drawn});
  if(a.operation==="show")return {status:"read",tableId:table.id,results:[...table.results].map(view),formula:table.formula,replacement:table.replacement};
  const n=count(a.count??1);
  if(a.operation==="roll"&&(n!==1||a.chat!==undefined||a.mode!==undefined))throw new Error("Roll is one non-publishing evaluation");
  if(a.operation==="roll"&&!table.formula)throw new Error("Table formula required for non-persisting evaluation");
  const options={recursive:!player,displayChat:a.chat===true,messageMode:a.mode??"self"};
  const result=a.operation==="roll"?await call(table,"roll",{recursive:!player,normalize:false}):n===1?await call(table,"draw",options):await call(table,"drawMany",n,options);
  if(!result?.roll||!Array.isArray(result.results))throw new Error("Native draw result unavailable; inspect Foundry before retrying");
  if(player&&result.results.some(r=>r.documentUuid||/[@<]/.test(String(r.description??r.text??"")+String(r.name??""))))throw new Error("Player table result not safe to disclose");
  return {status:a.operation==="roll"?"evaluated":"committed",tableId:table.id,roll:{total:result.roll.total,formula:result.roll.formula},results:result.results.map(view)};
}

export async function executeWorldCards(a, runtime = globalThis.game, constants = globalThis.CONST) {
  only(a, ["operation", "fromId", "toIds", "number", "how", "cardIds","faceDown","face"]);
  const player=![3,4].includes(Number(runtime?.user?.role));
  if(![1,2,3,4].includes(Number(runtime?.user?.role)))throw new Error("Authenticated user required");
  if(a.operation==="list"){
    const stacks=a.fromId?[get(runtime.cards,a.fromId,runtime)]:[...runtime.cards].filter(s=>s.testUserPermission?.(runtime.user,"OBSERVER"));
    return {status:"read",stacks:stacks.map(s=>({id:s.id,name:s.name,type:s.type,...(a.fromId&&(!player||s.isOwner)&&s.type!=="deck"?{cards:[...s.cards].map(c=>c.showFace?{id:c.id,name:c.currentFace?.name??c.name}:{...(!player?{id:c.id}:{}),hidden:true})}:{})}))};
  }
  if(player&&!["flip","pass","discard","shuffle"].includes(a.operation))throw new Error("Player card mutation pending privacy and native chat qualification");
  if(a.operation==="flip"){
    const stack=get(runtime.cards,a.fromId,runtime,true);
    if(player&&(!stack.isOwner||stack.type!=="hand"))throw new Error("Player may flip only cards in own hand");
    const ids=uniqueIds(a.cardIds);
    if(a.face!==undefined&&a.face!==null&&(!Number.isSafeInteger(a.face)||a.face<0))throw new Error("Invalid card face");
    const cards=ids.map(id=>get(stack.cards,id,runtime,true));
    if(a.face!==undefined&&a.face!==null&&cards.some(c=>a.face>=c.faces.length))throw new Error("Card face unavailable");
    for(const card of cards)ack(await call(card,"flip",a.face));
    return {status:"committed",source:stack.id};
  }
  if (!["shuffle", "recall", "draw", "deal", "pass", "discard"].includes(a.operation)) throw new Error("Unknown card operation");
  const from = get(runtime.cards, a.fromId, runtime, true);
  const op = a.operation;
  if(player&&(!from.isOwner||from.type==="deck"))throw new Error("Player may modify only own non-deck stacks");
  const allowed = ["operation", "fromId", ...(["draw", "deal"].includes(op) ? ["toIds", "number", "how"]
    : ["pass", "discard"].includes(op) ? ["toIds", "cardIds"] : [])];
  only(a, [...allowed,"faceDown"]);
  if(a.faceDown!==undefined&&typeof a.faceDown!=="boolean")throw new Error("Invalid face_down");
  const updateData=a.faceDown===true?{face:null}:a.faceDown===false?{face:0}:undefined;
  const quiet = { chatNotification: false, ...(updateData?{updateData}:{}) };
  if (op === "shuffle" || op === "recall") {
    ack(await call(from, op, quiet));
  } else {
    const targets = uniqueIds(a.toIds, 20).map(id => get(runtime.cards, id, runtime, true));
    if(player&&targets.some(t=>!t.isOwner||t.type==="deck"))throw new Error("Player card destination not owned");
    if (targets.some(t => t.id === from.id) || (op !== "deal" && targets.length !== 1)) throw new Error("Invalid card destination");
    if (op === "discard" && targets[0].type !== "pile") throw new Error("Explicit discard pile required");
    if (op === "draw" || op === "deal") {
      const n = count(a.number ?? 1);
      const key = ({ top: "TOP", bottom: "BOTTOM", random: "RANDOM" })[a.how ?? "top"];
      if (!key || !Object.hasOwn(constants?.CARD_DRAW_MODES ?? {}, key)) throw new Error("Native draw mode unavailable");
      const how = constants.CARD_DRAW_MODES[key];
      if (op === "draw") {
        // Foundry v14 Cards.draw has no chatNotification option. Use its documented
        // native selection helper and native pass action instead; never expose selected faces.
        // Staging only: actual hook/chat parity and persistence still require live qualification.
        const selected = await call(from, "_drawCards", n, how);
        if (!Array.isArray(selected) || selected.length !== n ||
          selected.some(c => !c || typeof c.id !== "string" || !ID.test(c.id) ||
            from.cards?.get(c.id) !== c || !c.canUserModify?.(runtime.user,"update")) ||
          new Set(selected.map(c=>c.id)).size !== n)
          throw new Error("Native card selection incomplete or not authorized");
        if (!from.canUserModify?.(runtime.user,"update") || !targets[0].canUserModify?.(runtime.user,"update"))
          throw new Error("Card transfer permission changed");
        const result = await call(from, "pass", targets[0], selected.map(c=>c.id), { ...quiet, action:"draw" });
        if (!Array.isArray(result) || result.length !== n) throw new Error("Incomplete card draw; inspect Foundry before retrying");
      } else ack(await call(from, "deal", targets, n, { how, ...quiet }));
    } else {
      const ids = uniqueIds(a.cardIds);
      if (ids.some(id => !from.cards?.get(id))) throw new Error("Card not in source stack");
      if(player&&ids.some(id=>{const c=from.cards.get(id);return !c.canUserModify?.(runtime.user,"update")||!c.source?.isOwner||!c.source.canUserModify?.(runtime.user,"update");}))throw new Error("Player card origin not authorized");
      const result = await call(from, "pass", targets[0], ids, { ...quiet, action: op });
      if (!Array.isArray(result) || result.length !== ids.length) throw new Error("Incomplete card transfer; inspect Foundry before retrying");
    }
  }
  // No card names, faces or embedded data in transport result.
  return { status: "committed", source: from.id };
}

export async function executeWorldPlaylist(a,runtime=globalThis.game){
  only(a,["operation","playlistId","soundId","volume","repeat"]);
  gm(runtime);
  if(a.operation==="list")return {status:"read",playlists:[...runtime.playlists].filter(p=>p.testUserPermission?.(runtime.user,"OBSERVER")).map(p=>({id:p.id,name:p.name,playing:p.playing,mode:p.mode,sounds:[...p.sounds].map(s=>({id:s.id,name:s.name,playing:s.playing,volume:s.volume,repeat:s.repeat}))}))};
  if(a.operation==="stop_all"){
    const active=[...runtime.playlists].filter(p=>p.playing||[...p.sounds].some(s=>s.playing));
    if(active.some(p=>!p.canUserModify?.(runtime.user,"update")))throw new Error("Playlist stop not authorized");
    for(const p of active)ack(await call(p,"stopAll"));
    return {status:"committed",playlists:active.map(p=>p.id)};
  }
  if(!["play","stop","next","previous","volume","repeat","cycle_mode"].includes(a.operation))throw new Error("Unknown playlist operation");
  const p=get(runtime.playlists,a.playlistId,runtime,true);
  const s=a.soundId===undefined?undefined:get(p.sounds,a.soundId,runtime,true);
  if(a.operation==="play")ack(await (s?call(p,"playSound",s):call(p,"playAll")));
  else if(a.operation==="stop")ack(await (s?call(p,"stopSound",s):call(p,"stopAll")));
  else if(["next","previous"].includes(a.operation))ack(await call(p,"playNext",s?.id,{direction:a.operation==="next"?1:-1}));
  else if(a.operation==="cycle_mode")ack(await call(p,"cycleMode"));
  else{
    const key=a.operation;
    if(key==="volume"&&(typeof a.volume!=="number"||!Number.isFinite(a.volume)||a.volume<0||a.volume>1))throw new Error("Volume must be 0–1");
    if(key==="repeat"&&typeof a.repeat!=="boolean")throw new Error("Repeat must be boolean");
    const targets=s?[s]:[...p.sounds];
    if(targets.some(t=>!t.canUserModify?.(runtime.user,"update")))throw new Error("Sound update not authorized");
    const updates=targets.map(t=>({_id:t.id,[key]:a[key]}));
    if(updates.length){
      const result=await call(p,"updateEmbeddedDocuments","PlaylistSound",updates);
      if(!Array.isArray(result)||result.length!==updates.length)throw new Error("Playlist update incomplete");
    }
  }
  return {status:"committed",playlistId:p.id};
}
