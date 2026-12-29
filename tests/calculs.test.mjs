import test from 'node:test';
import assert from 'node:assert/strict';
import '../commun/communes.js';
import '../commun/calculs.js';
import '../script/annonces.js';
const { preparer, selection, trier, comparer, potentiel, transports, mediane } = globalThis.Calculs;
const { fusionner, noter } = globalThis.Annonces;
const T = Date.parse('2027-01-10T12:00:00Z');
const bien = (id, plus) => ({ id: String(id), prix: 300000, surface: 100, cp: 1090, type: 'appartement', special: null, loyer: null, logements: null, premiere: '2027-01-09', derniere: '2027-01-09', prixPrecedent: null, ...plus });
const idl = (l) => l.map((a) => a.id);

test('les 19 communes', () => assert.equal(new Set(Object.values(COMMUNES).map((n) => n.replace(/ \(.*/, ''))).size, 19));
test('médiane', () => { assert.equal(mediane([3, 1, 2]), 2); assert.equal(mediane([1, 2, 3, 4]), 2.5); assert.equal(mediane([]), null); });
test('repère : la commune à partir de 5 biens, sinon Bruxelles (signalé), sinon rien', () => {
  const jette = [1, 2, 3, 4, 5].map((i) => bien(i));
  assert.equal(preparer(jette.slice(1), {}, T)[0].repere, null);
  const l = preparer([...jette, bien(6, { cp: 1180, prix: 150000 })], {}, T);
  assert.deepEqual([l[0].repere.large, l[0].repere.nombre], [false, 5]);
  assert.equal(l[5].repere.large, true); assert.equal(l[5].ecart, -0.5);
});
test('un immeuble n\'est pas comparé aux appartements', () => {
  assert.equal(preparer([...[1, 2, 3, 4, 5].map((i) => bien(i)), bien(6, { type: 'immeuble' })], {}, T)[5].repere, null);
});
test('sélection : moins cher, baisse et fraîcheur montent ; viagers, vieux et incomplets dehors', () => {
  const l = preparer([...[1, 2, 3, 4, 5].map((i) => bien(i)), bien(6, { prix: 200000 }), bien(7, { prixPrecedent: 340000 }), bien(8, { premiere: '2026-12-15' }),
    bien(9, { special: 'viager', prix: 50000 }), bien(10, { derniere: '2026-10-01', prix: 100000 }), bien(11, { surface: null }), bien(12, { prix: null }), bien(13, { cp: null })], {}, T);
  const s = idl(selection(l, 'vente'));
  assert.deepEqual(s.slice(0, 2), ['6', '7']); assert.equal(s.at(-1), '8');
  for (const id of ['9', '10', '11', '12', '13']) assert.ok(!s.includes(id), id);
});
test('maisons de rapport : 5 zones, immeubles ; rendement seulement avec un vrai loyer', () => {
  const l = preparer([bien(1, { type: 'immeuble', cp: 1030, loyer: 2000 }), bien(2, { type: 'immeuble', cp: 1050, loyer: 9000 }), bien(3, { cp: 1030, loyer: 1000 }), bien(4, { type: 'immeuble', cp: 1020, surface: null })], { 4: { quartier: 5 } }, T);
  assert.deepEqual(l.map((a) => a.rapport), [true, false, false, true]);
  assert.equal(l[0].rendement, 0.08); assert.equal(l[3].rendement, null);
  assert.deepEqual(idl(selection(l, 'rapport')), ['1']); // le 4 n'a ni loyer ni surface
});
test('potentiel borné, monte avec loyer et quartier', () => {
  const r = (p) => potentiel(bien(1, { type: 'immeuble', cp: 1030, loyer: 1200, ...p }));
  assert.ok(r({ loyer: 1800 }) > r()); assert.ok(r({ quartier: 5 }) > r({ quartier: 1 })); assert.equal(transports(1020), 1);
  assert.ok(r({ loyer: 90000 }) <= 100);
});
test('tris : valeurs manquantes toujours à la fin', () => {
  const l = preparer([bien(1), bien(2, { surface: null }), bien(3, { prix: 200000 })], {}, T);
  assert.deepEqual(idl(trier(l, 'm2')), ['3', '1', '2']); assert.deepEqual(idl(trier(l, 'm2desc')), ['1', '3', '2']);
  assert.equal(idl(trier(l, 'surface')).at(-1), '2');
});
test('changements de sélection', () => {
  assert.deepEqual(comparer(['a', 'b', 'c'], ['c', 'a', 'd']), [{ id: 'c', quoi: 'monte', rang: 1, avant: 3 }, { id: 'd', quoi: 'entre', rang: 3 }, { id: 'b', quoi: 'sort', avant: 2 }]);
});
const m = (id, plus) => ({ id: String(id), prix: 200000, surface: 100, cp: 1090, type: 'appartement', recu: '2027-01-04', ...plus });
test('fusion : doublons, baisse, vieux mail, valeur absente', () => {
  const un = fusionner([], [m(1), m(1)]); assert.deepEqual([un.annonces.length, un.nouvelles, un.baisses], [1, ['1'], []]);
  const deux = fusionner(un.annonces, [m(1, { prix: 180000, surface: null, recu: '2027-01-10' })]);
  assert.deepEqual([deux.annonces[0].prix, deux.annonces[0].prixPrecedent, deux.annonces[0].surface, deux.baisses], [180000, 200000, 100, ['1']]);
  const trois = fusionner(deux.annonces, [m(1, { recu: '2027-01-01' })]);
  assert.deepEqual([trois.annonces[0].prix, trois.annonces[0].premiere, trois.annonces[0].derniere], [180000, '2027-01-01', '2027-01-10']);
  assert.deepEqual(fusionner(un.annonces, [m(1, { prix: 220000, recu: '2027-01-11' })]).baisses, []);
  const douteuse = fusionner(un.annonces, [{ id: '1', type: 'autre', cp: null, recu: '2027-01-12' }]).annonces[0];
  assert.deepEqual([douteuse.prix, douteuse.type, douteuse.derniere], [200000, 'appartement', '2027-01-12']);
});
test('valeurs incohérentes : null, jamais corrigées', () => {
  const a = fusionner([], [m(1, { prix: 12, surface: 99999, cp: 1300, loyer: NaN })]).annonces[0];
  assert.deepEqual([a.prix, a.surface, a.cp, a.loyer], [null, null, null, null]);
});
test('notes à la main : remplissent les trous seulement, effaçables, vérifiées', () => {
  const p = noter({}, { surface: 80, loyer: 900 }); assert.deepEqual(p, { surface: 80, loyer: 900 });
  assert.deepEqual(noter(p, { loyer: null }), { surface: 80 });
  assert.throws(() => noter({}, { surface: 'x' })); assert.throws(() => noter({}, { cp: 1932 }));
  assert.equal(preparer([bien(1)], { 1: { surface: 50 } }, T)[0].surface, 100);
  assert.equal(preparer([bien(1, { surface: null })], { 1: { surface: 50 } }, T)[0].m2, 6000);
});
