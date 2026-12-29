// Immo Bruxelles : lit les mails d'alerte d'Immoweb de CE compte Google et les sert à ton site.
// Il ne lit que les mails envoyés par immoweb.be, n'envoie, ne modifie et ne supprime aucun mail,
// et n'ouvre jamais les pages d'Immoweb. Fichier fabriqué par outils/construire.mjs.

// À exécuter une fois : demande l'autorisation, programme la lecture toutes les 5 minutes et fait la première.
function installer() {
  assurerDeclencheur(); clesVapid(); lectureAutomatique();
  const d = lireDonnees();
  if (d.erreur) throw new Error(d.erreur);
  console.log('Tout est prêt sur ' + d.compte + '. Il reste à déployer.');
}
