// Immo Bruxelles : lit les mails d'alerte d'Immoweb de CE compte Google et les sert à ton site.
// Il ne lit que les mails envoyés par immoweb.be, n'envoie, ne modifie et ne supprime aucun mail,
// et n'ouvre jamais les pages d'Immoweb. Fichier fabriqué par outils/construire.mjs.

// À exécuter une fois : demande l'autorisation, programme la lecture tous les 3 jours et fait la première.
function installer() {
  assurerDeclencheur(); clesVapid(); lectureAutomatique();
  const d = lireDonnees();
  if (d.erreur) throw new Error(d.erreur);
  console.log('Tout est prêt sur ' + d.compte + '. Il reste à déployer.');
}

// Codes postaux des 19 communes, partagés entre la page et l'import.
globalThis.COMMUNES = {
  1000: 'Bruxelles-Ville', 1020: 'Bruxelles-Ville (Laeken)', 1120: 'Bruxelles-Ville (Neder-Over-Heembeek)',
  1130: 'Bruxelles-Ville (Haren)', 1030: 'Schaerbeek', 1040: 'Etterbeek', 1050: 'Ixelles', 1060: 'Saint-Gilles',
  1070: 'Anderlecht', 1080: 'Molenbeek-Saint-Jean', 1081: 'Koekelberg', 1082: 'Berchem-Sainte-Agathe',
  1083: 'Ganshoren', 1090: 'Jette', 1140: 'Evere', 1150: 'Woluwe-Saint-Pierre', 1160: 'Auderghem',
  1170: 'Watermael-Boitsfort', 1180: 'Uccle', 1190: 'Forest', 1200: 'Woluwe-Saint-Lambert', 1210: 'Saint-Josse-ten-Noode',
};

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

