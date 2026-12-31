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
