import { GM_TOOLS } from "./gm.mjs";
import { englishToolMetadata } from "./tool-english.mjs";
import { message } from "./i18n.mjs";
import { TABLE_TOOLS, CARD_TOOLS } from "./tables.mjs";
const TYPES = ["Actor", "Item", "JournalEntry", "Scene", "Folder", "User", "Playlist", "RollTable", "Macro",
  "ChatMessage", "Combat", "Cards", "Setting", "Adventure",
  // embarqués (avec parent)
  "ActiveEffect", "JournalEntryPage", "Token", "Tile", "Wall", "Note", "AmbientLight", "AmbientSound",
  "Drawing", "MeasuredTemplate", "Region", "Level", "PlaylistSound", "TableResult", "Combatant"];

const typeProp = { type: "string", enum: TYPES, description: "Type de document Foundry" };
const packProp = { type: "string", description: "Compendium (id, ex. 'world.classes-and-sous-classes') pour agir sur ses entrées au lieu du monde" };
const parentProp = { type: "string", description: "Pour un document embarqué : UUID du parent, ex. 'Actor.abc123' (objets/effets d'un acteur), 'Scene.xyz' (tokens, murs...), 'JournalEntry.id' (pages)." };

export const TOOL_DEFINITIONS = [
  { name: "world_info", description: "Infos du monde Foundry actif, du compte connecté et liste des utilisateurs.",
    inputSchema: { type: "object", properties: {} } },
  { name: "list_documents",
    description: "Liste des documents d'un type (selon les droits du compte). Renvoie par défaut _id, name, type, folder. Filtres optionnels. Paginé : total, next_cursor / next_offset (null = fin). ChatMessage peut être filtré par since_timestamp (inclusif), puis trié par timestamp et _id.",
    inputSchema: { type: "object", required: ["type"], properties: {
      type: typeProp, pack: packProp, parent: parentProp,
      name_contains: { type: "string", description: "Filtre insensible à la casse sur le nom" },
      since_timestamp: { type: "number", minimum: 0, description: "ChatMessage uniquement : inclure les messages créés depuis cette date (millisecondes Unix, inclusif)" },
      filter: { type: "object", description: "Égalités sur des chemins, ex. {\"type\":\"character\",\"folder\":\"id\"}" },
      fields: { type: "array", items: { type: "string" }, description: "Champs à renvoyer (chemins pointés), ex. [\"name\",\"system.attributes.hp.value\"]" },
      limit: { type: "number", default: 200, description: "Taille de page (max 5000 ; la page s'arrête plus tôt si la réponse devient trop grosse)" },
      cursor: { type: "string", description: "Page suivante : valeur next_cursor de la réponse précédente (_id ou curseur timestamp:_id pour ChatMessage incrémental)" },
      offset: { type: "number", description: "Alternative au curseur : position de départ (ordre par _id)" } } } },
  { name: "next_page", description: "Suite d'une réponse trop grosse découpée en pages (champ curseur_suivant d'une réponse précédente).",
    inputSchema: { type: "object", required: ["cursor"], properties: { cursor: { type: "string" } } } },
  { name: "get_document", description: "Lit un document complet ou une sous-partie. Pour une entrée de compendium racine, type est facultatif et translate=true utilise la traduction française disponible. Lecture brute par défaut.",
    inputSchema: { type: "object", required: ["id"], properties: {
      type: typeProp, pack: packProp, id: { type: "string" }, parent: parentProp,
      translate: { type: "boolean", default: false, description: "Traduction française disponible, uniquement pour une entrée racine de compendium." },
      path: { type: "string", description: "Sous-partie à renvoyer, ex. 'system.abilities'" } } } },
  { name: "create_documents", description: "Crée un ou plusieurs documents.",
    inputSchema: { type: "object", required: ["type", "data"], properties: {
      type: typeProp, pack: packProp, parent: parentProp, data: { type: "array", items: { type: "object" } },
      warn_packs: { type: "array", items: { type: "string" }, description: "Compendiums où chercher une entrée de même nom quand un objet créé n'a ni activité ni effet (défaut : principaux compendiums du monde et de dnd5e 2024)" } } } },
  { name: "update_documents",
    description: "Modifie des documents. Chaque update contient _id + les champs à changer en notation pointée, ex. {\"_id\":\"abc\",\"system.abilities.str.value\":10}. dry_run = aperçu avant/après ; sinon un instantané des valeurs d'origine est gardé (outil snapshots pour examiner la récupération).",
    inputSchema: { type: "object", required: ["type", "updates"], properties: {
      type: typeProp, pack: packProp, parent: parentProp, updates: { type: "array", items: { type: "object" } },
      dry_run: { type: "boolean", description: "Aperçu avant/après de chaque champ, sans rien modifier" } } } },
  { name: "delete_documents", description: "Supprime des documents. Un instantané complet est gardé côté serveur (récupération : outil snapshots).",
    inputSchema: { type: "object", required: ["type", "ids"], properties: {
      type: typeProp, pack: packProp, parent: parentProp, ids: { type: "array", items: { type: "string" } },
      dry_run: { type: "boolean", description: "Liste ce qui serait supprimé, sans supprimer" } } } },
  { name: "snapshots", description: "Instantanés de récupération : list, show, restore avec dry_run=true (aperçu consultatif, sans écriture). Toute restauration en ligne est refusée : Foundry ne fournit pas ici de protection atomique contre les modifications concurrentes externes.",
    inputSchema: { type: "object", properties: {
      action: { type: "string", enum: ["list", "show", "restore"], default: "list" }, id: { type: "string", description: "Identifiant de l'instantané (show/restore)" },
      dry_run: { type: "boolean", description: "restore : true obligatoire, aperçu sans rien modifier" }, tool: { type: "string", description: "list : filtrer par outil d'origine" },
      limit: { type: "number", default: 30 } } } },
  { name: "actor_sheet", description: "Fiche d'un personnage/PNJ telle que dnd5e la prépare (moteur natif : client Foundry sans navigateur) : niveau, maîtrise, caractéristiques et sauvegardes, compétences avec totaux et passifs, CA, PV, vitesses, sens, incantation, emplacements, sorts, objets et aptitudes avec utilisations restantes/max et leurs _id, ressources, défenses, états.",
    inputSchema: { type: "object", required: ["actor"], properties: { actor: { type: "string", description: "Nom ou _id de l'acteur" } } } },
  { name: "roll", description: "Lance une formule de dés avec Foundry/dnd5e (données @ de l'acteur possédé) et poste le résultat dans le chat. Formules : 1d20+5, 2d20kh1+3 (avantage), 2d20kl1 (désavantage), 8d6, 4d6kh3...",
    inputSchema: { type: "object", required: ["formula"], properties: {
      formula: { type: "string", description: "Formule de dés Foundry" }, flavor: { type: "string", description: "Libellé du jet" },
      actor: { type: "string", description: "Personnage qui lance (nom ou _id), optionnel" },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "check", description: "Test de caractéristique, sauvegarde, compétence, outil ou initiative lancé par dnd5e (Actor5e#rollAbilityCheck / rollSavingThrow / rollSkill / rollToolCheck sans fenêtre ; initiative des combattants du combat actif), posté dans le chat.",
    inputSchema: { type: "object", required: ["actor", "kind"], properties: {
      actor: { type: "string" }, kind: { type: "string", enum: ["ability", "save", "skill", "tool", "initiative"] },
      key: { type: "string", description: "Carac (str,dex,con,int,wis,cha), compétence (acr,ani,arc,ath,dec,his,ins,itm,inv,med,nat,prc,prf,per,rel,slt,ste,sur) ou clé d'outil dnd5e ; aucune pour initiative" },
      ability: { type: "string", description: "Caractéristique à utiliser pour un test de compétence ou d'outil (sinon celle de dnd5e)" },
      advantage: { type: "boolean" }, disadvantage: { type: "boolean" },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "use_item", description: "Utilise un objet/sort/aptitude d'un acteur avec Activity#use de dnd5e sans fenêtre : consommation, emplacements, concentration, carte de chat ; puis attaque, dégâts, soins ou jets de sauvegarde des cibles possédées par les méthodes de l'activité. Avec targets, renvoie une proposition à valider avec apply_damage. Enchant non-self sans scaling et Forward direct sont disponibles sous conditions. Les ordres simples de bastion utilisent les coûts natifs confirmés. Les transformations de type form sur soi sans canevas sont prises en charge sous conditions. Summon, teleport et les métamorphoses de jetons restent refusées.",
    inputSchema: { type: "object", required: ["actor", "item"], properties: {
      actor: { type: "string" }, item: { type: "string", description: "Nom ou _id de l'objet/sort sur l'acteur" },
      activity: { type: "string", description: "Nom unique ou ID de l’activité ; choix structuré si nécessaire" },
      cast_activity: { type: "string", description: "ID de l’activité du sort natif lié à Cast" },
      enchantment_profile: { type:"string", description:"ID du profil natif d’enchantement" },
      enchantment_item: { type:"string", description:"ID de l’objet à enchanter sur le même acteur" },
      transform_profile: {type:"string",description:"ID du profil natif de transformation de type form, ou formless si proposé"},
      order_size: {type:"string",description:"Taille native sélectionnée pour un ordre de construction"},
      order_quote: {type:"object",properties:{days:{type:"integer",minimum:0},gold:{type:"integer",minimum:0}},required:["days","gold"],additionalProperties:false,description:"Confirmer les coûts exacts calculés par le dialogue natif"},
      slot_level: { type: "number", description: "Niveau d'emplacement (sort lancé à plus haut niveau, ou activité qui dépense un emplacement de sort)" },
      slot: { type: "string", description: "Clé d'emplacement dnd5e (spell1…spell9, pact) parmi ceux que dnd5e propose pour ce sort ; exclusif avec slot_level" },
      advantage: { type: "boolean" }, disadvantage: { type: "boolean" }, versatile: { type: "boolean", description: "Arme polyvalente à deux mains" },
      consume: { type: "boolean", default: true, description: "Consommer emplacement/utilisation/quantité" },
      targets: { type: "array", items: { type: "string" }, description: "Jetons ciblés : UUID (Scene.x.Token.y), _id ou nom d'un jeton de la scène active ou de celle du combat en cours (un _id est aussi cherché sur les autres scènes), ou Actor.x. dnd5e calcule touché/raté, sauvegardes, dégâts et effets ; la proposition est à valider avec apply_damage." },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "apply_damage", description: "Validation de use_item avec cibles : applique la proposition avec Actor5e#applyDamage (résistances, immunités, vulnérabilités, PV temporaires) et le plateau d'effets de dnd5e ; Foundry décide qui peut modifier chaque cible. 'manual' applique des valeurs libres sans proposition.",
    inputSchema: { type: "object", properties: {
      proposal: { type: "string", description: "Identifiant 'proposal' renvoyé par use_item" },
      targets: { type: "array", items: { type: "string" }, description: "Limiter à ces cibles (UUID ou nom)" },
      overrides: { type: "array", items: { type: "object", properties: { target: { type: "string" },
        multiplier: { type: "number", description: "Ex. 0.5 (moitié), 0 (aucun dégât), 2" }, effects: { type: "boolean" } } } },
      manual: { type: "array", items: { type: "object", properties: { target: { type: "string" }, damage: { type: "number" }, healing: { type: "number" }, temp: { type: "number" },
        damage_type: { type: "string", description: "Type de dégâts dnd5e (résistances, immunités et vulnérabilités appliquées par dnd5e) ; sans type, dégâts bruts" } } } },
      force: { type: "boolean", description: "Réappliquer une proposition déjà appliquée" } } } },
  { name: "rest", description: "Repos court ou long exécuté par dnd5e (Actor5e#shortRest / longRest sans fenêtre) : PV, dés de vie, emplacements, ressources, utilisations, épuisement et effets expirés selon dnd5e ; dés de vie lancés par Actor5e#rollHitDie au repos court. apply=false : aperçu sans écriture ; instantané avant écriture.",
    inputSchema: { type: "object", required: ["actor", "type"], properties: { actor: { type: "string" }, type: { type: "string", enum: ["long", "court"] },
      hit_dice: { type: "array", maxItems: 20, items: { type: "string" }, description: "Identifiants des classes possédées, dans l’ordre des dés à dépenser au repos court ; un identifiant par dé (pas d'aperçu avec hit_dice)." },
       prepared_spells: { type:"object",minProperties:1,maxProperties:50,additionalProperties:{type:"boolean"},description:"Repos long uniquement : remplacements de sorts de classe déjà possédés (IDs vers true/false), dans le même repos natif. apply explicite obligatoire ; limites 2024 par classe." },
      apply: { type: "boolean", default: true, description: "false : aperçu sans jet ni écriture" },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "list_packs", description: "Liste les compendiums disponibles (id, nom, type, nombre d'entrées, traduction FR dispo).",
    inputSchema: { type: "object", properties: { type: { type: "string", description: "Filtrer par type : Item, Actor, JournalEntry, RollTable..." } } } },
  { name: "search_compendium", description: "Cherche dans les compendiums par nom (français ou anglais). Renvoie pack, _id, UUID, noms FR et EN, type, niveau et édition déclarée. Le filtre rules vérifie les métadonnées de l’entrée exacte, pas la provenance officielle.",
    inputSchema: { type: "object", required: ["query"], properties: {
      query: { type: "string" }, pack: { type: "string", description: "Limiter à un compendium (id)" },
      item_type: { type: "string", description: "Type d'objet : spell, weapon, equipment, consumable, loot, class, subclass, feat, race, background, tool, container..." },
      rules: { type: "string", enum: ["2014", "2024"], description: "Filtre strict sur system.source.rules de l’entrée exacte." },
      level: { type: "number", description: "Niveau de sort" }, limit: { type: "number", default: 25 } } } },
  { name: "get_compendium_entry", description: "Lit une entrée de compendium (traduite en FR si possible).",
    inputSchema: { type: "object", required: ["pack", "id"], properties: { pack: { type: "string" }, id: { type: "string" }, path: { type: "string" } } } },
  { name: "rules_list_sources", description: "Liste les livres de règles D&D indexés (en anglais) et accessibles, avec leur édition (2024, 2014, 2014-compatible ou unknown) : SRD 5.2.1 officiel (2024) pour tous, livres et aventures autorisés suivant le rôle. Aucun document privé n'est chargé dans le contexte.",
    inputSchema: { type: "object", properties: {} } },
  { name: "rules_search", description: "Recherche BM25 de passages précis dans le corpus anglais (SRD 5.2.1 et livres ou aventures accessibles, livres 2014 et 2024 mélangés). Les noms français (sorts, aptitudes, dons, objets, espèces, états, compétences…) sont convertis en noms anglais d'après les traductions installées : la réponse donne query_en et, par résultat, l'édition du livre et les correspondances FR (fr_terms). Pour valider des règles 2024, passer edition=\"2024\". Aucune invention de référence. Le livre 2024 fait foi : requête en anglais, edition=\"2024\" ; le contenu importé par Plutonium est le texte officiel.",
    inputSchema: { type: "object", required: ["query"], properties: {
      query: { type: "string", minLength: 2, maxLength: 500, description: "Termes à rechercher, en anglais ou en français (convertis en anglais)" },
      edition: { type: "string", default: "all", description: "Filtre d'édition des livres : 2024, 2014, 2014-compatible, unknown, plusieurs séparées par des virgules, ou all (défaut). Pour valider des règles 2024 : 2024" },
      source: { type: "string", default: "all", description: "all, srd, ou ID de livre renvoyé par rules_list_sources" },
      limit: { type: "integer", minimum: 1, maximum: 8, default: 4, description: "Nombre maximal de passages renvoyés (1–8)" } } } },
  { name: "rules_read_page", description: "Lit une page ou une section indexée, par fenêtre de 6000 caractères et sans exposer les livres réservés au MJ aux joueurs.",
    inputSchema: { type: "object", required: ["page"], properties: {
      source: { type: "string", default: "srd", description: "ID de livre obtenu depuis rules_search" },
      page: { type: "integer", minimum: 1, description: "Identifiant numérique page renvoyé par rules_search. Pour citer un JSON, reprendre citation." },
      offset: { type: "integer", minimum: 0, default: 0, description: "Position du texte à partir de laquelle lire la prochaine fenêtre" } } } },
  { name: "localize_actor", description: "Traduit en FR les objets d'un acteur d'après leur compendium d'origine (comme la traduction d'acteur de Babele) et convertit les unités en mètres/kg si l'option métrique de dnd5e est active. Sans effet sur ce qui est déjà traduit/converti.",
    inputSchema: { type: "object", properties: { actor: { type: "string", description: "Nom ou _id de l'acteur" }, dry_run: { type: "boolean", description: "Aperçu avant/après de chaque champ, sans rien appliquer (sinon instantané de restauration : outil snapshots)" } }, required: ["actor"] } },
  { name: "add_from_compendium", description: "Ajoute des entrées de compendium à un acteur (sorts, objets, butin, classe, espèce, historique, dons...) ou les importe dans le monde si 'actor' est absent (ex. un monstre). Traduit en FR. Pour une classe, 'levels' fixe le niveau et remplit les PV (max au niv. 1, puis moyenne).",
    inputSchema: { type: "object", required: ["entries"], properties: {
      actor: { type: "string", description: "Acteur destinataire (nom ou _id). Absent = import dans le monde." },
      entries: { type: "array", items: { type: "object", properties: {
        pack: { type: "string" }, id: { type: "string" }, name: { type: "string", description: "Alternative à id : nom exact (FR ou EN)" }, uuid: { type: "string", description: "Alternative à pack+id : UUID (Compendium.x.y.Item.id, Item.id, Actor.id.Item.id)" }, item_type: { type: "string" },
        document_type: { type: "string", enum: ["Item", "Actor"], default: "Item", description: "Avec name sans pack : type de compendium où chercher (priorité : monde, puis dnd5e 2024, puis les autres)" }, rules: { type: "string", enum: ["2014", "2024"], description: "Version de règles voulue : si le compendium demandé n'est pas un « 24 », l'entrée 2024 équivalente est prise si elle existe" }, quantity: { type: "number" }, levels: { type: "number" },
        equipped: { type: "boolean" }, overrides: { type: "object", description: "Champs à surcharger (notation pointée)" },
        scroll: { type: "string", description: "Parchemin de sort (comme « Créer un parchemin » de dnd5e) : UUID du sort à mettre sur le parchemin ; le parchemin de base du niveau du sort est pris dans le compendium. Remplace pack/id/uuid." },
        enchant: { type: "object", description: "Applique un enchantement (activité « Enchanter » de dnd5e, ex. objets magiques 2024 « Armure +1, +2 ou +3 » sur une Cuirasse) : {uuid: objet source de l'enchantement, effect: nom ou _id de l'enchantement (ex. \"Armure +2\" ou \"+2\")}",
          properties: { uuid: { type: "string" }, effect: { type: "string" } } } } } },
      folder: { type: "string", description: "Dossier (_id) pour un import dans le monde" } } } },
  { name: "give_loot", description: "Acquisition exacte de matériel 2024 via compendium_items (MJ, simulation par défaut, apply=true avec instantané), ou ajoute du butin à un acteur : pièces (pp, po, pe, pa, pc) et/ou objets créés à la volée (nom, type, description, valeur, quantité). Poids : unité du monde (kg si l'option métrique de dnd5e est active, sinon lb) sauf weight_unit ; une valeur en lb est convertie en kg comme le module dnd5e_fr-FR (÷ 2), et inversement.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string" },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" },
      weight_unit: { type: "string", enum: ["kg", "lb"], description: "Unité des poids fournis (défaut : unité du monde)" },
      currency: { type: "object", description: "Ex. {\"gp\":50,\"sp\":20} (pp platine, gp or, ep électrum, sp argent, cp cuivre). Valeurs négatives pour retirer." },
      apply: { type: "boolean", default: false, description: "Appliquer uniquement l’acquisition exacte après simulation." },
      compendium_items: { type: "array", minItems: 1, maxItems: 50, description: "Acquisition exacte de matériel 2024 par UUID ; exclut currency et items.", items: { type: "object", required: ["uuid"], additionalProperties: false, properties: { uuid: { type: "string" }, quantity: { type: "integer", minimum: 1, maximum: 10000 } } } },
      items: { type: "array", items: { type: "object", required: ["name"], properties: {
        name: { type: "string" }, type: { type: "string", default: "loot" }, quantity: { type: "number" },
        description: { type: "string" }, price_gp: { type: "number" }, weight: { type: "number" }, img: { type: "string" },
        rarity: { type: "string", enum: ["", "common", "uncommon", "rare", "veryRare", "legendary", "artifact"] } } } } } } },
  { name: "upload_file", description: "Upload media from base64 or an explicitly allowed HTTPS origin (UPLOAD_ALLOWED_ORIGINS). Supported: PNG, JPEG, WebP, GIF, MP3, OGG, WAV, WebM, MP4, PDF; max 20 MiB. SVG and private-network URLs are blocked. Returns the Foundry file path.",
    inputSchema: { type: "object", required: ["filename"], properties: {
      filename: { type: "string", maxLength: 128 }, folder: { type: "string", maxLength: 256, default: "images/uploads" },
      url: { type: "string", description: "HTTPS URL from an origin configured in UPLOAD_ALLOWED_ORIGINS" },
      base64: { type: "string", description: "Base64 or data:*;base64 payload; provide exactly one of url/base64" } } } },
  { name: "send_chat", description: "Poste un message dans le chat Foundry (texte/HTML), en tant que joueur ou au nom d'un personnage.",
    inputSchema: { type: "object", required: ["content"], properties: {
      content: { type: "string" }, actor: { type: "string", description: "Parler au nom de ce personnage" },
      whisper_to: { type: "array", items: { type: "string" }, description: "Noms d'utilisateurs destinataires (chuchotement)" } } } },
  { name: "advance", description: "Un avancement exécuté par le gestionnaire d'avancement de dnd5e (client Foundry sans navigateur) : import d'une classe, sous-classe, espèce, historique ou don depuis un compendium (source.uuid), ou niveau suivant d'une classe possédée (item + level). Les décisions requises renvoient les options de dnd5e (step.key et forme de décision) ; dnd5e valide chaque réponse. Aperçu par défaut (clone en mémoire), apply=true pour écrire avec instantané. Le grimoire de classe se complète ensuite avec complete_actor.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string" },
      source: { type: "object", description: "Objet de compendium à importer : {uuid} (Compendium.<paquet>.<pack>.Item.<id>)", properties: { uuid: { type: "string" } } },
      item: { type: "string", description: "Classe déjà présente sur l'acteur (nom ou _id) à faire monter" },
      level: { type: "number", description: "Avec item : niveau de classe visé, exactement le niveau suivant (2–20)" },
      choices: { type: "object", description: "Décisions par step.key, dans la forme renvoyée par l'aperçu" },
      choices_from: { type: "string", description: "Acteur source lisible et distinct ; ses choix enregistrés (valeurs d'avancement dnd5e) répondent aux étapes qu'ils désignent, après les mêmes contrôles qu'une décision ; le reste est demandé." },
      hp: { type: "string", enum: ["avg", "max"], description: "Points de vie des étapes que la source (choices_from) n'a pas enregistrées" },
      apply: { type: "boolean", default: false, description: "false : aperçu sans écriture ; true : écrire avec instantané" } } } },
  { name: "progress_actor", description: "Progression D&D 2024 par le moteur natif : un niveau de classe par appel (classe existante via item, ou nouvelle classe, y compris multiclasse, via class_source), exécuté par le gestionnaire d'avancement de dnd5e ; décisions par step.key ; learn_spells optionnel pour le Magicien existant. Hors parcours combiné, le diagnostic de grimoire ne constitue pas un droit d'apprentissage. Aperçu par défaut, instantané de récupération (pas de restauration automatique).",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Identifiant ou nom exact du personnage existant" },
      item: { type: "string", description: "Identifiant ou nom de la classe existante ; exclusif avec class_source." },
      class_source: { type: "string", description: "UUID exact de la nouvelle classe (multiclasse) ; exclusif avec item." },
      level: { type: "integer", minimum: 2, maximum: 20, description: "Avec item : niveau cible de la classe, exactement le niveau suivant." },
      choices: { type: "object", description: "Décisions par step.key, dans la forme renvoyée par l'aperçu." },
      learn_spells: { type:"array",minItems:0,maxItems:2,uniqueItems:true,items:{type:"string"},description:"Magicien existant seulement : [] avec apply=false pour les choix natifs, ou deux UUID exacts de sorts de niveau 1+ à apprendre non préparés pendant cette montée de niveau, sans rattrapage historique." },
      choices_from: { type: "string", description: "Acteur source distinct et lisible ; ses choix enregistrés (valeurs d'avancement dnd5e, sorts) répondent aux étapes qu'ils désignent, après les mêmes contrôles qu'une décision." },
      hp: { type: "string", enum: ["avg", "max"], description: "Points de vie des étapes que la source (choices_from) n'a pas enregistrées" },
      apply: { type: "boolean", default: false, description: "Écrire uniquement une fois toutes les décisions données" }
    } } },
  { name: "edit_actor", description: "Modifie l’équipement porté, les quantités d’inventaire et la préparation des sorts d'un personnage par les documents d'objet de dnd5e (client natif). Aperçu par défaut sur un clone en mémoire avec les décomptes de sorts préparés de dnd5e ; une préparation au-delà du maximum de dnd5e est refusée ; les sorts toujours préparés sont immuables ; seuls les MJ augmentent une quantité. apply=true écrit avec instantané.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Nom ou identifiant du personnage existant" },
      equipment: { type: "object", description: "Objet possédé par _id vers true=porter / false=retirer", additionalProperties: { type: "boolean" } },
      prepared_spells: { type: "object", description: "Sort possédé par _id vers true=préparer / false=ne plus préparer (méthodes d'incantation qui préparent)", additionalProperties: { type: "boolean" } },
      quantities: { type: "object", description: "Quantité entière positive par identifiant d’objet possédé ; seuls les MJ peuvent augmenter le stock", additionalProperties: { type: "integer", minimum: 1 } },
      apply: { type: "boolean", default: false, description: "false par défaut : aperçu ; true : appliquer avec instantané" }
    } } },
  { name: "validate_actor", description: "Audit en lecture seule sur les données préparées par dnd5e (moteur natif) : avertissements de préparation de dnd5e, sorts préparés au-delà du maximum de la classe, et ce qui MANQUE au grimoire (missing_entitlement : sorts mineurs, sorts préparés, grimoire de Magicien, liste de classe complète en non préparé pour Clerc, Druide, Paladin, Rôdeur) ; complete_actor le corrige. Ne certifie pas la légalité complète.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Nom ou identifiant de la fiche à examiner (lecture seule)" }
    } } },
  { name: "complete_actor", description: "Complète le grimoire de classe d'un personnage avec les données de dnd5e (moteur natif) : listes de sorts enregistrées, niveaux de sort accessibles, formule et décompte des sorts préparés, Magie de pacte, grimoire de Magicien ; Clerc, Druide, Paladin et Rôdeur reçoivent toute leur liste en non préparé. Les choix du joueur sont demandés (decision_required), jamais inventés. Aperçu par défaut ; apply=true écrit avec instantané.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Nom ou identifiant de la fiche" },
      choices: { type: "object", description: "Décisions spellbook:<classe>:cantrips / :prepared / :spellbook (listes d'identifiants de sorts)" },
      choices_from: { type: "string", description: "Acteur source lisible et distinct ; ses sorts de la même classe répondent aux décisions de grimoire lorsqu'ils en désignent exactement le nombre demandé." },
      apply: { type: "boolean", default: false, description: "false : aperçu ; true : appliquer avec instantané" }
    } } },
  { name: "compare_actors", description: "Compare les données préparées par dnd5e de deux fiches (niveaux, classes, PV max, CA, caractéristiques, sauvegardes, compétences, emplacements, incantation, ressources, aptitudes, sorts, inventaire) sans les modifier. PV actuels, emplacements et utilisations dépensés exclus. Une comparaison structurelle ne remplace pas l'audit des règles.",
    inputSchema: { type: "object", required: ["source", "target"], properties: { source: { type: "string", description: "Acteur source" }, target: { type: "string", description: "Acteur cible" } } } },
  { name: "build_actor", description: "Crée un personnage D&D 2024 par le moteur natif : espèce, historique, classe et niveaux appliqués par le gestionnaire d'avancement de dnd5e, puis grimoire. Aperçu sur des clones en mémoire ; apply=true crée la fiche et rejoue les mêmes décisions. choices_from reprend les choix enregistrés d'une autre fiche (reconstruction). Lancer validate_actor ensuite.",
    inputSchema: { type: "object", required: ["name", "class_source", "abilities"], properties: {
      name: { type: "string", description: "Nom de la nouvelle fiche" },
      class_source: { type: "string", description: "UUID Compendium de la classe" },
      species_source: { type: "string", description: "UUID Compendium de l'espèce" },
      background_source: { type: "string", description: "UUID Compendium de l'historique" },
      level: { type: "integer", minimum: 1, maximum: 20, default: 1 },
      abilities: { type: "object", description: "Valeurs des 6 caractéristiques avant les augmentations d'historique", properties: {
        str: { type: "integer" }, dex: { type: "integer" }, con: { type: "integer" },
        int: { type: "integer" }, wis: { type: "integer" }, cha: { type: "integer" }
      } },
      choices: { type: "object", description: "Décisions par step.key ; équipement initial optionnel via equipment:class / equipment:background (mode et selections)" },
      choices_from: { type: "string", description: "Acteur source lisible ; ses choix enregistrés (valeurs d'avancement dnd5e, sorts) répondent aux étapes qu'ils désignent, après les mêmes contrôles qu'une décision. Choix explicites prioritaires ; aucun clonage." },
      hp: { type: "string", enum: ["avg", "max"], description: "Points de vie des étapes que la source (choices_from) n'a pas enregistrées" },
      folder: { type: "string", description: "Dossier cible optionnel (_id)" },
      apply: { type: "boolean", default: false, description: "Créer la fiche uniquement si toutes les décisions sont données" }
    } } },
  { name: "audit_translation", description: "Audit de traduction FR du monde et/ou des compendiums : champs restés en anglais (nom, description, activités, pages de journal, faces de cartes, résultats de tables, effets, objets des acteurs) avec UUID, champ, extrait, statut (anglais / mixte / inconnu ; « traduit » = traduction Babele) et correctif disponible (localize_actor). mode=coverage : part des entrées traduites par compendium / type de document. Heuristique mots-outils FR/EN + noms connus des compendiums traduits. Les compendiums complets sont lourds (≈ 40 s pour tout) : préférer 'packs'.",
    inputSchema: { type: "object", properties: {
      scope: { type: "string", enum: ["world", "packs", "all"], default: "world" },
      packs: { type: "array", items: { type: "string" }, description: "Compendiums à auditer (implique scope=packs)" },
      types: { type: "array", items: { type: "string" }, description: "Types de documents (Actor, Item, JournalEntry, RollTable, Cards, Scene, Playlist)" },
      categories: { type: "array", items: { type: "string", enum: ["nom", "description", "activite", "effet", "page", "carte", "resultat"] } },
      mode: { type: "string", enum: ["issues", "coverage"], default: "issues" },
      statuses: { type: "array", items: { type: "string", enum: ["anglais", "mixte", "inconnu", "fr", "traduit"] }, description: "Statuts à lister (défaut anglais + mixte)" },
      check_fixes: { type: "boolean", default: true, description: "Indiquer si localize_actor peut corriger (objets issus d'un compendium traduit)" },
      limit: { type: "number", default: 300 }, offset: { type: "number" } } } },
  { name: "search_text", description: "Recherche plein texte (sans accents ni casse) dans le monde et les compendiums (noms, descriptions, pages, résultats de tables, cartes, effets, activités, objets des acteurs ; versions FR traduites et d'origine). Renvoie UUID, document, chemin de dossier, champ, extrait.",
    inputSchema: { type: "object", required: ["query"], properties: {
      query: { type: "string" }, scope: { type: "string", enum: ["world", "packs", "all"], default: "all" },
      in: { type: "string", enum: ["all", "name", "text"], default: "all" },
      packs: { type: "array", items: { type: "string" } }, types: { type: "array", items: { type: "string" } },
      limit: { type: "number", default: 50 }, offset: { type: "number" } } } },
  { name: "find_references", description: "Références inverses d'un document (UUID) : où il est utilisé — liens @UUID dans les textes (monde et compendiums), objets d'acteurs copiés depuis lui (compendiumSource), jetons de scène, notes de carte, résultats de tables, effets (origin).",
    inputSchema: { type: "object", required: ["uuid"], properties: {
      uuid: { type: "string", description: "Ex. Compendium.dnd5e.spells24.Item.xxx, JournalEntry.abc, Actor.abc" },
      scope: { type: "string", enum: ["world", "packs", "all"], description: "Défaut : all pour un UUID de compendium, world sinon" },
      packs: { type: "array", items: { type: "string" } }, limit: { type: "number", default: 100 }, offset: { type: "number" } } } },
  ...TABLE_TOOLS, ...CARD_TOOLS,
  ...GM_TOOLS,   // GM-only tools are listed only for GM and assistant GM accounts.
];
// Existing legacy schema remains unchanged until explicitly selected at server boot.
export function stagedWorldMetadata(tool){
  const name=tool.name;
  if(!["gm_combat","gm_music","roll_table","cards","add_from_compendium","give_loot","gm_scene"].includes(name))return tool;
  const t=structuredClone(tool),p=t.inputSchema.properties;
  const note=" [NATIVE STAGING / RECETTE UNIQUEMENT: every mutation retains a receipt for operator reconciliation; no retry or fallback.]";
  t.description+=note;
  if(name==="gm_combat"){
    p.action.enum=["start","create","activate","status","add","remove","begin","next","previous","next_round","previous_round","initiative","initiative_all","set_initiative","end","delete"];
    p.combat={type:"string",description:"Exact combat ID"};
    p.combatants={type:"array",items:{type:"string"},description:"Exact combatant IDs"};
    p.combatant={type:"string",description:"Exact combatant ID"};
    p.initiative={type:"number",description:"New initiative"};
    p.confirm={type:"boolean",description:"Explicit approval of native end-combat confirmation"};
  }
  if(name==="gm_music"){
    p.action.enum=["list","play","stop","stop_all","next","previous","volume","repeat","cycle_mode"];
    p.repeat={type:"boolean"};
  }
  if(name==="roll_table"){p.action.enum=["draw","reset","show","roll"];p.mode.enum=["mj","prive"];p.mode.default="prive";p.chat.default=false;}
  if(name==="cards"){p.action.enum=[...p.action.enum,"flip"];p.face={type:["integer","null"],minimum:0};p.chat.default=false;p.cards.description="Exact card IDs; hidden faces are not exposed";}
  if(name==="add_from_compendium")t.description="Native staging: one explicit 2024 Item or world non-character Actor source UUID or scroll UUID, optional non-character target actor; no arbitrary overrides or class grants."+note;
  if(name==="give_loot")t.description+=" Native exact-source commit accepts one validated item at quantity 1; descriptive loot remains unchanged.";
  if(name==="gm_scene")t.description+=" Scene activation uses native staging; other scene actions are unchanged.";
  return t;
}
export const TOOLS = TOOL_DEFINITIONS.map(englishToolMetadata).map(t=>process.env.FOUNDRY_NATIVE_WORLD_STAGING==="1"?stagedWorldMetadata(t):t);

