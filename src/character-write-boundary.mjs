import { findActor } from "./tool-context.mjs";

// A workflow boundary, not a replacement for Foundry authorization.
// Historical clients and explicit full-GM maintenance retain their raw tools.
export const enforceCharacterBoundary = (profile, role) =>
  !((profile === "legacy" || profile === "maintenance") && Number(role) === 4);

const generic = new Set(["create_documents","update_documents","delete_documents"]);
const nonCharacter = new Set(["npc","vehicle","group"]);
const safeCosmetic = new Set(["_id","name","img"]);
const rootKey = k=>k.split(".")[0].replace(/^(-=|==)/,"");
const tokenMechanics=new Set(["delta","actorData","actor","actorId","actorLink","items","effects","system"]);
const tokenHasDelta=t=>t&&["delta","actorData","actor","items","effects","system"].some(k=>t[k]!=null&&(typeof t[k]!=="object"||Object.keys(t[k]).length));
const denied = () => { throw new Error("Character sheet writes require specialized tools (build_actor, progress_actor, edit_actor, use_item, rest, give_loot) or full-GM maintenance."); };

async function actorKind(fs, id, pack) {
  if (typeof id !== "string" || !id) throw new Error("Exact Actor ID required.");
  const rows = await fs.doc("get","Actor",{query:{_id:id},...(pack?{pack}:{})});
  const actor = rows.find(row=>row._id===id);
  if (!actor || (!nonCharacter.has(actor.type) && actor.type !== "character"))
    throw new Error("Actor type cannot be verified; generic write refused.");
  return actor.type;
}

export async function assertCharacterWriteBoundary(fs, name, a, profile) {
  if (!enforceCharacterBoundary(profile, fs.user?.role)) return;
  if (generic.has(name)) {
    if (a.type==="ActorDelta")denied();
    if (a.type==="Token") {
      if(name==="update_documents"&&a.updates?.some(u=>Object.keys(u).some(k=>tokenMechanics.has(rootKey(k)))))denied();
      if(name==="create_documents"&&a.data?.some(tokenHasDelta))denied();
    }
    if (a.type==="Scene") {
      if(name==="update_documents"&&a.updates?.some(u=>Object.keys(u).some(k=>rootKey(k)==="tokens")))denied();
      if(name==="create_documents"&&a.data?.some(s=>(Array.isArray(s.tokens)?s.tokens:Object.values(s.tokens||{})).some(tokenHasDelta)))denied();
    }
    if (a.parent) {
      const parts = String(a.parent).split(".");
      let root = parts;
      let pack = a.pack;
      if (parts[0] === "Compendium") {
        const embeddedPack = parts.slice(1,3).join(".");
        if (pack && pack !== embeddedPack) throw new Error("Conflicting compendium and parent.");
        pack = embeddedPack;
        root = parts.slice(3);
      }
      if (root[0] === "Actor" && await actorKind(fs, root[1], pack) === "character") denied();
      // An Actor embedded inside another document (such as a synthetic token)
      // cannot be safely classified by this guard.
      if (root[0] !== "Actor" && (a.type === "Actor" || root.includes("Actor") || root.includes("Token"))) denied();
      return;
    }
    if (a.type !== "Actor") return;
    if (name === "create_documents") {
      if (!Array.isArray(a.data) || !a.data.length || a.data.some(d=>!nonCharacter.has(d?.type))) denied();
      return;
    }
    const rows = name === "update_documents" ? a.updates : a.ids;
    if (!Array.isArray(rows) || !rows.length) throw new Error("Nonempty Actor write list required.");
    // Inspect the entire batch before making any change.
    for (const row of rows) {
      const id = name === "update_documents" ? row?._id : row;
      const kind = await actorKind(fs,id,a.pack);
      if (name === "delete_documents") {
        if (kind === "character") denied();
        continue;
      }
      if (Object.keys(row).some(k=>rootKey(k)==="type")) denied();
      if (kind === "character" && Object.entries(row).some(([k,v])=>!safeCosmetic.has(k)||typeof v!=="string")) denied();
    }
    return;
  }
  if (name === "add_from_compendium" && a.actor) {
    const actor = await findActor(fs,a.actor);
    if (actor.type === "character") denied();
  }
  if (name === "give_loot") {
    const actor = await findActor(fs,a.actor);
    if (actor.type !== "character") return;
    // This tool creates descriptive loot, not functional weapons, classes,
    // feats or spells. Use the domain import path for those.
    if (a.items !== undefined && (!Array.isArray(a.items) || a.items.some(i=>
      !i || (i.type !== undefined && i.type !== "loot") ||
      (i.quantity !== undefined && (!Number.isSafeInteger(i.quantity)||i.quantity<1))))) denied();
    if (a.currency !== undefined && (!a.currency || typeof a.currency !== "object" || Array.isArray(a.currency) ||
      Object.entries(a.currency).some(([k,v])=>!["gp","sp","cp","ep","pp","po","pa","pc","pe"].includes(k)||!Number.isSafeInteger(v))))
      throw new Error("Currency keys and integer amounts must be valid.");
  }
}
