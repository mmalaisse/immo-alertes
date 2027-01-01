// Liaison avec le script Google de Matteo. L'adresse et la clé restent sur l'appareil.
(() => {
  const K = 'immo-alertes:pont', PRIVE = 'immo-alertes-prive', PAGE = new URL('./', location.href).href;
  const URL_OK = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/, CLE_OK = /^[0-9a-f]{64}$/;
  const conf = () => { try { const c = JSON.parse(localStorage.getItem(K)); return c && URL_OK.test(c.url) && CLE_OK.test(c.cle) ? c : null; } catch { return null; } };
  // Le service worker ne voit pas localStorage : il lit cette copie.
  async function garder(nom, v) {
    if (!('caches' in window)) return;
    const c = await caches.open(PRIVE);
    if (v == null) await c.delete(PAGE + nom); else await c.put(PAGE + nom, new Response(JSON.stringify(v)));
  }

  async function appel(action, args = {}, c = conf(), delai = 60000) {
    if (!c) throw new Error('Cet appareil n\'est pas relié.');
    let r, j;
    try {
      // corps en texte simple : pas de pré-requête CORS, qu'Apps Script ne sait pas traiter
      r = await fetch(c.url, { method: 'POST', body: JSON.stringify({ cle: c.cle, action, args }), signal: AbortSignal.timeout(delai) });
    } catch (e) { throw new Error(!navigator.onLine ? 'Pas de connexion internet.' : e.name === 'TimeoutError' ? 'Google met trop de temps à répondre. Réessaie.' : 'Le script Google ne répond pas. Vérifie que l\'accès est réglé sur « Tout le monde ».'); }
    try { j = await r.json(); } catch { throw new Error('Mauvaise adresse, ou accès pas réglé sur « Tout le monde ».'); }
    if (!j.ok) throw new Error(j.erreur === 'refusé' ? 'Le script est déjà lié à un autre appareil. Utilise le lien donné par cet appareil dans Réglages.' : j.erreur);
    return j.resultat;
  }

  const b64 = { e: (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), d: (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/')) };
  function lireLien(texte) {
    const m = /#relier=([\w-]+)/.exec(texte || ''); if (!m) return null;
    try { const x = JSON.parse(b64.d(m[1])); return URL_OK.test(x.u) && CLE_OK.test(x.c) ? { url: x.u, cle: x.c } : null; } catch { return null; }
  }
  // texte : l'adresse /exec du script, ou le lien donné par un appareil déjà relié
  async function brancher(texte) {
    let c = lireLien(texte);
    if (!c) {
      const url = (String(texte).match(/https:\/\/script\.google\.com\/[^\s?#]+/) || [''])[0], deja = conf();
      if (!URL_OK.test(url)) throw new Error('Ce lien n\'est pas le bon, ou il est incomplet. Colle le lien copié dans Réglages (ou, à l\'installation, l\'adresse du script qui finit par /exec).');
      c = { url, cle: deja && deja.url === url ? deja.cle : [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('') };
    }
    await appel('jumeler', {}, c);
    localStorage.setItem(K, JSON.stringify(c));
    await garder('pont.json', c);
  }
  async function debrancher() { localStorage.removeItem(K); if ('caches' in window) await caches.delete(PRIVE); }
  const lienAppareil = () => { const c = conf(); return c ? `${PAGE}#relier=${b64.e(JSON.stringify({ u: c.url, c: c.cle }))}` : ''; };

  window.Pont = { get relie() { return Boolean(conf()); }, appel, lireLien, brancher, debrancher, lienAppareil, garder };
})();
