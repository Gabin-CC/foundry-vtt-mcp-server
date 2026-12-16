// World actions run by Foundry's own client code in the headless client, as the calling user: combat turns
// (Combat#startCombat / nextTurn / rollInitiative), roll tables (RollTable#draw), cards (Cards#draw / deal / pass),
// playlists (Playlist#playAll / playSound), pause (Game#togglePause), scenes (Scene#activate / pullUsers), tiles and
// "Show Players" (Journal.show / showImage). Foundry decides permissions and runs every
// hook (dnd5e's combat recovery, chat cards); this module only resolves references and reports the result.

const norm = value => String(value ?? "").trim().toLowerCase();
// Babele translates names; the original (English) name stays available on the document or index entry.
const names = d => [d.name, d.originalName, d.flags?.babele?.originalName].filter(Boolean).map(norm);

function pick(collection, ref, what, { fail }) {
  if (ref === undefined || ref === null || ref === "") return null;
  const list = [...(collection?.contents ?? collection ?? [])];
  const byId = list.find(d => d.id === ref);
  if (byId) return byId;
  const named = list.filter(d => names(d).includes(norm(ref)));
  if (named.length > 1) fail(`Several ${what} are named "${ref}": use the ID`);
  if (!named.length) fail(`Unknown ${what}: ${ref}`);
  return named[0];
}

// ------------------------------------------------------------------ combat
function currentCombat(ref, context) {
  if (ref) return pick(game.combats, ref, "combat", context);
  return game.combats.find(c => c.active) ?? game.combats.contents[0] ?? null;
}

function combatStatus(combat) {
  if (!combat) return { combat: null };
  return {
    combat: combat.id, scene: combat.scene?.name ?? null, started: combat.started, round: combat.round,
    turn: combat.turn, current: combat.combatant?.name ?? null,
    order: combat.turns.map(c => ({ id: c.id, name: c.name, initiative: c.initiative, defeated: c.isDefeated || undefined, hidden: c.hidden || undefined }))
  };
}

async function combat(request, context) {
  const { operation } = request;
  if (operation === "status") return combatStatus(currentCombat(request.combat, context));
  if (operation === "start") {
    const scene = request.scene ? pick(game.scenes, request.scene, "scene", context) : game.scenes.active ?? game.scenes.viewed;
    if (!scene) context.fail("No active scene: specify 'scene'");
    const tokens = request.tokens?.length ? request.tokens.map(t => pick(scene.tokens, t, "token", context)) : [...scene.tokens];
    const created = await CONFIG.Combat.documentClass.create({ scene: scene.id, active: true });
    if (!created) context.fail("Foundry did not create the combat");
    if (tokens.length) await created.createEmbeddedDocuments("Combatant", tokens.map(t => ({ tokenId: t.id, sceneId: scene.id, actorId: t.actorId, hidden: t.hidden })));
    return { status: "created", ...combatStatus(game.combats.get(created.id)) };
  }
  const fight = currentCombat(request.combat, context);
  if (!fight) context.fail("No combat in progress");
  switch (operation) {
    case "roll_initiative": {
      const which = request.which ?? "all";
      if (which === "all") await fight.rollAll();
      else if (which === "npc") await fight.rollNPC();
      else await fight.rollInitiative(request.combatants.map(c => pick(fight.combatants, c, "combatant", context).id));
      break;
    }
    case "next": await (fight.started ? fight.nextTurn() : fight.startCombat()); break;
    case "previous": await fight.previousTurn(); break;
    case "next_round": await fight.nextRound(); break;
    case "previous_round": await fight.previousRound(); break;
    // Combat#endCombat only asks for a confirmation, then deletes the combat.
    case "end": await fight.delete(); return { status: "ended", combat: fight.id };
    default: context.fail(`Unknown combat operation: ${operation}`);
  }
  return { status: "done", ...combatStatus(game.combats.get(fight.id)) };
}

