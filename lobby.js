// Одна ссылка на всех: #f + комната(10) + общий ключ(20). Игрок выбирает своё имя, затем соперника из списка.
// Адреса и ключи партий выводятся из общего ключа и имён, поэтому отдельные ссылки не нужны.
const F = /^#f([A-Za-z0-9]{10})([A-Za-z0-9]{20})$/.exec(location.hash);
let fam = null;
const derive = async (s, n) => [...await sha(s)].slice(0, n).map(b => ABC[b % 56]).join('');
const tidy = s => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 18);
const playerId = name => derive(F[2] + '|player|' + tidy(name).toLowerCase().replace(/ё/g, 'е'), 8);
const famTopic = (kind, id) => `seabattle/${F[1]}/${kind}/${id}`;
const newer = (x, y) => !x ? y : !y ? x : y.v > x.v || (y.v === x.v && y.ts > x.ts) ? y : x;
const awake = id => Date.now() - (fam.seen[id] || 0) < 21000;
const keepFam = () => save(fam.store, { who: fam.who, roster: fam.roster });
const players = () => Object.values(fam.roster).filter(p => !p.gone);

async function lobby() {
  const store = 'sb.fam.' + F[1], old = load(store) || {};
  fam = { store, who: old.who || null, roster: old.roster || {}, key: await makeKey(F[2]), seen: {}, got: {}, pairs: {}, settled: false, edit: false };
  save('sb.last', location.hash);
  $('whoOk').onclick = async () => { const n = tidy($('whoName').value); if (n) enter(await playerId(n), n); else $('whoName').focus(); };
  $('whoName').addEventListener('keydown', e => { if (e.key === 'Enter') $('whoOk').click(); });
  $('bWho').onclick = async () => { await beat(0); fam.who = null; keepFam(); setTimeout(() => location.reload(), 100); };
  $('bEdit').onclick = () => { fam.edit = !fam.edit; drawLobby(); };
  $('bInvite').onclick = () => { $('uAll').value = base + location.hash; $('invite').hidden = false; };
  $('shareAll').hidden = !navigator.share;
  $('shareAll').onclick = () => navigator.share({ title: 'Морской бой', text: 'Сыграем в морской бой? Открой и выбери своё имя:', url: base + location.hash }).catch(() => {});
  links = BROKERS.map(u => new Mqtt(u, [famTopic('r', '+'), famTopic('o', '+')], famMsg, famState));
  await syncPairs(); drawLobby();
  setInterval(() => { if (!document.hidden) beat(); st ? paint() : drawLobby(); }, 8000);
  document.addEventListener('visibilitychange', () => { beat(document.hidden ? 0 : 1); if (!document.hidden && !st) links.forEach(l => l.kick()); });
  addEventListener('pagehide', () => beat(0));
}
async function enter(id, name) {
  fam.who = id; fam.pairs = {}; await putPlayer({ id, name, ts: Date.now() }); await syncPairs(); beat(); drawLobby();
}
async function putPlayer(p) { fam.roster[p.id] = p; keepFam(); sendAll(famTopic('r', p.id), await seal(fam.key, p, p.id + 'r'), true); }
async function beat(on = 1) { if (fam.who) sendAll(famTopic('o', fam.who), await seal(fam.key, { on }, fam.who + 'o'), false); }
async function syncPairs() {
  for (const p of players()) {
    const x = fam.who; if (!x || p.id === x || fam.pairs[p.id]) continue;
    const [a, b] = [x, p.id].sort(), s = `${F[2]}|${a}|${b}|`, q = { id: p.id, me: x === a ? 'a' : 'b', room: await derive(s + 'room', 10), key: await derive(s + 'key', 20), secret: await derive(s + x, 16), docs: {}, raw: {} };
    q.K = await makeKey(q.key); if (fam.who !== x) return; if (fam.pairs[p.id]) continue;
    fam.pairs[p.id] = q; links.forEach(l => l.sub(['a', 'b'].map(r => `seabattle/${q.room}/${r}/d`)));
  }
}
let famBox = Promise.resolve();
function famMsg(t, text) { famBox = famBox.then(() => famReceive(t, text)).catch(console.error); }
async function famReceive(t, text) {
  const [, room, k1, k2] = t.split('/'); if (!text) return;
  if (room === F[1]) {
    const p = await unseal(fam.key, text, k2 + k1); if (!p) return;
    if (k1 === 'o') fam.seen[k2] = p.on ? Date.now() : 0;
    else if (k1 === 'r') {
      const name = tidy(p.name), ts = Number(p.ts) || 0; if (!name || await playerId(name) !== k2) return;
      fam.got[k2] = ts; if (ts <= (fam.roster[k2]?.ts || 0)) return;
      fam.roster[k2] = { id: k2, name, ts, ...(p.gone ? { gone: true } : {}) }; keepFam(); await syncPairs();
    }
  } else {
    const q = Object.values(fam.pairs).find(q => q.room === room); if (!q || k2 !== 'd') return;
    const d = clean(await unseal(q.K, text, k1)); if (!d || newer(q.docs[k1], d) !== d) return;
    q.docs[k1] = d; q.raw[k1] = text;
  }
  st ? paint() : drawLobby();
}
let famTimer;
function famState() {
  if (linked()) { beat(); clearTimeout(famTimer); famTimer = setTimeout(heal, 2500); }
  if (!st) drawLobby();
}
// Публичный сервер мог забыть сохранённое: возвращаем туда список игроков и свои ходы, которые новее.
async function heal() {
  fam.settled = true; const mine = fam.roster[fam.who];
  if (mine?.gone) await putPlayer({ id: mine.id, name: mine.name, ts: Date.now() });
  for (const p of Object.values(fam.roster)) if ((fam.got[p.id] || 0) < p.ts) await putPlayer(p);
  if (!st) for (const q of Object.values(fam.pairs)) { const d = load('sb.' + q.room + q.me)?.doc; if (d?.v && d.v > (q.docs[q.me]?.v || 0)) sendAll(`seabattle/${q.room}/${q.me}/d`, await seal(q.K, d, q.me), true); }
  if (!st) drawLobby();
}
// Что происходит в партии с этим игроком: подпись, счёт и ждут ли меня.
function pairState(q) {
  const s = load('sb.' + q.room + q.me), him = other(q.me), d = newer(s?.doc, q.docs[q.me]), e = newer(s?.peer, q.docs[him]);
  const wins = [d, e].filter(Boolean).map(x => x.score).sort((x, y) => y.a + y.b - x.a - x.b)[0] || { a: 0, b: 0 }, out = (text, hot = false) => ({ text, hot, score: `${wins[q.me]} : ${wins[him]}` });
  if (!d?.commit) return e?.commit && e.g >= (d?.g || 1) ? out('Зовёт играть', true) : out(d?.v || e ? 'Расставьте корабли' : 'Начать партию');
  const o = e?.g === d.g ? e : e?.g > d.g && e.prev?.g === d.g ? { ...e, ...e.prev } : null;
  if (!o?.commit) return out('Ждём расстановку соперника');
  const A = fill(d, o.shots), B = fill(o, d.shots), R = replay(q.me === 'a' ? A : B, q.me === 'a' ? B : A);
  if (R.winner) return e.g > d.g ? out('Хочет ещё партию', true) : out(R.winner === q.me ? 'Вы победили' : 'Вы проиграли');
  return R.turn === q.me ? out('Ваш ход', true) : out('Ход соперника');
}
const waiting = () => Object.values(fam.pairs).filter(q => q !== fam.open && !fam.roster[q.id]?.gone && pairState(q).hot).length;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
function drawLobby() {
  if (st || !fam) return;
  const inside = !!fam.who; $('who').hidden = inside; $('lobby').hidden = !inside;
  const net = linked() ? '' : 'Нет связи, подключаемся…';
  if (!inside) {
    const list = players().sort((x, y) => x.name.localeCompare(y.name));
    $('whoList').replaceChildren(...list.map(p => { const b = el('button', '', p.name); b.onclick = () => enter(p.id, p.name); return b; }));
    $('whoHint').textContent = list.length ? 'Нажмите на своё имя. Если его нет, впишите.' : fam.settled ? 'Впишите своё имя.' : net || 'Впишите своё имя. Ищем других игроков…'; return;
  }
  $('myName').textContent = fam.roster[fam.who].name;
  const rows = Object.values(fam.pairs).filter(q => fam.roster[q.id] && !fam.roster[q.id].gone).map(q => ({ q, name: fam.roster[q.id].name, on: awake(q.id), s: pairState(q) })).sort((x, y) => y.s.hot - x.s.hot || y.on - x.on || x.name.localeCompare(y.name));
  $('list').replaceChildren(...rows.map(({ q, name, on, s }) => {
    const li = el('li'), b = el('button', 'player'), t = el('span', 'nm'), dot = el('i', 'dot' + (on ? ' on' : ''));
    t.append(el('b', '', name), el('small', s.hot ? 'hot' : '', s.text)); dot.title = on ? 'В игре' : 'Не в игре';
    b.append(dot, t, el('span', 'sc', s.score)); b.onclick = () => openGame(q); li.append(b);
    if (fam.edit) { const x = el('button', 'x', 'Убрать'); x.onclick = async () => { await putPlayer({ ...fam.roster[q.id], ts: Date.now(), gone: true }); drawLobby(); }; li.append(x); }
    return li;
  }));
  $('lobbyHint').textContent = net || (rows.length ? 'С кем играем?' : 'Пока вы один в списке. Отправьте ссылку, и игроки появятся здесь.');
  $('bEdit').hidden = !rows.length; $('bEdit').textContent = fam.edit ? 'Готово' : 'Изменить список'; $('bInvite').classList.toggle('go', !rows.length);
}
function openGame(q) { fam.open = q; M = ['', q.me, q.room, q.key, q.secret]; $('lobby').hidden = true; play(); }
async function leaveGame() { $('bLinks').disabled = true; await outbox; await presence(0); setTimeout(() => location.reload(), 150); }
