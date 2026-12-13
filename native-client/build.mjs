import {nativeSpellClassFacts} from "./rules-spells.mjs";
import {runtimeAdmissionReport as admitDocument,assertRuntimeSource} from "./source-policy.mjs";
// New character built like a user would in Foundry: a blank actor, then the species, the background and the class
// dropped from compendiums, dnd5e's AdvancementManager asking its choices at each step, then the class levels and
// the class spellbook. Nothing about the rules is decided here: the steps, options and checks are dnd5e's.
//
// Preview (apply=false) chains the managers on in-memory actor clones: each step starts from the previous
// manager's clone, nothing is persisted. Commit (apply=true) creates the actor and replays the same decisions
// (step keys are advancement IDs, stable between the preview and the commit).
//
// Rebuild from another character (recover = its actor ID): a step that dnd5e asks and the caller did not decide is
// answered from that character's recorded choices when they designate offered options (native-client/recovery.mjs),
// after the same checks as a decision; hp ("avg" or "max") answers hit point steps that the record does not cover.
// What the record cannot answer stays a decision. The commit replays the preview's decisions, recovered ones included.
import { AdvancementSession, installAdvancementDriver, advancementTranscript } from "./advancement-driver.mjs";
import { spellbookFor } from "./spellbook.mjs";
import { recoveryAssessment, recoverySource } from "./recovery.mjs";
import { startingEquipmentOptions, planStartingEquipment, prepareEquipmentDocuments, acquireStartingEquipment } from "./starting-equipment.mjs";
import {sourceDeclaration,sourceRefusal} from "./source-policy.mjs";
import {originAdvancementReadiness} from "./origin-readiness.mjs";

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const options = { automaticApplication: true };
const manager = () => dnd5e.applications.advancement.AdvancementManager;

async function source(uuid, type) {
  const doc = uuid && await fromUuid(uuid);
  if (!doc?.pack || doc.uuid!==uuid || doc.type !== type || !doc.testUserPermission(game.user, "OBSERVER")) throw new Error(`${type} source unavailable`);
  const declaration=sourceDeclaration(doc,uuid,game.user);
  if(declaration.blocking)throw Object.assign(new Error(declaration.code),{compliance:declaration});
  const admission=await admitDocument(doc,uuid,game.user,type);
  if(admission.blocking)throw new Error(admission.diagnostics.filter(d=>d.blocking).map(d=>d.code).join(", "));
  if (!doc.system.advancement?.size) {
    if (["race","background"].includes(type)) throw Object.assign(new Error("Native origin without qualified advancement path"),{originReadiness:originAdvancementReadiness(doc)});
    throw new Error(`${doc.name} has no native advancements; select an exact source with native advancements.`);
  }
  return doc;
}

// dnd5e links a new species to its actor in RaceData#_onCreate (system.details.race), which runs for documents
// created in the world only. A preview's in-memory clone never gets the link, and a level-up without it skips the
// species' advancements at character levels (e.g. a trait gained at level 3). Same link: on the clone's source
// for a preview, through a normal update for a committed actor (where dnd5e's own update may still be in flight).
async function linkSpecies(actor, { persisted }) {
  const race = actor.itemTypes.race[0];
  if (!race || actor.system.details?.race instanceof Item) return;
  if (persisted) await actor.update({ "system.details.race": race.id });
  else { actor.updateSource({ "system.details.race": race.id }); actor.reset(); }
}

function steps({ species, background, cls, level }) {
  const fresh = async doc => game.items.fromCompendium(await assertRuntimeSource(doc,doc.uuid,game.user,"sources",doc.type));
  const list = [];
  if (species) list.push({ stage: "species", start: async actor => manager().forNewItem(actor, await fresh(species), options) });
  if (background) list.push({ stage: "background", start: async actor => manager().forNewItem(actor, await fresh(background), options) });
  list.push({ stage: "class 1", start: async actor => { const data = await fresh(cls); data.system.levels = 1; return manager().forNewItem(actor, data, options); } });
  for (let l = 2; l <= level; l++) list.push({ stage: `class ${l}`, start: async actor => { await assertRuntimeSource(cls,cls.uuid,game.user,"sources","class"); return manager().forLevelChange(actor,
    actor.items.find(i => i.type === "class" && i.system.identifier === cls.system.identifier).id, 1, options); } });
  return list;
}

