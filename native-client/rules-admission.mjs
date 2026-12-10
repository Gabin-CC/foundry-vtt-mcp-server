// Admission checks use only caller-visible native documents. A declared book is not a
// reviewed publisher catalogue; a matching declaration cannot certify the item.
import { STATUS as S, report } from "./rules-compliance.mjs";
const SOURCE = "https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/shared/source-field.mjs";
const UUID = /^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const PHB_REDIRECTS = Object.freeze({classes:"classes24",feats:"feats24",origins:"origins24",spells:"spells24",equipment:"equipment24"});
// Only the upstream 6.1 publisher redirects, corroborated by the live native registry. No same-ID search.
export function canonicalRef(uuid, redirects = globalThis.CONFIG?.compendium?.uuidRedirects) {
  const match = /^Compendium\.dnd-players-handbook\.([^.]+)\.Item\.([A-Za-z0-9]{16})$/.exec(uuid ?? "");
  if (!match || !Object.hasOwn(PHB_REDIRECTS,match[1])) return uuid;
  const prefix = "Compendium.dnd-players-handbook."+match[1];
  const target = "Compendium.dnd5e."+PHB_REDIRECTS[match[1]];
  return redirects?.[prefix] === target ? target+".Item."+match[2] : uuid;
}
const LEGACY = new Set(["dnd5e.classes","dnd5e.subclasses","dnd5e.races","dnd5e.backgrounds",
  "dnd5e.classfeatures","dnd5e.spells","dnd5e.items","dnd5e.monsterfeatures"]);
const BOOKS = new Map([
  ["xphb","XPHB"],["phb 2024","XPHB"],["phb'24","XPHB"],["player's handbook 2024","XPHB"],
  ["frhof","FRHoF"],["forgotten realms: heroes of faerun","FRHoF"],["forgotten realms: heroes of faerûn","FRHoF"],
  ["fraif","FRAiF"],["forgotten realms: adventures in faerun","FRAiF"],["forgotten realms: adventures in faerûn","FRAiF"],
  ["au","AU"],["arcana unleashed","AU"],["efa","EFA"],["eberron: forge of the artificer","EFA"],
  ["wow","WoW"],["world of warcraft","WoW"],["d&d: world of warcraft gameplay expansion","WoW"]
]);
const normalize = x => typeof x === "string" ? x.trim().toLowerCase().replace(/[’`]/g,"'") : "";
export const issue = (code,status,rule=SOURCE,extra={}) => ({code,status,rule,
  severity:status===S.FAIL?"error":status===S.OK?"info":"unverified",blocking:status!==S.OK,...extra});
const bookOf = x => BOOKS.get(normalize(x));
export function spellBookDeclaration(doc) {
  const raw = doc?._source?.system?.source ?? {};
  const code = doc?.flags?.plutonium?.source;
  const labels = [raw.book,code].filter(x=>normalize(x));
  const mapped = labels.map(x => doc?.pack==="dnd5e.spells24" && /^srd(?:\s*5\.2(?:\.1)?)?$/i.test(x) ? "XPHB" : bookOf(x));
  // Known excluded source wins over contradictory metadata. Never silently pick a friendly label.
  if (mapped.includes("WoW")) return issue("spell_book_not_allowed",S.FAIL,"Vecna spell source policy");
  if (mapped.some(x=>!x) || new Set(mapped).size>1) return issue("spell_book_ambiguous",S.UNKNOWN,"Vecna spell source policy");
  // The explicitly enumerated 2024 system spell pack carries SRD 5.2 content.
  if (!mapped.length && doc?.pack==="dnd5e.spells24") return issue("spell_book_declared",S.OK,"Vecna spell source policy",{observed:"XPHB",scope:"declaration_only"});
  if (mapped.length && ["XPHB","FRHoF","FRAiF","AU","EFA"].includes(mapped[0]))
    return issue("spell_book_declared",S.OK,"Vecna spell source policy",{observed:mapped[0],scope:"declaration_only"});
  return issue("spell_book_unverified",S.UNKNOWN,"Vecna spell source policy");
}
export function admitDocument(doc, requested, user, expectedType) {
  if (!UUID.test(requested??"") || !doc?.pack || doc.uuid!==canonicalRef(requested) ||
      !doc.testUserPermission?.(user,"OBSERVER"))
    return report([issue("source_exact_unavailable",S.UNKNOWN)]);
  const edition = doc._source?.system?.source?.rules;
  if (LEGACY.has(doc.pack) || edition==="2014") return report([issue("source_legacy_edition",S.FAIL)]);
  if (expectedType && doc.type!==expectedType) return report([issue("source_type_mismatch",S.FAIL)]);
  if (edition!=="2024") return report([issue("source_edition_unverified",S.UNKNOWN)]);
  const ds=[issue("source_exact_declared",S.OK,SOURCE,{scope:"identity_and_declaration_only"})];
  if (doc.type==="spell") ds.push(spellBookDeclaration(doc));
  return report(ds);
}
export function refusal(result) {
  return {status:"invalid_decision", errors:result.diagnostics.filter(d=>d.blocking).map(d=>d.code),compliance:result};
}
export function embeddedSource(item) {
  const refs=[...new Set([item?._stats?.compendiumSource,item?.flags?.dnd5e?.sourceId].filter(Boolean).map(x=>canonicalRef(x)))];
  return refs.length===1 && UUID.test(refs[0]) ? refs[0] : null;
}
export async function admitOwned(item,user,resolve) {
  const uuid=embeddedSource(item);
  let source;
  try { if(uuid) source=await resolve(uuid); } catch { /* unknown */ }
  const check=admitDocument(source,uuid,user,item?.type);
  if (!check.blocking && (item.system?.identifier!==source.system?.identifier ||
    (item.type==="spell" && item.system?.level!==source.system?.level)))
    return report([issue("embedded_source_mismatch",S.FAIL)]);
  return check;
}
