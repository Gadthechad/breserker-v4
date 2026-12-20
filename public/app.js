'use strict';

/* BRESERKER client. Plain JS, no build step. */

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Reduced motion is respected everywhere: no walk, no tumble, no flying
// coins, but the sound cues stay.
const REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
function cue(name, opts) {
  try {
    if (!window.SFX) return;
    window.__cues = window.__cues || {};
    window.__cues[name] = (window.__cues[name] || 0) + 1;
    SFX.play(name, opts);
  } catch (e) {}
}

const S = {
  snap: null,
  session: null,
  color: '',
  tab: 'players',
  lastEventId: 0,
  lastMoveSeq: 0,
  trade: { toId: null, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 0, wantCards: 0, counterOf: null },
  lastRoll: null,
  moneyShown: {},
  es: null,
  pollTimer: null,
  watchdog: null,
  animating: false,
  queue: [],
  hold: {},
  playing: false,
  draining: false,
  tileEls: [],
  tokenEls: {},
  boardBuiltFor: null
};

const SETTINGS_META = [
  { key: 'doubleRentFullSet', title: 'x2 rent on a full country', sub: 'Own every city in a country and the base rent doubles before any houses.', type: 'toggle' },
  { key: 'vacationCash', title: 'Vacation cash', sub: 'Taxes and bank payments collect on Vacation. Whoever lands there takes the pot.', type: 'toggle' },
  { key: 'auction', title: 'Auction', sub: 'If someone declines a property, it goes to the highest bidder.', type: 'toggle' },
  { key: 'noRentInPrison', title: "Don't collect rent while in prison", sub: 'No rent is paid on property whose owner is in prison.', type: 'toggle' },
  { key: 'mortgage', title: 'Mortgage', sub: 'Mortgage a property for 50% of its cost. No rent while mortgaged.', type: 'toggle' },
  { key: 'evenBuild', title: 'Even build', sub: 'Houses and hotels must be built and sold evenly within a set.', type: 'toggle' },
  { key: 'startingCash', title: 'Starting cash', sub: 'How much money everyone starts with.', type: 'cash' },
  { key: 'randomizeOrder', title: 'Randomize player order', sub: 'Shuffle the turn order when the game begins.', type: 'toggle' },
  { key: 'turnTimer', title: 'Turn timer', sub: 'Auto-plays the turn when the clock runs out. Off by default.', type: 'timer' }
];
const CASH_OPTIONS = [1000, 1500, 2000, 2500, 3000, 5000, 10000];
const TIMER_OPTIONS = [{ v: 0, label: 'Off' }, { v: 30, label: '30s' }, { v: 60, label: '60s' }, { v: 120, label: '2 min' }];

/* ---------------- boot ---------------- */

function boot() {
  S.color = localStorage.getItem('landlord.color') || '';
  const nameInput = $('#name-input');
  nameInput.value = localStorage.getItem('landlord.name') || '';

  const params = new URLSearchParams(location.search);
  const roomFromLink = (params.get('room') || '').toUpperCase().slice(0, 5);
  if (roomFromLink) $('#code-input').value = roomFromLink;

  nameInput.addEventListener('input', () => {
    localStorage.setItem('landlord.name', nameInput.value.trim());
    paintHomeSwatches();
  });
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-create').click(); });

  $('#btn-create').addEventListener('click', createRoom);
  $('#btn-join').addEventListener('click', () => joinRoom($('#code-input').value));
  $('#code-input').addEventListener('input', e => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  });
  $('#code-input').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom($('#code-input').value); });

  $('#btn-copy').addEventListener('click', copyInvite);
  const markRoom = $('#mark-room');
  if (markRoom) markRoom.addEventListener('click', copyInvite);
  $('#btn-start').addEventListener('click', () => post('start'));
  $('#lobby-leave').addEventListener('click', leaveRoom);
  $('#btn-side').addEventListener('click', () => { S.tab = 'trade'; renderGame(); toggleSideSheet(true); });
  $('#btn-chat').addEventListener('click', () => { S.tab = 'log'; renderGame(); toggleSideSheet(true); });
  const chatTop = $('#btn-chat-top');
  if (chatTop) chatTop.addEventListener('click', () => { S.tab = 'log'; renderGame(); toggleSideSheet(true); });
  const leaveBtn = $('#btn-leave-game');
  if (leaveBtn) leaveBtn.addEventListener('click', () => {
    // one tap asks, the second tap leaves: a mis-tap must not end your seat
    const row = leaveBtn.parentNode;
    if (!row.classList.contains('confirming')) {
      row.classList.add('confirming');
      leaveBtn.setAttribute('aria-label', 'Tap again to leave');
      toast('Tap the door again to leave. Your seat becomes a bot.');
      setTimeout(() => row.classList.remove('confirming'), 6000);
      return;
    }
    row.classList.remove('confirming');
    const code = S.snap ? S.snap.code : '';
    post('leave').then(() => {
      // the seat is a bot now: go back to the door with the code still in hand
      localStorage.removeItem('landlord.session');
      S.snap = null; S.session = null;
      if (S.es) { try { S.es.close(); } catch (e) {} S.es = null; }
      setScreen('home');
      const inp = $('#code-input');
      if (inp && code) inp.value = code;
      toast('You left. The bots keep the table going - code ' + code + '.');
    });
  });
  const helpBtn = $('#btn-help');
  if (helpBtn) helpBtn.addEventListener('click', () => { S.tab = 'help'; renderGame(); toggleSideSheet(true); });
  $('#side-sheet').addEventListener('click', e => { if (e.target.id === 'side-sheet') toggleSideSheet(false); });
  // Three ways out of the side sheet, because a panel you cannot close is a
  // trap: the X in its tab row, a tap on the dimmed backdrop, and Escape.
  const sheetX = $('#sheet-close');
  if (sheetX) sheetX.addEventListener('click', () => toggleSideSheet(false));
  const sheetBack = $('#sheet-backdrop');
  if (sheetBack) sheetBack.addEventListener('click', () => toggleSideSheet(false));
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    const sheet = $('#side-sheet');
    if (sheet && sheet.classList.contains('open')) { toggleSideSheet(false); return; }
    if (S.modalKind) closeModal();
  });
  const rulesBtn = $('#btn-rules');
  if (rulesBtn) rulesBtn.addEventListener('click', openRules);
  const menuBtn = $('#btn-sheet');
  if (menuBtn) menuBtn.addEventListener('click', openMenu);

  $('#tabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    const sheet = $('#side-sheet');
    // tapping the tab you are already on closes the sheet
    if (sheet && sheet.classList.contains('open') && S.tab === b.dataset.tab) {
      toggleSideSheet(false);
      return;
    }
    S.tab = b.dataset.tab;
    renderGame();
  });

  $('#board').addEventListener('click', e => {
    const tile = e.target.closest('.tile');
    if (tile) openTile(Number(tile.dataset.i));
  });

  $('#action-bar').addEventListener('click', onActionClick);

  // Tap the dice to roll, the way you would on a table. The dice are a real
  // <button>, so the tap lands on every phone and Enter/Space work on a
  // keyboard. renderDice() disables it when the roll is not yours.
  const diceBox = $('#center-dice');
  if (diceBox) {
    diceBox.addEventListener('click', () => {
      if (diceBox.disabled) return;
      const g = S.snap && S.snap.game;
      if (!g || g.turnPlayerId !== S.snap.you) return;
      if (g.phase !== 'roll' && g.phase !== 'jail') return;
      diceBox.classList.add('pressed');
      setTimeout(() => diceBox.classList.remove('pressed'), 180);
      post('game', { action: 'roll' });
    });
  }

  // Tap a player in the strip under the board for their holdings.
  const bar = $('#players-bar');
  if (bar) {
    bar.addEventListener('click', e => {
      const it = e.target.closest('[data-player]');
      if (it) openHoldings(it.dataset.player);
    });
  }

  // A name is required before entering: the buttons stay disabled until there
  // is one, so nobody ends up in a game called after a browser autofill.
  const nameEl = $('#name-input');
  if (nameEl) {
    const hint = $('#home-hint');
    const hintDefault = hint ? hint.textContent : '';
    const gate = () => {
      const ok = !!nameEl.value.trim();
      const c = $('#btn-create'), j = $('#btn-join');
      if (c) c.disabled = !ok;
      if (j) j.disabled = !ok;
      if (hint) hint.textContent = ok ? hintDefault : 'Type a name first, then create or join.';
    };
    nameEl.addEventListener('input', gate);
    gate();
  }

  // sound on/off, remembered between sessions
  const muteBtn = $('#btn-mute');
  if (muteBtn && window.SFX) {
    const paint = () => {
      const m = SFX.isMuted();
      muteBtn.classList.toggle('muted', m);
      muteBtn.setAttribute('aria-pressed', m ? 'true' : 'false');
      muteBtn.setAttribute('aria-label', m ? 'Sound off' : 'Sound on');
    };
    paint();
    muteBtn.addEventListener('click', () => { SFX.toggle(); paint(); });
    document.addEventListener('sfx-mute', paint);
  }
  // one soft click under every button press that does not have its own sound
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.id === 'center-dice' || b.id === 'btn-mute') return;
    cue('click');
  }, true);

  const saved = loadSession();
  if (saved) resume(saved);
  else { setScreen('home'); paintHomeSwatches(); }

  window.addEventListener('resize', () => { lockBoardBox(); }, { passive: true });
  window.addEventListener('orientationchange', () => { setTimeout(lockBoardBox, 220); }, { passive: true });
  setInterval(tickClock, 1000);
}

function loadSession() {
  try {
    const raw = localStorage.getItem('landlord.session');
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !s.code || !s.playerId || !s.token) return null;
    return s;
  } catch (e) { return null; }
}

function saveSession(s) {
  S.session = s;
  localStorage.setItem('landlord.session', JSON.stringify(s));
}

function clearSession() {
  S.session = null;
  localStorage.removeItem('landlord.session');
}

async function resume(saved) {
  try {
    const r = await fetch('/api/rejoin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: saved.code, playerId: saved.playerId, token: saved.token })
    });
    if (!r.ok) { clearSession(); setScreen('home'); paintHomeSwatches(); return; }
    saveSession({ code: saved.code, playerId: saved.playerId, token: saved.token });
    connect();
  } catch (e) {
    setScreen('home');
    paintHomeSwatches();
  }
}

function setScreen(which) {
  ['home', 'lobby', 'game'].forEach(n => {
    const el = $('#screen-' + n);
    if (el) el.classList.toggle('active', n === which);
  });
}

/* ---------------- home ---------------- */

const FALLBACK_COLORS = ['#a3d34a', '#f2c744', '#f2852f', '#d9534f', '#4a90d9', '#5cc9e8', '#17998a', '#4fbf4f', '#a87b5c', '#d64f9e', '#8a4a5c', '#8b6ce0'];

function palette() {
  return (S.snap && S.snap.colors) || FALLBACK_COLORS;
}

function paintHomeSwatches() {
  const wrap = $('#home-swatches');
  if (!wrap) return;
  const colors = palette();
  if (!S.color || colors.indexOf(S.color) === -1) S.color = colors[0];
  wrap.innerHTML = colors.map(c => {
    const cls = ['swatch'];
    if (c === S.color) cls.push('sel');
    return '<button class="' + cls.join(' ') + '" data-color="' + c + '" style="background:' + c + '" aria-label="colour"></button>';
  }).join('');
  wrap.onclick = e => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    S.color = b.dataset.color;
    localStorage.setItem('landlord.color', S.color);
    paintHomeSwatches();
  };
}

function homeError(msg) {
  const h = $('#home-hint');
  h.textContent = msg;
  h.classList.add('error-text');
  clearTimeout(homeError.t);
  homeError.t = setTimeout(() => {
    h.textContent = 'Everyone opens the same link, or types the same room code.';
    h.classList.remove('error-text');
  }, 4500);
}

async function createRoom() {
  const name = ($('#name-input').value || '').trim() || 'Host';
  try {
    const r = await fetch('/api/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, color: S.color })
    });
    const data = await r.json();
    if (!r.ok) { homeError(data.error || 'Could not create the room.'); return; }
    localStorage.setItem('landlord.name', name);
    saveSession({ code: data.code, playerId: data.playerId, token: data.token });
    connect();
  } catch (e) {
    homeError('Could not reach the server.');
  }
}

async function joinRoom(codeRaw) {
  const code = String(codeRaw || '').trim().toUpperCase();
  if (code.length < 4) { homeError('Type the room code first.'); return; }
  const name = ($('#name-input').value || '').trim() || 'Player';
  try {
    const r = await fetch('/api/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name, color: S.color })
    });
    const data = await r.json();
    if (!r.ok) { homeError(data.error || 'Could not join that room.'); return; }
    localStorage.setItem('landlord.name', name);
    saveSession({ code: data.code, playerId: data.playerId, token: data.token });
    connect();
  } catch (e) {
    homeError('Could not reach the server.');
  }
}

/* ---------------- network ---------------- */

function connect() {
  closeNetwork();
  const s = S.session;
  if (!s) { setScreen('home'); return; }
  const url = '/api/stream?code=' + encodeURIComponent(s.code) + '&playerId=' + encodeURIComponent(s.playerId) + '&token=' + encodeURIComponent(s.token);
  let opened = false;
  const es = new EventSource(url);
  S.es = es;
  es.onopen = () => { opened = true; };
  es.onmessage = ev => {
    opened = true;
    clearTimeout(S.reconnectTimer);
    stopPolling();
    try { applySnapshot(JSON.parse(ev.data)); } catch (e) {}
  };
  es.onerror = () => {
    // Either the host dropped the stream or it is stuck reconnecting: keep the
    // game live by polling until the stream comes back.
    if (es.readyState === EventSource.CLOSED) { startPolling(); return; }
    clearTimeout(S.reconnectTimer);
    S.reconnectTimer = setTimeout(() => {
      if (es.readyState !== EventSource.OPEN) startPolling();
    }, 6000);
  };
  // Some hosts buffer event streams. If nothing arrives quickly, poll instead.
  S.watchdog = setTimeout(() => { if (!opened) startPolling(); }, 6000);
}

function closeNetwork() {
  clearTimeout(S.reconnectTimer);
  if (S.es) { try { S.es.close(); } catch (e) {} S.es = null; }
  if (S.watchdog) { clearTimeout(S.watchdog); S.watchdog = null; }
  stopPolling();
}

function startPolling() {
  if (S.pollTimer || !S.session) return;
  pollOnce();
  S.pollTimer = setInterval(pollOnce, 2000);
}

function stopPolling() {
  if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; }
}

async function pollOnce() {
  if (!S.session) return;
  const s = S.session;
  try {
    const r = await fetch('/api/state?code=' + encodeURIComponent(s.code) + '&playerId=' + encodeURIComponent(s.playerId) + '&token=' + encodeURIComponent(s.token));
    if (r.status === 401) { clearSession(); closeNetwork(); setScreen('home'); paintHomeSwatches(); return; }
    if (r.ok) applySnapshot(await r.json());
  } catch (e) {}
}

