// Связь двух игроков без своего сервера: зашифрованные сообщения через несколько публичных MQTT-серверов сразу.
// Каждый игрок публикует свой «документ» целиком, поэтому потерянное или повторное сообщение ничего не ломает.
const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://mqtt.nextservices.dk:443/mqtt' // порт 443: на случай сетей, где остальные порты закрыты
];
const te = new TextEncoder(), td = new TextDecoder();

class Mqtt {
  constructor(url, topics, onMsg, onState) {
    Object.assign(this, { url, topics: [...topics], onMsg, onState, up: false, wait: 1500, dead: false });
    this.open();
  }
  open() {
    if (this.dead) return;
    clearTimeout(this.re);
    this.buf = new Uint8Array(0);
    let ws;
    try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch { return this.retry(); }
    ws.binaryType = 'arraybuffer';
    const limit = setTimeout(() => { if (!this.up) ws.close(); }, 9000);
    ws.onopen = () => {
      const id = 'sb' + Math.random().toString(36).slice(2, 14);
      this.send(0x10, [...this.str('MQTT'), 4, 2, 0, 50, ...this.str(id)]);
    };
    ws.onmessage = e => { if (this.ws === ws) this.feed(new Uint8Array(e.data)); };
    ws.onclose = () => { clearTimeout(limit); if (this.ws === ws) this.retry(); };
  }
  sub(topics) {
    const add = topics.filter(t => !this.topics.includes(t)); this.topics.push(...add);
    if (this.up && add.length) this.send(0x82, [0, 1, ...add.flatMap(t => [...this.str(t), 0])]);
  }
  retry() {
    clearInterval(this.ping);
    if (this.up) { this.up = false; this.onState(); }
    clearTimeout(this.re);
    this.re = setTimeout(() => this.open(), this.wait);
    this.wait = Math.min(this.wait * 1.7, 20000);
  }
  // Телефон вернулся из фона: сокет мог умереть молча, поэтому открываем новый сразу.
  kick() {
    const old = this.ws; this.ws = null; this.up = false; this.wait = 1500;
    clearInterval(this.ping);
    try { old && old.close(); } catch {}
    this.open();
  }
  str(s) { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  send(head, body) {
    if (!this.ws || this.ws.readyState !== 1) return;
    const len = []; let n = body.length;
    do { let d = n % 128; n = n >> 7; if (n) d |= 128; len.push(d); } while (n);
    this.ws.send(new Uint8Array([head, ...len, ...body]));
  }
  feed(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf); b.set(chunk, this.buf.length);
    let p = 0;
    while (p < b.length) {
      let i = p + 1, mul = 1, len = 0, d;
      do { if (i >= b.length) { this.buf = b.slice(p); return; } d = b[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128);
      if (i + len > b.length) break;
      this.packet(b[p], b.subarray(i, i + len));
      p = i + len;
    }
    this.buf = b.slice(p);
  }
  packet(head, b) {
    const type = head >> 4;
    if (type === 2) {
      if (b[1] !== 0) return this.ws.close();
      this.send(0x82, [0, 1, ...this.topics.flatMap(t => [...this.str(t), 0])]);
    } else if (type === 9) {
      this.up = true; this.wait = 1500;
      clearInterval(this.ping);
      this.ping = setInterval(() => this.send(0xc0, []), 25000);
      this.onState();
    } else if (type === 3) {
      const n = b[0] << 8 | b[1];
      this.onMsg(td.decode(b.subarray(2, 2 + n)), td.decode(b.subarray(2 + n + ((head & 6) ? 2 : 0))));
    }
  }
  pub(topic, text, retain) { if (this.up) this.send(retain ? 0x31 : 0x30, [...this.str(topic), ...te.encode(text)]); }
}

const b64 = u => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s)));
const hex = u => [...u].map(x => x.toString(16).padStart(2, '0')).join('');
const makeKey = async s => crypto.subtle.importKey('raw', await sha(s), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function seal(key, obj, tag) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(tag) }, key, te.encode(JSON.stringify(obj))));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return b64(out);
}
async function unseal(key, text, tag) {
  try {
    const u = unb64(text);
    return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: te.encode(tag) }, key, u.subarray(12))));
  } catch { return null; }
}
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const rnd = n => { let s = ''; while (s.length < n) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 224) s += ABC[b % 56]; } return s; };
