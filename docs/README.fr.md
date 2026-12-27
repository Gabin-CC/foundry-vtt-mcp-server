# Foundry VTT MCP Server — Guide français

> Ce guide français est conservé pendant la migration. La [documentation anglaise principale](../README.md) est la référence pour les fonctionnalités et les instructions de sécurité les plus récentes, notamment OAuth.

Serveur [MCP](https://modelcontextprotocol.io) **sans navigateur** pour [Foundry VTT](https://foundryvtt.com) (v13 / v14), pensé pour le système **dnd5e**.
Chaque joueur s'y connecte avec **son propre compte Foundry** (HTTP Basic auth) et agit avec **ses droits Foundry** : un joueur ne peut modifier que ses fiches, le MJ peut tout faire.

*[English below](#english)*

---

## Pourquoi ?

Les autres ponts MCP ↔ Foundry passent par un module qui tourne **dans le navigateur du MJ** : sans onglet MJ ouvert, rien ne marche.
Ici, le serveur se connecte directement à Foundry comme le ferait un navigateur (login `/join` + socket.io). Il suffit que le monde soit lancé.

```
Claude (CLI / Desktop) ──HTTPS + Basic auth──▶ foundry-vtt-mcp-server ──socket.io──▶ Foundry VTT
                                               (même machine que Foundry)
```

## Outils

| Outil | Rôle |
|---|---|
| `world_info` | Monde, compte connecté, utilisateurs |
| `list_documents` / `get_document` | Lire acteurs, objets, journaux, scènes… (filtres, champs, sous-chemins). `list_documents` est paginé : ordre stable par `_id`, `total`, `next_cursor` / `next_offset` (`cursor` ou `offset` pour la page suivante). Pour `ChatMessage`, `since_timestamp` (ms Unix inclusifs) active l'ordre `timestamp`, puis `_id`, et ajoute `latest_timestamp` ; la classe `FoundrySession` entretient un cache du chat alimenté par les événements socket, avec une resynchronisation complète toutes les 15 s par défaut (`CHAT_CACHE_MAX_AGE_MS`). |
| `next_page` | Suite d'une réponse trop grosse : au lieu d'être tronquée, elle est découpée en pages JSON valides (`curseur_suivant`) |
| `create_documents` / `update_documents` / `delete_documents` | CRUD générique, y compris documents embarqués (`parent: "Actor.<id>"`). `dry_run` : aperçu avant/après champ par champ (ou liste de ce qui serait supprimé) |
| `snapshots` | Instantanés pris automatiquement avant `update_documents`, `delete_documents` et `localize_actor` (valeurs d'origine des champs modifiés, documents supprimés entiers) : `list`, `show`, `restore` avec `dry_run=true` (aperçu consultatif uniquement ; restauration en ligne refusée). Fichiers JSON dans `data/snapshots` (rétention habituelle 500/90 jours ; preuves non finalisées et témoins en attente préservés) |
| `search_text` | Recherche plein texte (sans accents) monde + compendiums, versions FR et d'origine : UUID, document, chemin de dossier, champ, extrait. Le corpus est mis en cache 10 min **par session authentifiée et par rôle** : une reconnexion du même utilisateur après modification des droits ne récupère pas le contenu MJ précédemment mémorisé. Le cache reste disponible entre appels de la même session. |
| `find_references` | Où un document est utilisé : liens `@UUID` dans les textes, objets copiés depuis lui (`compendiumSource`), jetons, notes de carte, résultats de tables, origines d'effets |
| `audit_translation` | Audit de traduction FR (monde et/ou compendiums, traductions Babele comprises) : champs restés en anglais (nom, description, activités, effets, pages, cartes, résultats de tables, objets des acteurs) avec UUID, champ, extrait, statut et correctif (`localize_actor`) ; `mode: "coverage"` = part des entrées traduites par compendium |
| `roll_table` | Tirage sur une table (monde ou compendium, traduite) comme Foundry : formule, tirage sans remise, tables imbriquées, carte dans le chat optionnelle ; `show`, `reset` |
| `cards` | Cartes : `list`, `draw`, `deal`, `pass`, `discard`, `shuffle`, `recall` (mêmes opérations que le client Foundry) |
| `actor_sheet` | Fiche telle que dnd5e la prépare (moteur natif) : niveau, maîtrise, caractéristiques, CA, PV, compétences, incantation, emplacements, sorts, objets, ressources, états |
| `validate_actor` | Audit **en lecture seule** sur les données préparées par dnd5e : avertissements de dnd5e, sorts préparés au-delà du maximum, ce qui manque au grimoire (`missing_entitlement`) |
| `complete_actor` | Complète le grimoire de classe d'après dnd5e ; décisions du joueur demandées, jamais inventées |
| `advance` | Un avancement (import de classe, sous-classe, espèce, historique, don, ou niveau suivant) par le gestionnaire d'avancement de dnd5e |
| `progress_actor` | Un niveau de classe par appel (classe existante ou nouvelle classe, multiclasse comprise) par le gestionnaire d'avancement de dnd5e ; simulation par défaut, instantané avant écriture |
| `edit_actor` | Équipement porté, quantités et sorts préparés par les documents d'objet de dnd5e : simulation sur un clone, instantané de récupération |
| `build_actor` | Construit une nouvelle fiche par le gestionnaire d'avancement de dnd5e (espèce, historique, classe, niveaux, grimoire) ; **simulation par défaut** ; `choices_from` reprend les choix d'une autre fiche |
| `compare_actors` | Compare les données préparées par dnd5e de deux fiches (lecture seule) |
| `give_loot` | Aperçu par défaut, pièces et objets simples compris. Seul `apply: true` applique le butin. |
| `roll` | Jet de dés lancé par Foundry/dnd5e et posté dans le chat (`2d20kh1+5`, `8d6`, `4d6kh3`…) |
| `check` | Test de caractéristique, sauvegarde, compétence, outil ou initiative lancé par dnd5e |
| `use_item` | Utilise une activité avec `Activity#use` de dnd5e (consommation, emplacements, concentration, carte de chat, jets de l'activité). Avec `targets` (UUID de jetons `Scene.x.Token.y`, nom de jeton de la scène active ou `Actor.x`) : résultat par cible donné par dnd5e → **proposition** à valider |
| `apply_damage` | Applique une proposition de `use_item` avec `Actor5e#applyDamage` et le plateau d'effets de dnd5e (tout, un sous-ensemble, `overrides` : `multiplier`, `effects`) ou des valeurs libres (`manual`, `damage_type`) |
| `rest` | Repos court / long exécuté par dnd5e (dés de vie par `Actor5e#rollHitDie`) ; aperçu avec `apply: false` ; instantané |
| `list_packs` / `search_compendium` / `get_compendium_entry` | Compendiums, recherche en **français ou anglais** |
| `add_from_compendium` | Ajoute sorts, objets, classe (avec niveaux et PV), espèce, historique… à un acteur, ou importe dans le monde |
| `localize_actor` | Traduit les objets d'un acteur d'après leur compendium d'origine (comme la traduction d'acteur de Babele) et convertit pieds/livres en mètres/kg si l'option métrique de dnd5e est active |
| `upload_file` | Envoie une image / un son (base64 ou URL HTTPS explicitement autorisée via `UPLOAD_ALLOWED_ORIGINS`) |
| `send_chat` | Message dans le chat, au nom d'un personnage, chuchotements |

### Outils de MJ (comptes MJ et assistant MJ uniquement)

| Outil | Rôle |
|---|---|
| `gm_scene` | lister les scènes, activer une scène, amener les joueurs sur une scène, régler l'obscurité |
| `gm_music` | lister les playlists, lancer / arrêter une playlist ou un morceau, régler le volume, tout arrêter |
| `gm_show` | montrer une image (fenêtre chez les joueurs), un journal / une page de journal, ou amener sur une scène ; `users` choisit les destinataires ; `preview` donne un aperçu (contenu, image, jetons, qui peut déjà lire) sans rien montrer |
| `gm_permissions` | ce que chaque joueur peut voir d'un document (niveau, titre visible, contenu lisible, modifiable ; pages d'un journal ; compendiums selon le rôle) |
| `gm_tile` | poser une image sur le plateau (tuile) |
| `gm_token` | lister, poser, déplacer, cacher, montrer, retirer des jetons |
| `gm_combat` | démarrer un combat avec les jetons de la scène, tour suivant / précédent, état, fin |
| `gm_pause` | mettre la partie en pause / la reprendre |
| `gm_check_ids` | contrôle (et corrige avec `apply`) les identifiants invalides des objets — compendiums du monde, objets du monde, fiches |
| `gm_sync_items` | synchronise les objets d'une fiche avec leur compendium d'origine : ajoute les effets, activités et avancements manquants (simulation par défaut, `apply` écrit, instantané de restauration) |
| `gm_patch_items` | applique les correctifs de données de compendium (Lame retentissante, Lame des flammes vertes : attaque d'arme) à un acteur ou à un compendium |
- `gm_check_ids` : contrôle (et corrige avec `apply`) les identifiants invalides des objets — compendiums du monde, objets du monde, fiches. Foundry v14 rejette côté navigateur tout objet dont un avancement, une activité ou un effet n'a pas un identifiant de 16 caractères alphanumériques : l'objet disparaît alors de la fiche. Les objets importés ou ajoutés par le MCP sont corrigés automatiquement (`create_documents` inclus).
- `gm_sync_items` : pour chaque objet d'une fiche, compare avec `_stats.compendiumSource` et signale (ou ajoute, `apply`) les effets, activités et avancements manquants. `item`, `only` et `pack` limitent la portée ; un instantané de restauration est gardé.
- `gm_patch_items` : applique les correctifs de structure de `src/patches.mjs` (entrées de compendium incomplètes) à un acteur (`actor`), à tous, ou à un compendium du monde (`pack`). Les mêmes correctifs sont appliqués automatiquement à la création d'un objet par `create_documents` et `add_from_compendium`.

- Les objets créés par le MCP sont assainis (identifiants de 16 caractères, références d'effets re-pointées) et les entrées de compendium à structure incomplète sont corrigées (`src/patches.mjs`) : Lame retentissante et Lame des flammes vertes reçoivent leur attaque d'arme au lieu de dégâts « on hit » sans jet.
- `search_compendium` et `add_from_compendium` privilégient les entrées 2024 (option `rules: "2024"` pour forcer la version 2024 d'un compendium).

**Connexion** : l'écran de connexion de Foundry grise les comptes déjà actifs. Le serveur relâche donc sa connexion
10 s après le dernier appel (`IDLE_SECONDS`) pour que le joueur puisse revenir dans son navigateur. Le MCP fonctionne
même quand le joueur est connecté.


Les jets peuvent être publics, `mj`, `aveugle` ou `prive`.

**Traduction FR** : si le module [`dnd5e_fr-FR`](https://foundryvtt.com/packages/dnd5e_fr-FR) est installé, les noms et descriptions des compendiums sont traduits (recherche et import).

### Moteur natif (personnages et actions de jeu)

Les outils de personnage et les actions de jeu exécutent **le système dnd5e lui-même** dans un client Foundry sans
navigateur (cœur Foundry, dnd5e et modules autorisés, chargés depuis le serveur Foundry dans Node.js/jsdom), avec la
session Foundry de l'utilisateur. Le MCP valide les arguments, applique les droits et le ciblage, prend les
instantanés et met en forme ; dnd5e fait le reste. Il n'existe plus d'autre moteur : depuis le retrait des calculs du
MCP (Native First, phase P7, 2026-12-09), ces outils n'ont plus de paramètre `engine` et **échouent explicitement si
le client natif est désactivé** (`FOUNDRY_NATIVE_ADVANCEMENT=1` requis).

- `advance` : un avancement par appel (`source.uuid` d'un compendium, ou `item` + `level` pour le niveau suivant d'une
  classe possédée). Les décisions demandées par dnd5e sont renvoyées (`decision_required`, `step.key`) ; aperçu par
  défaut sur un clone en mémoire, `apply: true` écrit avec instantané.
- `progress_actor` : un niveau de classe par appel (classe existante via `item`, ou nouvelle classe, multiclasse
  comprise, via `class_source`) ; après écriture, renvoie les décisions de grimoire à donner à `complete_actor`.
- `build_actor` : espèce, historique, classe et niveaux appliqués par le gestionnaire d'avancement de dnd5e, puis
  grimoire ; aperçu sur clones en mémoire, `apply: true` crée la fiche et rejoue les mêmes décisions.
- `complete_actor` : grimoire de classe d'après dnd5e (listes de sorts enregistrées, niveaux accessibles, formule et
  décompte des sorts préparés, Magie de pacte, grimoire de Magicien) ; Clerc, Druide, Paladin et Rôdeur reçoivent
  toute leur liste en non préparé (politique d’inventaire). Sans échelle native `spellbook-size`,
  le magicien confirme ses ajouts au grimoire ou indique `[]` pour aucun ajout. L’audit signale
  que le total reste à vérifier. Le serveur ne calcule aucun coût de copie.
- `choices_from` (sur `build_actor`, `progress_actor`, `advance`, `complete_actor`) : les choix enregistrés d'une autre
  fiche lisible répondent aux étapes qu'ils désignent, après les mêmes contrôles qu'une décision ; le reste est
  demandé. C'est la reconstruction d'une fiche (ex-`rebuild_actor`), à vérifier ensuite avec `compare_actors`.
- `edit_actor` : équipement porté, quantités et préparation des sorts par les documents d'objet de dnd5e ; aperçu sur
  un clone avec les décomptes de dnd5e ; préparation au-delà du maximum de dnd5e refusée ; seuls les MJ augmentent une
  quantité.
- `validate_actor` : audit en lecture seule des données préparées par dnd5e (avertissements de dnd5e, sorts préparés
  au-delà du maximum, `missing_entitlement` du grimoire) ; `complete_actor` corrige un manque.
- `compare_actors` : comparaison structurelle des données préparées de deux fiches.
- `roll`, `check`, `use_item`, `apply_damage`, `rest` : jets, tests, activités, application des dégâts et repos par
  dnd5e, sans fenêtre (une étape qui ouvrirait une fenêtre est arrêtée avec une erreur explicite).

Outils et options retirés avec l'ancien moteur : `multiclass_actor` (→ `progress_actor` avec `class_source`),
`rebuild_actor`, `advancement_blueprint` et `replay_from` (→ `choices_from`), `migration_blueprint_2024` et
`diagnose_2024_sources` (les choix 2014 → 2024 appartiennent au joueur ; les listes de sorts sont des données lues par
dnd5e), `spells: "all"/"selected"` et `class_spell_list` (→ `complete_actor`), `auto_equip` et
`skip_starting_equipment` (voir les options de départ `equipment:class` et `equipment:background`, puis `edit_actor`). Détails : [NATIVE_FIRST_MIGRATION.md](NATIVE_FIRST_MIGRATION.md).

## Limites

- Les outils de personnage et les actions de jeu exigent le client natif (`FOUNDRY_NATIVE_ADVANCEMENT=1`) : sans lui, ils échouent explicitement, sans repli. Le premier appel démarre le client. Le délai varie selon les modules et les compendiums.
- Les contenus **Plutonium** sans avancements dnd5e (classes, certaines sous-classes et historiques) ne sont plus reconstruits par le MCP : ils sont refusés et se corrigent dans les données (module de correctifs). Limites détaillées : [NATIVE_FIRST_LIMITATIONS.md](NATIVE_FIRST_LIMITATIONS.md).
- Le serveur utilise le protocole interne de Foundry (comme un navigateur), pas une API officielle : une mise à jour majeure de Foundry peut nécessiter une adaptation.
- Les comptes Foundry **sans mot de passe** sont refusés.

## Installation

Pour Foundry 14.371, utiliser Node.js 26.14.0 pour le serveur MCP.

```bash
sudo useradd -r -m -d /opt/foundry-vtt-mcp-server -s /usr/sbin/nologin foundrymcp
sudo git clone https://github.com/Gabin-CC/foundry-vtt-mcp-server.git /opt/foundry-vtt-mcp-server
cd /opt/foundry-vtt-mcp-server && sudo npm ci --omit=dev
sudo chown -R foundrymcp:foundrymcp /opt/foundry-vtt-mcp-server
sudo cp deploy/foundry-mcp.service /etc/systemd/system/   # éditer les variables
sudo systemctl daemon-reload && sudo systemctl enable --now foundry-mcp
```

Variables d'environnement :

| Variable | Défaut | Rôle |
|---|---|---|
| `FOUNDRY_URL` | `http://127.0.0.1:30000` | URL de Foundry vue par le serveur |
| `PORT` / `HOST` | `8808` / `127.0.0.1` | Écoute HTTP (endpoint `/mcp`, santé `/mcp-health`) |
| `TRUSTED_PROXY` | *(vide)* | IP du reverse proxy dont on croit `X-Forwarded-For` |
| `PUBLIC_URL` | *(vide)* | URL publique de Foundry, pour renvoyer l'URL des fichiers envoyés |
| `UPLOAD_ALLOWED_ORIGINS` | *(vide)* | Origines HTTPS autorisées pour `upload_file` (liste séparée par des virgules) ; vide = URL distantes désactivées, base64 toujours disponible |
| `TRANSLATION_SOURCES` | `dnd5e_fr-FR/compendium_fr` | Dossiers de traductions Babele (`module/dossier`, séparés par des virgules, par priorité). Chaque dossier contient `<id du compendium>.json`, ex. `world.sors.json` |
| `RULES_DIR` | `.rules` | Dossier de l'index de règles construit par [`rules-index/`](../rules-index/README.md) : `rules-index.json`, `search-v1.json`, `access.json`. Conseillé : `/var/lib/foundry-mcp/rules` |
| `RULES_INDEX_PATH` | `rules-index.json` dans `RULES_DIR` | Chemin de l'index, accompagné de `search-v1.json` dans le même dossier |
| `RULES_ACCESS_FILE` | `access.json` dans `RULES_DIR` | Livres accessibles à tous (écrit par la construction) ; les autres sources, aventures comprises, restent réservées aux MJ. Sans fichier, les joueurs ne voient que le SRD |
| `RULES_EDITIONS_FILE` | `editions.json` à côté de `RULES_ACCESS_FILE` | Édition de règles de chaque PDF privé, sur le serveur et hors Git : `{"version":1,"editions":{"Livre.pdf":"2024"}}` ; valeurs `2024`, `2014`, `2014-compatible` ou `unknown` (défaut). Le SRD 5.2.1 est toujours `2024` |
| `RULES_SEARCH_METRICS` | désactivé | `1` pour journaliser le temps de recherche sans les extraits |
| `FOUNDRY_NATIVE_ADVANCEMENT` | *(vide)* | `1` active le moteur natif, requis par les outils de personnage et les actions de jeu |

### Recherche dans les livres indexés

Trois outils MCP unifient la recherche documentaire : `rules_list_sources` (sources autorisées), `rules_search` (passages BM25 courts, au maximum 8) et `rules_read_page` (page exacte par fenêtres de 6 000 caractères). Aucun chargement massif du corpus dans le contexte : le MCP lit son index et son index de recherche optimisé. L'index appartient au MCP : il est construit hors ligne par la chaîne [`rules-index/`](../rules-index/README.md) (SRD 5.2.1 + livres et aventures 5etools installés par Plutonium, avec édition et politique d'accès).

Le corpus est en anglais et mélange livres 2014 et 2024 : chaque source et chaque résultat indique son `edition`, et `rules_search` accepte un filtre `edition` (**obligatoire, `"2024"`, pour valider des règles 2024** ; côté code : `rulesSearch2024()` de `src/rules-api.mjs`). Les requêtes en français sont converties en anglais grâce à un glossaire nom FR → nom EN construit à l'exécution depuis les modules de traduction installés (fichiers Babele, libellés FR de dnd5e) ; la réponse donne `query_en`, les `translations` et, par résultat, les `fr_terms`.

Installer les fichiers construits dans un dossier appartenant au compte du service MCP, par exemple :

```ini
RULES_DIR=/var/lib/foundry-mcp/rules
```

Le compte système du serveur MCP doit avoir des droits de **lecture** sur `rules-index.json`, `search-v1.json` et `access.json`, sans exposition publique des livres ni de l'index. La politique `access.json` écrite par la construction contient par exemple `{"version":1,"rules_for_all":["book-xphb.json"]}`. Sans déclaration, **toutes les autres sources, campagnes incluses, sont réservées au MJ** ; le SRD officiel reste accessible aux joueurs. Les PDF privés ne reçoivent aucune fausse URL publique dans les citations.

La visibilité dépend du rôle Foundry authentifié. Pour le pont IA qui se connecte en Assistant MJ au nom de joueurs, l'en-tête HTTP `X-Rules-Audience: player` restreint les outils documentaires aux sources joueurs. Cet en-tête doit être dérivé côté serveur du rôle réel du message, jamais du texte fourni à l'IA ; il ne peut pas accorder de droits MJ à un compte joueur.

### Reverse proxy (HTTPS obligatoire)

Exposez **uniquement** `/mcp` en HTTPS, sans authentification côté proxy (le serveur la gère). Exemple Traefik (file provider) :

```yaml
http:
  routers:
    foundry-mcp:
      rule: "Host(`foundry.example.com`) && Path(`/mcp`)"
      entryPoints: [websecure]
      service: foundry-mcp
      tls: { certResolver: letsencrypt }
  services:
    foundry-mcp:
      loadBalancer:
        servers: [{ url: "http://127.0.0.1:8808" }]
```

Nginx :

```nginx
location = /mcp { proxy_pass http://127.0.0.1:8808; proxy_set_header X-Forwarded-For $remote_addr; proxy_buffering off; }
```

En mode OAuth, exposer **aussi** les routes `/.well-known/oauth-protected-resource/mcp`,
`/.well-known/oauth-authorization-server`, `/authorize`, `/token`, `/register`, `/revoke`
et `/oauth/approve` vers le même service. Ne pas exposer `/mcp-health`, ni les autres routes.
Exemple Nginx (remplace la règle `location = /mcp` ci-dessus) :

```nginx
location ~ ^/(?:mcp|authorize|token|register|revoke|oauth/approve|\.well-known/oauth-protected-resource/mcp|\.well-known/oauth-authorization-server)$ {
    proxy_pass http://127.0.0.1:8808;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_buffering off;
}
```

Pour Traefik, ajouter ces chemins à la règle `Path(...)` du routeur MCP.

### Mise à jour

```bash
sudo /opt/foundry-vtt-mcp-server/scripts/update.sh
```

## Connexion depuis Claude

Le header est `Authorization: Basic base64(<nom d'utilisateur Foundry>:<mot de passe>)`.

**Claude Code** :
```bash
claude mcp add --transport http foundry https://foundry.example.com/mcp \
  --header "Authorization: Basic $(printf 'MonPseudo:MonMotDePasse' | base64)"
```

**Claude Desktop** (`claude_desktop_config.json`, via [`mcp-remote`](https://www.npmjs.com/package/mcp-remote)) :
```json
{ "mcpServers": { "foundry": { "command": "npx", "args": ["-y", "mcp-remote", "https://foundry.example.com/mcp",
  "--header", "Authorization: Basic <base64>"] } } }
```

Puis : *« Montre-moi la fiche de mon perso »*, *« Je lance Boule de feu au niveau 4 sur les gobelins »*, *« Donne 50 po et une potion de guérison à Tum »*…

## Connexion depuis ChatGPT (OAuth, plusieurs joueurs)

OAuth est **optionnel**, en complément du Basic existant. Chaque joueur autorise ChatGPT avec son
propre compte Foundry : ses droits restent contrôlés par Foundry. Aucun compte MJ partagé n'est créé.

### 1. Créer une clé de chiffrement sur le serveur

```bash
sudo install -d -m 700 -o foundrymcp -g foundrymcp /etc/foundry-mcp
openssl rand -hex 32 | sudo tee /etc/foundry-mcp/oauth.key >/dev/null
sudo chown foundrymcp:foundrymcp /etc/foundry-mcp/oauth.key
sudo chmod 600 /etc/foundry-mcp/oauth.key
```

**Conserver cette clé en lieu sûr** : elle protège les mots de passe Foundry chiffrés nécessaires
aux reconnexions. Ne jamais l'ajouter à Git. En cas de perte de la clé, il faudra supprimer
l'ancien état OAuth et demander à tous les joueurs de reconnecter ChatGPT.

### 2. Activer OAuth dans le service systemd

Ajouter dans la section `[Service]` de `foundry-mcp.service` :

```ini
Environment=OAUTH_ENABLED=1
Environment=OAUTH_MCP_URL=https://foundry.example.com/mcp
Environment=OAUTH_KEY_FILE=/etc/foundry-mcp/oauth.key
```

Remplacer l'URL par l'adresse **publique exacte** de votre `/mcp`. Redémarrer :

```bash
sudo systemctl daemon-reload
sudo systemctl restart foundry-mcp
sudo journalctl -u foundry-mcp -n 30 --no-pager
```

Variables optionnelles :

| Variable | Défaut | Rôle |
|---|---|---|
| `OAUTH_ENABLED` | `0` | Activer OAuth seulement avec `1` |
| `OAUTH_MCP_URL` | *(obligatoire si activé)* | URL HTTPS publique se terminant par `/mcp` |
| `OAUTH_KEY_FILE` | *(obligatoire si activé, ou `OAUTH_ENCRYPTION_KEY`)* | Fichier contenant 64 caractères hexadécimaux |
| `OAUTH_STATE_PATH` | `data/oauth-state.json` | Clients, jetons hachés et identifiants Foundry chiffrés (fichier `0600`) |
| `OAUTH_REDIRECT_ORIGINS` | `https://chatgpt.com` | Origines de retour OAuth autorisées, séparées par des virgules |

### 3. Connecter ChatGPT

Dans les **Plugins ChatGPT**, choisir *Ajouter un serveur MCP personnalisé*, l'URL de `/mcp`,
et l'authentification **OAuth** (enregistrement dynamique du client / DCR). Le serveur publie :

- `/.well-known/oauth-protected-resource/mcp` : ressource protégée ;
- `/.well-known/oauth-authorization-server` : découverte OAuth ;
- `/register`, `/authorize`, `/token`, `/revoke` : flux OAuth gérés par le SDK MCP.

ChatGPT ouvre alors une page de connexion Foundry. Après validation, les appels MCP portent un
jeton `Bearer` associé au joueur. Les jetons d'accès expirent au bout d'une heure, les jetons
de renouvellement au bout de 30 jours (avec rotation). Le stockage survit aux redémarrages
si la clé et le fichier d'état sont conservés. Le serveur chiffre les identifiants Foundry
au repos ; aucun mot de passe n'est inclus dans un jeton. En cas de changement du mot de passe
Foundry, il faut reconnecter le compte OAuth.

**Attention** : la création d'un MCP personnalisé dépend des fonctionnalités autorisées par
le compte / l'espace de travail ChatGPT. Ne désactivez pas l'authentification sur la route `/mcp`.

### 4. Vérifier localement

```bash
npm run check
```

Les tests simulent deux joueurs, la découverte, le code PKCE, les jetons, leur renouvellement,
la persistance chiffrée et les refus d'authentification. Ils ne remplacent pas un test avec
un véritable monde Foundry et une connexion ChatGPT.

## Sécurité

- Authentification déléguée à Foundry (mêmes mots de passe, mêmes permissions).
- Droits de lecture appliqués par le MCP pour les comptes non MJ (Foundry envoie tout le monde à chaque client et laisse le navigateur masquer) : sans droit, document absent des listes et refusé en lecture ; droit limité = titre seul ; observateur ou plus = contenu. Pages de journal à droit propre, compendiums selon le rôle, jetons et combattants cachés, messages chuchotés et dossiers sans contenu visible suivent les mêmes règles (`src/access.mjs`).
- Anti brute-force : 10 échecs / 15 min / IP → 429.
- Sessions Foundry libérées par défaut après 10 s d'inactivité (clé = hash utilisateur + mot de passe).
- OAuth facultatif : compte Foundry de chaque joueur, PKCE, renouvellement et stockage chiffré des identifiants.
- Le serveur ne lit jamais les fichiers de Foundry : tout passe par le protocole client.
- L'API MCP écoute uniquement sur `127.0.0.1` par défaut (`HOST`) : pour un proxy distant, configurer une adresse de réseau privé et un pare-feu adapté. Ne jamais exposer le port MCP en HTTP public.
- `upload_file` refuse par défaut les téléchargements distants. Pour autoriser des images externes : définir `UPLOAD_ALLOWED_ORIGINS=https://cdn.example.com,https://media.example.org` ; seules les URL HTTPS de ces origines sont acceptées, avec filtrage des adresses privées et limite de 20 Mio. Les SVG sont refusés.

## Tests

```bash
ADMIN_PASSWORD='mdp admin Foundry' node scripts/test-tools.mjs MonPseudo '[["actor_sheet",{"actor":"MonPerso"}]]'
```
(utilise le mot de passe administrateur pour se connecter « en tant que » un utilisateur ; variante sans mot de passe
administrateur : `FOUNDRY_AUTH=<base64 utilisateur:mot de passe> node scripts/test-tools.mjs - @appels.json`. Dans une
suite d'appels, `"@last.chemin"` reprend une valeur de la réponse précédente, ex. `["apply_damage",{"proposal":"@last.proposal"}]`)

Variables supplémentaires : `MAX_OUT` (taille max d'une réponse avant découpage, défaut 60000), `SNAPSHOT_DIR`,
`SNAPSHOT_KEEP`, `SNAPSHOT_DAYS` (instantanés de restauration).

---

## English

Headless [MCP](https://modelcontextprotocol.io) server for Foundry VTT v13/v14 (dnd5e-focused). **No browser and no Foundry module needed**: the server logs in to Foundry like a web client (`/join` + socket.io). Each user authenticates with **their own Foundry username and password** via HTTP Basic auth and acts with their own Foundry permissions.

Tools: generic document CRUD (incl. embedded documents), character sheet, advancement, build, progression, spellbook, audit and edits, dice rolls and checks, `use_item` and `apply_damage`, short/long rest — all character mechanics run by dnd5e itself in a headless Foundry client (native engine, `FOUNDRY_NATIVE_ADVANCEMENT=1`) — compendium search (French or English names when the `dnd5e_fr-FR` Babele translations are installed), `add_from_compendium` (spells, items, class with levels/HP, species, background…), `localize_actor` (re-apply Babele translations and metric units to an existing actor), loot, file upload, chat messages. Also: stable pagination (`list_documents` cursors, oversized answers split into valid JSON pages + `next_page`), `dry_run` before/after previews and server-side restore snapshots (`snapshots`), world + compendium full-text search (`search_text`) and reverse references (`find_references`), translation audit / coverage (`audit_translation`), roll tables (`roll_table`) and cards (`cards`), targeted `use_item` with a validation step (`apply_damage`), GM sharing with recipients and preview (`gm_show`) and permission checks (`gm_permissions`).

Limitations: the character and game-action tools need the native client (no fallback); relies on Foundry's internal client protocol, so major Foundry updates may require changes; users without a password are rejected.

Install: see the commands above (Node ≥ 20, systemd unit in `deploy/`), expose only `/mcp` over HTTPS through your reverse proxy, then add it to Claude with an `Authorization: Basic …` header.
Optional OAuth 2.1 support for ChatGPT is documented above; each player connects with their own Foundry credentials. The existing Basic authentication remains available.

### Security-hardening notes (phase 1)

- The MCP HTTP server now binds to **`127.0.0.1` by default**, including in the supplied systemd unit. Keep TLS termination at the reverse proxy. If your proxy runs on another host or container, explicitly set `HOST` to the appropriate private interface and firewall the port.
- Remote URLs for `upload_file` are **disabled by default**. Base64 uploads continue working. To enable a specific asset CDN, set `UPLOAD_ALLOWED_ORIGINS=https://assets.example.com` (comma-separated HTTPS origins; an origin includes its port, if non-default). Redirect destinations must also be allowlisted. Private and reserved IP addresses are blocked after DNS lookup and on connection; downloads have time and 20 MiB limits.
- File uploads reject path traversal, unknown formats, and **SVG**; recognized formats are PNG, JPEG, WebP, GIF, MP3, OGG, WAV, WebM, MP4 and PDF. A basic file-signature check is performed. This is not an antivirus or content-disarm system.
- Property overrides and active-effect updates reject prototype-related keys. This prevents a malicious document key from modifying the Node.js process-wide object prototype.
- Existing `upload_file` clients that used arbitrary URLs must either switch to base64 or configure explicitly trusted CDN origins. The current release remains French-first; a versioned English API migration is planned separately.

### Data-integrity safeguards (phase 2)

- `update_documents`, `delete_documents`, `gm_sync_items` and `gm_patch_items` now require a successful recovery snapshot **before** writing to Foundry. If the original documents cannot be retrieved or `SNAPSHOT_DIR` is unavailable, the operation returns an error without starting the requested mutation. Keep this directory writable and back it up independently.
- `gm_sync_items` and `gm_patch_items` remain dry-run by default. Review the proposed changes before passing `apply: true`, especially for operations that affect multiple characters or compendiums.
- `gm_check_ids` also prepares a single recovery snapshot covering the full ID repair plan (including advancement references) before the first write.
- Snapshots are per operation, not database transactions. A Foundry error midway through a multi-document update can still leave a partial application; use `snapshots` to inspect the original values; online restore is refused and recovery must be isolated. Test migrations on a disposable world before applying them to your campaign.
- Run `npm run check` for the security, OAuth, item-synchronization, combat, and snapshot-order regression tests. These unit tests use mock Foundry sessions and do not replace an integration test with a real Foundry server.

### Rules editions and dice formulas (phase 3)

- `add_from_compendium` uses the `rules` field (`"2014"` or `"2024"`) separately from `item_type` (`"spell"`, `"feat"`, etc.). When switching between installed editions it resolves the corresponding item by **name**, not by assuming the same `_id` exists in both compendiums. If the requested edition is unavailable or contradicts source metadata, the import fails rather than silently using a different ruleset. Custom packs with explicitly labelled source rules are supported without a separate `*24` pack.
- Dice formulas of roll tables respect multiplication/division precedence. Character rolls are rolled by Foundry/dnd5e (native engine).
- `gm_sync_items` checks an item's identity when its recorded source compendium is absent, and refuses ambiguous fallback candidates; matching `_id` values alone are not considered sufficient evidence.

## Licence

MIT — not affiliated with Foundry Gaming LLC or Anthropic.

## Sécurité transactionnelle Native First

La sérialisation MCP ne verrouille pas Foundry ni les utilisateurs humains. Toute écriture MCP réelle crée un témoin persistant avant envoi ; une écriture envoyée dont le résultat est inconnu exige une vérification par l'opérateur avant toute nouvelle écriture MCP du même monde. Le démarrage du client natif et les aperçus ne sont pas des écritures. Les restaurations en ligne sont refusées faute de CAS atomique vérifié. Voir [NATIVE_FIRST_ARCHITECTURE.md](NATIVE_FIRST_ARCHITECTURE.md) §3.
