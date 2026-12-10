// Read-only projection of the native StartingEquipmentTemplate (dnd5e 6.1.0).
// The source model is not a native acquisition API. Never grant inventory, evaluate wealth, or infer missing entries.
export async function startingEquipmentOptions(docs, { resolve = uuid => fromUuid(uuid), user = game.user } = {}) {
  const sources = [];
  for (const doc of docs.filter(Boolean)) {
    if (!doc.testUserPermission(user, "OBSERVER")) throw new Error("Starting equipment source unavailable");
    const entries = [];
    for (const e of doc.system.startingEquipment ?? []) {
      const row = { id: e._id, group: e.group ?? null, sort: e.sort, type: e.type,
        count: e.count ?? null, requires_proficiency: !!e.requiresProficiency };
      if (e.type === "linked") {
        let linked;
        try { linked = await resolve(e.key); } catch { /* do not expose inaccessible references */ }
        if (linked?.testUserPermission(user, "OBSERVER")) {
          row.uuid = linked.uuid; row.name = linked.name;
        } else row.unavailable = true;
      } else if (e.key !== undefined) row.key = e.key;
      entries.push(row);
    }
    sources.push({ uuid: doc.uuid, name: doc.name, type: doc.type, entries, wealth_formula: doc.system.wealth || null,
      ...(entries.length || doc.system.wealth ? {} : { data_missing: true }) });
  }
  return { status: "acquisition_unavailable", sources,
    note: "Read-only native source options, not a validated equipment selection or grant. No equipment or currency was acquired by this adapter." };
}