export async function runBuild({ name, sources = {}, level = 1, abilities = {}, choices = {}, apply = false, folder, recover, hp }) {
  if (typeof name !== "string" || !name.trim()) throw new Error("A character name is required");
  if (!Number.isInteger(level) || level < 1 || level > 20) throw new Error("level must be an integer from 1 to 20");
  if (Object.keys(abilities).some(k => !ABILITIES.includes(k)) || ABILITIES.some(k => !Number.isInteger(abilities[k]) || abilities[k] < 3 || abilities[k] > 18)) {
    throw new Error("abilities must give the six pre-origin base scores (3-18)");
  }
  if (!game.user.can("ACTOR_CREATE")) throw new Error("This Foundry user may not create actors");
  await installAdvancementDriver();
  const warnings = [];
  let docs;
  try{docs = { cls: await source(sources.class, "class"), level,
    species: sources.species ? await source(sources.species, "race") : null,
    background: sources.background ? await source(sources.background, "background") : null };}
  catch(error){if(error.compliance)return sourceRefusal(error.compliance);if(error.originReadiness)return {status:"invalid_decision",errors:["native_origin_path_not_qualified"],origin_readiness:[error.originReadiness]};throw error;}
  const originReadiness = [docs.species, docs.background].filter(Boolean).map(originAdvancementReadiness);
  for (const origin of originReadiness) {
    if (origin.native_model === "limited_native_advancements") warnings.push("Origin has only Size/ScaleValue advancements; other mechanics and importer dependency are unverified.");
  }
  const equipmentDocs = [docs.background, docs.cls];
  let startingEquipment = await startingEquipmentOptions(equipmentDocs);
  const equipmentChoices = Object.fromEntries(Object.entries(choices).filter(([k]) => k.startsWith("equipment:")));
  const wantsEquipment = Object.keys(equipmentChoices).length > 0;
  if (!wantsEquipment) warnings.push("Starting equipment was not requested; supply explicit equipment choices to acquire it.");
  const explicit = Object.fromEntries(Object.entries(choices).filter(([k]) => !k.startsWith("spellbook:") && !k.startsWith("equipment:")));
  const advancementChoices = { ...explicit };
  const spellChoices = Object.fromEntries(Object.entries(choices).filter(([k]) => k.startsWith("spellbook:")));
  const record = recoverySource(recover);
  const answer = record || hp ? step => recoveryAssessment(step, record, { hp }) : null;
  const recovered = [];
  const withRecovered = r => ({ ...r, origin_readiness: originReadiness, starting_equipment: startingEquipment, ...(recovered.length ? { recovered, ...(record ? { recovered_from: { id: record.id, name: record.name } } : {}) } : {}) });
  const data = { name: name.trim(), type: "character", system: { abilities: Object.fromEntries(ABILITIES.map(k => [k, { value: abilities[k] }])) },
    ...(folder ? { folder } : {}) };
  const plan = steps(docs);

  // Preview on in-memory clones.
  let actor = new Actor.implementation(data);
  const used = new Set(), stages = [], compliance=[], wizardCeilings=[], transcripts = new Map();
  const captureWizard=(actor,stage,target)=>{if(!stage.startsWith("class "))return;const cls=actor.spellcastingClasses?.wizard;if(!cls)return;try{target.push(nativeSpellClassFacts(actor,"wizard",cls,{registry:dnd5e.registry.spellLists,models:CONFIG.DND5E.spellcasting}).maxLevel);}catch{target.push(null);}};
  let equipmentPlan;
  const previewKeys = new Map();   // step keys of repeated documents, numbered across the whole build (stepKey)
  for (const step of plan) {
    const session = new AdvancementSession({ actor, decisions: advancementChoices, allowUnused: true, recover: answer, keys: previewKeys });
    const r = await session.run(async () => (await step.start(actor)).render(true));
    for (const a of r.applied ?? []) if (a.source === "recovered") {
      advancementChoices[a.key] = a.value;
      recovered.push({ stage: step.stage, key: a.key, type: a.type, item: a.item, level: a.level, value: a.value, history:a.history });
    }
    if (r.status === "decision_required" || r.status === "invalid_decision") return withRecovered({ ...r, stage: step.stage, notifications: undefined });
    if (r.status !== "preview" || !session.finalClone) return { status: r.status, stage: step.stage, error: r.error ?? null };
    for (const a of r.applied) {if(a.source==="decision")used.add(a.key);if(a.compliance)compliance.push({stage:step.stage,key:a.key,...a.compliance});}
    try { transcripts.set(step.stage, advancementTranscript(r.applied)); }
    catch { return withRecovered({status:"invalid_decision",stage:step.stage,errors:["native_preview_transcript_unsupported"]}); }
    stages.push({ stage: step.stage, steps: r.applied.length, decided: r.applied.filter(a => a.source === "decision").length });
    actor = session.finalClone;
    await linkSpecies(actor, { persisted: false });
    captureWizard(actor,step.stage,wizardCeilings);
    if (wantsEquipment && step.stage === "class 1") {
      try {
        equipmentPlan = await planStartingEquipment(equipmentDocs, actor, equipmentChoices);
        startingEquipment = { ...startingEquipment, ...equipmentPlan };
        if (equipmentPlan.status !== "planned") return withRecovered({ ...equipmentPlan, stage:"starting_equipment" });
        await prepareEquipmentDocuments(equipmentPlan); // native document and nested permission preflight, no writes
      } catch (e) { return withRecovered({status:"invalid_decision",stage:"starting_equipment",errors:[e.message]}); }
    }
  }
  const unused = Object.keys(explicit).filter(k => !used.has(k));
  if (unused.length) return { status: "invalid_decision", errors: [`Decision key(s) matching no step of this build: ${unused.join(", ")}`] };
  const book = await spellbookFor(actor, spellChoices, false, record,{initialBuild:true,wizardCeilings});
  for (const r of book.recovered ?? []) { spellChoices[r.key] = r.value; recovered.push({ stage: "spellbook", ...r }); }
  if (book.status !== "preview") return withRecovered({ ...book, stage: "spellbook" });
  const summary = {
    classes: actor.itemTypes.class.map(c => `${c.name} ${c.system.levels}`), subclass: actor.itemTypes.subclass.map(s => s.name),
    hp: actor.system.attributes.hp.max, ac: actor.system.attributes.ac.value, prof: actor.system.attributes.prof,
    abilities: Object.fromEntries(ABILITIES.map(k => [k, actor.system.abilities[k].value])),
    skills: Object.entries(actor.system.skills).filter(([, s]) => s.value > 0).map(([k]) => k),
    features: actor.itemTypes.feat.map(i => i.name)
  };
  if (!apply) return withRecovered({ status: "preview", compliance, stages, sheet: summary, spellbook: book.plan, ...(warnings.length ? { warnings } : {}) });

  // Commit: the real actor, the same decisions, through dnd5e.
  for(const doc of [docs.cls,docs.species,docs.background].filter(Boolean)) await assertRuntimeSource(await fromUuid(doc.uuid),doc.uuid,game.user,"sources",doc.type);
  if(!game.user.can("ACTOR_CREATE"))throw new Error("Actor creation permission changed");
  const created = await Actor.implementation.create(data);
  const commitKeys = new Map(), committedWizardCeilings=[];
  let commitStage="creation";
  try {
  for (const step of plan) {
    commitStage=step.stage;
    const session = new AdvancementSession({ actor: created, decisions: advancementChoices, commit: true, allowUnused: true, keys: commitKeys, expectedTranscript: transcripts.get(step.stage) });
    const r = await session.run(async () => (await step.start(created)).render(true));
    if (r.status !== "committed") {
      return { status: "error", stage: step.stage, error: `${r.status} ${r.error ?? r.errors?.join("; ") ?? ""}`.trim(),
        actor: { id: created.id, name: created.name, partial: true } };
    }
    await linkSpecies(created, { persisted: true });
    captureWizard(created,step.stage,committedWizardCeilings);
    if (wantsEquipment && step.stage === "class 1") {
      try {
        const current = await planStartingEquipment(equipmentDocs, created, equipmentChoices);
        if (current.status !== "planned" || JSON.stringify(current) !== JSON.stringify(equipmentPlan))
          throw new Error("Starting equipment decisions changed since preview");
      } catch(e) { return withRecovered({status:"error",stage:"starting_equipment",error:e.message,actor:{id:created.id,name:created.name,partial:true}}); }
    }
  }
  commitStage="spellbook";
  const committedBook = await spellbookFor(created, spellChoices, true,null,{initialBuild:true,wizardCeilings:committedWizardCeilings,expectedPlan:book.plan_fingerprint});
  if (committedBook.status !== "committed") {
    return withRecovered({ status: "error", stage: "spellbook", error: committedBook.status,
      ...(committedBook.errors ? { errors: committedBook.errors } : {}),
      actor: { id: created.id, name: created.name, partial: true } });
  }
  if (equipmentPlan) {
    commitStage="starting_equipment";
    try { startingEquipment = await acquireStartingEquipment(created, equipmentPlan); }
    catch (e) { return withRecovered({status:"error",stage:"starting_equipment",error:e.message,actor:{id:created.id,name:created.name,partial:true}}); }
  }
  return withRecovered({ status: "committed", compliance, actor: { id: created.id, name: created.name }, stages, sheet: summary, ...(warnings.length ? { warnings } : {}),
    spellbook: { created: committedBook.created, preparation: committedBook.preparation, notes: committedBook.notes } });
  } catch(error) {
    return withRecovered({status:"error",stage:commitStage,error:"Native build interrupted after actor creation; inspect Foundry before retrying.",actor:{id:created.id,name:created.name,partial:true}});
  }
}