async function post(type, data) {
  if (!S.session) return null;
  const body = { code: S.session.code, playerId: S.session.playerId, token: S.session.token, type, data: data || {} };
  try {
    const r = await fetch('/api/action', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const res = await r.json();
    if (!res.ok && res.error) toast(res.error, true);
    return res;
  } catch (e) {
    toast('Lost the connection. Retrying...', true);
    return null;
  }
}

function applySnapshot(snap) {
  const prev = S.snap;
  S.snap = snap;
  if (!S.session) return;
  if (snap.status === 'lobby') setScreen('lobby');
  else setScreen('game');

  const g = snap.game;
  if (g) {
    // A game we have not rendered before (page load, reconnect, new game):
    // adopt its history instead of replaying old moves and toasts.
    // The game's own id, not the log: the log is capped at 300 lines, so its
    // first id changes mid-game and every snapshot after that looked like a
    // brand new game, which skipped all animation.
    const gameKey = g.gameId || ('t' + (g.startedAt || 0));
    const freshGame = !prev || !prev.game || S.gameKey !== gameKey;
    S.gameKey = gameKey;
    if (freshGame) {
      S.lastEventId = g.lastEvent ? g.lastEvent.id : 0;
      S.lastMoveSeq = g.lastMove ? g.lastMove.seq : 0;
      S.animating = false;
      S.queue = [];
      S.hold = {};
      S.playing = false;
      S.draining = false;
    } else {
      // One ordered queue of everything that happened since the last
      // snapshot: events and moves interleaved by their id, so a roll plays
      // its dice, then the walk, then the card, then the card's own move.
      const events = (g.events && g.events.length) ? g.events : (g.lastEvent ? [g.lastEvent] : []);
      const moves = (g.moves && g.moves.length) ? g.moves : (g.lastMove ? [g.lastMove] : []);
      const items = [];
      events.forEach(ev => { if (ev.id > S.lastEventId) { items.push({ t: 'e', id: ev.id, ev }); S.lastEventId = ev.id; } });
      moves.forEach(m => { if (m.seq > S.lastMoveSeq) { items.push({ t: 'm', id: m.seq, m }); S.lastMoveSeq = m.seq; } });
      items.sort((a, b) => a.id - b.id);
      S.hold = S.hold || {};
      items.forEach(it => {
        if (it.t === 'm') { S.hold[it.m.playerId] = it.m.from; }
        S.queue.push(it);
      });
      if (items.length) { S.playing = true; drainQueue(); }
    }
  }
  render();
}

/* Playback: the board shows the previous state until the queue is empty, so a
   token never jumps to its destination and then walks back to it. */
function drainQueue() {
  if (S.draining) return;
  const q = S.queue || [];
  if (!q.length) {
    if (S.playing) { S.playing = false; renderGame(); }
    return;
  }
  const it = q[0];
  if (it.t === 'e') {
    q.shift();
    handleEvent(it.ev);
    drainQueue();
    return;
  }
  S.draining = true;
  animateMove(it.m, () => {
    q.shift();
    delete S.hold[it.m.playerId];
    S.draining = false;
    drainQueue();
  });
}

/* ---------------- render ---------------- */

function render() {
  if (!S.snap) return;
  if (S.snap.status === 'lobby') renderLobby();
  else renderGame();
}

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

function avatarHtml(p, cls) {
  return '<div class="' + (cls || 'avatar') + '" style="background:' + p.color + '">' + esc((p.name || '?').slice(0, 1).toUpperCase()) + '</div>';
}

function renderLobby() {
  const snap = S.snap;
  const isHost = snap.you === snap.hostId;
  $('#lobby-code').textContent = snap.code;
  const linkEl = $('#lobby-link');
  if (linkEl) linkEl.value = location.origin + '/?room=' + snap.code;
  $('#lobby-count').textContent = snap.players.length;

  const host = snap.players.find(p => p.id === snap.hostId);
  $('#lobby-waiting').textContent = isHost
    ? 'You are the host'
    : 'Waiting for ' + (host ? host.name : 'the host');

  $('#lobby-players').innerHTML = snap.players.map(p => {
    const tags = [];
    if (p.bot) tags.push('<span class="pill bot">Bot</span>');
    if (p.id === snap.hostId) tags.push('<span class="pill">Host</span>');
    if (p.id === snap.you) tags.push('<span class="pill you">You</span>');
    if (!p.connected && !p.bot) tags.push('<span class="pill grey">Away</span>');
    const kick = isHost && p.id !== snap.you
      ? '<button class="icon-btn" data-kick="' + p.id + '" title="Remove" style="width:30px;height:30px;font-size:14px">×</button>'
      : '';
    return '<div class="player-row">' + avatarHtml(p) +
      '<div class="player-name">' + esc(p.name) + '</div>' + tags.join('') + kick + '</div>';
  }).join('');

  $('#lobby-players').querySelectorAll('[data-kick]').forEach(b => {
    b.onclick = () => post('kick', { playerId: b.dataset.kick });
  });
  const addBot = $('#btn-add-bot');
  if (addBot) {
    addBot.classList.toggle('hidden', !isHost);
    addBot.disabled = snap.players.length >= 8;
    addBot.onclick = () => post('bot', { add: true });
  }

  renderMapPicker();
  renderSettings();

  const startBtn = $('#btn-start');
  startBtn.classList.toggle('hidden', !isHost);
  startBtn.disabled = snap.players.length < 2;
  $('#lobby-hint').textContent = isHost
    ? (snap.players.length < 2 ? 'One more player and you can start.' : 'Everyone in? Start the game.')
    : 'The host starts the game when everyone is in.';
}

/* Flat line art, one glyph per board, drawn at 44px inside the card. An
   unknown icon name falls back to a plain map glyph so a new board file can
   never leave an empty card. */
const MAP_ART = {
  globe: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">' +
    '<circle cx="24" cy="24" r="15"/><ellipse cx="24" cy="24" rx="6.6" ry="15"/>' +
    '<path d="M9.4 24h29.2M12.6 16.6h22.8M12.6 31.4h22.8"/></svg>',
  pyramids: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M4 37h40"/><path d="M16 37L25.5 14 35 37"/><path d="M25.5 37 33 22.5 40 37"/>' +
    '<path d="M11.5 37 17.5 26"/></svg>',
  map: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M6 12l11-4 14 5 11-4v28l-11 4-14-5-11 4z"/><path d="M17 8v28M31 13v28"/></svg>'
};

function renderMapPicker() {
  const snap = S.snap;
  const isHost = snap.you === snap.hostId;
  const wrap = $('#map-picker');
  if (!wrap) return;
  const maps = snap.maps || [];
  const owner = $('#map-owner');
  if (owner) owner.textContent = isHost ? 'Tap to change' : 'Host picks';
  const chosen = maps.find(m => m.id === snap.mapId) || null;
  wrap.innerHTML = '<div class="map-cards">' + maps.map(m => {
    const on = m.id === snap.mapId;
    return '<button class="map-card' + (on ? ' on' : '') + (isHost ? '' : ' locked') + '" data-map="' + esc(m.id) + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<span class="map-art">' + (MAP_ART[m.icon] || MAP_ART.map) + '</span>' +
      '<span class="map-name">' + esc(m.name) + '</span>' +
      '<span class="map-sub">' + esc(m.tagline || '') + '</span>' +
      (on ? '<span class="map-tick" aria-hidden="true">\u2713</span>' : '') +
      '</button>';
  }).join('') + '</div>' +
    (chosen && chosen.pricingNote ? '<p class="map-note">' + esc(chosen.pricingNote) + '</p>' : '');
  wrap.querySelectorAll('[data-map]').forEach(b => {
    b.onclick = () => { if (isHost) post('map', { mapId: b.dataset.map }); };
  });
}

function renderSettings() {
  const snap = S.snap;
  const s = snap.settings;
  const isHost = snap.you === snap.hostId;
  const wrap = $('#settings-list');
  $('#settings-owner').textContent = isHost ? 'Tap to change' : 'Host only';

  wrap.innerHTML = SETTINGS_META.map(meta => {
    let control = '';
    if (meta.type === 'toggle') {
      control = '<button class="switch ' + (s[meta.key] ? 'on' : '') + (isHost ? '' : ' disabled') + '" data-toggle="' + meta.key + '" aria-label="' + esc(meta.title) + '"></button>';
    } else if (meta.type === 'cash') {
      const opts = CASH_OPTIONS.slice();
      if (opts.indexOf(s.startingCash) === -1) opts.push(s.startingCash);
      opts.sort((a, b) => a - b);
      control = '<select class="select" data-select="startingCash"' + (isHost ? '' : ' disabled') + '>' +
        opts.map(v => '<option value="' + v + '"' + (s.startingCash === v ? ' selected' : '') + '>$' + v + '</option>').join('') +
        '</select>';
    } else {
      control = '<select class="select" data-select="turnTimer"' + (isHost ? '' : ' disabled') + '>' +
        TIMER_OPTIONS.map(o => '<option value="' + o.v + '"' + (s.turnTimer === o.v ? ' selected' : '') + '>' + o.label + '</option>').join('') +
        '</select>';
    }
    return '<div class="setting' + (isHost ? '' : ' locked') + '">' +
      '<div class="setting-text"><div class="setting-title">' + esc(meta.title) + '</div>' +
      '<div class="setting-sub">' + esc(meta.sub) + '</div></div>' + control + '</div>';
  }).join('');

  wrap.querySelectorAll('[data-toggle]').forEach(btn => {
    btn.onclick = () => {
      if (!isHost) return;
      const key = btn.dataset.toggle;
      const next = {};
      next[key] = !snap.settings[key];
      post('settings', { settings: next });
    };
  });
  wrap.querySelectorAll('[data-select]').forEach(sel => {
    sel.onchange = () => {
      if (!isHost) return;
      const next = {};
      next[sel.dataset.select] = Number(sel.value);
      post('settings', { settings: next });
    };
  });
}

/* ---------------- event effects ---------------- */

function handleEvent(ev) {
  if (!S.snap) return;
  const me = S.snap.you;
  const nameOf = id => {
    const p = S.snap.players.find(x => x.id === id);
    return p ? p.name : 'Someone';
  };
  switch (ev.kind) {
    case 'roll':
      tumbleDice();
      break;
    case 'rent':
      cue('rent');
      flyRent(ev.playerId, ev.toId);
      break;
    case 'build':
      cue('build');
      popHouse(ev.tileIdx);
      break;
    case 'card':
      cue('card');
      // the pill from the build he liked: a small marker on the board while
      // the card plays, so the eye finds it before the text bubble arrives
      if (S.snap && S.snap.game && ev.playerId === S.snap.you) showCardPill(ev.deck);
      // only the player who drew it gets the bubble; everyone else reads the log
      if (ev.playerId === me) showCardBubble(ev.deck, ev.text);
      break;
    case 'buyok':
      cue('buy');
      toast('Bought.');
      break;
    case 'auctionwon':
      toast(nameOf(ev.playerId) + ' wins the auction for $' + ev.amount + '.');
      break;
    case 'trade':
      if (ev.toId === me) toast(nameOf(ev.playerId) + ' wants to trade with you.');
      break;
    case 'tradeaccepted':
      toast('Trade done.');
      break;
    case 'tradedeclined':
      toast('Trade declined.');
      break;
    case 'bankrupt':
      toast(nameOf(ev.playerId) + ' is bankrupt.', true);
      break;
    case 'jail':
      cue('door');
      if (ev.playerId === me) toast('You are in Prison. Roll doubles or pay the fine.');
      break;
    case 'gopass':
      cue('coin');
      if (ev.playerId === me) toast('+$' + (S.snap.game ? S.snap.game.map.goSalary : 200) + ' for passing Start');
      break;
  }
}

/* A toast covers no tile. It sits inside the board's hollow, just under the
   top row of tiles, where nothing else is drawn; if that band is too tight it
   drops to just above the sheet instead, which is also clear of the tiles. */
function placeToast() {
  // The toast is an absolutely positioned overlay inside the board's hollow
  // (see .board-center .toast). It never takes part in layout, so there is
  // nothing to measure here.
  const t = $('#toast');
  if (!t) return;
  t.style.top = '';
  t.style.bottom = '';
  t.classList.remove('above');
}

let toastTimer = null;
function toast(msg, isError) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', !!isError);
  placeToast();
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* The card is a small bubble next to the board, not a full-screen sheet: it
   says what the card said, it has an X, and it never covers the board. */
let cardTimer = null;
function showCardPill(deck) {
  const board = $('#board');
  if (!board) return;
  let el = $('#card-pill');
  if (!el) { el = document.createElement('div'); el.id = 'card-pill'; board.appendChild(el); }
  el.className = 'card-pill ' + (deck === 'surprise' ? 'surprise' : 'treasure');
  el.textContent = deck === 'surprise' ? 'Surprise' : 'Treasure';
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}

function showCardBubble(deck, text) {
  const board = $('#board');
  if (!board) return;
  let el = $('#card-bubble');
  if (!el) {
    el = document.createElement('div');
    el.id = 'card-bubble';
    el.className = 'card-bubble';
    board.appendChild(el);
  }
  const label = deck === 'surprise' ? 'Surprise' : 'Treasure';
  el.innerHTML = '<div class="cb-head"><span class="cb-deck">' + esc(label) + '</span>' +
    '<button class="cb-x" aria-label="Close">\u00d7</button></div>' +
    '<div class="cb-text">' + esc(text) + '</div>';
  el.querySelector('.cb-x').onclick = () => el.classList.remove('show');
  // the bubble belongs in the empty middle of the board: anchoring it beside
  // the drawn tile covered the ring tiles on the left column
  const layout = boardLayout();
  el.classList.add('show');
  if (layout) {
    const ringX = layout.tiles[0] ? layout.tiles[0].w : 60;
    const ringY = layout.tiles[0] ? layout.tiles[0].h : 60;
    const innerW = layout.w - ringX * 2, innerH = layout.h - ringY * 2;
    el.style.width = Math.max(140, Math.min(232, innerW - 12)) + 'px';
    const bw = el.offsetWidth || 210;
    const bh = el.offsetHeight || 72;
    const x = Math.max(ringX + 6, Math.min(layout.w - ringX - bw - 6, (layout.w - bw) / 2));
    // below the dice, so the roll stays visible while the card is up
    const dice = $('#center-dice');
    const dr = dice ? dice.getBoundingClientRect() : null;
    const board = $('#board').getBoundingClientRect();
    let y = dr ? (dr.bottom - board.top + 8) : (ringY + 6);
    if (y + bh > layout.h - ringY - 6) y = Math.max(ringY + 6, (dr ? dr.top - board.top - bh - 8 : ringY + 6));
    el.style.left = x + 'px';
    el.style.top = Math.max(ringY + 6, Math.min(layout.h - ringY - bh - 6, y)) + 'px';
  } else {
    el.style.left = '50%';
    el.style.top = '12px';
    el.style.transform = 'translateX(-50%)';
  }
  clearTimeout(cardTimer);
  cardTimer = setTimeout(() => el.classList.remove('show'), 9000);
}

// a test hook: draw the bubble for a named card without waiting for the dice
window.__debugCard = (deck, text) => showCardBubble(deck, text);

function showCard(deck, text, who) {
  openModal('card',
    '<div class="flip-wrap"><div class="flip-inner">' +
    '<div class="modal-head"><div style="flex:1"><div class="modal-title">' + (deck === 'treasure' ? 'Treasure' : 'Surprise') + '</div>' +
    '<div class="modal-sub">' + esc(who) + '</div></div></div>' +
    '<div class="card-face ' + (deck === 'treasure' ? 'treasure' : 'surprise') + '">' + esc(text) + '</div>' +
    '</div></div>' +
    '<button class="btn primary big" id="card-ok">Got it</button>');
  $('#card-ok').onclick = () => { clearTimeout(cardTimer); closeModal(); };
  clearTimeout(cardTimer);
  cardTimer = setTimeout(() => { if (S.modalKind === 'card') closeModal(); }, 6000);
}

/* ---------------- clock ---------------- */

function tickClock() {
  if (!S.snap || !S.snap.game) return;
  const g = S.snap.game;
  const ring = $('#turn-pill');
  if (g.deadline) {
    const left = Math.max(0, Math.round((g.deadline - Date.now()) / 1000));
    if (ring && ring.dataset.base) {
      const m = Math.floor(left / 60), sec = left % 60;
      ring.textContent = m + ':' + (sec < 10 ? '0' : '') + sec;
    }
  } else if (ring && ring.dataset.base) {
    ring.textContent = '--';
  }
  const auctionClock = $('#auction-clock');
  if (auctionClock && g.auction) {
    auctionClock.textContent = Math.max(0, Math.round((g.auction.endsAt - Date.now()) / 1000)) + 's';
  }
}

/* ---------------- game screen ---------------- */

const GROUP_FALLBACK = {
  airport: '#cfc7e8',
  utility: '#8fe3c4',
  treasure: '#ffb35c',
  surprise: '#8b5cff',
  tax: '#ff7a7a'
};
const SVG = {
  // Start: two bold chevrons, the way the real board points you round
  go: '<svg viewBox="0 0 24 24" fill="none" stroke="#8ff05a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 4.5L12 12l-6.5 7.5"/><path d="M12.5 4.5L19 12l-6.5 7.5"/></svg>',
  // Prison: a dark cell with vertical bars, inside the passing-by lane
  jail: '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="2.4" fill="#171331"/><rect x="4.4" y="4.4" width="1.7" height="15.2" fill="#cfc9ea"/><rect x="8.2" y="4.4" width="1.7" height="15.2" fill="#cfc9ea"/><rect x="12" y="4.4" width="1.7" height="15.2" fill="#cfc9ea"/><rect x="15.8" y="4.4" width="1.7" height="15.2" fill="#cfc9ea"/><rect x="19.6" y="4.4" width="1.7" height="15.2" fill="#cfc9ea"/><rect x="2" y="2" width="20" height="2.2" fill="#3d3768"/></svg>',
  vacation: '<svg viewBox="0 0 24 24"><path d="M11 8.4c2.4-2.6 6.4-3 8.8 0-1.9-.9-3.9-.7-5.5.3 1.6.2 3 .9 4 2-2.1-.6-4.1-.2-5.5.9 1.3.6 2.2 1.6 2.8 2.8-1.8-1-3.8-1-5.5.1" fill="none" stroke="#5be08a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 9.8c-.5 3.5-.7 6.9.2 10.7" stroke="#d99a58" stroke-width="2.4" stroke-linecap="round" fill="none"/><path d="M6.5 21h11" stroke="#d99a58" stroke-width="2" stroke-linecap="round"/></svg>',
  airport: '<svg viewBox="0 0 24 24"><path d="M12 2c.9 0 1.6.8 1.6 1.7v5.4l7.4 4.3v2.2l-7.4-2.2v4.4l2.7 2v1.7L12 20.6l-4.3.9v-1.7l2.7-2v-4.4L3 15.6v-2.2l7.4-4.3V3.7C10.4 2.8 11.1 2 12 2z" fill="#eef1ff"/></svg>',
  // Water Company: a light-blue tap with a drop, not a lightning bolt
  utility: '<svg viewBox="0 0 24 24"><rect x="2.6" y="8.6" width="9.4" height="3.2" rx="1.2" fill="#8fd8ff"/><rect x="4.2" y="5.2" width="2" height="3.6" rx="0.8" fill="#8fd8ff"/><rect x="2.6" y="3.6" width="5.4" height="1.9" rx="0.95" fill="#8fd8ff"/><path d="M12 8.6h5.1a2.2 2.2 0 0 1 2.2 2.2v2.4h-2.9v-1.7H12z" fill="#8fd8ff"/><path d="M16.4 14.6c1.3 1.7 2 2.7 2 3.6a2 2 0 0 1-4 0c0-.9.7-1.9 2-3.6z" fill="#bfe9ff"/></svg>',
  // Premium Tax: a white diamond ring
  ring: '<svg viewBox="0 0 24 24"><circle cx="12" cy="15.2" r="5.2" fill="none" stroke="#ffffff" stroke-width="2.1"/><path d="M12 2.6l4.1 4.6L12 11.4 7.9 7.2z" fill="#ffffff"/><path d="M7.9 7.2h8.2" stroke="#cfc9ea" stroke-width="0.9"/></svg>',
  surprise: '<svg viewBox="0 0 24 24"><path d="M12 2.4c-4 0-7 2.8-7 6.3 0 .95.72 1.66 1.62 1.66s1.62-.71 1.62-1.66c0-1.75 1.6-3 3.76-3s3.76 1.25 3.76 3c0 1.55-.95 2.25-2.4 3.15-1.6 1-2.6 2-2.6 3.9v.6c0 .9.7 1.6 1.6 1.6s1.6-.7 1.6-1.6c0-1 .5-1.4 1.8-2.3 1.8-1.2 3.2-2.5 3.2-5.1 0-3.5-3-6.3-7-6.3z" fill="#ff6ba8"/><circle cx="12" cy="19.7" r="1.95" fill="#ff6ba8"/></svg>',
  treasure: '<svg viewBox="0 0 24 24"><rect x="2.6" y="9.2" width="18.8" height="11.6" rx="2.2" fill="#b46f1e"/><path d="M2.6 11.4a2.2 2.2 0 0 1 2.2-2.2h14.4a2.2 2.2 0 0 1 2.2 2.2V13H2.6z" fill="#f0a93c"/><rect x="2.6" y="13" width="18.8" height="1.7" fill="#7d470f"/><rect x="10" y="11.8" width="4" height="5.2" rx="1.1" fill="#ffe07a"/><circle cx="12" cy="14.1" r=".95" fill="#7d470f"/></svg>',
  tax: '<svg viewBox="0 0 24 24"><path d="M5 2.6h14v18.8l-2.35-1.65L14.3 21.4 12 19.75 9.7 21.4l-2.35-1.65L5 21.4z" fill="#ece7ff"/><rect x="7.8" y="6" width="8.4" height="1.7" rx=".85" fill="#7b6bb5"/><rect x="7.8" y="9.6" width="8.4" height="1.7" rx=".85" fill="#7b6bb5"/><rect x="7.8" y="13.2" width="5" height="1.7" rx=".85" fill="#7b6bb5"/></svg>',
  // Go to prison: one clean white mark, no red bars
  gotojail: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="12.4" height="18" rx="1.8" fill="none" stroke="#ffffff" stroke-width="2"/><path d="M6.6 3v18M10.2 3v18" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round"/><path d="M18.4 8.2l3 3.8-3 3.8" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
const CORNER_ICON = { go: SVG.go, jail: SVG.jail, vacation: SVG.vacation, gotojail: SVG.gotojail };
const KIND_ICON = { airport: SVG.airport, utility: SVG.utility, surprise: SVG.surprise, treasure: SVG.treasure, tax: SVG.tax };
// A tax square shows a percent sheet when it takes a share, a diamond ring
// when it takes a flat amount.
function kindIcon(t) {
  if (t.type === 'tax') return t.amount ? SVG.ring : SVG.tax;
  return KIND_ICON[t.type] || '';
}

// Same ring as Richup: Start top-left, then clockwise along the top,
// down the right side, right to left along the bottom, up the left side.
function tileGridPos(i) {
  if (i === 0) return { r: 1, c: 1 };
  if (i <= 9) return { r: 1, c: 1 + i };
  if (i === 10) return { r: 1, c: 11 };
  if (i <= 19) return { r: 1 + (i - 10), c: 11 };
  if (i === 20) return { r: 11, c: 11 };
  if (i <= 29) return { r: 11, c: 11 - (i - 20) };
  if (i === 30) return { r: 11, c: 1 };
  return { r: 11 - (i - 30), c: 1 };
}

function edgeClass(i) {
  if (i === 0 || i === 10 || i === 20 || i === 30) return 'corner';
  if (i < 10) return 'edge-top';
  if (i < 20) return 'edge-right';
  if (i < 30) return 'edge-bottom';
  return 'edge-left';
}

function buildBoardIfNeeded() {
  if (S.tileEls.length === 40) return;
  const board = $('#board');
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 40; i++) {
    const pos = tileGridPos(i);
    const el = document.createElement('div');
    el.className = 'tile ' + edgeClass(i);
    el.dataset.i = String(i);
    el.style.gridRow = String(pos.r);
    el.style.gridColumn = String(pos.c);
    frag.appendChild(el);
    S.tileEls[i] = el;
  }
  board.appendChild(frag);
  S.layout = null;
  const layer = $('#token-layer');
  if (layer) layer.innerHTML = '';
}

function groupColor(g, tile) {
  if (tile.group && g.groups && g.groups[tile.group]) return g.groups[tile.group].color;
  return GROUP_FALLBACK[tile.type] || '#3a2f5c';
}

// If an icon file will not load, the tile keeps a legible short code instead
// of turning into an empty square.
window.artFallback = function (img) {
  const code = img.getAttribute('data-code') || '?';
  const span = document.createElement('span');
  span.className = 'glyph';
  span.textContent = code;
  img.replaceWith(span);
};

function shortCode(name) {
  return String(name || '?').replace(/[^A-Za-z\u0600-\u06FF ]/g, '').split(/\s+/).filter(Boolean)
    .map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';
}

function tileArt(g, t) {
  const grp = t.group ? g.groups[t.group] : null;
  if (!grp) return null;
  const code = esc(shortCode(grp.name));
  if (grp.flag) {
    return '<img class="flag" src="/flags/' + esc(grp.flag) + '.svg" alt="" draggable="false"'
      + ' data-code="' + code + '" onerror="artFallback(this)">';
  }
  if (grp.icon) {
    if (grp.icon.indexOf('<svg') === 0) return '<span class="ico">' + grp.icon + '</span>';
    return '<span class="ico"><img class="art-img" src="/icons/' + esc(grp.icon) + '.svg" alt="" draggable="false"'
      + ' data-code="' + code + '" onerror="artFallback(this)"></span>';
  }
  return null;
}

function rgba(hex, a) {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6) return 'rgba(0,0,0,' + a + ')';
  const n = parseInt(h, 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}

const CORNER_LABEL = { go: 'START', jail: 'In Prison', vacation: 'Vacation', gotojail: 'Go to prison' };
function cornerLabel(type) { return CORNER_LABEL[type] || ''; }

function tileBgUrl(g, t) {
  const grp = t.group ? g.groups[t.group] : null;
  if (grp && grp.flag) return '/flags/' + grp.flag + '.svg';
  return '';
}

const SPECIAL_LABEL = { treasure: 'Treasure', surprise: 'Surprise', tax: 'Tax' };

// The price sits in a pill at the bottom of the tile. Unowned, it carries the
// country colour; owned, it fills with the owner's colour.
function pillColour(g, t, owner) {
  if (owner) return owner.color;
  if (t.type === 'property') return groupColor(g, t);
  if (t.type === 'airport') return '#cfc7e8';
  if (t.type === 'utility') return '#8fe3c4';
  if (t.type === 'tax') return '#c8555f';
  return null;
}

// White on a dark pill, near-black on a light one.
function readableOn(hex) {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6) return '#ffffff';
  const n = parseInt(h, 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 168 ? '#171128' : '#ffffff';
}

function updateTiles() {
  const g = S.snap.game;
  const cur = g.currency || '$';
  for (let i = 0; i < g.tiles.length; i++) {
    const t = g.tiles[i];
    const el = S.tileEls[i];
    if (!el) continue;
    const isCorner = (i === 0 || i === 10 || i === 20 || i === 30);
    const color = groupColor(g, t);
    const owner = t.owner ? g.players.find(p => p.id === t.owner) : null;
    el.className = 'tile ' + edgeClass(i) + ' k-' + t.type +
      (owner ? ' owned' : '') + (t.mortgaged ? ' mortgaged' : '') +
      (t.houses > 0 ? ' has-houses' : '') + (isCorner ? ' corner' : '');
    el.style.setProperty('--g', color);
    el.style.setProperty('--owner', owner ? owner.color : 'transparent');
    // a new building drops onto its tile instead of appearing
    S.houses = S.houses || {};
    const had = S.houses[i];
    if (had !== undefined && t.houses > had) {
      el.classList.remove('house-drop');
      void el.offsetWidth;
      el.classList.add('house-drop');
      cue('build');
      setTimeout(() => el.classList.remove('house-drop'), 360);
    }
    S.houses[i] = t.houses;

    let html = '';
    const bg = tileBgUrl(g, t);
    if (bg && !isCorner) html += '<div class="tbg" style="background-image:url(' + esc(bg) + ')"></div>';

    if (isCorner) {
      el.classList.add('c' + i);
      // Prison keeps its passing-by lane along the outer edge
      if (t.type === 'jail') html += '<div class="clane">Passing by</div>';
      html += '<div class="cico">' + (CORNER_ICON[t.type] || '') + '</div>';
      html += '<div class="clabel">' + esc(cornerLabel(t.type)) + '</div>';
      // The real board shows the money sitting on Vacation ("$550 on hold").
      if (t.type === 'vacation' && g.pot > 0) {
        html += '<div class="csub">' + esc(cur) + g.pot + '</div>';
      }
    } else {
      // only a country flag is a coin straddling the edge; every other kind
      // draws its icon flat inside the tile
      if (t.type === 'property') {
        const coin = tileArt(g, t) || '<span class="glyph">' + esc(shortCode(t.name)) + '</span>';
        html += '<div class="tflag">' + coin + '</div>';
      } else {
        html += '<div class="tico">' + kindIcon(t) + '</div>';
      }
      html += '<div class="tname"><span>' + esc(t.name) + '</span></div>';

      let price = '';
      if (t.price) price = t.price + '<i>' + esc(cur) + '</i>';
      else if (t.percent) price = t.percent + '<i>%</i>';
      else if (t.amount) price = t.amount + '<i>' + esc(cur) + '</i>';
      // An owned tile reads as owned first: it is tinted and carries no price
      // at all, the way the real board does it.
      if (price && !owner) {
        html += '<div class="tprice"><span>' + price + '</span></div>';
      }
    }

    if (t.houses > 0) {
      // One badge carrying the level, the way the real board does it: a house
      // glyph with x1..x4, and a different glyph once it becomes a hotel.
      html += '<div class="houses">' +
        (t.houses === 5 ? '<svg class="hotel" viewBox="0 0 14 12" aria-hidden="true">' +
          '<path d="M7 0.5 L13.2 5.1 V11.5 H0.8 V5.1 Z" fill="#ff5d6c"/>' +
          '<rect x="2.9" y="6.9" width="2.1" height="2.1" fill="#3a0f18"/>' +
          '<rect x="6" y="6.9" width="2.1" height="2.1" fill="#3a0f18"/>' +
          '<rect x="9.1" y="6.9" width="2.1" height="2.1" fill="#3a0f18"/>' +
          '<rect x="5.6" y="9.4" width="2.8" height="2.1" fill="#3a0f18"/>' +
          '</svg>' : '<i></i><b>&times;' + t.houses + '</b>') +
        '</div>';
    }
    if (t.mortgaged) html += '<div class="mort">M</div>';
    el.innerHTML = html;
  }
  fitTileNames();
}

/* No name is ever allowed to be cut. Start at the stylesheet size and step
   down until the whole word fits its box, so "San Francisco" and
   "Power Company" shrink instead of turning into "San Franc...". */
function fitOneName(box) {
  const span = box.querySelector('span');
  if (!span) return;
  span.style.fontSize = '';
  // measure the text itself, not the clamped box: on the side columns the
  // span is capped at the box height, which hides the overflow
  const prevMaxH = span.style.maxHeight;
  const prevMaxW = span.style.maxWidth;
  span.style.maxHeight = 'none';
  span.style.maxWidth = 'none';
  let size = parseFloat(getComputedStyle(span).fontSize) || 8;
  // deterministic pre-size: a long single word has no break opportunity, and
  // the measured loop can miss it, so cap by character count up front
  const chars = (span.textContent || '').trim().length;
  const vertical = getComputedStyle(span).writingMode.indexOf('vertical') === 0;
  if (chars > 0 && vertical) {
    // side columns: the name runs down the tile and may wrap into a second
    // column, so the cap allows two columns before it starts shrinking
    const room = box.clientHeight - 2;
    const cap = (room * 2) / (chars * 0.70);
    size = Math.max(3.0, Math.min(size, cap));
    span.style.fontSize = size + 'px';
  }
  // top and bottom rows may wrap onto a second line, which keeps a long name
  // like "Earnings Tax" at a readable size instead of shrinking it to a
  // single-line 3px whisper; the loop below stops as soon as it fits
  let guard = 0;
  const over = () => span.scrollHeight > box.clientHeight + 0.5 ||
                     span.scrollWidth > box.clientWidth + 0.5;
  while (over() && size > 2.6 && guard < 120) {
    size -= 0.2;
    span.style.fontSize = size + 'px';
    guard += 1;
  }
  span.style.maxHeight = prevMaxH;
  span.style.maxWidth = prevMaxW;
}

window.addEventListener('resize', () => {
  if (!S.snap || !S.snap.game) return;
  updateTiles();
  positionTokens();
});

let fitRetries = 0;
function fitTileNames() {
  const g = S.snap && S.snap.game;
  if (!g) return;
  let pending = false;
  for (let i = 0; i < g.tiles.length; i++) {
    const el = S.tileEls[i];
    if (!el) continue;
    const box = el.querySelector('.tname');
    if (!box) continue;
    // a hidden board measures zero: fitting then would leave every name at
    // the stylesheet size and clip the long ones
    if (box.clientWidth > 4) fitOneName(box);
    else pending = true;
  }
  if (pending && fitRetries < 90) {
    fitRetries += 1;
    requestAnimationFrame(fitTileNames);
  }
}

function faceHtml(p, cls) {
  return '<div class="' + (cls || 'face') + '" style="--pc:' + p.color + '"><i></i><i></i></div>';
}

function renderPlayersBar() {
  const snap = S.snap;
  const g = snap.game;
  const bar = $('#players-bar');
  if (!bar || !g) return;
  bar.classList.toggle('many', g.order.length > 4);
  // a six-seat cash row takes two rows on a narrow phone, so the board gives
  // up that height rather than letting the header slide off the top
  const scr = $('#screen-game');
  if (scr) scr.classList.toggle('many', g.order.length > 4);
  bar.innerHTML = g.order.map(id => {
    const p = g.players.find(x => x.id === id);
    if (!p) return '';
    const turn = g.turnPlayerId === p.id && g.phase !== 'over';
    return '<div class="pbar-item' + (turn ? ' turn' : '') + (p.bankrupt ? ' out' : '') + '" data-player="' + p.id + '">' +
      faceHtml(p) +
      '<span class="who">' + esc(p.name) + '</span>' +
      '<span class="cash' + (p.money < 0 ? ' neg' : '') + '" data-money="' + p.id + '">$' + p.money + '</span></div>';
  }).join('');
  animateMoneyBar(g);
}

/* The cash figure ticks up or down instead of jumping, the way the real
   game counts it out. The old value survives re-renders in S.moneyShown. */
function animateMoneyBar(g) {
  g.order.forEach(id => {
    const p = g.players.find(x => x.id === id);
    const el = document.querySelector('[data-money="' + id + '"]');
    if (!p || !el) return;
    const from = S.moneyShown[id];
    S.moneyShown[id] = p.money;
    if (from === undefined || from === p.money) return;
    const delta = p.money - from;
    const start = performance.now();
    const dur = 380;
    // a quiet tick under the count, the way a till counts out notes
    let lastTick = 0;
    const step = now => {
      const k = Math.min(1, (now - start) / dur);
      const ease = 1 - Math.pow(1 - k, 3);
      const v = Math.round(from + delta * ease);
      el.textContent = '$' + v;
      if (now - lastTick > 90) { lastTick = now; cue('tick', { rate: 1.5, gain: 0.35 }); }
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    // the delta, with its minus, floats under the chip and fades: the same
    // thing the reference does under its cash chips
    if (delta) floatMoney(id, delta);
  });
}

/* +$ / -$ floating up from a player's cash chip, green for money in, red for
   money out. It lives in its own fixed layer, so no parent style can recolour
   it, clip it or push the layout around. */
function floatMoney(playerId, delta) {
  const chip = document.querySelector('.pbar-item[data-player="' + playerId + '"]');
  if (!chip || !delta) return;
  const r = chip.getBoundingClientRect();
  if (!r.width) return;
  let layer = $('#float-layer');
  if (!layer) { layer = document.createElement('div'); layer.id = 'float-layer'; document.body.appendChild(layer); }
  const el = document.createElement('div');
  el.className = 'money-float ' + (delta > 0 ? 'up' : 'down');
  el.textContent = (delta > 0 ? '+$' : '-$') + Math.abs(delta);
  el.style.left = (r.left + r.width / 2) + 'px';
  el.style.top = (r.top - 4) + 'px';
  layer.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 1500);
}

/* Compute the board's box once, from the viewport and the heights that are
   now fixed, and set it as a CSS variable. Called on load, on resize and when
   the number of seats changes - never on an ordinary render, so a money tick
   or a new log line cannot move the board. */
function lockBoardBox() {
  const scr = $('#screen-game');
  if (!scr) return;
  const head = $('.game-head');
  const bar = $('.float-bar');
  const sheet = $('.sheet');
  const strip = $('#players-bar');
  const h = (el) => (el ? el.getBoundingClientRect().height : 0);
  const headH = head ? h(head) : 110;
  const below = h(bar) + h(sheet) + h(strip) + 24;
  const avail = window.innerHeight - headH - below;
  const width = scr.clientWidth || window.innerWidth;
  const size = Math.max(190, Math.min(width, avail));
  scr.style.setProperty('--board-max', Math.round(size) + 'px');
  boardLayout(true);
  if (S.snap && S.snap.game && !S.animating) positionTokens();
}

function watchBoard() {
  const board = $('#board');
  if (!board || typeof ResizeObserver === 'undefined' || S.boardObserver) return;
  S.boardObserver = new ResizeObserver(() => {
    // geometry changed under a walk: finish the walk first, then re-place
    if (S.animating) { setTimeout(() => { boardLayout(true); if (!S.animating) positionTokens(); }, 220); return; }
    boardLayout(true);
    if (S.snap && S.snap.game) positionTokens();
  });
  S.boardObserver.observe(board);
}

function ensureTokens() {
  const g = S.snap.game;
  const layer = $('#token-layer');
  if (!layer) return;
  const ids = g.players.map(p => p.id);
  Object.keys(S.tokenEls).forEach(id => {
    if (ids.indexOf(id) === -1) {
      if (S.tokenEls[id].parentNode) S.tokenEls[id].parentNode.removeChild(S.tokenEls[id]);
      delete S.tokenEls[id];
    }
  });
  g.players.forEach(p => {
    let el = S.tokenEls[p.id];
    if (!el) {
      el = document.createElement('div');
      el.className = 'token';
      el.dataset.pid = p.id;
      layer.appendChild(el);
      S.tokenEls[p.id] = el;
    }
    if (el.dataset.color !== p.color) {
      el.dataset.color = p.color;
      el.innerHTML = tokenSvg(p.color);
    }
    el.classList.toggle('out', !!p.bankrupt);
    el.classList.toggle('active', g.turnPlayerId === p.id && g.phase !== 'over');
  });
}

function positionTokens(skipId) {
  const g = S.snap.game;
  if (!g) return;
  const byTile = {};
  g.players.forEach(p => {
    // a player whose move has not played yet stands where they were
    const pos = (S.hold && S.hold[p.id] != null) ? S.hold[p.id] : p.pos;
    if (!byTile[pos]) byTile[pos] = [];
    byTile[pos].push(p);
  });
  Object.keys(byTile).forEach(posKey => {
    const group = byTile[posKey];
    const tileEl = S.tileEls[Number(posKey)];
    if (!tileEl) return;
    group.forEach((p, idx) => {
      if (skipId && p.id === skipId) return;
      placeToken(S.tokenEls[p.id], tileEl, idx, group.length);
    });
  });
}

// A player token is a small sphere in the player's colour with two eyes.
// Drawn as SVG so the edge stays vector-sharp at every device pixel ratio;
// the shading is a radial gradient inside the circle and the shadow sits
// outside it, so nothing softens the outline itself.
function mixHex(hex, other, k) {
  const h = String(hex || '#888').replace('#', '');
  const o = String(other).replace('#', '');
  if (h.length !== 6 || o.length !== 6) return hex;
  const a = parseInt(h, 16), b = parseInt(o, 16);
  const ch = (sh) => {
    const x = (a >> sh) & 255, y = (b >> sh) & 255;
    return Math.round(x + (y - x) * k);
  };
  return '#' + ((1 << 24) + (ch(16) << 16) + (ch(8) << 8) + ch(0)).toString(16).slice(1);
}

let tokenSeq = 0;
function tokenSvg(color) {
  tokenSeq += 1;
  const id = 'tg' + tokenSeq;
  const hi = mixHex(color, '#ffffff', 0.55);
  const lo = mixHex(color, '#000000', 0.42);
  return '<svg class="tsvg" viewBox="0 0 40 40" aria-hidden="true">' +
    '<defs><radialGradient id="' + id + '" cx="34%" cy="24%" r="82%">' +
    '<stop offset="0%" stop-color="' + hi + '"/>' +
    '<stop offset="48%" stop-color="' + color + '"/>' +
    '<stop offset="100%" stop-color="' + lo + '"/>' +
    '</radialGradient></defs>' +
    '<circle class="tbody" cx="20" cy="20" r="19.2" fill="url(#' + id + ')"/>' +
    '<ellipse cx="13.6" cy="16.4" rx="4.7" ry="5.3" fill="#fff"/>' +
    '<ellipse cx="26.4" cy="16.4" rx="4.7" ry="5.3" fill="#fff"/>' +
    '<circle cx="14.4" cy="18.1" r="2.4" fill="#171128"/>' +
    '<circle cx="27.2" cy="18.1" r="2.4" fill="#171128"/>' +
    '</svg>';
}

function tokenSize(tileW, tileH) {
  // 32 to 40 percent of the tile's shorter side: big enough to spot, small
  // enough that several sit together without burying the tile
  const short = Math.min(tileW || 0, tileH || tileW || 0) || 0;
  return Math.max(9, Math.round(short * 0.36));
}

/* Tile geometry is measured once per layout, from rectangles relative to the
   board, and cached. offsetLeft/offsetTop were read on every placement, so a
   placement that ran before the board had laid out put the token at the
   board's corner, and every re-render slid every token again. */
function boardLayout(force) {
  const board = $('#board');
  if (!board) return null;
  const br = board.getBoundingClientRect();
  if (!br.width || !br.height) return null;         // not laid out yet
  if (!force && S.layout && S.layout.w === Math.round(br.width) && S.layout.h === Math.round(br.height)) return S.layout;
  const tiles = S.tileEls.map(el => {
    const r = el.getBoundingClientRect();
    return { x: r.left - br.left, y: r.top - br.top, w: r.width, h: r.height };
  });
  S.layout = { w: Math.round(br.width), h: Math.round(br.height), tiles };
  return S.layout;
}

function placeToken(el, tileEl, idx, count) {
  if (!el || !tileEl) return;
  const layout = boardLayout();
  if (!layout) { requestAnimationFrame(() => { if (S.snap && S.snap.game) positionTokens(); }); return; }
  const box = layout.tiles[Number(tileEl.dataset.i)];
  if (!box || !box.w || !box.h) return;
  const w = box.w;
  const h = box.h;
  const n = Math.max(1, count);
  const cls = tileEl.className || '';
  const vertical = cls.indexOf('edge-left') !== -1 || cls.indexOf('edge-right') !== -1;
  const corner = cls.indexOf('corner') !== -1;
  const laneTop = cls.indexOf('c10') !== -1;
  // A stack is a small grid inside the tile, not a squeezed row: pick the
  // shape with the biggest cell for this tile's proportions, then shrink the
  // token to fit the cell. Six players on Start are then six separate faces.
  const padX = w * 0.05, padY = h * 0.05;
  const innerW = Math.max(1, w - padX * 2), innerH = Math.max(1, h - padY * 2);
  let cols = 1, rows = n, cell = 0;
  for (let c = 1; c <= Math.min(3, n); c++) {
    const r = Math.ceil(n / c);
    if (r > 4) continue;
    const size_ = Math.min(innerW / c, innerH / r);
    if (size_ > cell) { cell = size_; cols = c; rows = r; }
  }
  const size = Math.max(8, Math.min(tokenSize(w, h), Math.floor(cell * 0.94)));
  el.style.width = size + 'px';
  el.style.height = size + 'px';
  const col = idx % cols, row = Math.floor(idx / cols);
  const inRow = Math.min(cols, n - row * cols);
  const gridW = inRow * cell, gridH = rows * cell;
  const left = box.x + (w - gridW) / 2 + (col + 0.5) * cell - size / 2;
  // a corner keeps its icon and label readable: the grid hangs from the top
  const gridTop = corner
    ? Math.min(box.y + h * (laneTop ? 0.24 : 0.06), box.y + h - padY - gridH)
    : box.y + (h - gridH) / 2;
  const top = gridTop + (row + 0.5) * cell - size / 2;
  // writing the same value still starts a transition in some browsers, so only
  // write when the position actually changed: a render can never move a token
  // transform, not left/top: one compositor property, so a re-place can never
  // start a second transition and a resize cannot slide a token sideways
  const tf = 'translate3d(' + left.toFixed(2) + 'px,' + top.toFixed(2) + 'px,0)';
  if (el.dataset.tf !== tf) { el.style.transform = tf; el.dataset.tf = tf; }
  el.style.zIndex = String(7 + idx);
}

/* The walk: one hop per tile along the real path, the same rhythm every time.
   A long move gets a shorter step rather than a longer wait, so twelve tiles
   still lands in under a second. The action sheet is held still while the
   token is moving, so a buy prompt never appears on top of a walking token. */
function animateMove(move, done) {
  const finishNow = () => { if (done) done(); };
  ensureTokens();
  const el = S.tokenEls[move.playerId];
  const path = (move.path && move.path.length) ? move.path : [move.to];
  const dest = S.tileEls[path[path.length - 1]];
  if (!el || !dest || REDUCED) { positionTokens(); finishNow(); return; }
  S.animating = true;
  S.walkPlayerId = move.playerId;
  const sheet = $('#action-sheet');
  if (sheet) sheet.classList.add('walking');
  const startedAt = performance.now();
  const body = el.firstElementChild;
  const n = S.snap && S.snap.game ? S.snap.game.tiles.length : 40;
  let done_ = false;
  const finish = () => {
    if (done_) return;
    done_ = true;
    S.animating = false;
    S.walkPlayerId = null;
    S.lastWalkMs = Math.round(performance.now() - startedAt);
    if (sheet) sheet.classList.remove('walking');
    el.classList.remove('moving');
    el.style.transitionDuration = '';
    el.style.transitionTimingFunction = '';
    positionTokens();
    finishNow();
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  (async () => {
    // start from where the move says it started, even if the page was behind
    el.style.transitionDuration = '0ms';
    if (S.tileEls[move.from]) placeToken(el, S.tileEls[move.from], 0, 1);
    void el.offsetWidth;
    el.style.transitionDuration = '';
    el.classList.add('moving');
    const slide = move.jump && path.length === 1;
    if (slide) {
      // into Prison: one straight slide, not a hop back over the board
      el.style.transitionDuration = '480ms';
      el.style.transitionTimingFunction = 'ease-in-out';
      cue('door');
      placeToken(el, S.tileEls[path[0]], 0, 1);
      await sleep(560);
    } else {
      // one hop per tile, every tile, every time: a card that moves you walks
      // there too. A card that sends you back walks back, a little slower.
      const backwards = path.length > 1 && path[0] === (move.from + n - 1) % n;
      const per = backwards ? 170 : (path.length > 16 ? 80 : path.length > 8 ? 105 : 150);
      el.style.transitionDuration = Math.round(per * 0.9) + 'ms';
      for (let k = 0; k < path.length; k++) {
        placeToken(el, S.tileEls[path[k]], 0, 1);
        if (per >= 80 || k % 2 === 0) cue('tick', { rate: 0.94 + (k % 4) * 0.045 });
        if (body && body.animate) {
          body.animate([
            { transform: 'translateY(0) scale(1)' },
            { transform: 'translateY(-32%) scale(1.08)' },
            { transform: 'translateY(0) scale(1)' }
          ], { duration: per, easing: 'ease-out' });
        }
        await sleep(per);
      }
      await sleep(120);
    }
    finish();
  })().catch(finish);
  setTimeout(finish, 9000);
}

/* Dice: the faces rattle through random values and then settle on the roll. */
let diceTumble = null;
function tumbleDice() {
  const box = $('#center-dice');
  if (!box || REDUCED) return;
  cue('roll');
  clearInterval(diceTumble);
  const start = performance.now();
  diceTumble = setInterval(() => {
    if (performance.now() - start > 430) {
      clearInterval(diceTumble);
      diceTumble = null;
      renderDice();
      cue('throw');
      return;
    }
    box.innerHTML = dieHtml(1 + Math.floor(Math.random() * 6)) + dieHtml(1 + Math.floor(Math.random() * 6));
  }, 55);
}

/* Rent: a few coins travel from the payer's token to the owner's. */
function flyRent(fromId, toId) {
  if (REDUCED) return;
  const a = S.tokenEls[fromId], b = S.tokenEls[toId];
  const layer = $('#fx-layer');
  if (!a || !b || !layer) return;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), rl = layer.getBoundingClientRect();
  const x0 = ra.left - rl.left + ra.width / 2, y0 = ra.top - rl.top + ra.height / 2;
  const x1 = rb.left - rl.left + rb.width / 2, y1 = rb.top - rl.top + rb.height / 2;
  for (let i = 0; i < 4; i++) {
    const c = document.createElement('i');
    c.className = 'coin-fly';
    c.style.left = (x0 - 7) + 'px';
    c.style.top = (y0 - 7) + 'px';
    layer.appendChild(c);
    const dx = x1 - x0 + (i - 1.5) * 6, dy = y1 - y0 + (i % 2 ? -6 : 6);
    const anim = c.animate([
      { transform: 'translate(0,0) scale(.6)', opacity: 0 },
      { transform: 'translate(' + dx * 0.35 + 'px,' + (dy * 0.35 - 14) + 'px) scale(1.1)', opacity: 1, offset: 0.4 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.7)', opacity: 0 }
    ], { duration: 460, delay: i * 45, easing: 'cubic-bezier(.35,0,.45,1)', fill: 'forwards' });
    anim.onfinish = () => c.remove();
  }
}

/* A house or hotel lands on the tile with a small settle. */
function popHouse(tileIdx) {
  if (REDUCED) return;
  const t = S.tileEls[tileIdx];
  if (!t) return;
  t.classList.remove('built');
  void t.offsetWidth;
  t.classList.add('built');
  setTimeout(() => t.classList.remove('built'), 460);
}

const PIP_MAP = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
};

