# G3 receipt compatibility (Agent D)

Base: exact combined C/E candidate #233 11f438560c3e9c0486fb5b85242b65bcbbafb432. This is a dependent patch, not release approval. The previous public receipt had only id/status, and the terminal journal did not retain the boot label. Accepting any acknowledged receipt on a read would silently accept an unrelated mutation.

The producer now adds scope: "native_boot" only if exactly one transport was attempted and dispatched and its server-supplied label was native:boot. A different pre-send attempt (including a refused identity) invalidates boot-only scope. Tool-supplied receipt metadata without a server intent is refused. The scope is also retained in the terminal operation journal. Mixed and repeated transports never carry the boot-only scope. Existing pending/quarantine/cleanup/identity semantics are unchanged. Mutation acknowledgement remains separate; the runner refuses a boot-only receipt as a semantic commit.

The streaming runner binds a distinct explicit operation_id for every public read/preview, journals it before dispatch, and checks exact receipt identity, status, scope and permitted tool/preview. Uncertain, malformed, unrelated or unexpected receipts stop qualification. Ordinary warm reads may have no receipt. Parent-only give_loot preview is still insufficient. Historical fallback catches only local provenance/projection errors, never public-call/transport failures.

The boot marker is **not zero-write evidence**. G1 external independent observer, actual attempted+committed write observations and authorization are still required. Existing preview observer and raw-state comparisons remain mandatory. No live run or privilege changes.

E/A must review the additive receipt contract and F must consume the same scope distinction. Synthetic tests only until the approved exclusive C slot.
