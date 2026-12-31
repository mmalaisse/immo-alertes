(() => {
  const { ZONES, communeDe, joursDepuis, preparer, complet, dansGroupe, note, selection, trier } = Calculs;
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 0 }), euros = (n) => `${nf.format(n)} €`;
  const pc = (x) => `${(x * 100).toLocaleString('fr-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
  const pluriel = (n, un, des) => `${nf.format(n)} ${n > 1 ? des : un}`;
  // Le stockage peut être bloqué ou plein : la page marche quand même.
  const memoire = {
    lire(k) { try { return JSON.parse(localStorage.getItem(`immo-alertes:${k}`)); } catch { return null; } },
    ecrire(k, v) { try { if (v == null) localStorage.removeItem(`immo-alertes:${k}`); else localStorage.setItem(`immo-alertes:${k}`, JSON.stringify(v)); } catch { /* rien */ } },
  };
  // Les deux recherches de Matteo. 1932 (Woluwe-Saint-Étienne) est retiré : hors de Bruxelles.
  const RECHERCHES = [
    ['À vendre à Bruxelles', 'https://www.immoweb.be/fr/recherche/all/a-vendre/bruxelles/arrondissement'],
    ['Maisons de rapport', 'https://www.immoweb.be/fr/recherche/all/a-vendre?countries=BE&isAnInvestmentProperty=true&postalCodes=BE-1200,BE-1150,BE-1030,BE-1031,BE-1033,BE-1035,BE-1043,BE-1044,BE-1046,BE-1049,BE-1140,BE-1020&orderBy=newest'],
  ];
  const TRIS = {
    vente: [['m2', 'Moins cher au m²'], ['m2desc', 'Plus cher au m²'], ['ecart', 'Le plus sous la médiane'], ['surface', 'Plus grande surface']],
    rapport: [['m2', 'Moins cher au m²'], ['rendement', 'Loyers annuels / prix'], ['surface', 'Plus grande surface'], ['potentiel', 'Meilleur potentiel']],
  };
  const VUES = ['dernieres', 'selection', 'prix', 'reglages'];
  const form = $('#filtres');
  let etat = Pont.relie ? memoire.lire('etat') : null, groupe = memoire.lire('groupe') === 'rapport' ? 'rapport' : 'vente', enCours = false, luLe = 0, coupe = false, demande = false;

  function el(tag, classe, contenu) {
    const n = document.createElement(tag);
    if (classe) n.className = classe;
    if (contenu != null) n.append(...[contenu].flat().filter((x) => x != null && x !== false && x !== ''));
    return n;
  }
  function lienVers(url, texte) { const n = el('a', '', texte); n.href = url; n.target = '_blank'; n.rel = 'noopener noreferrer'; return n; }
  const versAnnonce = (id, texte) => lienVers(`https://www.immoweb.be/fr/annonce/${encodeURIComponent(id)}`, texte);
  const NOMS = { appartement: 'Appartement', maison: 'Maison', studio: 'Studio', immeuble: 'Immeuble', autre: 'Bien' };
  const lieu = (a) => (a.cp ? `${a.cp} ${ZONES[a.cp] ? ZONES[a.cp].nom : a.commune}` : 'Commune à compléter');
  const neufs = new Set(), animes = new Set(); // arrivés pendant que la page est ouverte ; déjà animés une fois
  function quand(date, arrivee) {
    const mn = arrivee ? Math.max(0, Math.floor((Date.now() - Date.parse(arrivee)) / 60000)) : Infinity;
    if (mn < 60) return mn < 1 ? 'reçu à l\'instant' : `reçu il y a ${mn} min`; if (mn < 1440) return `reçu il y a ${Math.floor(mn / 60)} h`;
    const j = joursDepuis(date, Date.now()); return j === 0 ? "reçu aujourd'hui" : j === 1 ? 'reçu hier' : `reçu il y a ${j} jours`;
  }
  const direz = (texte, erreur) => { const n = $('#retour'); n.hidden = !texte; n.className = erreur ? 'erreur' : ''; n.textContent = texte || ''; };

  // ---------- un bien ----------
  function medianeTexte(a) {
    if (a.ecart == null) return null;
    const p = Math.round(a.ecart * 100), ou = a.repere.large ? 'de tout Bruxelles' : `de ${a.commune}`;
    return el('span', `ecart${p <= -10 ? ' bon' : p >= 10 ? ' cher' : ''}`, `${p === 0 ? 'dans' : `${Math.abs(p)} % ${p < 0 ? 'sous' : 'au-dessus de'}`} la médiane ${ou}`);
  }
  function chiffre(a, tri) {
    const n = (v, unite) => (v == null ? ['–', el('small', '', ` ${unite}`)] : [v, el('small', '', ` ${unite}`)]);
    if (groupe === 'rapport' && tri === 'rendement') return n(a.rendement && pc(a.rendement).replace(' %', ''), '% brut');
    if (tri === 'surface') return n(a.surface && nf.format(a.surface), 'm²');
    if (tri === 'potentiel') return n(a.potentiel, '/100');
    return n(a.m2 && nf.format(a.m2), '€/m²');
  }
  const pastille = (a) => { const s = note(a, groupe); return s == null || !(a.m2 || a.rendement) ? null : el('span', 'score', `${groupe === 'rapport' ? 'Potentiel' : 'Note'} ${s}/100${groupe === 'rapport' && !a.rendement ? ', sans les loyers' : ''}`); };

  function ligne(a, i, tri, rang) {
    const rapport = groupe === 'rapport', z = ZONES[a.cp];
    const prix = el('div', 'prix', a.prix ? euros(a.prix) : 'Prix à compléter');
    if (a.prixPrecedent && a.prix) prix.append(el('s', '', euros(a.prixPrecedent)));
    const infos = [a.surface ? `${nf.format(a.surface)} m²` : 'surface manquante', a.chambres != null && `${a.chambres} ch.`, a.logements && `${a.logements} logements`, a.peb && `PEB ${a.peb}`, a.special, quand(a.premiere, a.arrivee)].filter(Boolean).join(', ');
    const loyers = rapport && [a.loyer ? `${euros(a.loyer)} de loyers par mois` : 'loyers manquants', a.rendement && tri !== 'rendement' && `${pc(a.rendement)} brut`, a.loue === true && 'déjà loué'].filter(Boolean).join(', ');
    const arrets = rapport && z && `Arrêts dans le ${a.cp} : ${[z.metro && `${z.metro} métro`, z.train && `${z.train} train`, `${z.tram} tram`, `${z.bus} bus`].filter(Boolean).join(', ')}`;
    const titre = a.titre || (a.commune ? `${NOMS[a.type]} à ${z ? z.nom : a.commune}` : NOMS[a.type]);
    return el('li', neufs.has(a.id) ? 'neuf' : '', [
      el('span', 'rang', rang ? String(i + 1) : ''),
      el('div', 'm2', [...chiffre(a, tri), medianeTexte(a), pastille(a)]),
      el('div', 'bien', [el('span', 'plaque', lieu(a)), neufs.has(a.id) && el('span', 'badge', 'Nouveau'), el('div', '', versAnnonce(a.id, titre)), el('div', 'details', infos), loyers && el('div', 'details', loyers), arrets && el('div', 'details', arrets), a.ecart < -0.45 && el('div', 'details alerte', 'Prix très bas : vérifie la surface et l\'état.'), formulaire(a)]),
      prix,
    ]);
  }

  // ---------- le fil « Nouveautés » : un message par nouveau bien et par baisse de prix, le plus récent en haut ----------
  function messages(biens, evenements) {
    const parId = new Map(biens.map((a) => [a.id, a]));
    const m = biens.map((a) => ({ a, quoi: 'nouveau', t: a.arrivee ? Date.parse(a.arrivee) : Date.parse(`${a.premiere}T12:00`) }));
    for (const e of evenements || []) if (e.quoi === 'baisse' && parId.has(e.id)) m.push({ a: parId.get(e.id), quoi: 'baisse', t: Date.parse(e.quand) });
    return m.sort((x, y) => y.t - x.t || Number(y.a.id) - Number(x.a.id));
  }
  const jourDe = (t) => new Date(t).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
  function message({ a, quoi, t }) {
    const z = ZONES[a.cp], ou = z ? z.nom : a.commune, nom = NOMS[a.type], neuf = a.exemple || neufs.has(quoi === 'baisse' ? `${a.id}-baisse` : a.id), titre = a.titre || (ou ? `${nom} à ${ou}` : nom);
    const phrase = quoi === 'baisse' ? `Baisse de prix${ou ? ` à ${ou}` : ''}` : a.rapport ? `Nouvelle maison de rapport à ${ou}` : `Nouveau bien${ou ? ` à ${ou}` : ''}`;
    const prix = el('div', 'fil-prix', a.prix ? euros(a.prix) : 'Prix à compléter');
    if (a.prixPrecedent && a.prix) prix.append(' ', el('s', '', euros(a.prixPrecedent)));
    const infos = [a.surface ? `${nf.format(a.surface)} m²` : 'surface manquante', a.m2 && `${nf.format(a.m2)} €/m²`, a.chambres != null && `${a.chambres} ch.`, a.logements && `${a.logements} logements`, a.peb && `PEB ${a.peb}`, a.special].filter(Boolean).join(', ');
    const loyers = a.rapport && [a.loyer ? `${euros(a.loyer)} de loyers par mois` : 'loyers manquants', a.rendement && `${pc(a.rendement)} brut`, a.loue === true && 'déjà loué'].filter(Boolean).join(', ');
    const heure = el('time', '', quand(a.premiere, new Date(t).toISOString())); heure.dateTime = new Date(t).toISOString(); heure.title = new Date(t).toLocaleString('fr-BE');
    const avatar = el('img', 'avatar'); avatar.src = 'icon-192.png'; avatar.alt = '';
    let photo = null; const url = a.exemple ? 'exemple.svg' : a.photo;
    if (url) { photo = el('img', 'photo'); photo.alt = ''; photo.referrerPolicy = 'no-referrer'; photo.addEventListener('error', () => photo.remove()); photo.src = url; }
    const cle = `${a.id}-${quoi}`, n = el('li', neuf && !animes.has(cle) ? 'neuf' : '', [avatar, el('div', 'corps', [
      el('div', 'entete', [el('strong', '', 'Immo'), el('span', 'bot', 'BOT'), quoi === 'nouveau' && !a.arrivee ? el('time', '', quand(a.premiere)) : heure, neuf && el('span', 'badge', a.exemple ? 'Exemple' : 'Nouveau')]),
      el('p', '', phrase),
      el('div', `fiche${quoi === 'baisse' ? ' baisse' : a.rapport ? ' rapport' : ''}`, [photo, a.exemple ? el('strong', '', titre) : versAnnonce(a.id, titre), prix, el('div', 'details', `${lieu(a)}, ${infos}`), loyers && el('div', 'details', loyers), medianeTexte(a), a.ecart < -0.45 && el('div', 'details alerte', 'Prix très bas : vérifie la surface et l\'état.'), quoi === 'nouveau' && !a.exemple && el('div', 'bien', formulaire(a))]),
    ])]);
    animes.add(cle); return n;
  }
  function fil(biens, evenements) {
    let jour = null; const n = [];
    for (const m of messages(biens, evenements)) { const j = jourDe(m.t); if (j !== jour) { jour = j; n.push(el('li', 'jour', el('span', '', j === jourDe(Date.now()) ? 'Aujourd\'hui' : j))); } n.push(message(m)); }
    return n;
  }
  // ---------- l'essai : des biens inventés, postés un par un. Rien n'est enregistré ni envoyé au script. ----------
  const EXEMPLES = [
    { cp: 1050, type: 'appartement', prix: 285000, surface: 82, chambres: 2, peb: 'C' },
    { cp: 1030, type: 'immeuble', prix: 640000, surface: 310, logements: 4, loyer: 3400, loue: true, peb: 'E' },
    { cp: 1180, type: 'maison', prix: 495000, surface: 165, chambres: 4, peb: 'D' },
    { cp: 1000, type: 'studio', prix: 149000, surface: 34, chambres: 0, peb: 'D' },
    { cp: 1140, type: 'immeuble', prix: 520000, surface: 240, logements: 3, loyer: 2650, peb: 'F' },
    { baisse: 285000, prix: 269000 },
  ];
  let essai = null, minuteur = 0;
  function finirEssai() { clearInterval(minuteur); essai = null; for (const k of [...animes]) if (k.startsWith('essai')) animes.delete(k); }
  function lancerEssai() {
    finirEssai(); essai = { annonces: [], evenements: [], reste: EXEMPLES.map((x, i) => ({ ...x, id: `essai${i}` })) };
    const poster = () => {
      const { baisse, ...x } = essai.reste.shift(), m = new Date().toISOString();
      if (baisse) { const a = essai.annonces.find((y) => y.prix === baisse); a.prixPrecedent = baisse; a.prix = x.prix; essai.evenements.push({ id: a.id, quoi: 'baisse', quand: m }); }
      else essai.annonces.push({ ...x, exemple: true, premiere: m.slice(0, 10), derniere: m.slice(0, 10), arrivee: m, prixPrecedent: null });
      if (!essai.reste.length) clearInterval(minuteur);
      afficher();
    };
    poster(); minuteur = setInterval(poster, 2500);
  }
  $('#essai button').addEventListener('click', () => { if (essai) finirEssai(); else lancerEssai(); afficher(); });

  // Lecture automatique tous les RYTHME jours, retentée le lendemain en cas de panne : au-delà, elle est arrêtée.
  const enRetard = () => Boolean(etat && etat.derniere) && Date.now() - Date.parse(etat.derniere) > (Calculs.RYTHME + 2) * 86400000;
  function battement() {
    const p = $('#bot'), t = etat && etat.derniere ? Date.parse(etat.derniere) : null, ok = t != null && !enRetard() && !etat.erreur && !coupe;
    p.className = ok ? 'ok' : 'arret';
    p.querySelector('span').textContent = coupe ? 'Le script Google n\'a pas répondu. Clique sur « Actualiser » pour réessayer.' : t == null ? 'Pas encore lu. Clique sur « Actualiser ».' : etat.erreur ? `Lecture en panne : ${etat.erreur}` : ok ? `Prochaine lecture automatique : ${jourDe(Math.max(t + Calculs.RYTHME * 86400000, Date.now()))}, vers 8 h. Pour lire tes mails maintenant, clique sur « Actualiser ».` : 'La lecture automatique est arrêtée. Clique sur « Actualiser ».';
  }

  // Seuls les trous laissés par le mail sont modifiables, plus la note du quartier.
  function formulaire(a) {
    const brut = etat.annonces.find((x) => x.id === a.id), perso = etat.perso[a.id] || {}, champs = [];
    const nombre = (nom, texte, min, max) => { if (brut[nom] != null) return; const i = el('input'); i.type = 'number'; i.name = nom; i.min = min; i.max = max; i.step = 1; i.value = perso[nom] ?? ''; champs.push(el('label', '', [texte, i])); };
    const choix = (nom, texte, options) => { const s = el('select', '', options.map(([v, t]) => new Option(t, v))); s.name = nom; s.value = String(perso[nom] ?? ''); champs.push(el('label', '', [texte, s])); };
    nombre('prix', 'Prix (€)', 10000, 50000000);
    if (brut.cp == null) choix('cp', 'Commune', [['', 'inconnue'], ...Object.entries(COMMUNES).map(([c, n]) => [c, `${c} ${n}`])]);
    nombre('surface', 'Surface (m²)', 8, 5000);
    if (brut.type === 'autre') choix('type', 'Type', [['', 'inconnu'], ...Object.entries(NOMS).filter(([t]) => t !== 'autre')]);
    if (a.rapport) {
      nombre('loyer', 'Loyers par mois (€)', 100, 500000); nombre('logements', 'Logements', 1, 300);
      if (brut.loue == null) choix('loue', 'Déjà loué', [['', 'inconnu'], ['true', 'oui'], ['false', 'non']]);
      choix('quartier', 'Quartier', [['', 'à noter'], ...[1, 2, 3, 4, 5].map((n) => [n, `${n}/5`])]);
    }
    if (!champs.length) return null;
    const f = el('form', 'completer', [...champs, el('button', '', 'Enregistrer')]), d = el('details', '', [el('summary', '', 'Compléter'), f]);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = f.querySelector('button'), v = {};
      for (const c of f.elements) if (c.name) v[c.name] = c.value === '' ? null : c.name === 'loue' ? c.value === 'true' : c.name === 'type' ? c.value : Number(c.value);
      b.disabled = true; b.textContent = 'Enregistrement…';
      try { recevoir(await Pont.appel('completer', { id: a.id, champs: v })); direz('Enregistré.'); } catch (x) { direz(x.message, true); b.disabled = false; b.textContent = 'Enregistrer'; }
    });
    return d;
  }

  // ---------- filtres ----------
  function lireFiltres() { const f = Object.fromEntries(new FormData(form)); f.prix = Number(f.prix) || 0; f.surface = Number(f.surface) || 0; return f; }
  const garderFiltre = (f) => (a) => (!f.commune || (groupe === 'rapport' ? String(a.cp) === f.commune : a.commune === f.commune)) && (groupe === 'rapport' || !f.type || a.type === f.type)
    && (!f.prix || a.prix <= f.prix) && (!f.surface || a.surface == null || a.surface >= f.surface) && (f.special || !a.special) && (groupe !== 'rapport' || !f.loue || a.loue === true);
  function monterFiltres() {
    const noms = groupe === 'rapport' ? Object.entries(ZONES).map(([cp, z]) => [`${cp} ${z.nom}`, cp]) : [...new Set(Object.keys(COMMUNES).map(communeDe))].sort((a, b) => a.localeCompare(b, 'fr')).map((c) => [c, c]);
    form.elements.commune.replaceChildren(new Option(groupe === 'rapport' ? 'Les 5 communes' : 'Les 19 communes', ''), ...noms.map(([t, v]) => new Option(t, v)));
    form.elements.tri.replaceChildren(...TRIS[groupe].map(([v, t]) => new Option(t, v)));
    form.reset();
    const garde = memoire.lire(`filtres-${groupe}`) || {};
    for (const c of form.elements) if (c.name in garde) { if (c.type === 'checkbox') c.checked = garde[c.name]; else c.value = garde[c.name]; if (c.tagName === 'SELECT' && c.selectedIndex < 0) c.selectedIndex = 0; }
  }
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => { memoire.ecrire(`filtres-${groupe}`, Object.fromEntries([...form.elements].map((c) => [c.name, c.type === 'checkbox' ? c.checked : c.value]))); afficher(); });

  // ---------- vues ----------
  const INTROS = {
    vente: { selection: 'Les 10 meilleurs biens du moment, refaits à chaque lecture.', dernieres: 'Le bot poste ici chaque nouveau bien et chaque baisse de prix, le plus récent en haut.', prix: 'Du moins cher au plus cher au m², ou selon ton tri.' },
    rapport: { selection: 'Les 10 immeubles au meilleur potentiel, refaits à chaque lecture.', dernieres: 'Le bot poste ici chaque nouvel immeuble et chaque baisse de prix, le plus récent en haut.', prix: 'Choisis le tri : prix au m², loyers annuels par rapport au prix, surface ou potentiel.' },
  };
  function liensImmoweb(cible) { $(cible).replaceChildren(el('ul', 'liens', RECHERCHES.map(([t, u]) => el('li', '', lienVers(u, `Ouvrir « ${t} » sur Immoweb`))))); }

  function historique() {
    const mot = { entre: (c) => `entré, n° ${c.rang}`, monte: (c) => `monté du n° ${c.avant} au n° ${c.rang}`, sort: () => 'sorti' };
    const jours = etat.historique.map((h) => ({ jour: h.jour, l: h.changements.filter((c) => c.groupe === groupe) })).filter((h) => h.l.length).slice(0, 14);
    $('#changements').hidden = !jours.length;
    $('#changements div').replaceChildren(...jours.map((h, i) => {
      const d = el('details', '', [el('summary', '', `${new Date(`${h.jour}T12:00`).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' })} : ${pluriel(h.l.length, 'changement', 'changements')}`),
        el('ul', '', h.l.map((c) => el('li', '', [versAnnonce(c.id, [c.commune || 'Bien', c.prix && euros(c.prix)].filter(Boolean).join(', ')), ` ${mot[c.quoi](c)}`])))]);
      d.open = i === 0; return d;
    }));
  }

  function messageVide(prets, vue) {
    const s = $('#vide'), dansLeGroupe = prets.some((a) => a.actif && dansGroupe(a, groupe));
    if (dansLeGroupe) {
      const n = prets.filter((a) => a.actif && dansGroupe(a, groupe)).length, b = el('button', '', 'Effacer les filtres'); b.type = 'button';
      b.addEventListener('click', () => { memoire.ecrire(`filtres-${groupe}`, {}); monterFiltres(); afficher(); });
      return s.replaceChildren(el('p', '', vue === 'selection' ? 'Aucun bien à classer avec ces filtres. Il faut au moins un prix et une surface.' : `Tes filtres cachent ${n > 1 ? `les ${n} biens reçus` : 'le seul bien reçu'}. Élargis le prix, la surface ou la commune.`), b);
    }
    const [t, u] = RECHERCHES[groupe === 'rapport' ? 1 : 0];
    s.replaceChildren(el('h2', '', groupe === 'rapport' ? 'Pas encore de maison de rapport' : 'Pas encore d\'annonces'),
      el('p', '', 'Le site se remplit avec les mails d\'alerte envoyés à ton adresse dédiée. Vérifie que cette alerte existe :'),
      el('ol', '', [el('li', '', lienVers(u, `Ouvre la recherche « ${t} » sur Immoweb`)), el('li', '', 'Connecte-toi avec l\'adresse dédiée, enregistre la recherche et active l\'alerte par e-mail.'), el('li', '', 'Quand un mail est arrivé, clique sur « Actualiser », ou attends la lecture automatique, tous les 3 jours.')]));
  }

  function afficherReglages() {
    const m = etat ? etat.mails : { lus: 0, autres: 0 }, n = etat ? etat.nonLus : [];
    $('#lecture').replaceChildren(...(etat ? [
      etat.compte && el('li', '', `Boîte lue : ${etat.compte}`), el('li', '', etat.derniere ? `Dernière lecture : ${new Date(etat.derniere).toLocaleString('fr-BE', { dateStyle: 'long', timeStyle: 'short' })}` : 'Aucune lecture pour l\'instant'),
      el('li', '', `${pluriel(m.lus, 'mail d\'alerte lu', 'mails d\'alerte lus')} sur 60 jours`), el('li', n.length ? 'alerte' : '', `${pluriel(n.length, 'mail non lu', 'mails non lus')} par le site`), m.autres ? el('li', '', `${pluriel(m.autres, 'autre mail', 'autres mails')} d'Immoweb, sans annonce pour toi`) : null,
      etat.erreur && el('li', 'alerte', `Dernière erreur : ${etat.erreur}`),
    ].filter(Boolean) : [el('li', '', 'Chargement…')]));
    $('#non-lus').hidden = !n.length;
    $('#non-lus summary').textContent = 'Voir les mails non lus';
    $('#non-lus ul').replaceChildren(...n.map((x) => el('li', '', `${x.recu}, « ${x.sujet} » : ${x.raison}`)));
    Notifs.afficher();
  }

  const vueActuelle = () => { const v = location.hash.slice(1); return VUES.includes(v) ? v : 'dernieres'; };
  function afficher() {
    const relie = Pont.relie, vue = vueActuelle();
    $('#maj').hidden = !relie; $('#demarrer').hidden = relie; $('#reglages').hidden = !relie || vue !== 'reglages'; $('#biens').hidden = !relie || vue === 'reglages';
    if (!relie) return;
    const vieux = enRetard();
    $('#etat').textContent = !etat ? 'Chargement…' : [etat.derniere ? `Lu le ${new Date(etat.derniere).toLocaleString('fr-BE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : 'Pas encore lu', etat.nonLus.length && `${pluriel(etat.nonLus.length, 'mail non lu', 'mails non lus')} par le site`, vieux && 'la lecture automatique est arrêtée'].filter(Boolean).join(', ');
    if (vue === 'reglages') return afficherReglages();
    if (!etat) { $('#liste').replaceChildren(); return; }

    for (const b of $$('#groupes button')) b.setAttribute('aria-pressed', String(b.dataset.groupe === groupe));
    for (const l of $$('nav a')) { if (l.hash === `#${vue}`) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current'); }
    for (const n of $$('[data-pour]')) n.hidden = n.dataset.pour !== groupe;
    for (const n of $$('[data-vue]')) n.hidden = n.dataset.vue !== vue;
    $('#intro').textContent = INTROS[groupe][vue];
    const prets = preparer(etat.annonces, etat.perso, Date.now()), f = lireFiltres(), garder = garderFiltre(f), tri = vue === 'prix' ? f.tri || 'm2' : vue === 'dernieres' ? 'recent' : groupe === 'rapport' ? 'rendement' : 'm2';
    const liste = vue === 'selection' ? selection(prets, groupe, garder) : trier(prets.filter((a) => a.actif && complet(a) && dansGroupe(a, groupe) && garder(a)), tri);
    const trous = prets.filter((a) => a.actif && !complet(a) && (groupe === 'vente' || (a.type === 'immeuble' && (!a.cp || ZONES[a.cp]))));
    // Un tri doit montrer son chiffre ; ailleurs, le plus utile.
    const direct = vue === 'dernieres', tous = direct ? prets.filter((a) => a.actif && ((complet(a) && dansGroupe(a, groupe)) || trous.includes(a)) && garder(a)) : [];
    $('#bot').hidden = !direct; $('#liste').className = direct ? 'fil' : ''; if (direct) battement();
    $('#essai').hidden = !direct; $('#essai button').textContent = essai ? 'Arrêter l\'essai' : 'Voir un essai';
    $('#essai span').textContent = essai ? 'Essai : ces biens sont inventés. Une vraie annonce y met fin toute seule.' : '';
    if (direct && essai) { $('#liste').replaceChildren(...fil(preparer(essai.annonces, {}, Date.now()), essai.evenements)); $('#vide').hidden = $('#incompletes').hidden = $('#changements').hidden = true; return; }
    if (direct) $('#liste').replaceChildren(...fil(tous, etat.evenements)); else $('#liste').replaceChildren(...liste.map((a, i) => ligne(a, i, tri === 'recent' ? (groupe === 'rapport' ? 'rendement' : 'm2') : tri, vue !== 'dernieres')));
    $('#incompletes').hidden = direct || !trous.length; $('#incompletes ol').replaceChildren(...trous.map((a, i) => ligne(a, i, 'm2', false)));
    $('#vide').hidden = (direct && tous.length > 0) || liste.length > 0 || (trous.length > 0 && !prets.some((a) => complet(a) && dansGroupe(a, groupe)));
    if (!$('#vide').hidden) messageVide(prets, vue);
    if (vue === 'selection') historique(); else $('#changements').hidden = true;
  }

  // ---------- données ----------
  function recevoir(e) {
    const avant = neufs.size;
    if (etat && etat.derniere) { const connus = new Set(etat.annonces.map((a) => a.id)); for (const a of e.annonces) if (!connus.has(a.id)) neufs.add(a.id);
      for (const x of e.evenements || []) if (x.quoi === 'baisse' && x.quand > etat.derniere) neufs.add(`${x.id}-baisse`); }
    if (neufs.size > avant) finirEssai();
    document.title = neufs.size ? `(${neufs.size}) Immo Bruxelles` : 'Immo Bruxelles';
    etat = e; luLe = Date.now(); memoire.ecrire('etat', e); Notifs.suivre(e.vapid).catch(() => {}); afficher();
  }
  async function charger() { if (!Pont.relie || enCours || demande) return; demande = true; try { const e = await Pont.appel('etat', { serie: etat && etat.evenements ? etat.serie : 0 }, undefined, 330000); coupe = false; if (e.inchange) { luLe = Date.now(); if (e.derniere) etat.derniere = e.derniere; afficher(); } else recevoir(e); } catch (e) { coupe = true; if (etat) battement(); else { direz(e.message, true); $('#etat').textContent = 'Non chargé'; } } finally { demande = false; } }
  async function actualiser() {
    const b = $('#actualiser'); if (enCours) return;
    enCours = true; b.disabled = true; b.textContent = 'Lecture…'; direz('');
    let nouvelles = 0, baisses = 0;
    try {
      const endpoint = await Notifs.endpoint().catch(() => undefined);
      for (let i = 0; i < 15; i++) {
        const r = await Pont.appel('actualiser', { endpoint }, undefined, 330000); recevoir(r.etat);
        if (r.tropTot) { direz('Déjà relu il y a quelques secondes.'); return; }
        nouvelles += r.nouvelles; baisses += r.baisses;
        if (!r.reste) break;
        direz(`Encore ${pluriel(r.reste, 'mail', 'mails')} à lire…`);
      }
      const t = [nouvelles && pluriel(nouvelles, 'nouvelle annonce', 'nouvelles annonces'), baisses && pluriel(baisses, 'baisse de prix', 'baisses de prix')].filter(Boolean).join(', ');
      direz(t ? `${t}.` : 'Alertes relues : rien de nouveau.');
    } catch (e) { direz(e.message, true); } finally { enCours = false; b.disabled = false; b.textContent = 'Actualiser'; }
  }
  $('#actualiser').addEventListener('click', actualiser);
  for (const b of $$('#groupes button')) b.addEventListener('click', () => { groupe = b.dataset.groupe; memoire.ecrire('groupe', groupe); monterFiltres(); afficher(); });

  // ---------- liaison ----------
  async function brancher(texte) {
    await Pont.brancher(texte); etat = null; memoire.ecrire('etat', null);
    if (location.hash !== '#dernieres') history.replaceState(null, '', '#dernieres');
    afficher(); direz('Appareil relié.'); await charger();
    if (etat && !etat.derniere) await actualiser();
  }
  for (const f of $$('[data-brancher]')) f.addEventListener('submit', async (e) => {
    e.preventDefault(); const b = f.querySelector('button'), i = f.querySelector('input'); b.disabled = true; direz('');
    try { await brancher(i.value.trim()); i.value = ''; } catch (x) { direz(x.message, true); $('#retour').scrollIntoView({ block: 'center' }); }
    b.disabled = false;
  });
  let propose = null;
  function lireHash() {
    if (!location.hash.startsWith('#relier=')) return;
    propose = Pont.lireLien(location.hash) && location.hash;
    history.replaceState(null, '', location.pathname); // la clé ne reste pas dans la barre d'adresse
    if (!propose) return direz('Ce lien de liaison est incomplet. Copie-le à nouveau.', true);
    $('#relier-texte').textContent = Pont.relie ? 'Cet appareil est déjà relié. Ce lien remplacera la liaison actuelle. Accepte seulement s\'il vient de ton propre appareil.' : 'Accepte seulement si ce lien vient de ton propre appareil.';
    $('#relier').hidden = false;
  }
  $('#relier-non').addEventListener('click', () => { $('#relier').hidden = true; propose = null; });
  $('#relier-oui').addEventListener('click', async (e) => { e.target.disabled = true; try { await brancher(propose); $('#relier').hidden = true; } catch (x) { direz(x.message, true); } e.target.disabled = false; });

  async function copier(bouton, texte) {
    const avant = bouton.dataset.texte || (bouton.dataset.texte = bouton.textContent);
    try { await navigator.clipboard.writeText(await texte()); bouton.textContent = 'Copié'; } catch { bouton.textContent = 'Copie impossible'; }
    setTimeout(() => { bouton.textContent = avant; }, 2000);
  }
  for (const b of $$('[data-copier]')) b.addEventListener('click', () => copier(b, () => b.dataset.copier));
  // Chargés d'avance : Safari refuse de copier après une attente réseau.
  if (!Pont.relie) for (const b of $$('[data-fichier]')) {
    let t = null; const lire = async () => { const r = await fetch(b.dataset.fichier); if (!r.ok) throw new Error('fichier'); return (t = await r.text()); };
    lire().catch(() => {}); b.addEventListener('click', () => copier(b, () => t || lire()));
  }
  $('#montrer-lien').addEventListener('click', async (e) => {
    e.target.hidden = true; $('#lien-zone').hidden = false;
    if (!window.qrcode) await new Promise((r) => { const s = el('script'); s.src = 'commun/qr.js'; s.onload = s.onerror = r; document.head.append(s); });
    if (window.qrcode) { const q = qrcode(0, 'L'); q.addData(Pont.lienAppareil()); q.make(); $('#qr').innerHTML = q.createSvgTag({ scalable: true, margin: 8 }); }
  });
  $('#copier-lien').addEventListener('click', (e) => copier(e.target, () => Pont.lienAppareil()));
  let sur = 0;
  $('#debrancher').addEventListener('click', async (e) => {
    if (Date.now() - sur > 5000) { sur = Date.now(); e.target.textContent = 'Clique encore pour confirmer'; setTimeout(() => { e.target.textContent = 'Débrancher'; }, 5000); return; }
    await Notifs.desactiver().catch(() => {}); await Pont.debrancher(); memoire.ecrire('etat', null); location.hash = ''; location.reload();
  });

  window.addEventListener('hashchange', () => { lireHash(); direz(''); afficher(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - luLe > 300000) reprendre(); });
  // Retour sur la page : reprend ce que le script a déjà lu, sans regarder la boîte. Jamais pendant une saisie, pour ne rien effacer.
  const reprendre = () => { if (!document.hidden && !$('.bien details[open]') && !document.activeElement.closest('.completer')) charger(); };
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'dernieres') location.hash = '#dernieres'; charger(); });
  liensImmoweb('#liens-immoweb'); liensImmoweb('#liens-immoweb-2');
  monterFiltres(); lireHash(); afficher();
  Notifs.pret().catch(() => {}).then(charger);
})();
