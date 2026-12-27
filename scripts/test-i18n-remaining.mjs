import assert from "node:assert/strict";
import { test } from "node:test";
import { searchText, findReferences } from "../src/corpus.mjs";
import { resolveImportEntry } from "../src/edition.mjs";
import { FoundrySession } from "../src/foundry.mjs";
import { message } from "../src/i18n.mjs";

process.env.NO_LISTEN = "1";
const { handleTool } = await import("../src/server.mjs");

const actorId = "abcdefghijklmnop";
const actor = () => ({ _id: actorId, name: "Hero <test>", type: "character", items: [], effects: [],
  system: { attributes: { hp: { value: 10, max: 20, temp: 0 } }, currency: {}, abilities: {} } });

test("corpus input errors are localized before reading world documents", async () => {
  await assert.rejects(searchText({}, { query: "x" }, { packsOf: async () => [] }), {
    message: message("Query too short (minimum 2 characters)", "Requête trop courte (2 caractères min.)")
  });
  await assert.rejects(findReferences({}, {}, { packsOf: async () => [] }), {
    message: message("Specify 'uuid'", "Préciser 'uuid'")
  });
});

test("edition-import validation localizes errors while retaining pack identifiers", async () => {
  await assert.rejects(resolveImportEntry({}, [], { pack: "world.missing" }, async () => []), {
    message: message("Unknown compendium: world.missing", "Compendium inconnu : world.missing")
  });
});

test("Foundry login without a session cookie gives a localized diagnostic", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ headers: { getSetCookie: () => [] } });
  try {
    await assert.rejects(FoundrySession.login("Gamemaster", null), {
      message: message("No session cookie (is a world active?)", "Pas de cookie de session (aucun monde actif ?)")
    });
  } finally { globalThis.fetch = originalFetch; }
});

test("unknown tool and unknown compendium responses keep their MCP content shape", async () => {
  const fs = { userId: "tester", user: { role: 4 }, worldData: async () => ({ packs: [] }),
    doc: async () => [] };
  const unknown = await handleTool(fs, { name: "not_a_tool" });
  assert.deepEqual(unknown.content.map(c => c.type), ["text"]);
  assert.equal(unknown.content[0].text, message("Unknown tool: not_a_tool", "Outil inconnu : not_a_tool"));
  const entry = await handleTool(fs, { name: "get_compendium_entry", arguments: { pack: "world.missing", id: actorId } });
  assert.equal(entry.content[0].text, message("Unknown compendium: world.missing", "Compendium inconnu : world.missing"));
});

test("native loot chat is bilingual, escapes names and respects private recipients", async t => {
  const { grantLoot } = await import("../native-client/loot.mjs");
  let chat;
  const target = { ...actor(), isOwner:true, createEmbeddedDocuments: async () => [{ id:"g", name:"Gem <rare>", type:"loot", system:{quantity:1} }] };
  const globals = { game:{ user:{isGM:true}, actors:new Map([[actorId,target]]), users:new Map([["gm",{}]]) },
    CONFIG:{ ChatMessage:{ documentClass:{ getSpeaker: () => ({}), create: async data => { chat=data; return {id:"m"}; } } } } };
  for (const [key,value] of Object.entries(globals)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>old ? Object.defineProperty(globalThis,key,old) : delete globalThis[key]);
    globalThis[key]=value;
  }
  const result = await grantLoot({ actorId, items:[{system:{quantity:1}}], currency:{}, delivery:{whisper:["gm"]},
    flavor:message("Loot","Butin"),verb:message("receives:","reçoit :") }, {fail:assert.fail});
  assert.equal(result.status,"committed");
  assert.deepEqual(chat.whisper,["gm"]);
  assert.ok(chat.content.includes("Gem &lt;rare&gt;"));
  assert.equal(chat.flavor, message("Loot", "Butin"));
  assert.ok(chat.content.includes(message("receives:", "reçoit :")));
  assert.ok(chat.content.includes("Hero &lt;test&gt;"));
  assert.ok(!chat.content.includes("<test>"));
});

