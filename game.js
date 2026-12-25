// Игра: состояние партии, обмен с соперником, экран и управление.
const $ = id => document.getElementById(id), other = r => r === 'a' ? 'b' : 'a';
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const dev = load('sb.dev') || rnd(8); save('sb.dev', dev);

// Прежние ссылки на двоих, они продолжают работать: #роль + комната(10) + общий ключ(20) + личный секрет(16). Часть после # на сервер сайта не уходит.
let M = /^#([ab])([A-Za-z0-9]{10})([A-Za-z0-9]{20})([A-Za-z0-9]{16})$/.exec(location.hash);
const base = location.href.split('#')[0];
addEventListener('hashchange', () => location.reload());

const freshDoc = () => ({ v: 0, ts: 0, dev, name: '', g: 1, commit: null, shots: [], ans: [], fleet: null, reveal: null, quit: false, score: { a: 0, b: 0 }, scored: 0, say: null, vault: null, prev: null });
let me, foe, K, S, st, R = null, joining = false, peerSeen = 0, lastPres = 0, links = [];
const blank = () => ({ m: Array(100).fill(0), sunk: [], rest: [] });
const view = { n: 0, own: blank(), foe: blank(), g: 0 };

// ---------- связь ----------
const topic = (r, kind) => `seabattle/${M[2]}/${r}/${kind}`;
const sendAll = (t, text, retain) => links.forEach(l => l.pub(t, text, retain));
const persist = () => save('sb.' + M[2] + me, st);
let outbox = Promise.resolve();
function publish() { outbox = outbox.then(async () => { if (st.doc.v) sendAll(topic(me, 'd'), st.mineRaw = await seal(K, st.doc, me), true); }); }
function bump() { st.doc.v++; st.doc.ts = Date.now(); st.doc.dev = dev; persist(); publish(); }
async function presence(on = 1) { lastPres = Date.now(); sendAll(topic(me, 'p'), await seal(K, { v: st.doc.v, pv: st.peer?.v || 0, dev, on }, me + 'p'), false); }
let inbox = Promise.resolve();
function onMsg(t, text) { inbox = inbox.then(() => receive(t, text)).catch(console.error); }
async function receive(t, text) {
  const [, room, r, kind] = t.split('/'); if (room !== M[2] || !text) return;
  if (kind === 'p') {
    const p = await unseal(K, text, r + 'p'); if (!p || p.dev === dev && r === me) return;
    if (r === me) { if (p.v < st.doc.v) publish(); return; }
    const was = online(); peerSeen = p.on ? Date.now() : 0;
    if (p.on && Date.now() - lastPres > 4000) presence();
    if (p.v < (st.peer?.v || 0) && st.peerRaw) sendAll(topic(r, 'd'), st.peerRaw, true); // соперник открыл игру на новом устройстве: возвращаем ему его же данные
    if (p.pv < st.doc.v) publish();
    if (was !== online()) paint();
    return;
  }
  const d = clean(await unseal(K, text, r)); if (!d) return;
  if (r === me) {
    if (d.v > st.doc.v || (d.v === st.doc.v && d.ts > st.doc.ts && d.dev !== dev)) await adopt(d);
    return;
  }
  if (st.peer && (d.v < st.peer.v || (d.v === st.peer.v && d.ts <= st.peer.ts))) return;
  if (d.fleet && hex(await sha(JSON.stringify(d.fleet.ships) + d.fleet.salt)) !== d.commit) d.fleet = null;
  const old = st.peer; st.peer = d; st.peerRaw = text;
  if (d.g === st.doc.g) st.opp = d;
  else if (d.g > st.doc.g && d.prev?.g === st.doc.g) st.opp = { ...d, ...d.prev };
  if (d.say && d.say.id !== old?.say?.id && Date.now() - d.ts < 20000) bubble('sayFoe', d.say.t);
  persist(); tick();
}
async function adopt(d) {
  st.doc = d;
  if (d.vault) { const p = await unseal(S, d.vault, 'vault'); if (p?.foeLink) st.foeLink = p.foeLink; if (p?.ships) st.priv = { ships: p.ships, salt: p.salt }; }
  if (st.opp?.g !== d.g) st.opp = st.peer?.g === d.g ? st.peer : null;
  joining = false; view.g = 0; persist(); tick();
}
// Личное (корабли, ссылка соперника) шифруется секретом из своей ссылки: сопернику этот кусок виден, но не читается.
const pack = p => seal(S, { ...p, foeLink: st.foeLink }, 'vault');
const online = () => Date.now() - peerSeen < 21000;
const linked = () => links.some(l => l.up);

