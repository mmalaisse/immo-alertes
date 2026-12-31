// Fonctionne hors ligne (réseau d'abord) et affiche les notifications. L'envoi reçu est vide :
// ce fichier va chercher le texte auprès du script Google, avec la clé gardée sur l'appareil.
// À chaque mise en ligne : même numéro ici et dans les « ?v= » d'index.html, sinon page neuve et ancien code peuvent se mélanger.
const C = 'immo-alertes-v6', PRIVE = 'immo-alertes-prive', PAGE = self.registration.scope;
const FICHIERS = ['./', './style.css', './app.js', './pont.js', './notifs.js', './commun/communes.js', './commun/calculs.js', './manifest.webmanifest', './icon-192.png', './exemple.svg'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => Promise.all(FICHIERS.map((u) => c.add(u).catch(() => {}))))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(PAGE)) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then((c) => c.put(e.request, k))); } return r; })
    .catch(async () => (await (await caches.open(C)).match(e.request, { ignoreSearch: true })) || Response.error()));
});

const lire = async (nom) => { const r = await (await caches.open(PRIVE)).match(PAGE + nom); return r ? r.json() : null; };
async function nouveautes() {
  const c = await lire('pont.json'), depuis = await lire('vu.json') || new Date(Date.now() - 86400000).toISOString();
  const r = await fetch(c.url, { method: 'POST', body: JSON.stringify({ cle: c.cle, action: 'nouveautes', args: { depuis } }), signal: AbortSignal.timeout(20000) });
  const j = await r.json(); if (!j.ok) throw new Error(j.erreur);
  await (await caches.open(PRIVE)).put(PAGE + 'vu.json', new Response(JSON.stringify(j.resultat.quand)));
  return j.resultat;
}
self.addEventListener('push', (e) => e.waitUntil((async () => {
  // Toujours une notification, même sans réseau : sinon l'iPhone coupe l'abonnement.
  const m = await nouveautes().catch(() => ({ titre: '🏠 Du nouveau dans tes alertes immo', corps: 'Ouvre le site pour voir les biens.', url: '#dernieres' }));
  await self.registration.showNotification(m.titre, { body: m.corps, icon: './icon-192.png', badge: './icon-192.png', tag: `immo-${m.quand || 'alerte'}`, renotify: true, data: { url: m.url } });
  for (const w of await self.clients.matchAll({ type: 'window' })) w.postMessage('maj');
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const u = String((e.notification.data || {}).url || ''), annonce = /^https:\/\/www\.immoweb\.be\/fr\/annonce\/\d{6,10}$/.test(u), url = annonce ? u : `${PAGE}#dernieres`;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (ws) => {
    const w = !annonce && ws.find((x) => x.url.startsWith(PAGE));
    if (!w) return self.clients.openWindow(url);
    w.postMessage('dernieres'); return w.focus();
  }));
});
