// Calculs purs, partagés entre le site, le script Google et les tests.
// Pas de URL, Intl ni ??= ici : le script Google ne les connaît pas tous.
{
  const JOUR = 86400000, DUREE = 60, TAILLE = 10, MINIMUM = 5, RYTHME = 3; // RYTHME : jours entre deux lectures automatiques
  // Arrêts distincts par code postal, comptés dans OpenStreetMap le 29/12/2026 (© les contributeurs d'OpenStreetMap, ODbL).
  const ZONES = {
    1020: { nom: 'Laeken', metro: 6, train: 2, tram: 20, bus: 35 },
    1030: { nom: 'Schaerbeek', metro: 2, train: 2, tram: 31, bus: 64 },
    1140: { nom: 'Evere', metro: 0, train: 2, tram: 7, bus: 39 },
    1150: { nom: 'Woluwe-Saint-Pierre', metro: 2, train: 0, tram: 17, bus: 25 },
    1200: { nom: 'Woluwe-Saint-Lambert', metro: 8, train: 0, tram: 4, bus: 49 },
  };
  const borne = (x) => Math.min(1, Math.max(0, x));
  const communeDe = (cp) => (COMMUNES[cp] ? COMMUNES[cp].replace(/ \(.*/, '') : null);
  const joursDepuis = (date, maintenant) => Math.max(0, Math.floor((maintenant - Date.parse(date)) / JOUR));

  function mediane(valeurs) {
    if (!valeurs.length) return null;
    const v = [...valeurs].sort((a, b) => a - b), m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }

  // Une station de métro ou de train pèse autant que 7 arrêts de tram ou 50 arrêts de bus.
  const poids = (z) => z.metro + z.train + z.tram * 0.15 + z.bus * 0.02;
  const meilleur = Math.max(...Object.values(ZONES).map(poids));
  const transports = (cp) => (ZONES[cp] ? poids(ZONES[cp]) / meilleur : null);
  const estRapport = (a) => Boolean(ZONES[a.cp]) && (a.type === 'immeuble' || a.logements > 1);
  const rendement = (a) => (a.loyer && a.prix ? (a.loyer * 12) / a.prix : null); // brut : loyers annuels / prix affiché

  // Moyenne pondérée sur 100 des critères connus. Un critère inconnu (null) est retiré, jamais inventé.
  function moyenne(criteres) {
    const connus = criteres.filter(([, v]) => v != null), total = connus.reduce((s, [p]) => s + p, 0);
    return total ? Math.round((100 * connus.reduce((s, [p, v]) => s + p * v, 0)) / total) : null;
  }
  function potentiel(a) {
    const r = rendement(a), m2 = a.surface && a.prix ? a.prix / a.surface : null;
    return moyenne([
      [40, r == null ? null : borne((r - 0.02) / 0.06)], // 2 % : 0, 8 % : maximum
      [25, m2 == null ? null : borne((4000 - m2) / 2500)], // 4 000 €/m² : 0, 1 500 €/m² : maximum
      [20, transports(a.cp)],
      [15, a.quartier ? (a.quartier - 1) / 4 : null], // note donnée par Matteo, de 1 à 5
    ]);
  }
  // À vendre : écart à la médiane 60 (30 % dessous : maximum, 10 % dessus : 0), fraîcheur 25 (30 jours : 0), baisse 15 (10 % : maximum).
  // Sans repère, l'écart compte pour une valeur neutre : un bien récent ne gagne pas juste parce qu'on ne sait rien.
  function scoreVente(a, maintenant) {
    const baisse = a.prixPrecedent > a.prix ? 1 - a.prix / a.prixPrecedent : 0;
    return moyenne([
      [60, a.ecart == null ? 0.5 : borne((0.1 - a.ecart) / 0.4)],
      [25, borne(1 - joursDepuis(a.premiere, maintenant) / 30)],
      [15, borne(baisse / 0.1)],
    ]);
  }

  // Ce que le mail donne passe avant ; ce que Matteo a noté remplit seulement les trous.
  function completer(a, p) {
    const r = { ...a };
    for (const k of Object.keys(p || {})) if (r[k] == null || (k === 'type' && r.type === 'autre')) r[k] = p[k];
    return r;
  }

  const famille = (a) => (a.type === 'immeuble' ? 'immeubles' : 'logements');
  function preparer(annonces, perso, maintenant) {
    const liste = annonces.map((a) => completer(a, (perso || {})[a.id])).map((a) => ({
      ...a, commune: communeDe(a.cp), m2: a.prix && a.surface ? a.prix / a.surface : null,
      rendement: rendement(a), rapport: estRapport(a), actif: joursDepuis(a.derniere, maintenant) <= DUREE,
    }));
    const groupes = {};
    for (const a of liste) if (a.m2 && a.commune && a.actif && !a.special) {
      for (const cle of [`${famille(a)}/${a.commune}`, famille(a)]) (groupes[cle] = groupes[cle] || []).push(a.m2);
    }
    const repere = (cle, large) => ((groupes[cle] || []).length >= MINIMUM ? { valeur: mediane(groupes[cle]), nombre: groupes[cle].length, large } : null);
    return liste.map((a) => {
      const rep = a.m2 && a.commune && !a.special ? repere(`${famille(a)}/${a.commune}`, false) || repere(famille(a), true) : null;
      const b = { ...a, repere: rep, ecart: rep ? a.m2 / rep.valeur - 1 : null };
      b.score = a.prix && a.cp ? scoreVente(b, maintenant) : null;
      b.potentiel = a.rapport && a.prix ? potentiel(b) : null;
      return b;
    });
  }

  const complet = (a) => Boolean(a.prix && COMMUNES[a.cp]);
  const dansGroupe = (a, groupe) => groupe !== 'rapport' || a.rapport;
  const note = (a, groupe) => (groupe === 'rapport' ? a.potentiel : a.score);
  // Il faut au moins un vrai chiffre pour juger : prix au m², ou rendement pour une maison de rapport.
  function selection(prets, groupe, garder) {
    return prets.filter((a) => complet(a) && a.actif && dansGroupe(a, groupe) && (a.m2 || (groupe === 'rapport' && a.rendement)) && (garder ? garder(a) : !a.special))
      .sort((x, y) => note(y, groupe) - note(x, groupe) || (x.m2 || Infinity) - (y.m2 || Infinity) || Number(x.id) - Number(y.id)).slice(0, TAILLE);
  }

  const bas = (v) => (v == null ? Infinity : v), haut = (v) => (v == null ? -Infinity : v);
  const ecartDe = (x, y) => (x === y ? 0 : x < y ? -1 : 1);
  const TRIS = {
    m2: (x, y) => ecartDe(bas(x.m2), bas(y.m2)),
    m2desc: (x, y) => ecartDe(haut(y.m2), haut(x.m2)),
    ecart: (x, y) => ecartDe(bas(x.ecart), bas(y.ecart)),
    surface: (x, y) => ecartDe(haut(y.surface), haut(x.surface)),
    rendement: (x, y) => ecartDe(haut(y.rendement), haut(x.rendement)),
    potentiel: (x, y) => ecartDe(haut(y.potentiel), haut(x.potentiel)),
    recent: (x, y) => ecartDe(y.arrivee || y.premiere, x.arrivee || x.premiere) || Number(y.id) - Number(x.id),
  };
  const trier = (liste, tri) => [...liste].sort((x, y) => TRIS[tri](x, y) || TRIS.m2(x, y) || Number(y.id) - Number(x.id));

  // Ce qui a changé dans une sélection. avant et apres : listes d'identifiants, le meilleur d'abord.
  function comparer(avant, apres) {
    const c = [];
    apres.forEach((id, i) => {
      const j = avant.indexOf(id);
      if (j < 0) c.push({ id, quoi: 'entre', rang: i + 1 });
      else if (i < j) c.push({ id, quoi: 'monte', rang: i + 1, avant: j + 1 });
    });
    avant.forEach((id, j) => { if (apres.indexOf(id) < 0) c.push({ id, quoi: 'sort', avant: j + 1 }); });
    return c;
  }

  globalThis.Calculs = { ZONES, RYTHME, DUREE, TAILLE, MINIMUM, TRIS, communeDe, joursDepuis, mediane, transports, estRapport, rendement, potentiel, scoreVente, completer, preparer, complet, dansGroupe, note, selection, trier, comparer };
}
