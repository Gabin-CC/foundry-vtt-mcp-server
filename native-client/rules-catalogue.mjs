// Catalogue contract: supplied by an independently reviewed, trusted server-side loader.
// Never treat a player-supplied manifest or item flags as this catalogue.
import { STATUS as S, report } from "./rules-compliance.mjs";
import { issue } from "./rules-admission.mjs";
const UUID=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const BOOKS=new Set(["XPHB","FRHoF","FRAiF","AU","EFA"]);
export function catalogueEvidence(catalogue,uuid,type,{revision}={}) {
  const unknown=code=>report([issue(code,S.UNKNOWN,"Reviewed source catalogue")]);
  if(!UUID.test(uuid??"")||catalogue?.schemaVersion!==1||!Array.isArray(catalogue.entries)||
      typeof revision!=="string"||!revision||catalogue.revision!==revision) return unknown("catalogue_revision_unverified");
  const matches=catalogue.entries.filter(e=>e?.uuid===uuid||Array.isArray(e?.aliases)&&e.aliases.includes(uuid));
  if(matches.length!==1) return unknown(matches.length?"catalogue_alias_conflict":"catalogue_entry_missing");
  const e=matches[0];
  if(!UUID.test(e.uuid)||e.type!==type||!e.reviewRef||!e.contentDigest||
     !["official","verified_correction","custom","unknown"].includes(e.origin)) return unknown("catalogue_record_unverified");
  if(e.edition==="2014") return report([issue("catalogue_legacy",S.FAIL,"Reviewed source catalogue")]);
  if(e.edition!=="2024"||!["official","verified_correction"].includes(e.origin)) return unknown("catalogue_origin_unverified");
  if(e.origin==="verified_correction"&&(!UUID.test(e.replaces??"")||!e.correctionReviewRef)) return unknown("catalogue_correction_unverified");
  if(type==="spell"&&!BOOKS.has(e.book)) return report([issue("catalogue_spell_book_excluded",S.FAIL,"Vecna spell source policy")]);
  // This attests the record, not the current document bytes. Loader must compare live digest,
  // provenance and permissions before allowing its use; no synthetic source lookup.
  return report([issue("catalogue_record_verified",S.OK,"Reviewed source catalogue",{scope:"catalogue_record_only",document:e.uuid,evidence:e.reviewRef})]);
}