// Validation et fusion. Inconnu = null, jamais deviné.
{
  const TYPES = ['appartement', 'maison', 'studio', 'immeuble', 'autre'], PEB = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const nombre = (v, min, max) => (typeof v === 'number' && isFinite(v) && v >= min && v <= max ? v : null);
  const texte = (v, max) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null);
  // Seulement une image servie par Immoweb. Les liens de clic (click.…) n'en sont pas.
  const photo = (v) => (typeof v === 'string' && v.length <= 500 && /^https:\/\/(?!click\.)(?:[a-z0-9-]+\.)+(?:immoweb|immowebstatic)\.be\/[^\s"'<>]+$/i.test(v) ? v : null);
  const CHAMPS = {
    photo,
    prix: (v) => nombre(v, 10000, 50000000), surface: (v) => nombre(v, 8, 5000), cp: (v) => (COMMUNES[v] ? Number(v) : null),
    loyer: (v) => nombre(v, 100, 500000), logements: (v) => nombre(v, 1, 300), chambres: (v) => nombre(v, 0, 50),
    loue: (v) => (typeof v === 'boolean' ? v : null), type: (v) => (TYPES.indexOf(v) >= 0 ? v : null),
    peb: (v) => (PEB.indexOf(v) >= 0 ? v : null), titre: (v) => texte(v, 140), special: (v) => texte(v, 60),
    quartier: (v) => ([1, 2, 3, 4, 5].indexOf(v) >= 0 ? v : null),
  };
  const MAIL = ['prix', 'cp', 'surface', 'type', 'chambres', 'peb', 'titre', 'special', 'loyer', 'logements', 'loue', 'photo'];
  const MAIN = ['prix', 'cp', 'surface', 'type', 'loyer', 'logements', 'loue', 'quartier'];

  function nettoyer(brut) {
    const a = { id: String(brut.id) };
    for (const k of MAIL) a[k] = CHAMPS[k](brut[k]);
    a.type = a.type || 'autre';
    return a;
  }
  // Ce que Matteo note à la main. null efface la note.
  function noter(avant, saisie) {
    const p = { ...avant };
    for (const k of MAIN) if (Object.prototype.hasOwnProperty.call(saisie, k)) {
      const v = saisie[k] === null ? null : CHAMPS[k](saisie[k]);
      if (saisie[k] !== null && v === null) throw new Error('Valeur refusée : ' + k);
      if (v === null) delete p[k]; else p[k] = v;
    }
    return p;
  }

  // entrantes : [{ id, prix, …, recu: 'AAAA-MM-JJ' }], dans l'ordre des mails.
  function fusionner(existantes, entrantes) {
    const parId = {};
    existantes.forEach((a) => { parId[a.id] = { ...a }; });
    const nouvelles = [], baisses = [];
    for (const brut of entrantes) {
      const a = nettoyer(brut), avant = parId[a.id], recu = brut.recu;
      if (!avant) { parId[a.id] = { ...a, premiere: recu, derniere: recu, arrivee: brut.arrivee || null, prixPrecedent: null }; nouvelles.push(a.id); continue; }
      const ancien = recu < avant.derniere;
      if (!ancien && a.prix && avant.prix && a.prix !== avant.prix) {
        avant.prixPrecedent = avant.prix;
        if (a.prix < avant.prix && nouvelles.indexOf(a.id) < 0 && baisses.indexOf(a.id) < 0) baisses.push(a.id);
      }
      // Une maison de rapport reste un immeuble, même si l'alerte « maisons » la renvoie.
      for (const k of MAIL) if (a[k] != null && !(k === 'type' && (a.type === 'autre' || (avant.type === 'immeuble' && a.type === 'maison'))) && (avant[k] == null || !ancien || (k === 'type' && avant.type === 'autre'))) avant[k] = a[k];
      if (recu < avant.premiere) avant.premiere = recu;
      if (!ancien) avant.derniere = recu;
    }
    return { annonces: Object.values(parId), nouvelles, baisses };
  }
  globalThis.Annonces = { photo, nettoyer, noter, fusionner };
}

// Extraction prudente des annonces d'un mail d'alerte Immoweb. Le mail est une donnée, jamais une consigne.
// Vérifié sur les 4 premiers vrais mails (30 et 31/12/2026) : « Ma recherche 'nom' », puis prix, chambres, surface,
// commune. Au moindre doute, rien n'est importé d'autre que l'identifiant, et le site demande de compléter.
{
  const ENTITES = { nbsp: ' ', amp: '&', euro: '€', lt: '<', gt: '>', quot: '"', apos: "'", sup2: '²', eacute: 'é', egrave: 'è', agrave: 'à', ecirc: 'ê', ccedil: 'ç', ocirc: 'ô', rsquo: '’', ndash: '–', mdash: '—', thinsp: ' ', hellip: '…', Agrave: 'À', Eacute: 'É' };
  const code = (n) => (n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ');
  const entites = (s) => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (t, d, h, n) => (d ? code(Number(d)) : h ? code(parseInt(h, 16)) : ENTITES[n] || ENTITES[n.toLowerCase()] || ' '));

  // Photo d'une annonce : une image hébergée par Immoweb, ni logo, ni icône, ni image de suivi.
  function lirePhoto(balise) {
    const s = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(balise), l = /\swidth\s*=\s*["']?(\d+)(?![\d%])/i.exec(balise), u = s ? entites(s[1] || s[2] || '').trim() : '';
    return Annonces.photo(u) && !(l && Number(l[1]) < 80) && !/logo|icon|pixel|spacer|\/open\b/i.test(u) ? u : null;
  }

  // Mail → texte continu (une balise = un saut de ligne) et position de chaque lien.
  function aplatir(html) {
    const propre = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<(s|del|strike)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '\n').replace(/<(span|td|p|div|font)\b[^>]*line-through[^>]*>[^<]*<\/\1\s*>/gi, '\n');
    let texte = '', i = 0, ouvert = null;
    const liens = [], balise = /<[^>]*>/g;
    const ajouter = (s) => { texte += entites(s.replace(/[\r\n\t]+/g, ' ')).replace(/[\u200b-\u200f\u034f\ufeff\u00ad]/g, ''); };
    for (let m = balise.exec(propre); m; m = balise.exec(propre)) {
      ajouter(propre.slice(i, m.index)); i = m.index + m[0].length;
      const h = /^<a\s[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[0]);
      if (h) { ouvert = { href: entites(h[1] || h[2] || '').trim(), debut: texte.length }; liens.push(ouvert); }
      if (ouvert && !ouvert.photo && /^<img\s/i.test(m[0])) ouvert.photo = lirePhoto(m[0]);
      texte += '\n';
      if (ouvert && /^<\/a/i.test(m[0])) { ouvert.fin = texte.length; ouvert = null; }
    }
    ajouter(propre.slice(i));
    liens.forEach((l) => { if (l.fin == null) l.fin = l.debut + 1; });
    return { texte, liens };
  }
  function aplatirTexte(brut) {
    const texte = String(brut), liens = [], re = /https:\/\/[^\s<>"')\]]+/g;
    for (let m = re.exec(texte); m; m = re.exec(texte)) liens.push({ href: m[0], debut: m.index, fin: m.index + m[0].length });
    // les adresses sont effacées du texte (même longueur) : leurs chiffres ne sont ni un prix ni un code postal
    return { texte: texte.replace(re, (u) => '\n'.repeat(u.length)), liens };
  }

  const TYPES = [
    [/immeuble|apartment-block|appartementsblok|appartementencomplex|mixed-use|gemengd/, 'immeuble'], [/studio|kot/, 'studio'],
    [/appart|apartment|duplex|triplex|penthouse|loft|flat|rez-de-chaussee|ground-floor|gelijkvloers/, 'appartement'],
    [/maison|house|huis|villa|bel-etage|bungalow|manoir|chateau|ferme|woning/, 'maison'],
  ];
  // Lien direct vers une annonce → { id, cp, type, location }. Sinon null.
  function lireLien(url) {
    const m = /^https:\/\/(?:www\.)?immoweb\.be(\/[^?#\s]*)/i.exec(url || ''); if (!m) return null;
    const chemin = m[1].toLowerCase(), n = /^\/(?:fr|nl|en)\/(?:annonce|zoekertje|classified)\/(?:.*\/)?(\d{6,10})\/?$/.exec(chemin); if (!n) return null;
    const cp = /\/(\d{4})\/\d{6,10}\/?$/.exec(chemin), type = (chemin.split('/')[3] || ''), t = TYPES.filter(([re]) => re.test(type))[0];
    return { id: n[1], cp: cp ? Number(cp[1]) : null, type: t ? t[1] : 'autre', location: /\/(a-louer|te-huur|for-rent)\//.test(chemin) };
  }
  // Lien de suivi qui contient l'adresse finale en clair (paramètre encodé).
  function lireDansLien(url) {
    let u = url;
    for (let i = 0; i < 3; i++) {
      const l = lireLien(u); if (l) return l;
      const m = /https:\/\/(?:www\.)?immoweb\.be\/(?:fr|nl|en)\/(?:annonce|zoekertje|classified)\/[^?#&\s"']*/i.exec(u.slice(8));
      if (m) { const d = lireLien(m[0]); if (d) return d; }
      try { u = decodeURIComponent(u); } catch (e) { return null; }
    }
    return null;
  }
  // Domaine de suivi d'Immoweb (jamais le site lui-même) : seul cas où l'en-tête de redirection peut être lu.
  const lienDeSuivi = (url) => /^https:\/\/(?!www\.)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.immoweb\.be(?:\/|$)/i.test(url || '');
  const PAS_ANNONCE = /d[ée]sabonn|d[ée]sinscri|unsubscribe|uitschrijv|pr[ée]f[ée]rence|voorkeur|param[èe]tre|modifier|supprimer|g[ée]rer|manage/i;

  const NB = "(?<![\\d.,])(\\d{1,3}(?:[ .\\u00a0\\u202f'’]\\d{3})+|\\d{3,8})(?:,\\d{2})?(?![\\d])";
  const enNombre = (s) => Number(s.replace(/\D/g, ''));
  function montants(t) {
    const re = new RegExp(`(?:€|\\bEUR)\\s*${NB}|${NB}\\s*(?:€|EUR\\b)`, 'g'), r = [];
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const apres = t.slice(m.index + m[0].length, m.index + m[0].length + 25), avant = t.slice(Math.max(0, m.index - 60), m.index);
      const unite = /^\s*(?:€\s*)?(?:\/|par|per|p\.)\s*(m²|m2|mois|maand|month|an\b|année|jaar|year)/i.exec(apres) || (/^\s*(mensuel|annuel)/i.exec(apres));
      const nature = /(loyers?|revenus? locatifs?|huurinkomsten|huur|rental income|rent)[^\d€]{0,40}$/i.test(avant) ? 'loyer' : /(charges|provision|pr[ée]compte|revenu cadastral|cadastra\w*|frais|kosten|mensualit[ée]s?)[^\d€]{0,30}$/i.test(avant) ? 'autre' : null;
      r.push({ debut: m.index, fin: m.index + m[0].length, valeur: enNombre(m[1] || m[2]), unite: unite ? unite[1].toLowerCase() : null, nature });
    }
    return r;
  }
  const seule = (l) => { const u = l.filter((v, i) => l.indexOf(v) === i); return u.length === 1 ? u[0] : null; };

  // Le texte d'une carte → ce qui y est écrit noir sur blanc.
  function lireBloc(t) {
    const m = montants(t), prix = m.filter((x) => !x.unite && !x.nature && x.valeur >= 10000);
    const loyers = m.filter((x) => x.nature === 'loyer' && x.unite && !/^m[²2]$/.test(x.unite)).map((x) => (/^(an|ann|jaar|year)/.test(x.unite) ? Math.round(x.valeur / 12) : x.valeur));
    const surfaces = []; let reste = '', i = 0;
    m.forEach((x) => { reste += t.slice(i, x.debut) + '\n'; i = x.fin; }); reste += t.slice(i);
    const reM2 = /(?<![\d.,])(\d{1,2}[ .\u00a0\u202f]\d{3}|\d{1,4})(?:,\d+)?\s*m(?:²|2(?!\w))/g;
    for (let s = reM2.exec(reste); s; s = reM2.exec(reste)) {
      const autour = reste.slice(Math.max(0, s.index - 22), s.index) + '|' + reste.slice(s.index + s[0].length, s.index + s[0].length + 16);
      if (!/terrain|jardin|terrasse|parcelle|cave|garage|grond|tuin|garden|land|plot|kelder/i.test(autour)) surfaces.push(enNombre(s[1]));
    }
    const sansM2 = reste.replace(reM2, '\n'), cps = (sansM2.match(/(?<![\d.,]|\bB-)1\d{3}(?![\d.,]\d|\d)/g) || []).map(Number).filter((c) => COMMUNES[c]);
    const un = (re) => { const x = re.exec(t); return x ? Number(x[1]) : null; };
    const special = /viager|lijfrente|life annuity/i.test(t) ? 'viager' : /vente publique|openbare verkoop|public sale|biddit/i.test(t) ? 'vente publique' : /nue[- ]propri[ée]t[ée]|blote eigendom/i.test(t) ? 'nue-propriété' : null;
    const peb = /\b(?:PEB|EPC)\b\s*:?\s*([A-G])\b/.exec(t);
    return {
      prix: seule(prix.map((x) => x.valeur)), ou: prix.length ? prix[0].debut : null, cps: cps.filter((c, k) => cps.indexOf(c) === k),
      surface: seule(surfaces), loyer: seule(loyers), chambres: un(/(?<!\d)(\d{1,2})\s*(?:ch\.|chambres?\b|slaapkamers?\b|bedrooms?\b)/i),
      logements: un(/(?<!\d)(\d{1,3})\s*(?:appartements\b|logements\b|unit[ée]s\b|appartementen\b|apartments\b)/i), special, peb: peb ? peb[1] : null,
      loue: /non lou[ée]|pas lou[ée]|libre d['’]occupation|partiellement lou/i.test(t) ? null : /(?:enti[èe]rement|actuellement|d[ée]j[àa]|100 ?%) lou[ée]|\bimmeuble lou[ée]\b|volledig verhuurd/i.test(t) ? true : null,
    };
  }

  // Le nom de la recherche enregistrée dit le type quand le lien ne le dit pas. Deux types cités : inconnu.
  function typeDeRecherche(nom) {
    if (/maisons? de rapport|immeubles?/i.test(nom)) return 'immeuble';
    const t = [[/appartements?/i, 'appartement'], [/maisons?/i, 'maison'], [/studios?|kots?/i, 'studio']].filter(([re]) => re.test(nom));
    return t.length === 1 ? t[0][1] : 'autre';
  }
  // Un mail peut regrouper plusieurs recherches : chacune est lue à part, sans les publicités ni le pied de page.
  const TITRE = /Ma recherche\s*['‘’"]([^\n]{1,120})['‘’"]\s*\n/g, FIN = /Les professionnels de votre r[ée]gion|Ne manquez aucun bien|Votre login est/i;
  function extraire(mail, suivre) {
    const plat = mail.html ? aplatir(mail.html) : aplatirTexte(mail.texte || ''), { texte, liens } = plat, connus = {};
    const suivreUneFois = suivre && ((u) => { if (!(u in connus)) connus[u] = suivre(u); return connus[u]; });
    const titres = [...texte.matchAll(TITRE)], tout = lireCartes(plat, suivreUneFois);
    if (!titres.length) return tout;
    const lus = titres.map((t, i) => {
      const debut = t.index + t[0].length, bloc = texte.slice(debut, i + 1 < titres.length ? titres[i + 1].index : texte.length), f = bloc.search(FIN), fin = debut + (f < 0 ? bloc.length : f);
      const r = lireCartes({ texte: texte.slice(debut, fin), liens: liens.filter((l) => l.debut >= debut && l.debut < fin).map((l) => ({ ...l, debut: l.debut - debut, fin: Math.min(l.fin, fin) - debut })) }, suivreUneFois);
      r.annonces.forEach((a) => { if (a.type === 'autre') a.type = typeDeRecherche(t[1]); });
      return r;
    });
    const parId = {}; // un immeuble peut sortir dans les deux recherches
    lus.forEach((r) => r.annonces.forEach((a) => {
      const b = parId[a.id]; if (!b) { parId[a.id] = a; return; }
      Object.keys(a).forEach((k) => { if (b[k] == null) b[k] = a[k]; });
      if (a.type === 'immeuble' || b.type === 'autre') b.type = a.type;
    }));
    if (tout.annonces.some((a) => !parId[a.id])) return tout; // mise en page inattendue : lecture prudente du mail entier
    const etat = ['lu', 'nonLu', 'autre'].filter((e) => lus.some((r) => r.etat === e))[0];
    return { etat, raison: etat === 'nonLu' ? lus.filter((r) => r.etat === etat)[0].raison : null, annonces: Object.values(parId), douteuses: lus.reduce((s, r) => s + r.douteuses, 0) };
  }

  // suivre(url) : lit l'en-tête de redirection d'un lien de suivi Immoweb, ou null.
  function lireCartes({ texte, liens }, suivre) {
    let suivis = 0; const vus = {}, inconnus = [];
    const cibles = [];
    for (const l of liens) {
      let c = lireDansLien(l.href);
      if (!c && lienDeSuivi(l.href) && suivre) {
        const autour = texte.slice(Math.max(0, l.debut - 400), l.fin + 400);
        if (/€|\bEUR\b/.test(autour) && !PAS_ANNONCE.test(texte.slice(l.debut, l.fin) + l.href)) {
          if (!(l.href in vus) && suivis < 40) { suivis++; vus[l.href] = lireDansLien(suivre(l.href) || ''); }
          c = vus[l.href] || null;
        }
      }
      if (c) { if (!c.location) cibles.push({ ...c, debut: l.debut, fin: l.fin, photo: l.photo || null }); }
      else { const h = /^https?:\/\/([^/?#]+)/i.exec(l.href); if (h && inconnus.indexOf(h[1]) < 0) inconnus.push(h[1].toLowerCase()); }
    }
    const argent = /€|\bEUR\b/.test(texte);
    if (!cibles.length) return { etat: argent ? 'nonLu' : 'autre', raison: argent ? `aucun lien d'annonce reconnu${inconnus.length ? ` (liens vers ${inconnus.slice(0, 3).join(', ')})` : ''}` : null, annonces: [], douteuses: 0 };

    // Les liens qui se suivent vers la même annonce forment une carte.
    const cartes = [];
    for (const c of cibles) { const d = cartes[cartes.length - 1]; if (d && d.id === c.id) { d.fin = c.fin; d.photo = d.photo || c.photo; } else cartes.push({ ...c }); }
    const ids = cartes.map((c) => c.id), repetee = (id) => ids.indexOf(id) !== ids.lastIndexOf(id);
    // Deux mises en page possibles : le texte suit le lien (A) ou le précède (B). On ne tranche que si c'est sans ambiguïté.
    const lire = (bornes) => cartes.map((c, i) => {
      const [d, f] = bornes(c, i), b = lireBloc(texte.slice(d, f));
      const cp = c.cp || (b.cps.length === 1 ? b.cps[0] : null);
      const bon = b.prix != null && !repetee(c.id) && !(c.cp && b.cps.length && b.cps.indexOf(c.cp) < 0);
      return { id: c.id, bon, ou: b.ou == null ? null : d + b.ou, champs: { ...b, cp } };
    });
    const A = lire((c, i) => [c.debut, i + 1 < cartes.length ? cartes[i + 1].debut : texte.length]);
    const B = lire((c, i) => [i ? cartes[i - 1].fin : 0, c.fin]);
    const tous = (l) => l.every((x) => x.bon), nb = (l) => l.filter((x) => x.bon).length;
    const conflit = A.some((x) => x.bon && B.some((y) => y.bon && ((x.id === y.id) !== (x.ou === y.ou))));
    const choisi = !conflit ? (nb(A) >= nb(B) ? A : B) : tous(A) && !tous(B) ? A : tous(B) && !tous(A) ? B : null;

    const annonces = [], fait = {}; let bonnes = 0, douteuses = 0;
    cartes.forEach((c, i) => {
      if (fait[c.id] || (c.cp && !COMMUNES[c.cp])) return; // déjà vue, ou hors des 19 communes
      fait[c.id] = true;
      const l = choisi && choisi[i];
      if (l && l.bon) {
        bonnes++;
        const b = l.champs;
        annonces.push({ id: c.id, type: c.type === 'autre' && b.logements > 1 ? 'immeuble' : c.type, cp: b.cp, prix: b.prix, surface: b.surface, chambres: b.chambres, peb: b.peb, special: b.special, loyer: b.loyer, logements: b.logements, loue: b.loue, photo: c.photo });
      } else { douteuses++; annonces.push({ id: c.id, type: c.type, cp: c.cp, photo: c.photo }); }
    });
    if (!annonces.length) return { etat: 'autre', raison: null, annonces, douteuses }; // que des biens hors zone
    return { etat: bonnes ? 'lu' : 'nonLu', raison: bonnes ? null : 'prix impossibles à relier aux annonces sans risque d\'erreur', annonces, douteuses };
  }
  globalThis.Extraction = { aplatir, lireLien, lireDansLien, lienDeSuivi, montants, lireBloc, extraire };
}

// Signature ES256 (P-256) en JavaScript pur : Apps Script ne sait pas la faire. Vérifiée dans les tests avec la bibliothèque standard de Node.
{
  const H = (s) => BigInt('0x' + s), ZERO = BigInt(0), UN = BigInt(1), DEUX = BigInt(2), TROIS = BigInt(3), HUIT = BigInt(8);
  const P = H('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), N = H('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  const G = [H('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), H('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'), UN];
  const mod = (a, m) => { const r = a % m; return r < ZERO ? r + m : r; };
  function inverse(a, m) {
    let [x, y, u, v] = [mod(a, m), m, UN, ZERO];
    while (x > UN) { const q = y / x; [x, y] = [y - q * x, x]; [u, v] = [v - q * u, u]; }
    return mod(u, m);
  }
  // Coordonnées jacobiennes : une seule inversion à la fin.
  function doubler([x, y, z]) {
    if (!z) return [ZERO, UN, ZERO];
    const d = mod(z * z, P), g = mod(y * y, P), b = mod(x * g, P), a = mod(TROIS * (x - d) * (x + d), P);
    const x3 = mod(a * a - HUIT * b, P);
    return [x3, mod(a * (DEUX * DEUX * b - x3) - HUIT * g * g, P), mod(DEUX * y * z, P)];
  }
  function ajouter(p, q) {
    if (!p[2]) return q; if (!q[2]) return p;
    const z1 = mod(p[2] * p[2], P), z2 = mod(q[2] * q[2], P), u1 = mod(p[0] * z2, P), u2 = mod(q[0] * z1, P), s1 = mod(p[1] * q[2] * z2, P), s2 = mod(q[1] * p[2] * z1, P);
    if (u1 === u2) return s1 === s2 ? doubler(p) : [ZERO, UN, ZERO];
    const h = mod(u2 - u1, P), r = mod(s2 - s1, P), h2 = mod(h * h, P), h3 = mod(h * h2, P), v = mod(u1 * h2, P), x = mod(r * r - h3 - DEUX * v, P);
    return [x, mod(r * (v - x) - s1 * h3, P), mod(h * p[2] * q[2], P)];
  }
  function fois(k) {
    let r = [ZERO, UN, ZERO], p = G;
    for (; k > ZERO; k >>= UN) { if (k & UN) r = ajouter(r, p); p = doubler(p); }
    const i = inverse(r[2], P), i2 = mod(i * i, P);
    return [mod(r[0] * i2, P), mod(r[1] * i2 * i, P)];
  }
  const hex = (n) => n.toString(16).padStart(64, '0');
  const octets = (h) => h.match(/../g).map((x) => parseInt(x, 16));
  const entier = (o) => H(o.map((x) => (x & 255).toString(16).padStart(2, '0')).join(''));
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64u(o) {
    let s = '';
    for (let i = 0; i < o.length; i += 3) {
      const n = (o[i] << 16) | ((o[i + 1] || 0) << 8) | (o[i + 2] || 0);
      s += ABC[n >> 18] + ABC[(n >> 12) & 63] + (i + 1 < o.length ? ABC[(n >> 6) & 63] : '') + (i + 2 < o.length ? ABC[n & 63] : '');
    }
    return s;
  }
  const ascii = (s) => s.split('').map((c) => c.charCodeAt(0));

  // hasard() : 32 octets imprévisibles. sha256(octets) : 32 octets.
  function tirer(hasard) { for (;;) { const k = entier(hasard()); if (k > ZERO && k < N) return k; } }
  function creerCles(hasard) {
    const d = tirer(hasard), [x, y] = fois(d);
    return { privee: hex(d), publique: b64u([4].concat(octets(hex(x)), octets(hex(y)))) };
  }
  function signer(message, privee, outils) {
    const d = H(privee), z = entier(outils.sha256(ascii(message)));
    for (;;) {
      // le nombre secret mélange la clé, le message et du hasard : jamais le même deux fois
      const k = tirer(() => outils.sha256(octets(privee).concat(outils.sha256(ascii(message)), outils.hasard())));
      const r = mod(fois(k)[0], N); if (!r) continue;
      const s = mod(inverse(k, N) * (z + r * d), N); if (!s) continue;
      return b64u(octets(hex(r) + hex(s)));
    }
  }
  function jeton(origine, sujet, cles, maintenant, outils) {
    const t = b64u(ascii('{"typ":"JWT","alg":"ES256"}')) + '.' + b64u(ascii(JSON.stringify({ aud: origine, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: sujet })));
    return `vapid t=${t}.${signer(t, cles.privee, outils)}, k=${cles.publique}`;
  }
  globalThis.Vapid = { creerCles, signer, jeton, b64u };
}

const PROPS = PropertiesService.getScriptProperties();
const VERSION = 3, SITE = 'https://mmalaisse.github.io/immo-alertes/', FUSEAU = 'Europe/Brussels';
const FENETRE = 60, GARDE = 120, MAX_MAILS = 40, PAUSE = 20000, PHOTOS = 300, TEMPS = 240000;
const PUSH_OK = /^https:\/\/(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com|(?:[a-z0-9-]+\.)*push\.apple\.com)\//;
const OUTILS = {
  sha256: (o) => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, o.map((x) => ((x & 255) > 127 ? (x & 255) - 256 : x & 255))).map((x) => x & 255),
  hasard: () => OUTILS.sha256([1, 2, 3, 4].map(() => Utilities.getUuid()).join('').split('').map((c) => c.charCodeAt(0))),
};
const jourDe = (d) => Utilities.formatDate(d, FUSEAU, 'yyyy-MM-dd');

// ---------- rangement : une propriété est limitée à 9 Ko, les données sont compressées et découpées ----------
const VIDE = { annonces: [], perso: {}, mails: {}, nonLus: [], evenements: [], historique: [], courante: null, base: null, derniere: null, essai: 0, erreur: null, compte: '', version: VERSION };
function lireDonnees() {
  const p = PROPS.getProperty('DONNEES'); if (!p) return JSON.parse(JSON.stringify(VIDE));
  const { serie, n } = JSON.parse(p); let s = '';
  for (let i = 0; i < n; i++) s += PROPS.getProperty('D' + serie + '_' + i);
  return Object.assign(JSON.parse(JSON.stringify(VIDE)), JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s), 'application/x-gzip')).getDataAsString('UTF-8')));
}
function ecrireDonnees(d) {
  const avant = JSON.parse(PROPS.getProperty('DONNEES') || 'null'), serie = avant ? avant.serie + 1 : 1;
  const s = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(d), 'application/json')).getBytes()), lot = {}; let n = 0;
  for (; n * 8000 < s.length; n++) lot['D' + serie + '_' + n] = s.slice(n * 8000, (n + 1) * 8000);
  PROPS.setProperties(lot); PROPS.setProperty('DONNEES', JSON.stringify({ serie, n })); // le pointeur en dernier : une coupure ne casse rien
  if (avant) for (let i = 0; i < avant.n; i++) PROPS.deleteProperty('D' + avant.serie + '_' + i);
}
function avecVerrou(attente, action) {
  const v = LockService.getScriptLock();
  if (!v.tryLock(attente)) throw new Error('Une lecture est déjà en cours. Réessaie dans une minute.');
  try { return action(); } finally { v.releaseLock(); }
}

// ---------- lecture des mails ----------
function corps(partie, type) {
  if (partie.mimeType === type && partie.body && partie.body.data) {
    const d = partie.body.data; // le service avancé rend des octets, l'API brute du base64
    return Utilities.newBlob(typeof d === 'string' ? Utilities.base64DecodeWebSafe(d) : d).getDataAsString('UTF-8');
  }
  for (const p of partie.parts || []) { const t = corps(p, type); if (t) return t; }
  return '';
}
// Un lien de suivi d'Immoweb : on lit où il mène, on n'y va pas.
function suivre(url) {
  if (!Extraction.lienDeSuivi(url)) return null;
  try {
    const h = UrlFetchApp.fetch(url, { followRedirects: false, muteHttpExceptions: true }).getHeaders();
    return h.Location || h.location || null;
  } catch (e) { return null; }
}
function listerMails() {
  const ids = []; let page = null;
  do {
    const r = Gmail.Users.Messages.list('me', { q: 'from:immoweb.be newer_than:' + FENETRE + 'd', maxResults: 100, pageToken: page || undefined });
    (r.messages || []).forEach((m) => ids.push(m.id)); page = r.nextPageToken;
  } while (page && ids.length < 500);
  return ids.reverse(); // les plus anciens d'abord
}
function lireMail(id) {
  const m = Gmail.Users.Messages.get('me', id, { format: 'full' }), h = {};
  (m.payload.headers || []).forEach((x) => { const k = x.name.toLowerCase(); if (!(k in h)) h[k] = x.value; });
  const date = new Date(Number(m.internalDate)), recu = jourDe(date), adresse = (/<([^<>]+)>\s*$/.exec(h.from || '') || [null, h.from || ''])[1].trim();
  const base = { recu, arrivee: date.toISOString(), sujet: String(h.subject || '').slice(0, 120) };
  if (!/^[^@\s]+@(?:[a-z0-9-]+\.)*immoweb\.be$/i.test(adresse) || /dmarc=fail/i.test(h['authentication-results'] || '')) return Object.assign(base, { etat: 'autre', annonces: [], douteuses: 0 });
  const html = corps(m.payload, 'text/html');
  return Object.assign(base, Extraction.extraire(html ? { html } : { texte: corps(m.payload, 'text/plain') }, suivre));
}

function lireAlertes(d, debut) {
  if (d.version !== VERSION) { d.mails = {}; d.nonLus = []; d.version = VERSION; } // extraction améliorée : tout est relu
  const presents = listerMails(), aLire = presents.filter((id) => !d.mails[id]), entrantes = []; let faits = 0;
  for (const id of aLire) {
    if (faits >= MAX_MAILS || Date.now() - debut > TEMPS) break;
    const m = lireMail(id); faits++;
    d.mails[id] = m.etat === 'lu' ? 'l' : m.etat === 'nonLu' ? 'n' : 'a';
    if (m.etat === 'nonLu') d.nonLus.push({ id, recu: m.recu, sujet: m.sujet, raison: m.raison });
    m.annonces.forEach((a) => entrantes.push(Object.assign({}, a, { recu: m.recu, arrivee: m.arrivee })));
  }
  Object.keys(d.mails).forEach((id) => { if (presents.indexOf(id) < 0) delete d.mails[id]; });
  d.nonLus = d.nonLus.filter((m) => d.mails[m.id]);
  const maintenant = Date.now(), f = Annonces.fusionner(d.annonces, entrantes);
  d.annonces = f.annonces.filter((a) => Calculs.joursDepuis(a.derniere, maintenant) <= GARDE);
  // La place est comptée chez Google : seules les annonces les plus récentes gardent leur photo.
  d.annonces.filter((a) => a.photo).sort((x, y) => (x.derniere < y.derniere ? 1 : -1)).slice(PHOTOS).forEach((a) => { a.photo = null; });
  const quand = new Date(maintenant).toISOString(), restent = (id) => d.annonces.some((a) => a.id === id);
  const evts = f.nouvelles.filter(restent).map((id) => ({ quand, id, quoi: 'nouveau' })).concat(f.baisses.filter(restent).map((id) => ({ quand, id, quoi: 'baisse' })));
  d.evenements = evts.concat(d.evenements).filter((e) => restent(e.id)).slice(0, 200);
  Object.keys(d.perso).forEach((id) => { if (!restent(id)) delete d.perso[id]; });
  d.derniere = quand; d.erreur = null; d.compte = masquer(Gmail.Users.getProfile('me').emailAddress);
  majSelection(d);
  return { nouvelles: f.nouvelles.length, baisses: f.baisses.length, evenements: evts.length, reste: aLire.length - faits };
}
const masquer = (a) => { const [n, h] = String(a || '').split('@'); return h ? n.slice(0, 4) + '…@' + h : ''; };

// L'historique garde, pour chaque jour, ce qui a changé depuis la sélection de la veille.
function majSelection(d) {
  const jour = jourDe(new Date()), prets = Calculs.preparer(d.annonces, d.perso, Date.now()), courante = { jour };
  ['vente', 'rapport'].forEach((g) => { courante[g] = Calculs.selection(prets, g).map((a) => a.id); });
  if (d.courante && d.courante.jour !== jour) d.base = d.courante;
  const base = d.base || { vente: [], rapport: [] }, changements = [];
  ['vente', 'rapport'].forEach((groupe) => Calculs.comparer(base[groupe], courante[groupe]).forEach((c) => {
    const a = prets.filter((x) => x.id === c.id)[0] || {};
    changements.push(Object.assign({ groupe, commune: a.cp ? nomCourt(a.cp) : null, prix: a.prix || null }, c));
  }));
  d.courante = courante;
  d.historique = (changements.length ? [{ jour, changements }] : []).concat(d.historique.filter((h) => h.jour !== jour)).slice(0, 30);
}

// ---------- notifications : un envoi vide réveille l'appareil, qui vient chercher le texte ici avec sa clé ----------
function clesVapid() {
  let c = PROPS.getProperty('VAPID');
  if (!c) { c = JSON.stringify(Vapid.creerCles(OUTILS.hasard)); PROPS.setProperty('VAPID', c); }
  return JSON.parse(c);
}
const nomAbo = (endpoint) => 'ABO_' + OUTILS.sha256(endpoint.split('').map((c) => c.charCodeAt(0))).slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');
function pousser(endpoint) {
  const r = UrlFetchApp.fetch(endpoint, { method: 'post', payload: '', headers: { Authorization: Vapid.jeton(/^https:\/\/[^/]+/.exec(endpoint)[0], SITE, clesVapid(), Date.now(), OUTILS), TTL: '86400', Urgency: 'normal' }, muteHttpExceptions: true });
  const code = r.getResponseCode();
  if (code === 404 || code === 410) PROPS.deleteProperty(nomAbo(endpoint));
  return code;
}
function prevenir(sauf) {
  const tout = PROPS.getProperties(); let n = 0;
  Object.keys(tout).filter((k) => k.indexOf('ABO_') === 0).forEach((k) => {
    const a = JSON.parse(tout[k]); if (a.endpoint === sauf) return;
    try { if (pousser(a.endpoint) < 300) n++; } catch (e) { /* un appareil injoignable n'empêche pas les autres */ }
  });
  return n;
}
const nomCourt = (cp) => COMMUNES[cp].replace(/.*\((.*)\)/, '$1'); // Laeken plutôt que Bruxelles-Ville
const milliers = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ');
function composer(d, depuis) {
  const prets = {}; Calculs.preparer(d.annonces, d.perso, Date.now()).forEach((a) => { prets[a.id] = a; });
  const vus = {}, biens = [];
  d.evenements.filter((e) => e.quand > depuis).forEach((e) => { if (prets[e.id] && !vus[e.id]) { vus[e.id] = true; biens.push(Object.assign({ quoi: e.quoi }, prets[e.id])); } });
  const quand = d.evenements.length ? d.evenements[0].quand : depuis;
  if (!biens.length) return { titre: '🏠 Notifications immo activées', corps: 'Rien de nouveau pour l\'instant.', quand, url: '#dernieres' };
  const baisses = biens.filter((b) => b.quoi === 'baisse').length, neufs = biens.length - baisses, rapports = biens.filter((b) => b.rapport).length;
  biens.sort((x, y) => Number(y.rapport) - Number(x.rapport) || Calculs.note(y, y.rapport ? 'rapport' : 'vente') - Calculs.note(x, x.rapport ? 'rapport' : 'vente'));
  const ligne = (b) => [(b.cp ? nomCourt(b.cp) : 'Commune à compléter') + (b.prix ? ' ' + milliers(b.prix) + ' €' : ', prix à compléter'), b.rendement && (b.rendement * 100).toFixed(1).replace('.', ',') + ' % brut', b.m2 && milliers(b.m2) + ' €/m²', b.special].filter(Boolean).join(', ');
  const titre = [neufs && neufs + (neufs > 1 ? ' nouveaux biens' : ' nouveau bien'), baisses && baisses + (baisses > 1 ? ' baisses de prix' : ' baisse de prix')].filter(Boolean).join(', ');
  return { titre: '🏠 ' + titre + (rapports ? ' (' + rapports + (rapports > 1 ? ' maisons' : ' maison') + ' de rapport)' : ''), corps: biens.slice(0, 3).map(ligne).join('\n'), quand, url: biens.length === 1 ? 'https://www.immoweb.be/fr/annonce/' + biens[0].id : '#dernieres' };
}

// ---------- ce que le site peut demander ----------
function assurerDeclencheur() {
  const miens = ScriptApp.getProjectTriggers().filter((t) => ['lectureAutomatique', 'lectureProgrammee'].indexOf(t.getHandlerFunction()) >= 0);
  if (miens.length === 1 && miens[0].getHandlerFunction() === 'lectureProgrammee') return;
  miens.forEach((t) => ScriptApp.deleteTrigger(t)); // l'ancien passait chaque minute
  ScriptApp.newTrigger('lectureProgrammee').timeBased().everyDays(1).atHour(8).create();
}
const serie = () => JSON.parse(PROPS.getProperty('DONNEES') || '{"serie":0}').serie;
const derniereLecture = (d) => { const p = PROPS.getProperty('PASSAGE'); return p && (!d || !d.derniere || p > d.derniere) ? p : d && d.derniere; };
function etat(d) {
  const lus = Object.values(d.mails);
  return { version: VERSION, serie: serie(), compte: d.compte, derniere: derniereLecture(d), erreur: d.erreur, mails: { lus: lus.filter((x) => x === 'l').length, autres: lus.filter((x) => x === 'a').length }, nonLus: d.nonLus.map((m) => ({ recu: m.recu, sujet: m.sujet, raison: m.raison })), annonces: d.annonces, perso: d.perso, historique: d.historique, evenements: d.evenements, vapid: clesVapid().publique };
}
const ACTIONS = {
  jumeler: () => { assurerDeclencheur(); return true; },
  direct: (args) => ACTIONS.etat(args), // ancien nom, pour un appareil qui a encore l'ancien site en mémoire
  // Donne ce qui est déjà lu, sans regarder la boîte. Réponse courte si rien n'a changé.
  etat: ({ serie: connue }) => (connue && connue === serie() ? { inchange: true, derniere: derniereLecture(null) } : etat(lireDonnees())),
  actualiser: ({ endpoint }) => avecVerrou(1000, () => {
    const d = lireDonnees(), debut = Date.now(), dernier = Number(PROPS.getProperty('DERNIER_ESSAI') || 0), suite = PROPS.getProperty('SUITE') === '1';
    if (!suite && debut - dernier < PAUSE) return { tropTot: true, etat: etat(d) };
    PROPS.setProperty('DERNIER_ESSAI', String(debut));
    const r = lireAlertes(d, debut); ecrireDonnees(d); PROPS.setProperty('SUITE', r.reste ? '1' : '0');
    if (r.evenements) prevenir(endpoint);
    return Object.assign(r, { etat: etat(d) });
  }),
  completer: ({ id, champs }) => avecVerrou(20000, () => {
    const d = lireDonnees(); if (!d.annonces.some((a) => a.id === id)) throw new Error('Annonce inconnue.');
    const p = Annonces.noter(d.perso[id], champs || {});
    if (Object.keys(p).length) d.perso[id] = p; else delete d.perso[id];
    majSelection(d); ecrireDonnees(d); return etat(d);
  }),
  abonner: ({ endpoint, appareil }) => {
    if (typeof endpoint !== 'string' || endpoint.length > 2000 || !PUSH_OK.test(endpoint)) throw new Error('Service de notification non reconnu.');
    if (Object.keys(PROPS.getProperties()).filter((k) => k.indexOf('ABO_') === 0).length >= 20 && !PROPS.getProperty(nomAbo(endpoint))) throw new Error('Trop d\'appareils abonnés.');
    PROPS.setProperty(nomAbo(endpoint), JSON.stringify({ endpoint, appareil: String(appareil || '').slice(0, 20), date: jourDe(new Date()) }));
    return true;
  },
  desabonner: ({ endpoint }) => { PROPS.deleteProperty(nomAbo(String(endpoint))); return true; },
  essai: ({ endpoint }) => {
    if (!PROPS.getProperty(nomAbo(String(endpoint)))) throw new Error('Cet appareil n\'est pas abonné.');
    const code = pousser(endpoint); if (code >= 300) throw new Error('Le service de notification a répondu ' + code + '.');
    return true;
  },
  nouveautes: ({ depuis }) => composer(lireDonnees(), String(depuis || '')),
};

function doPost(e) {
  let reponse;
  try {
    const { cle, action, args } = JSON.parse(e.postData.contents);
    if (!PROPS.getProperty('CLE') && action === 'jumeler' && /^[0-9a-f]{64}$/.test(cle)) PROPS.setProperty('CLE', cle);
    if (!cle || cle !== PROPS.getProperty('CLE') || !Object.prototype.hasOwnProperty.call(ACTIONS, action)) throw new Error('refusé');
    reponse = { ok: true, resultat: ACTIONS[action](args || {}) };
  } catch (err) { reponse = { ok: false, erreur: err.message }; }
  return ContentService.createTextOutput(JSON.stringify(reponse)).setMimeType(ContentService.MimeType.JSON);
}

// Le déclencheur passe chaque matin, mais ne lit la boîte que si la dernière lecture (bouton compris) date de RYTHME jours.
// Après une panne, la lecture est ainsi retentée le lendemain et pas trois jours plus tard.
function lectureProgrammee() {
  const vue = derniereLecture(lireDonnees()), jours = vue ? (Date.parse(jourDe(new Date())) - Date.parse(jourDe(new Date(vue)))) / 86400000 : Infinity;
  if (jours >= Calculs.RYTHME) lectureAutomatique();
}
// Sans nouveau mail, elle ne fait que noter son passage.
function lectureAutomatique() {
  const v = LockService.getScriptLock(); if (!v.tryLock(1000)) return; // une autre lecture tourne déjà
  try {
    let d, r, calme;
    try {
      // Même jour et mêmes mails qu'au passage précédent : rien à charger. Google limite les lectures de propriétés par jour.
      calme = [VERSION, jourDe(new Date()), OUTILS.sha256(listerMails().join().split('').map((c) => c.charCodeAt(0))).join('')].join();
      if (PROPS.getProperty('CALME') === calme) { PROPS.setProperty('PASSAGE', new Date().toISOString()); return; }
      d = lireDonnees(); const debut = Date.now(); let evenements = 0;
      do { r = lireAlertes(d, debut); evenements += r.evenements; } while (r.reste && Date.now() - debut < TEMPS); // tout lire : le prochain passage est loin
      r.evenements = evenements;
    } catch (e) {
      PROPS.deleteProperty('CALME');
      const x = lireDonnees(), erreur = String(e.message).slice(0, 200);
      if (x.erreur !== erreur) { x.erreur = erreur; ecrireDonnees(x); } return;
    }
    ecrireDonnees(d); PROPS.setProperty('SUITE', r.reste ? '1' : '0'); PROPS.setProperty('PASSAGE', d.derniere);
    if (r.reste) PROPS.deleteProperty('CALME'); else PROPS.setProperty('CALME', calme);
    if (r.evenements) prevenir(null);
  } finally { v.releaseLock(); }
}
// Pour recommencer la liaison avec une nouvelle clé (tous les appareils devront être reliés à nouveau).
function oublierCle() { PROPS.deleteProperty('CLE'); }