function pips(v) {
  const on = PIP_MAP[v] || [];
  let cells = '';
  for (let i = 0; i < 9; i++) cells += '<i class="' + (on.indexOf(i) !== -1 ? '' : 'off') + '"></i>';
  return cells;
}

function dieHtml(v, cls) {
  return '<div class="die' + (cls ? ' ' + cls : '') + '">' + pips(v) + '</div>';
}

function renderDice() {
  const g = S.snap.game;
  const box = $('#center-dice');
  if (!box) return;
  if (diceTumble) return;   // the tumble owns the faces until it settles
  const mine = g.turnPlayerId === S.snap.you && (g.phase === 'roll' || g.phase === 'jail');
  box.classList.toggle('tappable', mine);
  box.classList.toggle('waiting', mine);
  box.classList.toggle('idle', !mine);
  box.disabled = !mine;
  box.setAttribute('aria-disabled', mine ? 'false' : 'true');
  box.setAttribute('aria-label', mine ? 'Roll the dice' : 'Dice, waiting for the other player');
  if (g.dice) S.lastRoll = { d1: g.dice.d1, d2: g.dice.d2 };
  // The dice always sit on the table. Dimmed faces when it is not your turn
  // read as "not now"; an empty hollow read as "the dice are broken".
  const f = g.dice ? { d1: g.dice.d1, d2: g.dice.d2, stale: false }
                   : { d1: (S.lastRoll || { d1: 3, d2: 4 }).d1, d2: (S.lastRoll || { d1: 3, d2: 4 }).d2, stale: true };
  box.style.display = '';
  box.innerHTML = dieHtml(f.d1, f.stale ? 'stale' : '') + dieHtml(f.d2, f.stale ? 'stale' : '');
}

