import assert from "node:assert/strict";
import { test } from "node:test";
import { currentLocale } from "../src/i18n.mjs";
import { scrollFromSpell } from "../src/scroll.mjs";

const english = currentLocale() === "en";
const translated = (en, fr) => english ? en : fr;

test("non-spell scrolls report bilingual errors", async () => {
  const id = "abcdefghijklmnop";
  const session = { async doc(action, type, params) {
    assert.equal(action, "get"); assert.equal(type, "Item"); assert.equal(params.query._id, id);
    return [{ _id: id, name: "Sword", type: "weapon", system: {} }];
  } };
  await assert.rejects(scrollFromSpell(session, `Item.${id}`),
    e => e.message === translated(`Not a spell: Item.${id}`, `Pas un sort : Item.${id}`));
});
