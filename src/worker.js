// Minicraft multiplayer on Cloudflare Workers + one Durable Object (free plan friendly).
const PORT_MAXP = 100, MAXIP = 100, MAXEDITS = 100000, MAXROOMS = 50;
const RESERVED = ['admin', 'administrator', 'moderator', 'mod', 'server', 'system', 'minecraft', 'notch', 'herobrine', 'steve'];
const RELAY = new Set(['m', 'mr', 'mp', 'mk', 'mg', 'mq', 'd1', 'dr', 'ex', 'ar', 'pp', 'ppr', 'sp', 'ak', 'pk', 'wx', 'zz', 'dawn']), STATE = ['CONT', 'SIGNS', 'BREW', 'CRFTG', 'JUKE'];
const enc = new TextEncoder();
let storage = null, db = {}, namesDirty = false, live = new Map(), nextId = 1;
const ipCount = new Map(), hits = new Map(), recoverTries = new Map();

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    if (u.pathname === '/ws' || u.pathname.startsWith('/api/')) {
      if (u.pathname === '/ws' && request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      return env.GAME.get(env.GAME.idFromName('main')).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

export class Game {
  constructor(state, env) {
    storage = state.storage; db = {}; live = new Map(); namesDirty = false;
    state.blockConcurrencyWhile(load);
    setInterval(() => { flush().catch(() => {}); }, 10000);
  }
  async fetch(request) {
    const u = new URL(request.url);
    if (u.pathname === '/ws') return handleWs(request);
    if (request.method === 'OPTIONS') return json(204, {});
    const ip = request.headers.get('CF-Connecting-IP') || '?';
    if (limited(ip)) return json(429, { error: 'Too many requests. Wait a minute.' });
    let body = await request.text(); if (body.length > 4096) return json(400, { error: 'Bad request.' });
    try { return await api(u.pathname, body); } catch (e) { return json(500, { error: 'Server error.' }); }
  }
}

const ckey = (d, x, z) => d + '|' + (x >> 4) + ',' + (z >> 4);
function idxAdd(room, rec) { const k = ckey(rec[0], rec[1], rec[3]); let m = room.byc.get(k); if (!m) { m = new Map(); room.byc.set(k, m); } m.set(rec[1] + ',' + rec[2] + ',' + rec[3], rec); }
function newRoom(code, o) {
  return { code, seed: o.seed, mode: o.mode, diff: o.diff, pvp: !!o.pvp, pw: o.pw || '', tm: o.tm || .02, dayN: o.dayN || 1, ed: new Map(), byc: new Map(), st: {}, pl: new Map(), dcl: new Map(), locks: new Map(), dc: new Set(), dst: new Set(), dmeta: false };
}
async function load() {
  db = (await storage.get('names')) || {};
  for (const [k, o] of await storage.list({ prefix: 'r:' })) live.set(k.slice(2), newRoom(k.slice(2), o));
  for (const [k, arr] of await storage.list({ prefix: 'e:' })) {
    const i = k.indexOf(':', 2), room = live.get(k.slice(2, i)); if (!room) continue;
    for (const e of arr) { room.ed.set(e[0] + ',' + e[1] + ',' + e[2] + ',' + e[3], e); idxAdd(room, e); }
  }
  for (const [k, v] of await storage.list({ prefix: 's:' })) {
    const i = k.indexOf(':', 2), room = live.get(k.slice(2, i)); if (room) room.st[k.slice(i + 1)] = v;
  }
}
let flushing = false;
async function flush() {
  if (flushing) return; flushing = true;
  try {
    const puts = {};
    if (namesDirty) { puts.names = db; namesDirty = false; }
    for (const r of live.values()) {
      if (r.dmeta) { puts['r:' + r.code] = { seed: r.seed, mode: r.mode, diff: r.diff, pvp: r.pvp, pw: r.pw, tm: r.tm, dayN: r.dayN }; r.dmeta = false; }
      for (const k of r.dc) { const mm = r.byc.get(k); puts['e:' + r.code + ':' + k] = mm ? [...mm.values()] : []; }
      r.dc.clear();
      for (const n of r.dst) puts['s:' + r.code + ':' + n] = r.st[n] || {};
      r.dst.clear();
    }
    const keys = Object.keys(puts);
    for (let i = 0; i < keys.length; i += 100) { const part = {}; for (const k of keys.slice(i, i + 100)) part[k] = puts[k]; await storage.put(part); }
  } finally { flushing = false; }
}

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
async function sha(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(String(s)))); }
async function hashPw(pw, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, k, 256));
}
const okPw = pw => typeof pw === 'string' && pw.length >= 6 && pw.length <= 64;
async function setPw(rec, pw) { const s = randHex(16); rec.pw = { s, h: await hashPw(pw, s) }; }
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
function limited(ip) { const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000); a.push(now); hits.set(ip, a); return a.length > 60; }
function json(code, obj) {
  return new Response(code === 204 ? null : JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' } });
}
async function saveNames() { namesDirty = true; await flush(); }

async function api(u, body) {
  if (u === '/api/ping') { let pn = 0; for (const r of live.values()) pn += r.pl.size; return json(200, { app: 'minicraft-names', mp: 1, names: Object.keys(db).length, players: pn, rooms: live.size }); }
  let b = {};
  try { b = body ? JSON.parse(body) : {}; } catch (e) { return json(400, { error: 'Bad request.' }); }
  if (!b || typeof b !== 'object') b = {};
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
  const tok = typeof b.token === 'string' ? b.token : '', tokH = tok ? await sha(tok) : '';
  if (u === '/api/check') { const p = problem(name); if (p) return json(200, { free: false, error: p }); return json(200, { free: !db[keyOf(name)] }); }
  if (u === '/api/claim') {
    const p = problem(name); if (p) return json(400, { error: p });
    if (b.pw && !okPw(b.pw)) return json(400, { error: 'The recovery password must be 6 to 64 characters.' });
    const k = keyOf(name), rec = db[k];
    if (rec) { if (tok && tokH === rec.h) { rec.name = name; if (okPw(b.pw)) await setPw(rec, b.pw); await saveNames(); return json(200, { ok: true, name }); } return json(409, { error: 'That username is already taken.' }); }
    let h = null, newTok = null, carry = null; const old = typeof b.old === 'string' ? keyOf(b.old) : '';
    if (old && tok && db[old] && db[old].h === tokH) { h = db[old].h; carry = db[old].pw || null; delete db[old]; } else { newTok = randHex(24); h = await sha(newTok); }
    if (db[k]) return json(409, { error: 'That username is already taken.' });
    db[k] = { name, h, t: Date.now() }; if (carry) db[k].pw = carry; if (okPw(b.pw)) await setPw(db[k], b.pw);
    await saveNames();
    return json(200, newTok ? { ok: true, name, token: newTok } : { ok: true, name });
  }
  if (u === '/api/verify') { const rec = db[keyOf(name)]; const good = !!(rec && tok && tokH === rec.h); return json(200, { ok: good, pw: good && !!rec.pw }); }
  if (u === '/api/setpw') {
    const rec = db[keyOf(name)];
    if (!(rec && tok && tokH === rec.h)) return json(403, { error: 'You do not own that name.' });
    if (!okPw(b.pw)) return json(400, { error: 'The recovery password must be 6 to 64 characters.' });
    await setPw(rec, b.pw); await saveNames(); return json(200, { ok: true });
  }
  if (u === '/api/recover') {
    const k = keyOf(name), now = Date.now(), tr = (recoverTries.get(k) || []).filter(t => now - t < 600000);
    if (tr.length >= 5) return json(429, { error: 'Too many tries. Wait 10 minutes.' });
    tr.push(now); recoverTries.set(k, tr);
    const rec = db[k], bad = () => json(403, { error: 'Wrong name or password.' });
    if (!rec || !rec.pw || typeof b.pw !== 'string' || !b.pw) return bad();
    if ((await hashPw(b.pw, rec.pw.s)) !== rec.pw.h) return bad();
    const nt = randHex(24); rec.h = await sha(nt); await saveNames(); recoverTries.delete(k);
    return json(200, { ok: true, name: rec.name, token: nt });
  }
  if (u === '/api/release') {
    const k = keyOf(name), rec = db[k];
    if (rec && tok && tokH === rec.h) { delete db[k]; await saveNames(); return json(200, { ok: true }); }
    return json(403, { error: 'You do not own that name.' });
  }
  return json(404, { error: 'Unknown request.' });
}

function wsSend(c, obj) { if (c.dead) return; try { c.socket.send(JSON.stringify(obj)); } catch (e) { c.dead = true; } }
function wsClose(c) { if (c.dead && c.gone) return; c.dead = true; try { c.socket.close(1000, 'bye'); } catch (e) {} drop(c); }
function allow(q, c, now) {
  q.tok = Math.min(100, (q.tok === undefined ? 100 : q.tok) + (now - (q.tt || now)) * 0.6); q.tt = now;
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
  if (!room.pl.size) flush().catch(() => {});
}
function handleWs(request) {
  const ip = request.headers.get('CF-Connecting-IP') || '?';
  if ((ipCount.get(ip) || 0) >= MAXIP) return new Response('Too many connections', { status: 429 });
  ipCount.set(ip, (ipCount.get(ip) || 0) + 1);
  const pair = new WebSocketPair(), client = pair[0], server = pair[1];
  server.accept();
  const c = { socket: server, id: nextId++, room: null, name: '', dead: false, gone: false, msgs: [], chatT: [], atkT: 0 };
  server.addEventListener('message', e => {
    if (typeof e.data !== 'string' || e.data.length > 262144) return;
    try { onMsg(c, e.data); } catch (err) {}
  });
  const gone = () => { if (c.gone) return; c.gone = true; c.dead = true; ipCount.set(ip, Math.max(0, (ipCount.get(ip) || 1) - 1)); drop(c); };
  server.addEventListener('close', gone); server.addEventListener('error', gone);
  return new Response(null, { status: 101, webSocket: client });
}

function onMsg(c, s) {
  const now = Date.now(); c.msgs = c.msgs.filter(t => now - t < 1000); c.msgs.push(now); if (c.msgs.length > 200) return wsClose(c);
  let m; try { m = JSON.parse(s); } catch (e) { return; }
  if (!m || typeof m.t !== 'string') return;
  if (m.t === 'join') { join(c, m).catch(() => {}); return; }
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
    else { let sz = 0; try { sz = JSON.stringify(m.v).length; } catch (e) {} if (!sz || sz > 20000 || (!(m.k in st) && Object.keys(st).length >= 5000)) return; st[m.k] = m.v; }
    room.dst.add(m.n); return bcast(room, { t: 's', n: m.n, k: m.k, v: m.v }, c);
  }
  if (m.t === 'p') {
    const o = { t: 'p', id: c.id, x: num(m.x, -1e7, 1e7, 0), y: num(m.y, -100, 1000, 0), z: num(m.z, -1e7, 1e7, 0), yw: num(m.yw, -20, 20, 0), pt: num(m.pt, -2, 2, 0), d: num(m.d, 0, 2, 0) | 0, mv: m.mv ? 1 : 0, sw: m.sw ? 1 : 0, h: (typeof m.h === 'number' || (typeof m.h === 'string' && m.h.length < 24)) ? m.h : null, rd: m.rd === 2 ? 2 : m.rd === 1 ? 1 : 0, w: (typeof m.w === 'string' && m.w.length < 80) ? m.w : '', tr: (typeof m.tr === 'string' && m.tr.length < 120) ? m.tr : '' };
    if (m.l && typeof m.l === 'object') { const l = {}; for (const k of Object.keys(m.l).slice(0, 30)) if (typeof m.l[k] === 'number') l[k] = m.l[k]; c.look = l; o.l = l; }
    c.px = o.x; c.pz = o.z; c.pd = o.d; c.pc = (c.pc || 0) + 1;
    const far = c.pc % 10 === 0, nowT = Date.now();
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
      const rec = [d, x, y, z, i]; room.ed.set(k, rec); idxAdd(room, rec); room.dc.add(ckey(d, x, z)); out.push(rec);
    }
    if (out.length) for (const q of room.pl.values()) { if (q === c) continue; const arr = q.px === undefined ? out : out.filter(r => q.pd === r[0] && Math.abs(q.px - r[1]) < 256 && Math.abs(q.pz - r[3]) < 256); if (arr.length) wsSend(q, { t: 'e', a: arr }); }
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
  if (m.t === 'tm' && hostOf(room) === c) { room.tm = num(m.tm, 0, 1000, room.tm); room.dayN = num(m.dayN, 1, 1e6, room.dayN) | 0; room.dmeta = true; return bcast(room, { t: 'tm', tm: room.tm, dayN: room.dayN }, c); }
}