function renderCenter() {
  const snap = S.snap;
  const g = snap.game;
  const me = snap.you;
  const line = $('#center-line');
  const pot = $('#center-pot');
  const cur = g.players.find(p => p.id === g.turnPlayerId);
  const myTurn = g.turnPlayerId === me;

  let text = '';
  if (g.phase === 'over') {
    const w = g.players.find(p => p.id === g.winner);
    text = w ? '<b>' + esc(w.name) + '</b> wins!' : 'Game over.';
  } else if (g.debt && g.debt.playerId === me) {
    text = 'You owe <b>$' + g.debt.amount + '</b>. Raise cash or give up.';
  } else if (g.auction) {
    const t = g.tiles[g.auction.tileIdx];
    text = 'Auction: <b>' + esc(t.name) + '</b><br>$' + g.auction.high + ' bid';
  } else if (myTurn && g.phase === 'roll' && g.dice && g.dice.doubles) {
    // Doubles are a rule, not a stuck die: say it, and say what is coming.
    text = (g.doublesThisTurn >= 2)
      ? 'Doubles again. <b>One more double sends you to Prison.</b>'
      : 'Doubles. <b>Roll again.</b>';
  } else if (myTurn && g.phase === 'roll') {
    // one statement only: whose turn it is. The button says what to do.
    text = cur ? '<b>' + esc(cur.name) + "</b>'s turn." : '';
  } else if (myTurn && g.phase === 'buy') {
    text = 'Buy it or let it go.';
  } else if (myTurn && g.phase === 'end') {
    text = 'End your turn when ready.';
  } else if (myTurn && g.phase === 'jail') {
    text = 'You are in Prison. Roll doubles to get out.';
  } else {
    const rolledDoubles = !!(g.dice && g.dice.doubles && g.phase === 'roll');
    text = cur ? (rolledDoubles
      ? '<b>' + esc(cur.name) + '</b> rolled doubles, rolls again.'
      : '<b>' + esc(cur.name) + "</b>'s turn.") : '';
  }
  line.innerHTML = text;
  line.style.display = text ? '' : 'none';

  if (pot) {
    if (g.settings.vacationCash && g.pot > 0) {
      pot.textContent = 'Vacation pot: $' + g.pot;
      pot.style.display = '';
    } else {
      pot.style.display = 'none';
    }
  }

  const boardLog = $('#center-log');
  if (boardLog) {
    // newest first, like the reference: the last thing that happened is the
    // first thing you read, and every line about a player carries their face
    const lines = g.log.slice(-60).reverse();
    const newestId = lines.length ? lines[0].id : null;
    const freshId = (newestId !== null && S.lastLogId !== undefined && newestId !== S.lastLogId) ? newestId : null;
    S.lastLogId = newestId;
    // no faces in the log: it is a quiet record, not a second scoreboard
    const face = () => '';
    const cls = (l) => {
      const k = l.kind || '';
      if (k === 'money') return ' money';
      if (k === 'bad' || k === 'bankrupt') return ' bad';
      if (k === 'turn' || k === 'card') return ' strong';
      return '';
    };
    boardLog.innerHTML = lines.length
      ? lines.map(l => '<div class="feed-line' + cls(l) + (l.id === freshId ? ' fresh' : '') + '">' +
          '<span class="feed-text">' + esc(l.text) + '</span></div>').join('')
      : '<div class="log-empty">' + (myTurn ? 'Tap the dice to roll.' : 'Waiting for the first move.') + '</div>';
  }


}

