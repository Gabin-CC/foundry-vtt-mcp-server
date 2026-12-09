// Server instructions sent in the MCP initialize response to every client AI.
// Short and normative: they carry the server's character-sheet policy so that
// it does not depend on what a particular AI was told.
import { message } from "./i18n.mjs";

export function serverInstructions() {
  return message(
`Foundry VTT (dnd5e) server. Rules for every client:
1. Characters follow D&D 2024 rules. The 2024 book is authoritative: check rules with rules_search edition="2024" and an English query; Plutonium-imported content is the official book text.
2. A compliant character sheet holds everything the rules grant at its level - features, resources and uses, choices (maneuvers, invocations, fighting styles, weapon masteries, feats...), always-prepared spells and, for Clerics, Druids, Paladins and Rangers, their whole class spell list unprepared - nothing less and nothing more. Choices that belong to the player are asked (choix_requis), never filled at random.
3. Never modify a player's character sheet unless asked. Preview first (apply=false) before any write.
4. After building or changing a character, run validate_actor; a missing_entitlement warning means something owed is absent: run complete_actor. A passed_native_checks result is not full D&D 2024 legality certification. Never claim historical fidelity for inferred choices.\n5. Character and game-action tools use only the native Foundry client; if disabled or unavailable, report the error. Do not retry an uncertain commit or bypass it with generic writes. Recovery snapshots are evidence, not an atomic undo: online restoration is unavailable; use restore with dry_run=true for an advisory preview.`,
`Serveur Foundry VTT (dnd5e). Règles pour tout client :
1. Les personnages suivent les règles D&D 2024. Le livre 2024 fait foi : vérifier avec rules_search edition="2024" et une requête en anglais ; le contenu importé par Plutonium est le texte officiel du livre.
2. Une fiche conforme contient tout ce que les règles accordent à son niveau - aptitudes, ressources et utilisations, choix (manœuvres, manifestations, styles de combat, maîtrises d'armes, dons…), sorts toujours préparés et, pour Clerc, Druide, Paladin et Rôdeur, toute leur liste de sorts de classe en non préparé - rien de moins, rien de plus. Les choix qui appartiennent au joueur sont demandés (choix_requis), jamais remplis au hasard.
3. Ne jamais modifier la fiche d'un joueur sans demande. Simulation d'abord (apply=false) avant toute écriture.
4. Après toute construction ou modification d'un personnage, lancer validate_actor ; un avertissement missing_entitlement signale un dû absent : lancer complete_actor. Un résultat passed_native_checks ne certifie pas la conformité complète aux règles 2024. Ne jamais prétendre à une fidélité historique pour des choix déduits.\n5. Les outils de personnage et de jeu utilisent uniquement le client Foundry natif ; s'il est désactivé ou indisponible, signaler l'erreur. Ne pas relancer une écriture dont le résultat est incertain ni contourner le refus par une écriture générique. Les instantanés sont des éléments de récupération, pas une annulation atomique : restauration en ligne indisponible ; restore avec dry_run=true donne un aperçu consultatif.`);
}
