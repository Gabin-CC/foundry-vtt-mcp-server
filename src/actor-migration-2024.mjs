/**
 * Read-only inventory for migrating an existing dnd5e character to 2024 rules.
 * A matching identifier proposes a NEW source, never proves provenance of
 * the old embedded item. No advancement is replayed and no actor is created.
 */
const ROOTS = ["class", "subclass", "race", "background"];
const OFFICIAL_PACKS = new Set(["dnd5e.classes24", "dnd5e.origins24"]);
const WORLD_PACKS = {
  class: "world.classes-and-sous-classes",
  subclass: "world.classes-and-sous-classes",
  race: "world.especes",
  background: "world.historiques"
};

const idOf = item => String(item?.system?.identifier || "").trim().toLowerCase();
const sourceOf = item => item?._stats?.compendiumSource || item?.flags?.dnd5e?.sourceId ||
  item?.flags?.core?.sourceId || null;
const sourceHint = item => ({
  rules: item?.system?.source?.rules || null,
  plutonium_source: item?.flags?.plutonium?.source || null,
  provenance_enregistree: sourceOf(item)
});
const entry = (pack, item) => ({
  uuid: `Compendium.${pack}.Item.${item._id}`,
  nom: item.name,
  identifiant: idOf(item),
  type: item.type,
  ...(item.type === "subclass" ? { classe: String(item.system?.classIdentifier || "").toLowerCase() } : {})
});
const sortEntries = list => list.sort((a, b) => a.uuid.localeCompare(b.uuid));

async function indexPack(fs, pack, failures) {
  try {
    const docs = await fs.doc("get", "Item", { pack, query: {}, index: true,
      indexFields: ["_id", "name", "type", "system.identifier", "system.classIdentifier",
        "system.source.rules", "flags.plutonium.source"] });
    if (!Array.isArray(docs)) throw new Error("The compendium returned no index array.");
    return docs.filter(x => x && /^[A-Za-z0-9]{16}$/.test(x._id || "") && ROOTS.includes(x.type));
  } catch {
    failures.push({ code: "compendium_inaccessible", pack });
    return [];
  }
}

function exactMatch(owned, available) {
  const identifier = idOf(owned);
  if (!identifier) return [];
  return available.filter(x => x.type === owned.type && idOf(x) === identifier &&
    (x.type !== "subclass" || String(x.system?.classIdentifier || "").toLowerCase() ===
      String(owned.system?.classIdentifier || "").toLowerCase()));
}

/**
 * @param {object} fs FoundrySession, used only for worldData and Item index reads
 * @param {object} actor Existing, fully readable character document
 */
