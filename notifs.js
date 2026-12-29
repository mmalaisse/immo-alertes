// Carte « Notifications » des réglages : une activation par appareil.
(() => {
  const $ = (id) => document.getElementById(id), PAGE = new URL('./', location.href).href;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const mobile = iphone || /Android/.test(navigator.userAgent);
  const installee = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const possible = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  const octets = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  let reg = null, vapid = null;

  // `serviceWorker.ready` peut rendre celui d'un dossier parent : on attend le nôtre.
  async function pret() {
    if (reg && reg.active) return reg;
    reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    const w = reg.active || reg.waiting || reg.installing;
    if (!reg.active) await new Promise((ok, ko) => w.addEventListener('statechange', () => (w.state === 'activated' ? ok() : w.state === 'redundant' && ko(new Error('Installation interrompue. Recharge la page.')))));
    return reg;
  }
  const abonnement = async () => (possible && reg ? reg.pushManager.getSubscription() : null);
  const memeCle = (s) => { const k = s.options.applicationServerKey; return !k || String(new Uint8Array(k)) === String(octets(vapid)); };

  async function activer() {
    if (await Notification.requestPermission() !== 'granted') return;
    const r = await pret(); let s = await r.pushManager.getSubscription();
    if (s && !memeCle(s)) { await s.unsubscribe(); s = null; } // le script a été réinstallé
    s = s || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(vapid) });
    await Pont.garder('vu.json', new Date().toISOString());
    await Pont.appel('abonner', { endpoint: s.endpoint, appareil: iphone ? 'iPhone' : mobile ? 'Android' : 'PC' });
  }
  async function desactiver() {
    const s = await abonnement(); if (!s) return;
    await Pont.appel('desabonner', { endpoint: s.endpoint }).catch(() => {}); // un abonnement mort est aussi supprimé à l'envoi suivant
    await s.unsubscribe();
  }
  async function essai() {
    await Pont.appel('essai', { endpoint: (await abonnement()).endpoint });
    $('n-retour').textContent = 'Envoyé. La notification arrive dans quelques secondes.';
  }

  function bouton(texte, action, second) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = texte; if (second) b.className = 'second';
    b.onclick = async () => {
      b.disabled = true; $('n-retour').textContent = '';
      try { await action(); } catch (e) { $('n-retour').textContent = e.name === 'AbortError' ? 'Le navigateur n\'a pas pu joindre son service de notifications. Dans Brave ou Opera, essaie avec Chrome ou Edge.' : e.message; }
      b.disabled = false; if (action !== essai) await afficher();
    };
    return b;
  }
  function montrer(titre, texte, boutons = [], etapes = []) {
    $('n-titre').textContent = titre; $('n-texte').textContent = texte;
    $('n-etapes').hidden = !etapes.length; $('n-etapes').replaceChildren(...etapes.map((t) => { const l = document.createElement('li'); l.textContent = t; return l; }));
    $('n-boutons').replaceChildren(...boutons);
  }
  async function afficher() {
    if (iphone && !installee) return montrer('Notifications : installe d\'abord l\'app', 'Sur iPhone, elles ne marchent que depuis l\'écran d\'accueil.', [bouton('Copier le lien de liaison', async () => { await navigator.clipboard.writeText(Pont.lienAppareil()); })],
      ['Copie le lien de liaison avec le bouton ci-dessous.', 'Dans Safari, touche Partager, puis « Sur l\'écran d\'accueil ».', 'Ouvre « Immo » depuis la nouvelle icône, puis « J\'ai déjà un appareil relié » et colle le lien.', 'Reviens ici, dans l\'app, et active les notifications.']);
    if (!possible) return montrer('Notifications impossibles ici', 'Ouvre le site dans Chrome, Edge, Firefox ou Safari, en version récente et hors navigation privée.');
    if (Notification.permission === 'denied') return montrer('Notifications bloquées', mobile ? 'Autorise-les dans les réglages du téléphone, rubrique Notifications, puis reviens ici.' : 'Clique sur l\'icône à gauche de l\'adresse de la page, autorise les notifications, puis recharge.');
    const s = await abonnement();
    if (Notification.permission !== 'granted' || !s) return montrer('Notifications désactivées', `Reçois les nouveaux biens et les baisses de prix sur ce ${mobile ? 'téléphone, même app fermée' : 'PC, tant que le navigateur tourne'}.`, vapid ? [bouton('Activer les notifications', activer)] : []);
    return montrer('Notifications activées', 'Cet appareil reçoit les nouveaux biens et les baisses de prix.', [bouton('Envoyer un test', essai, true), bouton('Désactiver', desactiver, true)]);
  }

  window.Notifs = {
    pret: () => (possible ? pret() : Promise.resolve(null)), afficher, desactiver,
    endpoint: async () => ((await abonnement()) || {}).endpoint,
    // À chaque ouverture : si l'adresse d'abonnement a changé, le script reçoit la nouvelle.
    async suivre(cle) {
      const neuve = vapid !== cle; vapid = cle; if (!neuve) return;
      const s = await abonnement(); if (!s || Notification.permission !== 'granted') return;
      if (!memeCle(s)) await s.unsubscribe();
      else await Pont.appel('abonner', { endpoint: s.endpoint, appareil: iphone ? 'iPhone' : mobile ? 'Android' : 'PC' });
    },
  };
})();