// ---------- ход партии ----------
function tick() {
  R = null;
  const d = st.doc, run = () => { if (!d.commit || st.opp?.g !== d.g || !st.opp.commit) return null; const o = fill(st.opp, d.shots); return replay(me === 'a' ? d : o, me === 'a' ? o : d); };
  if (d.commit && !d.fleet && st.priv?.salt) { d.fleet = { ships: st.priv.ships, salt: st.priv.salt }; bump(); } // партия начата в прежней версии игры
  R = run(); const had = d.ans.length;
  while (R && R.pending !== null && R.turn === foe) { d.ans.push(answer(st.priv.ships, R.events.filter(e => e.by === foe).map(e => e.cell), R.pending)); R = run(); }
  if (d.ans.length > had) bump();
  if (R?.winner) {
    let ch = false;
    if (!d.reveal) { d.reveal = { ships: st.priv.ships, salt: st.priv.salt }; ch = true; }
    if (d.scored !== d.g) { d.scored = d.g; d.score[R.winner]++; ch = true; }
    if (ch) bump();
  }
  if (view.g !== d.g) {
    const first = !view.g; Object.assign(view, { g: d.g, n: 0, own: blank(), foe: blank() }); anim = null;
    if (first && R) { while (view.n < R.events.length) apply(R.events[view.n]); overShown = !!R.winner; }
  }
  paint();
}
function apply(e) {
  const b = e.by === me ? view.foe : view.own; view.n++;
  if (e.r === 'm') b.m[e.cell] = 1;
  else if (e.r === 'h') b.m[e.cell] = 2;
  else { e.c.forEach(c => b.m[c] = 3); around(e.c).forEach(c => { if (!b.m[c]) b.m[c] = 4; }); b.sunk.push({ ...shipFrom(e.c), t: performance.now() }); }
}
const placing = () => !joining && !st.doc.commit;
const idle = () => !anim && (!R || view.n >= R.events.length);
const canShoot = () => R && !R.winner && R.turn === me && R.pending === null && idle() && (held === 'f' || !holding());
const free = c => view.foe.m[c] === 0;
function shoot(c) {
  if (!canShoot() || !free(c)) return;
  st.doc.shots.push(c); launch(c, me); bump(); tick();
}

// ---------- выстрелы ----------
let anim = null, overShown = false, hold = 0, held = 'f', hit = null; // hit — последний итог, held — поле, на котором его показываем
const holding = () => performance.now() < hold;
function launch(cell, by) {
  const to = by === me ? BF : BO, from = by === me ? BO : BF, k = from.s / 10;
  let p = { x: from.x + rand(2, 8) * k, y: from.y + rand(2, 8) * k };
  if (by === me) { const live = st.priv.ships.filter(s => !cellsOf(s).every(c => view.own.m[c] === 3)); const s = live[Math.floor(Math.random() * live.length)]; if (s) p = { x: from.x + (s.x + (s.h ? s.n / 2 : .5)) * k, y: from.y + (s.y + (s.h ? .5 : s.n / 2)) * k }; }
  const q = at(to, cell); FX.muzzle(p.x, p.y, Math.atan2(q.y - p.y, q.x - p.x), Math.max(.5, k / 40)); Snd.fire();
  anim = { cell, by, p, t0: performance.now(), dur: calm ? 250 : 650, to };
}
const at = (B, c) => ({ x: B.x + (c % 10 + .5) * B.s / 10, y: B.y + (Math.floor(c / 10) + .5) * B.s / 10 });
function stepShots(now, c, dt) {
  if (!R && !anim) return;
  if (!anim) {
    if (now < hold || !R || view.n >= R.events.length) return;
    if (R.events.length - view.n > 4) { while (view.n < R.events.length) apply(R.events[view.n]); paint(); return; }
    const e = R.events[view.n]; launch(e.cell, e.by); paint();
  }
  const a = anim, k = Math.min(1, (now - a.t0) / a.dur), q = at(a.to, a.cell);
  if (k < 1) {
    const x = lerp(a.p.x, q.x, k), y = lerp(a.p.y, q.y, k), up = Math.sin(k * Math.PI), dist = Math.hypot(q.x - a.p.x, q.y - a.p.y), z = up * Math.min(190, dist * .34), r = (a.to.s / 10) * (.085 + up * .13);
    c.fillStyle = `rgba(0,24,30,${.42 - up * .22})`; c.beginPath(); c.ellipse(x + z * .25, y + z * .22, r * 1.1, r * .9, 0, 0, TAU); c.fill();
    if (Math.random() < dt * 55) add({ kind: 'puff', img: 'smoke', x, y: y - z, r: r * .8, grow: r * 2.4, life: .5, a: .38 });
    const g = c.createRadialGradient(x - r * .35, y - z - r * .4, r * .1, x, y - z, r); g.addColorStop(0, '#eef3f2'); g.addColorStop(.4, '#66777b'); g.addColorStop(1, '#12191c');
    c.fillStyle = g; c.beginPath(); c.arc(x, y - z, r, 0, TAU); c.fill();
    return;
  }
  const e = R?.events[view.n];
  if (!e) { reticle(c, a.to, a.cell, .5 + .5 * Math.sin(now / 160)); return; } // ответа ещё нет: соперник не в сети или связь медленная
  anim = null; apply(e); held = e.by === me ? 'f' : 'o'; hit = { ...e, t: now, B: a.to };
  const s = a.to.s / 10 / 40;
  if (e.r === 'm') { FX.splash(q.x, q.y, Math.max(.65, s)); Snd.splash(); hold = now + 1000; }
  else if (e.r === 'h') { FX.boom(q.x, q.y, Math.max(.6, s)); Snd.hit(); hold = now + 1000; }
  else { e.c.forEach((c, i) => setTimeout(() => { const p = at(a.to, c); FX.boom(p.x, p.y, Math.max(.6, s), i === 0); }, i * 130)); Snd.sunk(); hold = now + 1400; }
  if (e.by !== me && navigator.vibrate) navigator.vibrate(e.r === 'm' ? 15 : e.r === 'h' ? 60 : [60, 40, 120]);
  paint(); setTimeout(paint, hold - now + 40);
}

