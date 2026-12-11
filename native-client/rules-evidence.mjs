import { canonicalRef, spellBookDeclaration } from "./rules-admission.mjs";
import { auditSpellClassEvidence } from "./rules-spells.mjs";
// Caller-scoped native evidence audit. Read-only; no calls to apply, update, reverse or actor reconstruction.
// Identity and native configuration consistency do not prove official rules coverage.
import { STATUS as S, report } from "./rules-compliance.mjs";
const SOURCE = "https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/shared/source-field.mjs";
const ADV = "https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/advancement/item-grant.mjs";
const FEAT = "https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/feat.mjs";
const UUID = /^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const TYPES = new Set(["class","subclass","race","background","feat","spell"]);
const ROOTS = new Set(["class","subclass","race","background","feat"]);
const OLD_PACKS = new Set(["dnd5e.classes","dnd5e.subclasses","dnd5e.races","dnd5e.backgrounds",
  "dnd5e.classfeatures","dnd5e.spells","dnd5e.items","dnd5e.monsterfeatures"]);
const diag = (code, status, rule, item, extra = {}) => ({ code, status, rule,
  severity: status === S.FAIL ? "error" : status === S.OK ? "info" : "unverified",
  blocking: status !== S.OK, document: item?.id ?? null, ...extra });
const sourceRefs = item => [...new Set([item?._stats?.compendiumSource, item?.flags?.dnd5e?.sourceId]
  .filter(v => typeof v === "string" && v.length).map(v=>canonicalRef(v)))];
const sourceRule = item => item?._source?.system?.source?.rules ?? null;
const dataValue = adv => adv?.value?.toObject?.() ?? adv?.value ?? {};
const typeOf = adv => adv?.constructor?.typeName ?? null;
const rawRecord = v => v && typeof v === "object" && !Array.isArray(v);
const idOf = item => item?.system?.identifier ?? item?.identifier;
const mapGet = (m,k) => typeof m?.get === "function" ? m.get(k) : null;

// No canonical source is substituted on failure. Do not output its UUID unless it is visible to the caller.
async function resolveSource(item, resolve, user) {
  const refs = sourceRefs(item);
  if (refs.length !== 1 || !UUID.test(refs[0])) return { diagnostic: diag(
    refs.length > 1 ? "native_source_conflicting" : "native_source_missing", S.UNKNOWN, SOURCE, item) };
  let doc;
  try { doc = await resolve(refs[0]); } catch { /* inaccessible or unavailable */ }
  if (!doc?.pack || doc.uuid !== refs[0] || !doc.testUserPermission?.(user, "OBSERVER"))
    return { diagnostic: diag("native_source_unavailable", S.UNKNOWN, SOURCE, item) };
  const docRef = doc.uuid;
  const a = sourceRule(item), b = sourceRule(doc);
  if (doc.type !== item.type || (idOf(item) && idOf(doc) && idOf(item) !== idOf(doc)) ||
      (item.type === "spell" && Number.isInteger(doc.system?.level) && item.system?.level !== doc.system.level) ||
      (item.type === "subclass" && item.system?.classIdentifier !== doc.system?.classIdentifier))
    return { diagnostic: diag("native_source_identity_mismatch", S.FAIL, SOURCE, item,
      { evidence: docRef, observed: { item_type: item.type, canonical_type: doc.type } }) };
  if (OLD_PACKS.has(doc.pack) || b === "2014" || a === "2014")
    return { diagnostic: diag("native_source_legacy_declaration", S.FAIL, SOURCE, item,
      { evidence: docRef, observed: { embedded: a, canonical: b } }) };
  if (a !== "2024" || b !== "2024")
    return { diagnostic: diag("native_source_edition_unverified", S.UNKNOWN, SOURCE, item,
      { evidence: docRef, observed: { embedded: a, canonical: b } }) };
  // SourceField supplies world-dependent defaults and a pack can be modified. This is a technical consistency
  // check, not a publisher/catalogue proof. Agent 6 must supply reviewed canonical evidence separately.
  return { doc, diagnostic: diag("native_source_identity_consistent", S.OK, SOURCE, item,
    { evidence: docRef, observed: { embedded: a, canonical: b }, scope: "native_identity_only" }) };
}

function rootLevel(actor, root) {
  if (root.type === "class") return root.system?.levels;
  if (root.type === "subclass") {
    const cls = Array.from(actor.itemTypes.class ?? []).filter(c => idOf(c) === root.system?.classIdentifier);
    return cls.length === 1 ? cls[0].system?.levels : null;
  }
  // Race/background/feat advancements use character level (Advancement#levels).
  return actor.system.details?.level;
}