function renderTurnPill() {
  const snap = S.snap;
  const g = snap.game;
  const pill = $('#turn-pill');
  // the ring that carried this pill is gone; whose turn it is now reads in the
  // board's status line and the glowing player in the cash strip
  if (!pill) return;
  const cur = g.players.find(p => p.id === g.turnPlayerId);
  if (g.phase === 'over') {
    pill.dataset.base = 'Game over';
    pill.textContent = 'Game over';
    return;
  }
  if (!cur) return;
  const mine = cur.id === snap.you;
  pill.dataset.base = mine ? 'Your turn' : cur.name + "'s turn";
  pill.textContent = '--';
  const ring = $('#turn-ring');
  if (ring) ring.classList.toggle('mine', mine);
  pill.style.color = mine ? '#fff' : 'var(--muted)';
}

function renderActions() {
  const snap = S.snap;
  const g = snap.game;
  const me = g.players.find(p => p.id === snap.you) || { money: 0, cards: 0 };
  const bar = $('#action-bar');
  const myTurn = g.turnPlayerId === snap.you;
  const cur = g.players.find(p => p.id === g.turnPlayerId);
  const parts = [];
  if (S.playing) {
    bar.innerHTML = '<div class="action-note">Playing the move…</div>';
    return;
  }

  if (g.phase === 'over') {
    const isHost = snap.you === snap.hostId;
    parts.push('<button class="btn primary grow" data-act="' + (isHost ? 'restart' : 'none') + '">' + (isHost ? 'Back to lobby' : 'Game over') + '</button>');
  } else if (g.debt && g.debt.playerId === snap.you) {
    const canPay = me.money >= g.debt.amount;
    parts.push('<button class="btn good" data-act="payDebt"' + (canPay ? '' : ' disabled') + '>Pay $' + g.debt.amount + '</button>');
    parts.push('<button class="btn bad" data-act="bankrupt">Give up</button>');
    parts.push('<div class="action-note">You owe $' + g.debt.amount + '. Open Mine to mortgage or sell buildings.</div>');
  } else if (g.debt) {
    const debtor = g.players.find(p => p.id === g.debt.playerId);
    parts.push('<div class="action-note">Waiting for ' + esc(debtor ? debtor.name : 'someone') + ' to pay $' + g.debt.amount + '...</div>');
  } else if (g.auction) {
    parts.push('<button class="btn primary grow" data-act="openAuction">Open the auction</button>');
  } else if (!myTurn) {
    parts.push('<div class="action-note playing">' + (cur ? faceHtml(cur) : '') + '<span><b>' + esc(cur ? cur.name : 'Someone') + '</b> is playing...</span></div>');
    const incoming = g.trades.filter(t => t.toId === snap.you);
    if (incoming.length) {
      parts.push('<button class="btn warn grow" data-act="openTrade">Trade offer waiting</button>');
    }
  } else if (g.phase === 'roll') {
    // one button that says what the turn needs next
    parts.push('<button class="btn primary grow" data-act="roll">Roll the dice</button>');
  } else if (g.phase === 'buy') {
    const t = g.tiles[g.pendingBuy.tileIdx];
    const can = me.money >= t.price;
    parts.push('<button class="btn good grow" data-act="buy"' + (can ? '' : ' disabled') + '>Buy for $' + t.price + '</button>');
    parts.push('<button class="btn" data-act="decline">' + (g.settings.auction ? 'Auction it' : 'End turn') + '</button>');
    if (!can) parts.push('<div class="action-note">You need $' + (t.price - me.money) + ' more.</div>');
  } else if (g.phase === 'jail') {
    parts.push('<button class="btn primary grow" data-act="roll">Roll for doubles</button>');
    const fee = g.map.jailFine;
    parts.push('<button class="btn" data-act="payJail"' + (me.money >= fee ? '' : ' disabled') + '>Pay $' + fee + '</button>');
    if (me.cards > 0) parts.push('<button class="btn good" data-act="useCard">Use card</button>');
  } else if (g.phase === 'end') {
    parts.push('<button class="btn primary grow" data-act="endTurn">End turn</button>');
  }
  bar.innerHTML = parts.join('');
}

function onActionClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === 'none') return;
  if (act === 'restart') { post('restart'); return; }
  if (act === 'openAuction') { openAuction(); return; }
  if (act === 'openTrade') {
    const inc = S.snap.game.trades.filter(t => t.toId === S.snap.you);
    if (inc.length) openTradeView(inc[0].id); else { S.tab = 'trade'; renderGame(); }
    return;
  }
  // the roller's own dice start moving on the tap, not after the round trip
  if (act === 'roll') tumbleDice();
  post('game', { action: act });
}

function renderGame() {
  const snap = S.snap;
  const g = snap.game;
  if (!g) { setScreen('lobby'); return; }
  const codeEl = $('#game-code');
  if (codeEl) codeEl.textContent = snap.code;
  buildBoardIfNeeded();
  watchBoard();
  if (S.seats !== g.players.length) { S.seats = g.players.length; lockBoardBox(); }
  updateTiles();
  ensureTokens();
  if (!S.animating) positionTokens(); else if (S.walkPlayerId) positionTokens(S.walkPlayerId);
  renderDice();
  renderCenter();
  // a chime when it becomes your turn, and only then
  const myTurnNow = g.turnPlayerId === snap.you && g.phase !== 'over';
  if (myTurnNow && !S.wasMyTurn && S.wasMyTurn !== undefined) cue('turn');
  S.wasMyTurn = myTurnNow;
  renderPlayersBar();
  renderTurnPill();
  renderActions();
  renderPanel();
  // An open tile card follows the game: building, selling or mortgaging keeps
  // it on screen and shows the new state without a close and a re-open.
  if (S.modalKind === 'tile' && S.modalTile != null) {
    const card = $('#modal-card');
    const keep = card ? card.scrollTop : 0;
    openTile(S.modalTile);
    if (card) card.scrollTop = keep;
  }
  syncAuctionModal();
  const over = g.phase === 'over';
  if (over) showGameOver(); else hideModalIf('gameover');
  // A new offer from another player opens the view once, so it is never missed.
  const inc = g.trades.filter(t => t.toId === snap.you);
  if (inc.length && !S.modalKind && S.seenTrade !== inc[0].id) {
    S.seenTrade = inc[0].id;
    openTradeView(inc[0].id);
  }
  if (!inc.length) S.seenTrade = null;

}

/* ---------------- panels ---------------- */

function tileChip(g, t, opts) {
  opts = opts || {};
  const color = groupColor(g, t);
  const sel = opts.selected ? ' sel' : '';
  const dis = opts.disabled ? ' disabled' : '';
  let meta = '';
  if (t.houses === 5) meta = ' · hotel';
  else if (t.houses > 0) meta = ' · ' + t.houses + 'h';
  if (t.mortgaged) meta += ' · mortgaged';
  return '<button class="chip' + sel + '" data-chip="' + t.i + '"' + (dis ? ' disabled' : '') + '>' +
    '<span class="dot" style="--g:' + color + ';background:' + color + '"></span>' +
    esc(t.name) + '<span class="mini">' + meta + '</span></button>';
}

function renderPanel() {
  const snap = S.snap;
  const g = snap.game;
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));

  const incoming = g.trades.filter(t => t.toId === snap.you);
  const badge = $('#trade-badge');
  badge.textContent = String(incoming.length);
  badge.classList.toggle('hidden', incoming.length === 0);

  const panel = $('#panel');
  if (S.tab === 'players') panel.innerHTML = playersPanel(snap, g);
  else if (S.tab === 'props') panel.innerHTML = propsPanel(snap, g);
  else if (S.tab === 'trade') panel.innerHTML = tradePanel(snap, g);
  else if (S.tab === 'help') panel.innerHTML = helpPanel(snap, g);
  else panel.innerHTML = logPanel(g);

  bindPanel(panel);
  // the log is rendered newest-first, so the top of the panel is the newest line
  if (S.tab === 'log') panel.scrollTop = 0;
}

