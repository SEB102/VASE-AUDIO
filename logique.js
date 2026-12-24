// Logique pure (sans WebGL ni audio) : testable sous Node, réutilisée par app.js
(function (root) {
  const L = {};

  // Aléa déterministe (mulberry32)
  L.rng = function (seed) { let s = seed >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

  // ---------- Son → niveau ----------
  // RMS (0..1) + gain en dB → niveau 0..1 : −55 dB = 0, −10 dB = 1 ; un bruit de fond sous 3 % est ignoré
  L.level = function (rms, gainDb) {
    const db = 20 * Math.log10(Math.max(rms, 1e-9)) + (gainDb || 0), x = (db + 55) / 45;
    return x < 0.03 ? 0 : Math.min(1, x);
  };
  // Niveau de casse B : monte vite avec le son, reste 10 s au plus fort, puis redescend (0,3 / s) vers le niveau du moment → le vase se reforme au silence
  L.newBreaker = function () { return { B: 0, hold: 0 }; };
  L.stepBreaker = function (s, loud, dt) {
    if (loud > s.B) { s.B += (loud - s.B) * Math.min(1, dt * 10); s.hold = 10; }
    else { s.hold -= dt; if (s.hold <= 0) s.B = Math.max(loud, s.B - dt * 0.3); }
    return s.B;
  };
  // Son de démonstration (cycle de 28 s) : faible → moyen → fort → très fort, puis silence (le vase se reforme)
  L.demoLoud = function (t) {
    const u = t % 28;
    if (u < 2) return 0; if (u < 4) return 0.14; if (u < 6) return 0.35; if (u < 8) return 0.65; if (u < 10) return 1; return 0;
  };

  // Matrices 4x4 colonnes-majeures
  L.mul = function (a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    }
    return o;
  };
  L.perspective = function (fov, asp, n, f) {
    const t = 1 / Math.tan(fov / 2), o = new Float32Array(16);
    o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o;
  };
  L.translate = function (x, y, z) { const o = L.ident(); o[12] = x; o[13] = y; o[14] = z; return o; };
  L.ident = function () { const o = new Float32Array(16); o[0] = o[5] = o[10] = o[15] = 1; return o; };
  L.rotX = function (a) { const o = L.ident(), c = Math.cos(a), s = Math.sin(a); o[5] = c; o[6] = s; o[9] = -s; o[10] = c; return o; };
  L.rotY = function (a) { const o = L.ident(), c = Math.cos(a), s = Math.sin(a); o[0] = c; o[2] = -s; o[8] = s; o[10] = c; return o; };

  // Bruit de valeur 3D lissé (−0,5…0,5)
  L.noise3 = function (x, y, z) {
    const h = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz), mix = (a, b, t) => a + (b - a) * t;
    return mix(mix(mix(h(ix, iy, iz), h(ix + 1, iy, iz), u), mix(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), u), v),
      mix(mix(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), u), mix(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), u), v), w) - 0.5;
  };

  // ---------- Vase : profil de révolution (forme « meiping ») ----------
  // P points d'un profil EXTÉRIEUR du centre du pied (0,0) jusqu'à la lèvre (0.145, 1), répartis à distance égale ;
  // I = profil intérieur (décalé de l'épaisseur T vers l'intérieur), même indice = même position le long du profil.
  const CTRL = [[0, 0], [0.2, 0], [0.215, 0.015], [0.222, 0.05], [0.25, 0.14], [0.30, 0.26], [0.335, 0.38], [0.345, 0.5], [0.325, 0.62],
    [0.27, 0.72], [0.19, 0.80], [0.125, 0.85], [0.105, 0.89], [0.10, 0.93], [0.115, 0.965], [0.14, 0.99], [0.145, 1.0]];
  L.THICK = 0.012;
  L.profile = function (P) {
    const dense = [], n = CTRL.length;
    for (let s = 0; s < n - 1; s++) {
      const p0 = CTRL[Math.max(0, s - 1)], p1 = CTRL[s], p2 = CTRL[s + 1], p3 = CTRL[Math.min(n - 1, s + 2)];
      for (let k = 0; k < 24; k++) { const t = k / 24, t2 = t * t, t3 = t2 * t;
        dense.push([0, 1].map(d => 0.5 * ((2 * p1[d]) + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3))); }
    }
    dense.push(CTRL[n - 1].slice());
    dense.forEach(d => { d[1] = Math.max(0, d[1]); });   // le dépassement du spline ne doit pas passer sous le sol
    const cum = [0]; for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    const O = [], tot = cum[cum.length - 1]; let j = 0;
    for (let p = 0; p < P; p++) {
      const d = tot * p / (P - 1); while (j < dense.length - 2 && cum[j + 1] < d) j++;
      const f = (d - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
      O.push([dense[j][0] + (dense[j + 1][0] - dense[j][0]) * f, dense[j][1] + (dense[j + 1][1] - dense[j][1]) * f]);
    }
    O[0][0] = 0; O[0][1] = 0;
    const N = [], I = [];
    for (let p = 0; p < P; p++) {
      const a = O[Math.max(0, p - 1)], b = O[Math.min(P - 1, p + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1]; const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
      N.push([ty, -tx]);                                    // normale extérieure (r, y)
      I.push([Math.max(0, O[p][0] - ty * L.THICK), O[p][1] + tx * L.THICK]);
    }
    return { O, I, N };
  };

  // ---------- Éclats : cellules de Voronoï (à poids) sur la paroi, découpe volumique ----------
  // S colonnes autour, P−1 le long du profil ; chaque colonne (extérieur + intérieur + tranche de lèvre) appartient à un éclat.
  // Les éclats sont des solides fermés : une paroi (la « cassure », biscuit non émaillé) ferme chaque limite entre deux éclats.
  L.buildVase = function (S, P, K, seed) {
    const rnd = L.rng(seed || 7), pr = L.profile(P), O = pr.O, I = pr.I, Nn = pr.N, TWO = 2 * Math.PI;
    // décalage de chaque sommet de la grille (en cases), pour lisser les cassures
    const du = new Float32Array(S * P), dv = new Float32Array(S * P), at = (i, p) => ((i + S) % S) * P + p;
    const U = (i, p) => (i + du[at(i, p)]) / S, th = (i, p) => TWO * U(i, p);
    const prof = (A, i, p, k) => { const y = p + dv[at(i, p)], a = Math.max(0, Math.min(P - 2, Math.floor(y))), f = y - a; return A[a][k] + (A[a + 1][k] - A[a][k]) * f; };
    const ring = (A, i, p) => { const r = prof(A, i, p, 0), t = th(i, p); return [r * Math.cos(t), prof(A, i, p, 1), r * Math.sin(t)]; };
    const Vo = (i, p) => ring(O, i, p), Vi = (i, p) => ring(I, i, p);
    const cenOf = (i, p) => { const a = Vo(i, p), b = Vo(i + 1, p), c = Vo(i, p + 1), d = Vo(i + 1, p + 1), e = Vi(i, p), f = Vi(i + 1, p), g = Vi(i, p + 1), h = Vi(i + 1, p + 1);
      return [0, 1, 2].map(k => (a[k] + b[k] + c[k] + d[k] + e[k] + f[k] + g[k] + h[k]) / 8); };
    // germes répartis proportionnellement à la surface
    const area = []; let sum = 0; for (let p = 0; p < P - 1; p++) { sum += (O[p][0] + O[p + 1][0]) * 0.5 * Math.hypot(O[p + 1][0] - O[p][0], O[p + 1][1] - O[p][1]); area.push(sum); }
    const seeds = [], w = [], dirs = [], stretch = [], amp = [], grand = 1500 / K, serp = Math.sqrt(grand);
    for (let k = 0; k < K; k++) {
      const r = rnd() * sum; let p = 0; while (p < P - 2 && area[p] < r) p++;
      const f = rnd(), a = rnd() * TWO, rr = (O[p][0] + (O[p + 1][0] - O[p][0]) * f + I[p][0] + (I[p + 1][0] - I[p][0]) * f) / 2, yy = O[p][1] + (O[p + 1][1] - O[p][1]) * f;
      seeds.push([rr * Math.cos(a), yy, rr * Math.sin(a)]); w.push((rnd() - 0.4) * 0.0012 * grand); amp.push(rnd() * 2 - 1);   // poids : éclats de tailles variées
      const dv = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], dm = Math.hypot(dv[0], dv[1], dv[2]) || 1;
      dirs.push([dv[0] / dm, dv[1] / dm, dv[2] / dm]); stretch.push(1 + rnd() * rnd() * 2.2);          // éclats plus ou moins allongés (esquilles)
    }
    const off = rnd() * 100;                                               // le tracé des cassures change avec la graine
    const raw = new Int32Array(S * (P - 1)), cen = [];
    for (let i = 0; i < S; i++) for (let p = 0; p < P - 1; p++) {
      const c = cenOf(i, p); cen[i * (P - 1) + p] = c; let best = 0, bd = 1e9;
      const nz = (L.noise3(c[0] * 14 + off, c[1] * 14, c[2] * 14) * 0.0009 + L.noise3(c[0] * 45 + 7, c[1] * 45 + off, c[2] * 45) * 0.00035) * serp;   // frontières qui serpentent
      for (let k = 0; k < K; k++) { const s = seeds[k], dx = c[0] - s[0], dy = c[1] - s[1], dz = c[2] - s[2], pr = dx * dirs[k][0] + dy * dirs[k][1] + dz * dirs[k][2], st = stretch[k];
        const d = dx * dx + dy * dy + dz * dz - (1 - 1 / (st * st)) * pr * pr - w[k] + nz * amp[k]; if (d < bd) { bd = d; best = k; } }
      raw[i * (P - 1) + p] = best;
    }
    // chaque éclat doit être d'un seul tenant : les îlots détachés deviennent des éclats, les miettes rejoignent leur voisin
    const H = P - 1, near = q => { const i = Math.floor(q / H), p = q % H, n = [((i + 1) % S) * H + p, ((i + S - 1) % S) * H + p]; if (p > 0) n.push(q - 1); if (p < H - 1) n.push(q + 1); return n; };
    const seen = new Uint8Array(raw.length), comps = [];
    for (let q = 0; q < raw.length; q++) { if (seen[q]) continue; const cells = [q]; seen[q] = 1;
      for (let h = 0; h < cells.length; h++) for (const m of near(cells[h])) if (!seen[m] && raw[m] === raw[q]) { seen[m] = 1; cells.push(m); }
      comps.push(cells); }
    comps.sort((a, b) => b.length - a.length);
    let label = K; const small = [];
    for (const cells of comps) { if (cells.length < raw.length / K * 0.15) small.push(cells); else { const l = label++; for (const q of cells) raw[q] = l; } }
    const isSmall = new Uint8Array(raw.length); small.forEach(c => c.forEach(q => { isSmall[q] = 1; }));
    for (let todo = small; todo.length;) { const rest = [];
      for (const cells of todo) { let l = -1; for (const q of cells) { const m = near(q).find(m => !isSmall[m]); if (m !== undefined) { l = raw[m]; break; } }
        if (l < 0) rest.push(cells); else for (const q of cells) { raw[q] = l; isSmall[q] = 0; } }
      if (rest.length === todo.length) break; todo = rest; }
    const remap = new Map(); let nSh = 0;
    const col = new Int32Array(raw.length); for (let q = 0; q < raw.length; q++) { if (!remap.has(raw[q])) remap.set(raw[q], nSh++); col[q] = remap.get(raw[q]); }
    const C = (i, p) => col[((i + S) % S) * (P - 1) + p];
    const edge = (i, p) => { const ids = []; for (const [a, b] of [[i - 1, p - 1], [i, p - 1], [i - 1, p], [i, p]]) if (b >= 0 && b <= P - 2) ids.push(C(a, b));
      return ids.some(v => v !== ids[0]) ? 1 : 0; };
    // lissage : chaque sommet d'une cassure glisse vers le milieu de ses deux voisins (les carrefours restent en place)
    const links = [];
    for (let i = 0; i < S; i++) for (let p = 1; p < P - 1; p++) {
      const n = [];
      if (C(i, p - 1) !== C(i, p)) n.push([1, 0]);
      if (C(i - 1, p - 1) !== C(i - 1, p)) n.push([-1, 0]);
      if (C(i - 1, p) !== C(i, p)) n.push([0, 1]);
      if (C(i - 1, p - 1) !== C(i, p - 1)) n.push([0, -1]);
      if (n.length === 2) links.push([i, p, n]);
    }
    for (let it = 0; it < 8; it++) {
      const next = links.map(([i, p, n]) => { const q = at(i, p); return [0, 1].map(k => { const d = k ? dv : du; return 0.5 * d[q] + 0.25 * (n[0][k] + d[at(i + n[0][0], p + n[0][1])] + n[1][k] + d[at(i + n[1][0], p + n[1][1])]); }); });
      links.forEach(([i, p], j) => { du[at(i, p)] = next[j][0]; dv[at(i, p)] = next[j][1]; });
    }
    const pos = [], nrm = [], misc = [], id = [];
    const out = (pt, n, u, v, kind, e, s) => { pos.push(pt[0], pt[1], pt[2]); nrm.push(n[0], n[1], n[2]); misc.push(u, v, kind, e); id.push(s); };
    const nOut = (i, p) => { const t = th(i, p), r = prof(Nn, i, p, 0), y = prof(Nn, i, p, 1), m = Math.hypot(r, y) || 1; return [r / m * Math.cos(t), y / m, r / m * Math.sin(t)]; };
    const nIn = (i, p) => { const n = nOut(i, p); return [-n[0], -n[1], -n[2]]; };
    function quad(pts, nrms, us, vs, kind, es, s) { for (const t of [[0, 1, 2], [0, 2, 3]]) for (const k of t) out(pts[k], nrms[k], us[k], vs[k], kind, es[k], s); }
    function wall(a, b, c, d, ua, ub, va, vb, sA, sB, cA, cB) {   // a,b : extérieur ; d,c : intérieur correspondants
      let n = cross(sub(b, a), sub(d, a)); const m = Math.hypot(n[0], n[1], n[2]) || 1; n = [n[0] / m, n[1] / m, n[2] / m];
      const dir = sub(cB, cA), sg = (n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2]) >= 0 ? 1 : -1;
      const nA = [n[0] * sg, n[1] * sg, n[2] * sg], nB = [-nA[0], -nA[1], -nA[2]];
      quad([a, b, c, d], [nA, nA, nA, nA], [ua, ub, ub, ua], [va, vb, vb, va], 2, [0, 0, 1, 1], sA);
      quad([a, b, c, d], [nB, nB, nB, nB], [ua, ub, ub, ua], [va, vb, vb, va], 2, [0, 0, 1, 1], sB);
    }
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    for (let i = 0; i < S; i++) for (let p = 0; p < P - 1; p++) {
      const s = C(i, p), i1 = i + 1;
      const e = [edge(i, p), edge(i1, p), edge(i1, p + 1), edge(i, p + 1)], us = [U(i, p), U(i1, p), U(i1, p + 1), U(i, p + 1)], vs = [prof(O, i, p, 1), prof(O, i1, p, 1), prof(O, i1, p + 1, 1), prof(O, i, p + 1, 1)];
      quad([Vo(i, p), Vo(i1, p), Vo(i1, p + 1), Vo(i, p + 1)], [nOut(i, p), nOut(i1, p), nOut(i1, p + 1), nOut(i, p + 1)], us, vs, 0, e, s);
      quad([Vi(i, p), Vi(i1, p), Vi(i1, p + 1), Vi(i, p + 1)], [nIn(i, p), nIn(i1, p), nIn(i1, p + 1), nIn(i, p + 1)], us, vs, 1, e, s);
      if (p === P - 2) { const up = [0, 1, 0]; quad([Vo(i, P - 1), Vo(i1, P - 1), Vi(i1, P - 1), Vi(i, P - 1)], [up, up, up, up], [U(i, P - 1), U(i1, P - 1), U(i1, P - 1), U(i, P - 1)], [1, 1, 1, 1], 3, [0, 0, 0, 0], s); }
      const cI = cen[i * (P - 1) + p];
      const sR = C(i1, p);                         // voisin suivant autour
      if (sR !== s) { const a = Vo(i1, p), b = Vo(i1, p + 1), c = Vi(i1, p + 1), d = Vi(i1, p); wall(a, b, c, d, U(i1, p), U(i1, p + 1), a[1], b[1], s, sR, cI, cen[((i1) % S) * (P - 1) + p]); }
      if (p + 1 <= P - 2) { const sU = C(i, p + 1); if (sU !== s) { const a = Vo(i, p + 1), b = Vo(i1, p + 1), c = Vi(i1, p + 1), d = Vi(i, p + 1); wall(a, b, c, d, U(i, p + 1), U(i1, p + 1), a[1], b[1], s, sU, cI, cen[i * (P - 1) + p + 1]); } }
    }
    // éclats : centre = milieu de la boîte englobante, demi-dimensions
    const mn = [], mx = [];
    for (let s = 0; s < nSh; s++) { mn.push([1e9, 1e9, 1e9]); mx.push([-1e9, -1e9, -1e9]); }
    for (let v = 0; v < id.length; v++) { const s = id[v]; for (let k = 0; k < 3; k++) { const x = pos[3 * v + k]; if (x < mn[s][k]) mn[s][k] = x; if (x > mx[s][k]) mx[s][k] = x; } }
    // point d'impact au hasard, sur la face visible
    const ia = (rnd() - 0.5) * 2, iy = 0.2 + rnd() * 0.5, impact = [0.34 * Math.sin(ia), iy, 0.34 * Math.cos(ia)];
    const shards = [];
    let dmax = 0; for (let s = 0; s < nSh; s++) { const c = [0, 1, 2].map(k => (mn[s][k] + mx[s][k]) / 2); dmax = Math.max(dmax, Math.hypot(c[0] - impact[0], c[1] - impact[1], c[2] - impact[2])); }
    for (let s = 0; s < nSh; s++) {
      const c = [0, 1, 2].map(k => (mn[s][k] + mx[s][k]) / 2), ext = [0, 1, 2].map(k => (mx[s][k] - mn[s][k]) / 2);
      const d = Math.hypot(c[0] - impact[0], c[1] - impact[1], c[2] - impact[2]) / dmax;
      const u = Math.min(1, 0.55 * d + 0.45 * rnd()), sh = L.newShard(c, ext, L.BREAK_MIN + (0.96 - L.BREAK_MIN) * u);   // près du point d'impact d'abord
      sh.k = 0.02 + 0.34 * u;                                                                  // seuil de fissure : sons faibles
      shards.push(sh);
    }
    // appuis : quels éclats reposent sur chacun (au moins 3 colonnes de contact horizontal) ; « ground » = touche le sol
    const contact = shards.map(() => new Map());
    for (let i = 0; i < S; i++) for (let p = 0; p < P - 2; p++) { const lo = C(i, p), hi = C(i, p + 1);
      if (lo !== hi) { const under = O[p + 1][1] > O[p][1] + 1e-6 || O[p + 1][0] < O[p][0]; const a = under ? lo : hi, b = under ? hi : lo; contact[a].set(b, (contact[a].get(b) || 0) + 1); } }
    shards.forEach((s, i) => { s.above = [...contact[i]].filter(([, n]) => n >= 3).map(([j]) => j); s.ground = mn[i][1] < 0.02; });
    // vase intact = tout tient : un éclat sans appui dessous (tenu par les côtés) s'appuie sur son plus grand voisin déjà soutenu
    const touch = shards.map(() => new Map()), link = (a, b) => { if (a !== b) { touch[a].set(b, (touch[a].get(b) || 0) + 1); touch[b].set(a, (touch[b].get(a) || 0) + 1); } };
    for (let i = 0; i < S; i++) for (let p = 0; p < P - 1; p++) { link(C(i, p), C(i + 1, p)); if (p < P - 2) link(C(i, p), C(i, p + 1)); }
    for (;;) { const ok = L.supported(shards); let best = null;
      ok.forEach((v, j) => { if (!v) return; for (const [k, n] of touch[j]) if (!ok[k] && (!best || n > best[2])) best = [j, k, n]; });
      if (!best) break; shards[best[0]].above.push(best[1]); }
    // points extrêmes de chaque éclat (26 directions), pour le poser au sol sur sa vraie forme
    const dirs26 = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) if (a || b || d) dirs26.push([a, b, d]);
    const best = shards.map(() => dirs26.map(() => [-1e9, 0]));
    for (let v = 0; v < id.length; v++) { const s = id[v], x = pos[3 * v], y = pos[3 * v + 1], z = pos[3 * v + 2];
      for (let j = 0; j < 26; j++) { const e = dirs26[j], m = e[0] * x + e[1] * y + e[2] * z; if (m > best[s][j][0]) { best[s][j][0] = m; best[s][j][1] = v; } } }
    shards.forEach((s, i) => { s.pts = best[i].map(([, v]) => [0, 1, 2].map(k => pos[3 * v + k] - s.c[k])); });
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), misc: new Float32Array(misc), id: new Float32Array(id), count: id.length, shards, impact, S, P };
  };

  // ---------- Physique d'un éclat ----------
  L.qMul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  L.qNorm = q => { const m = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / m, q[1] / m, q[2] / m, q[3] / m]; };
  L.qMat = q => { const [x, y, z, w] = q;
    return [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]; };
  L.qLerp = (a, b, t) => { const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = d < 0 ? -1 : 1; return L.qNorm([0, 1, 2, 3].map(k => a[k] * (1 - t) + b[k] * s * t)); };

  L.newShard = function (c, ext, t) { return { c, ext, t, mode: 0, p: [0, 0, 0], v: [0, 0, 0], q: [0, 0, 0, 1], w: [0, 0, 0], rest: false, from: null, tr: 0, delay: 0, dur: 1.5 }; };
  L.GRAVITY = 9;
  L.BREAK_MIN = 0.45;   // en dessous de ce niveau, le vase se fissure sans casser
  L.crackOf = function (s, B) { const x = Math.max(0, Math.min(1, (B - s.k + 0.03) / 0.11)); return x * x * (3 - 2 * x); };
  // point le plus bas de l'éclat (coins de sa boîte, tournés)
  L.lowestY = function (s) {
    const R = L.qMat(s.q); let m = 1e9;
    if (s.pts) { for (const q of s.pts) m = Math.min(m, R[1][0] * q[0] + R[1][1] * q[1] + R[1][2] * q[2]); return m + s.c[1] + s.p[1]; }
    for (let a = -1; a <= 1; a += 2) for (let b = -1; b <= 1; b += 2) for (let d = -1; d <= 1; d += 2) {
      const x = a * s.ext[0], y = b * s.ext[1], z = d * s.ext[2];
      const wy = R[1][0] * x + R[1][1] * y + R[1][2] * z + s.c[1] + s.p[1]; if (wy < m) m = wy;
    }
    return m;
  };
  L.release = function (s, B, ctx) {
    const r = ctx.rnd, cx = s.c[0] + s.p[0], cz = s.c[2] + s.p[2];
    const nrm = v => { const m = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / m, v[1] / m, v[2] / m]; };
    const rad = nrm([cx, 0, cz]), away = nrm([s.c[0] + s.p[0] - ctx.impact[0], s.c[1] + s.p[1] - ctx.impact[1], s.c[2] + s.p[2] - ctx.impact[2]]);
    const dir = nrm([rad[0] * 0.7 + away[0] * 0.7 + (r() - 0.5) * 0.8, rad[1] * 0.7 + away[1] * 0.7 + r() * 0.5, rad[2] * 0.7 + away[2] * 0.7 + (r() - 0.5) * 0.8]);
    const sp = (0.5 + 2.4 * B) * (0.4 + 0.9 * r());
    s.v = [dir[0] * sp, dir[1] * sp + 0.6 + 1.5 * B * r(), dir[2] * sp];
    const ax = nrm([r() - 0.5, r() - 0.5, r() - 0.5]), om = (1.5 + 9 * B) * (r() + 0.3);
    s.w = [ax[0] * om, ax[1] * om, ax[2] * om]; s.mode = 1; s.rest = false;
  };
  // éclats en place reliés au sol par une chaîne d'appuis
  L.supported = function (shards) {
    const ok = shards.map(s => s.mode === 0 && !!s.ground), todo = [];
    ok.forEach((v, i) => { if (v) todo.push(i); });
    for (let h = 0; h < todo.length; h++) for (const j of shards[todo[h]].above) if (!ok[j] && shards[j].mode === 0) { ok[j] = true; todo.push(j); }
    return ok;
  };
  // chute par son propre poids (pas d'explosion : légère poussée vers l'extérieur)
  L.drop = function (s, ctx) {
    const r = ctx.rnd, m = Math.hypot(s.c[0], s.c[2]) || 1, v = 0.15 + 0.3 * r();
    s.v = [s.c[0] / m * v, 0, s.c[2] / m * v]; s.w = [(r() - 0.5) * 3, (r() - 0.5) * 3, (r() - 0.5) * 3]; s.mode = 1; s.rest = false;
  };
  // tout le vase : tant que le son reste assez fort pour casser, ce qui est tombé reste à terre
  L.stepVase = function (shards, dt, B, ctx) {
    const breaking = B >= L.BREAK_MIN;
    for (const s of shards) L.updateShard(s, dt, B > s.t || (breaking && s.mode === 1), B, ctx);
    if (breaking) { const ok = L.supported(shards); shards.forEach((s, i) => { if (s.mode === 0 && !ok[i]) L.drop(s, ctx); }); }
  };
  // want = l'éclat doit être détaché
  L.updateShard = function (s, dt, want, B, ctx) {
    if (s.mode === 0) { if (want) L.release(s, B, ctx); return; }
    if (s.mode === 2 && want) { L.release(s, B, ctx); s.v = s.v.map(x => x * 0.4); return; }
    if (s.mode === 1 && !want) { s.mode = 2; s.from = { p: s.p.slice(), q: s.q.slice() }; s.tr = 0; s.delay = s.c[1] * 1.4 + ctx.rnd() * 0.3; s.dur = 1.3 + ctx.rnd(); return; }
    if (s.mode === 2) {
      s.tr += dt; if (s.tr < s.delay) return;
      const k = Math.min(1, (s.tr - s.delay) / s.dur), e = k * k * (3 - 2 * k);
      s.p = [s.from.p[0] * (1 - e), s.from.p[1] * (1 - e) + 0.3 * Math.sin(Math.PI * k), s.from.p[2] * (1 - e)];
      s.q = L.qLerp(s.from.q, [0, 0, 0, 1], e);
      if (k >= 1) { s.mode = 0; s.p = [0, 0, 0]; s.q = [0, 0, 0, 1]; s.v = [0, 0, 0]; s.w = [0, 0, 0]; }
      return;
    }
    if (s.rest) return;
    s.v[1] -= L.GRAVITY * dt;
    for (let k = 0; k < 3; k++) s.p[k] += s.v[k] * dt;
    const wm = Math.hypot(s.w[0], s.w[1], s.w[2]);
    if (wm > 1e-6) { const h = 0.5 * dt; s.q = L.qNorm(L.qMul([s.w[0] * h, s.w[1] * h, s.w[2] * h, 0], s.q).map((x, k) => x + s.q[k])); }
    const low = L.lowestY(s);
    if (low < 0) {
      s.p[1] -= low;
      if (s.v[1] < 0) s.v[1] = -s.v[1] * 0.3;
      if (Math.abs(s.v[1]) < 0.5) s.v[1] = 0;
      s.v[0] *= 0.8; s.v[2] *= 0.8; s.w = s.w.map(x => x * 0.6);
      if (Math.hypot(s.v[0], s.v[1], s.v[2]) < 0.2 && Math.hypot(s.w[0], s.w[1], s.w[2]) < 0.8) { s.rest = true; s.v = [0, 0, 0]; s.w = [0, 0, 0]; }
    }
  };
  // Trois lignes de la matrice 3×4 (monde = R·(x − c) + c + p + secousse), écrites dans out à partir de off ; ligne 4 = fissure
  L.shardRows = function (s, shake, crack, out, off, stride) {
    const R = L.qMat(s.q);
    for (let r = 0; r < 3; r++) {
      const o = off + r * stride;
      out[o] = R[r][0]; out[o + 1] = R[r][1]; out[o + 2] = R[r][2];
      out[o + 3] = s.c[r] + s.p[r] + (shake ? shake[r] : 0) - (R[r][0] * s.c[0] + R[r][1] * s.c[1] + R[r][2] * s.c[2]);
    }
    const o = off + 3 * stride; out[o] = crack; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
  };

  if (typeof module !== 'undefined') module.exports = L; else root.VaseLogique = L;
})(this);
