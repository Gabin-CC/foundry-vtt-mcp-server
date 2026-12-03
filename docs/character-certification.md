# Character certification

A faithful reconstruction restores recorded choices and state; it is not a rules migration. A 2024 build or migration must instead select verified 2024 source UUIDs and replay legal choices. Never infer a historical choice from a coincidentally matching final value.

Machine-readable outcomes: `preview_ready`, `choices_required`, `partial_failure`, `validation_failed`, `validation_required`, `success`. Success only means the scoped checks passed. `rules_validation.full_legality_certified` is always false.

## Acceptance gate

Use a disposable Foundry v14 world matching the production system version. For each of the eight reference characters, collect source UUIDs and editions, source-level choices, feats, mastery and spell selections. Record any unknown choice as a decision; do not silently resolve it. Compare the rebuilt actor against an independently specified 2024 expected result, not only the old actor. Test multiclass progression, class-specific spell progression, resources, activities and effects. Record exact differences and reasons. A failed or incomplete audit must not pass the gate. Never copy campaign-specific state into a strict migration without explicit approval.

The production audit alone and synthetic unit tests do not constitute this acceptance gate. The existing `migration_blueprint_2024` is read-only and the strict migration application is not yet implemented.
