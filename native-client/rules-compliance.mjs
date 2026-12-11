// Read-only compliance checks. Inputs are facts from the caller-scoped native adapter,
// never MCP user assertions. No game calculations, document writes or name matching.
export const STATUS = Object.freeze({ OK: "CONFORME", FAIL: "NON_CONFORME",
  UNKNOWN: "NON_VERIFIABLE", GM: "DECISION_MJ_NECESSAIRE" });
export const HISTORY = Object.freeze(["RECORDED", "DETERMINISTIC", "INFERRED",
  "USER_SELECTED", "MISSING", "CONFLICTING"]);
const BASIC = "https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character";
const FEAT = "https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/feat.mjs";
const CLASSES = "https://www.dndbeyond.com/sources/dnd/br-2024/character-classes";
const FEAT_RULES = "https://www.dndbeyond.com/sources/dnd/br-2024/feats";
const ABILITIES = new Set(["str","dex","con","int","wis","cha"]);
const UUID = /^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const valid = n => Number.isInteger(n) && n >= 1 && n <= 30;
const diagnostic = (code, status, rule, extra = {}) => ({
  code, status, rule, severity: status === STATUS.FAIL ? "error" : status === STATUS.OK ? "info" : "unverified",
  blocking: status !== STATUS.OK, ...extra
});
export function report(diagnostics) {
  const status = diagnostics.some(d => d.status === STATUS.FAIL) ? STATUS.FAIL :
    diagnostics.some(d => d.status === STATUS.UNKNOWN) || !diagnostics.length ? STATUS.UNKNOWN :
    diagnostics.some(d => d.status === STATUS.GM) ? STATUS.GM : STATUS.OK;
  return { status, read_only: true, scope: "evaluated_constraints_only",
    blocking: !diagnostics.length || diagnostics.some(d => d.blocking), diagnostics };
}

// Native class metadata is not a proof of the official content by itself.
// This gate checks the declared primary-ability requirements at entry, not historical scores.
export function checkClassProgress({ level, classes, incoming, abilities, adding = false } = {}) {
  const ds = [];
  if (!Number.isInteger(level) || level < 0) {
    ds.push(diagnostic("character_level_unknown", STATUS.UNKNOWN, BASIC));
  } else {
    ds.push(diagnostic("character_level_cap", level >= 20 ? STATUS.FAIL : STATUS.OK, BASIC,
      { observed: level, constraint: { maximum_before_gain: 19 } }));
  }
  if (!adding) return report(ds);
  if (!Array.isArray(classes) || !incoming || (level > 0 && !classes.length)) {
    ds.push(diagnostic("class_entry_evidence_missing", STATUS.UNKNOWN, BASIC));
    return report(ds);
  }
  if (!classes.length) return report(ds); // initial class has no multiclass requirement
  for (const cls of [...classes, incoming]) {
    const keys = cls?.primary?.keys;
    const all = cls?.primary?.all;
    if (!Array.isArray(keys) || !keys.length || keys.some(k => !ABILITIES.has(k)) ||
      new Set(keys).size !== keys.length || typeof all !== "boolean" || cls.edition !== "2024") {
      ds.push(diagnostic("multiclass_prerequisite_unknown", STATUS.UNKNOWN, BASIC,
        { document: cls?.uuid ?? null, evidence: "Native class metadata missing or edition not declared" }));
      continue;
    }
    const values = keys.map(k => abilities?.[k]);
    // Missing facts cannot turn an OR into a false refusal or an AND into a false pass.
    const results = values.map(v => valid(v) ? v >= 13 : null);
    const outcome = all ? (results.includes(false) ? false : results.includes(null) ? null : true)
      : (results.includes(true) ? true : results.includes(null) ? null : false);
    ds.push(diagnostic("multiclass_primary_ability", outcome === null ? STATUS.UNKNOWN :
      outcome ? STATUS.OK : STATUS.FAIL, BASIC, { document: cls.uuid ?? null,
      evidence: "dnd5e class.system.primaryAbility (declared constraint)",
      observed: Object.fromEntries(keys.map((k,i) => [k, values[i] ?? null])),
      constraint: { minimum: 13, abilities: keys, mode: all ? "all" : "any" },
      corrective_action: "Supply verified class metadata and eligible scores before class entry." }));
  }
  return report(ds);
}

