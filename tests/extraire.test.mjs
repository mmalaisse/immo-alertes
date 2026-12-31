import test from 'node:test';
import assert from 'node:assert/strict';
import '../commun/communes.js';
import '../script/annonces.js';
import '../script/extraire.js';
import { lien, page, carte } from './exemples.mjs';
const { extraire, lireLien, lireDansLien, lienDeSuivi, montants, lireBloc } = globalThis.Extraction;
const lire = (h, suivre) => extraire({ html: page(h) }, suivre);
const ids = (r) => r.annonces.map((a) => [a.id, a.prix ?? null]);

test('lien direct : seulement une annonce immoweb.be en https', () => {
  assert.deepEqual(lireLien(lien(22000001, 1020, 'immeuble-a-appartements')), { id: '22000001', cp: 1020, type: 'immeuble', location: false });
  assert.equal(lireLien('https://www.immoweb.be/en/classified/house/for-sale/uccle/1180/22000002').type, 'maison');
  for (const u of ['https://immoweb.be.pirate.com/fr/annonce/22000001', 'http://www.immoweb.be/fr/annonce/22000001', 'javascript:alert(1)//fr/annonce/22000001', 'https://www.immoweb.be/fr/recherche/22000001', '', null]) assert.equal(lireLien(u), null);
});
test('adresse encodée dans un lien de suivi', () => {
  assert.equal(lireDansLien(`https://click.exemple.com/?u=${encodeURIComponent(encodeURIComponent(lien(22000003)))}`).id, '22000003');
});
test('montants : formats belges, prix au m², loyers et charges écartés du prix', () => {
  for (const t of ['250.000 €', '€ 250 000', '250\u202f000 €', 'EUR 250.000', '250000€', '1090 Jette, 2 ch. 250 000,00 €']) assert.equal(lireBloc(t).prix, 250000, t);
  assert.equal(lireBloc('250.000 € soit 12.500 €/m²').prix, 250000);
  assert.equal(lireBloc('250.000 € 260.000 €').prix, null);
  assert.equal(montants('€ 250.000 € 300.000').length, 2);
  const r = lireBloc('Immeuble 650.000 €, revenus locatifs 42.000 € / an, 4 appartements, entièrement loué, 1030 Schaerbeek, 320 m²');
  assert.deepEqual([r.prix, r.loyer, r.logements, r.loue, r.surface, r.cps], [650000, 3500, 4, true, 320, [1030]]);
  assert.equal(lireBloc('650.000 €, loyers 3.500 € par mois').loyer, 3500);
  assert.equal(lireBloc('650.000 €, loyer 3.500 €').loyer, null); // par mois ou par an ? inconnu
});
test('surface : terrain écarté, deux surfaces = inconnue', () => {
  assert.equal(lireBloc('120 m² terrain 300 m²').surface, null);
  assert.equal(lireBloc('120 m² habitables, jardin de 50 m²').surface, 120);
  assert.equal(lireBloc('90 m² ou 95 m²').surface, null);
  assert.equal(lireBloc('1.200 m²').surface, 1200);
});
test('carte image + texte + bouton', () => {
  const r = lire(carte({ id: 22000001 }) + carte({ id: 22000002, prix: '€ 310.000', cp: 1180, plus: '110 m²', type: 'maison' }));
  assert.equal(r.etat, 'lu');
  assert.deepEqual(r.annonces[0], { id: '22000001', type: 'appartement', cp: 1090, prix: 250000, surface: 85, chambres: 2, peb: null, special: null, loyer: null, logements: null, loue: null, photo: null });
  assert.deepEqual([r.annonces[1].cp, r.annonces[1].prix, r.annonces[1].type], [1180, 310000, 'maison']);
});
const a = (id, cp = 1020) => `<a href="${lien(id, cp)}">Voir</a>`;
test('titre puis texte, ou texte puis lien : la bonne moitié, même dans la même commune', () => {
  assert.deepEqual(ids(lire(`${a(22000001)}<p>200.000 €</p>${a(22000002)}<p>300.000 €</p>`)), [['22000001', 200000], ['22000002', 300000]]);
  assert.deepEqual(ids(lire(`<p>200.000 €</p>${a(22000001)}<p>300.000 €</p>${a(22000002)}`)), [['22000001', 200000], ['22000002', 300000]]);
});
test('prix manquant qui décalerait tout : rien n\'est attribué', () => {
  const r = lire(`<p>Prix sur demande</p>${a(22000001)}<p>300.000 €</p>${a(22000002)}`);
  assert.equal(r.etat, 'nonLu'); assert.deepEqual(ids(r), [['22000001', null], ['22000002', null]]);
});
test('ambigu (un prix avant et un prix après) : refusé', () => {
  const r = lire(`<p>400.000 €</p>${a(22000001)}<p>200.000 €</p>${a(22000002)}<p>300.000 €</p>`);
  assert.equal(r.etat, 'nonLu'); assert.ok(r.annonces.every((x) => !x.prix));
});
test('ancien prix barré ignoré, deux prix non barrés refusés', () => {
  assert.equal(lire(carte({ id: 22000001, prix: '<s>270.000 €</s> 250.000 €' })).annonces[0].prix, 250000);
  assert.equal(lire(carte({ id: 22000001, prix: '<span style="text-decoration:line-through">270.000 €</span> 250.000 €' })).annonces[0].prix, 250000);
  assert.equal(lire(carte({ id: 22000001, prix: '270.000 € 250.000 €' })).annonces[0].prix, undefined);
});
test('locations et communes hors zone ignorées', () => {
  assert.equal(lire(`<a href="${lien(22000001, 1090, 'appartement', 'a-louer')}">x</a> 1.200 €`).annonces.length, 0);
  const r = lire(carte({ id: 22000001, cp: 1932 })); assert.equal(r.annonces.length, 0); assert.equal(r.etat, 'autre');
});
test('liens de suivi : seulement les sous-domaines d\'Immoweb, jamais le site ni la désinscription', () => {
  assert.ok(lienDeSuivi('https://click.mail.immoweb.be/x?1'));
  for (const u of ['https://www.immoweb.be/x', 'https://immoweb.be/x', 'https://click.immoweb.be.pirate.com/x', 'http://click.immoweb.be/x', 'https://pirate.com/?.immoweb.be/']) assert.ok(!lienDeSuivi(u), u);
  const vus = [], suivre = (u) => { vus.push(u); return lien(22000009); };
  const r = lire(carte({ id: 1, href: 'https://click.immoweb.be/abc' }) + '<p>1 €</p><a href="https://click.immoweb.be/def">Se désabonner</a>', suivre);
  assert.deepEqual(vus, ['https://click.immoweb.be/abc']); assert.deepEqual(ids(r), [['22000009', 250000]]);
});
test('mail illisible compté, mail sans annonce mis de côté', () => {
  const r = lire('<a href="https://suivi.exemple.net/abc">Voir</a> 250.000 €');
  assert.equal(r.etat, 'nonLu'); assert.match(r.raison, /suivi\.exemple\.net/);
  assert.equal(lire('<p>Bienvenue</p>').etat, 'autre');
});
test('mail en texte seul : les chiffres du lien ne deviennent ni prix ni code postal', () => {
  const r = extraire({ texte: `Appartement 85 m²\n250.000 €\n${lien(22000001)}\n` });
  assert.deepEqual(ids(r), [['22000001', 250000]]);
});
test('photo : la première image du lien de l\'annonce, servie par Immoweb', () => {
  const c = (id, src, plus = '') => `<table><tr><td><a href="${lien(id)}"><img ${plus} src="${src}"></a></td><td><b>2${id % 10}0.000 €</b> 85 m²</td></tr></table>`, P = 'https://media-resize.immowebstatic.be/classifieds/a/1.jpg?w=1&amp;h=2';
  const f = (html) => Extraction.extraire({ html: page(html) }, () => null).annonces.map((a) => a.photo);
  assert.deepEqual(f(`<img src="https://image.my.immoweb.be/banniere.png">${c(22000001, P)}${c(22000002, 'https://image.my.immoweb.be/lib/2.jpg', 'width="100%"')}`), ['https://media-resize.immowebstatic.be/classifieds/a/1.jpg?w=1&h=2', 'https://image.my.immoweb.be/lib/2.jpg']);
  for (const [src, plus] of [['https://ailleurs.be/1.jpg'], ['http://image.my.immoweb.be/1.jpg'], ['https://immoweb.be.ailleurs.be/1.jpg'], ['https://click.my.immoweb.be/open.aspx'], ['https://image.my.immoweb.be/logo.png'], ['https://image.my.immoweb.be/x.png', 'width="1"']]) assert.deepEqual(f(c(22000003, src, plus)), [null], src);
});
test('version : index.html et sw.js portent le même numéro', async () => {
  const { readFileSync } = await import('node:fs'), l = (x) => readFileSync(new URL(`../${x}`, import.meta.url), 'utf8');
  const v = /immo-alertes-v(\d+)/.exec(l('sw.js'))[1], n = [...l('index.html').matchAll(/(?:src|href)="[^":]+\.(?:js|css)(\?v=(\d+))?"/g)].map((m) => m[2]);
  assert.ok(n.length > 3 && n.every((x) => x === v));
});
// Mise en page des vrais mails du 30 et 31/12/2026, avec des biens inventés.
const vrai = (...recherches) => `<p>Nouveau(x) bien(s)</p><a href="https://Www.immoweb.be/fr/customer_login.cfm?a=1">Découvrez-les maintenant</a>${recherches.map(([nom, ...biens]) => `<h2>Ma recherche '${nom}'</h2><a href="https://Www.immoweb.be/fr/emailAlert_reroute.cfm?a=1">Tous les biens correspondants</a>${biens.map(([id, prix, ou]) => { const u = `https://Www.immoweb.be/fr/annonce/${id}?utm=1`; return `<a href="${u}"><img src="https://media-resize.immowebstatic.be/classifieds/${id}/300x300/a.jpg"></a><a href="${u}"><p>${prix} €</p><p>6 ch. • 200 m²</p><p>${ou}</p></a><a href="${u}">Voir +</a>`; }).join('')}<p>Les professionnels de votre région</p><a href="https://Www.immoweb.be/fr/agence/a/1000001?a=1"><img src="x"></a>`).join('')}<p>Ne manquez aucun bien, téléchargez l'app !</p><p>© IMMOWEB SA/NV 2023 | Rue aux Laines, 70 | B-1000 Bruxelles |</p>`;
const resume = (h) => extraire({ html: h }).annonces.map((x) => [x.id, x.type, x.cp ?? null, x.prix ?? null]);
test('vrai format : l\'adresse d\'Immoweb en bas n\'est pas la commune, le type vient de la recherche', () => {
  const [x] = extraire({ html: vrai(['Maison (achat)', [22000001, '550 000', '1070 Anderlecht']]) }).annonces;
  assert.deepEqual([x.type, x.cp, x.prix, x.surface, x.chambres], ['maison', 1070, 550000, 200, 6]); assert.match(x.photo, /22000001/);
  assert.deepEqual(resume(vrai(['Maison (achat)', [22000001, '550 000', 'Commune inconnue']])), [['22000001', 'maison', null, 550000]]);
  assert.deepEqual(resume(vrai(['Maison de rapport (appart location)', [22000001, '599 000', '1020 Brussels']], ['Maison (achat)', [22000002, '545 000', '1080 Molenbeek-Saint-Jean'], [22000003, '400 000', '1190 Forest']])),
    [['22000001', 'immeuble', 1020, 599000], ['22000002', 'maison', 1080, 545000], ['22000003', 'maison', 1190, 400000]]);
  assert.equal(resume(vrai(['Maison et appartement', [22000001, '550 000', '1070 Anderlecht']]))[0][1], 'autre');
});
test('vrai format : un immeuble présent dans les deux recherches reste un immeuble, une seule fois', () => {
  const b = [22000001, '599 000', '1030 Schaerbeek'], attendu = [['22000001', 'immeuble', 1030, 599000]];
  assert.deepEqual(resume(vrai(['Maison de rapport', b], ['Maison (achat)', b])), attendu);
  assert.deepEqual(resume(vrai(['Maison (achat)', b], ['Maison de rapport', b])), attendu);
  const un = (type, recu) => ({ id: '22000001', type, prix: 599000, recu }), f = Annonces.fusionner([], [un('immeuble', '2026-12-30'), un('maison', '2026-12-31')]);
  assert.equal(f.annonces[0].type, 'immeuble');
});
