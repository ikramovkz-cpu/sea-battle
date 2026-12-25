// Графика: море на WebGL, корабли, снаряды, всплески и огонь — на Canvas 2D поверх.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rand = (a, b) => a + Math.random() * (b - a), lerp = (a, b, k) => a + (b - a) * k, TAU = Math.PI * 2;

// ---------- море ----------
const Sea = {
  rip: [],
  init(cv) {
    this.cv = cv;
    const gl = this.gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) return;
    const fs = `precision highp float;
uniform vec2 r; uniform float t; uniform float k; uniform vec4 q[8];
vec2 wd(vec2 p, vec2 d, float f, float s){ float x=dot(d,p)*f+s; float w=exp(sin(x)-1.); return vec2(w,-w*cos(x)); }
float sea(vec2 p, int n){
  float a=0., f=1., sp=1.1, w=1., sum=0., tot=0.;
  for(int i=0;i<11;i++){ if(i>=n) break;
    vec2 d=vec2(sin(a),cos(a)); vec2 o=wd(p,d,f,t*sp+a*3.);
    p+=d*o.y*w*.30; sum+=o.x*w; tot+=w; w=mix(w,0.,.22); f*=1.21; sp*=1.06; a+=1232.399; }
  return sum/tot; }
float rings(vec2 c){ float h=0.;
  for(int i=0;i<8;i++){ if(q[i].w>0.){ float d=distance(c,q[i].xy), R=q[i].z*95.;
    h+=q[i].w*exp(-q[i].z*1.7)*exp(-pow((d-R)/20.,2.))*sin((d-R)*.32); } }
  return h; }
float H(vec2 c){ return sea(c/40.,8)*.86+sea(c.yx/13.+5.,6)*.24+rings(c)*.6; }
void main(){
  vec2 c=vec2(gl_FragCoord.x/k,r.y-gl_FragCoord.y/k);
  float e=1.4, h=H(c), hx=H(c+vec2(e,0.)), hy=H(c+vec2(0.,e));
  vec3 n=normalize(vec3((h-hx)*15.,(h-hy)*15.,e));
  float big=sea(c/360.+7.,6);
  vec3 deep=vec3(.010,.215,.275), mid=vec3(.022,.400,.445), top=vec3(.250,.740,.700);
  vec3 col=mix(deep,mid,smoothstep(.15,.60,big*.75+h*.30));
  col=mix(col,top,smoothstep(.38,.95,h)*.60);
  vec3 L=normalize(vec3(-.55,-.62,.62)), V=vec3(0.,0.,1.);
  col*=.70+.55*max(dot(n,L),0.);
  float s=max(dot(reflect(-L,n),V),0.);
  col+=vec3(1.,.96,.82)*(pow(s,48.)*.70+pow(s,8.)*.08);
  float foam=smoothstep(.70,.98,h+rings(c)*.5)*smoothstep(.36,.62,big);
  col=mix(col,vec3(.88,.98,.96),foam*.50);
  vec2 u=c/r-.5; col*=1.-dot(u,u)*.42;
  gl_FragColor=vec4(col,1.); }`;
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { this.gl = null; return; }
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    this.u = { r: gl.getUniformLocation(p, 'r'), t: gl.getUniformLocation(p, 't'), q: gl.getUniformLocation(p, 'q'), k: gl.getUniformLocation(p, 'k') };
    this.k = .8; this.slow = 0;
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.gl = null; });
  },
  size(w, h) { this.w = w; this.h = h; this.cv.width = Math.round(w * (this.k || 1)); this.cv.height = Math.round(h * (this.k || 1)); this.last = 0; },
  ring(x, y, p) { this.rip.unshift({ x, y, p, t0: performance.now() }); this.rip.length = Math.min(this.rip.length, 8); },
  draw(now, dt) {
    const gl = this.gl; if (!gl) return;
    if (now - (this.last || 0) < (calm ? 500 : 30)) return;
    this.last = now;
    // Слабому телефону уменьшаем только детализацию воды: корабли и поле остаются чёткими.
    if (dt > 30) { if (++this.slow > 40 && this.k > .36) { this.k *= .75; this.slow = 0; this.size(this.w, this.h); this.last = now; } } else if (this.slow > 0) this.slow -= .5;
    const q = new Float32Array(32), k = this.k;
    this.rip.forEach((r, i) => { const age = (now - r.t0) / 1000; if (age < 3.5) q.set([r.x, r.y, age, r.p], i * 4); });
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.uniform2f(this.u.r, this.w, this.h); gl.uniform1f(this.u.t, (now / 1000 % 3000) * (calm ? .2 : 1)); gl.uniform4fv(this.u.q, q);
    gl.uniform1f(this.u.k, k);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
};

