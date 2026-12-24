'use strict';

// BRESERKER - a Richup-style board game. Runs anywhere Node runs.
// Zero dependencies: plain Node http, Server-Sent Events for live updates.

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const C = require('./lib/core');
const P = require('./lib/play');
const A = require('./lib/actions');
const Bots = require('./lib/bots');
const Maps = require('./lib/maps');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ROOMS = 400;              // a public URL needs a ceiling
const RATE_LIMIT = 1200;            // requests per minute per IP (a whole wifi can share one IP)
const RATE_WINDOW_MS = 60000;
// Disconnecting while in debt is automatic bankruptcy (confirmed rule).
// A short grace absorbs phone sleep / SSE reconnect blips; a debtor who is
// really gone is bankrupt when it expires instead of stalling the table.
const DEBT_DISCONNECT_GRACE_MS = 10000;
const COLORS = ['#a3d34a', '#f2c744', '#f2852f', '#d9534f', '#4a90d9', '#5cc9e8', '#17998a', '#4fbf4f', '#a87b5c', '#d64f9e', '#8a4a5c', '#8b6ce0'];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Character ids the client can draw. The server owns the pick (v7.9) so
// every screen shows the same character for the same player, and no two
// seats share one (9 characters, 8 seats max).
const CHARACTERS = ['robot', 'cat', 'rocket', 'crown', 'frog', 'panda', 'alien', 'fox', 'zakaria'];

const rooms = new Map();
const rateBuckets = new Map();

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function allowRequest(ip) {
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + RATE_WINDOW_MS };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  return bucket.count <= RATE_LIMIT;
}

// ---------- helpers ----------

function makeCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 5; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  } while (rooms.has(code));
  return code;
}

function makeId(prefix) {
  return (prefix || 'p') + crypto.randomBytes(6).toString('hex');
}

function cleanName(raw, fallback) {
  const name = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 18);
  return name || fallback;
}

function cleanColor(raw, used) {
  const wanted = String(raw || '');
  if (COLORS.indexOf(wanted) !== -1 && used.indexOf(wanted) === -1) return wanted;
  for (const c of COLORS) if (used.indexOf(c) === -1) return c;
  return COLORS[0];
}

function cleanCharacter(raw, used) {
  const wanted = String(raw || '');
  if (CHARACTERS.indexOf(wanted) !== -1 && used.indexOf(wanted) === -1) return wanted;
  for (const c of CHARACTERS) if (used.indexOf(c) === -1) return c;
  return CHARACTERS[0];
}

function sendJSON(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 64 * 1024) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function findPlayer(room, playerId, token) {
  if (!room) return null;
  const p = room.players.find(x => x.id === playerId);
  if (!p || p.token !== token) return null;
  return p;
}

function roomSnapshot(room, viewerId) {
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    settings: room.settings,
    maps: Maps.list(),
    mapId: room.mapId,
    colors: COLORS,
    you: viewerId,
    players: room.players.map(p => ({
      id: p.id, name: p.name, color: p.color, character: p.character || null, connected: p.connected, isHost: p.id === room.hostId, bot: !!p.bot
    })),
    chat: (room.chat || []).slice(-80),
    game: room.game ? A.viewState(room.game) : null
  };
}

