import assert from "node:assert/strict";
import { test } from "node:test";
import { message } from "../src/i18n.mjs";
import { setSafePath } from "../src/security.mjs";
import { withEffects } from "../src/dnd5e.mjs";
import {
  decodeUploadBase64, downloadPublicFile, isPublicAddress,
  validateUploadContent, validateUploadDestination
} from "../src/upload.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4//8/AwAI/AL+HBZLAAAAAElFTkSuQmCC", "base64");

test("safe document paths write ordinary fields without traversing inherited properties", () => {
  const target = { system: { abilities: { str: { value: 10 } } } };
  setSafePath(target, "system.abilities.str.value", 14);
  assert.equal(target.system.abilities.str.value, 14);
  setSafePath(target, "system.toString.note", "local");
  assert.equal(target.system.toString.note, "local");
  assert.equal(Object.prototype.toString.call({}), "[object Object]");
});

test("safe document paths reject prototype pollution at any depth", () => {
  for (const path of [
    "__proto__.auditMarker", "system.__proto__.auditMarker",
    "system.constructor.prototype.auditMarker", "system.prototype.auditMarker",
    "system..hp.value", "system."
  ]) {
    assert.throws(() => setSafePath({ system: {} }, path, "polluted"),
      error => error.message === message(`Unsafe document path: ${path}`, `Chemin de document dangereux : ${path}`));
  }
  assert.equal(({}).auditMarker, undefined);
});

test("untrusted Foundry effects can no longer modify Object.prototype", () => {
  const actor = { system: {}, items: [], effects: [{ changes: [{
    key: "system.__proto__.auditMarker", value: "polluted", mode: 5
  }] }] };
  assert.throws(() => withEffects(actor),
    error => error.message.includes(message("Unsafe document path", "Chemin de document dangereux")));
  assert.equal(({}).auditMarker, undefined);
});

test("ordinary active effects still update the copied actor", () => {
  const actor = {
    system: { abilities: { str: { value: 10 } } }, items: [],
    effects: [{ changes: [{ key: "system.abilities.str.value", value: 14, mode: 5 }] }]
  };
  const updated = withEffects(actor);
  assert.equal(updated.system.abilities.str.value, 14);
  assert.equal(actor.system.abilities.str.value, 10);
});

test("upload destinations reject directory traversal, active SVG and unknown formats", () => {
  assert.deepEqual(validateUploadDestination("portrait.png"), {
    filename: "portrait.png", folder: "images/uploads", mime: "image/png"
  });
  assert.equal(validateUploadDestination("Cœur du dragon.webp", "maps/Acte 1").folder, "maps/Acte 1");
  for (const filename of ["../secret.png", "../../secret.png", "nested/file.png", "evil.svg", ".hidden.png", "evil.png.exe", "bad\\name.png"]) {
    assert.throws(() => validateUploadDestination(filename),
      new RegExp(message("Unsafe upload filename|Unsupported upload format",
        "Nom de fichier téléversé dangereux|Format de téléversement non pris en charge")));
  }
  for (const folder of ["../data", "/tmp", "images/../../secrets", "C:\\secret", "folder/%2e%2e", "images//upload"]) {
    assert.throws(() => validateUploadDestination("file.png", folder),
      new RegExp(message("Unsafe upload folder", "Dossier de téléversement dangereux")));
  }
});

test("upload file content must match extension and enforce a size limit", () => {
  assert.doesNotThrow(() => validateUploadContent(PNG, "portrait.png"));
  assert.throws(() => validateUploadContent(Buffer.from("<script>"), "portrait.png"),
    new RegExp(message("do not match", "ne correspond pas")));
  assert.throws(() => validateUploadContent(Buffer.alloc(20 * 1024 * 1024 + 1), "portrait.png"), /20 MiB/);
  assert.throws(() => validateUploadContent(Buffer.alloc(0), "portrait.png"),
    new RegExp(message("between 1 byte", "entre 1 octet")));
});