// ---------- раскладка ----------
const BO = { x: 0, y: 0, s: 10, a: 0 }, BF = { x: 0, y: 0, s: 10, a: 0 }, tgt = { o: null, f: null };
let W = 0, H = 0, fx, dpr = 1, snap = true;
function focus() { return !anim && holding() ? held : anim ? (anim.by === me ? 'f' : 'o') : R && !R.winner && R.turn === foe ? 'o' : 'f'; }
function layout() {
  const r = $('stage').getBoundingClientRect(), T = 24, P = r.width > r.height * 1.15 && H > 480 ? 50 : 24, g = 8;
  if (r.width < 10) return;
  if (st.doc.commit === null || !st) {
    const s = Math.max(120, Math.min(r.width - 58, r.height - T - 10, 600));
    tgt.o = { x: r.x + (r.width - s) / 2 + 8, y: r.y + T + (r.height - T - 6 - s) / 2, s, a: 1 };
    tgt.f = { x: r.x + r.width + 40, y: tgt.o.y, s, a: 0 };
  } else if (r.width > r.height * 1.15) {
    const gap = H > 480 ? 76 : 40, s = Math.max(120, Math.min((r.width - gap - (H > 480 ? 72 : 36)) / 2, r.height - T - P - 6, 560)), x = r.x + (r.width - s * 2 - gap) / 2 + 10, y = r.y + T + (r.height - T - P - s) / 2;
    tgt.o = { x, y, s, a: 1 }; tgt.f = { x: x + s + gap, y, s, a: 1 };
  } else {
    const all = r.height - 2 * (T + P) - g, big = Math.min(r.width - 48, all * .74, 620), small = Math.max(80, Math.min(all - big, big * .72)), f = focus() === 'f', sf = f ? big : small, so = f ? small : big;
    const y = r.y + T + Math.max(0, (all - big - small) / 2), cx = r.x + r.width / 2 + 8;
    tgt.f = { x: cx - sf / 2, y, s: sf, a: 1 }; tgt.o = { x: cx - so / 2, y: y + sf + P + g + T, s: so, a: 1 };
  }
}
function resize() {
  W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1);
  $('fx').width = W * dpr; $('fx').height = H * dpr; fx = $('fx').getContext('2d'); Sea.size(W, H); snap = true;
}