// ---- bot players ----
// A bot waits a beat, then sends the same action a human would. One timer per
// room, and every action goes through applyAction, so a bot can never do
// something a person could not do.
const botTimers = new WeakMap();
const BOT_WATCHDOG_MS = 6000;
function scheduleBots(room) {
  if (!room || !room.game || room.status !== 'playing') return;
  if (botTimers.has(room)) return;
  const game = room.game;
  if (game.phase === 'over') return;
  const cur = C.currentPlayer(game);
  if (!cur) return;
  const bot = room.players.find(p => p.id === cur.id && p.bot);
  let actor = bot ? bot.id : null;
  let act = bot ? Bots.nextAction(game, bot.id) : null;
  if (!act) {
    // an auction can be waiting on a bot that is not the current player
    for (const p of room.players) {
      if (!p.bot) continue;
      const a = Bots.nextAction(game, p.id);
      if (a) { act = a; actor = p.id; break; }
    }
  }
  if (!act) return;
  const delay = act.action === 'roll' ? Bots.PACING.roll : Bots.PACING.act;
  const startedAt = Date.now();
  const timer = setTimeout(() => {
    botTimers.delete(room);
    const res = A.applyAction(game, actor, act.action, act.payload || {});
    if (!res.ok) {
      // never let a bot hold the table up
      const fallback = A.applyAction(game, actor, 'endTurn', {});
      if (!fallback.ok) console.error('bot stalled in room ' + room.code + ': ' + res.error);
    }
    A.tick(game);
    broadcast(room);
    scheduleBots(room);
  }, delay);
  botTimers.set(room, timer);
  if (delay > BOT_WATCHDOG_MS) console.error('bot watchdog: delay ' + delay + 'ms');
}

function broadcast(room) {
  if (!room.clients) return;
  for (const client of room.clients) {
    const payload = roomSnapshot(room, client.playerId);
    try {
      client.res.write('data: ' + JSON.stringify(payload) + '\n\n');
    } catch (e) {
      room.clients.delete(client);
    }
  }
}

function touch(room) { room.updatedAt = Date.now(); }

function scheduleDebtDisconnect(room, player) {
  if (!room.game || room.status !== 'playing' || player.bot) return;
  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
  player.disconnectTimer = setTimeout(() => {
    player.disconnectTimer = null;
    if (player.connected || player.bot) return;
    if (P.handleDisconnect(room.game, player.id)) {
      if (room.game.winner) room.status = 'over';
      touch(room);
      broadcast(room);
      scheduleBots(room);
    }
  }, DEBT_DISCONNECT_GRACE_MS);
  if (player.disconnectTimer.unref) player.disconnectTimer.unref();
}

function cancelDebtDisconnect(player) {
  if (player && player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }
}

function currentHost(room) {
  return room.players.find(p => p.id === room.hostId) || null;
}

function ensureHost(room) {
  if (!currentHost(room) && room.players.length) {
    room.hostId = room.players[0].id;
    C.addLog && room.game && C.addLog(room.game, room.players[0].name + ' is now the host.', 'system');
  }
}