test("base64 input rejects malformed and oversized data before decoding", () => {
  assert.deepEqual(decodeUploadBase64(PNG.toString("base64")), PNG);
  assert.deepEqual(decodeUploadBase64(`data:image/png;base64,${PNG.toString("base64")}`), PNG);
  assert.throws(() => decodeUploadBase64("not@@base64"),
    new RegExp(message("Invalid base64", "Données base64 invalides")));
  assert.throws(() => decodeUploadBase64("data:text/html,<script>"),
    new RegExp(message("Only base64", "Seules les URL de données base64")));
  assert.throws(() => decodeUploadBase64("A".repeat(28 * 1024 * 1024 + 1)),
    new RegExp(message("too large", "trop volumineux"), "i"));
});

test("remote downloads are opt-in and cannot target local or private addresses", async () => {
  await assert.rejects(downloadPublicFile("https://example.com/a.png", { allowedOrigins: [] }),
    new RegExp(message("disabled", "désactivé")));
  await assert.rejects(downloadPublicFile("http://example.com/a.png", { allowedOrigins: ["http://example.com"] }), /HTTPS/);
  await assert.rejects(downloadPublicFile("https://127.0.0.1/a.png", { allowedOrigins: ["https://127.0.0.1"] }),
    new RegExp(message("private or reserved", "privées ou réservées")));
  await assert.rejects(downloadPublicFile("https://[::1]/a.png", { allowedOrigins: ["https://[::1]"] }),
    new RegExp(message("private or reserved", "privées ou réservées")));
  await assert.rejects(downloadPublicFile("https://example.com/a.png", { allowedOrigins: ["https://assets.example.com"] }),
    new RegExp(message("not allowed", "non autorisée")));
  for (const ip of ["127.0.0.1", "10.10.0.1", "172.17.0.1", "192.168.1.5", "169.254.169.254", "::1", "::ffff:7f00:1", "fc00::1", "fe80::1", "64:ff9b::a00:1", "2001:db8::1"]) {
    assert.equal(isPublicAddress(ip), false, `${ip} should be blocked`);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888"]) {
    assert.equal(isPublicAddress(ip), true, `${ip} should be allowed`);
  }
});

test("the upload_file tool checks data before calling Foundry", async () => {
  process.env.NO_LISTEN = "1";
  const { handleTool } = await import("../src/server.mjs");
  const uploads = [];
  const session = {
    userId: "test-user", user: { name: "Tester", role: 1 },
    async doc() { return []; },
    async upload(...args) { uploads.push(args); return "images/uploads/portrait.png"; }
  };
  const valid = await handleTool(session, {
    name: "upload_file", arguments: { filename: "portrait.png", base64: PNG.toString("base64") }
  });
  assert.equal(valid.isError, undefined);
  assert.equal(JSON.parse(valid.content[0].text).chemin, "images/uploads/portrait.png");
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0][3], "image/png");

  const invalid = await handleTool(session, {
    name: "upload_file", arguments: { filename: "../../evil.png", base64: PNG.toString("base64") }
  });
  assert.equal(invalid.isError, true);
  assert.equal(uploads.length, 1);
});

test("restoration refuses to promote a passwordless user by default", async () => {
  const { createPasswordRestoreGuard } = await import("../deploy/backup/restore-policy.mjs");
  const guard = createPasswordRestoreGuard(new Map([["known", { password: "hash", passwordSalt: "salt" }]]));
  const known = { _id: "known", name: "Known" };
  guard.transformEntry(known, { documentType: "User" });
  assert.equal(known.password, "hash");
  guard.transformEntry({ _id: "item", name: "Not a user" }, { documentType: "Item" });
  guard.assertSafe();
  guard.transformEntry({ _id: "new", name: "Missing" }, { documentType: "User" });
  assert.throws(() => guard.assertSafe(), /Restore refused/);
  assert.doesNotThrow(() => guard.assertSafe({ allowPasswordless: true }));
});

