/** Roll tables (RollTable) and cards (Cards): tool definitions. */

// Tool definitions only: roll_table and cards run Foundry's RollTable#draw and Cards#draw/deal/pass in the
// headless client (native-client/world.mjs).
export const TABLE_TOOLS = [
  { name: "roll_table", description: "Tire sur une table aléatoire (RollTable du monde ou d'un compendium, traduite en FR si possible) comme Foundry : formule de la table, résultats déjà tirés exclus si la table est sans remise (et marqués tirés), tables imbriquées tirées aussi, carte de tirage dans le chat (optionnelle). action=reset remet tous les résultats en jeu.",
    inputSchema: { type: "object", required: ["table"], properties: {
      table: { type: "string", description: "Nom, _id ou UUID (RollTable.x, Compendium.dnd5e.tables24.RollTable.x)" },
      action: { type: "string", enum: ["draw", "reset", "show"], default: "draw" },
      count: { type: "number", default: 1, description: "Nombre de tirages" },
      chat: { type: "boolean", default: true, description: "Poster le résultat dans le chat" },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
];

export const CARD_TOOLS = [
  { name: "cards", description: "Cartes (paquets, mains, défausses) comme le client Foundry. list (piles et cartes), draw (piocher de 'from' vers 'to'), deal (distribuer 'number' cartes de 'from' à chaque pile de 'to'), pass / discard (donner / défausser des cartes précises de 'from' vers 'to' ; discard sans 'to' = première défausse), shuffle (mélanger 'from'), recall (paquet : récupère toutes ses cartes ; main/défausse : renvoie ses cartes à leur paquet). Message dans le chat optionnel.",
    inputSchema: { type: "object", required: ["action"], properties: {
      action: { type: "string", enum: ["list", "draw", "deal", "pass", "discard", "shuffle", "recall"] },
      from: { type: "string", description: "Pile source (nom ou _id) ; pour list : pile à détailler" },
      to: { type: "array", items: { type: "string" }, description: "Pile(s) destination (nom ou _id) ; plusieurs pour deal" },
      number: { type: "number", default: 1 }, how: { type: "string", enum: ["top", "bottom", "random"], default: "top" },
      cards: { type: "array", items: { type: "string" }, description: "pass/discard : cartes (_id ou nom de face)" },
      face_down: { type: "boolean", description: "Cartes face cachée (face = null)" },
      chat: { type: "boolean", default: true } } } },
];