// ---------- static files ----------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath.replace(/^\/+/, ''));
  const full = path.join(PUBLIC_DIR, rel);
  if (!full.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found: ' + rel);
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

// ---------- HTTP ----------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = url.pathname;

  const ip = clientIp(req);
  if (pathname.startsWith('/api/') && !allowRequest(ip)) {
    sendJSON(res, 429, { error: 'Slow down a little, then try again.' });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    sendJSON(res, 200, { ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) });
    return;
  }

  // Polling fallback for hosts that buffer Server-Sent Events.
  if (req.method === 'GET' && pathname === '/api/state') {
    const room = rooms.get(String(url.searchParams.get('code') || '').toUpperCase());
    const p = findPlayer(room, url.searchParams.get('playerId'), url.searchParams.get('token'));
    if (!room || !p) { sendJSON(res, 401, { error: 'Unknown room or player.' }); return; }
    p.connected = true;
    cancelDebtDisconnect(p);
    p.lastSeen = Date.now();
    sendJSON(res, 200, roomSnapshot(room, p.id));
    return;
  }

  if (req.method === 'GET' && pathname === '/api/stream') {
    const room = rooms.get(String(url.searchParams.get('code') || '').toUpperCase());
    const p = findPlayer(room, url.searchParams.get('playerId'), url.searchParams.get('token'));
    if (!room || !p) { sendJSON(res, 401, { error: 'Unknown room or player.' }); return; }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 1500\n\n');
    const client = { res, playerId: p.id };
    if (!room.clients) room.clients = new Set();
    room.clients.add(client);
    p.connected = true;
    cancelDebtDisconnect(p);
    p.lastSeen = Date.now();
    touch(room);
    res.write('data: ' + JSON.stringify(roomSnapshot(room, p.id)) + '\n\n');
    broadcast(room);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25000);
    req.on('close', () => {
      clearInterval(ping);
      room.clients.delete(client);
      const stillHere = Array.from(room.clients).some(c => c.playerId === p.id);
      if (!stillHere) {
        p.connected = false;
        p.lastSeen = Date.now();
        touch(room);
        scheduleDebtDisconnect(room, p);
        broadcast(room);
      }
    });
    return;
  }

  if (req.method === 'POST' && pathname.startsWith('/api/')) {
    let body;
    try { body = await readBody(req); }
    catch (e) { sendJSON(res, 400, { error: e.message }); return; }

    if (pathname === '/api/create') {
      if (rooms.size >= MAX_ROOMS) {
        sendJSON(res, 503, { error: 'The server is full right now. Try again in a minute.' });
        return;
      }
      const code = makeCode();
      const playerId = makeId('p');
      const room = {
        code,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        hostId: playerId,
        settings: C.normalizeSettings({}),
        mapId: Maps.DEFAULT_MAP,
        players: [{
          id: playerId,
          name: cleanName(body.name, 'Host'),
          color: cleanColor(body.color, []),
          character: cleanCharacter(body.character, []),
          token: crypto.randomBytes(16).toString('hex'),
          connected: false
        }],
        status: 'lobby',
        game: null,
        chat: [],
        chatSeq: 0,
        clients: new Set()
      };
      rooms.set(code, room);
      sendJSON(res, 200, { code, playerId, token: room.players[0].token });
      return;
    }

    if (pathname === '/api/join') {
      const room = rooms.get(String(body.code || '').trim().toUpperCase());
      if (!room) { sendJSON(res, 404, { error: 'No room with that code. Check the letters.' }); return; }
      if (room.status !== 'lobby') { sendJSON(res, 409, { error: 'That game has already started.' }); return; }
      if (room.players.length >= 8) { sendJSON(res, 409, { error: 'That room is full (8 players max).' }); return; }
      if (!allowRequest(ip + ':join')) { sendJSON(res, 429, { error: 'Too many joins from this device.' }); return; }
      const used = room.players.map(p => p.color);
      const playerId = makeId('p');
      const player = {
        id: playerId,
        name: cleanName(body.name, 'Player ' + (room.players.length + 1)),
        color: cleanColor(body.color, used),
        character: cleanCharacter(body.character, room.players.map(p => p.character)),
        token: crypto.randomBytes(16).toString('hex'),
        connected: false
      };
      room.players.push(player);
      touch(room);
      broadcast(room);
      sendJSON(res, 200, { code: room.code, playerId, token: player.token });
      return;
    }

    if (pathname === '/api/rejoin') {
      const room = rooms.get(String(body.code || '').trim().toUpperCase());
      const p = findPlayer(room, body.playerId, body.token);
      if (!p) { sendJSON(res, 404, { error: 'That seat is no longer there.' }); return; }
      p.connected = true;
      sendJSON(res, 200, { code: room.code, playerId: p.id, token: p.token });
      return;
    }

    const room = rooms.get(String(body.code || '').trim().toUpperCase());
    if (!room) { sendJSON(res, 404, { error: 'Room not found.' }); return; }
    const player = findPlayer(room, body.playerId, body.token);
    if (!player) { sendJSON(res, 401, { error: 'You are not seated in this room.' }); return; }

    const type = String(body.type || '');
    const data = body.data || {};
    let result = { ok: true };

    // ---- lobby actions ----
    if (type === 'settings') {
      if (player.id !== room.hostId) result = { ok: false, error: 'Only the host changes the rules.' };
      else if (room.status !== 'lobby') result = { ok: false, error: 'The game already started.' };
      else {
        if (data.settings && data.settings.startingCash !== undefined) room.cashCustom = true;
        room.settings = C.normalizeSettings(Object.assign({}, room.settings, data.settings || {}));
      }
    } else if (type === 'map') {
      const wanted = String(data.mapId || '');
      const known = Maps.list().some(m => m.id === wanted);
      if (player.id !== room.hostId) result = { ok: false, error: 'Only the host picks the board.' };
      else if (room.status !== 'lobby') result = { ok: false, error: 'The game already started.' };
      else if (!known) result = { ok: false, error: 'No board called that.' };
      else {
        room.mapId = wanted;
        // boards carry their own starting cash (World Wonders $15,000)
        // unless the host already picked a figure themselves
        if (!room.cashCustom) room.settings.startingCash = Maps.get(wanted).startingCash;
      }
    } else if (type === 'start') {
      if (player.id !== room.hostId) result = { ok: false, error: 'Only the host can start.' };
      else if (room.status !== 'lobby') result = { ok: false, error: 'Already started.' };
      else if (room.players.length < 2) result = { ok: false, error: 'You need at least two players.' };
      else {
        room.game = C.createGame(room.players.map(p => ({ id: p.id, name: p.name, color: p.color, character: p.character, bot: !!p.bot })), room.settings, room.mapId);
        room.status = 'playing';
      }
    } else if (type === 'restart') {
      if (player.id !== room.hostId) result = { ok: false, error: 'Only the host can restart.' };
      else {
        room.status = 'lobby';
        room.game = null;
        room.players = room.players.filter(p => p.connected || p.id === room.hostId);
        ensureHost(room);
      }
    } else if (type === 'kick') {
      if (player.id !== room.hostId) result = { ok: false, error: 'Only the host can remove players.' };
      else if (room.status !== 'lobby') result = { ok: false, error: 'Only in the lobby.' };
      else {
        const target = room.players.find(p => p.id === data.playerId);
        if (target && target.id !== room.hostId) {
          room.players = room.players.filter(p => p.id !== target.id);
          for (const c of Array.from(room.clients)) if (c.playerId === target.id) { try { c.res.end(); } catch (e) {} room.clients.delete(c); }
        }
      }
    } else if (type === 'bot') {
      if (player.id !== room.hostId) result = { ok: false, error: 'Only the host adds bots.' };
      else if (room.status !== 'lobby') result = { ok: false, error: 'Bots join in the lobby, before the game.' };
      else if (data.remove) {
        const target = room.players.find(p => p.id === data.remove);
        if (!target || !target.bot) result = { ok: false, error: 'That is not a bot.' };
        else room.players = room.players.filter(p => p.id !== target.id);
      } else if (room.players.length >= 8) {
        result = { ok: false, error: 'The room is full (8 players max).' };
      } else {
        const used = room.players.map(p => p.color);
        const taken = room.players.map(p => p.name);
        const name = Bots.BOT_NAMES.find(n => taken.indexOf(n) === -1) || ('Bot ' + (room.players.length + 1));
        room.players.push({
          id: makeId('b'),
          name,
          color: cleanColor(null, used),
          character: cleanCharacter(null, room.players.map(p => p.character)),
          token: crypto.randomBytes(16).toString('hex'),
          connected: true,
          bot: true
        });
      }
    } else if (type === 'leave') {
      // v7.9 (Great playtest): a bankrupt spectator can leave the room to
      // play another game. Solvent players still have no Leave - Bankrupt
      // is their only way out. Leaving drops the seat, so the saved
      // session can never rejoin this game; the bankrupt player stays in
      // the game record as Out for everyone still watching.
      const gp = room.game && C.getPlayer(room.game, player.id);
      if (!gp || !gp.bankrupt) result = { ok: false, error: 'Only a bankrupt player can leave the room.' };
      else {
        cancelDebtDisconnect(player);
        player.connected = false;
        room.players = room.players.filter(p => p.id !== player.id);
        for (const c of Array.from(room.clients)) if (c.playerId === player.id) { try { c.res.end(); } catch (e) {} room.clients.delete(c); }
        ensureHost(room);
        C.addLog(room.game, player.name + ' left the room.', 'system');
      }
    } else if (type === 'profile') {
      if (room.status !== 'lobby') result = { ok: false, error: 'Names are locked once the game starts.' };
      else {
        if (data.name !== undefined) player.name = cleanName(data.name, player.name);
        if (data.color !== undefined) {
          const used = room.players.filter(p => p.id !== player.id).map(p => p.color);
          player.color = cleanColor(data.color, used);
        }
        if (data.character !== undefined) {
          const used = room.players.filter(p => p.id !== player.id).map(p => p.character);
          if (used.indexOf(String(data.character)) !== -1) result = { ok: false, error: 'That character is already taken.' };
          else player.character = cleanCharacter(data.character, used);
        }
      }
    } else if (type === 'chat') {
      // simple room chat: the left speech-bubble button, Richup-style.
      // Stored on the room so it survives lobby -> game and reconnects.
      const text = String(data.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240);
      if (!text) result = { ok: false, error: 'Say something first.' };
      else {
        if (!room.chat) { room.chat = []; room.chatSeq = 0; }
        room.chat.push({
          id: ++room.chatSeq,
          playerId: player.id,
          name: player.name,
          color: player.color,
          text,
          at: Date.now()
        });
        if (room.chat.length > 200) room.chat.splice(0, room.chat.length - 200);
        if (room.game) {
          C.resetAway(C.getPlayer(room.game, player.id));
          const onClock = A.clockPlayer(room.game);
          if (onClock && onClock.id === player.id) room.game.lastTurnActionAt = Date.now();
        }
      }
    } else if (type === 'game') {
      // ---- in-game actions ----
      if (!room.game) result = { ok: false, error: 'No game running.' };
      else result = A.applyAction(room.game, player.id, data.action, data.payload || {});
    } else {
      result = { ok: false, error: 'Unknown request.' };
    }

    touch(room);
    if (room.game) A.tick(room.game);
    broadcast(room);
    scheduleBots(room);
    sendJSON(res, 200, result);
    return;
  }

  if (req.method === 'GET') { serveStatic(res, pathname); return; }

  res.writeHead(405, { 'Content-Type': 'text/plain' });
  res.end('Method not allowed');
});