test("player user and settings reads expose only explicitly public fields", async () => {
  const { viewWorldDoc } = await import("../src/access.mjs");
  const player = { _id: "p", role: 1 };
  const doc = { _id: "g", name: "GM", role: 4, character: "a", password: "synthetic",
    passwordSalt: "synthetic", flags: { private: "synthetic" }, permissions: { secret: true } };
  assert.deepEqual(viewWorldDoc("User", doc, player), { _id: "g", name: "GM", role: 4, character: "a" });
  assert.equal(viewWorldDoc("User", doc, { role: 4 }), doc);
  assert.equal(viewWorldDoc("Setting", { key: "module.private", value: "secret" }, player), null);
  assert.deepEqual(viewWorldDoc("Setting", { _id: "s", key: "dnd5e.metricLengthUnits", value: "true",
    flags: { private: "secret" } }, player), { _id: "s", key: "dnd5e.metricLengthUnits", value: "true" });
  assert.equal(viewWorldDoc("Setting", { key: "dnd5e.metricLengthUnits", value: '"secret"' }, player), null);
});
test("embedded reads cannot bypass hidden scene children or missing parent paths", async () => {
  const { restrictedSession } = await import("../src/access.mjs");
  const scene = { _id: "scene", active: true, tokens: [
    { _id: "visible", effects: [{ _id: "safe", name: "visible effect" }] },
    { _id: "hidden", hidden: true, effects: [{ _id: "secret", name: "secret effect" }] }
  ], lights: [{ _id: "dark", hidden: true }] };
  const actor = { _id: "actor", ownership: { p: 2 }, items: [
    { _id: "item", effects: [{ _id: "effect", name: "safe" }] }
  ] };
  const raw = { userId: "p", user: { role: 1 }, async worldData() { return { packs: [] }; },
    async doc(action, type, opts) {
      if (type === "Scene") return [scene];
      if (type === "Actor") return [actor];
      if (type === "JournalEntry") return [];
      if (type === "Token") return scene.tokens;
      if (type === "AmbientLight") return scene.lights;
      if (type === "ActiveEffect") return [{ _id: "secret" }, { _id: "safe", name: "different raw" }, { _id: "effect" }];
      return [];
    }};
  const fs = restrictedSession(raw);
  assert.deepEqual((await fs.doc("get", "Token", { parentUuid: "Scene.scene" })).map(d => d._id), ["visible"]);
  assert.deepEqual(await fs.doc("get", "AmbientLight", { parentUuid: "Scene.scene" }), []);
  assert.deepEqual(await fs.doc("get", "ActiveEffect", { parentUuid: "Scene.scene.Token.hidden" }), []);
  assert.deepEqual(await fs.doc("get", "ActiveEffect", { parentUuid: "Actor.actor.Item.unknown" }), []);
  assert.deepEqual(await fs.doc("get", "ActiveEffect", { parentUuid: "Actor.actor.Item.item" }), [{ _id: "effect", name: "safe" }]);
  assert.deepEqual(await fs.doc("get", "ActiveEffect", { parentUuid: "Scene.scene.Token.visible" }), [{ _id: "safe", name: "visible effect" }]);
});
test("compendium reads cannot claim another pack or unrelated root type", async () => {
  const { restrictedSession } = await import("../src/access.mjs");
  const fs = restrictedSession({ userId: "p", user: { role: 1 },
    async worldData() { return { packs: [{ id: "public.items", type: "Item" }] }; },
    async doc() { return [{ _id: "secret" }]; } });
  assert.deepEqual(await fs.doc("get", "User", { pack: "public.items" }), []);
  assert.deepEqual(await fs.doc("get", "ActiveEffect", { pack: "public.items", parentUuid: "Compendium.private.items.Item.root" }), []);
  assert.deepEqual(await fs.doc("get", "ActiveEffect", { pack: "public.items", parentUuid: "Actor.root" }), []);
});
test("blind messages and object-shaped whisper recipients remain private", async () => {
  const { viewWorldDoc } = await import("../src/access.mjs");
  const player = { _id: "p", role: 1 };
  assert.equal(viewWorldDoc("ChatMessage", { blind: true, whisper: [], author: "p" }, player), null);
  assert.equal(viewWorldDoc("ChatMessage", { blind: true, whisper: ["gm"], author: { _id: "p" } }, player), null);
  const own = { whisper: [{ id: "p" }], author: "gm" };
  assert.equal(viewWorldDoc("ChatMessage", own, player), own);
});
test("players cannot retrieve cached world content after ownership may have changed", async () => {
  process.env.NO_LISTEN = "1";
  const { render } = await import("../src/paging.mjs");
  const { handleTool } = await import("../src/server.mjs");
  const account = { userId: "p", user: { role: 1 }, world: { id: "test" }, async doc() { return []; } };
  const owner = JSON.stringify(["test", "p", 1, "default"]);
  const cursor = JSON.parse(render(Array.from({ length: 250 }, () => "fixture".repeat(100)), owner)).curseur_suivant;
  assert.ok(cursor);
  const reply = await handleTool(account, { name: "next_page", arguments: { cursor } });
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, /list_documents/);
});