// ------------------------------------------------------------------ roll tables
async function resolveTable(ref, context) {
  if (/^(Compendium\.|RollTable\.)/.test(String(ref))) {
    const doc = await fromUuid(ref);
    if (doc?.documentName !== "RollTable") context.fail(`Unknown roll table: ${ref}`);
    return doc;
  }
  const world = game.tables.find(t => t.id === ref) ?? game.tables.filter(t => names(t).includes(norm(ref)));
  if (world && !Array.isArray(world)) return world;
  if (world?.length === 1) return world[0];
  if (world?.length > 1) context.fail(`Several roll tables are named "${ref}": use the ID`);
  const found = [];
  for (const pack of game.packs.filter(p => p.documentName === "RollTable" && p.visible)) {
    const index = await pack.getIndex({ fields: ["flags.babele.originalName"] });
    for (const e of index) if (names(e).includes(norm(ref))) found.push(e.uuid);
  }
  if (found.length > 1) context.fail(`Several compendium roll tables are named "${ref}": use the UUID`);
  if (!found.length) context.fail(`Unknown roll table: ${ref}`);
  return fromUuid(found[0]);
}

const resultView = r => ({ name: r.name ?? r.text ?? null, description: r.description || undefined, range: r.range, drawn: r.drawn || undefined,
  uuid: r.documentUuid ?? undefined });

async function table(request, context) {
  const t = await resolveTable(request.table, context);
  if (request.operation === "show") return { uuid: t.uuid, name: t.name, formula: t.formula, replacement: t.replacement, results: t.results.map(resultView) };
  if (request.operation === "reset") {
    if (t.pack) context.fail("Compendium tables do not keep draws");
    await t.resetResults();
    return { status: "reset", table: t.name };
  }
  const count = Math.max(1, Math.min(Number(request.count) || 1, 100));
  const displayChat = request.chat !== false;
  if (t.pack) {
    // A compendium table is drawn without marking its results (as Foundry does not persist draws there).
    const draws = [];
    for (let i = 0; i < count; i++) {
      const { roll, results } = await t.roll();
      if (displayChat) await t.toMessage(results, { roll });
      draws.push({ total: roll?.total, formula: roll?.formula, results: results.map(resultView) });
    }
    return { table: t.name, uuid: t.uuid, draws };
  }
  const { roll, results } = await t.drawMany(count, { displayChat });
  return { table: t.name, uuid: t.uuid, total: roll?.total, formula: roll?.formula, results: results.map(resultView) };
}

// ------------------------------------------------------------------ cards
const HOW = () => ({ top: CONST.CARD_DRAW_MODES.TOP, bottom: CONST.CARD_DRAW_MODES.BOTTOM, random: CONST.CARD_DRAW_MODES.RANDOM });
const cardView = c => ({ id: c.id, name: c.name, face: c.face, drawn: c.drawn || undefined });
const stackView = s => ({ id: s.id, name: s.name, type: s.type, available: s.availableCards.length, total: s.cards.size });

async function cards(request, context) {
  const { operation } = request;
  if (operation === "list") {
    if (!request.from) return { stacks: game.cards.filter(s => s.visible).map(stackView) };
    const s = pick(game.cards, request.from, "card stack", context);
    return { ...stackView(s), cards: s.cards.map(cardView) };
  }
  const from = pick(game.cards, request.from, "card stack", context);
  if (!from) context.fail("Specify 'from'");
  const to = (request.to ?? []).map(ref => pick(game.cards, ref, "card stack", context));
  const how = HOW()[request.how ?? "top"];
  const options = { chatNotification: request.chat !== false, ...(request.face_down ? { updateData: { face: null } } : {}) };
  const n = Math.max(1, Math.min(Number(request.number) || 1, 200));
  const ids = () => (request.cards ?? []).map(c => {
    const card = from.cards.get(c) ?? from.cards.find(x => norm(x.name) === norm(c));
    if (!card) context.fail(`Unknown card in ${from.name}: ${c}`);
    return card.id;
  });
  let moved = [];
  switch (operation) {
    case "draw": if (!to[0]) context.fail("Specify 'to'"); moved = await to[0].draw(from, n, { how, ...options }); break;
    case "deal": if (!to.length) context.fail("Specify 'to'"); await from.deal(to, n, { how, ...options }); break;
    case "pass": if (!to[0]) context.fail("Specify 'to'"); moved = await from.pass(to[0], ids(), options); break;
    case "discard": {
      const pile = to[0] ?? game.cards.find(s => s.type === "pile");
      if (!pile) context.fail("No discard pile");
      moved = await from.pass(pile, ids(), { ...options, action: "discard" }); break;
    }
    case "shuffle": await from.shuffle({ chatNotification: options.chatNotification }); break;
    case "recall": await from.recall({ chatNotification: options.chatNotification }); break;
    default: context.fail(`Unknown cards operation: ${operation}`);
  }
  return { status: "done", operation, moved: (moved ?? []).map(cardView), from: stackView(from), to: to.map(stackView) };
}

