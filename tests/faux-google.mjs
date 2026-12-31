// Fait tourner script/Code.gs dans un bac à sable qui imite Google Apps Script : pas de URL, atob ni fetch, comme là-bas.
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

export function fauxGoogle({ boite = [], fetch = () => ({ code: 201 }) } = {}) {
  const props = new Map(), declencheurs = [], envois = [];
  const blob = (o) => { const b = Buffer.from(o); return { getBytes: () => [...b].map((x) => (x > 127 ? x - 256 : x)), getDataAsString: () => b.toString('utf8') }; };
  const octets = (x) => Buffer.from(x.map((v) => v & 255));
  const PROPS = {
    getProperty: (k) => props.get(k) ?? null, getProperties: () => Object.fromEntries(props), deleteProperty: (k) => props.delete(k),
    setProperty: (k, v) => { if (typeof v !== 'string' || Buffer.byteLength(v) > 9216) throw new Error('propriété trop grande : ' + k); props.set(k, v); },
    setProperties: (o) => Object.entries(o).forEach(([k, v]) => PROPS.setProperty(k, v)),
  };
  const monde = {
    console,
    PropertiesService: { getScriptProperties: () => PROPS },
    LockService: { getScriptLock: () => ({ tryLock: () => !monde.occupe, releaseLock() {} }) },
    ScriptApp: {
      getProjectTriggers: () => declencheurs,
      newTrigger: (f) => { const t = { timeBased: () => t, everyDays: (n) => { t.jours = n; return t; }, atHour: (h) => { t.heure = h; return t; }, create: () => declencheurs.push({ jours: t.jours, heure: t.heure, getHandlerFunction: () => f }) }; return t; },
      deleteTrigger: (t) => declencheurs.splice(declencheurs.indexOf(t), 1),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 }, getUuid: randomUUID,
      computeDigest: (a, o) => { if (o.some((x) => x < -128 || x > 127)) throw new Error('octets signés attendus'); return blob(createHash('sha256').update(octets(o)).digest()).getBytes(); },
      newBlob: (d) => blob(typeof d === 'string' ? d : octets(d)), gzip: (b) => blob(gzipSync(octets(b.getBytes()))), ungzip: (b) => blob(gunzipSync(octets(b.getBytes()))),
      base64Encode: (o) => octets(o).toString('base64'), base64Decode: (s) => blob(Buffer.from(s, 'base64')).getBytes(), base64DecodeWebSafe: (s) => blob(Buffer.from(s, 'base64url')).getBytes(),
      formatDate: (d, tz) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(d),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => t }) },
    UrlFetchApp: { fetch: (url, o) => { envois.push({ url, ...o }); const r = fetch(url, o); return { getResponseCode: () => r.code, getHeaders: () => r.headers ?? {} }; } },
    Gmail: { Users: {
      getProfile: () => ({ emailAddress: 'alertes.exemple@example.com' }),
      Messages: {
        list: () => ({ messages: [...boite].sort((a, b) => b.date - a.date).map((m) => ({ id: m.id })) }),
        get: (moi, id) => { const m = boite.find((x) => x.id === id); return { internalDate: String(m.date), payload: { mimeType: 'multipart/alternative', headers: [{ name: 'From', value: m.de ?? 'Immoweb <alertes@mail.immoweb.be>' }, { name: 'Subject', value: m.sujet ?? 'Alerte' }], parts: [{ mimeType: 'text/html', body: { data: blob(m.html).getBytes() } }] } }; },
      },
    } },
  };
  createContext(monde);
  runInContext(readFileSync(new URL('../script/Code.gs', import.meta.url), 'utf8'), monde);
  const poste = (corps) => JSON.parse(monde.doPost({ postData: { contents: JSON.stringify(corps) } }));
  return { monde, props, declencheurs, envois, boite, poste, lire: (code) => runInContext(code, monde) };
}