/* How to play, in the sheet: the base rules, then this room's own settings,
   so a friend who has never played can read one screen and start. */
function helpPanel(snap, g) {
  const s = (g && g.settings) || (snap && snap.settings) || {};
  const cur = (g && g.currency) || '$';
  const on = (v) => v ? '<b class="yes">on</b>' : '<b class="no">off</b>';
  const rows = [
    ['Starting cash', cur + (s.startingCash || 1500)],
    ['Double rent on a full set', on(s.doubleRentFullSet)],
    ['Vacation cash pot', on(s.vacationCash)],
    ['Auction unsold property', on(s.auction)],
    ['No rent while in Prison', on(s.noRentInPrison)],
    ['Mortgage pays 50%', on(s.mortgageHalf)],
    ['Even build', on(s.evenBuild)],
    ['Random player order', on(s.randomOrder)]
  ];
  return '<div class="help">' +
    '<h3>How to play</h3>' +
    '<p>Everyone starts with cash. Roll the dice, move that many spaces, and land on something.</p>' +
    '<ul>' +
      '<li><b>Buy</b> a city you land on and charge rent to anyone who lands there later.</li>' +
      '<li>Own every city of a <b>colour set</b> and you can build houses, then a hotel. Rent jumps.</li>' +
      '<li><b>Airports</b> pay more for each one you own. <b>Utilities</b> charge by the dice.</li>' +
      '<li><b>Treasure</b> and <b>Surprise</b> cards can pay you, charge you, move you or send you to Prison.</li>' +
      '<li>Short of cash? Open <b>Mine</b> to mortgage or sell buildings. Still short and you are out.</li>' +
      '<li><b>Prison</b>: roll doubles, pay the fine, or use a Pardon card. Doubles still give another roll.</li>' +
      '<li>You can only <b>trade</b> on your own turn. An offer waits for the other player\'s turn.</li>' +
      '<li>Last player standing wins.</li>' +
    '</ul>' +
    '<h3>This room</h3>' +
    '<div class="help-rows">' + rows.map(r => '<div><span>' + esc(r[0]) + '</span><b>' + r[1] + '</b></div>').join('') + '</div>' +
    '<p class="sub">Tap a city on the board for its rent, or a player in the cash row to see what they own.</p>' +
    '</div>';
}

function playersPanel(snap, g) {
  const rows = g.order.map(id => {
    const p = g.players.find(x => x.id === id);
    if (!p) return '';
    const tags = [];
    if (p.jail) tags.push('in prison');
    if (p.bankrupt) tags.push('bankrupt');
    if (p.cards > 0) tags.push(p.cards + ' prison card');
    return '<div class="pcard' + (g.turnPlayerId === p.id && g.phase !== 'over' ? ' turn' : '') + (p.bankrupt ? ' out' : '') + '" data-player="' + p.id + '">' +
      avatarHtml(p) +
      '<div class="info"><div class="nm">' + esc(p.name) + (p.id === snap.you ? ' <span class="pill you">You</span>' : '') + '</div>' +
      '<div class="sub">' + plural(p.props.length, 'property', 'properties') + (tags.length ? ' · ' + tags.join(', ') : '') + '</div></div>' +
      '<div class="cash' + (p.money < 0 ? ' neg' : '') + '">$' + p.money + '</div></div>';
  }).join('');
  return rows + '<div class="empty" style="padding:8px">Tap a player to start a trade with them.</div>';
}

function propsPanel(snap, g) {
  const me = g.players.find(p => p.id === snap.you);
  const mine = g.tiles.filter(t => t.owner === snap.you);
  let html = '<div class="pcard"><div class="info"><div class="nm">$' + me.money + ' in cash</div>' +
    '<div class="sub">Net worth $' + me.worth + (me.cards ? ' · ' + me.cards + ' prison card' : '') + '</div></div></div>';
  if (!mine.length) {
    return html + '<div class="empty">You do not own anything yet.<br>Land on a property and buy it.</div>';
  }
  const order = Object.keys(g.groups).concat(['airport', 'utility']);
  const grouped = {};
  mine.forEach(t => {
    const k = t.group || t.type;
    (grouped[k] = grouped[k] || []).push(t);
  });
  order.forEach(k => {
    const list = grouped[k];
    if (!list) return;
    const meta = g.groups[k];
    const color = meta ? meta.color : (k === 'airport' ? '#cfc7e8' : '#8fe3c4');
    const label = meta ? meta.name : (k === 'airport' ? 'Airports' : 'Utilities');
    const full = meta ? list.length === meta.size : false;
    html += '<div class="trade-col"><h4>' +
      '<span style="display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;background:' + color + '"></span>' +
      esc(label) + (full ? ' · full set' : '') + '</h4><div class="chips">' +
      list.map(t => tileChip(g, t)).join('') + '</div></div>';
  });
  return html;
}

function tradePanel(snap, g) {
  const nameOf = id => {
    const p = snap.players.find(x => x.id === id);
    return p ? p.name : '?';
  };
  const cardPart = n => n ? ' + 1 Pardon card' : '';
  const termsHtml = t => {
    const give = t.giveProps.map(i => g.tiles[i].name);
    const want = t.wantProps.map(i => g.tiles[i].name);
    return '<div class="sub" style="line-height:1.5">' +
      '<b>' + esc(nameOf(t.fromId)) + '</b> gives ' + (give.length ? esc(give.join(', ')) : 'nothing') + (t.giveCash ? ' + $' + t.giveCash : '') + cardPart(t.giveCards) + '<br>' +
      '<b>' + esc(nameOf(t.toId)) + '</b> gives ' + (want.length ? esc(want.join(', ')) : 'nothing') + (t.wantCash ? ' + $' + t.wantCash : '') + cardPart(t.wantCards) +
      '</div>';
  };

  let html = '';
  g.trades.filter(t => t.toId === snap.you).forEach(t => {
    html += '<div class="trade-col" style="border-color:var(--accent)"><h4>Offer from ' + esc(nameOf(t.fromId)) + '</h4>' +
      termsHtml(t) +
      '<div class="trade-actions" style="margin-top:10px">' +
      '<button class="btn good small" data-trade-accept="' + t.id + '">Accept</button>' +
      '<button class="btn bad small" data-trade-decline="' + t.id + '">Decline</button>' +
      '<button class="btn small" data-trade-counter="' + t.id + '">Counter</button>' +
      '</div></div>';
  });
  g.trades.filter(t => t.fromId === snap.you).forEach(t => {
    html += '<div class="trade-col"><h4>Waiting on ' + esc(nameOf(t.toId)) + '</h4>' + termsHtml(t) +
      '<div class="trade-actions" style="margin-top:10px"><button class="btn bad small" data-trade-cancel="' + t.id + '">Withdraw</button></div></div>';
  });

  const others = g.players.filter(p => p.id !== snap.you && !p.bankrupt);
  if (!others.length) return html + '<div class="empty">Nobody to trade with yet.</div>';

  // the pick is a row of faces, the way the reference does it
  html += '<div class="trade-col"><h4>Start a trade</h4><div class="face-row">' +
    others.map(p => '<button class="face-pick" data-trade-with="' + p.id + '">' +
      faceHtml(p) + '<b>' + esc(p.name) + '</b><i>$' + p.money + '</i></button>').join('') +
    '</div></div>';
  return html + tradeBoard(snap, g, termsHtml, nameOf);
}

/* The trade board: every trade at the table, not just yours. Current ones are
   the offers still open between other players; Past ones are everything that
   ended, with how it ended. Two pickers narrow it to what passed between two
   particular players. */
const TRADE_END = { accepted: 'Accepted', declined: 'Declined', countered: 'Countered', cancelled: 'Withdrawn', expired: 'Expired' };

function tradeBoard(snap, g, termsHtml, nameOf) {
  const f = S.tradeBoard || (S.tradeBoard = { view: 'current', a: '', b: '' });
  const open = g.trades.slice();
  const past = (g.tradeLog || []).slice().reverse();
  const match = t => {
    const ids = [t.fromId, t.toId];
    if (f.a && ids.indexOf(f.a) === -1) return false;
    if (f.b && ids.indexOf(f.b) === -1) return false;
    return true;
  };
  const list = (f.view === 'past' ? past : open).filter(match);
  const opt = (sel) => '<option value="">Anyone</option>' + g.order.map(id => {
    const p = g.players.find(x => x.id === id);
    return p ? '<option value="' + p.id + '"' + (sel === p.id ? ' selected' : '') + '>' + esc(p.name) + (p.id === snap.you ? ' (you)' : '') + '</option>' : '';
  }).join('');
  const ago = ts => {
    const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
    return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago';
  };
  const eye = '<svg class="tb-eye" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const pl = id => g.players.find(p => p.id === id);
  const rows = list.length ? list.map(t => {
    const a = pl(t.fromId), b = pl(t.toId);
    const end = f.view === 'past'
      ? '<span class="tb-status ' + t.status + '">' + (TRADE_END[t.status] || t.status) + '</span>'
      : '<span class="tb-status pending">Open</span>';
    return '<button class="tb-line" data-tb-open="' + t.id + '" data-tb-kind="' + (f.view === 'past' ? 'past' : 'open') + '">' +
      (a ? faceHtml(a) : '') + '<b>' + esc(nameOf(t.fromId)) + '</b><i>\u2194</i>' +
      (b ? faceHtml(b) : '') + '<b>' + esc(nameOf(t.toId)) + '</b>' + end +
      '<span class="tb-when">' + ago(f.view === 'past' ? (t.doneAt || t.createdAt) : t.createdAt) + '</span>' + eye + '</button>';
  }).join('') : '<div class="tempty">' + (f.view === 'past' ? 'No finished trades match.' : 'No open trades.') + '</div>';
  return '<div class="trade-col tboard"><h4>Trades</h4>' +
    '<div class="tb-seg"><button data-tb-view="current" class="' + (f.view === 'current' ? 'on' : '') + '">Current' + (open.length ? ' (' + open.length + ')' : '') + '</button>' +
    '<button data-tb-view="past" class="' + (f.view === 'past' ? 'on' : '') + '">Past' + (past.length ? ' (' + past.length + ')' : '') + '</button></div>' +
    '<div class="tb-pick"><label>Between <select data-tb-pick="a">' + opt(f.a) + '</select></label>' +
    '<label>and <select data-tb-pick="b">' + opt(f.b) + '</select></label></div>' +
    '<div class="tb-list">' + rows + '</div></div>';
}

function openHoldings(pid) {
  const snap = S.snap;
  const g = snap.game;
  const p = g.players.find(x => x.id === pid);
  if (!p) return;
  const mine = g.tiles.filter(t => t.owner === pid);
  const tags = [];
  if (p.cards > 0) tags.push(p.cards + ' prison card' + (p.cards > 1 ? 's' : ''));
  if (p.jail) tags.push('in prison');
  if (p.bankrupt) tags.push('bankrupt');
  let html = '<div class="modal-head"><div style="flex:1">' +
    '<div class="modal-title">' + esc(p.name) + (pid === snap.you ? ' (you)' : '') + '</div>' +
    '<div class="modal-sub">$' + p.money + ' cash · net worth $' + p.worth + (tags.length ? ' · ' + tags.join(' · ') : '') + '</div>' +
    '</div><button class="modal-close" data-close="1">×</button></div>';

  if (!mine.length) {
    html += '<div class="empty">' + (pid === snap.you ? 'You do not own anything yet.' : esc(p.name) + ' does not own anything yet.') + '</div>';
  } else {
    const order = Object.keys(g.groups).concat(['airport', 'utility']);
    const grouped = {};
    mine.forEach(t => {
      const k = t.group || t.type;
      (grouped[k] = grouped[k] || []).push(t);
    });
    order.forEach(k => {
      const list = grouped[k];
      if (!list) return;
      const meta = g.groups[k];
      const color = meta ? meta.color : (k === 'airport' ? '#cfc7e8' : '#8fe3c4');
      const label = meta ? meta.name : (k === 'airport' ? 'Airports' : 'Utilities');
      const full = meta ? list.length === meta.size : false;
      html += '<div class="hold-group"><h4><span style="display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;background:' + color + '"></span>' +
        esc(label) + (full ? ' · full set' : '') + '</h4><div class="chips">' +
        list.map(t => tileChip(g, t)).join('') + '</div></div>';
    });
  }
  if (pid !== snap.you && !p.bankrupt) {
    html += '<div class="modal-actions"><button class="btn primary grow" data-trade-with="' + pid + '">Trade with ' + esc(p.name) + '</button></div>';
  }
  openModal('holdings', html);
}

function openTradeBuilder(partnerId, prefill) {
  const base = { toId: partnerId, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 0, wantCards: 0, counterOf: null };
  S.trade = Object.assign(base, prefill || {});
  renderTradeModal();
}

/* One card per property, filled with its owner's colour: flag coin on the
   left, the name and the price under it. Tap to put it in the trade. */
function pickChip(g, t, selected, key, mode) {
  const owner = t.owner ? g.players.find(p => p.id === t.owner) : null;
  const col = owner ? owner.color : groupColor(g, t);
  const art = t.type === 'property' ? (tileArt(g, t) || '') : (KIND_ICON[t.type] || '');
  const amount = Number(t.price || t.amount || 0);
  const price = amount > 0 ? (g.currency || '$') + amount : '';
  const blocked = t.houses > 0;
  const tag = mode === 'view' ? 'div' : 'button';
  const attrs = mode === 'view'
    ? ' class="tcard' + (selected ? ' sel' : '') + '" style="--c:' + col + '"'
    : ' class="tcard' + (selected ? ' sel' : '') + '" style="--c:' + col + '" data-pick="' + key + ':' + t.i + '"' +
      (blocked ? ' disabled' : '');
  return '<' + tag + attrs + '>' +
    '<span class="tc-coin">' + art + '</span>' +
    '<span class="tc-txt"><b>' + esc(t.name) + '</b>' + (price ? '<i>' + esc(price) + '</i>' : '') + '</span>' +
    (blocked ? '<span class="tc-note">' + (t.houses === 5 ? 'hotel' : t.houses + ' houses') + '</span>' : '') +
    '</' + tag + '>';
}

/* A Pardon card is a card, not a row: the dove and the label, the same size as
   a city card, selectable like one. */
function cardRow(key, held, picked, mode) {
  if (!held) return '';
  const tag = mode === 'view' ? 'div' : 'button';
  const attrs = mode === 'view'
    ? ' class="tcard pardon' + (picked ? ' sel' : '') + '"'
    : ' class="tcard pardon' + (picked ? ' sel' : '') + '" data-cards="' + key + '"';
  return '<' + tag + attrs + '>' +
    '<span class="tc-dove"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
    '<path d="M20.6 5.4c-1 .4-1.7 1.1-2.2 1.8L15.8 4l-.7 3.4-3.9-.8 2 3.3c-2.2 1.4-5.6 2.6-9.2 2.4 ' +
    '1.7 3.2 4.8 5.2 8.5 5.2 5 0 9.1-4.1 9.1-9.1 0-.7-.1-1.4-.3-2 .5-.6 1-1.4 1.2-2.3-.5.2-1 .4-1.4.6z"/></svg></span>' +
    '<span class="tc-label">Pardon Card</span></' + tag + '>';
}

