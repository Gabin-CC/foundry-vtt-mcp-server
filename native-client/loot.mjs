import { awardCurrency } from "./currency.mjs";
// Run as the authenticated GM. Only dnd5e decides how much currency is applied.
// Never post a success message before observing the native document results.
const escape = value => String(value).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

export async function grantLoot({ actorId, currency, items, delivery, flavor, verb }, { fail }) {
  const actor = game.actors.get(actorId);
  if (!game.user.isGM || !actor?.isOwner) fail("GM access and actor ownership required");
  const Chat = CONFIG.ChatMessage.documentClass;
  if (!Chat?.create) fail("Native chat unavailable");
  if (delivery.whisper && (!delivery.whisper.length || delivery.whisper.some(id => !game.users.get(id))))
    fail("Private recipient unavailable");
  const { balances, applied } = await awardCurrency(actor, currency);
  const lines = Object.entries(applied).map(([key, n]) => (n >= 0 ? "+" : "") + n + " " + key);
  const created = items.length ? await actor.createEmbeddedDocuments("Item", items, { renderSheet: false }) : [];
  if (created.length !== items.length) fail("Incomplete native item creation");
  const articles = created.map((item, index) => {
    if (!item.id || item.type !== "loot" || item.system.quantity !== items[index].system.quantity)
      fail("Unexpected native loot item");
    lines.push(item.name + (item.system.quantity > 1 ? " ×" + item.system.quantity : ""));
    return { id: item.id, name: item.name, quantity: item.system.quantity };
  });
  const chat = await Chat.create({
    speaker: Chat.getSpeaker({ actor }), flavor, ...delivery,
    content: `<p><b>${escape(actor.name)}</b> ${verb}</p><ul>${lines.map(line => "<li>" + escape(line) + "</li>").join("")}</ul>`
  });
  if (!chat?.id) fail("Missing loot message acknowledgement");
  return { status: "committed", a: actor.name, recu: lines, articles, balances, message: chat.id, simulation: false };
}
