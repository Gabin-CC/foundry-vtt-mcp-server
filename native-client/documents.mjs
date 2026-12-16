// Generic document writes (create_documents, update_documents, delete_documents) through Foundry's own client API,
// as the calling user: Document.createDocuments / updateDocuments / deleteDocuments run the system's client hooks
// (dnd5e's _preCreate / _preUpdate: token defaults, hit points, conditions) that a raw socket write skips.
// The MCP keeps its own checks (write boundary, recovery snapshot) before calling this.
async function documents(request, context) {
  const cls = CONFIG[request.type]?.documentClass;
  if (!cls) context.fail(`Unknown document type: ${request.type}`);
  const parent = request.parent ? await fromUuid(request.parent) : null;
  if (request.parent && !parent) context.fail(`Unknown parent: ${request.parent}`);
  const options = { ...(parent ? { parent } : {}), ...(request.pack ? { pack: request.pack } : {}) };
  switch (request.operation) {
    case "create": {
      const made = await cls.createDocuments(request.data, { ...options, keepId: Boolean(request.keepId), renderSheet: false });
      return { status: "created", documents: made.map(d => d.toObject()) };
    }
    case "update": {
      const changed = await cls.updateDocuments(request.updates, { ...options, diff: true, recursive: true });
      return { status: "updated", documents: changed.map(d => ({ _id: d.id, name: d.name ?? undefined })) };
    }
    case "delete": {
      const removed = await cls.deleteDocuments(request.ids, options);
      return { status: "deleted", ids: removed.map(d => d.id) };
    }
    default: context.fail(`Unknown documents operation: ${request.operation}`);
  }
}
export const DOCUMENT_ACTIONS = { documents };
