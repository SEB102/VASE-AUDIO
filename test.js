const L = require('./logique.js'); const assert = require('assert'); let n = 0;
const ok = (c, m) => { assert(c, m); n++; };
// niveau sonore
ok(L.level(0, 0) === 0 && L.level(1e-4, 0) === 0, 'silence / bruit de fond = 0');
ok(L.level(0.3, 0) > L.level(0.03, 0) && L.level(1, 0) === 1, 'niveau croissant, plafonné à 1');
ok(L.level(0.03, 12) > L.level(0.03, 0), 'le gain augmente le niveau');
// casse : monte avec le son, reste, puis redescend au silence
let b = L.newBreaker(); for (let i = 0; i < 60; i++) L.stepBreaker(b, 0.8, 1 / 60);
ok(b.B > 0.75, 'B suit un son fort : ' + b.B);
const peak = b.B; for (let i = 0; i < 60; i++) L.stepBreaker(b, 0, 1 / 60); ok(b.B === peak, 'B tient juste après le son');
for (let i = 0; i < 60 * 8; i++) L.stepBreaker(b, 0, 1 / 60); ok(b.B === peak, 'B tient encore 9 s après le son');
for (let i = 0; i < 60 * 5; i++) L.stepBreaker(b, 0, 1 / 60); ok(b.B === 0, 'B retombe à 0 au silence');
let b2 = L.newBreaker(); for (let i = 0; i < 60; i++) L.stepBreaker(b2, 0.2, 1 / 60); ok(b2.B < 0.25, 'son faible : peu de casse');
ok(L.demoLoud(1) === 0 && L.demoLoud(9) === 1 && L.demoLoud(12) === 0 && L.demoLoud(27) === 0 && L.demoLoud(29) === 0, 'cycle de démonstration');
// profil
const pr = L.profile(110);
ok(pr.O.length === 110 && pr.O[0][0] === 0 && pr.O[0][1] === 0 && Math.abs(pr.O[109][1] - 1) < 1e-6, 'profil du pied (0,0) à la lèvre (hauteur 1)');
ok(pr.O.every((p, i) => i === 0 || Math.hypot(p[0] - pr.O[i - 1][0], p[1] - pr.O[i - 1][1]) > 0), 'points distincts');
ok(Math.max(...pr.O.map(p => p[0])) > 0.33, 'panse large'); ok(pr.I.every((p, i) => p[0] <= pr.O[i][0] + 1e-9), 'intérieur plus étroit que l\'extérieur');
// vase en éclats
const v = L.buildVase(120, 90, 900, 7), K = v.shards.length;
ok(K > 500 && K <= 900, 'éclats : ' + K);
ok(v.pos.length === v.count * 3 && v.nrm.length === v.count * 3 && v.misc.length === v.count * 4 && v.id.length === v.count, 'tampons cohérents');
ok(v.pos.every(Number.isFinite) && v.nrm.every(Number.isFinite), 'pas de NaN');
let maxN = 0, minN = 9; for (let i = 0; i < v.count; i++) { const m = Math.hypot(v.nrm[3 * i], v.nrm[3 * i + 1], v.nrm[3 * i + 2]); maxN = Math.max(maxN, m); minN = Math.min(minN, m); }
ok(maxN < 1.001 && minN > 0.999, 'normales unitaires');
const used = new Set(v.id); ok(used.size === K && v.id.reduce((m, x) => Math.max(m, x), 0) === K - 1, 'chaque éclat a de la géométrie');
const kinds = new Set(); for (let i = 0; i < v.count; i++) kinds.add(v.misc[4 * i + 2]); ok(kinds.size === 4, 'extérieur, intérieur, cassure et lèvre présents');
ok(v.shards.every(s => s.t > 0 && s.t < 1), 'seuils dans ]0,1[');
const ts = v.shards.map(s => s.t).sort((a, b) => a - b); ok(ts[0] >= L.BREAK_MIN && ts[Math.floor(K * 0.9)] - ts[Math.floor(K * 0.1)] > 0.15, 'seuils étalés : casse progressive');
const nearImpact = v.shards.slice().sort((a, b) => Math.hypot(a.c[0] - v.impact[0], a.c[1] - v.impact[1], a.c[2] - v.impact[2]) - Math.hypot(b.c[0] - v.impact[0], b.c[1] - v.impact[1], b.c[2] - v.impact[2]));
const avg = a => a.reduce((s, x) => s + x.t, 0) / a.length; ok(avg(nearImpact.slice(0, 80)) < avg(nearImpact.slice(-80)), 'les éclats près de l\'impact cèdent d\'abord');
// parois de cassure : aucune si un seul éclat serait impossible → il y en a
let walls = 0; for (let i = 0; i < v.count; i++) if (v.misc[4 * i + 2] === 2) walls++; ok(walls > 1000, 'parois de cassure : ' + walls);
// physique : le sol n'est jamais traversé, les éclats s'immobilisent
const sh = v.shards, ctx = { rnd: L.rng(3), impact: v.impact }; let minY = 1e9;
for (let f = 0; f < 60 * 8; f++) for (const s of sh) { L.updateShard(s, 1 / 60, true, 1, ctx); if (f > 5) minY = Math.min(minY, L.lowestY(s)); }
ok(minY > -1e-6, 'aucun éclat sous le sol : ' + minY);
ok(sh.every(s => s.mode === 1) && sh.filter(s => s.rest).length > K * 0.9, 'les éclats se posent : ' + sh.filter(s => s.rest).length + '/' + K);
ok(sh.every(s => Math.abs(Math.hypot(...s.q) - 1) < 1e-6), 'quaternions normalisés');
ok(sh.every(s => Math.hypot(s.p[0], s.p[2]) < 15), 'pas de projectiles à l\'infini');
// reformation : au silence tous les éclats retrouvent leur place exacte
for (let f = 0; f < 60 * 8; f++) for (const s of sh) L.updateShard(s, 1 / 60, false, 0, ctx);
ok(sh.every(s => s.mode === 0 && s.p.every(x => x === 0) && s.q.join() === '0,0,0,1'), 'vase reformé à l\'identique');
// un éclat intact → matrice identité ; éclat posé → rotation propre
const rows = new Float32Array(16); L.shardRows(sh[0], null, 0.5, rows, 0, 4);
ok(rows[0] === 1 && rows[5] === 1 && rows[10] === 1 && rows[3] === 0 && rows[7] === 0 && rows[11] === 0 && rows[12] === 0.5 - 0 || rows[12] === 0.5, 'matrice identité + fissure');
// casse progressive : plus B est grand, plus d'éclats partent
const count = B => { const w = L.buildVase(60, 45, 90, 5).shards, c = { rnd: L.rng(1), impact: [0, 0.45, 0.36] }; w.forEach(s => L.updateShard(s, 1 / 60, B > s.t, B, c)); return w.filter(s => s.mode === 1).length; };
const c1 = count(0.14), c2 = count(0.4), c3 = count(0.65), c4 = count(1); ok(c1 === 0 && c2 === 0 && c3 > 0 && c3 < c4 && c4 > 60, 'faible = aucun éclat, plus fort = plus cassé : ' + [c1, c2, c3, c4]);
const cracked = B => sh.filter(s => L.crackOf(s, B) > 0.5).length; ok(cracked(0) === 0 && cracked(0.2) > 0 && cracked(0.44) === sh.length, 'les sons faibles fissurent : ' + [cracked(0.14), cracked(0.4)]);
const a1 = L.buildVase(60, 45, 90, 1), a2 = L.buildVase(60, 45, 90, 2); ok(a1.impact.join() !== a2.impact.join() && a1.id.join() !== a2.id.join(), 'casse différente à chaque graine');
// appuis : rien ne flotte
for (let seed = 1; seed <= 8; seed++) {
  const w = L.buildVase(120, 90, 90, seed).shards, c = { rnd: L.rng(seed), impact: [0, 0.45, 0.36] };
  ok(L.supported(w).every(Boolean), 'vase intact : tout est soutenu, graine ' + seed);
  w.forEach(s => { if (s.ground) L.drop(s, c); }); L.stepVase(w, 1 / 60, 0.5, c);
  ok(w.every(s => s.mode === 1), 'sans base, tout tombe, graine ' + seed);
  for (let f = 0; f < 60 * 3; f++) L.stepVase(w, 1 / 60, 0.65, c);
  const sup = L.supported(w); ok(w.every((s, i) => s.mode === 1 || sup[i]), 'aucun éclat en l\'air');
  for (let f = 0; f < 60 * 8; f++) L.stepVase(w, 1 / 60, 0, c); ok(w.every(s => s.mode === 0), 'reconstitution complète');
}
// quaternions / matrices
const q = L.qNorm([1, 2, 3, 4]); const M = L.qMat(q); ok(Math.abs(M[0][0] * M[0][0] + M[0][1] * M[0][1] + M[0][2] * M[0][2] - 1) < 1e-9, 'rotation orthonormée');
const I = L.mul(L.ident(), L.rotX(0.3)); ok(I.every((x, i) => Math.abs(x - L.rotX(0.3)[i]) < 1e-6), 'matrices');
console.log(n + ' vérifications OK');