// ---------- корабли (вид сверху, нос вправо, свет слева сверху) ----------
const U = 96;
const HULL = { 4: .70, 3: .63, 2: .57, 1: .52 };
function hull(c, n, k) {
  const L = n * U - U * .16, W = U * HULL[n] * k, x0 = U * .08 + (1 - k) * U * .26, x1 = x0 + L - (1 - k) * U * .60, m = U / 2, b = Math.min(L * .42, U * 1.05);
  c.beginPath(); c.moveTo(x0 + W * .16, m - W * .40);
  c.quadraticCurveTo(x0 + L * .25, m - W * .52, x1 - b, m - W * .5);
  c.quadraticCurveTo(x1 - b * .34, m - W * .44, x1, m);
  c.quadraticCurveTo(x1 - b * .34, m + W * .44, x1 - b, m + W * .5);
  c.quadraticCurveTo(x0 + L * .25, m + W * .52, x0 + W * .16, m + W * .40);
  c.quadraticCurveTo(x0 - W * .04, m, x0 + W * .16, m - W * .40); c.closePath();
}
function makeShip(n, state) {
  const cv = document.createElement('canvas'); cv.width = n * U; cv.height = U;
  const c = cv.getContext('2d'), m = U / 2, W = U * HULL[n];
  c.lineJoin = 'round';
  c.save(); c.shadowColor = 'rgba(225,250,245,.75)'; c.shadowBlur = 11; c.fillStyle = '#dff5f1'; hull(c, n, 1); c.fill(); c.fill(); c.restore();
  let g = c.createLinearGradient(0, m - W / 2, 0, m + W / 2);
  g.addColorStop(0, '#c9d4d6'); g.addColorStop(.28, '#8d9da2'); g.addColorStop(1, '#3a494f');
  c.fillStyle = g; hull(c, n, 1); c.fill();
  // палуба
  const wood = n >= 3;
  g = c.createLinearGradient(0, m - W / 2, 0, m + W / 2);
  wood ? (g.addColorStop(0, '#d9b884'), g.addColorStop(1, '#a87f4c')) : (g.addColorStop(0, '#93a5a6'), g.addColorStop(1, '#62767a'));
  c.save(); hull(c, n, .80); c.fillStyle = g; c.fill(); c.clip();
  c.strokeStyle = wood ? 'rgba(86,54,22,.28)' : 'rgba(20,40,44,.22)'; c.lineWidth = 1;
  for (let y = m - W / 2; y < m + W / 2; y += 4) { c.beginPath(); c.moveTo(0, y); c.lineTo(n * U, y); c.stroke(); }
  c.restore();
  c.strokeStyle = 'rgba(20,32,36,.55)'; c.lineWidth = 1.4; hull(c, n, .80); c.stroke();
  const block = (x, w, h, tone = 0, lift = 5, rad = 5, dy = 0) => {
    const y = m - h / 2 + dy;
    c.fillStyle = 'rgba(8,20,24,.42)'; c.beginPath(); c.roundRect(x + lift, y + lift, w, h, rad); c.fill();
    const g = c.createLinearGradient(x, y, x + w * .3, y + h);
    const T = [['#dfe7e7', '#93a3a7'], ['#b9c6c8', '#6f8186'], ['#f3f6f4', '#b9c4c5']][tone];
    g.addColorStop(0, T[0]); g.addColorStop(1, T[1]); c.fillStyle = g; c.beginPath(); c.roundRect(x, y, w, h, rad); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x + rad, y + .8); c.lineTo(x + w - rad, y + .8); c.stroke();
    c.strokeStyle = 'rgba(20,34,38,.4)'; c.beginPath(); c.roundRect(x, y, w, h, rad); c.stroke();
  };
  const gun = (x, dir, r, barrels) => {
    c.save(); c.translate(x, m); c.scale(dir, 1);
    c.fillStyle = 'rgba(8,20,24,.42)'; c.beginPath(); c.arc(4 * dir, 5, r, 0, TAU); c.fill();
    for (let i = 0; i < barrels; i++) { const y = (i - (barrels - 1) / 2) * r * .58; c.fillStyle = 'rgba(8,20,24,.35)'; c.fillRect(r * .4, y + 2.5, r * 1.75, 3.6); c.fillStyle = '#4b5b60'; c.fillRect(r * .4, y - 1.8, r * 1.75, 3.8); c.fillStyle = '#c3cfd1'; c.fillRect(r * .4, y - 1.8, r * 1.75, 1.1); }
    const g = c.createLinearGradient(0, -r, 0, r); g.addColorStop(0, '#d5dfe0'); g.addColorStop(1, '#6b7d82');
    c.fillStyle = g; c.beginPath(); c.moveTo(-r * .85, -r * .62); c.lineTo(r * .35, -r * .86); c.lineTo(r * .95, -r * .45); c.lineTo(r * .95, r * .45); c.lineTo(r * .35, r * .86); c.lineTo(-r * .85, r * .62); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(16,30,34,.6)'; c.lineWidth = 1.2; c.stroke(); c.restore();
  };
  const funnel = (x, r) => {
    c.fillStyle = 'rgba(8,20,24,.4)'; c.beginPath(); c.ellipse(x + 6, m + 7, r * 1.25, r, 0, 0, TAU); c.fill();
    c.fillStyle = '#c8d2d3'; c.beginPath(); c.ellipse(x, m, r * 1.25, r, 0, 0, TAU); c.fill();
    c.strokeStyle = '#d23a22'; c.lineWidth = 3; c.beginPath(); c.ellipse(x, m, r * 1.1, r * .86, 0, 0, TAU); c.stroke();
    c.fillStyle = '#14191b'; c.beginPath(); c.ellipse(x, m, r * .82, r * .6, 0, 0, TAU); c.fill();
  };
  const glass = (x, h) => { c.fillStyle = '#17333d'; c.beginPath(); c.roundRect(x, m - h / 2, 6, h, 2); c.fill(); c.fillStyle = 'rgba(180,235,240,.7)'; c.fillRect(x + 1, m - h / 2 + 2, 1.6, h * .5); };
  const boats = (x, d) => { for (const s of [-1, 1]) { c.fillStyle = 'rgba(8,20,24,.35)'; c.beginPath(); c.ellipse(x + 2, m + s * d + 3, 11, 4, 0, 0, TAU); c.fill(); c.fillStyle = '#e4572e'; c.beginPath(); c.ellipse(x, m + s * d, 11, 4, 0, 0, TAU); c.fill(); c.fillStyle = '#ffd9c4'; c.beginPath(); c.ellipse(x, m + s * d, 7, 1.7, 0, 0, TAU); c.fill(); } };
  const radar = x => { c.strokeStyle = '#26363b'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x - 7, m - 9); c.lineTo(x + 7, m + 9); c.stroke(); c.fillStyle = '#f5f8f6'; c.beginPath(); c.arc(x, m, 3.4, 0, TAU); c.fill(); };
  if (n === 4) {
    block(118, 150, 34, 1, 6, 8); block(140, 104, 25, 0, 5, 6); boats(172, 21); boats(204, 21);
    funnel(158, 9); funnel(188, 9); block(212, 36, 30, 2, 5, 7); glass(239, 22); radar(226);
    gun(44, -1, 14, 3); gun(88, -1, 12, 3); gun(284, 1, 14, 3); gun(326, 1, 12, 3);
  } else if (n === 3) {
    block(86, 108, 29, 1, 5, 7); boats(118, 18); funnel(122, 8.5); block(142, 42, 24, 2, 5, 6); glass(175, 18); radar(158);
    gun(48, -1, 12, 2); gun(212, 1, 12, 2);
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.6; c.beginPath(); c.arc(76, m, 6.5, 0, TAU); c.stroke();
  } else if (n === 2) {
    block(56, 58, 23, 1, 4, 6); funnel(70, 7); block(86, 26, 20, 2, 4, 5); glass(105, 14); radar(94); gun(134, 1, 9.5, 2);
    c.fillStyle = '#4b5b60'; for (const y of [-7, 0, 7]) { c.beginPath(); c.roundRect(28, m + y - 2, 22, 4.4, 2); c.fill(); }
  } else {
    block(28, 25, 20, 2, 3.5, 5); glass(46, 13); gun(66, 1, 6.5, 1); c.fillStyle = '#e4572e'; c.beginPath(); c.arc(21, m, 4, 0, TAU); c.fill(); c.fillStyle = '#dfe7e7'; c.beginPath(); c.arc(21, m, 1.8, 0, TAU); c.fill();
  }
  if (state === 'dead') {
    c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(17,14,13,.70)'; c.fillRect(0, 0, n * U, U);
    for (let i = 0; i < n * 7; i++) { const x = (i * 53.7 + 21) % (n * U), y = m + Math.sin(i * 4.1) * W * .4, r = 5 + (i * 7) % 12, g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, i % 3 ? 'rgba(0,0,0,.85)' : 'rgba(196,70,24,.75)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  }
  return cv;
}
const SHIP = {}; for (const n of [1, 2, 3, 4]) SHIP[n] = { ok: makeShip(n), dead: makeShip(n, 'dead') };
const SHADOW = {}; for (const n of [1, 2, 3, 4]) { const s = document.createElement('canvas'); s.width = n * U + 40; s.height = U + 40; const c = s.getContext('2d'); c.translate(20 - 3000, 20); c.shadowColor = 'rgba(0,28,36,.62)'; c.shadowBlur = 12; c.shadowOffsetX = 3000; hull(c, n, 1); c.fill(); SHADOW[n] = s; }

const soft = (stops) => { const s = document.createElement('canvas'); s.width = s.height = 64; const c = s.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(([p, k]) => g.addColorStop(p, k)); c.fillStyle = g; c.fillRect(0, 0, 64, 64); return s; };
const PUFF = {
  smoke: soft([[0, 'rgba(38,40,42,.72)'], [.5, 'rgba(44,47,50,.34)'], [1, 'rgba(50,54,58,0)']]),
  mist: soft([[0, 'rgba(255,255,255,.85)'], [.5, 'rgba(232,250,248,.35)'], [1, 'rgba(232,250,248,0)']]),
  fire: soft([[0, 'rgba(255,240,170,1)'], [.3, 'rgba(255,164,44,.85)'], [.65, 'rgba(230,62,14,.40)'], [1, 'rgba(160,20,0,0)']]),
  flash: soft([[0, 'rgba(255,255,255,1)'], [.35, 'rgba(255,236,170,.75)'], [1, 'rgba(255,170,60,0)']])
};

// ---------- частицы ----------
const parts = [];
const add = o => { if (parts.length < 750) parts.push({ vx: 0, vy: 0, g: 0, drag: 1, a: 1, grow: 0, t: 0, ...o }); };
const FX = {
  shake: 0,
  splash(x, y, k) {
    Sea.ring(x, y, 1);
    for (let i = 0; i < 30; i++) { const a = rand(0, TAU), v = rand(.4, 2.6) * k; add({ kind: 'drop', x, y, z: 0, vz: rand(3, 8.4) * k, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rand(.035, .085) * k * 14, life: 2 }); }
    for (let i = 0; i < 9; i++) { const a = rand(0, TAU); add({ kind: 'puff', img: 'mist', x, y, vx: Math.cos(a) * k * .5, vy: Math.sin(a) * k * .5 - .5 * k, r: k * 7, grow: k * 20, life: rand(.5, .95), a: .8, drag: .94 }); }
    add({ kind: 'ring', x, y, r: k * 4, grow: k * 46, life: .9 }); add({ kind: 'ring', x, y, r: k * 2, grow: k * 28, life: 1.15 });
  },
  boom(x, y, k, big) {
    Sea.ring(x, y, big ? 2 : 1.4); if (!calm) this.shake = Math.max(this.shake, big ? 13 : 7);
    add({ kind: 'puff', img: 'flash', add: 1, x, y, r: k * (big ? 46 : 32), grow: k * 50, life: .2 });
    for (let i = 0; i < (big ? 26 : 16); i++) { const a = rand(0, TAU), v = rand(.3, 2.4) * k; add({ kind: 'puff', img: 'fire', add: 1, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - .4 * k, r: rand(7, 15) * k, grow: 16 * k, life: rand(.3, .75), drag: .9 }); }
    for (let i = 0; i < (big ? 16 : 9); i++) { const a = rand(0, TAU), v = rand(.2, 1.3) * k; add({ kind: 'puff', img: 'smoke', x, y, vx: Math.cos(a) * v + .3 * k, vy: Math.sin(a) * v - .9 * k, r: rand(8, 15) * k, grow: rand(16, 32) * k, life: rand(.9, 2), drag: .96, wait: rand(0, .18) }); }
    for (let i = 0; i < (big ? 26 : 14); i++) { const a = rand(0, TAU), v = rand(2, 6) * k; add({ kind: 'spark', x, y, z: 0, vz: rand(2, 7) * k, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rand(1, 2.6) * k, life: rand(.5, 1.1), dark: Math.random() < .4 }); }
    add({ kind: 'ring', x, y, r: k * 6, grow: k * 64, life: .5 });
  },
  muzzle(x, y, a, k) {
    add({ kind: 'puff', img: 'flash', add: 1, x: x + Math.cos(a) * 14 * k, y: y + Math.sin(a) * 14 * k, r: 17 * k, grow: 20 * k, life: .16 });
    for (let i = 0; i < 8; i++) { const b = a + rand(-.35, .35), v = rand(1, 3.4) * k; add({ kind: 'puff', img: 'smoke', x, y, vx: Math.cos(b) * v, vy: Math.sin(b) * v, r: 5 * k, grow: 15 * k, life: rand(.4, .9), a: .6, drag: .91 }); }
  },
  burn(x, y, k, dt, dying) {
    if (Math.random() < dt * (dying ? 3 : 11)) add({ kind: 'puff', img: 'fire', add: 1, x: x + rand(-6, 6) * k, y: y + rand(-4, 5) * k, vy: rand(-.75, -.3) * k, vx: rand(-.05, .25) * k, r: rand(4, 9.5) * k * (dying ? .7 : 1), grow: -5 * k, life: rand(.35, .75), a: .9 });
    if (Math.random() < dt * (dying ? 1.6 : 2.2)) add({ kind: 'puff', img: 'smoke', x: x + rand(-4, 4) * k, y: y - 5 * k, vy: rand(-.7, -.35) * k, vx: rand(.15, .4) * k, r: 5 * k, grow: 11 * k, life: rand(1, 1.9), a: .45 });
  },
  bubbles(x, y, k) { add({ kind: 'puff', img: 'mist', x: x + rand(-14, 14) * k, y: y + rand(-9, 9) * k, r: 2 * k, grow: 9 * k, life: .7, a: .55 }); },
  step(c, dt) {
    const f = dt * 60;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.wait > 0) { p.wait -= dt; continue; }
      p.t += dt; if (p.t >= p.life) { parts.splice(i, 1); continue; }
      p.x += p.vx * f; p.y += p.vy * f; const dr = Math.pow(p.drag, f); p.vx *= dr; p.vy *= dr; p.r = Math.max(.1, p.r + p.grow * dt);
      const q = 1 - p.t / p.life;
      if (p.kind === 'puff') { c.globalAlpha = Math.min(1, q * 1.6) * p.a; if (p.add) c.globalCompositeOperation = 'lighter'; c.drawImage(PUFF[p.img], p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); if (p.add) c.globalCompositeOperation = 'source-over'; }
      else if (p.kind === 'ring') { c.globalAlpha = q * .75; c.strokeStyle = '#f2fffc'; c.lineWidth = 1 + q * 2.5; c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.stroke(); }
      else {
        p.z += p.vz * f; p.vz -= .42 * f; if (p.z < 0) { parts.splice(i, 1); continue; }
        c.globalAlpha = Math.min(1, q * 2); c.fillStyle = p.kind === 'drop' ? '#f4fffd' : p.dark ? '#1d1a18' : '#ffc04a';
        c.beginPath(); c.arc(p.x, p.y - p.z, p.r, 0, TAU); c.fill();
      }
    }
    c.globalAlpha = 1;
  }
};