test("canonical document reader infers pack type and preserves raw and translated reads", async () => {
  const {readDocument}=await import("../src/document-read.mjs");
  const pack="fixture.canonical-read";
  const doc={_id:"entry",name:"Original",type:"spell",system:{description:{value:"Original text"}}};
  const calls=[];
  const session={async worldData(){return {packs:[{id:pack,type:"Item"}]};},
    async doc(action,type,opts){calls.push([action,type,opts]);return [doc,{...doc,_id:"other"}];}};
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{
    assert.ok(String(url).includes(pack));
    return {ok:true,json:async()=>({entries:{entry:{name:"Traduit",description:"Texte traduit"}}})};
  };
  try {
    assert.equal(await readDocument(session,{pack,id:"entry",path:"name"}),"Original");
    assert.equal(await readDocument(session,{pack,id:"entry",translate:true,path:"name"}),"Traduit");
    assert.equal(await readDocument(session,{pack,id:"entry",translate:true,path:"system.description.value"}),"Texte traduit");
    assert.equal(doc.name,"Original");
    assert.ok(calls.every(([action,type,opts])=>action==="get"&&type==="Item"&&opts.pack===pack&&opts.query._id==="entry"));
    await assert.rejects(readDocument(session,{pack,id:"entry",type:"Actor",translate:true}),/does not match/);
    await assert.rejects(readDocument(session,{id:"entry",translate:true,type:"Item"}),/root compendium/);
    await assert.rejects(readDocument(session,{id:"entry"}),/type required/);
    await assert.rejects(readDocument(session,{pack,id:"entry",translate:"false"}),/boolean/);
  } finally {globalThis.fetch=originalFetch;}
});

test("canonical translated reads honor changing player pack rights and never translate limited stubs", async () => {
  const {readDocument}=await import("../src/document-read.mjs");
  const {restrictedSession}=await import("../src/access.mjs");
  const pack="fixture.restricted-read";
  let ownership="LIMITED", translationCalls=0;
  const raw={userId:"p",user:{role:1},async worldData(){return {packs:[{id:pack,type:"Item",ownership:{PLAYER:ownership}}]};},
    async doc(){return [{_id:"entry",name:"Visible title",type:"spell",system:{description:{value:"Private content"}}}];}};
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async()=>{translationCalls++;return {ok:true,json:async()=>({entries:{entry:{name:"Translated",description:"Private translation"}}})};};
  try {
    const read=args=>readDocument(restrictedSession(raw),{pack,id:"entry",translate:true,...args});
    const limited=await read({});
    assert.equal(limited.name,"Visible title");
    assert.equal(limited.system,undefined);
    assert.equal(translationCalls,0);
    await assert.rejects(read({path:"system.description.value"}),/Permission denied|Accès refusé/);
    ownership="NONE";
    const denied=await read({});
    assert.equal(typeof denied,"string");
    assert.equal(translationCalls,0);
    ownership="OBSERVER";
    assert.equal(await read({path:"name"}),"Translated");
    assert.ok(translationCalls>0);
    ownership="LIMITED";
    assert.equal(await read({path:"name"}),"Visible title");
    await assert.rejects(read({path:"system.description.value"}),/Permission denied|Accès refusé/);
    await assert.rejects(read({parent:"Actor.root",type:"Item"}),/root compendium/);
  } finally {globalThis.fetch=originalFetch;}
});