// ---------- housekeeping ----------

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) {
    if (now > bucket.resetAt + RATE_WINDOW_MS) rateBuckets.delete(key);
  }
  for (const [code, room] of rooms) {
    if (room.game && room.status === 'playing') {
      if (A.tick(room.game)) broadcast(room);
      if (room.game.winner) room.status = 'over';
    }
    if (!room.clients || room.clients.size === 0) {
      if (now - room.updatedAt > ROOM_TTL_MS) rooms.delete(code);
    }
  }
}, 1000);

// ---------- startup ----------

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const net of ifaces[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push({ name, address: net.address });
    }
  }
  return out;
}

function printBanner(port) {
  const addrs = lanAddresses();
  const line = '='.repeat(58);
  console.log('');
  console.log(line);
  console.log('  BRESERKER  ·  ready');
  console.log('  Boards    :  ' + Maps.list().map(m => m.name).join(', '));
  console.log(line);
  console.log('');
  if (process.env.RENDER_EXTERNAL_URL) {
    console.log('  Public address :  ' + process.env.RENDER_EXTERNAL_URL);
  }
  console.log('  On this laptop :  http://localhost:' + port);
  if (addrs.length) {
    for (const a of addrs) {
      console.log('  On the wifi    :  http://' + a.address + ':' + port + '   (' + a.name + ')');
    }
  } else {
    console.log('  On the wifi    :  no wifi network found - connect to wifi first');
  }
  console.log('');
  console.log('  Friends on the same wifi can open the wifi address.');
  console.log('  Deployed? Share the public URL instead, it works anywhere.');
  console.log('  Keep this window open while you play. Press Ctrl+C to stop.');
  console.log('');
  console.log(line);
  console.log('');
}

function listen(port, attempt) {
  server.once('error', err => {
    if (err.code === 'EADDRINUSE' && attempt < 10) {
      console.log('Port ' + port + ' is busy, trying ' + (port + 1) + '...');
      listen(port + 1, attempt + 1);
    } else {
      console.error('Could not start the server:', err.message);
      process.exit(1);
    }
  });
  server.listen(port, '0.0.0.0', () => printBanner(port));
}

listen(PORT, 0);