async function join(c, m) {
  if (c.room || c.joining) return; c.joining = true;
  const err = e => { wsSend(c, { t: 'err', m: e }); setTimeout(() => wsClose(c), 200); };
  const name = typeof m.name === 'string' ? m.name.trim().replace(/\s+/g, ' ') : '';
  const p = problem(name); if (p) return err(p);
  const code = typeof m.room === 'string' ? m.room.trim().toLowerCase() : '';
  if (!/^[a-z0-9_\-]{3,20}$/.test(code)) return err('Room codes are 3 to 20 letters, numbers, - or _.');
  const tokH = typeof m.token === 'string' && m.token ? await sha(m.token) : '';
  const pwH = typeof m.pw === 'string' && m.pw ? await sha(m.pw) : '';
  if (c.dead) return;
  const rec = db[keyOf(name)];
  if (rec && !(tokH && tokH === rec.h)) return err('The name "' + name + '" belongs to another player. Reserve your own name on the Friends tab, or pick a different one.');
  let room = live.get(code);
  if (!room) {
    const cr = m.create; if (!cr || typeof cr !== 'object') return err('That room does not exist yet. Choose "Create new room".');
    if (live.size >= MAXROOMS) return err('The server has too many rooms.');
    room = newRoom(code, { seed: Math.max(1, num(cr.seed, 1, 2e9, 1) | 0), mode: cr.mode == 1 ? 1 : 0, diff: Math.max(0, Math.min(3, num(cr.diff, 0, 3, 2) | 0)), pvp: !!cr.pvp, pw: pwH });
    room.dmeta = true; live.set(code, room);
  } else if (room.pw && pwH !== room.pw) return err('Wrong room password.');
  if (room.pl.size >= PORT_MAXP) return err('That room is full (' + PORT_MAXP + ' players).');
  for (const o of room.pl.values()) if (keyOf(o.name) === keyOf(name)) return err('Someone with that name is already in this room.');
  c.name = name; c.room = room; room.pl.set(c.id, c);
  const players = [...room.pl.values()].filter(o => o !== c).map(o => ({ id: o.id, n: o.name, l: o.look || {} }));
  const host = hostOf(room) === c;
  wsSend(c, { t: 'w', id: c.id, room: { code: room.code, seed: room.seed, mode: room.mode, diff: room.diff, pvp: room.pvp, tm: room.tm, dayN: room.dayN, pw: !!room.pw }, host, players, n: room.ed.size });
  wsSend(c, { t: 'st0', s: room.st });
  wsSend(c, { t: 'rdy' });
  bcast(room, { t: 'pj', id: c.id, n: name, l: c.look || {} }, c);
}