function grantFindings(actor, root, official, saved) {
  const out = [];
  if (!Array.isArray(official.configuration?.items)) return [diag("native_grant_config_unavailable", S.UNKNOWN, ADV, root)];
  const mandatory = official.configuration.items.filter(g => !official.configuration.optional || !g.optional);
  if (!mandatory.length) return out;
  const value = dataValue(saved);
  const added = rawRecord(value.added) ? value.added : {};
  const origin = root.id + "." + official.id;
  for (const { uuid } of mandatory) {
    // The configuration is from the exact native source, but not independently certified as complete or official.
    const extra = { advancement: official.id, scope: "native_configured_grant",
      corrective_action: "Inspect canonical native advancement and embedded grant; do not synthesize features." };
    if (!UUID.test(uuid ?? "")) {
      out.push(diag("native_grant_source_unverified", S.UNKNOWN, ADV, root, extra)); continue;
    }
    const canonical=canonicalRef(uuid);
    const ids = Object.entries(added).filter(([, u]) => canonicalRef(u) === canonical).map(([id]) => id);
    const candidates = Array.from(actor.items).filter(i => sourceRefs(i).length === 1 && sourceRefs(i)[0] === canonical);
    if (!ids.length) {
      // Candidate item can be validly present but lacking the historical link, especially imported actors.
      out.push(diag(candidates.length ? "native_grant_record_missing" : "native_mandatory_grant_unproven",
        S.UNKNOWN, ADV, root, { ...extra, observed: { candidate_count: candidates.length },
          history: "MISSING" }));
      continue;
    }
    for (const id of ids) {
      const owned = mapGet(actor.items,id);
      if (!owned || !sourceRefs(owned).includes(canonical)) {
        out.push(diag("native_grant_record_conflicting", S.FAIL, ADV, root,
          { ...extra, observed: { item_id: id }, history: "CONFLICTING" })); continue;
      }
      if (sourceRefs(owned).length !== 1 || owned.flags?.dnd5e?.advancementOrigin !== origin) {
        out.push(diag("native_grant_lineage_unverified", S.UNKNOWN, ADV, root,
          { ...extra, observed: { item_id: id }, history: "CONFLICTING" })); continue;
      }
      out.push(diag("native_grant_recorded", S.OK, ADV, root,
        { ...extra, observed: { item_id: id }, history: "RECORDED" }));
    }
  }
  return out;
}

function choiceFindings(actor, root, official, saved, level) {
  const type = typeOf(official), extra = { advancement: official.id, level, scope: "record_presence_only" };
  const value = dataValue(saved);
  let required = false, present = false;
  if (type === "AbilityScoreImprovement") {
    required = (official.configuration?.points > 0) ||
      Object.values(official.configuration?.fixed ?? {}).some(n => n > 0) || official.configuration?.allowFeat === true;
    present = value.type === "asi" && rawRecord(value.assignments) && Object.keys(value.assignments).length > 0 ||
      value.type === "feat" && rawRecord(value.feat) && Object.keys(value.feat).length === 1;
  } else if (type === "Subclass") {
    required = true;
    present = Boolean(value.uuid && value.document);
  } else if (type === "ItemChoice") {
    const configured = official.configuration?.choices?.[level]?.count;
    required = Number.isInteger(configured) && configured > 0;
    if (!required) return [];
    const entries = rawRecord(value.added?.[level]) ? Object.entries(value.added[level]) : [];
    if (!entries.length) return [diag("native_choice_record_missing", S.UNKNOWN, ADV, root,
      { ...extra, history:"MISSING" })];
    // Replacements change the meaning of older records. Do not treat a removed
    // historical choice as an illegal missing item without native replay evidence.
    if (Object.keys(value.replaced ?? {}).length)
      return [diag("native_choice_replacement_history_unverified", S.UNKNOWN, ADV, root,
        { ...extra, history:"RECORDED", scope:"replacement_chronology_unverified" })];
    if (entries.length !== configured)
      return [diag("native_choice_record_count_unverified", S.UNKNOWN, ADV, root,
        { ...extra, history:"RECORDED", observed:entries.length, constraint:configured })];
    const origin = root.id + "." + official.id;
    for (const [id, uuid] of entries) {
      const owned = mapGet(actor.items,id);
      // Exact technical lineage, not catalogue admission or eligibility at acquisition.
      if (!UUID.test(uuid ?? "") || !owned || sourceRefs(owned).length !== 1 ||
          sourceRefs(owned)[0] !== canonicalRef(uuid) ||
          owned.flags?.dnd5e?.advancementOrigin !== origin)
        return [diag("native_choice_record_lineage_unverified", S.UNKNOWN, ADV, root,
          { ...extra, history:"CONFLICTING", observed:{item_id:id} })];
    }
    present = true;
  } else if (type === "Trait") {
    // The native flow may automatically satisfy a trait or have no selectable options. Only inspect
    // recorded nonempty choices; do not declare a missing trait invalid by guessing its legal configuration.
    const chosen = value.chosen;
    present = (Array.isArray(chosen) && chosen.length > 0) || (chosen instanceof Set && chosen.size > 0);
    required = present;
  }
  if (!required) return [];
  return [diag(present ? "native_choice_record_present" : "native_choice_record_missing",
    S.UNKNOWN, ADV, root, { ...extra, history: present ? "RECORDED" : "MISSING",
      corrective_action: "Review actual recorded choice and acquisition chronology; no inference from final scores." })];
}