/* One side of the trade: who, the cash on the table, then their cards. */
function tradeSide(g, key, p, list, cash, selected, cards, mode) {
  const cap = Math.max(0, Math.floor(p.money));
  const val = Math.min(cash, cap);
  const rows = list.length
    ? list.map(t => pickChip(g, t, selected.indexOf(t.i) !== -1, key, mode)).join('')
    : '<div class="tempty">No cities yet.</div>';
  const slider = mode === 'view'
    ? '<div class="tslider"><input type="range" min="0" max="' + Math.max(1, cap) + '" step="5" value="' + val + '" disabled aria-label="cash on the table">' +
      '<div class="tends"><span>0</span><span>' + cap + '</span></div></div>'
    : '<div class="tslider">' +
      '<input type="range" min="0" max="' + cap + '" step="5" value="' + val + '" data-slider="' + key + '" aria-label="cash on the table">' +
      '<div class="tends"><span>0</span><span>' + cap + '</span></div></div>';
  return '<div class="trade-col">' +
    '<div class="twho">' + faceHtml(p) + '<b>' + esc(p.name) + '</b></div>' +
    slider +
    '<div class="tamt"><span data-amt="' + key + '">$' + val + '</span></div>' +
    '<div class="trows">' + rows + '</div>' +
    cardRow(key, cards, false, mode) +
    '</div>';
}

function renderTradeModal() {
  const snap = S.snap;
  if (!snap || !snap.game) { closeModal(); return; }
  const g = snap.game;
  const tr = S.trade;
  const partner = g.players.find(p => p.id === tr.toId);
  if (!partner) { closeModal(); return; }
  const me = g.players.find(p => p.id === snap.you);
  const mine = g.tiles.filter(t => t.owner === snap.you);
  const theirs = g.tiles.filter(t => t.owner === partner.id);

  const html =
    '<button class="trade-x" data-close="1" aria-label="Close">&times;</button>' +
    '<div class="trade-title">' + (tr.counterOf ? 'Counter the trade' : 'Create a trade') + '</div>' +
    '<div class="trade-grid">' +
      tradeSide(g, 'give', me, mine, tr.giveCash || 0, tr.giveProps, me.cards || 0) +
      '<div class="trade-mid"><svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M4 9h13l-3-3M20 15H7l3 3" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round"/></svg></div>' +
      tradeSide(g, 'want', partner, theirs, tr.wantCash || 0, tr.wantProps, partner.cards || 0) +
    '</div>' +
    '<div class="trade-foot">' +
      '<button class="trade-msg" data-trade-msg="1" aria-label="Say something">' +
        '<svg viewBox="0 0 24 24"><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="currentColor"/></svg>' +
        '<i>+</i></button>' +
      '<button class="btn primary trade-send" data-trade-send="1">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 21 3l-8.5 18-2.2-7.3z" fill="currentColor"/></svg>' +
        (tr.counterOf ? 'Send counter' : 'Send trade') + '</button>' +
    '</div>';

  openModal('trade', html);
  bindTradeModal();
}

/* The other half of trading: what the player who was offered the trade sees.
   Read-only terms, then Confirm, Decline, or Negotiate back into the editor
   with the current terms loaded. */
function openTradeView(tradeId) {
  const snap = S.snap;
  const g = snap && snap.game;
  if (!g) return;
  const t = g.trades.find(x => x.id === tradeId);
  if (!t) return;
  const other = g.players.find(p => p.id === t.fromId);
  const me = g.players.find(p => p.id === snap.you);
  if (!other || !me) return;
  const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h13l-3-3M20 15H7l3 3" ' +
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const html =
    '<button class="trade-x" data-close="1" aria-label="Close">&times;</button>' +
    '<div class="trade-title">View trade</div>' +
    '<div class="trade-grid">' +
      tradeSide(g, 'give', other, t.giveProps.map(i => g.tiles[i]), t.giveCash || 0, [], t.giveCards || 0, 'view') +
      '<div class="trade-mid">' + arrow + '</div>' +
      tradeSide(g, 'want', me, t.wantProps.map(i => g.tiles[i]), t.wantCash || 0, [], t.wantCards || 0, 'view') +
    '</div>' +
    '<div class="trade-answer">' +
      '<button class="btn good" data-answer="accept">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        'Confirm</button>' +
      '<button class="btn bad" data-answer="decline">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>' +
        'Decline</button>' +
    '</div>' +
    '<button class="btn negotiate" data-answer="counter">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' +
      'Negotiate</button>';
  openModal('trade', html);
  const card = $('#modal-card');
  card.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => closeModal(); });
  card.querySelectorAll('[data-answer]').forEach(el => {
    el.onclick = () => {
      const a = el.dataset.answer;
      if (a === 'counter') {
        closeModal();
        openTradeBuilder(t.fromId, {
          giveProps: t.wantProps.slice(), wantProps: t.giveProps.slice(),
          giveCash: t.wantCash || 0, wantCash: t.giveCash || 0,
          giveCards: t.wantCards || 0, wantCards: t.giveCards || 0,
          counterOf: t.id
        });
        return;
      }
      closeModal();
      post('game', { action: 'tradeRespond', payload: { tradeId: t.id, action: a } });
    };
  });
}

/* Look at any trade, open or finished, between any two players: both sides
   laid out read-only. Your own open offer gets a Delete trade button. */
function openTradeInfo(id, kind) {
  const snap = S.snap, g = snap && snap.game;
  if (!g) return;
  const t = (kind === 'past' ? (g.tradeLog || []) : g.trades).find(x => x.id === id);
  if (!t) return;
  // an offer made to you is answered in the usual window
  if (kind !== 'past' && t.toId === snap.you) { openTradeView(id); return; }
  const from = g.players.find(p => p.id === t.fromId), to = g.players.find(p => p.id === t.toId);
  if (!from || !to) return;
  // a finished trade may name more cash than the player has now: show the trade, not today's wallet
  const shown = (p, cash) => Object.assign({}, p, { money: Math.max(p.money, cash || 0) });
  const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M7 8l-4 4 4 4M17 8l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let foot = '';
  if (kind === 'past') {
    foot = '<div class="tv-end"><span class="tb-status ' + t.status + '">' + (TRADE_END[t.status] || t.status) + '</span></div>';
  } else if (t.fromId === snap.you) {
    foot = '<button class="btn delete-trade" data-tv-delete="1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>Delete trade</button>';
  }
  const html =
    '<button class="trade-x" data-close="1" aria-label="Close">&times;</button>' +
    '<div class="trade-title">View trade</div>' +
    '<div class="trade-grid">' +
      tradeSide(g, 'give', shown(from, t.giveCash), t.giveProps.map(i => g.tiles[i]), t.giveCash || 0, [], t.giveCards || 0, 'view') +
      '<div class="trade-mid">' + arrow + '</div>' +
      tradeSide(g, 'want', shown(to, t.wantCash), t.wantProps.map(i => g.tiles[i]), t.wantCash || 0, [], t.wantCards || 0, 'view') +
    '</div>' + foot;
  openModal('trade', html);
  const card = $('#modal-card');
  card.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => closeModal(); });
  card.querySelectorAll('[data-tv-delete]').forEach(b => {
    b.onclick = () => { closeModal(); post('game', { action: 'tradeCancel', payload: { tradeId: t.id } }); };
  });
}

function bindTradeModal() {
  const card = $('#modal-card');

  card.querySelectorAll('[data-close]').forEach(b => { b.onclick = closeModal; });

  card.querySelectorAll('[data-pick]').forEach(el => {
    el.onclick = () => {
      const parts = el.dataset.pick.split(':');
      const key = parts[0] === 'give' ? 'giveProps' : 'wantProps';
      const idx = Number(parts[1]);
      const list = S.trade[key];
      const at = list.indexOf(idx);
      if (at === -1) list.push(idx); else list.splice(at, 1);
      renderTradeModal();
    };
  });

  card.querySelectorAll('[data-slider]').forEach(el => {
    const key = el.dataset.slider === 'give' ? 'giveCash' : 'wantCash';
    const paint = () => {
      const amt = card.querySelector('[data-amt="' + el.dataset.slider + '"]');
      if (amt) amt.textContent = '$' + (Number(el.value) || 0);
      el.style.setProperty('--fill', (el.value / Math.max(1, Number(el.max))) * 100 + '%');
    };
    el.oninput = () => { S.trade[key] = Math.max(0, Math.floor(Number(el.value) || 0)); paint(); };
    el.style.setProperty('--fill', (el.value / Math.max(1, Number(el.max))) * 100 + '%');
  });

  card.querySelectorAll('[data-cards]').forEach(el => {
    el.onclick = () => {
      const key = el.dataset.cards === 'give' ? 'giveCards' : 'wantCards';
      S.trade[key] = S.trade[key] ? 0 : 1;
      renderTradeModal();
    };
  });

  card.querySelectorAll('[data-cash-input]').forEach(el => {
    el.oninput = () => {
      const key = el.dataset.cashInput === 'give' ? 'giveCash' : 'wantCash';
      S.trade[key] = Math.max(0, Math.floor(Number(el.value) || 0));
    };
  });

  card.querySelectorAll('[data-trade-send]').forEach(el => {
    el.onclick = () => {
      const tr = S.trade;
      if (!tr.toId) return;
      const payload = {
        toId: tr.toId,
        giveProps: tr.giveProps,
        wantProps: tr.wantProps,
        giveCash: tr.giveCash,
        wantCash: tr.wantCash,
        giveCards: tr.giveCards || 0,
        wantCards: tr.wantCards || 0
      };
      const p = tr.counterOf
        ? post('game', { action: 'tradeCounter', payload: Object.assign({ tradeId: tr.counterOf }, payload) })
        : post('game', { action: 'tradeOffer', payload });
      if (p) p.then(res => {
        if (res && res.ok) {
          closeModal();
          S.trade = { toId: null, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 0, wantCards: 0, counterOf: null };
        }
      });
    };
  });
}

function logPanel(g) {
  if (!g.log.length) return '<div class="empty">Nothing has happened yet.</div>';
  const newest = g.log[g.log.length - 1].id;
  const fresh = S.lastPanelLogId !== undefined && newest !== S.lastPanelLogId;
  S.lastPanelLogId = newest;
  return g.log.slice().reverse().map((l, i) =>
    '<div class="log-line ' + l.kind + (fresh && i === 0 ? ' fresh' : '') + '">' + esc(l.text) + '</div>'
  ).join('');
}

function bindPanel(panel) {
  const snap = S.snap;
  const g = snap.game;

  panel.querySelectorAll('[data-player]').forEach(el => {
    el.onclick = () => {
      const id = el.dataset.player;
      if (id === snap.you) return;
      openTradeBuilder(id);
    };
  });

  panel.querySelectorAll('[data-chip]').forEach(el => {
    el.onclick = () => openTile(Number(el.dataset.chip));
  });

  panel.querySelectorAll('[data-trade-with]').forEach(el => {
    el.onclick = () => openTradeBuilder(el.dataset.tradeWith);
  });

  panel.querySelectorAll('[data-tb-open]').forEach(el => {
    el.onclick = () => openTradeInfo(el.dataset.tbOpen, el.dataset.tbKind);
  });
  panel.querySelectorAll('[data-tb-view]').forEach(el => {
    el.onclick = () => { S.tradeBoard.view = el.dataset.tbView; renderGame(); };
  });
  panel.querySelectorAll('[data-tb-pick]').forEach(el => {
    el.onchange = () => { S.tradeBoard[el.dataset.tbPick] = el.value; renderGame(); };
  });

  panel.querySelectorAll('[data-pick]').forEach(el => {
    el.onclick = () => {
      const parts = el.dataset.pick.split(':');
      const key = parts[0] === 'give' ? 'giveProps' : 'wantProps';
      const idx = Number(parts[1]);
      const list = S.trade[key];
      const at = list.indexOf(idx);
      if (at === -1) list.push(idx); else list.splice(at, 1);
      renderGame();
    };
  });

  panel.querySelectorAll('[data-cash]').forEach(el => {
    el.onclick = () => {
      const parts = el.dataset.cash.split(':');
      const key = parts[0] === 'give' ? 'giveCash' : 'wantCash';
      S.trade[key] = Math.max(0, (S.trade[key] || 0) + Number(parts[1]));
      renderGame();
    };
  });

  panel.querySelectorAll('[data-slider]').forEach(el => {
    const paint = () => {
      const max = Number(el.max) || 1;
      el.style.setProperty('--fill', Math.round((Number(el.value) / max) * 100) + '%');
    };
    paint();
    el.oninput = () => {
      const key = el.dataset.slider === 'give' ? 'giveCash' : 'wantCash';
      S.trade[key] = Math.max(0, Math.floor(Number(el.value) || 0));
      paint();
      const box = panel.querySelector('[data-cash="' + el.dataset.slider + '"]');
      if (box && box.value !== String(S.trade[key])) {
        box.value = S.trade[key];
        box.style.width = Math.max(2, String(S.trade[key]).length) + 'ch';
      }
    };
  });

  // an exact amount can be typed: the slider follows the box
  panel.querySelectorAll('[data-cash]').forEach(el => {
    const key = el.dataset.cash === 'give' ? 'giveCash' : 'wantCash';
    const apply = () => {
      const cap = Number(el.max) || 0;
      const v = Math.max(0, Math.min(cap, Math.floor(Number(el.value) || 0)));
      S.trade[key] = v;
      const sl = panel.querySelector('[data-slider="' + el.dataset.cash + '"]');
      if (sl) {
        if (Number(sl.value) !== v) sl.value = v;
        const max = Number(sl.max) || 1;
        sl.style.setProperty('--fill', Math.round((v / max) * 100) + '%');
      }
      el.style.width = Math.max(2, String(v).length) + 'ch';
    };
    el.oninput = apply;
    el.onchange = () => { apply(); el.value = S.trade[key]; };
  });

  panel.querySelectorAll('[data-cash-input]').forEach(el => {
    el.oninput = () => {
      const key = el.dataset.cashInput === 'give' ? 'giveCash' : 'wantCash';
      S.trade[key] = Math.max(0, Math.floor(Number(el.value) || 0));
    };
  });

  panel.querySelectorAll('[data-trade-send]').forEach(el => {
    el.onclick = () => {
      const tr = S.trade;
      if (!tr.toId) return;
      const payload = {
        toId: tr.toId,
        giveProps: tr.giveProps,
        wantProps: tr.wantProps,
        giveCash: tr.giveCash,
        wantCash: tr.wantCash
      };
      const p = tr.counterOf
        ? post('game', { action: 'tradeCounter', payload: Object.assign({ tradeId: tr.counterOf }, payload) })
        : post('game', { action: 'tradeOffer', payload });
      p.then(res => {
        if (res && res.ok) {
          S.trade = { toId: null, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, counterOf: null };
          renderGame();
        }
      });
    };
  });

  panel.querySelectorAll('[data-trade-accept]').forEach(el => {
    el.onclick = () => post('game', { action: 'tradeRespond', payload: { tradeId: el.dataset.tradeAccept, action: 'accept' } });
  });
  panel.querySelectorAll('[data-trade-decline]').forEach(el => {
    el.onclick = () => post('game', { action: 'tradeRespond', payload: { tradeId: el.dataset.tradeDecline, action: 'decline' } });
  });
  panel.querySelectorAll('[data-trade-cancel]').forEach(el => {
    el.onclick = () => post('game', { action: 'tradeCancel', payload: { tradeId: el.dataset.tradeCancel } });
  });
  panel.querySelectorAll('[data-trade-counter]').forEach(el => {
    el.onclick = () => {
      const t = g.trades.find(x => x.id === el.dataset.tradeCounter);
      if (!t) return;
      openTradeBuilder(t.fromId, {
        giveProps: t.wantProps.slice(),
        wantProps: t.giveProps.slice(),
        giveCash: t.wantCash,
        wantCash: t.giveCash,
        giveCards: t.wantCards || 0,
        wantCards: t.giveCards || 0,
        counterOf: t.id
      });
    };
  });
}

/* ---------------- modals ---------------- */

function openModal(kind, html) {
  S.modalKind = kind;
  $('#modal-card').innerHTML = html;
  $('#modal-card').className = 'modal-card' + (kind === 'trade' ? ' centred' : '');
  $('#modal').classList.toggle('centred', kind === 'trade');
  $('#modal').classList.remove('hidden');
  placeToast();
  bindModal(kind);
}

