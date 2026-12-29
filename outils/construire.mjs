// Usage : node outils/construire.mjs. Assemble script/Code.gs, le seul fichier à copier dans Google Apps Script.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const racine = new URL('../', import.meta.url);
export const assembler = () => ['script/entete.js', 'commun/communes.js', 'commun/calculs.js', 'script/annonces.js', 'script/extraire.js', 'script/vapid.js', 'script/principal.js']
  .map((f) => readFileSync(new URL(f, racine), 'utf8').replace(/\r\n/g, '\n').trim()).join('\n\n') + '\n';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(new URL('script/Code.gs', racine), assembler());
