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
