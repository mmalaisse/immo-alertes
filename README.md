# Immo Bruxelles

Site personnel qui classe des biens à vendre à Bruxelles : https://mmalaisse.github.io/immo-alertes/

**Ce dépôt est public : du code seulement.** Jamais d'annonce, d'adresse e-mail, d'adresse de script, de clé ni d'abonnement.

## Fonctionnement

- Une boîte Gmail dédiée reçoit les alertes e-mail d'Immoweb. La boîte habituelle n'est jamais lue.
- `script/Code.gs`, installé dans cette boîte avec Google Apps Script, lit ces mails (tous les 3 jours vers 8 h, `RYTHME` dans `commun/calculs.js`, ou tout de suite avec le bouton « Actualiser »), garde les annonces et les sert au site avec une clé fixée par le premier appareil.
- Les pages d'Immoweb ne sont jamais lues par un programme : ses conditions l'interdisent. Au plus, l'en-tête de redirection d'un lien de suivi `*.immoweb.be` est lu.
- Inconnu = `null`. Un prix, une surface, un loyer ou un code postal n'est jamais deviné ; il se complète à la main sur le site.
- Notifications : le script envoie un push vide signé (VAPID), et `sw.js` va chercher le texte auprès du script.

L'extraction (`script/extraire.js`) suit le format des vrais mails reçus fin décembre 2026 (test « vrai format »). Le lien et le texte ne donnent pas le type du bien : il vient du nom de la recherche enregistrée sur Immoweb. Garder « Maison de rapport », « Maison » ou « Appartement » dans ce nom.

## Fichiers

- `commun/` : calculs partagés entre le site et le script. `commun/qr.js` : QR Code Generator, Kazuhiko Arase, licence MIT.
- `script/` : sources du script. Après un changement ici ou dans `commun/`, lancer `node outils/construire.mjs`, copier `Code.gs` dans Apps Script et publier une nouvelle version du déploiement. Si l'extraction change, augmenter `VERSION` dans `principal.js` : les mails des 60 derniers jours sont relus.
- `index.html`, `app.js`, `pont.js`, `notifs.js`, `sw.js` : le site.

Arrêts de transport : © les contributeurs d'OpenStreetMap, ODbL.

## Tests

```
node --test tests/*.test.mjs
```