// ---------- корабль на поле ----------
function drawShip(c, B, s, o = {}) {
  const k = B.s / 10, now = performance.now(), dead = o.dead, bob = calm || dead ? 0 : Math.sin(now / 900 + s.x * 1.7 + s.y) * .011;
  const cx = B.x + (s.x + (s.h ? s.n : 1) / 2) * k + (o.dx || 0), cy = B.y + (s.y + (s.h ? 1 : s.n) / 2) * k + (o.dy || 0);
  c.save(); c.globalAlpha = (o.a ?? 1) * (dead ? .86 : 1); c.translate(cx, cy);
  const z = k / U * (o.lift ? 1.09 : 1);
  if (!dead) { c.save(); c.translate(k * (o.lift ? .2 : .07), k * (o.lift ? .26 : .1)); if (!s.h) c.rotate(-Math.PI / 2); c.scale(z, z); c.drawImage(SHADOW[s.n], -s.n * U / 2 - 20, -U / 2 - 20); c.restore(); }
  c.rotate((s.h ? 0 : -Math.PI / 2) + bob + (dead ? .035 : 0)); c.scale(z, z);
  if (o.sink !== undefined && o.sink < 1) { c.drawImage(SHIP[s.n].ok, -s.n * U / 2, -U / 2); c.globalAlpha *= o.sink; }
  c.drawImage(SHIP[s.n][dead ? 'dead' : 'ok'], -s.n * U / 2, -U / 2);
  c.restore();
}

