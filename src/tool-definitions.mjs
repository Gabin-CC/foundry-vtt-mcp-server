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
    description: "Modifie des documents. Chaque update contient _id + les champs à changer en notation pointée, ex. {\"_id\":\"abc\",\"system.abilities.str.value\":10}. dry_run = aperçu avant/après ; sinon un instantané des valeurs d'origine est gardé (outil snapshots pour restaurer).",
    inputSchema: { type: "object", required: ["type", "updates"], properties: {
      type: typeProp, pack: packProp, parent: parentProp, updates: { type: "array", items: { type: "object" } },
      dry_run: { type: "boolean", description: "Aperçu avant/après de chaque champ, sans rien modifier" } } } },
  { name: "delete_documents", description: "Supprime des documents. Un instantané complet est gardé côté serveur (restauration : outil snapshots).",
    inputSchema: { type: "object", required: ["type", "ids"], properties: {
      type: typeProp, pack: packProp, parent: parentProp, ids: { type: "array", items: { type: "string" } },
      dry_run: { type: "boolean", description: "Liste ce qui serait supprimé, sans supprimer" } } } },
  { name: "snapshots", description: "Instantanés de restauration pris automatiquement avant les mises à jour, suppressions, traductions et progressions de personnage. list (les plus récents), show (détail avant/après), restore (dry_run pour un aperçu ; restauration annulable). Une progression ne peut être restaurée si la fiche a été modifiée depuis.",
    inputSchema: { type: "object", properties: {
      action: { type: "string", enum: ["list", "show", "restore"], default: "list" }, id: { type: "string", description: "Identifiant de l'instantané (show/restore)" },
      dry_run: { type: "boolean", description: "restore : aperçu sans rien modifier" }, tool: { type: "string", description: "list : filtrer par outil d'origine" },
      limit: { type: "number", default: 30 } } } },
  { name: "actor_sheet", description: "Fiche calculée d'un personnage/PNJ (niveau, maîtrise, caracs+mods, CA estimée, PV (maximum enregistré, calculé depuis les jets, ou estimation signalée), vitesse, compétences, maîtrises d'armes, DD/attaque de sort, emplacements, sorts, objets et aptitudes avec leurs utilisations restantes/max et leurs _id).",
    inputSchema: { type: "object", required: ["actor"], properties: { actor: { type: "string", description: "Nom ou _id de l'acteur" },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (calculs du MCP) (données préparées par dnd5e et lues par un client Foundry sans navigateur : caractéristiques, sauvegardes, compétences avec totaux et passifs, CA, PV, vitesses, sens, incantation, emplacements, ressources, utilisations ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." } } } },
  { name: "roll", description: "Lance des dés et poste le résultat dans le chat Foundry. Formules : 1d20+5, 2d20kh1+3 (avantage), 2d20kl1 (désavantage), 8d6, 4d6kh3...",
    inputSchema: { type: "object", required: ["formula"], properties: {
      formula: { type: "string" }, flavor: { type: "string", description: "Libellé du jet" },
      actor: { type: "string", description: "Personnage qui lance (nom ou _id), optionnel" },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (dés du MCP) (jet Foundry/dnd5e, données @ de l'acteur possédé ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "check", description: "Test de caractéristique, sauvegarde, compétence ou initiative pour un acteur (bonus calculés), posté dans le chat.",
    inputSchema: { type: "object", required: ["actor", "kind"], properties: {
      actor: { type: "string" }, kind: { type: "string", enum: ["ability", "save", "skill", "tool", "initiative"] },
      key: { type: "string", description: "Carac (str,dex,con,int,wis,cha) ou compétence (acr,ani,arc,ath,dec,his,ins,itm,inv,med,nat,prc,prf,per,rel,slt,ste,sur)" },
      ability: { type: "string", description: "engine native : caractéristique à utiliser pour un test de compétence ou d'outil (sinon celle de dnd5e)" },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (bonus calculés par le MCP) (Actor5e#rollAbilityCheck / rollSavingThrow / rollSkill / rollToolCheck sans fenêtre, initiative pour les combattants du combat actif ; kind tool : clé d'outil dnd5e ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." },
      advantage: { type: "boolean" }, disadvantage: { type: "boolean" },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "use_item", description: "Utilise un objet/sort/aptitude d'un acteur : lance l'attaque et les dégâts/soins, indique le DD de sauvegarde, consomme emplacement de sort / utilisation / quantité, et poste la carte dans le chat.",
    inputSchema: { type: "object", required: ["actor", "item"], properties: {
      actor: { type: "string" }, item: { type: "string", description: "Nom ou _id de l'objet/sort sur l'acteur" },
      activity: { type: "string", description: "Nom ou _id de l'activité si l'objet en a plusieurs" },
      slot_level: { type: "number", description: "Niveau d'emplacement (sort lancé à plus haut niveau, ou activité qui dépense un emplacement de sort)" },
      slot: { type: "string", description: "engine native : clé d'emplacement dnd5e (spell1…spell9, pact) parmi ceux que dnd5e propose pour ce sort" },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (calculs du MCP) (Activity#use de dnd5e sans fenêtre : consommation, emplacements, concentration, carte de chat ; puis attaque, dégâts, soins ou jets de sauvegarde des cibles possédées par les méthodes de l'activité ; proposition à valider avec apply_damage engine native ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." },
      advantage: { type: "boolean" }, disadvantage: { type: "boolean" }, versatile: { type: "boolean", description: "Arme polyvalente à deux mains" },
      consume: { type: "boolean", default: true, description: "Consommer emplacement/utilisation/quantité" },
      target: { type: "string", description: "Cible (texte libre affiché dans le chat)" },
      targets: { type: "array", items: { type: "string" }, description: "Jetons ciblés : UUID (Scene.x.Token.y), _id ou nom d'un jeton de la scène active ou de celle du combat en cours (un _id est aussi cherché sur les autres scènes), ou Actor.x. Calcule touché/raté (CA), sauvegarde de chaque cible, dégâts (résistances, immunités, vulnérabilités), soins et effets/états de l'activité, et renvoie une proposition à valider avec apply_damage." },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "apply_damage", description: "Validation de use_item avec cibles : applique la proposition (dégâts avec PV temporaires d'abord, soins plafonnés au max, PV temporaires, effets/états de l'activité copiés sur la cible comme le bouton du chat de dnd5e). Jetons non liés : modifie le jeton seul. 'manual' applique des valeurs libres sans proposition.",
    inputSchema: { type: "object", properties: {
      proposal: { type: "string", description: "Identifiant 'proposition' renvoyé par use_item" },
      targets: { type: "array", items: { type: "string" }, description: "Limiter à ces cibles (UUID ou nom)" },
      overrides: { type: "array", items: { type: "object", properties: { target: { type: "string" }, damage: { type: "number" }, healing: { type: "number" }, temp: { type: "number" },
        multiplier: { type: "number", description: "Ex. 0.5 (moitié), 0 (aucun dégât), 2" }, effects: { type: "boolean" } } } },
      manual: { type: "array", items: { type: "object", properties: { target: { type: "string" }, damage: { type: "number" }, healing: { type: "number" }, temp: { type: "number" },
        damage_type: { type: "string", description: "engine native : type de dégâts dnd5e (résistances, immunités et vulnérabilités appliquées par dnd5e) ; sans type, dégâts bruts" } } } },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (Actor5e#applyDamage avec les dégâts et options de la carte de dnd5e, effets par le plateau d'effets ; Foundry décide qui peut modifier chaque cible ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." },
      force: { type: "boolean", description: "Réappliquer une proposition déjà appliquée" },
      chat: { type: "boolean", default: true }, mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "rest", description: "Applique les bénéfices de repos D&D 2024 pris en charge : repos long (PV, emplacements, utilisations, tous les dés de vie de classe dépensés, réduction de l’épuisement si renseigné) ou court (emplacements de pacte, utilisations sr). Exige au moins 1 PV. Dépense facultative de dés de vie par classe au repos court ; arrêt aux PV max. apply=false simule sans jet ni écriture. Le repos long refuse un maximum de PV non vérifiable. Durée non suivie.",
    inputSchema: { type: "object", required: ["actor", "type"], properties: { actor: { type: "string" }, type: { type: "string", enum: ["long", "court"] },
      hit_dice: { type: "array", maxItems: 20, items: { type: "string" }, description: "Identifiants des classes possédées, dans l’ordre des dés à dépenser au repos court ; un identifiant par dé." },
      apply: { type: "boolean", default: true, description: "false : aperçu sans jet ni écriture ; true par défaut pour compatibilité." },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (Actor5e#shortRest / longRest sans fenêtre : PV, dés de vie, emplacements, ressources, utilisations, épuisement et effets expirés par dnd5e ; dés de vie lancés par Actor5e#rollHitDie ; instantané avant écriture ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." },
      mode: { type: "string", enum: ["public", "mj", "aveugle", "prive"], default: "public" } } } },
  { name: "list_packs", description: "Liste les compendiums disponibles (id, nom, type, nombre d'entrées, traduction FR dispo).",
    inputSchema: { type: "object", properties: { type: { type: "string", description: "Filtrer par type : Item, Actor, JournalEntry, RollTable..." } } } },
  { name: "diagnose_2024_sources", description: "Diagnostic strictement en lecture seule : compare le journal exact des listes de sorts PHB 2024, leur interprétation par le moteur d'avancement et les propriétaires déclarés des compendiums. Aucun acteur modifié.",
    inputSchema: { type: "object", properties: {} } },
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
  { name: "advance", description: "Montée de niveau / import avec l'assistant d'avancement de dnd5e (comme dans Foundry) : importe une classe, sous-classe, espèce, historique ou don depuis un compendium (source) ou fait monter une classe déjà présente (item) jusqu'à 'level'. Applique automatiquement aptitudes accordées, maîtrises, PV, sorts de domaine, sous-classe… Si des choix sont nécessaires, renvoie 'choix_requis' (id + options) : rappelle l'outil avec choices = { \"<id>\": valeur }. Valeurs : Trait → [\"skills:ins\", ...] ; AbilityScoreImprovement → {\"wis\":2} ou {\"feat\":\"<uuid>\"} ; ItemChoice → [\"<uuid>\", ...] (+ \"<id>:ability\": \"wis\" pour les sorts) ; Subclass → \"<uuid>\" ; Size → \"med\". Par défaut, une classe qui prépare ses sorts après un repos long (Clerc, Druide, Paladin, Rôdeur 2024) reçoit toute sa liste de sorts accessible en non préparé. Les choix du joueur sont toujours demandés, jamais remplis au hasard ; lancer validate_actor ensuite.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (gestionnaire d'avancement dnd5e installé, exécuté par un client Foundry sans navigateur ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1). native : un seul avancement par appel, depuis un source.uuid de compendium ou une classe possédée (item) avec le niveau suivant explicite ; répondre aux choix avec step.key et la forme de décision renvoyée ; aperçu par défaut, apply=true pour écrire. Le grimoire de classe est fourni à part." },
      actor: { type: "string" },
      source: { type: "object", description: "Objet à importer : {pack, id}, {pack, name} ou {uuid} (y compris objets du monde \"Item.<id>\")", properties: { pack: { type: "string" }, id: { type: "string" }, name: { type: "string" }, uuid: { type: "string" } } },
      item: { type: "string", description: "Classe déjà présente sur l'acteur (nom ou _id) à faire monter" },
      level: { type: "number", description: "Niveau de classe visé (défaut : niveau actuel + 1, ou 1 pour un import)" },
      replay_from: { type: "string", description: "Acteur source (ID de préférence) : rejoue ses choix d'avancement enregistrés sur la même classe officielle ; pour un acteur vierge, restaure aussi les caractéristiques avant la montée de niveau. Les choix absents restent demandés." },
      choices_from: { type: "string", description: "native : acteur source lisible et distinct ; ses choix enregistrés (valeurs d'avancement dnd5e) répondent aux étapes qu'ils désignent, après les mêmes contrôles qu'une décision ; le reste est demandé." },
      skip_starting_equipment: { type: "boolean", description: "Ne pas ajouter l'équipement de départ de l'avancement ; réservé à une reconstruction qui réimporte ensuite l'inventaire source." },
      choices: { type: "object" }, hp: { type: "string", enum: ["avg", "max"], default: "avg" },
      apply: { type: "boolean", default: true, description: "false : simulation strictement sans écriture, y compris pour les réparations d'anciens marqueurs ; le comportement historique applique par défaut" },
      spells: { type: "string", enum: ["none", "all"], default: "none", description: "'all' : ajoute tous les sorts de la classe accessibles (liste construite depuis tous les compendiums installés) et demande sorts mineurs (choices['spells:cantrips']) et sorts préparés (choices['spells:prepared'])" },
      class_spell_list: { type: "boolean", default: true, description: "Par défaut (true) : Clerc, Druide, Paladin et Rôdeur 2024 reçoivent toute leur liste de sorts de classe accessible en non préparé (ils changent leurs sorts préparés après un repos long, PHB 2024) ; false seulement pour une étape intermédiaire" } } } },
  { name: "progress_actor", description: "Point d’entrée de progression D&D 2024 : classe unique, classe existante d’un personnage multiclasse, ou nouvelle classe secondaire. Avec item, class_source ou spells=selected, progresse exactement d’un niveau. Sans ces paramètres, conserve la progression historique d’une classe unique. Simulation par défaut, choix explicites et instantané récupérable.",
    inputSchema: { type: "object", required: ["actor", "level"], properties: {
      actor: { type: "string", description: "Identifiant ou nom exact du personnage existant" },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (un niveau de classe par appel, exécuté par le gestionnaire d'avancement dnd5e ; choix par step.key ; puis décisions de grimoire à donner à complete_actor engine native ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." },
      item: { type: "string", description: "Identifiant exact de la classe existante ; exclusif avec class_source." },
      class_source: { type: "string", description: "UUID exact de la nouvelle classe secondaire 2024 ; exclusif avec item." },
      spells: { type: "string", enum: ["none", "selected"], default: "none", description: "selected : choix de sorts vérifiés pour cette classe uniquement." },
      level: { type: "integer", minimum: 1, maximum: 20, description: "Niveau cible de la classe ; exactement le niveau suivant en mode explicite, sinon niveau supérieur pour une classe unique." },
      choices: { type: "object", description: "Choix exacts de la simulation, y compris spells:cantrips, spells:prepared, spells:spellbook et spells:replace lorsque pris en charge." },
      choices_from: { type: "string", description: "Acteur source distinct et lisible. legacy : récupère les choix prouvés pour le niveau de la classe sélectionnée, sans déduire la chronologie multiclasse. native : ses choix enregistrés (valeurs d'avancement dnd5e, sorts) répondent aux étapes qu'ils désignent, après les mêmes contrôles qu'une décision." },
      hp: { type: "string", enum: ["avg", "max"], default: "avg" },
      apply: { type: "boolean", default: false, description: "Appliquer à la fiche existante uniquement une fois tous les choix vérifiés" }
    } } },
  { name: "multiclass_actor", description: "Ajoute une classe secondaire D&D 2024 ou fait progresser l'une des classes existantes d'un personnage multiclasse : vérifie les prérequis (13+), les éditions et la limite de niveau 20. Un niveau par appel, simulation sans écriture par défaut, choix explicites et instantané récupérable avant application. spells=selected vérifie les sorts de classe 2024, y compris ceux d'une sous-classe lanceuse tierce officielle déjà présente et leurs remplacements explicites. La classe qui progresse reçoit aussi, si elle prépare après un repos long (Clerc, Druide, Paladin, Rôdeur), toute sa liste accessible en non préparé (niveau de sort limité aux emplacements de CETTE classe).",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Personnage existant, nom ou identifiant" },
      class_source: { type: "string", description: "UUID exact d'une nouvelle classe de compendium D&D 2024 ; exclusif avec item" },
      item: { type: "string", description: "Identifiant de classe embarquée à augmenter ; exclusif avec class_source" },
      level: { type: "integer", minimum: 1, maximum: 20, description: "Niveau cible dans la classe choisie, exactement un niveau après l'actuel (ou 1 si nouvelle classe)" },
      choices: { type: "object", description: "Choix exacts demandés pendant la simulation ; pour spells=selected : spells:cantrips, spells:prepared, spells:spellbook (Magicien) et spells:replace (sous-classe lanceuse tierce officielle, [{kind:'cantrip'|'prepared', from:'ID possédé', to:'UUID officiel'}])" },
      spells: { type: "string", enum: ["none", "selected"], default: "none", description: "none : aucune sélection de sorts ; selected : choix stricts et validés pour la seule classe qui progresse" },
      hp: { type: "string", enum: ["avg", "max"], default: "avg" },
      apply: { type: "boolean", default: false, description: "false : simulation sans écriture ; true : appliquer avec instantané de récupération" }
    } } },
  { name: "edit_actor", description: "Modifie l’équipement porté, les quantités d’inventaire existantes et les sorts de classe préparés après un repos long (classes compatibles, limites propres à chaque classe). Simulation sans écriture par défaut ; vérifie les maîtrises, le bouclier et les armes à deux mains, les sorts possédés, l'édition et le maximum préparé. apply=true sauvegarde l'état avant les changements pour une restauration via snapshots.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Nom ou identifiant du personnage existant" },
      equipment: { type: "object", description: "Objet de l'inventaire par _id vers true=porter / false=retirer (fournir le retrait de l'ancien équipement dans le même appel)" , additionalProperties: { type: "boolean" } },
      prepared_spells: { type: "object", description: "Sort possédé par _id vers true=préparer / false=ne plus préparer ; listes de Clerc, Druide, Magicien, Paladin et Rôdeur, un échange maximum pour Paladin/Rôdeur par appel. Le repos long doit avoir eu lieu ; les sorts toujours préparés sont immuables" , additionalProperties: { type: "boolean" } },
      quantities: { type: "object", description: "Quantité entière positive par identifiant d’objet possédé ; seuls les MJ peuvent augmenter le stock ; ni suppression du dernier objet ni modification des conteneurs.", additionalProperties: { type: "integer", minimum: 1 } },
      apply: { type: "boolean", default: false, description: "false par défaut : simulation ; true : appliquer avec instantané de récupération" }
    } } },
  { name: "validate_actor", description: "Audite une fiche D&D 2024 sans aucune écriture : niveaux, provenance officielle, limites de sorts, sorts de sous-classe, choix de progression (classes, sous-classes, espèces, historiques, dons, niveau d'obtention vérifiable et grants obligatoires) et conflits d'équipement. Distingue erreurs prouvées, avertissements et éléments historiques non vérifiables ; ne certifie pas la conformité globale. Signale aussi ce qui MANQUE (missing_entitlement : aptitude, ressource, choix ou liste de sorts dus et absents) ; complete_actor le corrige.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Nom ou identifiant de la fiche à examiner (lecture seule)" }
    } } },
  { name: "complete_actor", description: "Complète une fiche D&D 2024 existante avec tout ce que les règles lui accordent à son niveau et qui manque : liste complète des sorts de classe en non préparé (Clerc, Druide, Paladin, Rôdeur), aptitudes de classe/sous-classe dues et absentes, choix dus non faits (manœuvres, manifestations, maîtrises d'outil ou de compétence…), utilisations liées à un dé de ressource. Simulation sans écriture par défaut ; les choix du joueur sont demandés (choix_requis), jamais inventés ; apply=true crée un instantané récupérable.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Nom ou identifiant de la fiche" },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (grimoire de classe calculé par dnd5e : listes de sorts enregistrées, niveaux accessibles, formule et décompte des sorts préparés ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1). native : choix spellbook:<classe>:cantrips / :prepared (listes d'identifiants de sorts)." },
      choices: { type: "object", description: "Choix demandés pendant la simulation (identifiant → valeur)" },
      choices_from: { type: "string", description: "native : acteur source lisible et distinct ; ses sorts de la même classe répondent aux décisions de grimoire lorsqu'ils en désignent exactement le nombre demandé." },
      apply: { type: "boolean", default: false, description: "false : simulation ; true : appliquer avec instantané" }
    } } },
  { name: "migration_blueprint_2024", description: "Prépare sans écriture la conversion d'une fiche 2014, 2024 ou mixte vers D&D 2024, y compris multiclassée. Propose les UUID des classes, sous-classes, espèces et historiques officiels 2024 par identité ; distingue les imports du monde non certifiés, les changements d'édition attendus et les décisions d'avancement, sorts et équipement à reprendre. Ne crée aucune fiche.",
    inputSchema: { type: "object", required: ["actor"], properties: {
      actor: { type: "string", description: "Nom ou identifiant de la fiche d'origine (lecture seule)" },
      solve_abilities: { type: "boolean", default: false, description: "Recherche en lecture seule une progression compatible avec les scores finaux et les dons pris en charge, sans prétendre retrouver l’historique." },
      ability_method: { type: "string", enum: ["any","point_buy","standard_array","possible_rolled_scores"], default: "any" },
      class_order: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20, description: "Ordre explicite des identifiants de classe, un par niveau de personnage ; conserve les totaux de l'original." },
      source_choices: { type: "object", additionalProperties: { type: "string" }, description: "UUID 2024 exact par ID de classe, espèce ou historique de l'original ; résout les sources ambiguës." },
      abilities: { type: "object", description: "Six caractéristiques initiales explicitement choisies, avant l'historique." },
      target_name: { type: "string", description: "Nom prévu pour le nouvel acteur (aucune création)." },
      folder: { type: "string", description: "Dossier cible prévu." }
    } } },
  { name: "advancement_blueprint", description: "Inspecte un acteur à classe unique et renvoie sa classe/source, ses choix d'avancement réellement enregistrés et ses caractéristiques avant progression de classe, sans rien modifier. Les équipements et sorts non enregistrés comme choix restent à contrôler.",
    inputSchema: { type: "object", required: ["actor"], properties: { actor: { type: "string" } } } },
  { name: "compare_actors", description: "Compare deux fiches calculées (niveaux, PV, caractéristiques, sorts, inventaire, aptitudes, ressources) sans modifier les acteurs. Une comparaison structurelle ne remplace pas l'audit des règles.",
    inputSchema: { type: "object", required: ["source", "target"], properties: { source: { type: "string" }, target: { type: "string" } } } },
  { name: "rebuild_actor", description: "Reconstruit une fiche à classe unique de zéro depuis une fiche source : relit les décisions de classe/espèce/historique, les rejoue depuis les compendiums, puis réconcilie sorts, équipement et récompenses. Aperçu sans écriture par défaut ; apply=true crée une nouvelle fiche et renvoie un rapport d'écarts. Les choix impossibles à retrouver bloquent l'application.",
    inputSchema: { type: "object", required: ["source", "name"], properties: {
      source: { type: "string", description: "Acteur source (identifiant recommandé)" },
      name: { type: "string", description: "Nom de la nouvelle fiche ; doit être unique" },
      apply: { type: "boolean", default: false, description: "Créer réellement la fiche ; par défaut, uniquement planifier" },
      choices: { type: "object", description: "Choix manquants fournis explicitement (identifiant d'avancement vers valeur)" },
      hp: { type: "string", enum: ["avg", "max"], description: "Mode de PV si non enregistré sur la source" },
      folder: { type: "string", description: "Dossier cible optionnel, sinon même dossier que l'acteur source" }
    } } },
  { name: "build_actor", description: "Crée un personnage D&D 2024 sans fiche source : simulation des avancements et choix obligatoires, puis création séparée avec équipement de départ porté. spells=selected exige les UUID exacts des sorts de classe autorisés ; spells=all conserve l'import exhaustif historique (sans garantie de conformité). La fiche créée reçoit tout ce que les règles accordent (aptitudes, ressources, choix demandés, et liste complète de sorts de classe en non préparé pour Clerc, Druide, Paladin, Rôdeur) ; lancer validate_actor ensuite.",
    inputSchema: { type: "object", required: ["name"], properties: {
      name: { type: "string", description: "Nom unique de la nouvelle fiche" },
      engine: { type: "string", enum: ["legacy", "native"], description: "Moteur : native (par défaut quand le service l'active, FOUNDRY_NATIVE_ADVANCEMENT=1) ou legacy (espèce, historique, classe et niveaux appliqués par le gestionnaire d'avancement dnd5e, puis grimoire ; aperçu sur des clones en mémoire, apply=true crée la fiche et rejoue les mêmes choix ; désactivé sauf FOUNDRY_NATIVE_ADVANCEMENT=1)." },
      class_source: { type: "string", description: "UUID Compendium de la classe 2024" },
      species_source: { type: "string", description: "UUID Compendium de l'espèce 2024" },
      background_source: { type: "string", description: "UUID Compendium de l'historique 2024" },
      level: { type: "integer", minimum: 1, maximum: 20, default: 1 },
      abilities: { type: "object", description: "Valeurs des 6 caractéristiques avant les augmentations d'historique", properties: {
        str: { type: "integer" }, dex: { type: "integer" }, con: { type: "integer" },
        int: { type: "integer" }, wis: { type: "integer" }, cha: { type: "integer" }
      } },
      choices: { type: "object", description: "Choix des avancements et de l'équipement (identifiant vers valeur)" },
      choices_from: { type: "string", description: "Acteur source lisible. legacy : récupérer uniquement les choix enregistrés compatibles avec les avancements 2024. native : ses choix enregistrés (valeurs d'avancement dnd5e, sorts) répondent aux étapes qu'ils désignent, après les mêmes contrôles qu'une décision. Choix explicites prioritaires ; aucun clonage." },
      hp: { type: "string", enum: ["avg", "max"], default: "avg" },
      spells: { type: "string", enum: ["none", "selected", "all"], default: "none", description: "none = aucun sort de classe sélectionné ; selected = sélectionner exactement les UUID officiels 2024 dans choices['spells:prepared'] et choices['spells:cantrips'] (Magicien : aussi choices['spells:spellbook'], sorts appris non préparés du grimoire) ; all = importer toute la liste historique" },
      auto_equip: { type: "boolean", default: true, description: "Équiper automatiquement une armure, un bouclier compatible et une arme principale parmi les objets de départ" },
      folder: { type: "string", description: "Dossier cible optionnel" },
      apply: { type: "boolean", default: false, description: "Créer la fiche uniquement si tous les paramètres et choix sont résolus" }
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
export const TOOLS = TOOL_DEFINITIONS.map(englishToolMetadata);

