// Native option resolution: replaced entries and duplicate copies are resolved from data, and reported.
import test from "node:test";
import assert from "node:assert/strict";
import { preferredEntries } from "../native-client/advancement-driver.mjs";

const sub = (uuid, identifier, extra = {}) => ({ uuid, name: identifier, type: "subclass",
  system: { identifier, classIdentifier: "cleric", source: { rules: "2024" } }, ...extra });
const WORLD_LIGHT = "Compendium.world.classes-and-sous-classes.Item.37wPLT72WYbbSq87";
const FIX_LIGHT = "Compendium.correctifs-dnd5e-2024.classes-et-sous-classes.Item.37wPLT72WYbbSq87";
const SRD_LIFE = "Compendium.dnd5e.classes24.Item.phbclcLifeDomain";
const WORLD_LIFE = "Compendium.world.classes-and-sous-classes.Item.AAAAAAAAAAAAAAAA";

test("a replaced entry is superseded by the correctif that declares it", () => {
  const { kept, superseded } = preferredEntries([sub(WORLD_LIGHT, "light-domain"),
    sub(FIX_LIGHT, "light-domain", { flags: { vecna: { custom: { remplace: WORLD_LIGHT } } } })]);
  assert.deepEqual(kept.map(e => e.uuid), [FIX_LIGHT]);
  assert.equal(superseded[0].uuid, WORLD_LIGHT);
  assert.equal(superseded[0].replaced_by, FIX_LIGHT);
});

test("subclasses: the system's document wins over the world's importer-only copy; distinct documents are kept", () => {
  const { kept, superseded } = preferredEntries([sub(SRD_LIFE, "life-domain"), sub(WORLD_LIFE, "life-domain"), sub(WORLD_LIGHT, "light-domain")]);
  assert.deepEqual(kept.map(e => e.uuid).sort(), [SRD_LIFE, WORLD_LIGHT].sort());
  assert.deepEqual(superseded.map(e => [e.uuid, e.replaced_by]), [[WORLD_LIFE, SRD_LIFE]]);
});

test("feats: the world's (Plutonium) copy wins over the system's SRD copy", () => {
  const feat = (uuid) => ({ uuid, name: "Alert", type: "feat", system: { identifier: "alert", source: { rules: "2024" } } });
  const { kept } = preferredEntries([feat("Compendium.dnd5e.feats24.Item.phbftAlert000000"), feat("Compendium.world.dons.Item.BBBBBBBBBBBBBBBB")]);
  assert.deepEqual(kept.map(e => e.uuid), ["Compendium.world.dons.Item.BBBBBBBBBBBBBBBB"]);
});

test("same identifier under different rules or classes is not merged", () => {
  const a = sub(WORLD_LIFE, "life-domain");
  const b = { ...sub(SRD_LIFE, "life-domain"), system: { identifier: "life-domain", classIdentifier: "cleric", source: { rules: "2014" } } };
  assert.equal(preferredEntries([a, b]).kept.length, 2);
});