// ------------------------------------------------------------------ playlists and pause
const playlistView = p => ({ id: p.id, name: p.name, playing: p.playing, sounds: p.sounds.map(s => ({ id: s.id, name: s.name, playing: s.playing, volume: s.volume })) });

async function music(request, context) {
  const { operation } = request;
  if (operation === "list") return { playlists: game.playlists.map(playlistView) };
  if (operation === "stop_all") {
    for (const p of game.playlists.playing) await p.stopAll();
    return { status: "stopped" };
  }
  const p = pick(game.playlists, request.playlist, "playlist", context);
  if (!p) context.fail("Specify 'playlist'");
  const sound = request.sound ? pick(p.sounds, request.sound, "track", context) : null;
  switch (operation) {
    case "play": await (sound ? p.playSound(sound) : p.playAll()); break;
    case "stop": await (sound ? p.stopSound(sound) : p.stopAll()); break;
    case "volume": {
      const volume = Math.max(0, Math.min(1, Number(request.volume)));
      if (!Number.isFinite(volume)) context.fail("volume must be between 0 and 1");
      await p.updateEmbeddedDocuments("PlaylistSound", (sound ? [sound] : [...p.sounds]).map(s => ({ _id: s.id, volume })));
      break;
    }
    default: context.fail(`Unknown music operation: ${operation}`);
  }
  return { status: "done", playlist: playlistView(game.playlists.get(p.id)) };
}

async function pause(request) {
  game.togglePause(Boolean(request.paused), { broadcast: true });
  return { status: "done", paused: Boolean(request.paused) };
}

// ------------------------------------------------------------------ tokens
// Placement uses Actor#getTokenDocument (prototype token, random image, unlinked actor data, system hooks).
async function token(request, context) {
  const scene = request.scene ? pick(game.scenes, request.scene, "scene", context) : game.scenes.active ?? game.scenes.viewed;
  if (!scene) context.fail("No active scene: specify 'scene'");
  const grid = scene.grid?.size || 100;
  const at = value => Number.isFinite(value) ? Math.round(value * grid) : undefined;
  const view = t => ({ id: t.id, name: t.name, x: Math.round(t.x / grid), y: Math.round(t.y / grid), hidden: t.hidden, actor: t.actorId });
  if (request.operation === "list") return { scene: scene.name, tokens: scene.tokens.map(view) };
  if (request.operation === "place") {
    const actor = pick(game.actors, request.actor, "actor", context);
    if (!actor) context.fail("Specify 'actor'");
    const doc = await actor.getTokenDocument({ x: at(request.x) ?? 0, y: at(request.y) ?? 0, hidden: Boolean(request.hidden) }, { parent: scene });
    const [made] = await scene.createEmbeddedDocuments("Token", [doc.toObject()]);
    if (!made) context.fail("Foundry did not create the token");
    return { status: "placed", scene: scene.name, token: view(made) };
  }
  const t = pick(scene.tokens, request.token, "token", context);
  if (!t) context.fail("Specify 'token'");
  switch (request.operation) {
    case "remove": await t.delete(); return { status: "removed", scene: scene.name, token: t.name };
    case "move": await t.update({ ...(at(request.x) !== undefined ? { x: at(request.x) } : {}), ...(at(request.y) !== undefined ? { y: at(request.y) } : {}) }); break;
    case "hide": await t.update({ hidden: true }); break;
    case "show": await t.update({ hidden: false }); break;
    default: context.fail(`Unknown token operation: ${request.operation}`);
  }
  return { status: "done", scene: scene.name, token: view(scene.tokens.get(t.id)) };
}

