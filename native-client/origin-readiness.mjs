// Observation of the native model, not an importer detector or source admission.
// Native D&D5e 6.1.0: the sheet uses AdvancementManager.forNewItem when
// steps exist, otherwise onDropCreate and the ordinary document lifecycle.
// An empty advancement collection alone proves neither missing mechanics nor
// dependency on Plutonium. Do not equate exact source names or correction flags.
import {rawAdvancementShape} from "./raw-advancement-shape.mjs";
export function originAdvancementReadiness(doc) {
  const raw = rawAdvancementShape(doc?._source?.system?.advancement);
  const collection = doc?.system?.advancement;
  const entries = typeof collection?.values === "function" ? [...collection.values()] : null;
  const types = entries?.map(a => a.constructor?.typeName ?? "unknown") ?? [];
  const state = !entries ? "model_unavailable" : !entries.length ? "no_native_advancements"
    : types.every(t => ["Size", "ScaleValue"].includes(t)) ? "limited_native_advancements" : "native_advancements_present";
  return {
    uuid: doc?.uuid ?? null, type: doc?.type ?? null,
    native_model: state, native_count: entries?.length ?? null, native_types: [...new Set(types)].sort(),
    raw_count: raw.count, raw_shape:raw.shape,
    importer_dependency: "UNVERIFIED", mechanical_completeness: "UNVERIFIED",
    correction_equivalence: "UNVERIFIED",
    direct_drop: state === "no_native_advancements" ? "NOT_QUALIFIED" : "NOT_EVALUATED"
  };
}