// evidence is produced by a trusted adapter after exact UUID lookup and canonical catalogue
// verification. A document's own flags or its mechanical version alone cannot authorize it.
export function checkProvenance({ requestedUuid, resolvedUuid, edition, kind, evidence, book } = {}) {
  const d = (code, status, extra = {}) => diagnostic(code, status, "Vecna strict 2024 content policy",
    { document: requestedUuid ?? null, ...extra });
  if (!UUID.test(requestedUuid ?? "") || !UUID.test(resolvedUuid ?? "") || requestedUuid !== resolvedUuid)
    return d("source_uuid_unverified", STATUS.UNKNOWN, { observed: resolvedUuid ?? null });
  if (edition === "2014" || evidence?.edition === "2014")
    return d("source_legacy_edition", STATUS.FAIL, { observed: edition ?? null });
  if (evidence?.ambiguous || evidence?.uuid !== requestedUuid || evidence?.kind !== kind ||
      evidence?.edition !== "2024" || edition !== "2024" ||
      !["official", "verified_import", "verified_correction"].includes(evidence?.origin))
    return d("source_provenance_unverified", STATUS.UNKNOWN, { observed: edition ?? null });
  if (evidence.origin === "verified_correction" &&
      (!UUID.test(evidence.replaces ?? "") || evidence.replaces === requestedUuid || !evidence.reviewRef))
    return d("correction_lineage_unverified", STATUS.UNKNOWN);
  if (kind === "spell") {
    // Canonical book IDs supplied by the approved catalogue, not translated names or arbitrary flags.
    const allowed = ["PHB2024", "FR", "AU", "EFA"];
    if (!book || book !== evidence.book) return d("spell_book_unverified", STATUS.UNKNOWN);
    if (!allowed.includes(book)) return d("spell_book_not_allowed", STATUS.FAIL, { observed: book });
  }
  return d("source_verified", STATUS.OK, { evidence: evidence.origin });
}

// Native FeatData.validatePrerequisites returns a Map of results; consume it rather than
// reproduce the native item and level predicates. Coverage is limited to declared predicates.
export function checkFeatPrerequisites(results, { document = null, coverageVerified = false } = {}) {
  const ds = [];
  if (!(results instanceof Map)) return report([diagnostic("feat_native_check_unavailable", STATUS.UNKNOWN, FEAT, { document })]);
  for (const [key, result] of results) {
    ds.push(diagnostic("feat_native_" + key, result?.valid === true ? STATUS.OK :
      result?.valid === false ? STATUS.FAIL : STATUS.UNKNOWN, FEAT, { document, observed: result?.valid ?? null }));
  }
  if (!coverageVerified) ds.push(diagnostic("feat_official_prerequisites_unverified", STATUS.UNKNOWN, FEAT,
    { document, corrective_action: "Verify all official ability/category/context prerequisites against the source." }));
  if (!ds.length) ds.push(diagnostic("feat_no_prerequisites_verified", STATUS.OK, FEAT, { document }));
  return report(ds);
}

export function checkAbilityIncrease({ before, after, cap, allowedIncrease, document } = {}) {
  const known = [before, after, cap].every(valid) && Number.isInteger(allowedIncrease) && allowedIncrease >= 0;
  return diagnostic("ability_increase_constraint", !known ? STATUS.UNKNOWN :
    after >= before && after - before <= allowedIncrease && after <= cap ? STATUS.OK : STATUS.FAIL,
    CLASSES, { document, observed: { before, after }, constraint: { cap, allowedIncrease },
      evidence: "Explicit verified advancement constraint; not a derived score calculation" });
}

// Call only for a grant confirmed mandatory for this level/order by the canonical native source.
// An absent value alone does not distinguish an unperformed advancement from incomplete content.
export function checkMandatoryGrant({ document, required, sourceVerified, record, present } = {}) {
  const known = sourceVerified === true && required === true && typeof present === "boolean";
  return diagnostic("mandatory_grant", !known ? STATUS.UNKNOWN : !present ? STATUS.FAIL :
    record === "RECORDED" || record === "DETERMINISTIC" ? STATUS.OK : STATUS.UNKNOWN,
    "Canonical native advancement", { document, observed: { record, present },
      corrective_action: "Inspect canonical advancement and embedded grant lineage; do not synthesize items." });
}

export function checkHistoricalChoices(choices) {
  if (!Array.isArray(choices) || !choices.length)
    return { status: STATUS.UNKNOWN, fidelity: "UNPROVEN", diagnostics: [
      diagnostic("historical_choices_missing", STATUS.UNKNOWN, "Recorded advancement evidence")] };
  const diagnostics = choices.map(c => diagnostic("historical_choice",
    c?.provenance === "RECORDED" && c?.evidenceRef && c?.verified === true ? STATUS.OK : STATUS.UNKNOWN,
    "Recorded advancement evidence", { document: c?.id, observed: c?.provenance ?? "MISSING",
      evidence: c?.evidenceRef ?? null }));
  return { ...report(diagnostics), fidelity: diagnostics.every(d => d.status === STATUS.OK) ?
    "PROVEN_FOR_LISTED_CHOICES" : "UNPROVEN" };
}

