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
