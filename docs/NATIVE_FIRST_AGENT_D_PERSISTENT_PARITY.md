# D follow-up — persisted character parity

Stacked on #223 b0ec45566e49bde7ab41154c33caff6a7cd01e7a, which is intentionally frozen for A's #226. Qualification-only patch; no native source policy, transaction, worker or production changes.

The prior G3 streaming comparison checked derived maxima, declared choices, spells and equipment, but did not explicitly compare persisted ActiveEffect payloads, container links or current resource consumption. A PASS could therefore omit precisely the effects and kit relationships that the first real Fighter scenario must establish.

The streaming runner now obtains both actors' raw documents through the existing authenticated caller read. It compares all actor and embedded Item effects, actual container relationships, current Item state (including quantities, uses and activity payloads), currency, current HP, spell and actor resource state. The independent prepared-state and scenario comparison is still mandatory. Missing observations or ambiguous references block; differences fail; both comparisons must pass. Evidence remains in the existing private journal.

Only generated actor/Item identities with unambiguous exact source links, effect root IDs and effect editor/timestamp metadata are normalized. Other content is retained; unknown reference formats remain literal and can fail conservatively. No duplicate-container source matching by arbitrary order; such relationships remain blocked until an independently verified mapping exists. This is not a complete raw actor equality proof or independent rules certification. No permissions check is replaced.

Synthetic tests cover matching independently generated fixture identities, actor/Item effect differences, container relationships, resource changes and missing/ambiguous evidence. First live Fighter 1–3 remains NOT RUN pending C G1 and B G2 plus the exclusive authorized slot.
