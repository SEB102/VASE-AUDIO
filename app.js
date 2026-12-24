(function () {
  const L = window.VaseLogique;
  const demo = /[?&]demo/.test(location.search); let sim = demo;
  const canvas = document.getElementById('c');
  const gl = canvas.getContext('webgl', { antialias: true });
  const msg = document.getElementById('msg'), btn = document.getElementById('start'), simBtn = document.getElementById('sim');
  function fail(t) { msg.style.display = 'block'; msg.textContent = t; }
  if (!gl) return fail('WebGL indisponible');
  if (!gl.getExtension('OES_texture_float') || gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 1) return fail('Cette carte graphique ne gère pas les textures flottantes dans les sommets');

  // ---------- Shaders du vase : porcelaine bleu et blanc, émail brillant, éclairage de studio ----------
  const VS = `precision highp float;
  attribute vec3 a_pos, a_nrm; attribute vec4 a_misc; attribute float a_id;
  uniform sampler2D u_xf; uniform float u_K, u_mirror; uniform mat4 u_vp;
  varying vec3 v_w, v_n; varying vec4 v_m; varying float v_crack;
  void main(){
    float tx = (a_id + 0.5) / u_K;
    vec4 r0 = texture2D(u_xf, vec2(tx, 0.125)), r1 = texture2D(u_xf, vec2(tx, 0.375)), r2 = texture2D(u_xf, vec2(tx, 0.625)), r3 = texture2D(u_xf, vec2(tx, 0.875));
    vec4 p4 = vec4(a_pos, 1.0);
    vec3 w = vec3(dot(r0, p4), dot(r1, p4), dot(r2, p4));
    vec3 n = vec3(dot(r0.xyz, a_nrm), dot(r1.xyz, a_nrm), dot(r2.xyz, a_nrm));
    if (u_mirror > 0.5) { w.y = -w.y; n.y = -n.y; }
    v_w = w; v_n = n; v_m = a_misc; v_crack = a_misc.w * r3.x;
    gl_Position = u_vp * vec4(w, 1.0);
  }`;
  const FS = `precision highp float;
  varying vec3 v_w, v_n; varying vec4 v_m; varying float v_crack;
  uniform vec3 u_eye; uniform float u_mirror;
  float h11(float n){ return fract(sin(n * 127.1) * 43758.5453); }
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec2 h22(vec2 p){ return vec2(h21(p), h21(p + 17.3)); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
  float ln(float d, float w){ return smoothstep(w, w * 0.4, abs(d)); }

  // fleur de pivoine peinte en cobalt : contour, lavis, cœur, nervures
  float flower(vec2 p, float sd){
    float a = atan(p.y, p.x), r = length(p), pet = 0.30 + 0.085 * cos(5.0 * a + sd * 6.28);
    float body = smoothstep(pet, pet - 0.03, r), rim = ln(r - pet, 0.022);
    float core = smoothstep(0.10, 0.06, r), ring = ln(r - 0.17, 0.012) * body;
    float vein = smoothstep(0.06, 0.0, abs(sin(2.5 * a + sd * 3.0))) * body * step(0.11, r) * 0.55;
    return max(max(body * 0.30, rim * 0.85), max(max(core * 0.9, ring * 0.7), vein));
  }
  float leaf(vec2 p, float ang){
    float c = cos(ang), s = sin(ang); vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
    float e = length(vec2(q.x / 0.30, q.y / 0.115));
    return max(smoothstep(1.0, 0.92, e) * 0.28, max(ln(e - 1.0, 0.07) * 0.85, ln(q.y, 0.012) * step(abs(q.x), 0.26) * 0.7));
  }
  // motif complet (u : angle 0..1, v : hauteur 0..1) → encre 0..1
  float paint(float u, float v){
    float ink = 0.0, x = u * 2.1;
    // filets du pied
    ink = max(ink, ln(v - 0.045, 0.0035)); ink = max(ink, ln(v - 0.066, 0.0055));
    // pétales de lotus
    if (v > 0.085 && v < 0.255) {
      float pu = fract(u * 16.0) - 0.5, hgt = 0.15 * (1.0 - pow(abs(pu) * 2.0, 1.9)), dv = v - 0.09;
      float inside = step(dv, hgt) * step(0.0, dv), cont = ln(dv - hgt, 0.0045) * step(abs(pu), 0.5);
      float vein = ln(pu, 0.009) * inside * step(dv, hgt * 0.8);
      ink = max(ink, max(inside * 0.32, max(cont * 0.9, vein * 0.7)));
    }
    ink = max(ink, ln(v - 0.262, 0.004)); ink = max(ink, ln(v - 0.272, 0.0025));
    // corps : rinceau de pivoines et feuilles
    if (v > 0.285 && v < 0.775) {
      float vy = (v - 0.285) / 0.49 * 2.0, row = floor(vy);
      vec2 g = vec2(u * 9.0 + 0.5 * row, vy);
      vec2 id = floor(g), f = fract(g) - 0.5;
      vec2 j = (h22(id + 3.0 * row) - 0.5) * 0.14;
      ink = max(ink, flower(f - j, h21(id)));
      vec2 g2 = vec2(u * 9.0 + 0.5 * row + 0.5, vy + 0.5);
      vec2 id2 = floor(g2), f2 = fract(g2) - 0.5;
      ink = max(ink, leaf(f2, 0.8 + 2.4 * h21(id2 + 9.0)));
      float vine = 0.5 + 0.28 * sin(g.x * 3.14159);
      ink = max(ink, ln(f.y - (vine - 0.5) * 0.5, 0.014) * 0.6);
      ink *= smoothstep(0.285, 0.31, v) * smoothstep(0.775, 0.75, v);
    }
    ink = max(ink, ln(v - 0.782, 0.0035)); ink = max(ink, ln(v - 0.80, 0.0035));
    // bande de grecques à l'épaule
    if (v > 0.81 && v < 0.845) { float t = abs(fract(u * 44.0) - 0.5) * 2.0; ink = max(ink, ln(v - (0.8275 + (t - 0.5) * 0.026), 0.0042) * 0.95); }
    ink = max(ink, ln(v - 0.852, 0.0035));
    // col : feuilles dressées
    if (v > 0.865 && v < 0.955) { float pu = fract(u * 12.0) - 0.5, hg = 0.085 * (1.0 - pow(abs(pu) * 2.0, 1.6)); float dv = v - 0.868;
      ink = max(ink, max(step(0.0, dv) * step(dv, hg) * 0.3, ln(dv - hg, 0.0045) * 0.9)); }
    ink = max(ink, ln(v - 0.962, 0.003)); ink = max(ink, ln(v - 0.985, 0.0045));
    return ink;
  }
  // craquelure de l'émail : réseau de fines lignes (distance F2−F1 d'un bruit cellulaire)
  float crackle(vec2 p){
    vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)); vec2 o = h22(i + g); float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    float line = smoothstep(0.045, 0.0, d2 - d1);
    return line * (0.35 + 0.65 * h21(floor(p * 3.0) + 11.0));
  }
  vec3 box(vec3 d, vec3 L, vec3 U, vec2 sz, vec3 col){
    float dl = dot(d, L); if (dl < 0.05) return vec3(0.0);
    vec3 R = normalize(cross(U, L)); U = cross(L, R);
    vec2 q = vec2(dot(d, R), dot(d, U)) / dl;
    vec2 m = (1.0 - smoothstep(sz - 0.12, sz, abs(q)));
    return col * m.x * m.y;
  }
  // studio : fond sombre + grande boîte à lumière (haut gauche), baguette droite, plafonnier, contre-jours froids
  vec3 env(vec3 d){
    vec3 c = mix(vec3(0.006), vec3(0.05, 0.055, 0.07), smoothstep(-0.3, 1.0, d.y));
    c += box(d, normalize(vec3(-0.55, 0.50, 0.66)), vec3(0, 1, 0), vec2(0.62, 0.78), vec3(7.0, 6.7, 6.2));
    c += box(d, normalize(vec3(0.95, 0.20, 0.15)), vec3(0, 1, 0), vec2(0.18, 0.95), vec3(5.0, 5.4, 6.0));
    c += box(d, normalize(vec3(0.0, 1.0, 0.0)), vec3(0, 0, -1), vec2(0.55, 0.55), vec3(3.2, 3.2, 3.2));
    c += box(d, normalize(vec3(0.25, 0.30, -0.9)), vec3(0, 1, 0), vec2(0.7, 0.4), vec3(3.5, 4.0, 5.0));
    c += box(d, normalize(vec3(-0.9, 0.10, -0.35)), vec3(0, 1, 0), vec2(0.12, 0.9), vec3(3.0, 3.2, 3.6));
    c += box(d, normalize(vec3(-0.35, 0.35, 0.87)), vec3(0, 1, 0), vec2(0.05, 0.05), vec3(30.0, 28.0, 25.0));   // éclat de lampe
    c += box(d, normalize(vec3(0.55, 0.45, 0.70)), vec3(0, 1, 0), vec2(0.04, 0.04), vec3(18.0, 20.0, 24.0));
    c += vec3(0.05, 0.045, 0.04) * smoothstep(0.0, -0.8, d.y);   // le sol éclairé renvoie un peu de lumière vers le bas
    return c;
  }
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main(){
    float kind = v_m.z, u = v_m.x, v = v_m.y;
    vec3 V = normalize(u_eye - v_w), N = normalize(v_n);
    if (dot(N, V) < 0.0) N = -N;
    if (u_mirror > 0.5) {   // reflet dans le sol : version simplifiée (peu visible, voilé par le sol)
      float k = kind < 1.5 ? (kind < 0.5 ? 0.62 : 0.8) : 0.5;
      float l = 0.25 + 0.75 * max(dot(N, normalize(vec3(-0.4, 0.6, 0.6))), 0.0);
      gl_FragColor = vec4(pow(aces(vec3(k * l * 0.9)), vec3(1.0 / 2.2)) * vec3(0.9, 0.95, 1.05), 1.0); return;
    }
    float glaze = kind < 2.5 ? 1.0 : 0.0;
    vec3 alb; float rough = 0.04, spec = 1.0, ao = 1.0;
    float shine = 1.0;
    if (kind < 0.5) {                                   // extérieur peint
      float ink = paint(u, v);
      ink *= 0.80 + 0.35 * vnoise(vec2(u * 60.0, v * 40.0)) * (0.7 + 0.6 * vnoise(vec2(u * 9.0, v * 7.0)));   // lavis irrégulier, le cobalt s'accumule par endroits
      vec3 white = vec3(0.90, 0.915, 0.93), washc = vec3(0.30, 0.42, 0.78), deep = vec3(0.020, 0.06, 0.32);
      white *= 1.0 - 0.05 * smoothstep(0.55, 1.0, vnoise(vec2(u * 6.0, v * 5.0) + 4.0));   // nuances de la pâte sous l'émail
      alb = mix(white, washc, smoothstep(0.0, 0.45, ink)); alb = mix(alb, deep, smoothstep(0.45, 1.0, ink));
      alb *= 1.0 - 0.18 * crackle(vec2(u * 2.1, v) * 11.0);                                    // craquelure fine de l'émail
      float sp = h21(floor(vec2(u * 520.0, v * 260.0)));
      alb *= 1.0 - 0.55 * step(0.9985, sp);                                                    // mouches de fer
      if (v < 0.032 || N.y < -0.55) { alb = vec3(0.80, 0.74, 0.64) * (0.8 + 0.3 * vnoise(v_w.xz * 150.0)); rough = 0.7; spec = 0.08; shine = 0.0; }   // pied et dessous non émaillés
    } else if (kind < 1.5) {                            // intérieur : émail blanc, filet bleu près de la lèvre
      alb = vec3(0.89, 0.905, 0.92); alb = mix(alb, vec3(0.05, 0.12, 0.45), ln(v - 0.975, 0.004) + ln(v - 0.95, 0.002));
      alb *= 1.0 - 0.15 * crackle(vec2(u * 2.1, v) * 11.0);
      ao = 0.25 + 0.75 * pow(clamp(v, 0.0, 1.0), 0.8);
      shine = 0.8;
    } else if (kind < 2.5) {                            // cassure : pâte de porcelaine grenue, bords émaillés brillants
      float t = v_m.w;
      float g = vnoise(v_w.xz * 90.0 + v_w.y * 70.0) * 0.5 + vnoise(v_w.yz * 260.0 + v_w.x * 190.0) * 0.5;
      float mott = vnoise(v_w.xy * 28.0 + v_w.z * 21.0);                                      // mouchetures de la pâte
      alb = mix(vec3(0.74, 0.72, 0.67), vec3(0.64, 0.60, 0.53), mott) * (0.72 + 0.5 * g);
      alb *= 0.93 + 0.14 * step(0.93, h21(floor(v_w.xy * 600.0 + v_w.z * 400.0)));              // grains brillants
      float edgeG = smoothstep(0.10, 0.02, t) + smoothstep(0.90, 0.98, t);                      // fine couche d'émail sur la tranche
      alb = mix(alb, vec3(0.86, 0.87, 0.88), edgeG * 0.9);
      rough = 0.6; spec = 0.10 + 0.5 * edgeG; shine = edgeG;
    } else { alb = vec3(0.86, 0.87, 0.88); }            // tranche de la lèvre
    // microrelief (peau d'orange) et fissure : trait sombre le long des limites d'éclats
    vec3 gn = vec3(vnoise(v_w.xy * 160.0), vnoise(v_w.yz * 160.0 + 3.0), vnoise(v_w.zx * 160.0 + 7.0)) - 0.5;
    float rip = vnoise(vec2(u * 24.0, v * 70.0));   // légères ondulations de tournage
    N = normalize(N + gn * (glaze > 0.5 ? 0.02 : 0.45) + (kind < 1.5 ? vec3(0.0, (rip - 0.5) * 0.012, 0.0) : vec3(0.0)));
    float cr = smoothstep(0.55, 0.9, v_crack) * glaze;
    alb *= 1.0 - 0.85 * cr;
    // éclairage : diffus (hémisphère + boîtes) + reflet de l'émail (Fresnel)
    float NV = max(dot(N, V), 0.0);
    vec3 irr = mix(vec3(0.03, 0.03, 0.04), vec3(0.17, 0.18, 0.20), N.y * 0.5 + 0.5);
    irr += vec3(1.0, 0.95, 0.88) * 0.8 * max(dot(N, normalize(vec3(-0.55, 0.50, 0.66))) * 0.8 + 0.2, 0.0);
    irr += vec3(0.75, 0.85, 1.0) * 0.35 * max(dot(N, normalize(vec3(0.95, 0.20, 0.15))), 0.0);
    irr += vec3(0.7, 0.8, 1.0) * 0.3 * max(dot(N, normalize(vec3(0.25, 0.3, -0.9))), 0.0);
    irr += vec3(1.0, 0.93, 0.85) * 0.18 * pow(1.0 - NV, 2.0) * (kind < 2.5 ? 1.0 : 0.0);   // diffusion sous la surface : liseré chaud aux bords
    vec3 col = alb * irr * ao * (1.0 - 0.04 * glaze);
    vec3 R = reflect(-V, N);
    float F0 = glaze > 0.5 ? 0.045 : 0.03, F = F0 + (1.0 - F0) * pow(1.0 - NV, 5.0);
    col += env(R) * F * spec * ao * (1.0 - 0.9 * cr) * (0.12 + 0.88 * shine);
    col = aces(col);
    col = pow(col, vec3(1.0 / 2.2));
    gl_FragColor = vec4(col, 1.0);
  }`;
  const VSF = `attribute vec2 a; uniform mat4 u_vp; uniform float u_R; varying vec2 v_p;
  void main(){ v_p = a * u_R; gl_Position = u_vp * vec4(v_p.x, 0.0, v_p.y, 1.0); }`;
  const FSF = `precision mediump float; varying vec2 v_p; uniform float u_mode;
  void main(){ if (u_mode < 0.5) gl_FragColor = vec4(0.0, 0.0, 0.0, 0.86);
    else { float d2 = dot(v_p, v_p); gl_FragColor = vec4(vec3(1.0, 0.96, 0.9) * 0.075 * exp(-d2 / 1.7), 1.0); } }`;
  function prog(vs, fs) {
    const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p;
  }
  const VSB = `precision highp float;
  attribute vec3 a_cen; attribute vec3 a_cr; uniform sampler2D u_xf; uniform float u_K; uniform mat4 u_vp; varying vec2 v_c; varying float v_a;
  void main(){
    float tx = (a_cr.z + 0.5) / u_K;
    vec4 r0 = texture2D(u_xf, vec2(tx, 0.125)), r1 = texture2D(u_xf, vec2(tx, 0.375)), r2 = texture2D(u_xf, vec2(tx, 0.625));
    vec4 p4 = vec4(a_cen, 1.0); vec3 w = vec3(dot(r0, p4), dot(r1, p4), dot(r2, p4));
    float rad = a_cen.x * 0.0 + 0.045 + 0.4 * length(vec3(r0.w, 0.0, r2.w) * 0.0);
    v_c = a_cr.xy; v_a = exp(-max(w.y, 0.0) * 3.0);
    gl_Position = u_vp * vec4(w.x + a_cr.x * (0.1 + 0.04 * w.y), 0.004, w.z + a_cr.y * (0.1 + 0.04 * w.y), 1.0);
  }`;
  const FSB = `precision mediump float; varying vec2 v_c; varying float v_a;
  void main(){ float d = length(v_c); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.55 * v_a * (1.0 - smoothstep(0.2, 1.0, d))); }`;
  let pv, pf, pb;
  try { pv = prog(VS, FS); pf = prog(VSF, FSF); pb = prog(VSB, FSB); } catch (e) { return fail('Shader : ' + e.message); }

  // ---------- Géométrie : vase en éclats ----------
  function buf(prog, name, size) { return { b: gl.createBuffer(), loc: gl.getAttribLocation(prog, name), size }; }
  const fill = (a, data) => { gl.bindBuffer(gl.ARRAY_BUFFER, a.b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); };
  const attrs = [buf(pv, 'a_pos', 3), buf(pv, 'a_nrm', 3), buf(pv, 'a_misc', 4), buf(pv, 'a_id', 1)];
  const disc = []; for (let i = 0; i < 64; i++) { const a0 = 2 * Math.PI * i / 64, a1 = 2 * Math.PI * (i + 1) / 64; disc.push(0, 0, Math.cos(a0), Math.sin(a0), Math.cos(a1), Math.sin(a1)); }
  const discBuf = buf(pf, 'a', 2); fill(discBuf, new Float32Array(disc));
  const blobBufs = [buf(pb, 'a_cen', 3), buf(pb, 'a_cr', 3)], CR = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST));
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
  // nouveau découpage au hasard : nombre, taille, forme des morceaux et point d'impact
  let vase, shards, K, xf;
  function newVase() {
    vase = L.buildVase(250, 165, 60 + Math.floor(Math.random() * 60), Math.floor(Math.random() * 4294967296));
    shards = vase.shards; K = shards.length;
    [vase.pos, vase.nrm, vase.misc, vase.id].forEach((d, i) => fill(attrs[i], d));
    const bc = new Float32Array(K * 6 * 3), bz = new Float32Array(K * 6 * 3);
    shards.forEach((sh, k) => { for (let q = 0; q < 6; q++) { const o = (k * 6 + q) * 3; bc[o] = sh.c[0]; bc[o + 1] = sh.c[1]; bc[o + 2] = sh.c[2]; bz[o] = CR[q][0]; bz[o + 1] = CR[q][1]; bz[o + 2] = k; } });
    fill(blobBufs[0], bc); fill(blobBufs[1], bz);
    xf = new Float32Array(K * 16);
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, K, 4, 0, gl.RGBA, gl.FLOAT, xf);
  }
  newVase();
  const UV = n => gl.getUniformLocation(pv, n), UF = n => gl.getUniformLocation(pf, n);

  // ---------- Audio ----------
  const sel = document.getElementById('dev'), gainEl = document.getElementById('gain'), gainV = document.getElementById('gainv'); let gainDb = 0;
  gainEl.addEventListener('input', () => { gainDb = +gainEl.value; gainV.textContent = (gainDb > 0 ? '+' : '') + gainDb + ' dB'; });
  let analyser = null, tbuf = null, stream = null, actx = null;
  function majSim() { simBtn.textContent = sim ? 'Arrêter la simulation' : 'Simuler un son'; btn.style.display = (sim || analyser) ? 'none' : 'block'; }
  simBtn.addEventListener('click', () => { sim = !sim; majSim(); });
  async function startMic(deviceId) {
    try {
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (actx) await actx.close();
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      if (deviceId) audio.deviceId = { exact: deviceId };
      stream = await navigator.mediaDevices.getUserMedia({ audio });
      actx = new (window.AudioContext || window.webkitAudioContext)(); await actx.resume();
      analyser = actx.createAnalyser(); analyser.fftSize = 2048; actx.createMediaStreamSource(stream).connect(analyser);
      tbuf = new Float32Array(analyser.fftSize); msg.style.display = 'none'; sim = false; majSim();
      await listDevices(stream.getAudioTracks()[0].getSettings().deviceId);
    } catch (e) { fail('Entrée audio indisponible : ' + e.message); }
  }
  async function listDevices(current) {
    const ins = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    sel.innerHTML = ''; ins.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || 'Entrée ' + (i + 1); sel.appendChild(o); });
    if (current) sel.value = current; sel.style.display = ins.length ? 'block' : 'none';
  }
  sel.addEventListener('change', () => startMic(sel.value));
  if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', () => { if (stream) listDevices(sel.value); });
  btn.addEventListener('click', () => startMic());
  majSim(); if (demo) { btn.style.display = 'none'; msg.style.display = 'none'; }

  document.getElementById('fs').addEventListener('click', () => { (canvas.requestFullscreen || canvas.webkitRequestFullscreen).call(canvas); });
  function resize() { const cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1, d = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.2e6 / (cw * ch))); canvas.width = Math.round(canvas.clientWidth * d); canvas.height = Math.round(canvas.clientHeight * d); gl.viewport(0, 0, canvas.width, canvas.height); }
  addEventListener('resize', resize); document.addEventListener('fullscreenchange', resize); document.addEventListener('webkitfullscreenchange', resize); resize();
  let yawOff = 0, elOff = 0, drag = null;
  canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointerup', () => drag = null);
  canvas.addEventListener('pointermove', e => { if (drag) { yawOff += (e.clientX - drag[0]) * 0.006; elOff = Math.max(-0.1, Math.min(1.2, elOff + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; } });

  // ---------- Boucle ----------
  const br = L.newBreaker(), ctx = { rnd: L.rng(Date.now()), impact: vase.impact }; let damaged = false;
  const tOff = +((location.search.match(/[?&]toff=([\d.]+)/) || [0, 0])[1]); let loudS = 0, tPrev = 0; const t0 = performance.now();
  gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 1);
  function bindAttrs(list) { for (const a of list) { gl.bindBuffer(gl.ARRAY_BUFFER, a.b); gl.enableVertexAttribArray(a.loc); gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, 0, 0); } }
  function frame() {
    if (canvas.width !== Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.2e6 / ((canvas.clientWidth || 1) * (canvas.clientHeight || 1)))))) resize();
    const t = (performance.now() - t0) / 1000, dt = Math.min(0.05, t - tPrev); tPrev = t;
    let loud = 0;
    if (sim) loud = L.demoLoud(t + tOff) * Math.pow(10, gainDb / 20 * 0.5);
    else if (analyser) { analyser.getFloatTimeDomainData(tbuf); let s = 0; for (let i = 0; i < tbuf.length; i++) s += tbuf[i] * tbuf[i]; loud = L.level(Math.sqrt(s / tbuf.length), gainDb); }
    loud = Math.min(1, loud); loudS += (loud - loudS) * Math.min(1, dt * 12);
    const B = L.stepBreaker(br, loud, dt);
    const sh = 0.006 * loudS;
    // vase réparé et fissures effacées : on tire au sort la prochaine casse
    if (B > 0.04) damaged = true;
    else if (damaged && B < 0.02 && shards.every(s => s.mode === 0)) { newVase(); ctx.impact = vase.impact; damaged = false; }
    for (let k = 0; k < K; k++) {
      const s = shards[k]; L.updateShard(s, dt, B > s.t, B, ctx);
      const shake = s.mode === 0 ? [(Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh] : null;
      const crack = s.mode === 0 ? L.crackOf(s, B) : 0;
      L.shardRows(s, shake, crack, xf, 4 * k, 4 * K);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, K, 4, gl.RGBA, gl.FLOAT, xf);
    // caméra
    const asp = canvas.width / canvas.height, yaw = yawOff + Math.sin(t * 0.08) * 0.2, el = 0.2 + elOff, D = 2.6 / Math.min(1, asp * 0.9);
    const tgt = [0, 0.42, 0];
    const eye = [tgt[0] - Math.sin(yaw) * D * Math.cos(el), tgt[1] + D * Math.sin(el), tgt[2] + Math.cos(yaw) * D * Math.cos(el)];
    const view = L.mul(L.translate(0, 0, -D), L.mul(L.rotX(el), L.mul(L.rotY(yaw), L.translate(-tgt[0], -tgt[1], -tgt[2]))));
    const vp = L.mul(L.perspective(0.62, asp, 0.1, 40), view);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // 1) reflet dans le sol (vase renversé)
    gl.useProgram(pv); bindAttrs(attrs);
    gl.uniform1i(UV('u_xf'), 0); gl.uniform1f(UV('u_K'), K); gl.uniformMatrix4fv(UV('u_vp'), false, vp); gl.uniform3f(UV('u_eye'), eye[0], eye[1], eye[2]);
    gl.uniform1f(UV('u_mirror'), 1); gl.drawArrays(gl.TRIANGLES, 0, vase.count);
    // 2) sol : voile noir + tache de lumière
    gl.useProgram(pf); bindAttrs([discBuf]); gl.uniformMatrix4fv(UF('u_vp'), false, vp); gl.uniform1f(UF('u_R'), 9);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(UF('u_mode'), 0); gl.drawArrays(gl.TRIANGLES, 0, 64 * 3);
    gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.uniform1f(UF('u_mode'), 1); gl.drawArrays(gl.TRIANGLES, 0, 64 * 3);
    gl.depthMask(true); gl.disable(gl.BLEND);
    // ombres de contact sous les éclats
    gl.useProgram(pb); bindAttrs(blobBufs); gl.uniform1i(gl.getUniformLocation(pb, 'u_xf'), 0); gl.uniform1f(gl.getUniformLocation(pb, 'u_K'), K); gl.uniformMatrix4fv(gl.getUniformLocation(pb, 'u_vp'), false, vp);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.drawArrays(gl.TRIANGLES, 0, K * 6); gl.depthMask(true); gl.disable(gl.BLEND);
    // 3) le vase et ses éclats
    gl.useProgram(pv); bindAttrs(attrs); gl.uniform1f(UV('u_mirror'), 0); gl.drawArrays(gl.TRIANGLES, 0, vase.count);
    window.__stats = { B, loud, flying: shards.filter(s => s.mode === 1).length, total: K };
    requestAnimationFrame(frame);
  }
  frame();
})();
