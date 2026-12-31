import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify, createHash, randomBytes, createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import '../script/vapid.js';
import { assembler } from '../outils/construire.mjs';
import { fauxGoogle } from './faux-google.mjs';
import { carte, page } from './exemples.mjs';

const outils = { sha256: (o) => [...createHash('sha256').update(Buffer.from(o)).digest()], hasard: () => [...randomBytes(32)] };
const clePublique = (p) => { const b = Buffer.from(p, 'base64url'); return createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b.subarray(1, 33).toString('base64url'), y: b.subarray(33).toString('base64url') }, format: 'jwk' }); };
const bonne = (jeton, publique) => { const [h, c, s] = jeton.split('.'); return verify('sha256', Buffer.from(`${h}.${c}`), { key: clePublique(publique), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')); };
const CLE = 'a'.repeat(64), JOUR = 86400000;
const mail = (n, html, plus) => ({ id: `m${n}`, date: Date.now() - (10 - n) * 3600000, html: page(html), ...plus });
const relie = (o) => { const g = fauxGoogle(o); assert.ok(g.poste({ cle: CLE, action: 'jumeler' }).ok); return { ...g, fait: (action, args) => { const r = g.poste({ cle: CLE, action, args }); if (!r.ok) throw new Error(r.erreur); return r.resultat; } }; };

test('Code.gs est à jour', () => assert.equal(readFileSync(new URL('../script/Code.gs', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), assembler()));
test('VAPID : clés et signatures acceptées par la bibliothèque standard', () => {
  for (let i = 0; i < 25; i++) {
    const c = Vapid.creerCles(outils.hasard), e = createECDH('prime256v1'); e.setPrivateKey(c.privee, 'hex');
    assert.equal(e.getPublicKey('base64url'), c.publique);
    const [, t, k] = /^vapid t=(\S+), k=(\S+)$/.exec(Vapid.jeton('https://fcm.googleapis.com', 'https://exemple.be/', c, Date.now(), outils));
    assert.ok(bonne(t, k)); assert.ok(!bonne(t.replace(/^./, 'f'), k));
    const p = JSON.parse(Buffer.from(t.split('.')[1], 'base64url')); assert.ok(p.exp - Date.now() / 1000 < 86400); assert.equal(p.aud, 'https://fcm.googleapis.com');
  }
});
test('clé : le premier appareil la fixe, les autres sont refusés', () => {
  const g = relie();
  for (const c of [{ cle: 'b'.repeat(64), action: 'jumeler' }, { cle: 'b'.repeat(64), action: 'etat' }, { action: 'etat' }, { cle: CLE, action: 'constructor' }, { cle: CLE, action: 'installer' }]) assert.deepEqual(g.poste(c), { ok: false, erreur: 'refusé' });
  assert.equal(g.declencheurs.length, 1); g.fait('jumeler'); assert.equal(g.declencheurs.length, 1);
  assert.ok(!JSON.stringify(g.fait('etat')).includes(JSON.parse(g.props.get('VAPID')).privee)); // la clé privée ne sort pas
});
test('actualiser : lit, compte, ne relit pas, limite la fréquence', () => {
  const boite = [mail(1, carte({ id: 22000001 }) + carte({ id: 22000002, cp: 1030, type: 'immeuble', prix: '600.000 €', plus: '300 m², loyers 3.000 €/mois' })), mail(2, '<a href="https://suivi.exemple.net/a">Voir</a> 1.000.000 €'), mail(3, '<p>Bienvenue</p>'), mail(4, carte({ id: 22000003 }), { de: 'Immoweb <x@immoweb.be.pirate.com>' })];
  const g = relie({ boite }), r = g.fait('actualiser', {});
  assert.equal(r.nouvelles, 2); assert.equal(r.etat.annonces.length, 2); assert.equal(r.etat.nonLus.length, 1); assert.deepEqual(r.etat.mails, { lus: 1, autres: 2 });
  assert.equal(r.etat.compte, 'aler…@example.com');
  assert.ok(g.fait('actualiser', {}).tropTot);
  g.props.set('DERNIER_ESSAI', '0'); assert.equal(g.fait('actualiser', {}).nouvelles, 0);
  assert.equal(r.etat.historique[0].changements.length, 3);
  g.monde.occupe = true; assert.match(g.poste({ cle: CLE, action: 'actualiser' }).erreur, /déjà en cours/);
});
test('beaucoup de mails : par lots, sans rien perdre, sous la limite des propriétés', () => {
  const boite = Array.from({ length: 95 }, (_, i) => mail(1, Array.from({ length: 8 }, (_, j) => carte({ id: 22000000 + i * 8 + j, cp: 1180 })).join(''), { id: `x${i}`, date: Date.now() - i * 60000 }));
  const g = relie({ boite }); assert.equal(g.fait('actualiser', {}).reste, 55); assert.equal(g.fait('actualiser', {}).reste, 15);
  const r = g.fait('actualiser', {}); assert.equal(r.reste, 0); assert.equal(r.etat.annonces.length, 760);
  assert.equal([...g.props.keys()].filter((k) => /^D\d/.test(k)).length, JSON.parse(g.props.get('DONNEES')).n); // pas d'anciens morceaux
});
test('compléter une annonce douteuse', () => {
  const g = relie({ boite: [mail(1, carte({ id: 22000001, prix: 'Prix sur demande' }))] }); g.fait('actualiser', {});
  const e = g.fait('completer', { id: '22000001', champs: { prix: 200000, surface: 100 } });
  assert.deepEqual(e.perso, { 22000001: { prix: 200000, surface: 100 } });
  assert.equal(e.historique[0].changements[0].quoi, 'entre');
  assert.throws(() => g.fait('completer', { id: '__proto__', champs: { prix: 200000 } }), /inconnue/);
});
test('notifications : envoi vide signé, texte servi à part, abonnement mort supprimé', () => {
  const vivant = 'https://fcm.googleapis.com/fcm/send/ok', mort = 'https://web.push.apple.com/mort';
  const g = relie({ boite: [], fetch: (u) => ({ code: u === mort ? 410 : 201 }) });
  for (const e of ['https://pirate.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.pirate.com/']) assert.throws(() => g.fait('abonner', { endpoint: e }), /non reconnu/);
  g.fait('abonner', { endpoint: vivant, appareil: 'PC' }); g.fait('abonner', { endpoint: mort, appareil: 'iPhone' });
  const depuis = new Date(Date.now() - 1000).toISOString();
  g.boite.push(mail(1, carte({ id: 22000001 }) + carte({ id: 22000002, cp: 1030, type: 'immeuble', prix: '600.000 €', plus: '300 m², loyers 3.000 €/mois' })));
  g.lire('lectureAutomatique()');
  assert.deepEqual(g.envois.map((e) => e.url).sort(), [vivant, mort].sort()); assert.ok(g.envois.every((e) => e.payload === ''));
  assert.ok(bonne(/t=(\S+),/.exec(g.envois[0].headers.Authorization)[1], g.fait('etat').vapid));
  assert.equal([...g.props.keys()].filter((k) => k.startsWith('ABO_')).length, 1);
  const n = g.fait('nouveautes', { depuis });
  assert.equal(n.titre, '🏠 2 nouveaux biens (1 maison de rapport)'); assert.equal(n.corps.split('\n')[0], 'Schaerbeek 600 000 €, 6,0 % brut, 2 000 €/m²');
  assert.match(g.fait('nouveautes', { depuis: n.quand }).corps, /Rien de nouveau/);
  g.boite.push(mail(2, carte({ id: 22000001, prix: '230.000 €' }))); g.props.set('DERNIER_ESSAI', '0'); g.envois.length = 0;
  g.fait('actualiser', { endpoint: vivant }); assert.equal(g.envois.length, 0); // l'appareil qui a cliqué n'est pas notifié
  assert.equal(g.fait('nouveautes', { depuis: n.quand }).titre, '🏠 1 baisse de prix');
});
test('panne de Gmail : l\'erreur est montrée, les données restent', () => {
  const g = relie({ boite: [mail(1, carte({ id: 22000001 }))] }); g.fait('actualiser', {});
  g.lire("Gmail.Users.Messages.list = () => { throw new Error('quota'); }; lectureAutomatique()");
  const e = g.fait('etat'); assert.equal(e.erreur, 'quota'); assert.equal(e.annonces.length, 1);
});
test('historique : comparé à la veille, un seul bloc par jour', () => {
  const g = relie({ boite: [mail(1, carte({ id: 22000001 }))] }); g.fait('actualiser', {});
  g.lire("var d = lireDonnees(); d.courante.jour = '2020-01-01'; d.historique[0].jour = '2020-01-01'; ecrireDonnees(d)");
  g.boite.push(mail(2, carte({ id: 22000002, prix: '200.000 €' })));
  for (let i = 0; i < 2; i++) { g.props.set('DERNIER_ESSAI', '0'); g.fait('actualiser', {}); }
  const h = g.fait('etat').historique; assert.equal(h.length, 2); assert.deepEqual(h[0].changements.map((c) => [c.id, c.quoi]), [['22000002', 'entre']]);
});
test('lecture automatique : sans nouveau mail, rien n\'est réécrit ni envoyé ; un nouveau mail arrive aussitôt', () => {
  const g = relie({ boite: [mail(1, carte({ id: 22000001 }))] }); g.lire('lectureAutomatique()');
  const e = g.fait('etat'); g.fait('abonner', { endpoint: 'https://fcm.googleapis.com/fcm/send/ok' });
  for (let i = 0; i < 3; i++) g.lire('lectureAutomatique()');
  const r = g.fait('etat', { serie: e.serie }); assert.ok(r.inchange); assert.ok(r.derniere >= e.derniere); assert.equal(g.envois.length, 0);
  g.boite.push(mail(2, carte({ id: 22000002 }))); g.lire('lectureAutomatique()');
  const f = g.fait('etat', { serie: e.serie }); assert.equal(f.annonces.length, 2); assert.equal(g.envois.length, 1);
  assert.ok(f.annonces.every((a) => !Number.isNaN(Date.parse(a.arrivee))));
  g.monde.occupe = true; g.lire('lectureAutomatique()'); // déjà en cours : passe son tour sans erreur
});
test('déclencheur : celui de chaque minute est remplacé par un seul, chaque matin', () => {
  const g = fauxGoogle(); g.declencheurs.push({ getHandlerFunction: () => 'lectureAutomatique' }, { getHandlerFunction: () => 'autre' });
  for (let i = 0; i < 2; i++) g.lire('installer()');
  assert.deepEqual(g.declencheurs.map((t) => [t.getHandlerFunction(), t.jours, t.heure]), [['autre', undefined, undefined], ['lectureProgrammee', 1, 8]]);
});
test('rythme : lit après 3 jours, pas avant, et retente le lendemain d\'une panne', () => {
  const g = relie({ boite: [] }); g.fait('actualiser', {}); g.boite.push(mail(1, carte({ id: 22000001 })));
  const vu = (jours) => { const q = new Date(Date.now() - jours * JOUR).toISOString(); g.lire(`var d = lireDonnees(); d.derniere = '${q}'; ecrireDonnees(d); PROPS.setProperty('PASSAGE', '${q}')`); g.lire('lectureProgrammee()'); return g.fait('etat').annonces.length; };
  assert.equal(vu(0), 0); assert.equal(vu(2), 0);
  g.lire("var liste = Gmail.Users.Messages.list; Gmail.Users.Messages.list = () => { throw new Error('quota'); }"); assert.equal(vu(3), 0); assert.equal(g.fait('etat').erreur, 'quota');
  g.lire('Gmail.Users.Messages.list = liste; lectureProgrammee()'); assert.equal(g.fait('etat').annonces.length, 1); assert.equal(g.fait('etat').erreur, null);
});
test('lecture programmée : plus de 40 mails sont tous lus en un passage', () => {
  const g = relie({ boite: Array.from({ length: 95 }, (_, i) => mail(1, carte({ id: 22000000 + i }), { id: `x${i}` })) }); g.lire('lectureProgrammee()');
  assert.equal(g.fait('etat').annonces.length, 95);
});
test('ouvrir le site ne lit pas la boîte, même avec l\'ancien site ; le bouton oui', () => {
  const g = relie({ boite: [mail(1, carte({ id: 22000001 }))] });
  for (const a of ['etat', 'direct']) assert.equal(g.fait(a, {}).annonces.length, 0);
  assert.equal(g.fait('actualiser', {}).nouvelles, 1);
});
