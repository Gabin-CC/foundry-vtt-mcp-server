import { operationHistory } from "./rules-history.mjs";
import { choiceAdmission } from "./rules-choice.mjs";
import { report } from "./rules-compliance.mjs";
import {checkRuntimeSource,exactOwnedRef,sourceRefusal,sourceDeclaration,runtimeSpellCandidate,checkSpellDiscovery,nativeSourcePolicyMetadata} from "./source-policy.mjs";
import {registerCompletionProof} from "./native-completion-provenance.mjs";
import {prepareCompletionItemChecks} from "./completion-item-integrity.mjs";
export {captureCompletionItems,assertCompletionItems} from "./completion-item-integrity.mjs";
import {nativeValueDigest} from "./native-projection-values.mjs";
import {inspectNativeTrait,previewNativeTrait,installNativeTraitReplay} from "./trait-flow.mjs";
// Drive dnd5e's own AdvancementManager without a user interface.
// - Steps, options, validation, application and the final write are dnd5e's.
// - Options shown to the AI come from the same sources as dnd5e's screens: each flow's own context, the
//   Advancement's own methods and the CompendiumBrowser query that the flow's "browse" button opens.
// - Decisions enter through dnd5e's automatic-application channel (Advancement#apply data contract), after the
//   checks that dnd5e's screens perform (allowed options, counts, item type, prerequisites). Native `apply` does not
//   check these, and some apply methods silently clamp: an invalid decision is refused, never adjusted.
// - "dnd5e.preAdvancementManagerComplete" gives the exact native change set; returning false makes it a preview.

import { replacementOptions, beginReplacement, finishReplacement, completeReplacement } from "./advancement-replacements.mjs";

const sessions = new Set();
const stoppedManagers = new WeakSet();

// Exact source permission and native validation for both pool and dropped options.
// Repeatability is native document metadata; independent 2024 restrictions remain Agent 2's responsibility.
export async function validateNativeItemChoices(flow, selected, offered, {resolve=uuid=>fromUuid(uuid),user=game.user}={}) {
  const errors=[], seen=new Set(), allowed=new Set(offered.map(o=>o.uuid));
  const adv=flow.advancement;
  for (const uuid of selected) {
    if (!allowed.has(uuid)) {errors.push("Item is not offered by this choice");continue;}
    const item=await resolve(uuid);
    if (!item || item.uuid!==uuid || !item.testUserPermission(user,"OBSERVER")) {errors.push("Native item choice unavailable");continue;}
    if (seen.has(uuid) && !(item.type==="feat" && item.system.prerequisites?.repeatable===true)) {
      errors.push("The same non-repeatable item is chosen twice");continue;
    }
    seen.add(uuid);
    try {
      if (adv._validateItemType(item)===false) throw new Error("Native item type refused");
      const restriction=adv.configuration.restriction?.level;
      if (item.type==="spell" && ["available","availableNoCantrips"].includes(restriction)) {
        const max=flow._maxSpellSlotLevel();
        if (!Number.isFinite(max) || item.system.level>max || (restriction==="availableNoCantrips" && item.system.level===0))
          throw new Error("Native spell level not allowed");
      }
      const ok=item.system.assertPrerequisites?.(adv.actor,{level:flow.featureLevel,throwError:true});
      if (ok!==undefined && ok!==true) throw new Error("Native prerequisites not met");
    } catch(e) {errors.push(e.message);}
  }
  return errors;
}
async function readableOptions(options) {
  const result=[];
  for(const option of options) {
    let doc;
    try { doc=await fromUuid(option.uuid); } catch { continue; }
    if (!doc || sourceDeclaration(doc,option.uuid,game.user).blocking) continue;
    // The discovery policy from B applies even when a spell is offered by
    // ItemChoice/ItemGrant rather than the separate spellbook.
    if (doc.type==="spell" && (!runtimeSpellCandidate(option.uuid) ||
      (await checkSpellDiscovery(doc,option.uuid,game.user)).blocking)) continue;
    result.push({...option,identifier:doc.system?.identifier??null,source:doc.system?.source?.book??null,rules:doc._source?.system?.source?.rules,
      ...(doc.type==="feat" ? {repeatable:doc.system.prerequisites?.repeatable===true}: {})});
  }
  return result;
}
// The same identifier is a discovery hint, never a proof of source identity.
// A repeatable feat may remain selectable even when that exact source is owned.
export function annotateChoiceOwnership(option, actor) {
  const owned = Array.from(actor?.items ?? []);
  const exact = owned.some(i => exactOwnedRef(i) === option.uuid);
  const sameIdentifier = !!option.identifier && owned.some(i => i.system?.identifier === option.identifier && exactOwnedRef(i) !== option.uuid);
  if (exact) { option.already_owned_exact = true; if (option.repeatable !== true) option.owned = true; }
  if (sameIdentifier) option.matching_identifier_owned = true;
  return option;
}
let installed = false;