// ------------------------------------------------------------------ scenes and tiles
// Scene#activate (the scene directory's "Activate"), Scene#pullUsers (navigation "Pull users"), a Scene update for
// darkness and a Tile created on the scene, as the Foundry client does.
const sceneOf = (ref, context) => {
  const scene = ref ? pick(game.scenes, ref, "scene", context) : game.scenes.active;
  if (!scene) context.fail("No active scene: specify 'scene'");
  return scene;
};
const recipients = (refs, context) => (refs ?? []).map(r => pick(game.users, r, "user", context));
const otherUsers = () => game.users.filter(u => u.id !== game.user.id);

async function scene(request, context) {
  const { operation } = request;
  if (operation === "list") {
    return { active: game.scenes.active?.name ?? null,
      scenes: game.scenes.map(s => ({ id: s.id, name: s.name, active: s.active, navigation: s.navigation })) };
  }
  const target = sceneOf(request.scene, context);
  switch (operation) {
    case "activate": await target.activate(); return { status: "done", active: game.scenes.active?.name ?? null };
    case "pull": {
      const users = request.users?.length ? recipients(request.users, context) : otherUsers();
      target.pullUsers(users);
      return { status: "done", scene: target.name, pulled: users.filter(u => u.active).map(u => u.name) };
    }
    case "darkness": {
      const darknessLevel = Math.max(0, Math.min(1, Number(request.darkness)));
      if (!Number.isFinite(darknessLevel)) context.fail("darkness must be between 0 and 1");
      await target.update({ "environment.darknessLevel": darknessLevel });
      return { status: "done", scene: target.name, darkness: game.scenes.get(target.id).environment.darknessLevel };
    }
    case "tile": {
      const grid = target.grid?.size || 100;
      const width = (request.width ?? 4) * grid, height = (request.height ?? request.width ?? 4) * grid;
      const x = request.x !== undefined ? Math.round(request.x * grid) : Math.round(target.width / 2 - width / 2);
      const y = request.y !== undefined ? Math.round(request.y * grid) : Math.round(target.height / 2 - height / 2);
      const [tile] = await target.createEmbeddedDocuments("Tile", [{ texture: { src: request.image }, x, y, width, height, hidden: Boolean(request.hidden) }]);
      if (!tile) context.fail("Foundry did not create the tile");
      return { status: "placed", scene: target.name, tile: tile.id };
    }
    default: context.fail(`Unknown scene operation: ${operation}`);
  }
}

// ------------------------------------------------------------------ show to players
// Journal.showImage / Journal.show (the "Show Players" buttons) and Scene#pullUsers.
async function show(request, context) {
  const users = recipients(request.users, context);
  const ids = users.map(u => u.id);
  const shown = [];
  if (request.image) {
    foundry.documents.collections.Journal.showImage(request.image, { users: ids, title: request.title ?? "", showTitle: Boolean(request.title) });
    shown.push(`image ${request.image}`);
  }
  if (request.journal) {
    const doc = /^JournalEntry\./.test(request.journal) ? await fromUuid(request.journal) : pick(game.journal, request.journal, "journal", context);
    if (!doc || !["JournalEntry", "JournalEntryPage"].includes(doc.documentName)) context.fail(`Unknown journal: ${request.journal}`);
    // Journal.show also opens the sheet on the sender's own screen (Journal._showEntry) once the server has relayed
    // the request; the headless client has no screen, so that local echo is skipped for this action only.
    const Journal = foundry.documents.collections.Journal;
    const echo = Journal._showEntry;
    Journal._showEntry = async () => {};
    context.registerCleanup(() => { Journal._showEntry = echo; });
    await Journal.show(doc, { force: request.force !== false, users: ids });
    shown.push(`journal ${doc.name}`);
  }
  if (request.scene) {
    const target = pick(game.scenes, request.scene, "scene", context);
    target.pullUsers(users.length ? users : otherUsers());
    shown.push(`scene ${target.name}`);
  }
  if (!shown.length) context.fail("Specify 'image', 'journal', or 'scene'");
  return { status: "shown", shown, recipients: users.length ? users.map(u => u.name) : "all connected players" };
}

export const WORLD_ACTIONS = { combat, table, cards, music, pause, token, scene, show };
// Operations that only read (no write journal).
export const WORLD_READS = { combat: ["status"], table: ["show"], cards: ["list"], music: ["list"], token: ["list"], scene: ["list"] };