export async function planActorMigration2024(fs, actor) {
  if (actor?.type !== "character") throw new Error("Migration 2024 requires a character actor.");
  const items = actor.items || [];
  const grouped = Object.fromEntries(ROOTS.map(t => [t, items.filter(i => i.type === t)]));
  const levels = grouped.class.map(cls => Number(cls.system?.levels));
  const total = levels.reduce((n, level) => n + level, 0);
  if (!grouped.class.length || levels.some(x => !Number.isInteger(x) || x < 1) ||
    !Number.isInteger(total) || total > 20)
    throw new Error("Migration requires valid class levels totaling 1–20.");
  const classIds = grouped.class.map(idOf);
  if (classIds.some(x => !x) || new Set(classIds).size !== classIds.length)
    throw new Error("Each source class needs a distinct nonempty identifier.");

  const failures = [];
  const installed = (await fs.worldData()).packs || [];
  const officialPacks = installed.filter(p => p.type === "Item" &&
    ((OFFICIAL_PACKS.has(p.id) && (!p.packageName || p.packageName === "dnd5e")) ||
      (String(p.id || "").startsWith("dnd-players-handbook.") &&
        (!p.packageName || p.packageName === "dnd-players-handbook"))));
  const officialRows = (await Promise.all(officialPacks.map(async p => ({
    pack: p.id, rows: (await indexPack(fs, p.id, failures)).filter(i => i.system?.source?.rules === "2024")
  })))).flatMap(p => p.rows.map(row => ({ ...row, __pack: p.pack })));
  const officialFor = type => officialRows.filter(x => x.type === type);
  const availablePacks = new Set(installed.filter(p => p.type === "Item").map(p => p.id));
  const worldRows = new Map();
  for (const pack of new Set(Object.values(WORLD_PACKS))) {
    if (availablePacks.has(pack)) worldRows.set(pack,
      (await indexPack(fs, pack, failures)).filter(x => x.system?.source?.rules === "2024" ||
        String(x.flags?.plutonium?.source || "").toUpperCase() === "XPHB"));
  }
  const possibilities = type => sortEntries(officialFor(type).map(row => entry(row.__pack, row)));

  const decisions = [], diagnostics = [];
  const missingOfficial = type => {
    if (!officialFor(type).length)
      diagnostics.push({ code: "source_officielle_absente", type,
        detail: `Aucun contenu officiel 2024 de type ${type} n'est accessible.` });
  };
  for (const type of ["class", "subclass", "race", "background"]) missingOfficial(type);

  const describe = (type, owned, options = {}) => {
    const { level = null, classIdentifier = null, required = true } = options;
    const ownedSource = sourceOf(owned);
    const evidence = sourceHint(owned);
    const exact = exactMatch(owned, officialFor(type)).map(row => entry(row.__pack, row));
    const sameUuid = exact.filter(candidate => candidate.uuid === ownedSource);
    const candidates = sortEntries(exact);
    const status = sameUuid.length === 1 && evidence.rules === "2024"
      ? "source_2024_deja_verifiee"
      : candidates.length === 1 ? "conversion_proposee" : "choix_source_requis";
    const proposed = status === "source_2024_deja_verifiee" ? sameUuid[0] :
      candidates.length === 1 ? candidates[0] : null;
    const selector = type === "class" ? `classe:${owned._id}`
      : type === "subclass" ? `sous_classe:${classIdentifier || owned._id}` :
        type === "race" ? "espece" : "historique";
    const worldPack = WORLD_PACKS[type];
    const worldCandidates = sortEntries(exactMatch(owned, worldRows.get(worldPack) || [])
      .map(row => entry(worldPack, row)));
    const result = {
      id: owned._id, nom: owned.name, identifiant: idOf(owned), ...evidence,
      ...(level === null ? {} : { niveau: level }),
      ...(classIdentifier === null ? {} : { classe: classIdentifier }),
      statut: status,
      source_2024_proposee: proposed,
      correspondances_officielles: candidates,
      sources_monde_non_certifiees: worldCandidates,
      changement_edition_attendu: evidence.rules !== "2024"
    };
    if (required && status === "choix_source_requis") {
      decisions.push({ code: "source_2024", cle: selector, ancien: owned.name,
        options_officielles: possibilities(type),
        sources_monde_non_certifiees: worldCandidates,
        commentaire: "Choisir une source 2024 exacte ou installer sa source officielle ; un import du monde n'est pas une preuve officielle." });
    }
    return result;
  };

  const classes = grouped.class.map((cls, index) => describe("class", cls, { level: levels[index] }));
  const subclasses = grouped.subclass.map(sub => describe("subclass", sub, {
    classIdentifier: String(sub.system?.classIdentifier || "").toLowerCase(),
    required: true
  }));
  for (const cls of grouped.class) {
    const ident = idOf(cls);
    const linked = grouped.subclass.filter(s => String(s.system?.classIdentifier || "").toLowerCase() === ident);
    if (linked.length > 1 || (linked.length === 0 && Number(cls.system.levels) >= 3)) {
      decisions.push({ code: "sous_classe", cle: `sous_classe:${ident}`,
        detail: linked.length ? "Plusieurs sous-classes pour une même classe." :
          "Le personnage a atteint le niveau 3 sans sous-classe liée ; une sous-classe 2024 doit être choisie.",
        options_officielles: possibilities("subclass").filter(x => x.classe === ident) });
    }
  }
  for (const sub of grouped.subclass) if (!classIds.includes(String(sub.system?.classIdentifier || "").toLowerCase()))
    decisions.push({ code: "sous_classe_orpheline", cle: `sous_classe:${sub._id}`,
      detail: "La sous-classe n'est liée à aucune des classes possédées." });

  const handleOrigin = type => {
    if (grouped[type].length !== 1) {
      decisions.push({ code: "origine_ambigue", cle: type === "race" ? "espece" : "historique",
        detail: `${grouped[type].length} origine(s) de type ${type} ; une seule est attendue.`,
        options_officielles: possibilities(type) });
    }
    return grouped[type].map(origin => describe(type, origin, { required: grouped[type].length === 1 }));
  };
  const species = handleOrigin("race");
  const backgrounds = handleOrigin("background");
  decisions.push({ code: "avancements_2024", cle: "avancements",
    detail: "Rejouer les nouveaux avancements 2024 depuis les sources retenues : dons, caractéristiques, maîtrises, PV, aptitudes et choix historiques ne sont pas automatiquement transposables." });
  if (items.some(i => i.type === "spell")) decisions.push({ code: "sorts_2024", cle: "sorts",
    detail: "Vérifier et resélectionner les sorts officiels 2024 par classe, niveau, historique et sous-classe ; les listes 2014 ne se copient pas telles quelles." });
  if (items.some(i => ["equipment", "weapon", "consumable", "loot", "container"].includes(i.type)))
    decisions.push({ code: "inventaire", cle: "inventaire",
      detail: "Réconcilier individuellement objets, propriétés, quantités, ressources et équipement porté après l'avancement 2024." });

  const originalSources = [...classes, ...subclasses, ...species, ...backgrounds];
  return {
    lecture_seule: true, simulation: true, edition_cible: "2024", pret_pour_creation: false,
    source: { id: actor._id, nom: actor.name, niveau_total: total,
      multiclassage: classes.length > 1, classes: classes.length },
    classes, sous_classes: subclasses, especes: species, historiques: backgrounds,
    sources_officielles_installees: officialPacks.map(p => p.id),
    sources_officielles_disponibles: {
      classes: possibilities("class"), sous_classes: possibilities("subclass"),
      especes: possibilities("race"), historiques: possibilities("background")
    },
    toutes_origines_identifiees: originalSources.every(x => x.statut !== "choix_source_requis"),
    decisions_requises: decisions, diagnostics: [...failures, ...diagnostics],
    volumes_source: {
      sorts: items.filter(i => i.type === "spell").length,
      dons_et_aptitudes: items.filter(i => i.type === "feat").length,
      objets: items.filter(i => ["equipment", "weapon", "consumable", "loot", "container"].includes(i.type)).length
    },
    note: "Les différences liées au passage de 2014 à 2024 sont attendues, pas des erreurs de l'outil. Les UUID proposés désignent des sources 2024 vérifiées, mais ne certifient pas la provenance des anciens objets. Aucune fiche n'est créée ou modifiée."
  };
}
