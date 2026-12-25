// Правила: поле 10×10, корабли 4-3-3-2-2-2-1-1-1-1, касаться нельзя даже углами, попал — стреляешь ещё.
const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
const LETTERS = 'АБВГДЕЖЗИК';
const cellName = c => LETTERS[c % 10] + (Math.floor(c / 10) + 1);
const cellsOf = s => Array.from({ length: s.n }, (_, i) => (s.y + (s.h ? 0 : i)) * 10 + s.x + (s.h ? i : 0));
const around = cells => {
  const out = new Set();
  for (const c of cells) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = c % 10 + dx, y = Math.floor(c / 10) + dy;
    if (x >= 0 && y >= 0 && x < 10 && y < 10 && !cells.includes(y * 10 + x)) out.add(y * 10 + x);
  }
  return [...out];
};
const inside = s => s.x >= 0 && s.y >= 0 && s.x + (s.h ? s.n : 1) <= 10 && s.y + (s.h ? 1 : s.n) <= 10;
function fits(s, others) {
  if (!inside(s)) return false;
  const mine = cellsOf(s), zone = new Set([...mine, ...around(mine)]);
  return others.every(o => cellsOf(o).every(c => !zone.has(c)));
}
const validFleet = ships => Array.isArray(ships) && ships.length === 10 &&
  ships.every(s => s && [s.x, s.y, s.n].every(Number.isInteger)) &&
  ships.map(s => s.n).sort((a, b) => b - a).join() === FLEET.join() &&
  ships.every((s, i) => fits(s, ships.filter((_, j) => j !== i)));
function randomFleet() {
  for (;;) {
    const out = [];
    for (const n of FLEET) for (let k = 0; k < 300; k++) {
      const s = { n, h: Math.random() < .5 ? 1 : 0, x: Math.floor(Math.random() * 10), y: Math.floor(Math.random() * 10) };
      if (fits(s, out)) { out.push(s); break; }
    }
    if (out.length === 10) return out;
  }
}
const shipFrom = cells => {
  const a = [...cells].sort((p, q) => p - q);
  return { n: a.length, x: a[0] % 10, y: Math.floor(a[0] / 10), h: a.length === 1 || a[1] - a[0] === 1 ? 1 : 0 };
};
// Ответ на выстрел: m — мимо, h — ранен, s — убит (тогда c — все палубы корабля).
function answer(ships, before, cell) {
  const s = ships.find(s => cellsOf(s).includes(cell));
  if (!s) return { r: 'm' };
  const cs = cellsOf(s);
  return cs.every(c => c === cell || before.includes(c)) ? { r: 's', c: cs } : { r: 'h' };
}
// Расстановка соперника известна игре заранее, поэтому итог своего выстрела считаем сразу, не дожидаясь ответа его устройства.
function fill(opp, shots) {
  if (!opp.fleet) return opp;
  const ans = [...opp.ans];
  while (ans.length < shots.length) ans.push(answer(opp.fleet.ships, shots.slice(0, ans.length), shots[ans.length]));
  return { ...opp, ans };
}
// Весь ход партии выводится из двух документов, поэтому у обоих игроков он всегда одинаков.
function replay(A, B) {
  const doc = { a: A, b: B }, i = { a: 0, b: 0 }, hits = { a: 0, b: 0 }, tried = { a: new Set(), b: new Set() }, events = [];
  let turn = (parseInt(A.commit.slice(0, 2), 16) ^ parseInt(B.commit.slice(0, 2), 16)) & 1 ? 'b' : 'a';
  const first = turn; let pending = null, winner = null;
  for (;;) {
    const foe = turn === 'a' ? 'b' : 'a', cell = doc[turn].shots[i[turn]];
    if (cell === undefined || tried[turn].has(cell)) break;
    const an = doc[foe].ans[i[turn]];
    if (!an) { pending = cell; break; }
    tried[turn].add(cell);
    if (an.r === 's') around(an.c).forEach(c => tried[turn].add(c));
    events.push({ by: turn, cell, r: an.r, c: an.c }); i[turn]++;
    if (an.r === 'm') { turn = foe; continue; }
    if (++hits[turn] === 20) { winner = turn; break; }
  }
  if (!winner && (A.quit || B.quit)) { winner = A.quit ? 'b' : 'a'; pending = null; }
  return { turn, pending, winner, events, tried, first, quit: !!(A.quit || B.quit) && hits.a < 20 && hits.b < 20 };
}
// После партии: совпадает ли раскрытая расстановка с отпечатком, данным до первого выстрела, и с ответами.
async function honest(d, foeShots) {
  if (!d.reveal || !validFleet(d.reveal.ships)) return false;
  if (hex(await sha(JSON.stringify(d.reveal.ships) + d.reveal.salt)) !== d.commit) return false;
  const seen = [];
  return d.ans.every((an, k) => { const t = answer(d.reveal.ships, seen, foeShots[k]); seen.push(foeShots[k]); return t.r === an.r; });
}
// Чужие данные приводим к ожидаемому виду, прежде чем ими пользоваться.
function clean(d) {
  const cell = c => Number.isInteger(c) && c >= 0 && c < 100, int = x => Number.isInteger(x) && x >= 0 ? x : 0;
  if (!d || typeof d !== 'object') return null;
  const ans = a => a && (a.r === 'm' || a.r === 'h' ? { r: a.r } : a.r === 's' && Array.isArray(a.c) && a.c.length && a.c.length < 5 && a.c.every(cell) ? { r: 's', c: a.c } : null);
  const fleet = f => f && validFleet(f.ships) ? { ships: f.ships.map(({ n, x, y, h }) => ({ n, h: h ? 1 : 0, x, y })), salt: String(f.salt) } : null;
  const game = o => ({
    g: int(o.g), commit: /^[0-9a-f]{64}$/.test(o.commit) ? o.commit : null, quit: !!o.quit,
    shots: (Array.isArray(o.shots) ? o.shots : []).filter(cell).slice(0, 100),
    ans: (Array.isArray(o.ans) ? o.ans : []).map(ans).filter(Boolean).slice(0, 100),
    fleet: fleet(o.fleet), reveal: fleet(o.reveal)
  });
  return { ...game(d), v: int(d.v), ts: int(d.ts), dev: String(d.dev), name: String(d.name || '').slice(0, 18), scored: int(d.scored),
    score: { a: int(d.score?.a), b: int(d.score?.b) }, say: d.say ? { id: int(d.say.id), t: String(d.say.t).slice(0, 40) } : null,
    vault: typeof d.vault === 'string' ? d.vault : null, prev: d.prev ? game(d.prev) : null };
}
