// Offline stand-in for the native client's generic document writes: performs them on the test's fake Foundry
// session (fs.doc), with the same request shape and result shape as native-client/documents.mjs.
import { setNativeDocumentsTransportForTests } from "../src/native-actions.mjs";
export function useSimulatedNativeDocuments() {
  setNativeDocumentsTransportForTests(async (session, r) => {
    const opt = { ...(r.parent ? { parentUuid: r.parent } : {}), ...(r.pack ? { pack: r.pack } : {}), modifiedTime: Date.now() };
    if (r.operation === "create") return { status: "created", documents: await session.doc("create", r.type, { ...opt, data: r.data, ...(r.keepId ? { keepId: true } : {}) }) };
    if (r.operation === "update") return { status: "updated", documents: await session.doc("update", r.type, { ...opt, updates: r.updates, diff: true, recursive: true }) };
    return { status: "deleted", ids: await session.doc("delete", r.type, { ...opt, ids: r.ids }) };
  });
}