export async function installAdvancementDriver({ timeoutMs = 60000 } = {}) {
  if (installed) return;
  // dnd5e fills its registries (spell lists, items...) asynchronously after "ready": option lists and checks that
  // read them (e.g. spell-list restrictions) are only complete once dnd5e's own readiness promise resolves.
  // dnd5e.registry.ready resolves once, possibly before spell-list registration starts: also wait for the spell-list
  // registry's own "ready" flag (no page still loading).
  const deadline = Date.now() + timeoutMs;
  let timer;
  try {
    await Promise.race([dnd5e.registry.ready, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("dnd5e registry timed out")), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
  while (!dnd5e.registry.spellLists.ready) {
    if (Date.now() > deadline) throw new Error("dnd5e spell lists did not become ready");
    await new Promise(r => setTimeout(r, 50));
  }
  enableClientAdvancements(game.settings);
  Hooks.on("dnd5e.preAdvancementManagerRender", manager => {
    if (stoppedManagers.has(manager)) return false;
    for (const s of sessions) if (s.onPreRender(manager) === false) return false;
  });
  Hooks.on("dnd5e.preAdvancementManagerComplete", (manager, updates, toCreate, toUpdate, toDelete) => {
    if (stoppedManagers.has(manager)) return false;
    for (const s of sessions) if (s.onPreComplete(manager, { updates, toCreate, toUpdate, toDelete }) === false) return false;
  });
  Hooks.on("dnd5e.advancementManagerComplete", manager => { for (const s of sessions) s.onComplete(manager); });
  installed = true;
}

// Only this client instance consults the override. Foundry's world Setting document stays authoritative elsewhere.
export function enableClientAdvancements(settings) {
  const get = settings.get;
  settings.get = function(namespace, key, ...args) {
    if (namespace === "dnd5e" && key === "disableAdvancements") return false;
    return get.call(this, namespace, key, ...args);
  };
}

// A step's decision key: the advancement ID and level. The same document can be granted twice (a repeatable feat such
// as Skilled, from a species and from a background): its later copies get "#2", "#3"… in the order the items first
// appear, which is the same in a preview and in its commit. `keys` is that registry, shared by the sessions of a build.
export function stepKey(step, keys) {
  const base = `${step.flow.advancement.id}@${step.flow.level}`;
  if (!keys) return base;
  const items = keys.get(base) ?? [];
  const id = step.flow.item?.id ?? null;
  let index = items.indexOf(id);
  if (index < 0) { items.push(id); index = items.length - 1; keys.set(base, items); }
  return index === 0 ? base : `${base}#${index + 1}`;
}

// Compare only the actual intercepted native decision transcript. Recovered
// choices become explicit choices during build replay.
export function advancementTranscript(applied) {
  return nativeValueDigest(applied.map(({ key, type, level, source, value, native_trait }) => ({
    key, type, level, source: source === "recovered" ? "decision" : source, value,
    ...(native_trait?{native_trait}:{})
  })));
}

// A companion preflight (e.g. a class-level learning plan) is bound to the
// first native completion database boundary, not a second advancement engine.
// The original actor may change after the first native write. Retain the
// existing item verifier for subsequent boundaries and never retry a failure.
export function withFinalCloneCompanionCheck(verifyItems,verifyCompanion,clone){
 let first=true,failed=false,checking=false;
 return async()=>{
   if(failed||checking){failed=true;throw Error("Native companion verification unavailable");}
   checking=true;
   try{
     const guard=first?await verifyCompanion(clone):null;
     if(failed)throw Error("Native companion verification unavailable");
     await verifyItems();
     if(failed)throw Error("Native companion verification unavailable");
     if(first&&(typeof guard!=="function"||!guard()))throw Error("Native companion plan changed");
     first=false;
   }catch(error){failed=true;throw error;}
   finally{checking=false;}
 };
}

export class AdvancementSession {
  // allowUnused: decisions may target other steps of a chained build (checked once for the whole build).
  // recover: optional answer for a step that dnd5e asks and the caller did not decide (recorded choices of another
  // character, native-client/recovery.mjs). Checked by the same validators as a decision; refused answers leave the
  // step to the player.
  constructor({ actor, decisions = {}, commit = false, timeoutMs = 60000, allowUnused = false, recover = null, keys = new Map(), expectedTranscript = null, verifyFinalClone = null }) {
    Object.assign(this, { actor, commit, timeoutMs, allowUnused, recover, keys, expectedTranscript, verifyFinalClone });
    this.decisions = new Map(Object.entries(decisions));
    this.manager = null;
    this.allowed = new WeakSet();
    this.evaluating = new WeakSet();
    this.closed = false;
    this.applied = [];
    this.notifications = [];
    this.pendingTraits = new Set();
    let resolve; this.done = new Promise(r => { resolve = r; }); this.resolve = resolve;
  }

  claims(manager) { return this.manager ? manager === this.manager : manager.actor === this.actor; }

  onPreRender(manager) {
    if (!this.claims(manager)) return;
    this.manager ??= manager;
    if (this.failed || this.closed) return false;
    const step = manager.step;
    if (!step || step.automatic || !step.flow || this.allowed.has(step)) return;
    if (this.evaluating.has(step)) return false;
    this.evaluating.add(step);
    queueMicrotask(() => this.#evaluate(manager, step).catch(e => { this.failed=true; this.resolve({ status: "error", error: e.message }); }).finally(()=>this.evaluating.delete(step)));
    return false;   // never show a UI: evaluate the step first
  }

  async #evaluate(manager, step) {
    const flow = step.flow;
    const key = stepKey(step, this.keys);
    const hasDecision = this.decisions.has(key);
    let value, recoveryHistory, traitPreview, source = hasDecision ? "decision" : "dnd5e-automatic";
    if (hasDecision) {
      value = this.decisions.get(key);
      const description = { ...(await describeStep(step)), key };
      let errors;
      if(description.type==="Trait"&&!description.describe_error&&value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===1&&Array.isArray(value.chosen)){
        try{
          traitPreview=await previewNativeTrait(flow,value,game.system.version,{allowIncomplete:true});
          if(traitPreview.pending){
            const pending=traitPreview.pending;
            const next={...description,native_decision_prefix:[...value.chosen],native_choice_label:pending.label,
              choices:[{kind:"native_next",count:null,options:pending.keys.map(k=>({key:k,label:traitLabel(k,flow.advancement.toObject().configuration.type)}))}],
              decision:{chosen:"resubmit the whole ordered prefix with the next explicitly selected key"}};
            this.resolve({status:"decision_required",step:next,applied:this.applied});return;
          }
          errors=[];
        }catch(error){errors=[error.message];}
      } else if (description.type === "ItemChoice" && value?.replace !== undefined && value.replace !== null) {
        try {
          if (game.system.version !== "6.1.0" || !description.replacement_allowed ||
              flow.advancement.getCounts(flow.level).replacement || flow.advancement.getCounts(flow.level).current)
            throw new Error("Replacement adapter supports a fresh native ItemChoice step in dnd5e 6.1.0 only");
          if (!description.replacement_options.some(o => o.level === value.replace.level && o.uuid === value.replace.uuid))
            throw new Error("Original choice is not offered or is ambiguous");
          // Never mutate the manager clone before its native #forward captures the before-item list.
          const copy = flow.advancement.actor.clone({}, { keepId: true });
          const copyAdv = copy.items.get(flow.item.id)?.system.advancement.get(flow.advancement.id);
          if (!copyAdv || copyAdv.actor !== copy || copy === flow.advancement.actor)
            throw new Error("Native replacement preview clone unavailable");
          const copyFlow = new flow.constructor({ document: copyAdv, level: flow.level });
          try {
            await copyFlow._prepareContentContext({}, {});
            const old = await beginReplacement(copyFlow, value.replace);
            const next = { ...(await describeStep({ ...step, flow: copyFlow })), key,
              replacement: value.replace, decision: { replace: "same level and UUID", selected: "offered UUIDs", ability: "if required" } };
            if (next.describe_error) throw new Error(next.describe_error);
            if (value.selected === undefined) {
              this.resolve({ status: "decision_required", step: next, applied: this.applied });
              return;
            }
            const { replace, ...answer } = value;
            errors = await validateDecision({ ...step, flow: copyFlow }, answer, next);
            if (!errors.length) {
              await completeReplacement(copyFlow, old, answer);
              // Invoke the same two native calls only after the manager has captured #preEmbeddedItems.
              const adv = flow.advancement, original = adv.apply;
              const descriptor = Object.getOwnPropertyDescriptor(adv, "apply");
              const restore = () => descriptor ? Object.defineProperty(adv, "apply", descriptor) : delete adv.apply;
              Object.defineProperty(adv, "apply", { configurable: true, writable: true, value: async (level, data, options) => {
                restore();
                try {
                  if (level !== flow.level) throw new Error("Unexpected native replacement step");
                  await finishReplacement(flow, replace, answer, options, original.bind(adv));
                } catch (e) {
                  this.failed = true;
                  this.resolve({ status: "invalid_decision", step: next, decision: value, errors: [e.message], applied: this.applied });
                  throw new adv.constructor.ERROR(e.message);
                }
              } });
            }
          } finally { await copyFlow.close({ skipConfirmation: true }); }
        } catch (e) { errors = [e.message]; }
      } else {
        const answer = description.type === "ItemChoice" && value?.replace === null
          ? Object.fromEntries(Object.entries(value).filter(([k]) => k !== "replace")) : value;
        errors = await validateDecision(step, answer, description);
      }
      if (errors.length) {
        this.resolve({ status: "invalid_decision", step: description, decision: value, errors, applied: this.applied });
        return;
      }
    } else {
      value = step.error ? false : await flow.getAutomaticApplicationValue();
      if (value === false || value === undefined) {
        const description = { ...(await describeStep(step)), key };
        const recovered = this.recover && !step.error ? await this.recover(description) : undefined;
        if (recovered !== undefined) {
          const errors = await validateDecision(step, recovered.value, description);
          if (errors.length) description.recovery_refused = { decision: recovered.value, errors, history:recovered.history };
          else if (recovered.auto === true) { value = recovered.value; source = "recovered"; recoveryHistory=recovered.history; }
          else description.recovery_suggestion = {decision:recovered.value,history:recovered.history};
        }
        if (value === false || value === undefined) {
          this.resolve({ status: "decision_required", step: description, applied: this.applied });
          return;
        }
      }
    }
    const findings=await choiceAdmission(step,value,{type:flow.advancement.constructor.typeName},{user:game.user,resolve:fromUuid});
    if(findings.some(d=>d.blocking)){this.resolve({status:"invalid_decision",errors:findings.filter(d=>d.blocking).map(d=>d.code),compliance:report(findings),applied:this.applied});return;}
    const type=flow.advancement.constructor.typeName;
    const refs=type==="ItemChoice"||type==="ItemGrant" ? value?.selected??[] :
      type==="Subclass"||type==="AbilityScoreImprovement"&&value?.type==="feat"?[value?.uuid]:[];
    for(const uuid of refs){
      let doc;try{doc=await fromUuid(uuid);}catch{}
      const proof=await checkRuntimeSource(doc,uuid,game.user,"grants");
      if(proof.blocking){this.resolve(sourceRefusal(proof));return;}
    }
    if(this.closed||this.failed)return;
    let nativeTrait;
    if(type==="Trait"&&source!=="dnd5e-automatic"){
      try{
        nativeTrait=traitPreview??await previewNativeTrait(flow,value,game.system.version);
        if(this.closed||this.failed)return;
        let restore;
        restore=installNativeTraitReplay({manager,step,answer:value,expected:nativeTrait,version:game.system.version,
          canContinue:()=>!this.closed&&!this.failed,
          onObserved:()=>this.pendingTraits.delete(restore),
          onFailure:error=>{this.pendingTraits.delete(restore);this.failed=true;this.resolve({status:"invalid_decision",errors:[error.message],applied:this.applied});}});
        this.pendingTraits.add(restore);
      }catch(error){this.resolve({status:"invalid_decision",errors:[error.message],applied:this.applied});return;}
    }
    flow.getAutomaticApplicationValue = async () => {
      for(const uuid of refs){
        const proof=await checkRuntimeSource(await fromUuid(uuid),uuid,game.user,"grants");
        if(proof.blocking){this.failed=true;this.resolve(sourceRefusal(proof));throw new Error(proof.code);}
      }
      return value;
    };   // this flow instance only
    this.applied.push({ key, type: flow.advancement.constructor.typeName, level: flow.level,
      item: flow.item?.name, source, value, history:recoveryHistory??operationHistory(source), ...(nativeTrait?{native_trait:nativeTrait}:{}), ...(findings.length?{compliance:report(findings)}:{}) });
    this.allowed.add(step);
    manager.render(true);
  }

  onPreComplete(manager, changes) {
    if (!this.claims(manager)) return;
    if (this.closed || this.failed || (this.commit && !this.actor.canUserModify(game.user,"update"))) return false;
    if(this.pendingTraits.size){this.failed=true;this.resolve({status:"invalid_decision",errors:["Native Trait replay not observed"]});return false;}
    const used = new Set(this.applied.filter(a => a.source === "decision").map(a => a.key));
    if (!this.allowUnused && [...this.decisions.keys()].some(key => !used.has(key))) {
      this.resolve({ status: "invalid_decision", errors: ["A decision did not match a step in this advancement"] });
      return false;
    }
    // The hook cannot await. For previews, defer the answer until authenticated
    // raw checks finish. For commits, register the checks at the asynchronous
    // database boundary before any native persistent write.
    let verify;
    const clone=manager.clone;
    try {
      if(this.expectedTranscript!==null&&advancementTranscript(this.applied)!==this.expectedTranscript)
        throw Error("native_completion_decisions_changed_since_preview");
      verify=prepareCompletionItemChecks({actor:this.actor,clone,changes,
        ordinary:nativeSourcePolicyMetadata().mode==="native-declared",user:game.user,
        canContinue:()=>manager.clone===clone&&!this.closed&&!this.failed&&(!this.commit||this.actor.canUserModify(game.user,"update"))});
      // Optional internal companion validation before the FIRST persistent
      // native completion write. Later native writes retain the existing
      // completion proof; the original actor may already have changed.
      if(this.verifyFinalClone)verify=withFinalCloneCompanionCheck(verify,this.verifyFinalClone,clone);
    } catch (error) {
      this.failed=true;
      this.resolve({status:"invalid_decision",errors:[
        error.projectionReason?"native_completion_snapshot_unsupported":error.message]});
      return false;
    }
    this.changes=summarizeChanges(this.actor,changes);
    this.finalClone=manager.clone;
    if(!this.commit){
      void verify().then(()=>{if(!this.closed)this.resolve({status:"preview",changes:this.changes,applied:this.applied});},
        error=>{this.finalClone=null;this.resolve({status:"invalid_decision",errors:[error.message]});});
      return false;
    }
    try{
      if(this.completionProof)throw new Error("Duplicate native completion");
      this.completionProof=registerCompletionProof(verify);
    }catch(error){this.resolve({status:"invalid_decision",errors:[error.message]});return false;}
  }

  onComplete(manager) {
    if(!this.claims(manager))return;
    if(!this.completionProof?.verified||this.completionProof.failed){
      this.resolve({status:"error",error:"Native completion provenance boundary not observed; inspect Foundry before retrying"});
      return;
    }
    this.resolve({status:"committed",changes:this.changes,applied:this.applied});
  }

  async run(start) {
    sessions.add(this);
    const notify = ui.notifications.notify.bind(ui.notifications);
    ui.notifications.notify = (message, type, options) => { this.notifications.push({ type, message: String(message) }); return notify(message, type, options); };
    let timer;
    try {
      const started = start();
      const result = await Promise.race([this.done,
        Promise.resolve(started).then(() => new Promise(r => setTimeout(() => r(this.manager ? null : { status: "no_advancement" }), 2000))).then(r => r ?? this.done),
        new Promise(r => { timer = setTimeout(() => r({ status: "timeout" }), this.timeoutMs); })]);
      this.status = result?.status;
      if (this.status === "timeout") throw Object.assign(new Error("Native advancement timed out; inspect Foundry before retrying"),{recycle:true});
      return { ...result, notifications: this.notifications };
    } finally {
      clearTimeout(timer);
      ui.notifications.notify = notify;
      this.closed = true;
      for(const restore of this.pendingTraits)restore();
      this.pendingTraits.clear();
      this.completionProof?.release();
      if (this.manager && this.status !== "committed") stoppedManagers.add(this.manager);
      sessions.delete(this);
      // A persistent client must not keep managers (and their actor clones) open after a preview or a pending decision.
      if (this.manager && this.status !== "committed") await this.manager.close({ skipConfirmation: true }).catch(() => {});
    }
  }
}

/**
 * Run the flow's own "browse" button handler and capture the CompendiumBrowser configuration it opens
 * (locked filters, prerequisites, selection limits), answering the browser with "nothing selected".
 * Returns null when the flow has no browse button or does not open the browser in its current state.
 */
export async function captureBrowse(flow) {
  const action = flow.options?.actions?.browse;
  const handler = typeof action === "function" ? action : action?.handler;
  if (!handler) return null;
  const CB = dnd5e.applications.CompendiumBrowser;
  const own = Object.getOwnPropertyDescriptor(CB, "select");
  let captured = null;
  Object.defineProperty(CB, "select", { configurable: true, writable: true, value: async options => { captured = options; return null; } });
  try { await handler.call(flow, new PointerEvent("click"), document.createElement("button")); }
  finally { if (own) Object.defineProperty(CB, "select", own); else delete CB.select; }
  return captured;
}

/** Entries the CompendiumBrowser would list for a configuration (its own context, filters and fetch). */
export async function browserResults(options) {
  const CB = dnd5e.applications.CompendiumBrowser;
  const browser = new CB(options);
  const context = await browser._prepareContext({});
  const filters = CB.applyFilters(context.filterDefinitions, context.filters);
  if (context.filters.arbitrary?.length) filters.push(...context.filters.arbitrary);
  return CB.fetch(CONFIG[context.filters.documentClass].documentClass, { filters, types: context.filters.types,
    indexFields: new Set(["system.source", "system.identifier", "system.classIdentifier", "flags.vecna.custom.remplace"]) });
}

// Content resolution, driven by data: an entry that a correctifs document declares it replaces
// (flags.vecna.custom.remplace) is superseded; among copies of the same document (type, class, identifier, rules),
// the corrected copy wins. Then, for classes and subclasses, the system's own documents win over the world's
// (Plutonium stores those for its importer, without feature grants); for other content (feats, spells, items) the
// world's Plutonium copy wins over the system's SRD copy. Superseded entries are reported, never silently dropped.
const SOURCE_RANK = (uuid, type) => uuid.startsWith("Compendium.correctifs-dnd5e-2024.") ? 0
  : ["class", "subclass"].includes(type)
    ? (uuid.startsWith("Compendium.dnd5e.") ? 1 : uuid.startsWith("Compendium.world.") ? 3 : 2)
    : (uuid.startsWith("Compendium.world.") ? 1 : uuid.startsWith("Compendium.dnd5e.") ? 3 : 2);
// A document "grants natively" when it has advancements beyond its size and scale values: Plutonium's importer-only
// copies of species, feats or backgrounds carry at most those.
export async function grantsNatively(entry) {
  const doc = await fromUuid(entry.uuid);
  return [...(doc?.system?.advancement?.values?.() ?? [])].some(a => !["Size", "ScaleValue"].includes(a.constructor.typeName));
}

export async function preferredEntries(found, grants = grantsNatively) {
  const replacedBy = new Map(found.filter(e => e.flags?.vecna?.custom?.remplace).map(e => [e.flags.vecna.custom.remplace, e.uuid]));
  const kept = new Map(), superseded = [];
  for (const e of found) {
    if (replacedBy.has(e.uuid)) { superseded.push({ ...entry(e), replaced_by: replacedBy.get(e.uuid) }); continue; }
    const key = [e.type, e.system?.classIdentifier ?? "", e.system?.identifier || e.name, e.system?.source?.rules ?? ""].join("|");
    const previous = kept.get(key);
    if (!previous) { kept.set(key, e); continue; }
    // Among copies: the one that grants natively wins; then the source ranking.
    const [mine, theirs] = [await grants(e), await grants(previous)];
    const better = mine !== theirs ? mine : SOURCE_RANK(e.uuid, e.type) < SOURCE_RANK(previous.uuid, previous.type);
    if (better) { superseded.push({ ...entry(previous), replaced_by: e.uuid }); kept.set(key, e); }
    else superseded.push({ ...entry(e), replaced_by: previous.uuid });
  }
  return { kept: [...kept.values()], superseded };
}

// Native browser results identify actual alternatives by exact UUID. Names,
 // identifiers and unreviewed replacement flags are not equivalence proofs.
export function exactBrowserEntries(found) {
  return [...new Map(found.filter(e=>typeof e.uuid==="string" && e.uuid).map(e=>[e.uuid,e])).values()].map(entry);
}

const entry = e => ({ uuid: e.uuid, name: e.name, source: e.system?.source?.book || null,
  rules: e.system?.source?.rules || null, pack: e.uuid?.startsWith("Compendium.") ? e.uuid.split(".").slice(1, 3).join(".") : null });

// The item whose advancement granted this one (dnd5e's advancementOrigin flag), e.g. the species of a feat it grants.
function originOf(item) {
  const [id] = String(item?.getFlag?.("dnd5e", "advancementOrigin") ?? "").split(".");
  const origin = id ? item.actor?.items.get(id) : null;
  return origin ? { name: origin.name, type: origin.type, identifier: origin.identifier,
    classIdentifier: origin.system?.classIdentifier ?? undefined } : undefined;
}

/** Structured description of a pending choice, using dnd5e's own option sources. */
export async function describeStep(step) {
  const { flow } = step;
  const adv = flow.advancement;
  const type = adv.constructor.typeName;
  const config = adv.toObject().configuration;
  const d = {
    key: stepKey(step), advancement_id:adv.id, type, level: flow.level, character_level: step.level ?? null, class_level: step.class?.level ?? null,
    item: { name: flow.item?.name, type: flow.item?.type, identifier: flow.item?.identifier,
      classIdentifier: flow.item?.system?.classIdentifier ?? undefined,
      source: exactOwnedRef(flow.item) },
    origin: originOf(flow.item),
    title: adv.titleForLevel?.(flow.level) ?? adv.title, hint: adv.hint || undefined,
    error: step.error?.message
  };
  try {
    switch (type) {
      case "Trait": {
        const view=await inspectNativeTrait(flow,game.system.version);
        d.native_ui=true;
        d.native_initial_chosen=view.initial;
        d.native_prior_chosen=view.before;
        d.native_remaining_slots=view.remaining_slots;
        d.native_choice_label=view.label;
        d.choices=view.options.length?[{kind:"native_next",count:view.count,
          options:view.options.map(k=>({key:k,label:traitLabel(k,config.type)}))}]:[];
        d.mode=config.mode;
        d.decision={chosen:"ordered array of keys, each selected from the current native UI; count may change after a selection"};
        break;
      }
      case "ItemChoice": {
        const counts = adv.getCounts(flow.level);
        d.count = counts.max - counts.current;
        // The flow's own list for this level (pool entries that pass dnd5e's prerequisite and spell-level checks).
        const context = await flow._prepareContentContext({}, {});
        const sections = [...(context.sections ?? [])];
        const current = sections.find(s => s.isCurrentLevel);
        d.pool = await readableOptions((current?.items ?? []).filter(i => !i.dropped).map(i => ({ uuid: i.uuid, name: i.name })));
        d.replacement_allowed = !!context.replaceable;
        d.replacement_selected = !context.noReplacement;
        d.replacement_options = context.replaceable ? await readableOptions(replacementOptions(adv, flow.level, sections)) : [];
        d.spell_abilities = [...(adv.configuration.spell?.ability ?? [])];
        d.allow_other_compendium_items = !!config.allowDrops;
        if (config.allowDrops) {
          const browse = await captureBrowse(flow);
          const found = await readableOptions(exactBrowserEntries(browse ? await browserResults(browse) : []));
          d.compendium_limit = browse?.selection?.max ?? null;
          // The browser filters spell lists by identifier, while the advancement's own check (used when an item is
          // dropped) requires the exact document on a registered spell list: keep only what dnd5e itself accepts.
          if (config.type === "spell" && config.restriction?.list?.length) {
            const docs = await Promise.all(found.map(e => fromUuid(e.uuid)));
            d.compendium = found.filter((e, i) => adv._validateItemType(docs[i], { strict: false }));
            d.excluded = found.filter(e => !d.compendium.includes(e)).map(e => ({ ...e, reason: "not on a dnd5e spell list (dnd5e checks the exact document)" }));
          } else d.compendium = found;
        }
        // Native prerequisites determine selectability; do not hide distinct exact sources.
        for (const o of [...d.pool, ...(d.compendium ?? [])]) {
          annotateChoiceOwnership(o, adv.actor);
          // dnd5e's own prerequisite check, as at validation time: say upfront which options it would refuse.
          try {
            const doc = await fromUuid(o.uuid);
            doc?.system?.assertPrerequisites?.(adv.actor, { level: flow.featureLevel, throwError: true });
          } catch (e) { o.unavailable = e.message; }
        }
        d.restriction = { type: config.type, ...config.restriction };
        // Whether this advancement asks again at a later level (e.g. invocations): a surplus can be chosen then.
        d.more_later = Object.keys(config.choices ?? {}).some(level => Number(level) > flow.level);
        d.decision = { selected: `array of ${d.count} UUID(s) from pool or compendium`, ability: "spellcasting ability if several",
          ...(d.replacement_options.length ? { replace: "optional prior choice {level, uuid}; omit selected first to discover new options" } : {}) };
        break;
      }
      case "ItemGrant":
        d.items = await readableOptions(config.items.map(i => ({ uuid: i.uuid, name: fromUuidSync(i.uuid)?.name ?? i.uuid, optional: !!(config.optional || i.optional) })));
        if (config.items.some(i=>!(config.optional || i.optional) && !d.items.some(o=>o.uuid===i.uuid))) throw new Error("A mandatory native grant is unavailable");
        d.spell_abilities = config.spell?.ability ?? [];
        d.decision = { selected: "array of UUIDs from items (all mandatory ones)", ability: "spellcasting ability if several" };
        break;
      case "Subclass": {
        const browse = await captureBrowse(flow);
        d.options = await readableOptions(exactBrowserEntries(browse ? await browserResults(browse) : []));
        // Describe observed native types without inferring an importer dependency or equivalence.
        for (const option of d.options) {
          const doc = await fromUuid(option.uuid);
          const advancements = [...(doc?.system.advancement?.values?.() ?? [])];
          option.native_advancement_types = [...new Set(advancements.map(a=>a.constructor.typeName))].sort();
          if (!option.native_advancement_types.includes("ItemGrant")) option.warning = "No native ItemGrant observed; other mechanics and completeness unverified.";
        }
        d.decision = { uuid: "UUID of one of the options" };
        break;
      }
      case "AbilityScoreImprovement": {
        d.points = adv.configuration.points; d.cap = adv.configuration.cap ?? null;
        d.fixed = config.fixed; d.locked = config.locked; d.allow_feat = adv.allowFeat;
        d.abilities = Object.fromEntries(Object.entries(adv.actor.system.abilities).map(([k, a]) => [k,
          { value: adv.actor.system._source.abilities[k]?.value ?? a.value, max: Math.max(a.max, adv.configuration.max ?? -Infinity),
            // Same rule as AbilityScoreImprovementFlow: improvable ability that this advancement does not lock.
            can_improve: adv.canImprove(k) && !adv.configuration.locked.has(k) }]));
        if (adv.allowFeat) {
          const browse = await captureBrowse(flow);
          d.feats = await readableOptions(exactBrowserEntries(browse ? await browserResults(browse) : []));
          for (const f of d.feats) annotateChoiceOwnership(f, adv.actor);
        }
        d.decision = { type: '"asi" with assignments {ability: +n}, or "feat" with uuid' };
        break;
      }
      case "HitPoints":
        d.hit_die = adv.hitDie; d.faces = adv.hitDieValue;
        d.decision = { [flow.level]: `"avg" or an integer from 1 to ${adv.hitDieValue}` };
        break;
      case "Size":
        d.sizes = [...adv.configuration.sizes]; d.decision = { size: "one of sizes" };
        break;
      default:
        d.configuration = config;
    }
  } catch (e) { d.describe_error = e.message; }
  return d;
}

/* -------------------------------------------- */
/*  Decision checks (the checks dnd5e's screens make before calling apply)
/* -------------------------------------------- */

export async function validateDecision(step, value, d) {
  const { flow } = step;
  const adv = flow.advancement;
  const errors = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) return ["decision must be an object"];
  const fields = {
    Trait: ["chosen"], ItemChoice: ["selected", "ability"], ItemGrant: ["selected", "ability"],
    Subclass: ["uuid"], AbilityScoreImprovement: value.type === "feat" ? ["type", "uuid"] : ["type", "assignments"],
    HitPoints: [String(flow.level)], Size: ["size"]
  };
  if (!Object.hasOwn(fields, d.type)) return ["This advancement type does not accept a headless decision"];
  if (Object.keys(value).some(key => !fields[d.type].includes(key))) return ["Unexpected field in decision"];
  if (d.describe_error) return [`options unavailable: ${d.describe_error}`];
  switch (d.type) {
    case "Trait": {
      try { await previewNativeTrait(flow,value,game.system.version); }
      catch(error){errors.push(error.message);}
      break;
    }
    case "ItemChoice": {
      const selected = value.selected ?? [];
      if (!Array.isArray(selected)) return ["selected must be an array of UUIDs"];
      if (selected.length > d.count) errors.push(`${selected.length} items chosen, ${d.count} allowed`);
      if (selected.length < d.count) errors.push(`${d.count - selected.length} choice(s) missing`);
      errors.push(...await validateNativeItemChoices(flow,selected,[...d.pool,...(d.compendium??[])]));
      const pool = new Set(d.pool.map(p => p.uuid));
      const compendium = new Set((d.compendium ?? []).map(p => p.uuid));
      for (const uuid of selected) {
        if (!pool.has(uuid) && !compendium.has(uuid)) { errors.push(`${uuid} is not offered by this choice`); continue; }
        // Same checks as ItemChoiceFlow#_onDrop for an item that is not in the pool.
        const item = await fromUuid(uuid);
        try {
          const evidence=await checkRuntimeSource(item,uuid,game.user,"grants");
          if(evidence.blocking)throw new Error(evidence.code);
          adv._validateItemType(item);
          item.system.assertPrerequisites?.(adv.actor, { level: flow.featureLevel, throwError: true });
        } catch (e) { errors.push(`${item?.name ?? uuid}: ${e.message}`); }
      }
      if (d.spell_abilities.length > 1 && !value.ability) errors.push("spellcasting ability required");
      if (value.ability !== undefined && !d.spell_abilities.includes(value.ability)) errors.push(`ability must be one of ${d.spell_abilities.join(", ")}`);
      break;
    }
    case "ItemGrant": {
      const selected = value.selected ?? [];
      if (!Array.isArray(selected)) return ["selected must be an array of UUIDs"];
      const items = new Map(d.items.map(i => [i.uuid, i]));
      if (new Set(selected).size !== selected.length) errors.push("the same item is chosen twice");
      for (const uuid of selected) {
        if (!items.has(uuid)) {errors.push(`${uuid} is not granted by this advancement`);continue;}
        let item;try{item=await fromUuid(uuid);}catch{}
        const evidence=await checkRuntimeSource(item,uuid,game.user,"grants");
        if(evidence.blocking)errors.push(evidence.code);
      }
      for (const i of d.items) if (!i.optional && !selected.includes(i.uuid)) errors.push(`${i.name} is mandatory`);
      if ((d.spell_abilities.length > 1 || value.ability !== undefined) && !d.spell_abilities.includes(value.ability)) errors.push(`ability must be one of ${d.spell_abilities.join(", ")}`);
      break;
    }
    case "Subclass": {
      if (!d.options.some(o => o.uuid === value.uuid)) {errors.push(`${value.uuid} is not a subclass offered for ${d.item.name}`);break;}
      let item;try{item=await fromUuid(value.uuid);}catch{}
      const evidence=await checkRuntimeSource(item,value.uuid,game.user,"grants");
      if(evidence.blocking||item?.type!=="subclass")errors.push(evidence.blocking?evidence.code:"subclass_source_type_mismatch");
      break;
    }
    case "AbilityScoreImprovement": {
      if (value.type === "feat") {
        if (!d.allow_feat) { errors.push("a feat is not allowed here"); break; }
        if (!d.feats.some(f => f.uuid === value.uuid)) { errors.push(`${value.uuid} is not an offered feat`); break; }
        const item = await fromUuid(value.uuid);
        const evidence=await checkRuntimeSource(item,value.uuid,game.user,"grants");
        if(evidence.blocking||item?.type!=="feat"){errors.push(evidence.blocking?evidence.code:"feat_source_type_mismatch");break;}
        const ok = item.system.assertPrerequisites?.(adv.actor, { showMessage: false });
        if (ok !== undefined && ok !== true) errors.push(`${item.name}: prerequisites not met`);
      } else if (value.type === "asi") {
        const a = value.assignments ?? {};
        let total = 0;
        for (const [k, n] of Object.entries(a)) {
          const ab = Object.hasOwn(d.abilities, k) && d.abilities[k];
          if (!ab) { errors.push(`unknown ability ${k}`); continue; }
          if (!Number.isInteger(n) || n < 1) { errors.push(`${k}: increase must be a positive integer`); continue; }
          if (!ab.can_improve) errors.push(`${k} cannot be improved`);
          if (d.cap && n > d.cap) errors.push(`${k}: at most +${d.cap}`);
          if (ab.value + n > ab.max) errors.push(`${k}: ${ab.value}+${n} exceeds ${ab.max}`);
          total += n;
        }
        const headroom = Object.values(d.abilities).reduce((t, ab) => t + (ab.can_improve ? Math.max(0, Math.min(d.cap ?? Infinity, ab.max - ab.value)) : 0), 0);
        if (total > d.points) errors.push(`${total} point(s) assigned, ${d.points} available`);
        else if (total < Math.min(d.points, headroom)) errors.push(`${total} point(s) assigned, ${d.points} required`);
      } else errors.push('type must be "asi" or "feat"');
      break;
    }
    case "HitPoints": {
      const v = value[flow.level];
      if (!(v === "avg" || (Number.isInteger(v) && v >= 1 && v <= d.faces))) errors.push(`hit points for level ${flow.level} must be "avg" or 1-${d.faces}`);
      break;
    }
    case "Size":
      if (!d.sizes.includes(value.size)) errors.push(`size must be one of ${d.sizes.join(", ")}`);
      break;
  }
  return errors;
}

function traitLabel(key, type) {
  try { return dnd5e.documents.Trait.keyLabel(key, { type }) ?? key; } catch { return key; }
}

function summarizeChanges(actor, { updates, toCreate, toUpdate, toDelete }) {
  const pick = (o, p) => foundry.utils.getProperty(o, p);
  const before = actor.toObject();
  const fields = ["system.attributes.hp.value", "system.attributes.hp.max", "system.details.level",
    "system.traits.size", "system.traits.weaponProf.value", "system.traits.weaponProf.mastery.value",
    "system.traits.armorProf.value", "system.traits.languages.value"];
  const abilities = Object.fromEntries(Object.keys(updates.system?.abilities ?? {}).map(k => [k,
    { value: [pick(before, `system.abilities.${k}.value`), pick(updates, `system.abilities.${k}.value`)],
      proficient: [pick(before, `system.abilities.${k}.proficient`), pick(updates, `system.abilities.${k}.proficient`)] }])
    .filter(([, v]) => v.value[0] !== v.value[1] || v.proficient[0] !== v.proficient[1]));
  const skills = Object.entries(updates.system?.skills ?? {})
    .filter(([k, s]) => (s.value ?? 0) !== (pick(before, `system.skills.${k}.value`) ?? 0)).map(([k, s]) => `${k}=${s.value}`);
  return {
    actor: Object.fromEntries(fields.map(f => [f, [pick(before, f), pick(updates, f)]]).filter(([, [a, b]]) => JSON.stringify(a) !== JSON.stringify(b))),
    abilities, skills,
    create: toCreate.map(i => ({ name: i.name, type: i.type, source: i._stats?.compendiumSource ?? i.flags?.dnd5e?.sourceId ?? null,
      origin: i.flags?.dnd5e?.advancementOrigin ?? null })),
    update: toUpdate.length, delete: toDelete
  };
}
