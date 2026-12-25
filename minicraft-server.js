#!/usr/bin/env node
// Minicraft server: unique usernames + live multiplayer rooms. No packages needed (Node.js 16 or newer).
//   node minicraft-server.js          then open http://localhost:3000
// Put this file next to your minicraft*.html file; the server also serves the newest one at "/".
// Env: PORT (default 3000), DATA_DIR (where names.json and rooms.json are kept), MAX_PLAYERS (players per room, default 1000), MAX_PER_IP (connections from one address, default 1000).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = +process.env.PORT || 3000, MAXP = +process.env.MAX_PLAYERS || 1000, MAXIP = +process.env.MAX_PER_IP || 1000;
const DIR = process.env.DATA_DIR || __dirname;
const NAMES = process.env.NAMES_FILE || path.join(DIR, 'names.json'), ROOMS = process.env.ROOMS_FILE || path.join(DIR, 'rooms.json');
const MAXEDITS = 600000;
const RESERVED = ['admin', 'administrator', 'moderator', 'mod', 'server', 'system', 'minecraft', 'notch', 'herobrine', 'steve'];
let db = {}, rooms = {};
try { db = JSON.parse(fs.readFileSync(NAMES, 'utf8')); } catch (e) { db = {}; }
const live = new Map();
const RELAY = new Set(['m', 'mr', 'mp', 'mk', 'mg', 'mq', 'd1', 'dr', 'ex', 'ar', 'pp', 'ppr', 'sp', 'ak', 'pk', 'wx', 'zz', 'dawn']), STATE = ['CONT', 'SIGNS', 'BREW', 'CRFTG', 'JUKE'];
try {
  const r = JSON.parse(fs.readFileSync(ROOMS, 'utf8'));
  for (const k in r) { const o = r[k]; live.set(k, { code: k, seed: o.seed, mode: o.mode, diff: o.diff, pvp: !!o.pvp, pw: o.pw || '', tm: o.tm || .02, dayN: o.dayN || 1, ed: new Map((o.ed || []).map(e => [e[0] + ',' + e[1] + ',' + e[2] + ',' + e[3], e])), st: o.st || {}, pl: new Map(), dcl: new Map(), locks: new Map(), dirty: false }); }
} catch (e) {}
const ckey = (d, x, z) => d + '|' + (x >> 4) + ',' + (z >> 4);
function idxAdd(room, rec) { const k = ckey(rec[0], rec[1], rec[3]); let m = room.byc.get(k); if (!m) { m = new Map(); room.byc.set(k, m); } m.set(rec[1] + ',' + rec[2] + ',' + rec[3], rec); }
function idxBuild(room) { room.byc = new Map(); for (const r of room.ed.values()) idxAdd(room, r); }
for (const r of live.values()) idxBuild(r);
const atomic = (f, s) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, s); fs.renameSync(tmp, f); };
const saveNames = () => atomic(NAMES, JSON.stringify(db));
function saveRooms() {
  const o = {}; let any = false;
  for (const [k, r] of live) { if (r.dirty) any = true; o[k] = { seed: r.seed, mode: r.mode, diff: r.diff, pvp: r.pvp, pw: r.pw, tm: r.tm, dayN: r.dayN, st: r.st, ed: [...r.ed.values()] }; }
  if (!any) return;
  for (const r of live.values()) r.dirty = false;
  try { atomic(ROOMS, JSON.stringify(o)); } catch (e) { console.error('rooms save failed', e.message); }
}
setInterval(saveRooms, 15000);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { for (const r of live.values()) r.dirty = true; saveRooms(); process.exit(0); });
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
const okPw = pw => typeof pw === 'string' && pw.length >= 6 && pw.length <= 64;
function setPw(rec, pw) { const s = crypto.randomBytes(16).toString('hex'); rec.pw = { s, h: hashPw(pw, s) }; }
const recoverTries = new Map();
const keyOf = n => String(n).toLowerCase().replace(/[\s_\-]+/g, '');
function problem(n) {
  if (typeof n !== 'string') return 'Missing name.';
  n = n.trim().replace(/\s+/g, ' ');
  if (n.length < 3 || n.length > 16) return 'Usernames must be 3 to 16 characters.';
  if (!/^[A-Za-z0-9 _\-]+$/.test(n)) return 'Use only letters, numbers, spaces, _ and -.';
  if (keyOf(n).length < 3) return 'That name is too short once spaces and symbols are removed.';
  if (RESERVED.includes(keyOf(n))) return 'That name is reserved.';
  return '';
}
const hits = new Map();
function limited(ip) { const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000); a.push(now); hits.set(ip, a); return a.length > 60; }
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(JSON.stringify(obj));
}
function api(req, res, body) {
  const u = req.url.split('?')[0];
  if (u === '/api/ping') { let pn = 0; for (const r of live.values()) pn += r.pl.size; return send(res, 200, { app: 'minicraft-names', mp: 1, names: Object.keys(db).length, players: pn, rooms: live.size }); }
  let b = {};
  try { b = body ? JSON.parse(body) : {}; } catch (e) { return send(res, 400, { error: 'Bad request.' }); }
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
  if (u === '/api/check') { const p = problem(name); if (p) return send(res, 200, { free: false, error: p }); return send(res, 200, { free: !db[keyOf(name)] }); }
  if (u === '/api/claim') {
    const p = problem(name); if (p) return send(res, 400, { error: p });
    if (b.pw && !okPw(b.pw)) return send(res, 400, { error: 'The recovery password must be 6 to 64 characters.' });
    const k = keyOf(name), tok = typeof b.token === 'string' ? b.token : '', rec = db[k];
    if (rec) { if (tok && sha(tok) === rec.h) { rec.name = name; if (okPw(b.pw)) setPw(rec, b.pw); saveNames(); return send(res, 200, { ok: true, name }); } return send(res, 409, { error: 'That username is already taken.' }); }
    let h = null, newTok = null; const old = typeof b.old === 'string' ? keyOf(b.old) : '';
    let carry = null;
    if (old && tok && db[old] && db[old].h === sha(tok)) { h = db[old].h; carry = db[old].pw || null; delete db[old]; } else { newTok = crypto.randomBytes(24).toString('hex'); h = sha(newTok); }
    db[k] = { name, h, t: Date.now() }; if (carry) db[k].pw = carry; if (okPw(b.pw)) setPw(db[k], b.pw); saveNames();
    return send(res, 200, newTok ? { ok: true, name, token: newTok } : { ok: true, name });
  }
  if (u === '/api/verify') { const rec = db[keyOf(name)], tok = typeof b.token === 'string' ? b.token : ''; const good = !!(rec && tok && sha(tok) === rec.h); return send(res, 200, { ok: good, pw: good && !!rec.pw }); }
  if (u === '/api/setpw') {
    const rec = db[keyOf(name)], tok = typeof b.token === 'string' ? b.token : '';
    if (!(rec && tok && sha(tok) === rec.h)) return send(res, 403, { error: 'You do not own that name.' });
    if (!okPw(b.pw)) return send(res, 400, { error: 'The recovery password must be 6 to 64 characters.' });
    setPw(rec, b.pw); saveNames(); return send(res, 200, { ok: true });
  }
  if (u === '/api/recover') {
    const k = keyOf(name), now = Date.now(), tr = (recoverTries.get(k) || []).filter(t => now - t < 600000);
    if (tr.length >= 5) return send(res, 429, { error: 'Too many tries. Wait 10 minutes.' });
    tr.push(now); recoverTries.set(k, tr);
    const rec = db[k], bad = () => send(res, 403, { error: 'Wrong name or password.' });
    if (!rec || !rec.pw || typeof b.pw !== 'string' || !b.pw) return bad();
    const got = Buffer.from(hashPw(b.pw, rec.pw.s), 'hex'), want = Buffer.from(rec.pw.h, 'hex');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return bad();
    const nt = crypto.randomBytes(24).toString('hex'); rec.h = sha(nt); saveNames(); recoverTries.delete(k);
    return send(res, 200, { ok: true, name: rec.name, token: nt });
  }
  if (u === '/api/release') {
    const k = keyOf(name), rec = db[k], tok = typeof b.token === 'string' ? b.token : '';
    if (rec && tok && sha(tok) === rec.h) { delete db[k]; saveNames(); return send(res, 200, { ok: true }); }
    return send(res, 403, { error: 'You do not own that name.' });
  }
  send(res, 404, { error: 'Unknown request.' });
}
function game(req, res) {
  let f = null;
  try { const l = fs.readdirSync(__dirname).filter(x => /^minicraft.*\.html$/i.test(x)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); f = l.length ? path.join(__dirname, l[l.length - 1]) : null; } catch (e) {}
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Put a minicraft*.html file next to this server to play it here.'); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(res);
}
const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (req.url.startsWith('/api/')) {
    const ip = req.socket.remoteAddress || '?';
    if (limited(ip)) return send(res, 429, { error: 'Too many requests. Wait a minute.' });
    let body = ''; req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
    return req.on('end', () => api(req, res, body));
  }
  game(req, res);
});