// ---------- звук ----------
const Snd = {
  on: localStorage.getItem('sb.sound') !== '0',
  wake() { if (!this.on) return; try { this.c ||= new (window.AudioContext || window.webkitAudioContext)(); if (this.c.state !== 'running') this.c.resume(); } catch {} },
  noise(dur, f0, f1, vol, type = 'lowpass', at = 0) {
    const c = this.c; if (!this.on || !c || c.state !== 'running') return; const t = c.currentTime + at;
    if (!this.buf) { this.buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.buf; s.loop = true; f.type = type;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f).connect(g).connect(c.destination); s.start(t, Math.random()); s.stop(t + dur + .05);
  },
  tone(f0, f1, dur, vol, type = 'sine', at = 0) {
    const c = this.c; if (!this.on || !c || c.state !== 'running') return; const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + .05);
  },
  fire() { this.noise(.45, 1500, 90, .5); this.tone(130, 36, .35, .55); this.tone(1500, 520, .75, .035, 'sine', .15); },
  splash() { this.noise(.75, 2600, 380, .34, 'bandpass'); this.noise(.5, 700, 200, .22); },
  hit() { this.noise(.9, 2300, 60, .75); this.tone(105, 28, .7, .75); this.noise(.3, 5200, 1200, .16, 'highpass'); },
  sunk() { this.hit(); this.noise(1.7, 900, 40, .6, 'lowpass', .16); this.tone(68, 24, 1.5, .6, 'sine', .14); },
  turn() { this.tone(990, 960, .7, .13); this.tone(1980, 1920, .35, .035); },
  tick() { this.tone(420, 300, .06, .09, 'triangle'); },
  end(win) { (win ? [392, 523, 659, 784] : [392, 349, 294, 233]).forEach((f, i) => { this.tone(f, f, .5, .13, 'triangle', i * .17); this.tone(f / 2, f / 2, .5, .08, 'sine', i * .17); }); }
};
