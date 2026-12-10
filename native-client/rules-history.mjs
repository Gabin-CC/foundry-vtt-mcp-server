// Shared output contract for #181 and independent audit. A plausible recovered choice is not
// evidence of its historical acquisition. In particular recovered HP mode is not old history.
import { STATUS as S } from "./rules-compliance.mjs";
export function operationHistory(source) {
  if(source==="decision") return {provenance:"USER_SELECTED",scope:"current_operation",historical_fidelity:"UNPROVEN"};
  if(source==="recovered") return {provenance:"INFERRED",scope:"historical_candidate",historical_fidelity:"UNPROVEN"};
  if(source==="dnd5e-automatic") return {provenance:"DETERMINISTIC",scope:"native_automatic_current_operation",historical_fidelity:"UNPROVEN"};
  return {provenance:"MISSING",scope:"history",historical_fidelity:"UNPROVEN"};
}
// Only exact canonical source + advancement ID/level + consistent recorded value qualifies.
export function historicalEvidence({exactSource,exactAdvancement,exactLevel,values,verifiedValue}={}) {
  if(!Array.isArray(values)||!values.length) return {provenance:"MISSING",status:S.UNKNOWN};
  if(new Set(values.map(v=>JSON.stringify(v))).size>1) return {provenance:"CONFLICTING",status:S.UNKNOWN};
  if(exactSource===true&&exactAdvancement===true&&exactLevel===true&&verifiedValue===true)
    return {provenance:"RECORDED",status:S.OK,scope:"listed_choice_only"};
  return {provenance:"INFERRED",status:S.UNKNOWN};
}