// ---------- отрисовка ----------
function board(c, B, side, now, dt) {
  if (B.a < .02) return; const v = view[side], k = B.s / 10, own = side === 'own';
  const live = own ? !placing() && R && !R.winner && R.turn === foe && idle() : canShoot();
  c.save(); c.globalAlpha = B.a;
  c.fillStyle = 'rgba(0,44,54,.34)'; c.fillRect(B.x, B.y, B.s, B.s);
  c.strokeStyle = 'rgba(225,250,246,.36)'; c.lineWidth = 1; c.beginPath();
  for (let i = 1; i < 10; i++) { const p = Math.round(i * k) + .5; c.moveTo(B.x + p, B.y); c.lineTo(B.x + p, B.y + B.s); c.moveTo(B.x, B.y + p); c.lineTo(B.x + B.s, B.y + p); } c.stroke();
  c.strokeStyle = live && !own ? '#ffc928' : 'rgba(255,255,255,.92)'; c.lineWidth = live && !own ? 4 : 2.5; c.strokeRect(B.x - 1.5, B.y - 1.5, B.s + 3, B.s + 3);
  const fs = Math.max(9, Math.min(16, k * .46)); c.font = `600 ${fs}px "Golos Text",system-ui,sans-serif`; c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (k > 11) for (let i = 0; i < 10; i++) { const on = aim && !own && !placing(); c.globalAlpha = B.a * (on && aim.c % 10 === i ? 1 : .8); c.fillText(LETTERS[i], B.x + (i + .5) * k, B.y - fs * .85); c.globalAlpha = B.a * (on && Math.floor(aim.c / 10) === i ? 1 : .8); c.fillText(i + 1, B.x - fs * .95, B.y + (i + .5) * k); }
  c.restore();
  if (own) st.priv.ships.forEach((s, i) => { if (drag?.i === i) return; const d = v.sunk.find(q => q.x === s.x && q.y === s.y); drawShip(c, B, s, { dead: !!d, sink: d && (now - d.t) / 1600, a: B.a }); });
  else { v.sunk.forEach(s => drawShip(c, B, s, { dead: true, sink: Math.min(1, (now - s.t) / 1600), a: B.a })); v.rest.forEach(s => drawShip(c, B, s, { a: .72 })); }
  if (own && drag) {
    cellsOf(drag.s).forEach(q => { const x = q % 10; if (drag.s.x < 0 || !inside(drag.s)) return; c.fillStyle = drag.ok ? 'rgba(255,255,255,.38)' : 'rgba(220,48,24,.55)'; c.fillRect(B.x + x * k, B.y + Math.floor(q / 10) * k, k, k); });
    drawShip(c, B, { ...drag.s, x: drag.fx, y: drag.fy }, { lift: true });
  }
  c.globalAlpha = B.a;
  for (let i = 0; i < 100; i++) {
    const m = v.m[i]; if (!m) continue; const p = at(B, i);
    if (m === 1) { c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(1.2, k * .055); c.beginPath(); c.arc(p.x, p.y, k * (.24 + (calm ? 0 : Math.sin(now / 600 + i) * .025)), 0, TAU); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(p.x, p.y, k * .105, 0, TAU); c.fill(); }
    else if (m === 4) { c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.arc(p.x, p.y, k * .075, 0, TAU); c.fill(); }
    else {
      if (m === 2 && !own) { c.fillStyle = 'rgba(12,16,18,.62)'; c.fillRect(p.x - k / 2 + 1, p.y - k / 2 + 1, k - 2, k - 2); }
      if (!calm) FX.burn(p.x, p.y, k / 34, dt, m === 3);
    }
  }
  marksTop(c, B, v, k); c.globalAlpha = 1; pips(c, B, v, k);
}
function marksTop(c, B, v, k) {
  for (let i = 0; i < 100; i++) if (v.m[i] >= 2 && v.m[i] < 4) {
    const p = at(B, i), sunk = v.m[i] === 3, q = k * (sunk ? .17 : .25); c.lineCap = 'round';
    for (const [w, col] of sunk ? [[.15, 'rgba(10,14,15,.7)'], [.07, '#ff7a5c']] : [[.2, 'rgba(255,255,255,.95)'], [.115, '#e8341a']]) { c.strokeStyle = col; c.lineWidth = k * w; c.beginPath(); c.moveTo(p.x - q, p.y - q); c.lineTo(p.x + q, p.y + q); c.moveTo(p.x + q, p.y - q); c.lineTo(p.x - q, p.y + q); c.stroke(); }
  }
}
// Под полем — сколько кораблей осталось на плаву.
function pips(c, B, v, k) {
  if (placing()) return; const left = {}; v.sunk.forEach(s => left[s.n] = (left[s.n] || 0) + 1);
  const u = B.s / 27, h = Math.min(9, u * .8); let x = B.x + (B.s - (20 * u + 9 * u * .75)) / 2; const y = B.y + B.s + 10;
  for (const n of FLEET) { const dead = left[n] > 0; if (dead) left[n]--; c.globalAlpha = B.a * (dead ? .42 : 1); c.fillStyle = dead ? '#03181d' : '#fff'; c.beginPath(); c.roundRect(x, y, n * u - 1, h, [2, h / 2, h / 2, 2]); c.fill(); if (dead) { c.globalAlpha = B.a; c.strokeStyle = '#ff6a50'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y + h / 2); c.lineTo(x + n * u - 1, y + h / 2); c.stroke(); } x += n * u + u * .75; }
  if (W > H && H > 480 && B.s > 240) { c.globalAlpha = B.a; c.fillStyle = '#fff'; c.font = '600 15px "Golos Text",system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(B === BO ? 'Ваш флот' : 'Флот соперника', B.x + B.s / 2, y + 26); }
  c.globalAlpha = 1;
}
function reticle(c, B, cell, a = 1) {
  const p = at(B, cell), k = B.s / 10, r = k * .62; c.save(); c.globalAlpha = a; c.lineCap = 'round';
  for (const [w, col] of [[5, 'rgba(0,30,38,.6)'], [2.4, '#ffc928']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); for (let i = 0; i < 4; i++) { const t = i * Math.PI / 2; c.moveTo(p.x + Math.cos(t) * r * .62, p.y + Math.sin(t) * r * .62); c.lineTo(p.x + Math.cos(t) * r * 1.35, p.y + Math.sin(t) * r * 1.35); } c.stroke(); }
  c.restore();
}
const cruise = [{ n: 4, y: .22, v: 15, k: 1.45, o: .45 }, { n: 2, y: .02, v: 22, k: 1.15, o: .30 }, { n: 3, y: .0, v: 13, k: 1.05, o: .80 }, { n: 1, y: .40, v: 26, k: 1.05, o: .82 }];
function poster(c, now) {
  const z = Math.min(1.25, Math.max(.62, W / 1000)), t = calm ? 0 : now / 1000;
  c.save(); c.translate(W / 2, H * .30); c.rotate(-.2); c.translate(-W / 2, -H * .30);
  for (const s of cruise) {
    const span = W + 900 * z, x = (s.o * span + t * s.v * z * 1.6) % span - 450 * z, y = H * s.y + H * .06, k = s.k * z, L = s.n * U * k;
    for (let i = 0; i < 64; i++) { // пенный след: две расходящиеся волны и бурун за кормой
      const f = i / 64, j = (i * .618) % 1, side = i % 3 - 1, w = U * k, px = x + L * .42 - f * (L * 1.1 + w * 3.2), py = y + side * (w * .16 + f * w * 1.25) + (j - .5) * w * (.1 + f * .4), r = w * (.10 + f * .42) * (.7 + j * .6);
      if (!side && px > x - L * .46) continue;
      c.globalAlpha = (1 - f) * (side ? .42 : .5) * (.8 + .2 * Math.sin(t * 3 + i)); c.drawImage(PUFF.mist, px - r * 1.5, py - r, r * 3, r * 2);
    }
    c.globalAlpha = 1;
    c.save(); c.translate(x + 9 * k, y + 13 * k); c.scale(k, k); c.drawImage(SHADOW[s.n], -s.n * U / 2 - 20, -U / 2 - 20); c.restore();
    c.save(); c.translate(x, y); c.rotate(calm ? 0 : Math.sin(t * .8 + s.o * 9) * .012); c.scale(k, k); c.drawImage(SHIP[s.n].ok, -s.n * U / 2, -U / 2); c.restore();
  }
  c.restore();
}
let lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = now - lastT, dt = Math.min(.05, raw / 1000); lastT = now;
  Sea.draw(now, raw); const c = fx; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  if (!st) return poster(c, now);
  if (joining) return;
  layout(); if (!tgt.o) return;
  const k = snap || calm ? 1 : 1 - Math.pow(.0009, dt); snap = false;
  for (const [B, t] of [[BO, tgt.o], [BF, tgt.f]]) for (const p of ['x', 'y', 's', 'a']) B[p] = lerp(B[p], t[p], k);
  if (FX.shake > .3) { c.translate(rand(-1, 1) * FX.shake, rand(-1, 1) * FX.shake); FX.shake *= Math.pow(.02, dt); }
  board(c, BO, 'own', now, dt); board(c, BF, 'foe', now, dt);
  if (aim && canShoot()) { c.globalAlpha = .16; c.fillStyle = '#ffc928'; const u = BF.s / 10; c.fillRect(BF.x + aim.c % 10 * u, BF.y, u, BF.s); c.fillRect(BF.x, BF.y + Math.floor(aim.c / 10) * u, BF.s, u); c.globalAlpha = 1; reticle(c, BF, aim.c, free(aim.c) ? 1 : .3); if (aim.touch) tag(c, aim.c); }
  FX.step(c, dt); stepShots(now, c, dt); stamp(c, now);
}
// Итог выстрела крупно прямо у клетки: его видно сразу, не читая строку сверху.
function stamp(c, now) {
  const t = hit && (now - hit.t) / 1000; if (!hit || t > 1.3 || anim) return;
  const p = at(hit.B, hit.cell), fs = Math.max(30, Math.min(54, hit.B.s * .105)), text = { m: 'МИМО', h: 'ПОПАЛ', s: 'УБИТ' }[hit.r], miss = hit.r === 'm';
  c.save(); c.font = `900 ${fs}px "Sofia Sans Extra Condensed","Arial Narrow",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  const w = c.measureText(text).width + fs * .7, h = fs * 1.12, up = hit.B.s / 10 * .7 + h / 2, y = p.y - up - h / 2 < hit.B.y ? p.y + up : p.y - up;
  const x = Math.min(hit.B.x + hit.B.s - w / 2, Math.max(hit.B.x + w / 2, p.x)), z = calm ? 1 : 1 + .45 * Math.pow(Math.max(0, 1 - t / .16), 2);
  c.globalAlpha = Math.max(0, Math.min(1, (1.3 - t) / .25)); c.translate(x, y); c.scale(z, z);
  c.fillStyle = miss ? '#f5f8f4' : '#dc3018'; c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, 7); c.fill();
  c.fillStyle = miss ? '#08303a' : '#fff'; c.fillText(text, 0, fs * .05); c.restore();
}
// На телефоне палец закрывает клетку, поэтому её название показываем над ней.
function tag(c, cell) {
  const p = at(BF, cell), y = Math.max(BF.y + 4, p.y - 74), x = Math.min(BF.x + BF.s - 34, Math.max(BF.x + 34, p.x));
  c.fillStyle = '#f5f8f4'; c.beginPath(); c.roundRect(x - 34, y - 22, 68, 42, 8); c.fill(); c.fillStyle = '#08303a'; c.font = '900 30px "Sofia Sans Extra Condensed","Arial Narrow",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(cellName(cell), x, y);
}

// ---------- управление ----------
let aim = null, drag = null;
const cellAt = (B, x, y) => { const k = B.s / 10, i = Math.floor((x - B.x) / k), j = Math.floor((y - B.y) / k); return i < 0 || j < 0 || i > 9 || j > 9 ? -1 : j * 10 + i; };
function bindPointer(cv) {
  cv.addEventListener('pointerdown', e => {
    Snd.wake(); if (!st || joining || e.button) return; const x = e.clientX, y = e.clientY;
    if (placing()) {
      const k = BO.s / 10, c = cellAt(BO, x, y); let i = st.priv.ships.findIndex(s => cellsOf(s).includes(c));
      if (i < 0) return; const s = { ...st.priv.ships[i] };
      drag = { i, s, from: { ...s }, gx: (x - BO.x) / k - s.x, gy: (y - BO.y) / k - s.y, sx: x, sy: y, moved: false, fx: s.x, fy: s.y, ok: true }; cv.setPointerCapture(e.pointerId); return;
    }
    if (!canShoot()) return; const c = cellAt(BF, x, y); if (c < 0) return;
    aim = { c, touch: e.pointerType !== 'mouse', down: true }; cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    if (!st || joining) return; const x = e.clientX, y = e.clientY;
    if (drag) {
      if (Math.hypot(x - drag.sx, y - drag.sy) > 7) drag.moved = true; if (!drag.moved) return;
      const k = BO.s / 10; drag.fx = (x - BO.x) / k - drag.gx; drag.fy = (y - BO.y) / k - drag.gy;
      drag.s.x = Math.round(drag.fx); drag.s.y = Math.round(drag.fy); drag.ok = fits(drag.s, st.priv.ships.filter((_, j) => j !== drag.i)); return;
    }
    if (placing()) { const c = cellAt(BO, x, y); cv.style.cursor = c >= 0 && st.priv.ships.some(s => cellsOf(s).includes(c)) ? 'grab' : ''; return; }
    const c = cellAt(BF, x, y), touch = e.pointerType !== 'mouse';
    if (aim?.down || !touch) aim = c < 0 ? (aim?.down ? { ...aim, c: aim.c, off: true } : null) : { c, touch, down: aim?.down };
    cv.style.cursor = c >= 0 && canShoot() ? (free(c) ? 'crosshair' : 'not-allowed') : '';
  });
  cv.addEventListener('pointerup', () => {
    if (drag) { drop(); return; }
    if (aim?.down) { const { c, off, touch } = aim; aim = touch ? null : { c, touch }; if (!off) shoot(c); }
  });
  cv.addEventListener('pointercancel', () => { drag = null; aim = null; });
  cv.addEventListener('keydown', e => {
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key]; if (!st || joining || placing()) return;
    if (d) { e.preventDefault(); const c = aim?.c ?? 44, x = c % 10; if (!(d === -1 && x === 0) && !(d === 1 && x === 9) && c + d >= 0 && c + d < 100) aim = { c: aim ? c + d : c }; }
    if ((e.key === 'Enter' || e.key === ' ') && aim) { e.preventDefault(); Snd.wake(); shoot(aim.c); }
  });
}
function near(s, rest) {
  let best = null, bd = 9;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const q = { ...s, x: s.x + dx, y: s.y + dy }, d = dx * dx + dy * dy; if (d < bd && fits(q, rest)) { best = q; bd = d; } }
  return best;
}
function drop() {
  const { i, from, s, moved } = drag, rest = st.priv.ships.filter((_, j) => j !== i); drag = null;
  let q = moved ? near(s, rest) : near({ ...from, h: from.h ? 0 : 1 }, rest);
  if (!moved && !q) { note('Здесь не развернуть: мешает соседний корабль'); return; }
  st.priv.ships[i] = q || from; Snd.tick(); persist();
}
let noteT; function note(t) { const s = $('status').querySelector('small'); if (!s) return; s.textContent = t; clearTimeout(noteT); noteT = setTimeout(paint, 2600); }

// ---------- экран ----------
let wasMine = false;
const foeName = () => st.peer?.name || (fam ? fam.roster[fam.open.id].name : 'Соперник');
const hits = side => view[side].m.filter(m => m === 2 || m === 3).length; // счёт партии: все подбитые клетки, и у раненых, и у убитых
function set(big, small = '', mine = false) {
  const el = $('status'); if (el.dataset.k === big + small) return; el.dataset.k = big + small; el.className = mine ? 'mine' : ''; el.replaceChildren();
  const b = document.createElement('b'), s = document.createElement('small'); b.textContent = big; s.textContent = small; el.append(b, s);
}
function paint() {
  if (!st) return; const d = st.doc, pl = placing(), done = !!R?.winner && idle() && !holding();
  if (done && (st.opp?.reveal || st.opp?.fleet)) view.foe.rest = (st.opp.reveal || st.opp.fleet).ships.filter(s => !view.foe.sunk.some(q => q.x === s.x && q.y === s.y));
  $('nMe').textContent = d.name || 'Вы'; $('nFoe').textContent = foeName(); $('cur').hidden = !R; $('cur').textContent = `${hits('foe')} : ${hits('own')}`; $('wins').textContent = `Партии ${d.score[me]} : ${d.score[foe]}`;
  $('dotMe').classList.toggle('on', linked()); $('dotFoe').classList.toggle('on', online());
  $('dotMe').title = linked() ? 'Связь есть' : 'Нет связи'; $('dotFoe').title = online() ? 'Соперник в игре' : 'Соперник не в игре';
  const show = (id, v) => { $(id).hidden = !v; };
  show('nameBox', pl && !fam); show('bRandom', pl); show('bReady', pl); show('bSay', !pl && !joining); show('bQuit', R && !R.winner); show('bResult', done); show('bSound', !pl); show('bLinks', true); if (fam) { const n = waiting(); $('bLinks').textContent = n ? `Игроки (${n})` : 'Игроки'; $('bLinks').classList.toggle('go', n > 0); }
  $('bSound').textContent = Snd.on ? 'Звук: да' : 'Звук: нет';
  const off = linked() ? '' : 'Нет связи, подключаемся…';
  if (joining) set('Подключаемся', off || 'Ищем вашу партию');
  else if (pl) set('Расставьте корабли', off || (st.peer?.g > d.g || st.peer?.g === d.g && st.peer.commit ? `${foeName()}: корабли уже расставлены, ждём вас` : 'Тяните, чтобы передвинуть. Нажмите, чтобы повернуть'));
  else if (!R) set(st.peer ? `Ждём: ${foeName()}` : 'Ждём соперника', off || (online() ? 'Соперник расставляет корабли' : st.peer ? 'Соперник сейчас не в игре' : st.foeLink ? 'Отправьте ему ссылку: кнопка «Ссылки»' : fam ? 'Корабли соперника ещё не расставлены' : 'Соперник ещё не открыл игру'));
  else if (done) set(R.winner === me ? 'Победа' : 'Поражение', st.peer?.g > d.g ? `${foeName()} хочет ещё партию` : '');
  else if (hit && !anim && holding()) set(...(hit.by === me ? { m: ['Мимо'], h: ['Попал!', R.winner ? '' : 'Стреляйте ещё'], s: ['Убит!', R.winner ? '' : 'Корабль на дне. Стреляйте ещё'] } : { m: ['Мимо', `${foeName()} не попадает`], h: ['В вас попали'], s: ['Ваш корабль убит'] })[hit.r]);
  else if (idle()) {
    if (R.turn === me && R.pending === null) set('Ваш ход', off || (R.events.length ? last() : 'Вы стреляете первым. Выберите клетку на поле соперника'), true);
    else if (R.turn === me) set('Снаряд в пути', off || (online() ? '' : `${foeName()} не в игре. Результат придёт, когда вернётся`));
    else set(`Ходит ${foeName()}`, off || (online() ? last() : 'Соперник сейчас не в игре. Партия сохранена'));
  } else if (anim) set(anim.by === me ? `Огонь по ${cellName(anim.cell)}` : `${foeName()} стреляет: ${cellName(anim.cell)}`, off || (anim.by === me && !online() && performance.now() - anim.t0 > 3000 ? 'Соперник не в игре. Результат придёт, когда он вернётся' : ''));
  const mine = !!canShoot(); document.title = mine ? '● Ваш ход — Морской бой' : 'Морской бой';
  if (mine && !wasMine) Snd.turn(); wasMine = mine;
  if (done && !overShown) { overShown = true; Snd.end(R.winner === me); setTimeout(result, 900); }
}
function last() { const e = R.events[R.events.length - 1]; return e ? `${e.by === me ? 'Вы' : foeName()}: ${cellName(e.cell)}, ${{ m: 'мимо', h: 'попадание', s: 'корабль убит' }[e.r]}` : ''; }
async function result() {
  if (!R?.winner) return; const win = R.winner === me, n = r => R.events.filter(e => e.by === r), acc = r => { const l = n(r); return l.length ? Math.round(l.filter(e => e.r !== 'm').length / l.length * 100) + ' %' : '—'; };
  $('oTitle').textContent = win ? 'Победа' : 'Поражение';
  $('oText').textContent = R.quit ? (win ? `${foeName()} сдаётся.` : 'Вы сдались.') : win ? `Флот соперника на дне. ${foeName()} проигрывает.` : `${foeName()} топит последний корабль.`;
  $('oNums').replaceChildren(...[st.doc.name || 'Вы', '', foeName(), n(me).length, 'выстрелы', n(foe).length, hits('foe'), 'подбито клеток', hits('own'), acc(me), 'точность', acc(foe), st.doc.score[me], 'победы', st.doc.score[foe]].map(t => { const s = document.createElement('span'); s.textContent = t; return s; }));
  $('over').hidden = false; checkHonest();
}
async function checkHonest() {
  const el = $('oHonest'), g = st.doc.g;
  if (!st.opp?.reveal && !st.opp?.fleet) { el.textContent = 'Расстановка соперника ещё не пришла.'; setTimeout(() => { if (!$('over').hidden && st.doc.g === g) checkHonest(); }, 1500); return; }
  el.textContent = await honest({ ...st.opp, reveal: st.opp.reveal || st.opp.fleet }, st.doc.shots) ? 'Расстановка соперника проверена: корабли во время боя не двигались.' : 'Внимание: расстановка соперника не сходится с его ответами.';
}
const sayT = {};
function bubble(id, t) { const el = $(id); el.textContent = t; el.classList.add('on'); clearTimeout(sayT[id]); sayT[id] = setTimeout(() => el.classList.remove('on'), 3800); }

// ---------- кнопки ----------
function wire() {
  $('name').value = st.doc.name || load('sb.name') || '';
  $('name').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('bRandom').onclick = () => { Snd.wake(); st.priv.ships = randomFleet(); Snd.tick(); persist(); };
  $('bReady').onclick = async () => {
    Snd.wake(); if (!placing() || $('bReady').disabled || !validFleet(st.priv.ships)) return; $('bReady').disabled = true;
    try {
      drag = null; const name = fam ? fam.roster[fam.who].name : $('name').value.trim() || (me === 'a' ? 'Игрок 1' : 'Игрок 2'); if (!fam) save('sb.name', $('name').value.trim());
      st.priv.ships = st.priv.ships.map(({ n, x, y, h }) => ({ n, h: h ? 1 : 0, x, y })); st.priv.salt = rnd(24);
      const commit = hex(await sha(JSON.stringify(st.priv.ships) + st.priv.salt)), vault = await pack(st.priv);
      if (st.doc.commit) return; Object.assign(st.doc, { name, commit, vault, fleet: { ships: st.priv.ships, salt: st.priv.salt } }); bump(); tick();
    } finally { $('bReady').disabled = false; }
  };
  $('bSound').onclick = () => { Snd.on = !Snd.on; localStorage.setItem('sb.sound', Snd.on ? '1' : '0'); Snd.wake(); paint(); if (Snd.on) Snd.tick(); };
  $('bSay').onclick = () => { $('talk').hidden = false; };
  $('phr').replaceChildren(...['Удачи!', 'Ну ходи уже', 'Сейчас потоплю', 'Повезло тебе', 'Я сейчас вернусь', 'Хорошая игра'].map(t => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { $('talk').hidden = true; st.doc.say = { id: Date.now(), t }; bump(); bubble('sayMe', t); }; return b; }));
  $('bLinks').onclick = fam ? leaveGame : openLinks; $('linksOk').onclick = () => { $('links').hidden = true; };
  $('bQuit').onclick = () => { $('sure').hidden = false; }; $('quitNo').onclick = () => { $('sure').hidden = true; };
  $('quitYes').onclick = () => { $('sure').hidden = true; if (R && !R.winner) { anim = null; st.doc.quit = true; bump(); tick(); } };
  $('bResult').onclick = result; $('bLook').onclick = () => { $('over').hidden = true; };
  $('bAgain').onclick = async () => {
    if (!R?.winner) return; const vault = await pack({}); if (!R?.winner) return; $('over').hidden = true; Snd.wake(); const d = st.doc, { g, commit, shots, ans, reveal, quit } = d;
    Object.assign(d, { prev: { g, commit, shots, ans, reveal, quit }, g: g + 1, commit: null, shots: [], ans: [], fleet: null, reveal: null, quit: false, vault });
    st.priv = { ships: randomFleet() }; st.opp = st.peer?.g === d.g ? st.peer : null; overShown = false; parts.length = 0; bump(); tick();
  };
}
function wireSheets() {
  for (const id of ['talk', 'sure', 'links', 'invite']) $(id).addEventListener('click', e => { if (e.target === $(id)) $(id).hidden = true; });
  addEventListener('keydown', e => { if (e.key === 'Escape') ['talk', 'sure', 'links', 'invite', 'over'].forEach(i => { $(i).hidden = true; }); });
  $('inviteOk').onclick = () => { $('invite').hidden = true; };
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { const i = $(b.dataset.copy); try { await navigator.clipboard.writeText(i.value); } catch { i.select(); document.execCommand('copy'); } const t = b.textContent; b.textContent = 'Скопировано'; setTimeout(() => { b.textContent = t; }, 1600); });
  $('shareFoe').hidden = !navigator.share;
  $('shareFoe').onclick = () => navigator.share({ title: 'Морской бой', text: 'Сыграем в морской бой? Твоя ссылка:', url: $('uFoe').value }).catch(() => {});
}
function openLinks() {
  $('uMe').value = base + location.hash; $('boxFoe').hidden = !st.foeLink; if (st.foeLink) $('uFoe').value = base + st.foeLink;
  $('linksOk').textContent = placing() ? 'Расставить корабли' : 'Вернуться к игре'; $('links').hidden = false;
}

// ---------- запуск ----------
async function start() {
  Sea.init($('sea')); resize(); addEventListener('resize', resize); bindPointer($('fx')); wireSheets(); requestAnimationFrame(frame);
  if (F) return lobby();
  if (M) return play();
  const lastRoom = load('sb.last'), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (lastRoom && standalone && !location.hash) { location.hash = lastRoom; return; }
  $('home').hidden = false; $('bBack').hidden = !lastRoom; $('bNew').classList.toggle('go', !lastRoom);
  $('bBack').onclick = () => { location.hash = lastRoom; }; $('bNew').onclick = () => { location.hash = '#f' + rnd(30); };
}
async function play() {
  me = M[1]; foe = other(me); K = await makeKey(M[3]); S = await makeKey(M[4]);
  const saved = load('sb.' + M[2] + me); joining = !saved; st = saved || { doc: freshDoc(), priv: { ships: randomFleet() }, peer: null, opp: null };
  save('sb.last', location.hash); $('ui').hidden = false; snap = true; wire();
  const topics = ['a', 'b'].flatMap(r => [topic(r, 'd'), topic(r, 'p')]);
  let settle = null;
  const state = () => {
    if (linked()) { presence(); if (st.doc.v) publish(); if (joining && !settle) settle = setTimeout(() => { if (joining) { joining = false; persist(); tick(); } }, 3500); } // ждём, не найдётся ли партия, начатая на другом устройстве
    paint();
  };
  tick();
  if (fam) { // соединения уже открыты списком игроков, и последние ходы он уже получил
    const { raw } = fam.open; if (joining && fam.settled && !raw[me]) joining = false;
    links.forEach(l => { l.onMsg = (t, x) => { famMsg(t, x); onMsg(t, x); }; l.onState = () => { famState(); state(); }; l.sub(topics); });
    for (const r of [me, foe]) if (raw[r]) onMsg(topic(r, 'd'), raw[r]);
    state();
  } else links = BROKERS.map(u => new Mqtt(u, topics, onMsg, state));
  setInterval(() => { if (!document.hidden) presence(); paint(); }, 8000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) presence(0); else { snap = true; const dead = links.filter(l => !l.ws || l.ws.readyState !== 1); dead.forEach(l => l.kick()); if (Date.now() - lastPres > 30000) links.filter(l => !dead.includes(l)).forEach(l => l.kick()); presence(); } });
  addEventListener('pagehide', () => { presence(0); }); addEventListener('online', () => links.forEach(l => l.kick()));
}
start();