// ---------- minimal WebSocket ----------
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function wsSend(c, obj) {
  if (c.dead) return; const p = Buffer.from(JSON.stringify(obj)), n = p.length; let h;
  if (n < 126) h = Buffer.from([0x81, n]); else if (n < 65536) { h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(n, 2); } else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); }
  try { c.socket.write(Buffer.concat([h, p])); } catch (e) { c.dead = true; }
}
function wsClose(c, code) { if (c.dead) return; c.dead = true; try { const b = Buffer.alloc(4); b[0] = 0x88; b[1] = 2; b.writeUInt16BE(code || 1000, 2); c.socket.end(b); } catch (e) {} drop(c); }
function allow(q, c, now) {
  q.tok = Math.min(100, (q.tok === undefined ? 100 : q.tok) + (now - (q.tt || now)) * 0.4); q.tt = now;
  if (q.tok < 1) return false;
  if (q.tok < 50 && c.px !== undefined && q.px !== undefined && Math.random() < Math.max(Math.abs(c.px - q.px), Math.abs(c.pz - q.pz)) / 192) return false;
  q.tok -= 1; return true;
}
const near = (a, b) => a.px === undefined || b.px === undefined || (a.pd === b.pd && Math.abs(a.px - b.px) < 192 && Math.abs(a.pz - b.pz) < 192);
const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v)) ? Math.max(lo, Math.min(hi, v)) : d;
function bcast(room, obj, except) { for (const c of room.pl.values()) if (c !== except) wsSend(c, obj); }
function hostOf(room) { let h = null; for (const c of room.pl.values()) if (!h || c.id < h.id) h = c; return h; }
function drop(c) {
  const room = c.room; if (!room || !room.pl.has(c.id)) return;
  room.pl.delete(c.id); for (const [k, v] of room.locks) if (v.id === c.id) room.locks.delete(k);
  bcast(room, { t: 'pl', id: c.id, n: c.name });
  const h = hostOf(room); if (h) wsSend(h, { t: 'host' });
  if (!room.pl.size) room.dirty = true;
}
let nextId = 1; const ipCount = new Map();
server.on('upgrade', (req, socket) => {
  if (req.url.split('?')[0] !== '/ws' || !req.headers['sec-websocket-key']) { socket.destroy(); return; }
  const ip = req.socket.remoteAddress || '?';
  if ((ipCount.get(ip) || 0) >= MAXIP) { socket.destroy(); return; }
  ipCount.set(ip, (ipCount.get(ip) || 0) + 1);
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  const c = { socket, id: nextId++, buf: Buffer.alloc(0), frag: null, room: null, name: '', dead: false, alive: true, msgs: [], last: 0, chatT: [], atkT: 0 };
  socket.setNoDelay(true);
  socket.on('data', d => {
    c.buf = Buffer.concat([c.buf, d]);
    for (;;) {
      const b = c.buf; if (b.length < 2) return;
      const op = b[0] & 15, fin = !!(b[0] & 128), masked = !!(b[1] & 128); let len = b[1] & 127, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; } else if (len === 127) { if (b.length < 10) return; len = b.readUInt32BE(6); off = 10; }
      if (!masked || len > 262144) return wsClose(c, 1009);
      if (b.length < off + 4 + len) return;
      const mk = b.slice(off, off + 4), pl = Buffer.from(b.slice(off + 4, off + 4 + len)); for (let i = 0; i < len; i++) pl[i] ^= mk[i & 3];
      c.buf = b.slice(off + 4 + len);
      if (op === 8) return wsClose(c, 1000);
      if (op === 9) { try { const h = Buffer.from([0x8a, pl.length]); socket.write(Buffer.concat([h, pl])); } catch (e) {} continue; }
      if (op === 10) { c.alive = true; continue; }
      if (op === 1 || op === 0) { c.frag = op === 1 ? [pl] : (c.frag || []).concat([pl]); if (!fin) continue; const s = Buffer.concat(c.frag).toString('utf8'); c.frag = null; onMsg(c, s); }
    }
  });
  const gone = () => { if (c.gone) return; c.gone = true; c.dead = true; ipCount.set(ip, Math.max(0, (ipCount.get(ip) || 1) - 1)); drop(c); };
  socket.on('close', gone); socket.on('error', gone);
});
setInterval(() => {
  for (const r of live.values()) for (const c of r.pl.values()) { if (!c.alive) { wsClose(c, 1001); continue; } c.alive = false; try { c.socket.write(Buffer.from([0x89, 0])); } catch (e) {} }
}, 30000);
function onMsg(c, s) {
  const now = Date.now(); c.msgs = c.msgs.filter(t => now - t < 1000); c.msgs.push(now); if (c.msgs.length > 200) return wsClose(c, 1008);
  let m; try { m = JSON.parse(s); } catch (e) { return; }
  if (!m || typeof m.t !== 'string') return;
  if (m.t === 'join') return join(c, m);
  const room = c.room; if (!room) return;
  if (m.t === 'cr' && Array.isArray(m.c)) {
    const d = m.d | 0; let buf = [];
    for (const pr of m.c.slice(0, 200)) {
      if (!Array.isArray(pr)) continue; const mm = room.byc.get(d + '|' + (pr[0] | 0) + ',' + (pr[1] | 0)); if (!mm) continue;
      for (const r of mm.values()) { buf.push(r); if (buf.length >= 4000) { wsSend(c, { t: 'ec', a: buf }); buf = []; } }
    }
    if (buf.length) wsSend(c, { t: 'ec', a: buf }); return;
  }
  if (m.t === 'dc' && typeof m.u === 'number') {
    const now2 = Date.now(), cur = room.dcl.get(m.u);
    if (cur && cur.id !== c.id && now2 - cur.t < 5000) return wsSend(c, { t: 'dcr', u: m.u, ok: false });
    room.dcl.set(m.u, { id: c.id, t: now2 });
    if (room.dcl.size > 5000) for (const [k, v] of room.dcl) if (now2 - v.t > 5000) room.dcl.delete(k);
    return wsSend(c, { t: 'dcr', u: m.u, ok: true });
  }
  if (m.t === 'cl' && typeof m.k === 'string' && m.k.length < 100) {
    const now2 = Date.now(), cur = room.locks.get(m.k);
    if (cur && cur.id !== c.id && room.pl.has(cur.id) && now2 - cur.t < 600000) return wsSend(c, { t: 'clr', k: m.k, ok: false, by: (room.pl.get(cur.id) || {}).name });
    room.locks.set(m.k, { id: c.id, t: now2 }); return wsSend(c, { t: 'clr', k: m.k, ok: true });
  }
  if (m.t === 'cu' && typeof m.k === 'string') { const cur = room.locks.get(m.k); if (cur && cur.id === c.id) room.locks.delete(m.k); return; }
  if (m.t === 'dr' && Array.isArray(m.a)) for (const u of m.a.slice(0, 200)) room.dcl.delete(u);
  if (RELAY.has(m.t)) {
    m.from = c.id;
    if (typeof m.to === 'number') { const to = room.pl.get(m.to); if (to) wsSend(to, m); return; }
    if (m.t === 'm' || m.t === 'mr') { const nowT = Date.now(); for (const q of room.pl.values()) if (q !== c && near(c, q) && (m.t === 'mr' || allow(q, c, nowT))) wsSend(q, m); return; }
    return bcast(room, m, c);
  }
  if (m.t === 's' && STATE.includes(m.n) && typeof m.k === 'string' && m.k.length < 80) {
    const st = room.st[m.n] || (room.st[m.n] = {});
    if (m.v === null) delete st[m.k];
    else { let sz = 0; try { sz = JSON.stringify(m.v).length; } catch (e) {} if (!sz || sz > 20000 || (!(m.k in st) && Object.keys(st).length >= 20000)) return; st[m.k] = m.v; }
    room.dirty = true; return bcast(room, { t: 's', n: m.n, k: m.k, v: m.v }, c);
  }
  if (m.t === 'p') {
    const o = { t: 'p', id: c.id, x: num(m.x, -1e7, 1e7, 0), y: num(m.y, -100, 1000, 0), z: num(m.z, -1e7, 1e7, 0), yw: num(m.yw, -20, 20, 0), pt: num(m.pt, -2, 2, 0), d: num(m.d, 0, 2, 0) | 0, mv: m.mv ? 1 : 0, sw: m.sw ? 1 : 0, h: (typeof m.h === 'number' || (typeof m.h === 'string' && m.h.length < 24)) ? m.h : null, rd: m.rd === 2 ? 2 : m.rd === 1 ? 1 : 0, w: (typeof m.w === 'string' && m.w.length < 80) ? m.w : '', tr: (typeof m.tr === 'string' && m.tr.length < 120) ? m.tr : '' };
    if (m.l && typeof m.l === 'object') { const l = {}; for (const k of Object.keys(m.l).slice(0, 30)) if (typeof m.l[k] === 'number') l[k] = m.l[k]; c.look = l; o.l = l; }
    c.px = o.x; c.pz = o.z; c.pd = o.d; c.pc = (c.pc || 0) + 1;
    const far = c.pc % 10 === 0;
    const nowT = Date.now();
    for (const q of room.pl.values()) if (q !== c && (far || (near(c, q) && allow(q, c, nowT)))) wsSend(q, o);
    return;
  }
  if (m.t === 'e' && Array.isArray(m.a)) {
    const out = [];
    for (const e of m.a.slice(0, 400)) {
      if (!Array.isArray(e) || e.length !== 5) continue; const d = e[0] | 0, x = e[1] | 0, y = e[2] | 0, z = e[3] | 0, i = e[4];
      if (d < 0 || d > 2 || y < 0 || y > 600 || Math.abs(x) > 1e7 || Math.abs(z) > 1e7) continue;
      if (typeof i !== 'number' || i < 0 || i > 100000 || i !== (i | 0)) continue;
      const k = d + ',' + x + ',' + y + ',' + z; if (!room.ed.has(k) && room.ed.size >= MAXEDITS) continue;
      const rec = [d, x, y, z, i]; room.ed.set(k, rec); idxAdd(room, rec); out.push(rec);
    }
    if (out.length) {
      room.dirty = true;
      for (const q of room.pl.values()) { if (q === c) continue; const arr = q.px === undefined ? out : out.filter(r => q.pd === r[0] && Math.abs(q.px - r[1]) < 256 && Math.abs(q.pz - r[3]) < 256); if (arr.length) wsSend(q, { t: 'e', a: arr }); }
    }
    return;
  }
  if (m.t === 'c' && typeof m.m === 'string') {
    c.chatT = c.chatT.filter(t => now - t < 5000); c.chatT.push(now); if (c.chatT.length > 6) return wsSend(c, { t: 's', m: 'Slow down, you are sending messages too fast.' });
    const msg = m.m.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200); if (!msg) return;
    return bcast(room, { t: 'c', n: c.name, m: msg });
  }
  if (m.t === 'h' && room.pvp) {
    if (now - c.atkT < 250) return; c.atkT = now;
    const to = room.pl.get(m.to | 0); if (!to || to === c) return;
    return wsSend(to, { t: 'h', from: c.name, d: num(m.d, 0.5, 10, 2) });
  }
  if (m.t === 'd') { const by = typeof m.by === 'string' ? m.by.slice(0, 16) : ''; return bcast(room, { t: 's', m: c.name + (by ? ' was slain by ' + by : ' died') }); }
  if (m.t === 'tm' && hostOf(room) === c) { room.tm = num(m.tm, 0, 1000, room.tm); room.dayN = num(m.dayN, 1, 1e6, room.dayN) | 0; room.dirty = true; return bcast(room, { t: 'tm', tm: room.tm, dayN: room.dayN }, c); }
}
function join(c, m) {
  if (c.room) return;
  const err = e => { wsSend(c, { t: 'err', m: e }); setTimeout(() => wsClose(c, 1000), 200); };
  const name = typeof m.name === 'string' ? m.name.trim().replace(/\s+/g, ' ') : '';
  const p = problem(name); if (p) return err(p);
  const code = typeof m.room === 'string' ? m.room.trim().toLowerCase() : '';
  if (!/^[a-z0-9_\-]{3,20}$/.test(code)) return err('Room codes are 3 to 20 letters, numbers, - or _.');
  const rec = db[keyOf(name)];
  if (rec && !(typeof m.token === 'string' && m.token && sha(m.token) === rec.h)) return err('The name "' + name + '" belongs to another player. Reserve your own name on the Friends tab, or pick a different one.');
  let room = live.get(code);
  if (!room) {
    const cr = m.create; if (!cr || typeof cr !== 'object') return err('That room does not exist yet. Choose "Create new room".');
    if (live.size >= 200) return err('The server has too many rooms.');
    room = { code, seed: Math.max(1, num(cr.seed, 1, 2e9, 1) | 0), mode: cr.mode == 1 ? 1 : 0, diff: Math.max(0, Math.min(3, num(cr.diff, 0, 3, 2) | 0)), pvp: !!cr.pvp, pw: typeof m.pw === 'string' && m.pw ? sha(m.pw) : '', tm: .02, dayN: 1, ed: new Map(), byc: new Map(), st: {}, pl: new Map(), dcl: new Map(), locks: new Map(), dirty: true };
    live.set(code, room);
  } else if (room.pw && sha(typeof m.pw === 'string' ? m.pw : '') !== room.pw) return err('Wrong room password.');
  if (room.pl.size >= MAXP) return err('That room is full (' + MAXP + ' players).');
  for (const o of room.pl.values()) if (keyOf(o.name) === keyOf(name)) return err('Someone with that name is already in this room.');
  c.name = name; c.room = room; room.pl.set(c.id, c);
  const players = [...room.pl.values()].filter(o => o !== c).map(o => ({ id: o.id, n: o.name, l: o.look || {} }));
  const host = hostOf(room) === c;
  wsSend(c, { t: 'w', id: c.id, room: { code: room.code, seed: room.seed, mode: room.mode, diff: room.diff, pvp: room.pvp, tm: room.tm, dayN: room.dayN, pw: !!room.pw }, host, players, n: room.ed.size });
  wsSend(c, { t: 'st0', s: room.st });
  wsSend(c, { t: 'rdy' });
  bcast(room, { t: 'pj', id: c.id, n: name, l: c.look || {} }, c);
}
server.on('error', e => console.error('server error:', e.code || e.message));
process.on('uncaughtException', e => console.error('uncaught:', e && e.message));
server.listen(PORT, () => console.log('Minicraft server on http://localhost:' + PORT + '  (names: ' + NAMES + ', rooms: ' + ROOMS + ')'));
