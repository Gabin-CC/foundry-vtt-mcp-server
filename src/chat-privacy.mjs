// An opt-in restrictive bridge transport cannot grant any new authority.
// A server-configured account restriction also applies when the header is absent.
const generic=new Set(["create_documents","update_documents","delete_documents"]);
const isChatType=(type,parent)=>type==="ChatMessage"||String(parent||"").split(".").includes("ChatMessage");
export function bridgeReplyOnly(fs,requested=false,configured=process.env.MCP_BRIDGE_REPLY_ONLY_USER_IDS||""){
  return requested===true||String(configured).split(",").map(x=>x.trim()).filter(Boolean).includes(fs.userId);
}
export function assertBridgeReplyBoundary(enabled,name,args={}){
  if(!enabled)return;
  if(name==="send_chat"||(generic.has(name)&&isChatType(args.type,args.parent)))
    throw Error("Direct conversational chat delivery is disabled for this bridge; return the final reply to the caller.");
}
// A private request with unresolved recipients must never degrade to public chat.
// Resolve every requested ID or exact name uniquely before making a write.
export function resolveWhisperRecipients(users,requested){
  if(!Array.isArray(requested)||!requested.length||requested.some(n=>typeof n!=="string"||!n.trim()))
    throw Error("Private chat requires a nonempty recipient list.");
  const found=[];
  for(const name of requested){
    const byId=users.filter(u=>u._id===name);
    const matches=byId.length?byId:users.filter(u=>typeof u.name==="string"&&u.name.toLowerCase()===name.trim().toLowerCase());
    if(matches.length!==1||typeof matches[0]._id!=="string"||!matches[0]._id)
      throw Error("Private chat recipient is missing or ambiguous; no message was sent.");
    found.push(matches[0]._id);
  }
  return [...new Set(found)];
}
