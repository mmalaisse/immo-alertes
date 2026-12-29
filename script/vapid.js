// Signature ES256 (P-256) en JavaScript pur : Apps Script ne sait pas la faire. Vérifiée dans les tests avec la bibliothèque standard de Node.
{
  const H = (s) => BigInt('0x' + s), ZERO = BigInt(0), UN = BigInt(1), DEUX = BigInt(2), TROIS = BigInt(3), HUIT = BigInt(8);
  const P = H('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), N = H('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  const G = [H('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), H('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'), UN];
  const mod = (a, m) => { const r = a % m; return r < ZERO ? r + m : r; };
  function inverse(a, m) {
    let [x, y, u, v] = [mod(a, m), m, UN, ZERO];
    while (x > UN) { const q = y / x; [x, y] = [y - q * x, x]; [u, v] = [v - q * u, u]; }
    return mod(u, m);
  }
  // Coordonnées jacobiennes : une seule inversion à la fin.
  function doubler([x, y, z]) {
    if (!z) return [ZERO, UN, ZERO];
    const d = mod(z * z, P), g = mod(y * y, P), b = mod(x * g, P), a = mod(TROIS * (x - d) * (x + d), P);
    const x3 = mod(a * a - HUIT * b, P);
    return [x3, mod(a * (DEUX * DEUX * b - x3) - HUIT * g * g, P), mod(DEUX * y * z, P)];
  }
  function ajouter(p, q) {
    if (!p[2]) return q; if (!q[2]) return p;
    const z1 = mod(p[2] * p[2], P), z2 = mod(q[2] * q[2], P), u1 = mod(p[0] * z2, P), u2 = mod(q[0] * z1, P), s1 = mod(p[1] * q[2] * z2, P), s2 = mod(q[1] * p[2] * z1, P);
    if (u1 === u2) return s1 === s2 ? doubler(p) : [ZERO, UN, ZERO];
    const h = mod(u2 - u1, P), r = mod(s2 - s1, P), h2 = mod(h * h, P), h3 = mod(h * h2, P), v = mod(u1 * h2, P), x = mod(r * r - h3 - DEUX * v, P);
    return [x, mod(r * (v - x) - s1 * h3, P), mod(h * p[2] * q[2], P)];
  }
  function fois(k) {
    let r = [ZERO, UN, ZERO], p = G;
    for (; k > ZERO; k >>= UN) { if (k & UN) r = ajouter(r, p); p = doubler(p); }
    const i = inverse(r[2], P), i2 = mod(i * i, P);
    return [mod(r[0] * i2, P), mod(r[1] * i2 * i, P)];
  }
  const hex = (n) => n.toString(16).padStart(64, '0');
  const octets = (h) => h.match(/../g).map((x) => parseInt(x, 16));
  const entier = (o) => H(o.map((x) => (x & 255).toString(16).padStart(2, '0')).join(''));
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64u(o) {
    let s = '';
    for (let i = 0; i < o.length; i += 3) {
      const n = (o[i] << 16) | ((o[i + 1] || 0) << 8) | (o[i + 2] || 0);
      s += ABC[n >> 18] + ABC[(n >> 12) & 63] + (i + 1 < o.length ? ABC[(n >> 6) & 63] : '') + (i + 2 < o.length ? ABC[n & 63] : '');
    }
    return s;
  }
  const ascii = (s) => s.split('').map((c) => c.charCodeAt(0));

  // hasard() : 32 octets imprévisibles. sha256(octets) : 32 octets.
  function tirer(hasard) { for (;;) { const k = entier(hasard()); if (k > ZERO && k < N) return k; } }
  function creerCles(hasard) {
    const d = tirer(hasard), [x, y] = fois(d);
    return { privee: hex(d), publique: b64u([4].concat(octets(hex(x)), octets(hex(y)))) };
  }
  function signer(message, privee, outils) {
    const d = H(privee), z = entier(outils.sha256(ascii(message)));
    for (;;) {
      // le nombre secret mélange la clé, le message et du hasard : jamais le même deux fois
      const k = tirer(() => outils.sha256(octets(privee).concat(outils.sha256(ascii(message)), outils.hasard())));
      const r = mod(fois(k)[0], N); if (!r) continue;
      const s = mod(inverse(k, N) * (z + r * d), N); if (!s) continue;
      return b64u(octets(hex(r) + hex(s)));
    }
  }
  function jeton(origine, sujet, cles, maintenant, outils) {
    const t = b64u(ascii('{"typ":"JWT","alg":"ES256"}')) + '.' + b64u(ascii(JSON.stringify({ aud: origine, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: sujet })));
    return `vapid t=${t}.${signer(t, cles.privee, outils)}, k=${cles.publique}`;
  }
  globalThis.Vapid = { creerCles, signer, jeton, b64u };
}