export function checkPreparedCount({ value, max, document } = {}) {
  const known = Number.isInteger(value) && value >= 0 && Number.isInteger(max) && max >= 0;
  return diagnostic("prepared_count", !known ? STATUS.UNKNOWN : value <= max ? STATUS.OK : STATUS.FAIL,
    "Native dnd5e preparation maximum", { document, observed: value, constraint: max });
}

// Additional declared official predicates, only when independently reviewed at acquisition.
// Do not use current scores as proof of a historical choice.
export function checkFeatAbility({ document, ability, score, minimum, reviewed } = {}) {
  const known = reviewed === true && ABILITIES.has(ability) && valid(score) && valid(minimum);
  return diagnostic("feat_ability_prerequisite", !known ? STATUS.UNKNOWN :
    score >= minimum ? STATUS.OK : STATUS.FAIL, FEAT_RULES,
    { document, observed: score, constraint: { ability, minimum } });
}
export function checkFeatRepeat({ document, canonicalCount, repeatable, reviewed } = {}) {
  const known = reviewed === true && Number.isInteger(canonicalCount) && canonicalCount >= 0 &&
    typeof repeatable === "boolean";
  return diagnostic("feat_repeatability", !known ? STATUS.UNKNOWN :
    canonicalCount > 1 && !repeatable ? STATUS.FAIL : STATUS.OK, FEAT_RULES,
    { document, observed: canonicalCount, constraint: { repeatable } });
}
export function checkFeatCategory({ document, category, allowedCategories, reviewed } = {}) {
  const known = reviewed === true && typeof category === "string" && Array.isArray(allowedCategories) &&
    allowedCategories.length > 0;
  return diagnostic("feat_category", !known ? STATUS.UNKNOWN :
    allowedCategories.includes(category) ? STATUS.OK : STATUS.FAIL, FEAT_RULES,
    { document, observed: category, constraint: allowedCategories });
}
// Shared slots alone are never evidence of per-class spell access. The caller must supply
// a verified native list/grant and native class-specific eligibility (not computed here).
export function checkSpellAccess({ document, member, eligibleLevel, grantVerified } = {}) {
  const status = grantVerified === true ? STATUS.OK :
    member === false || eligibleLevel === false ? STATUS.FAIL :
    member === true && eligibleLevel === true ? STATUS.OK : STATUS.UNKNOWN;
  return diagnostic("spell_class_access", status, BASIC,
    { document, observed: { member, eligibleLevel, grantVerified } });
}
export function checkSpellReplacement({ document, count, maximum, trigger, allowedTrigger, verified } = {}) {
  const known = verified === true && Number.isInteger(count) && count >= 0 &&
    Number.isInteger(maximum) && maximum >= 0 && typeof trigger === "string" && typeof allowedTrigger === "string";
  return diagnostic("spell_replacement", !known ? STATUS.UNKNOWN :
    count > maximum || (count > 0 && trigger !== allowedTrigger) ? STATUS.FAIL : STATUS.OK,
    CLASSES, { document, observed: { count, trigger }, constraint: { maximum, allowedTrigger } });
}
export function checkEquipmentContext({ document, proficient, nativeConsequenceVerified } = {}) {
  // Lack of proficiency/training is not itself an equipment ban.
  return diagnostic("equipment_training_consequence",
    proficient === true || (proficient === false && nativeConsequenceVerified === true) ? STATUS.OK :
    STATUS.UNKNOWN, "https://www.dndbeyond.com/sources/dnd/br-2024/equipment",
    { document, observed: { proficient, nativeConsequenceVerified },
      corrective_action: "Verify native consequences for the action; do not prohibit equipping solely for lack of training." });
}

/** Conservative audit of the existing native read model. It does not assert history from current scores. */
export function auditCurrentSheet(sheet) {
  const ds = [];
  if (sheet?.type === "character") {
    const n = sheet.level;
    ds.push(diagnostic("character_level_range", !Number.isInteger(n) ? STATUS.UNKNOWN :
      n >= 1 && n <= 20 ? STATUS.OK : STATUS.FAIL, BASIC, { observed: n, constraint: { min: 1, max: 20 } }));
    for (const c of sheet.spellcasting?.classes ?? []) {
      if (c.prepared) ds.push(checkPreparedCount({ ...c.prepared, document: c.identifier }));
    }
    if (Array.isArray(sheet.compliance_evidence?.diagnostics)) ds.push(...sheet.compliance_evidence.diagnostics);
    for (const area of ["content_provenance", "advancement_grants", "feat_acquisition", "ability_history",
      "multiclass_chronology", "spell_access_and_replacement"]) {
      ds.push(diagnostic("audit_" + area + "_unverified", STATUS.UNKNOWN, "Independent 2024 legality audit",
        { evidence: "Native sheet does not expose sufficient canonical or chronological proof" }));
    }
  } else ds.push(diagnostic("audit_character_scope_unavailable", STATUS.UNKNOWN, BASIC));
  return report(ds);
}
