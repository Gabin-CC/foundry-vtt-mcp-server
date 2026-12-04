# Character certification

A faithful reconstruction restores recorded choices and state; it is not a rules migration. A 2024 build or migration must instead select verified 2024 source UUIDs and replay legal choices. Never infer a historical choice from a coincidentally matching final value.

Machine-readable outcomes: `preview_ready`, `choices_required`, `partial_failure`, `validation_failed`, `validation_required`, `success`. Success only means the scoped checks passed. `rules_validation.full_legality_certified` is always false.

## Acceptance gate

Use a disposable Foundry v14 world matching the production system version. For each of the eight reference characters, collect source UUIDs and editions, source-level choices, feats, mastery and spell selections. Record any unknown choice as a decision; do not silently resolve it. Compare the rebuilt actor against an independently specified 2024 expected result, not only the old actor. Test multiclass progression, class-specific spell progression, resources, activities and effects. Record exact differences and reasons. A failed or incomplete audit must not pass the gate. Never copy campaign-specific state into a strict migration without explicit approval.

The production audit alone and synthetic unit tests do not constitute this acceptance gate. The existing `migration_blueprint_2024` is read-only and the strict migration application is not yet implemented.


## Reproducible eight-character review and replay (P1)

The private recipe runner never treats the existing AI v2 sheets as the
independent rules expectation. It can inventory originals and candidates in
read-only mode and reconstruct separately named targets from explicit recipes
on an isolated Foundry v14 world using the focused profile. Equipment additions use the exact-source give_loot workflow. It checks every stage's preview, source UUIDs,
class acquisition order, expected class levels, equipment reconciliation,
completion and the final scoped audit. It refuses to modify the original.
The socket guard permits only one newly created target and its embedded items
or effects per recipe. Partial targets are retained and stop the batch.

**Do not store recipes or output in the public repository.** Use a private
directory with mode 0700, environment-based credentials, and new report files
(mode 0600). First run:

```bash
node scripts/certify-characters.mjs inventory /private/manifest.json /private/inventory.json
```

Set the exact read-only world ID/title, FOUNDRY_URL and FOUNDRY_AUTH as in the
read-only integration harness. Manifest version 1 has a characters array of
exactly eight entries, each with source_id and optional candidate_id. The
inventory contains normalized mechanics, not independent expected values.

A reviewer must independently specify the expected facts for every domain
listed in DOMAINS in src/character-certification.mjs. Record source/page/reason
for every domain and approved changes in decisions. Do not copy the candidate
inventory wholesale into expected or invent missing player choices. A human
review is still needed for actual semantics, character history, custom content
and activity/effect references that depend on generated embedded IDs.

For each character, add:
- name beginning with [MCP TEST]; build (class_source, species_source,
  background_source, level for first contiguous class segment, six pre-origin
  abilities, choices, hp and spells=none|selected).
- levels: chronological additional single-level multiclass steps, each with
  class_source, level, choices, hp and spells=none|selected; [] for one class.
- equipment: explicit exact 2024 UUID, quantity, equipped for each addition or
  matching starting item; completion_choices; decisions with reason/approved_by.
- expected: all 11 normalized domains; review: reviewer, independent=true,
  evidence per domain containing source/page/reason.

On a **disposable offline copy**, change world ID/title to the explicit
test identity ([MCP TEST] prefix) and configure the write guard described
in integration-foundry-v14.md. Then:

```bash
node scripts/certify-characters.mjs replay /private/manifest.json /private/replay-report.json
```

The replay creates a separate private recovery-snapshot directory next to the new report; its path is recorded in the report. No automatic copying of old spells, feats, bonuses, actor effects or
resources. The runner is deliberately conservative: unsupported reconciliation
and missing sources/choices block a pass. A pass requires all eight reviewed
expected results and zero scoped audit findings. Even then the report is a
reviewed recipe match, not a universal proof of all D&D rules.


### Chronological migration planning

`migration_blueprint_2024` returns `plan_chronologique`. For multiclass characters it reports a proposed order and the recorded first-class evidence but does not choose an interleaving. Supply `class_order` (one identifier per character level, preserving totals), optionally `source_choices` (exact 2024 roots by original embedded ID), explicit pre-origin `abilities` and `target_name`. The output is a read-only sequence of `build_actor` level 1 and one-level `progress_actor` previews using `choices_from`. Resolve new embedded class IDs on the new actor, not the original. Unknown HP modes, choices and spell progression remain explicit. A selected order is a reconstruction decision, not a recovered historical timeline. The certification runner also accepts initial contiguous one-level steps.