function closeModal() {
  S.modalKind = null;
  S.modalTile = null;
  $('#modal').classList.add('hidden');
  placeToast();
}

function hideModalIf(kind) {
  if (S.modalKind === kind) closeModal();
}

function bindModal(kind) {
  const card = $('#modal-card');
  const close = card.querySelector('[data-close]');
  if (close) close.onclick = closeModal;
  if (kind === 'tile') {
    // Build, sell, mortgage and lift leave the card open, so he can build
    // house after house and close it himself. The card redraws from the next
    // snapshot (see renderGame), so prices, buttons and disabled states all
    // update where he is looking. Everything else closes as before.
    const stays = { build: 1, sellHouse: 1, mortgage: 1, unmortgage: 1 };
    card.querySelectorAll('[data-act]').forEach(b => {
      b.onclick = () => {
        const act = b.dataset.act;
        const tile = Number(b.dataset.tile);
        b.disabled = true;
        const res = post('game', { action: act, payload: { tile } });
        if (!res) { b.disabled = false; return; }
        res.then(r => {
          b.disabled = false;
          if (!r || !r.ok) return;
          if (stays[act]) { S.modalTile = tile; if (S.snap && S.snap.game) openTile(tile); }
          else closeModal();
        });
      };
    });
  }
  if (kind === 'holdings') {
    const t = card.querySelector('[data-trade-with]');
    if (t) t.onclick = () => openTradeBuilder(t.dataset.tradeWith);
  }
  if (kind === 'auction') {
    card.querySelectorAll('[data-bid]').forEach(b => {
      b.onclick = () => post('game', { action: 'bid', payload: { amount: Number(b.dataset.bid) } });
    });
    const pass = card.querySelector('[data-pass]');
    if (pass) pass.onclick = () => post('game', { action: 'pass' });
  }
  if (kind === 'gameover') {
    const again = card.querySelector('[data-act="restart"]');
    if (again) again.onclick = () => { closeModal(); post('restart'); };
    const closeBtn = card.querySelector('[data-close]');
    if (closeBtn) closeBtn.onclick = () => { S.gameOverDismissed = true; closeModal(); };
  }
  if (kind === 'menu') {
    const copy = card.querySelector('[data-copy]');
    if (copy) copy.onclick = copyInvite;
    const rules = card.querySelector('[data-rules]');
    if (rules) rules.onclick = openRules;
    const leave = card.querySelector('[data-leave]');
    if (leave) leave.onclick = leaveRoom;
  }
}

function openTile(i) {
  const snap = S.snap;
  const g = snap && snap.game;
  if (!g) return;
  S.modalTile = i;
  const t = g.tiles[i];
  const owner = t.owner ? g.players.find(p => p.id === t.owner) : null;
  const me = g.players.find(p => p.id === snap.you);
  const meta = g.groups[t.group];
  const isMine = t.owner === snap.you;

  let rows = '';
  if (t.type === 'property') {
    const labels = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];
    rows = '<div class="rent-table">' + t.rents.map((v, idx) => {
      const on = (idx === 0 && t.houses === 0) || idx === t.houses;
      return '<div class="kv' + (on ? ' on' : '') + '"><span>' + labels[idx] + '</span><b>$' + v + '</b></div>';
    }).join('') + '</div>';
    rows += '<div class="kv"><span>Build level</span><b>' +
      (t.houses === 5 ? 'Hotel' : t.houses ? 'House &times;' + t.houses : 'None') + '</b></div>';
    rows += '<div class="kv"><span>House / hotel cost</span><b>$' + t.houseCost + '</b></div>';
  } else if (t.type === 'airport') {
    rows = '<div class="rent-table">' +
      '<div class="kv"><span>1 airport</span><b>$25</b></div>' +
      '<div class="kv"><span>2 airports</span><b>$50</b></div>' +
      '<div class="kv"><span>3 airports</span><b>$100</b></div>' +
      '<div class="kv"><span>4 airports</span><b>$200</b></div></div>';
  } else if (t.type === 'utility') {
    rows = '<div class="rent-table">' +
      '<div class="kv"><span>1 utility</span><b>4x dice</b></div>' +
      '<div class="kv"><span>2 utilities</span><b>10x dice</b></div></div>';
  } else if (t.type === 'tax') {
    rows = '<div class="kv"><span>Pay</span><b>' + (t.percent ? t.percent + '% of your cash' : '$' + t.amount) + '</b></div>';
  }

  let actions = '';
  if (isMine && t.price) {
    const set = g.groups[t.group] ? g.tiles.filter(x => x.group === t.group) : [];
    const fullSet = set.length && set.every(x => x.owner === snap.you);
    const canBuild = t.type === 'property' && fullSet && !set.some(x => x.mortgaged) && t.houses < 5;
    if (t.type === 'property') {
      actions += '<button class="btn" data-act="sellHouse" data-tile="' + t.i + '"' + (t.houses > 0 ? '' : ' disabled') +
        ' title="Sell one building">&#9660; &middot; $' + Math.floor(t.houseCost / 2) + '</button>';
      const canPayHouse = me.money >= t.houseCost;
      actions += '<button class="btn ' + (canBuild && canPayHouse ? 'good' : '') + '" data-act="build" data-tile="' + t.i + '"' +
        (canBuild && canPayHouse ? '' : ' disabled') + ' title="Build one">&#9650; &middot; $' + t.houseCost +
        (t.houses === 4 ? ' &middot; hotel' : '') + '</button>';

    }
    if (g.settings.mortgage) {
      if (t.mortgaged) {
        const cost = Math.ceil(t.mortgage * 1.1);
        actions += '<button class="btn warn" data-act="unmortgage" data-tile="' + t.i + '"' + (me.money >= cost ? '' : ' disabled') + '>Lift mortgage · $' + cost + '</button>';

      } else {
        actions += '<button class="btn warn" data-act="mortgage" data-tile="' + t.i + '"' + (t.houses === 0 ? '' : ' disabled') + '>Mortgage · +$' + t.mortgage + '</button>';
      }
    }
  }

  const sub = owner
    ? 'Owned by ' + owner.name + (t.mortgaged ? ' · mortgaged' : '') + (t.houses ? ' · ' + (t.houses === 5 ? 'hotel' : t.houses + ' house' + (t.houses > 1 ? 's' : '')) : '')
    : (t.price ? 'Unowned · price $' + t.price : 'Board space');

  openModal('tile',
    '<div class="modal-head"><div style="flex:1">' +
    '<div class="modal-title">' + esc(t.name) + '</div>' +
    '<div class="modal-sub">' + esc(sub) + '</div></div>' +
    '<button class="modal-close" data-close="1">×</button></div>' +
    (meta ? '<div style="height:6px;border-radius:3px;background:' + meta.color + '"></div>' : '') +
    rows +
    (t.price ? '<div class="kv"><span>Price</span><b>$' + t.price + '</b></div>' : '') +
    (actions ? '<div class="modal-actions">' + actions + '</div>' : ''));
}

function renderAuctionModal() {
  const snap = S.snap;
  const g = snap.game;
  const a = g.auction;
  const t = g.tiles[a.tileIdx];
  const me = g.players.find(p => p.id === snap.you);
  const high = a.highBidder ? g.players.find(p => p.id === a.highBidder) : null;
  const passed = a.active.indexOf(snap.you) === -1;

  let controls = '';
  if (passed) {
    controls = '<div class="empty">You passed on this one.</div>';
  } else if (me.bankrupt) {
    controls = '<div class="empty">You are out of the game.</div>';
  } else {
    const base = a.high + 10;
    const bids = [base, base + 40, base + 90, base + 190].filter(v => v <= me.money);
    controls = '<div class="modal-actions">' +
      bids.map(v => '<button class="btn" data-bid="' + v + '">$' + v + '</button>').join('') +
      '<button class="btn bad" data-pass="1">Pass</button></div>' +
      (bids.length ? '' : '<div class="action-note">You cannot cover the next bid.</div>');
  }

  const activeNames = a.active.map(id => {
    const p = g.players.find(x => x.id === id);
    return p ? esc(p.name) : '';
  }).filter(Boolean).join(', ');

  openModal('auction',
    '<div class="modal-head"><div style="flex:1">' +
    '<div class="modal-title">Auction · ' + esc(t.name) + '</div>' +
    '<div class="modal-sub">' + esc(high ? 'Highest bid $' + a.high + ' by ' + high.name : 'No bids yet') +
    ' · <span id="auction-clock">15s</span> left</div></div>' +
    '<button class="modal-close" data-close="1">×</button></div>' +
    '<div class="kv"><span>List price</span><b>$' + t.price + '</b></div>' +
    '<div class="kv"><span>Your cash</span><b>$' + me.money + '</b></div>' +
    '<div class="kv"><span>Still bidding</span><b>' + (activeNames || 'nobody') + '</b></div>' +
    controls);
}

function syncAuctionModal() {
  const g = S.snap.game;
  if (!g.auction) { hideModalIf('auction'); return; }
  if (S.modalKind && S.modalKind !== 'auction') return;
  if (S.modalKind !== 'auction') renderAuctionModal();
  else {
    // refresh numbers without losing the open sheet
    renderAuctionModal();
  }
}

function openAuction() {
  if (S.snap && S.snap.game && S.snap.game.auction) renderAuctionModal();
}

function showGameOver() {
  const snap = S.snap;
  const g = snap.game;
  const w = g.players.find(p => p.id === g.winner);
  if (S.modalKind === 'gameover') return;
  if (S.gameOverDismissed && S.gameOverDismissed === g.winner) return;
  const standings = g.players.slice().sort((a, b) => b.worth - a.worth).map((p, idx) =>
    '<div class="pcard"><div class="info"><div class="nm">' + (idx + 1) + '. ' + esc(p.name) + '</div>' +
    '<div class="sub">' + (p.bankrupt ? 'bankrupt' : 'net worth $' + p.worth) + '</div></div>' +
    '<div class="cash">$' + p.money + '</div></div>').join('');
  openModal('gameover',
    '<div class="modal-head"><div style="flex:1"><div class="modal-title">Game over</div>' +
    '<div class="win-name">' + (w ? esc(w.name) + ' wins' : 'Nobody left') + '</div></div>' +
    '<button class="modal-close" data-close="1">×</button></div>' +
    '<div class="standings">' + standings + '</div>' +
    (snap.you === snap.hostId
      ? '<button class="btn primary big" data-act="restart">Back to lobby</button>'
      : '<div class="empty">Waiting for the host to set up another game.</div>'));
}

function toggleSideSheet(force) {
  const el = $('#side-sheet');
  if (!el) return;
  const open = typeof force === 'boolean' ? force : !el.classList.contains('open');
  el.classList.toggle('open', open);
  el.setAttribute('aria-hidden', open ? 'false' : 'true');
  const back = $('#sheet-backdrop');
  if (back) back.classList.toggle('show', open);
  if (open) renderGame();
  placeToast();
}

function openMenu() {
  const snap = S.snap;
  if (!snap) return;
  const link = location.origin + '/?room=' + snap.code;
  openModal('menu',
    '<div class="modal-head"><div style="flex:1"><div class="modal-title">Room ' + esc(snap.code) + '</div>' +
    '<div class="modal-sub">' + esc((snap.game ? snap.game.map.name + ' board · ' : '') + link) + '</div></div>' +
    '<button class="modal-close" data-close="1">×</button></div>' +
    '<button class="btn" data-copy="1">Copy invite link</button>' +
    '<button class="btn" data-rules="1">Rules, board and current settings</button>' +
    '<button class="btn bad" data-leave="1">Leave the game</button>');
}

function openRules() {
  const snap = S.snap;
  const s = snap ? snap.settings : null;
  const on = v => (v ? 'on' : 'off');
  const settingsBlock = s ? (
    '<div class="rent-table">' +
    '<div class="kv"><span>x2 rent on a full country</span><b>' + on(s.doubleRentFullSet) + '</b></div>' +
    '<div class="kv"><span>Vacation cash</span><b>' + on(s.vacationCash) + '</b></div>' +
    '<div class="kv"><span>Auction on decline</span><b>' + on(s.auction) + '</b></div>' +
    '<div class="kv"><span>No rent while owner in prison</span><b>' + on(s.noRentInPrison) + '</b></div>' +
    '<div class="kv"><span>Mortgage allowed</span><b>' + on(s.mortgage) + '</b></div>' +
    '<div class="kv"><span>Even build</span><b>' + on(s.evenBuild) + '</b></div>' +
    '<div class="kv"><span>Starting cash</span><b>$' + s.startingCash + '</b></div>' +
    '<div class="kv"><span>Randomise order</span><b>' + on(s.randomizeOrder) + '</b></div>' +
    '<div class="kv"><span>Turn timer</span><b>' + (s.turnTimer ? s.turnTimer + 's' : 'off') + '</b></div>' +
    '</div>') : '';

  openModal('rules',
    '<div class="modal-head"><div style="flex:1"><div class="modal-title">How it works</div>' +
    '<div class="modal-sub">' + esc(snap && snap.game ? snap.game.map.name + ' board' : '') + '</div></div>' +
    '<button class="modal-close" data-close="1">×</button></div>' +
    '<div style="font-size:13.5px;line-height:1.6;color:var(--muted)">' +
    '<b style="color:#fff">Turns.</b> Roll two dice and move. Doubles roll again; three doubles in a row sends you to Prison. Passing Start pays $200. Landing exactly on Start pays $300, and a card that sends you to Start pays both: $500.<br><br>' +
    '<b style="color:#fff">Buying.</b> Land on an unowned city, airport or utility and buy it or pass. If auctions are on, passing sends it to the highest bidder.<br><br>' +
    '<b style="color:#fff">Rent.</b> Landing on someone else\'s space pays rent. Every country has its own prices and rent scale. Own every city in a country and the base rent doubles; houses and then a hotel raise it much more.<br><br>' +
    '<b style="color:#fff">Building.</b> You need the whole country before you can build. Even build keeps the set level.<br><br>' +
    '<b style="color:#fff">Mortgage.</b> Take 50% of a property\'s price in cash; no rent is collected while mortgaged. Lift it for the loan plus 10%.<br><br>' +
    '<b style="color:#fff">Trading.</b> Trade tab: pick a player, choose properties and cash on both sides, send the offer. They can accept, decline or counter. The swap happens all at once.<br><br>' +
    '<b style="color:#fff">Cards.</b> Treasure and Surprise run in a fixed order and loop back to the first card; they do not shuffle. The amounts come from a player-compiled list, not the real game, and a few cards may be missing.<br><br>' +
    '<b style="color:#fff">Placeholders.</b> City prices, rents, house costs, the tax squares, the prison fine and the bankruptcy rules are reconstructed placeholders, not the real game\'s numbers.<br><br>' +
    '<b style="color:#fff">Losing.</b> If you cannot pay, mortgage or sell to raise the cash, or give up. Last player standing wins.' +
    '</div>' + settingsBlock +
    '<button class="btn primary big sheet-close" data-close="1">Close</button>');
}

function copyInvite() {
  const snap = S.snap;
  if (!snap) return;
  const link = location.origin + '/?room=' + snap.code;
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = link;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('Invite link copied.'); }
    catch (e) { toast(link); }
    document.body.removeChild(ta);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(() => toast('Invite link copied.'), fallback);
  } else fallback();
}

function leaveRoom() {
  if (!confirm('Leave the game?')) return;
  post('leave').then(() => {
    closeNetwork();
    clearSession();
    closeModal();
    S.snap = null;
    S.tileEls = [];
    S.tokenEls = {};
    S.trade = { toId: null, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, counterOf: null };
    const layer = $('#token-layer');
    if (layer) layer.innerHTML = '';
    setScreen('home');
    paintHomeSwatches();
  });
}

$('#modal').addEventListener('click', e => {
  if (e.target.id === 'modal') closeModal();
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