function advancementFindings(actor, root, doc) {
  const out = [], level = rootLevel(actor,root);
  if (!Number.isInteger(level) || !doc.system?.advancement?.values)
    return [diag("native_advancement_context_unverified", S.UNKNOWN, ADV, root)];
  for (const adv of doc.system.advancement.values()) {
    const saved = mapGet(root.system?.advancement,adv.id);
    // Native class restriction is evaluated on the embedded advancement, not a source document.
    if (adv.classRestriction) {
      if (!saved || saved.classRestriction !== adv.classRestriction || typeof saved.appliesToClass !== "boolean") {
        out.push(diag("native_advancement_restriction_unverified", S.UNKNOWN, ADV, root, { advancement: adv.id })); continue;
      }
      if (!saved.appliesToClass) continue;
    }
    if (!Array.isArray(adv.levels)) {
      out.push(diag("native_advancement_levels_unverified", S.UNKNOWN, ADV, root, { advancement: adv.id })); continue;
    }
    for (const l of adv.levels.filter(l => Number.isInteger(l) && l <= level)) {
      if (saved && typeOf(saved) !== typeOf(adv)) {
        out.push(diag("native_advancement_type_conflicting", S.FAIL, ADV, root, { advancement: adv.id, level: l })); continue;
      }
      if (typeOf(adv) === "ItemGrant") out.push(...grantFindings(actor,root,adv,saved));
      else out.push(...choiceFindings(actor,root,adv,saved,l));
    }
  }
  return out;
}

/** Must be called only after the native caller's OBSERVER permission check. */
export async function auditNativeEvidence(actor, { user, resolve, limit = 512 } = {}) {
  if (!actor?.testUserPermission?.(user,"OBSERVER"))
    throw new Error("Actor not visible to this user");
  if (actor.type !== "character") return report([diag("native_evidence_character_only", S.UNKNOWN, SOURCE, actor)]);
  // Bound full-document lookups and avoid duplicate resolutions. Fail closed if budget exceeded.
  const relevant = Array.from(actor.items).filter(i => TYPES.has(i.type));
  const selected = relevant.slice(0,limit), cache = new Map(), findings = [], feats = new Map();
  const cached = uuid => {
    if (!cache.has(uuid)) cache.set(uuid, Promise.resolve().then(() => resolve(uuid)));
    return cache.get(uuid);
  };
  // Small parallel batches; preserve source ordering for stable reports.
  for (let offset=0;offset<selected.length;offset+=8) {
    const batch = selected.slice(offset,offset+8);
    const results = await Promise.all(batch.map(i => resolveSource(i,cached,user)));
    for (let j=0;j<batch.length;j++) {
      const item = batch[j], { doc, diagnostic } = results[j];
      findings.push(diagnostic);
      if (!doc) continue;
      if(item.type==="spell") findings.push({...spellBookDeclaration(doc),document:item.id});
      if (ROOTS.has(item.type)) {
        try { findings.push(...advancementFindings(actor,item,doc)); }
        catch { findings.push(diag("native_advancement_evidence_unavailable", S.UNKNOWN, ADV, item)); }
      }
      if (item.type === "feat" && item.system?.type?.value === "feat") {
        const group = feats.get(doc.uuid) ?? { doc, items: [] };
        group.items.push(item); feats.set(doc.uuid,group);
      }
    }
  }
  for (const { doc, items } of feats.values()) {
    const repeatable = doc.system?.prerequisites?.repeatable;
    if (items.length > 1) findings.push(diag("native_feat_repeatability_declared",
      repeatable === false ? S.FAIL : S.UNKNOWN, FEAT, items[0],
      { observed: { count: items.length, repeatable: repeatable ?? null },
        scope: "same_exact_source_only", corrective_action: "Verify canonical aliases and conditional repeatability." }));
  }
  if (selected.length < relevant.length)
    findings.push(diag("native_evidence_limit_reached", S.UNKNOWN, SOURCE, actor,
      { observed: { checked: selected.length, total: relevant.length } }));
  // Native spellcasting registry and class-specific native progression, no MCP slot math.
  findings.push(...auditSpellClassEvidence(actor,{registry:globalThis.dnd5e?.registry?.spellLists,models:globalThis.CONFIG?.DND5E?.spellcasting,always:globalThis.CONFIG?.DND5E?.spellPreparationStates?.always?.value??2}));
  // No manifest of reviewed publisher data or full historical acquisition log is available in this stream.
  findings.push(diag("official_catalogue_and_chronology_unverified", S.UNKNOWN, SOURCE, actor,
    { corrective_action: "Agent 6 reviewed canonical source catalogue and historical acquisition evidence required." }));
  return report(findings);
}
