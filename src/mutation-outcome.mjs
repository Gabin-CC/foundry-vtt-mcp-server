// A transport acknowledgement is not proof of complete native execution.
// This classification only controls reconciliation; it does not certify success,
// predict mechanics, or establish that a database call actually wrote.
export function mutationNeedsReconciliation(result) {
  return result?.outcome === "uncertain" || result?.outcome === "partial" ||
    result?.status === "error" || result?.status === "partial" || result?.status === "observed_unqualified" ||
    Boolean(result?.actor?.partial) || Boolean(result?.acteur_partiel) || Boolean(result?.erreur) ||
    result?.native_completion?.requires_reconciliation === true ||
    result?.completion?.requires_reconciliation === true ||
    (Array.isArray(result?.applied) && result.applied.some(row => Boolean(row?.error)));
}
