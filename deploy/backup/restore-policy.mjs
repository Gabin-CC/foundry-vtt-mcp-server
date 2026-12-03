// Restore is safe by default: a passwordless world is not promoted.
export function createPasswordRestoreGuard(hashes) {
  const missing = [];
  return {
    missing,
    transformEntry(doc, { documentType } = {}) {
      if (documentType !== "User") return;
      if (!doc.password) {
        const previous = hashes.get(doc._id);
        if (previous?.password) Object.assign(doc, previous);
      }
      if (!doc.password) missing.push(doc.name || doc._id);
    },
    assertSafe({ allowPasswordless = false } = {}) {
      if (missing.length && !allowPasswordless)
        throw new Error(`Restore refused: ${missing.length} account(s) have no password: ${missing.join(", ")}. Restore hashes or use an isolated offline restore explicitly.`);
    }
  };
}
