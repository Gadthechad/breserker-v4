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
  { key: 'vacationCash', title: 'Om Zakaria cash', sub: 'Taxes and bank payments collect at Om Zakaria. Whoever lands there takes the pot.', type: 'toggle' },
  { key: 'auction', title: 'Auction', sub: 'If someone declines a property, it goes to the highest bidder.', type: 'toggle' },
  { key: 'noRentInPrison', title: "Don't collect rent while in prison", sub: 'No rent is paid on property whose owner is in prison.', type: 'toggle' },
  { key: 'mortgage', title: 'Mortgage', sub: 'Mortgage a property for 50% of its cost. No rent while mortgaged.', type: 'toggle' },
  { key: 'evenBuild', title: 'Even build', sub: 'Houses and hotels must be built and sold evenly within a set.', type: 'toggle' },
  { key: 'startingCash', title: 'Starting cash', sub: 'How much money everyone starts with.', type: 'cash' },
  { key: 'randomizeOrder', title: 'Randomize player order', sub: 'Shuffle the turn order when the game begins.', type: 'toggle' },
  { key: 'turnTimer', title: 'Turn timer', sub: 'Auto-plays the turn when the clock runs out. Off by default.', type: 'timer' }
];
const CASH_OPTIONS = [1000, 1500, 2000, 2500, 3000, 3200, 3500, 4000, 5000, 7500, 10000, 15000, 20000];
const WONDERS_CASH_OPTIONS = [3000, 3500, 4000, 5000];
const TIMER_OPTIONS = [{ v: 0, label: 'Off' }, { v: 30, label: '30s' }, { v: 60, label: '60s' }, { v: 120, label: '2 min' }];
/* World Wonders layout: ONE explicit per-tile rect table (fractions of
   the board box) drives the tile grid, token placement, highlights,
   the dice centre and move animation, so a non-uniform ring can never
   drift between systems. Hierarchy: corners are a fraction of a side
   tile, wonders get the room, Surprise is corner-tier. */
const WONDERS_COL_FR = [0.72, 2.58, 2.58, 0.72];
const WONDERS_ROW_FR = [0.82, 2.38, 2.38, 0.82];
const WONDERS_TILE_RECTS = [
  { i: 0,  row: 1, col: 1, x: 0,      y: 0,      w: 0.1091, h: 0.1281 },
  { i: 1,  row: 1, col: 2, x: 0.1091, y: 0,      w: 0.3909, h: 0.1281 },
  { i: 2,  row: 1, col: 3, x: 0.5,    y: 0,      w: 0.3909, h: 0.1281 },
  { i: 3,  row: 1, col: 4, x: 0.8909, y: 0,      w: 0.1091, h: 0.1281 },
  { i: 4,  row: 2, col: 4, x: 0.8909, y: 0.1281, w: 0.1091, h: 0.3719 },
  { i: 5,  row: 3, col: 4, x: 0.8909, y: 0.5,    w: 0.1091, h: 0.3719 },
  { i: 6,  row: 4, col: 4, x: 0.8909, y: 0.8719, w: 0.1091, h: 0.1281 },
  { i: 7,  row: 4, col: 3, x: 0.5,    y: 0.8719, w: 0.3909, h: 0.1281 },
  { i: 8,  row: 4, col: 2, x: 0.1091, y: 0.8719, w: 0.3909, h: 0.1281 },
  { i: 9,  row: 4, col: 1, x: 0,      y: 0.8719, w: 0.1091, h: 0.1281 },
  { i: 10, row: 3, col: 1, x: 0,      y: 0.5,    w: 0.1091, h: 0.3719 },
  { i: 11, row: 2, col: 1, x: 0,      y: 0.1281, w: 0.1091, h: 0.3719 }
];
const WONDERS_CENTRE_RECT = { row: '2 / 4', col: '2 / 4', x: 0.1091, y: 0.1281, w: 0.7818, h: 0.7438 };
function wondersGridCss(fr) {
  return fr.map(v => 'minmax(0,' + v + 'fr)').join(' ');
}
function tileLayoutRect(i, count, boardW, boardH) {
  if (count > 12 || !WONDERS_TILE_RECTS[i]) return null;
  const r = WONDERS_TILE_RECTS[i];
  return { x: r.x * boardW, y: r.y * boardH, w: r.w * boardW, h: r.h * boardH, row: r.row, col: r.col };
}


/* ---------------- boot ---------------- */

function boot() {
  S.color = localStorage.getItem('landlord.color') || '';
  S.char = localStorage.getItem('landlord.char') || '';
  const nameInput = $('#name-input');
  nameInput.value = localStorage.getItem('landlord.name') || '';

  // Invite links are /?room=XXXXX (copyInvite builds them). A #XXXXX or
  // #room=XXXXX hash is accepted too, so a link mangled by a chat app still
  // lands on the Join button instead of the create button.
  const params = new URLSearchParams(location.search);
  let roomFromLink = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (!roomFromLink && location.hash) {
    const h = location.hash.replace(/^#\/?/, '');
    const hm = h.match(/^(?:room=)?([A-Za-z0-9]{4,5})$/);
    if (hm) roomFromLink = hm[1].toUpperCase();
  }
  S.inviteCode = roomFromLink || '';
  if (roomFromLink) $('#code-input').value = roomFromLink;
  paintHome();

  nameInput.addEventListener('input', () => {
    localStorage.setItem('landlord.name', nameInput.value.trim());
    paintHomeSwatches();
    paintCharPickers();
  });
  // Enter does the one obvious thing: Join on an invite link, Play otherwise.
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-primary').click(); });

  $('#btn-primary').addEventListener('click', () => {
    if (S.inviteCode) joinRoom(S.inviteCode);
    else createRoom();
  });
  $('#btn-create-link').addEventListener('click', createRoom);
  $('#btn-join').addEventListener('click', () => joinRoom($('#code-input').value));
  $('#btn-join-toggle').addEventListener('click', () => {
    const row = $('#join-reveal');
    const open = row.classList.contains('hidden');
    row.classList.toggle('hidden', !open);
    $('#btn-join-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) $('#code-input').focus();
  });
  $('#btn-char-toggle').addEventListener('click', () => {
    const panel = $('#char-panel');
    const open = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !open);
    $('#btn-char-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { paintHomeSwatches(); paintCharPickers(); }
  });
  $('#code-input').addEventListener('input', e => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  });
  $('#code-input').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom($('#code-input').value); });

  $('#btn-copy').addEventListener('click', copyInvite);
  const markRoom = $('#mark-room');
  if (markRoom) markRoom.addEventListener('click', copyInvite);
  $('#btn-start').addEventListener('click', () => post('start'));
  $('#btn-side').addEventListener('click', () => { S.tab = 'trade'; renderGame(); toggleSideSheet(true); });
  $('#btn-chat').addEventListener('click', () => { S.tab = 'chat'; renderGame(); toggleSideSheet(true); });
  const chatTop = $('#btn-chat-top');
  if (chatTop) chatTop.addEventListener('click', () => { S.tab = 'chat'; renderGame(); toggleSideSheet(true); });
  const menuBtn = $('#btn-menu');
  if (menuBtn) menuBtn.addEventListener('click', openMenu);
  const giveMinuteBtn = $('#btn-give-minute');
  if (giveMinuteBtn) giveMinuteBtn.addEventListener('click', () => {
    giveMinuteBtn.disabled = true;
    post('game', { action: 'giveMinute' }).then(() => { giveMinuteBtn.disabled = false; });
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
  // The pull-up handle is a real control (Great, 2026-12-23): tap or drag
  // up expands the action sheet over the dead space with players + your
  // properties; tap or drag down collapses it. The side sheet's handle
  // pulls down / taps to close.
  bindSheetHandle($('#action-sheet-handle'), {
    onTap: () => setActionSheetOpen(!S.actionSheetOpen),
    onDragUp: () => setActionSheetOpen(true),
    onDragDown: () => setActionSheetOpen(false)
  });
  bindSheetHandle($('#side-sheet-handle'), {
    onTap: () => toggleSideSheet(false),
    onDragUp: () => toggleSideSheet(true),
    onDragDown: () => toggleSideSheet(false)
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    const sheet = $('#side-sheet');
    if (sheet && sheet.classList.contains('open')) { toggleSideSheet(false); return; }
    if (S.modalKind) closeModal();
  });
  const rulesBtn = $('#btn-rules');
  if (rulesBtn) rulesBtn.addEventListener('click', openRules);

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
    nameEl.addEventListener('input', paintHomeGate);
    paintHomeGate();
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
  // An invite link to a DIFFERENT room wins over a saved seat: a friend who
  // taps the link must land on Join for that room, not silently back in
  // their old game. Same room (or no link) resumes as before.
  if (saved && (!S.inviteCode || saved.code === S.inviteCode)) resume(saved);
  else { setScreen('home'); paintHome(); paintHomeSwatches(); paintCharPickers(); }

  window.addEventListener('resize', () => { lockBoardBox(); }, { passive: true });
  window.addEventListener('orientationchange', () => { setTimeout(lockBoardBox, 220); }, { passive: true });
  setInterval(tickClock, 250);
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
    if (!r.ok) { clearSession(); setScreen('home'); paintHome(); paintHomeSwatches(); paintCharPickers(); return; }
    saveSession({ code: saved.code, playerId: saved.playerId, token: saved.token });
    connect();
  } catch (e) {
    setScreen('home');
    paintHome();
    paintHomeSwatches();
    paintCharPickers();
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
    paintCharPickers();
  };
  paintCharToggle();
}

/* The home screen has exactly two shapes. No invite: one huge Play button
   (creates a private room), Join-with-a-code and Your-character under it.
   Invite link: the huge button is Join game for that room, the code is
   shown, and creating a room is only a small text link at the bottom. */
function paintHome() {
  const invite = S.inviteCode || '';
  const banner = $('#invite-banner');
  if (banner) {
    banner.classList.toggle('hidden', !invite);
    if (invite) banner.innerHTML = 'You&rsquo;re invited to room <b>' + esc(invite) + '</b>';
  }
  const label = $('#btn-primary-label');
  if (label && !S.homeBusy) label.textContent = invite ? 'Join game' : 'Play';
  const sub = $('#hero-sub');
  if (sub) sub.textContent = invite
    ? 'Type your name and tap Join game. That\u2019s it.'
    : 'Creates a private room \u2014 send the link to your friends.';
  const joinToggle = $('#btn-join-toggle');
  if (joinToggle) joinToggle.classList.toggle('hidden', !!invite);
  const createLink = $('#btn-create-link');
  if (createLink) createLink.classList.toggle('hidden', !invite);
  const scr = $('#screen-home');
  if (scr) scr.classList.toggle('invited', !!invite);
  paintHomeGate();
  paintCharToggle();
}

/* A name is required before entering: the buttons stay disabled until there
   is one, so nobody ends up in a game called after a browser autofill. */
function paintHomeGate() {
  const nameEl = $('#name-input');
  const ok = !!(nameEl && nameEl.value.trim()) && !S.homeBusy;
  const p = $('#btn-primary'), j = $('#btn-join'), cl = $('#btn-create-link');
  if (p) p.disabled = !ok;
  if (j) j.disabled = !ok;
  if (cl) cl.disabled = !ok;
  const hint = $('#home-hint');
  if (hint && !hint.classList.contains('error-text')) {
    hint.textContent = (nameEl && nameEl.value.trim())
      ? 'No accounts, no install. Send the link, everyone plays in a browser.'
      : 'Type your name first.';
  }
}

function homeBusy(busy, label) {
  S.homeBusy = busy;
  const l = $('#btn-primary-label');
  if (l) l.textContent = busy ? label : (S.inviteCode ? 'Join game' : 'Play');
  paintHomeGate();
}

function homeError(msg) {
  const h = $('#home-hint');
  if (!h) return;
  h.textContent = msg;
  h.classList.add('error-text');
  clearTimeout(homeError.t);
  homeError.t = setTimeout(() => {
    h.classList.remove('error-text');
    paintHomeGate();
  }, 7000);
}

async function createRoom() {
  if (S.homeBusy) return;
  const name = ($('#name-input').value || '').trim();
  if (!name) { homeError('Type your name first.'); $('#name-input').focus(); return; }
  homeBusy(true, 'Creating\u2026');
  try {
    const r = await fetch('/api/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, color: S.color, character: myCharacter() })
    });
    const data = await r.json();
    if (!r.ok) { homeBusy(false); homeError(data.error || 'Could not create the room.'); return; }
    localStorage.setItem('landlord.name', name);
    saveSession({ code: data.code, playerId: data.playerId, token: data.token });
    homeBusy(false);
    connect();
  } catch (e) {
    homeBusy(false);
    homeError('Could not reach the server. Check your connection and try again.');
  }
}

async function joinRoom(codeRaw) {
  if (S.homeBusy) return;
  const code = String(codeRaw || '').trim().toUpperCase();
  if (code.length < 4) { homeError('Type the room code first.'); return; }
  const name = ($('#name-input').value || '').trim();
  if (!name) { homeError('Type your name first.'); $('#name-input').focus(); return; }
  homeBusy(true, 'Joining\u2026');
  try {
    const r = await fetch('/api/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name, color: S.color, character: myCharacter() })
    });
    const data = await r.json();
    if (!r.ok) {
      homeBusy(false);
      // Dead link, full room, game already started: say so plainly, show the
      // code so it can be checked/fixed, and leave "create your own room"
      // right there at the bottom. Never silently create a room instead.
      homeError((data.error || 'Could not join that room.') + ' You can fix the code below, or create your own room.');
      const row = $('#join-reveal');
      if (row) row.classList.remove('hidden');
      const inp = $('#code-input');
      if (inp) inp.value = code;
      return;
    }
    localStorage.setItem('landlord.name', name);
    saveSession({ code: data.code, playerId: data.playerId, token: data.token });
    homeBusy(false);
    connect();
  } catch (e) {
    homeBusy(false);
    homeError('Could not reach the server. Check your connection and tap Join again.');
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
  // A double-tap must not send the same action twice (two identical trade
  // offers, a roll followed by an error toast). Identical requests already
  // in flight are dropped; different ones still go through.
  const flightKey = type + ':' + JSON.stringify(data || {});
  S.inFlight = S.inFlight || {};
  if (S.inFlight[flightKey]) return null;
  S.inFlight[flightKey] = true;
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
  } finally {
    delete S.inFlight[flightKey];
  }
}

/* Bankrupt spectators only (server enforces it): drop the seat, clear the
   saved session so reopening does not rejoin this game, back home. */
async function leaveRoom() {
  const res = await post('leave');
  if (!res || !res.ok) return;
  closeNetwork();
  clearSession();
  S.snap = null;
  S.inviteCode = '';
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  setScreen('home');
  paintHome(); paintHomeSwatches(); paintCharPickers();
}

function applySnapshot(snap) {
  const prev = S.snap;
  S.snap = snap;
  // The server owns character picks: if ours was taken when we joined it
  // gave us a different one, so adopt what everyone else actually sees.
  const meSnap = (snap.players || []).find(p => p.id === snap.you);
  if (meSnap && meSnap.character && meSnap.character !== S.char) {
    S.char = meSnap.character;
    localStorage.setItem('landlord.char', S.char);
    S._charKey = null;
  }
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
      S._confettiDone = false;
      S.prevTurnId = undefined;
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

/* ---- characters ----------------------------------------------------------
   Nine original SVG pawns (Zakaria the monkey joined in v7.3). Since v7.9
   the server owns the pick: it is sent on create/join, can be changed in
   the lobby, is unique per room, and rides in every snapshot, so every
   screen shows the same character for the same player. localStorage only
   remembers your preference for the next room. The seat-order assignment
   below is just a fallback for a player with no server character.
   The player colour is the disc + ring, the initial rides in a corner badge,
   so colour, shape and letter all say who it is at phone size. */
const CHARACTERS = [
  { id: 'robot',  label: 'Robot' },
  { id: 'cat',    label: 'Cat' },
  { id: 'rocket', label: 'Rocket' },
  { id: 'crown',  label: 'King' },
  { id: 'frog',   label: 'Frog' },
  { id: 'panda',  label: 'Panda' },
  { id: 'alien',  label: 'Alien' },
  { id: 'fox',    label: 'Fox' },
  { id: 'zakaria', label: 'Zakaria' }
];
const CHAR_GLYPH = {
  robot: '<rect x="23" y="6" width="2.4" height="6" rx="1.2" fill="#fff"/><circle cx="24" cy="5.4" r="2.8" fill="#ffd166" stroke="#171128" stroke-width="1.4"/>' +
    '<rect x="11" y="12" width="26" height="22" rx="6" fill="#f4f6ff" stroke="#171128" stroke-width="2"/>' +
    '<rect x="7.5" y="19" width="4" height="8" rx="2" fill="#ffd166" stroke="#171128" stroke-width="1.4"/><rect x="36.5" y="19" width="4" height="8" rx="2" fill="#ffd166" stroke="#171128" stroke-width="1.4"/>' +
    '<circle cx="18.5" cy="21" r="3" fill="#171128"/><circle cx="29.5" cy="21" r="3" fill="#171128"/>' +
    '<circle cx="19.5" cy="20" r="1" fill="#fff"/><circle cx="30.5" cy="20" r="1" fill="#fff"/>' +
    '<rect x="18" y="27.5" width="12" height="3.6" rx="1.8" fill="#171128"/><path d="M21 27.5v3.6M24 27.5v3.6M27 27.5v3.6" stroke="#f4f6ff" stroke-width="1.1"/>',
  cat: '<path d="M13 20 L11 8 L21 13 Z" fill="#fff" stroke="#171128" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="M35 20 L37 8 L27 13 Z" fill="#fff" stroke="#171128" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="M14.5 16.5 L13.8 11.5 L18.5 14 Z" fill="#ff9db0"/><path d="M33.5 16.5 L34.2 11.5 L29.5 14 Z" fill="#ff9db0"/>' +
    '<ellipse cx="24" cy="26" rx="14.5" ry="12" fill="#fff" stroke="#171128" stroke-width="2"/>' +
    '<circle cx="18.5" cy="24" r="2.4" fill="#171128"/><circle cx="29.5" cy="24" r="2.4" fill="#171128"/>' +
    '<path d="M22.4 29h3.2l-1.6 2z" fill="#ff6b8a"/><path d="M24 31c0 1.6-1.8 2.2-3 1.4M24 31c0 1.6 1.8 2.2 3 1.4" fill="none" stroke="#171128" stroke-width="1.5" stroke-linecap="round"/>' +
    '<path d="M8 28l6 1M9 33l5.5-1M40 28l-6 1M39 33l-5.5-1" stroke="#171128" stroke-width="1.4" stroke-linecap="round"/>',
  rocket: '<path d="M24 4c5.5 4.5 8 10.5 8 18l-8 5-8-5c0-7.5 2.5-13.5 8-18z" fill="#f4f6ff" stroke="#171128" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="M16.5 22c-3.5 2-5.5 6-5.5 10l6-2.5z" fill="#ff5d6c" stroke="#171128" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<path d="M31.5 22c3.5 2 5.5 6 5.5 10l-6-2.5z" fill="#ff5d6c" stroke="#171128" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<circle cx="24" cy="17" r="4.6" fill="#57c8ff" stroke="#171128" stroke-width="2"/><circle cx="22.4" cy="15.4" r="1.4" fill="#fff"/>' +
    '<path d="M20.5 31c.8 4 1.8 6.5 3.5 9 1.7-2.5 2.7-5 3.5-9z" fill="#ffb020" stroke="#171128" stroke-width="1.6" stroke-linejoin="round"/>',
  crown: '<circle cx="24" cy="29" r="11" fill="#ffd9a8" stroke="#171128" stroke-width="2"/>' +
    '<path d="M11 20 L9 8 L18 14 L24 5 L30 14 L39 8 L37 20 Z" fill="#ffd166" stroke="#171128" stroke-width="2" stroke-linejoin="round"/>' +
    '<circle cx="24" cy="14.5" r="2.2" fill="#ff5d6c"/><circle cx="15" cy="16.5" r="1.7" fill="#57c8ff"/><circle cx="33" cy="16.5" r="1.7" fill="#57c8ff"/>' +
    '<circle cx="19.5" cy="28" r="2.2" fill="#171128"/><circle cx="28.5" cy="28" r="2.2" fill="#171128"/>' +
    '<path d="M19.5 34c1.5 1.8 7.5 1.8 9 0" fill="none" stroke="#171128" stroke-width="1.8" stroke-linecap="round"/>' +
    '<circle cx="15.5" cy="32.5" r="2" fill="#ff9db0" opacity=".8"/><circle cx="32.5" cy="32.5" r="2" fill="#ff9db0" opacity=".8"/>',
  frog: '<circle cx="15" cy="14" r="6" fill="#3ecf6e" stroke="#171128" stroke-width="2"/><circle cx="33" cy="14" r="6" fill="#3ecf6e" stroke="#171128" stroke-width="2"/>' +
    '<circle cx="15" cy="14" r="3.4" fill="#fff"/><circle cx="33" cy="14" r="3.4" fill="#fff"/>' +
    '<circle cx="15.8" cy="14.8" r="1.8" fill="#171128"/><circle cx="33.8" cy="14.8" r="1.8" fill="#171128"/>' +
    '<ellipse cx="24" cy="28" rx="15" ry="11.5" fill="#3ecf6e" stroke="#171128" stroke-width="2"/>' +
    '<ellipse cx="24" cy="33" rx="8.5" ry="5" fill="#d8ffd8"/>' +
    '<path d="M15 28c3 3.5 15 3.5 18 0" fill="none" stroke="#171128" stroke-width="2" stroke-linecap="round"/>' +
    '<circle cx="13" cy="31" r="2.2" fill="#ff9db0" opacity=".85"/><circle cx="35" cy="31" r="2.2" fill="#ff9db0" opacity=".85"/>',
  panda: '<circle cx="13" cy="13" r="6" fill="#23203a" stroke="#171128" stroke-width="1.6"/><circle cx="35" cy="13" r="6" fill="#23203a" stroke="#171128" stroke-width="1.6"/>' +
    '<ellipse cx="24" cy="26" rx="14.5" ry="13" fill="#fff" stroke="#171128" stroke-width="2"/>' +
    '<ellipse cx="17.5" cy="23" rx="4" ry="5" fill="#23203a" transform="rotate(-18 17.5 23)"/><ellipse cx="30.5" cy="23" rx="4" ry="5" fill="#23203a" transform="rotate(18 30.5 23)"/>' +
    '<circle cx="18" cy="22.5" r="1.6" fill="#fff"/><circle cx="30" cy="22.5" r="1.6" fill="#fff"/>' +
    '<ellipse cx="24" cy="29.5" rx="2.6" ry="1.9" fill="#23203a"/>' +
    '<path d="M24 31.4c0 1.8-2 2.6-3.4 1.8M24 31.4c0 1.8 2 2.6 3.4 1.8" fill="none" stroke="#171128" stroke-width="1.5" stroke-linecap="round"/>',
  alien: '<path d="M24 5c8.5 0 14 6.5 14 15 0 9-7 17-14 17S10 29 10 20C10 11.5 15.5 5 24 5z" fill="#7df0b2" stroke="#171128" stroke-width="2"/>' +
    '<ellipse cx="17" cy="21" rx="4.4" ry="6" fill="#171128" transform="rotate(-24 17 21)"/><ellipse cx="31" cy="21" rx="4.4" ry="6" fill="#171128" transform="rotate(24 31 21)"/>' +
    '<circle cx="15.6" cy="18" r="1.3" fill="#fff"/><circle cx="29.6" cy="18" r="1.3" fill="#fff"/>' +
    '<path d="M20 32.5c1.4 1.2 6.6 1.2 8 0" fill="none" stroke="#171128" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path d="M24 5V2.5" stroke="#171128" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="3.4" r="0.1" fill="none"/>',
  zakaria: '<circle cx="10" cy="22" r="6.5" fill="#a9713f" stroke="#171128" stroke-width="2"/>' +
    '<circle cx="38" cy="22" r="6.5" fill="#a9713f" stroke="#171128" stroke-width="2"/>' +
    '<circle cx="10" cy="22" r="3" fill="#e8c39a"/><circle cx="38" cy="22" r="3" fill="#e8c39a"/>' +
    '<ellipse cx="24" cy="24" rx="14" ry="13" fill="#a9713f" stroke="#171128" stroke-width="2"/>' +
    '<ellipse cx="24" cy="27" rx="10" ry="8.5" fill="#e8c39a"/>' +
    '<circle cx="18.5" cy="22" r="2.3" fill="#171128"/><circle cx="29.5" cy="22" r="2.3" fill="#171128"/>' +
    '<circle cx="19.3" cy="21.2" r=".8" fill="#fff"/><circle cx="30.3" cy="21.2" r=".8" fill="#fff"/>' +
    '<ellipse cx="24" cy="28.5" rx="2.2" ry="1.5" fill="#8a5a30"/>' +
    '<path d="M18.5 32.5c2 2.2 9 2.2 11 0" fill="none" stroke="#171128" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path d="M17 13c2-2.4 4.5-3.6 7-3.6s5 1.2 7 3.6" fill="none" stroke="#171128" stroke-width="2" stroke-linecap="round"/>',
  fox: '<path d="M12 22 L9 6 L22 13 Z" fill="#ff8a3c" stroke="#171128" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="M36 22 L39 6 L26 13 Z" fill="#ff8a3c" stroke="#171128" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="M13.5 17 L12 10.5 L19 14 Z" fill="#5b3418"/><path d="M34.5 17 L36 10.5 L29 14 Z" fill="#5b3418"/>' +
    '<path d="M10 22c0-4 6-7 14-7s14 3 14 7c0 8-7 16-14 16S10 30 10 22z" fill="#ff8a3c" stroke="#171128" stroke-width="2"/>' +
    '<path d="M14 27c2.5 6 6 11 10 11s7.5-5 10-11c-3 1.6-6.5 2.4-10 2.4S17 28.6 14 27z" fill="#fff"/>' +
    '<circle cx="17.5" cy="22" r="2.3" fill="#171128"/><circle cx="30.5" cy="22" r="2.3" fill="#171128"/>' +
    '<path d="M21.4 31.5h5.2L24 35z" fill="#171128"/>'
};
function myCharacter() {
  const id = S.char || localStorage.getItem('landlord.char') || '';
  return CHARACTERS.some(c => c.id === id) ? id : '';
}
function charAssignment() {
  const snap = S.snap;
  const players = (snap && snap.game && snap.game.players) || (snap && snap.players) || [];
  const key = players.map(p => p.id + ':' + (p.character || '')).join(',') + '|' + (snap ? snap.you : '') + '|' + myCharacter();
  if (S._charKey === key && S._charMap) return S._charMap;
  const map = {};
  const used = {};
  players.forEach(p => {
    if (p.character && CHARACTERS.some(c => c.id === p.character) && !used[p.character]) {
      map[p.id] = p.character; used[p.character] = true;
    }
  });
  const mine = myCharacter();
  if (snap && mine && !map[snap.you] && !used[mine]) { map[snap.you] = mine; used[mine] = true; }
  players.forEach((p, i) => {
    if (map[p.id]) return;
    let k = i % CHARACTERS.length;
    while (used[CHARACTERS[k].id]) k = (k + 1) % CHARACTERS.length;
    map[p.id] = CHARACTERS[k].id;
    used[CHARACTERS[k].id] = true;
  });
  S._charKey = key; S._charMap = map;
  return map;
}
function charFor(p) {
  if (!p) return 'robot';
  return charAssignment()[p.id] || CHARACTERS[0].id;
}
let charSeq = 0;
function charSvg(p, opts) {
  opts = opts || {};
  const color = (p && p.color) || '#8b6ce0';
  const charId = opts.charId || charFor(p);
  const initial = esc(((p && p.name) || '?').slice(0, 1).toUpperCase());
  charSeq += 1;
  const gid = 'cg' + charSeq;
  const hi = mixHex(color, '#ffffff', 0.38);
  const lo = mixHex(color, '#000000', 0.30);
  return '<svg class="char-svg" viewBox="0 0 48 48" aria-hidden="true">' +
    '<defs><radialGradient id="' + gid + '" cx="35%" cy="24%" r="85%">' +
    '<stop offset="0%" stop-color="' + hi + '"/><stop offset="55%" stop-color="' + color + '"/><stop offset="100%" stop-color="' + lo + '"/>' +
    '</radialGradient></defs>' +
    '<circle cx="24" cy="24" r="21.5" fill="url(#' + gid + ')"/>' +
    '<circle cx="24" cy="24" r="21.5" fill="none" stroke="#ffffff" stroke-width="3"/>' +
    '<circle cx="24" cy="24" r="23" fill="none" stroke="rgba(10,6,24,.85)" stroke-width="1.6"/>' +
    '<g>' + (CHAR_GLYPH[charId] || CHAR_GLYPH.robot) + '</g>' +
    (opts.badge === false ? '' :
      '<circle cx="38.5" cy="38.5" r="7.6" fill="#171128" stroke="#ffffff" stroke-width="2"/>' +
      '<text x="38.5" y="42.2" text-anchor="middle" font-size="9.5" font-weight="900" fill="#ffffff" font-family="inherit">' + initial + '</text>') +
    '</svg>';
}
function avatarHtml(p, cls) {
  return '<div class="' + (cls || 'avatar') + ' char-avatar" style="--pc:' + p.color + '" title="' + esc(p.name || '') + '">' + charSvg(p) + '</div>';
}
/* The collapsed "Your character" button on the home screen shows the
   current pick, so the first screen stays calm and the picker is one tap
   away. */
function paintCharToggle() {
  const face = $('#char-toggle-face');
  const label = $('#char-toggle-label');
  if (!face && !label) return;
  const name = ($('#name-input') && $('#name-input').value.trim()) || 'You';
  const chosen = myCharacter();
  const meta = CHARACTERS.find(c => c.id === chosen);
  if (face) {
    face.innerHTML = charSvg(
      { id: '__me', name, color: S.color || '#8b6ce0' },
      { charId: chosen || CHARACTERS[0].id, badge: false });
  }
  if (label) label.textContent = meta ? meta.label : 'Your character';
}

function paintCharPickers() {
  const name = ($('#name-input') && $('#name-input').value.trim()) || 'You';
  const preview = { id: (S.snap && S.snap.you) || '__me', name, color: S.color || '#8b6ce0' };
  const chosen = myCharacter();
  const taken = {};
  if (S.snap) (S.snap.players || []).forEach(p => { if (p.id !== S.snap.you && p.character) taken[p.character] = p.name; });
  ['#home-chars', '#lobby-chars'].forEach(sel => {
    const wrap = $(sel);
    if (!wrap) return;
    const key = chosen + '|' + preview.color + '|' + preview.name + '|' + Object.keys(taken).sort().join(',');
    if (wrap.dataset.key === key && wrap.children.length) return;
    wrap.dataset.key = key;
    wrap.innerHTML = CHARACTERS.map(c =>
      '<button type="button" class="char-pick' + (c.id === chosen ? ' sel' : '') + (taken[c.id] ? ' taken' : '') + '" data-char="' + c.id + '"' +
      (taken[c.id] ? ' disabled title="Taken by ' + esc(taken[c.id]) + '"' : '') +
      ' aria-label="' + c.label + (taken[c.id] ? ' (taken)' : '') + '" aria-pressed="' + (c.id === chosen ? 'true' : 'false') + '">' +
      charSvg(preview, { charId: c.id, badge: false }) + '<span>' + c.label + '</span></button>').join('');
    wrap.onclick = e => {
      const b = e.target.closest('[data-char]');
      if (!b) return;
      S.char = b.dataset.char;
      localStorage.setItem('landlord.char', S.char);
      S._charKey = null;
      paintCharPickers();
      if (S.snap) { render(); if (S.snap.status === 'lobby') post('profile', { character: S.char }); }
    };
  });
  paintCharToggle();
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

  paintCharPickers();
  renderMapPicker();
  renderSettings();

  const startBtn = $('#btn-start');
  startBtn.classList.toggle('hidden', !isHost);
  startBtn.disabled = snap.players.length < 2;
  $('#lobby-hint').textContent = isHost
    ? (snap.players.length < 2 ? 'One more player and you can start.' : 'Everyone in? Start the game.')
    : 'The host starts the game when everyone is in.';
}

/* Flat line art, one glyph per board, drawn in the middle of its mini
   board. An unknown icon name falls back to a plain map glyph so a new
   board file can never leave an empty card. */
const MAP_ART = {
  globe: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">' +
    '<circle cx="24" cy="24" r="15"/><ellipse cx="24" cy="24" rx="6.6" ry="15"/>' +
    '<path d="M9.4 24h29.2M12.6 16.6h22.8M12.6 31.4h22.8"/></svg>',
  pyramids: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M4 37h40"/><path d="M16 37L25.5 14 35 37"/><path d="M25.5 37 33 22.5 40 37"/>' +
    '<path d="M11.5 37 17.5 26"/></svg>',
  clover: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="17" cy="17" r="7.5"/><circle cx="31" cy="17" r="7.5"/>' +
    '<circle cx="17" cy="30" r="7.5"/><circle cx="31" cy="30" r="7.5"/>' +
    '<path d="M24 30c0 6-2 9-6 12"/></svg>',
  skull: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M13 36v-6c-3-2.4-5-6-5-10.4C8 11.6 15.2 6 24 6s16 5.6 16 13.6c0 4.4-2 8-5 10.4v6"/>' +
    '<path d="M13 36h22M18 36v5M24 36v5M30 36v5"/>' +
    '<circle cx="17.5" cy="21" r="3.4"/><circle cx="30.5" cy="21" r="3.4"/>' +
    '<path d="M24 25l-2 4h4z"/></svg>',
  temple: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M6 16L24 7l18 9"/><path d="M8 20h32"/>' +
    '<path d="M12 20v15M19 20v15M29 20v15M36 20v15"/>' +
    '<path d="M8 39h32M5 43h38"/></svg>',
  map: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M6 12l11-4 14 5 11-4v28l-11 4-14-5-11 4z"/><path d="M17 8v28M31 13v28"/></svg>'
};

/* Board preview from the map list's real tiles: the actual board with
   names, price pills, flag coins and building markers, at whatever size
   the board really is (40 squares, or 12 on World Wonders). The lobby
   card shows it small; the Preview button opens it big enough to read. */
function previewBoardHtml(m, big) {
  const tiles = (m && Array.isArray(m.preview)) ? m.preview : [];
  const count = tiles.length || 40;
  const q = Math.max(1, Math.round(count / 4));
  let cells = '';
  for (let i = 0; i < count; i++) {
    const t = tiles[i] || { type: 'go', name: '' };
    const pos = tileGridPos(i, count);
    const corner = i % q === 0;
    const hex = (typeof t.c === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.c)) ? t.c : null;
    let pill = '';
    if (t.price) pill = t.price + ' $';
    else if (t.percent) pill = '%' + t.percent;
    else if (t.amount) pill = t.amount + ' $';
    const label = corner ? cornerLabel(t.type) : t.name;
    const art = t.flag
      ? '<span class="pv-flag"><img src="/flags/' + esc(t.flag) + '.svg" alt="" draggable="false"></span>'
      : (corner ? '<span class="pv-ico">' + (CORNER_ICON[t.type] || '') + '</span>'
                : '<span class="pv-ico">' + kindIcon(t) + '</span>');
    const ownerBlock = t.owner
      ? '<span class="pv-owner" style="background:' + esc(t.ownerColor || '#8b6ce0') + '"></span>' : '';
    const buildings = t.houses ? housesHtml(t) : '';
    cells += '<span class="pv-tile pv-i' + i + ' ' + edgeClass(i, count) + ' k-' + esc(t.type) + (corner ? ' corner' : '') + '"' +
      ' style="grid-row:' + pos.r + ';grid-column:' + pos.c +
      (hex ? ';--g:' + hex : '') + '">' +
      ownerBlock +
      (t.type === 'jail' ? '<span class="pv-lane">Passing by</span>' : '') +
      (!t.owner && pill && !corner ? '<span class="pv-price">' + esc(pill) + '</span>' : '') +
      '<span class="pv-name">' + esc(label) + '</span>' + art + buildings + '</span>';
  }
  // World Wonders proportions come from the Richup screenshot: narrow
  // corners, wide top/bottom slabs, tall side slabs (2 per side). The
  // old equal grid inverted that - portrait top tiles, landscape sides.
  const small = count <= 12;
  const cols = small ? wondersGridCss(WONDERS_COL_FR)
    : 'minmax(0,1.35fr) repeat(' + Math.max(1, q - 1) + ', minmax(0,1fr)) minmax(0,1.35fr)';
  const rows = small ? wondersGridCss(WONDERS_ROW_FR) : cols;
  return '<span class="pv-board' + (big ? ' big' : '') + (small ? ' small-board' : '') + '"' +
    ' style="grid-template-columns:' + cols + ';grid-template-rows:' + rows + '" aria-hidden="true">' + cells +
    '<span class="pv-centre" style="grid-row:2 / ' + (q + 1) + ';grid-column:2 / ' + (q + 1) + '">' +
    (MAP_ART[m.icon] || MAP_ART.map) +
    (big ? '<b>' + esc(m.name) + '</b>' : '') + '</span></span>';
}
function miniBoardHtml(m, big) { return previewBoardHtml(m, big); }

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
    return '<div class="map-card' + (on ? ' on' : '') + (isHost ? '' : ' locked') + '">' +
      '<button class="map-main" data-map="' + esc(m.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
      ' aria-label="' + esc(m.name) + (on ? ', selected' : '') + '">' +
      miniBoardHtml(m, false) +
      '<span class="map-name">' + esc(m.name) + '</span>' +
      '<span class="map-sub">' + esc(m.tagline || '') + '</span>' +
      '</button>' +
      '<button class="map-preview-btn" data-map-preview="' + esc(m.id) + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>' +
      'Preview</button>' +
      (on ? '<span class="map-tick" aria-hidden="true">\u2713</span>' : '') +
      '</div>';
  }).join('') + '</div>' +
    (chosen && chosen.pricingNote ? '<p class="map-note">' + esc(chosen.pricingNote) + '</p>' : '');
  wrap.querySelectorAll('[data-map]').forEach(b => {
    b.onclick = () => {
      if (isHost) post('map', { mapId: b.dataset.map });
      else openMapPreview(b.dataset.map);
    };
  });
  wrap.querySelectorAll('[data-map-preview]').forEach(b => {
    b.onclick = () => openMapPreview(b.dataset.mapPreview);
  });
  requestAnimationFrame(fitPreviewNames);
}

function openMapPreview(mapId) {
  const snap = S.snap;
  if (!snap) return;
  const m = (snap.maps || []).find(x => x.id === mapId);
  if (!m) return;
  const isHost = snap.you === snap.hostId;
  const on = m.id === snap.mapId;
  openModal('mappreview',
    '<div class="modal-head"><div style="flex:1">' +
    '<div class="modal-sub" style="text-transform:uppercase;letter-spacing:2px;font-size:11px">Board preview</div>' +
    '<div class="modal-title">' + esc(m.name) + '</div>' +
    (m.tagline ? '<div class="modal-sub">' + esc(m.tagline) + '</div>' : '') +
    '</div><button class="modal-close" data-close="1" aria-label="Close">\u00d7</button></div>' +
    '<div class="map-preview-wrap">' + miniBoardHtml(m, true) + '</div>' +
    (m.pricingNote ? '<p class="map-note">' + esc(m.pricingNote) + '</p>' : '') +
    '<div class="modal-actions">' +
    (on
      ? '<button class="btn primary" data-close="1">\u2713 Selected</button>'
      : isHost
        ? '<button class="btn primary" data-map-select="' + esc(m.id) + '">Select this board</button>'
        : '<button class="btn" data-close="1">The host picks the board</button>') +
    '</div>');
  requestAnimationFrame(fitPreviewNames);
  setTimeout(fitPreviewNames, 380); // after the sheet settles / fonts land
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
      const opts = (snap.mapId === 'world-wonders' ? WONDERS_CASH_OPTIONS : CASH_OPTIONS).slice();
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
      flyRent(ev.playerId, ev.toId, ev.amount);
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
      flashTile(ev.tileIdx, 'bought');
      break;
    case 'auctionwon':
      cue('coin');
      toast(nameOf(ev.playerId) + ' wins the auction for $' + ev.amount + '.');
      break;
    case 'debt':
      if (ev.playerId === me) toast('You are $' + ev.amount + ' short. Mortgage, sell, or trade for cash.', true);
      else toast(nameOf(ev.playerId) + ' is $' + ev.amount + ' short.', true);
      break;
    case 'trade':
      if (ev.toId === me) { cue('turn'); toast(nameOf(ev.playerId) + ' wants to trade with you.'); }
      break;
    case 'tradeaccepted':
      cue('coin');
      toast('Trade done.');
      break;
    case 'tradedeclined':
      toast('Trade declined.');
      break;
    case 'bankrupt': {
      cue('door');
      toast(nameOf(ev.playerId) + (ev.voluntary ? ' went bankrupt.' : ' is bankrupt.'), true);
      // Bankruptcy closes the table's modals (trade/tile/menu/confirm); a
      // still-running auction reopens fresh from syncAuctionModal, and
      // game-over replaces it when the last solvent player wins.
      if (S.modalKind && S.modalKind !== 'gameover') closeModal();
      toggleSideSheet(false);
      break;
    }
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
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show', 'flip-in');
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

/* A bought/built tile flashes once so the eye lands on what changed. */
function flashTile(idx, cls) {
  if (idx == null || REDUCED) return;
  const el = S.tileEls[idx];
  if (!el) return;
  el.classList.remove(cls || 'bought');
  void el.offsetWidth;
  el.classList.add(cls || 'bought');
  setTimeout(() => el.classList.remove(cls || 'bought'), 750);
}

/* Lightweight win confetti: a few dozen CSS pieces, transform/opacity only. */
function confetti() {
  if (REDUCED || S._confettiDone) return;
  S._confettiDone = true;
  let layer = $('#confetti-layer');
  if (!layer) { layer = document.createElement('div'); layer.id = 'confetti-layer'; document.body.appendChild(layer); }
  const colours = ['#ffd166', '#ff5d6c', '#57c8ff', '#3ecf6e', '#a78bfa', '#ff9db0'];
  for (let i = 0; i < 70; i++) {
    const bit = document.createElement('i');
    bit.className = 'confetti-bit';
    bit.style.left = (Math.random() * 100) + 'vw';
    bit.style.background = colours[i % colours.length];
    bit.style.animationDelay = (Math.random() * 0.7) + 's';
    bit.style.animationDuration = (2.2 + Math.random() * 1.6) + 's';
    bit.style.setProperty('--drift', (Math.random() * 160 - 80) + 'px');
    bit.style.setProperty('--spin', (Math.random() * 720 - 360) + 'deg');
    if (i % 3 === 0) bit.style.borderRadius = '50%';
    layer.appendChild(bit);
  }
  setTimeout(() => { layer.innerHTML = ''; }, 4800);
}

/* Incoming trade: a slide-in banner above the action sheet, never a modal
   hijack. Tap it (or the Trade button badge) to open the offer. */
function renderTradeBanner() {
  const meBanner = S.snap && S.snap.game &&
    S.snap.game.players.find(p => p.id === S.snap.you);
  if (meBanner && meBanner.bankrupt) {
    const b = $('#trade-banner');
    if (b) b.classList.remove('show');
    return;
  }
  const banner = $('#trade-banner');
  if (!banner || !S.snap || !S.snap.game) return;
  const g = S.snap.game;
  const inc = g.trades.filter(t => t.toId === S.snap.you);
  const floatBadge = $('#trade-float-badge');
  if (floatBadge) {
    floatBadge.textContent = String(inc.length);
    floatBadge.classList.toggle('hidden', !inc.length);
  }
  const btnSide = $('#btn-side');
  if (btnSide) btnSide.classList.toggle('has-offer', !!inc.length);
  // Badge counts incoming offers only; the panel lists every live trade.
  // Say so on the badge itself so the number is never read as live total.
  if (floatBadge) {
    floatBadge.title = inc.length + ' incoming trade offer' + (inc.length === 1 ? '' : 's') +
      ' (' + g.trades.length + ' live trade' + (g.trades.length === 1 ? '' : 's') + ' at the table)';
    floatBadge.setAttribute('aria-label', floatBadge.title);
  }
  if (btnSide) btnSide.setAttribute('aria-label',
    'Trade — allowed any time' + (inc.length ? '. ' + inc.length + ' incoming offer' + (inc.length === 1 ? '' : 's') : ''));
  const sheet = $('#side-sheet');
  const sheetOpen = !!(sheet && sheet.classList.contains('open'));
  // The banner must never cover the trade list's View buttons: while the
  // side sheet is open the list itself is the way in, banner stands down.
  if (!inc.length || sheetOpen || S.tradeBannerDismissed === inc[0].id || S.modalKind === 'trade') {
    banner.classList.remove('show');
    if (!inc.length) S._bannerKey = null;
    return;
  }
  const from = g.players.find(x => x.id === inc[0].fromId);
  const bannerKey = inc[0].id + '|' + (from ? from.name + from.color : '');
  if (S._bannerKey === bannerKey && banner.classList.contains('show')) return;
  S._bannerKey = bannerKey;
  banner.innerHTML =
    '<button class="tb-main" id="trade-banner-open">' + (from ? faceHtml(from) : '') +
    '<span><b>' + esc(from ? from.name : 'Someone') + '</b> wants to trade<small>Tap to view the offer</small></span>' +
    '<span class="tb-view">View</span></button>' +
    '<button class="tb-x" id="trade-banner-x" aria-label="Dismiss trade offer">&times;</button>';
  banner.classList.add('show');
  const open = $('#trade-banner-open');
  if (open) open.onclick = () => openTradeView(inc[0].id);
  const x = $('#trade-banner-x');
  if (x) x.onclick = () => { S.tradeBannerDismissed = inc[0].id; banner.classList.remove('show'); };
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
  // Visible turn timer (Great, 2026-12-23): a small pill in the dead space
  // that only appears once the player on the clock has been idle 20
  // seconds, counting down what is left of the lobby timer setting. The
  // idle clock starts at the later of the deadline being set (turn/phase
  // change) and that player's last successful action, so acting hides it
  // again. No lobby timer, no pill - there is nothing counting down.
  const pill = $('#turn-timer');
  if (pill) {
    const secs = g.settings && g.settings.turnTimer;
    const idleSince = Math.max(g.deadlineSetAt || 0, g.lastTurnActionAt || 0);
    const leftMs = g.deadline ? g.deadline - Date.now() : 0;
    const idleMs = idleSince ? Date.now() - idleSince : 0;
    const show = !!(secs > 0 && g.deadline && g.phase !== 'over' &&
      idleMs >= 20000 && leftMs > 0);
    pill.classList.toggle('hidden', !show);
    if (show) {
      const cur = g.players.find(p => p.id === g.turnPlayerId);
      const debtor = g.debt && g.players.find(p => p.id === g.debt.playerId);
      const who = debtor || cur;
      const left = Math.ceil(leftMs / 1000);
      const m = Math.floor(left / 60), sec = left % 60;
      pill.textContent = '⏱ ' + (who ? who.name + ' · ' : '') +
        m + ':' + (sec < 10 ? '0' : '') + sec;
      pill.classList.toggle('urgent', left <= 10);
      pill.setAttribute('aria-label',
        (who ? who.name + ' has ' : '') + left + ' seconds left this turn');
    }
  }
  // Give 1 minute: other solvent players only, once per absence, and only
  // when the player on the clock has actually gone quiet - idle at least
  // half the preset AND inside the final stretch (max(10s, preset/4)) -
  // so it never shows at the end of an ordinary turn being played. The
  // server re-checks all of it.
  const giveBtn = $('#btn-give-minute');
  if (giveBtn) {
    const grant = g.minuteGrant;
    const me = g.players.find(p => p.id === S.snap.you);
    const absent = grant && g.players.find(p => p.id === grant.playerId);
    const leftMs = g.deadline ? g.deadline - Date.now() : 0;
    const idleSince = Math.max(g.deadlineSetAt || 0, g.lastTurnActionAt || 0);
    const idleMs = idleSince ? Date.now() - idleSince : 0;
    const show = !!(grant && !grant.used && absent && me && !me.bankrupt &&
      me.id !== absent.id && g.phase !== 'over' &&
      idleMs >= grant.idleSeconds * 1000 &&
      leftMs > 0 && leftMs <= grant.windowSeconds * 1000);
    giveBtn.classList.toggle('hidden', !show);
    if (show) giveBtn.textContent = 'Give ' + absent.name + ' 1 minute';
  }
  const auctionClock = $('#auction-clock');
  if (auctionClock && g.auction) {
    const leftMs = Math.max(0, g.auction.endsAt - Date.now());
    const leftS = Math.ceil(leftMs / 1000);
    auctionClock.textContent = '🔨 Sold in ' + leftS;
    const card = $('#modal-card');
    if (card) card.classList.toggle('auction-urgent', leftMs <= 5000);
    const leader = g.auction.highBidder
      ? g.players.find(p => p.id === g.auction.highBidder) : null;
    const leaderColor = leader ? leader.color : '#ffb020';
    // Each bid resets a fixed 10s window, so progress is left/10s.
    const progress = Math.max(0, Math.min(1, leftMs / 10000));
    const bar = $('#auction-bar-fill');
    if (bar) {
      bar.style.transform = 'scaleX(' + progress + ')';
      bar.style.background = leaderColor;
    }
    const dot = $('#auction-bar-dot');
    if (dot) {
      dot.style.left = (progress * 100) + '%';
      dot.style.background = leaderColor;
    }
    if (leftS <= 3 && leftS > 0 && S._auctionTickS !== leftS) { S._auctionTickS = leftS; cue('tick', { rate: 1.6 }); }
  }
}

/* ---------------- game screen ---------------- */

const GROUP_FALLBACK = {
  airport: '#cfc7e8',
  utility: '#8fe3c4',
  treasure: '#ffb35c',
  surprise: '#8b5cff',
  tax: '#ff7a7a',
  refund: '#5be08a'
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
  refund: '<svg viewBox="0 0 24 24"><rect x="2.6" y="7" width="18.8" height="10.5" rx="1.8" fill="#35c46b"/><rect x="2.6" y="7" width="18.8" height="3" rx="1.5" fill="#5be08a"/><circle cx="12" cy="12.2" r="3" fill="#d8ffd8"/><text x="12" y="14.6" text-anchor="middle" font-size="6.5" font-weight="900" fill="#14532d">$</text></svg>',
  // Go to prison: a plain white skull, like the reference corner
  gotojail: '<svg viewBox="0 0 24 24" fill="none" stroke="#f2eefc" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 17.5v-3C5 13.2 4 11.3 4 9 4 5.4 7.6 2.8 12 2.8S20 5.4 20 9c0 2.3-1 4.2-2.5 5.5v3"/><path d="M6.5 17.5h11M9 17.5v3M12 17.5v3M15 17.5v3"/><circle cx="8.8" cy="10.5" r="1.7" fill="#f2eefc" stroke="none"/><circle cx="15.2" cy="10.5" r="1.7" fill="#f2eefc" stroke="none"/><path d="M12 13l-1 2h2z" fill="#f2eefc" stroke="none"/></svg>'
};
const CORNER_ICON = { go: SVG.go, jail: SVG.jail, vacation: SVG.vacation, gotojail: SVG.gotojail };
const KIND_ICON = { airport: SVG.airport, utility: SVG.utility, surprise: SVG.surprise, treasure: SVG.treasure, tax: SVG.tax, refund: SVG.refund };
// A tax square shows a percent sheet when it takes a share, a diamond ring
// when it takes a flat amount.
function kindIcon(t) {
  if (t.type === 'tax') return t.amount ? SVG.ring : SVG.tax;
  return KIND_ICON[t.type] || '';
}

// Same ring as Richup: Start top-left, then clockwise along the top,
// down the right side, right to left along the bottom, up the left side.
// Sized from the board itself: 40 squares -> 11x11, World Wonders'
// 12 squares -> 4x4 with two squares between corners.
function boardSide(count) { return Math.max(1, Math.round((count || 40) / 4)); }
function tileGridPos(i, count) {
  const q = boardSide(count || 40);
  if (i === 0) return { r: 1, c: 1 };
  if (i < q) return { r: 1, c: 1 + i };
  if (i === q) return { r: 1, c: q + 1 };
  if (i < q * 2) return { r: 1 + (i - q), c: q + 1 };
  if (i === q * 2) return { r: q + 1, c: q + 1 };
  if (i < q * 3) return { r: q + 1, c: q + 1 - (i - q * 2) };
  if (i === q * 3) return { r: q + 1, c: 1 };
  return { r: q + 1 - (i - q * 3), c: 1 };
}

function edgeClass(i, count) {
  const q = boardSide(count || 40);
  if (i % q === 0) return 'corner';
  if (i < q) return 'edge-top';
  if (i < q * 2) return 'edge-right';
  if (i < q * 3) return 'edge-bottom';
  return 'edge-left';
}

function buildBoardIfNeeded() {
  const g = S.snap && S.snap.game;
  const count = g ? g.tiles.length : 40;
  if (S.tileEls.length === count && S.boardBuiltFor === count) return;
  const board = $('#board');
  S.tileEls.forEach(el => { if (el && el.parentNode) el.parentNode.removeChild(el); });
  S.tileEls = [];
  const q = boardSide(count);
  const grid = '1.35fr repeat(' + Math.max(1, q - 1) + ', minmax(0, 1fr)) 1.35fr';
  if (count <= 12) {
    // Richup World Wonders proportions: narrow corners, wide top/bottom
    // slabs, tall side slabs - not a square-ish 4x4 of equal tiles.
    board.style.gridTemplateColumns = wondersGridCss(WONDERS_COL_FR);
    board.style.gridTemplateRows = wondersGridCss(WONDERS_ROW_FR);
  } else {
    board.style.gridTemplateColumns = grid;
    board.style.gridTemplateRows = grid;
  }
  board.dataset.count = String(count);
  board.classList.toggle('small-board', count <= 12);
  const centre = $('#board-center');
  if (centre) {
    if (count <= 12) {
      centre.style.gridColumn = WONDERS_CENTRE_RECT.col;
      centre.style.gridRow = WONDERS_CENTRE_RECT.row;
    } else {
      centre.style.gridColumn = '2 / ' + (q + 1);
      centre.style.gridRow = '2 / ' + (q + 1);
    }
  }
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const rect = tileLayoutRect(i, count, 1, 1);
    const pos = rect ? { r: rect.row, c: rect.col } : tileGridPos(i, count);
    const el = document.createElement('div');
    el.className = 'tile ' + edgeClass(i, count);
    el.dataset.i = String(i);
    el.style.gridRow = String(pos.r);
    el.style.gridColumn = String(pos.c);
    frag.appendChild(el);
    S.tileEls[i] = el;
  }
  board.appendChild(frag);
  S.boardBuiltFor = count;
  S.layout = null;
  S.houses = {};
  const layer = $('#token-layer');
  if (layer) layer.innerHTML = '';
  S.tokenEls = {};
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

const CORNER_LABEL = { go: 'START', jail: 'In Prison', vacation: 'Om Zakaria', gotojail: 'Go to prison' };
function cornerLabel(type) { return CORNER_LABEL[type] || ''; }

// White on a dark colour, near-black on a light one (deed banner).
function readableOn(hex) {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6) return '#ffffff';
  const n = parseInt(h, 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 168 ? '#171128' : '#ffffff';
}

/* Full names, always. Side tiles run the name vertically along the tile
   (the Richup way) so "Manchester" fits whole; top/bottom names wrap at
   the space and shrink a touch. No SALVA, no TREA-SURE, no VENI-CE. */
function shortTileName(t) {
  // Full names, always (Richup fits them on two lines; the fitter shrinks
  // a long name, it never chops it into an abbreviation).
  return String(t.name || '');
}

/* Buildings, Richup-minimal: ONE small white house glyph with the count
   beside it (house x3), or one white hotel glyph. It sits on the tile's
   outer edge where the price pill was - no fanned houses, no pill
   spilling over the neighbours, name and flag coin untouched. */
const HOUSE_GLYPH = '<svg class="house-glyph" viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M12 2.8 22 11.6h-2.8V21h-5v-5.6H9.8V21h-5v-9.4H2z" fill="#ffffff"/></svg>';
const HOTEL_GLYPH = '<svg class="hotel-glyph" viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M5 21V5.5A1.5 1.5 0 0 1 6.5 4h11A1.5 1.5 0 0 1 19 5.5V21h-4.6v-4.4H9.6V21z" fill="#ffffff"/>' +
  '<rect x="8" y="7" width="2.6" height="2.6" fill="#2a2547"/><rect x="13.4" y="7" width="2.6" height="2.6" fill="#2a2547"/>' +
  '<rect x="8" y="11.4" width="2.6" height="2.6" fill="#2a2547"/><rect x="13.4" y="11.4" width="2.6" height="2.6" fill="#2a2547"/></svg>';
function housesHtml(t) {
  if (!t.houses) return '';
  if (t.houses === 5) {
    return '<div class="houses hotel-wrap" title="Hotel">' + HOTEL_GLYPH + '</div>';
  }
  const n = t.houses;
  return '<div class="houses" title="' + n + (n === 1 ? ' house' : ' houses') + '">' +
    HOUSE_GLYPH + (n > 1 ? '<b>&times;' + n + '</b>' : '') + '</div>';
}

function updateTiles() {
  const g = S.snap.game;
  const cur = g.currency || '$';
  for (let i = 0; i < g.tiles.length; i++) {
    const t = g.tiles[i];
    const el = S.tileEls[i];
    if (!el) continue;
    const isCorner = i % boardSide(g.tiles.length) === 0;
    const color = groupColor(g, t);
    const owner = t.owner ? g.players.find(p => p.id === t.owner) : null;
    el.className = 'tile ti-' + i + ' ' + edgeClass(i, g.tiles.length) + ' k-' + t.type +
      (owner ? ' owned' : '') + (t.mortgaged ? ' mortgaged' : '') +
      (t.houses > 0 ? ' has-houses' : '') + (isCorner ? ' corner' : '');
    el.style.setProperty('--g', color);
    el.style.setProperty('--owner', owner ? owner.color : 'transparent');
    el.title = t.name + (owner ? ' \u00b7 owned by ' + owner.name : '') +
      (t.mortgaged ? ' \u00b7 mortgaged' : '');
    // a new building settles onto its tile instead of appearing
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
    if (isCorner) {
      el.classList.add('c' + i);
      el.classList.add('c-' + t.type);
      // Prison keeps its passing-by lane along the outer edge
      if (t.type === 'jail') html += '<div class="clane">Passing by</div>';
      html += '<div class="cico">' + (CORNER_ICON[t.type] || '') + '</div>';
      html += '<div class="clabel">' + esc(cornerLabel(t.type)) + '</div>';
      // The money sitting at Om Zakaria, as one quiet pill.
      if (t.type === 'vacation' && g.pot > 0) {
        html += '<div class="csub">' + esc(cur) + g.pot + '</div>';
      }
    } else {
      /* Calm tile: a small grey price pill on the outer edge ("280 $",
         "%10", "75 $"), the full name, and the flag coin on the inner
         edge. Once bought the price goes away and that outer block turns
         solid owner colour, Richup-style, so ownership is the first
         thing you see on a phone - a price still showing reads as
         "for sale". Rent stays one tap away on the deed. */
      let pill = '';
      if (t.price) pill = t.price + ' ' + esc(cur);
      else if (t.percent) pill = '%' + t.percent;
      else if (t.amount) pill = t.amount + ' ' + esc(cur);
      if (owner) html += '<div class="owner-block" aria-hidden="true"></div>';
      else if (pill) html += '<div class="tprice"><span>' + pill + '</span></div>';

      if (t.type === 'property') {
        const coin = tileArt(g, t) || '<span class="glyph">' + MAP_ART.temple + '</span>';
        html += '<div class="tflag">' + coin + '</div>';
      } else {
        html += '<div class="tico">' + kindIcon(t) + '</div>';
      }
      html += '<div class="tname"><span>' + esc(shortTileName(t)) + '</span></div>';
      if (t.mortgaged) html += '<div class="mort-tag">mortgaged</div>';
    }

    html += housesHtml(t);
    el.innerHTML = html;
  }
  fitTileNames();
}

/* No name is ever cut or hyphenated. The stylesheet sets the size; this
   only shrinks a long name until the whole word fits its box - side names
   run vertically along the tile and may wrap into a second column
   ("San Francisco"), top/bottom names wrap at the space ("Water
   Company"). A single long word ("Constantine") shrinks, never breaks. */
function fitOneName(box) {
  const span = box.querySelector('span');
  if (!span) return;
  span.style.fontSize = '';
  span.style.transform = '';
  const cs = getComputedStyle(span);
  const base = parseFloat(cs.fontSize) || 9;
  const text = (span.textContent || '').trim();
  if (!text) return;
  const vertical = cs.writingMode.indexOf('vertical') === 0;
  const COND = 0.85; // stylesheet scaleX/scaleY
  /* Fit against the real layout, not a canvas estimate: canvas metrics
     disagreed with the rendered glyphs and long names clipped. Shrink
     stepwise until the rendered text (after condensing) fits its box.
     Only long names shrink; short names keep the stylesheet size. */
  // the tile clips, not the name box (the box can be wider than the tile),
  // so the rendered text must fit the tile itself with a small margin
  const tile = box.closest('.tile');
  const maxW = Math.min(box.clientWidth, tile ? tile.clientWidth - 3 : box.clientWidth);
  const maxH = Math.min(box.clientHeight, tile ? tile.clientHeight - 3 : box.clientHeight);
  const fits = () => vertical
    ? (span.scrollHeight * COND <= maxH &&
       span.scrollWidth <= box.clientWidth + 1)
    : (span.scrollWidth * COND <= maxW &&
       span.scrollHeight <= box.clientHeight + 1);
  let size = base;
  span.style.fontSize = size.toFixed(2) + 'px';
  let guard = 0;
  while (!fits() && size > 5.2 && guard < 40) {
    size *= 0.94;
    span.style.fontSize = size.toFixed(2) + 'px';
    guard += 1;
  }
}

window.addEventListener('resize', () => {
  if (!S.snap || !S.snap.game) return;
  updateTiles();
  positionTokens();
});

let fitRetries = 0;
// glyph widths change when webfonts land; refit once they are in
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => { fitRetries = 0; fitTileNames(); });
}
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

/* Preview names: shrink until the whole name fits its box (side names run
   vertically and may wrap to a second column). Never truncated - the
   v7.3 preview clipped side names and the jail lane rendered giant. */
function fitPreviewNames() {
  document.querySelectorAll('.pv-board:not(.small-board) .pv-name').forEach(el => {
    if (!el.clientWidth || !el.clientHeight) return;
    el.style.fontSize = '';
    let size = parseFloat(getComputedStyle(el).fontSize) || 7;
    let guard = 0;
    const over = () => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return r.width > el.clientWidth + 0.2 || r.height > el.clientHeight + 0.2 ||
        el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    };
    while (over() && size > 3.6 && guard < 40) {
      size *= 0.93;
      el.style.fontSize = size.toFixed(2) + 'px';
      guard += 1;
    }
  });
}

function faceHtml(p, cls) {
  return '<div class="' + (cls || 'face') + ' char-face" style="--pc:' + p.color + '">' + charSvg(p, { badge: false }) + '</div>';
}

// Solvent players in turn order first, bankrupt spectators after them:
// out of the game is shown, never silently dropped from the table.
function displayPlayers(g) {
  const inOrder = g.order.map(id => g.players.find(p => p.id === id)).filter(Boolean);
  const out = g.players.filter(p => g.order.indexOf(p.id) === -1);
  return inOrder.concat(out);
}

function renderPlayersBar() {
  const snap = S.snap;
  const g = snap.game;
  const bar = $('#players-bar');
  if (!bar || !g) return;
  bar.classList.toggle('many', g.players.length > 4);
  // a six-seat cash row takes two rows on a narrow phone, so the board gives
  // up that height rather than letting the header slide off the top
  const scr = $('#screen-game');
  if (scr) scr.classList.toggle('many', g.players.length > 4);
  bar.innerHTML = displayPlayers(g).map(p => {
    const turn = g.turnPlayerId === p.id && g.phase !== 'over';
    return '<div class="pbar-item' + (turn ? ' turn' : '') + (turn && S.turnJustChanged ? ' just-turn' : '') + (p.bankrupt ? ' out' : '') + (p.money < 0 ? ' in-debt' : '') + '" data-player="' + p.id + '" style="--pc:' + p.color + '">' +
      faceHtml(p) +
      '<span class="who">' + esc(p.name) + '</span>' +
      (p.bankrupt ? '<span class="out-label">Out</span>' : '') +
      '<span class="cash' + (p.money < 0 ? ' neg' : '') + '" data-money="' + p.id + '">$' + p.money + '</span></div>';
  }).join('');
  animateMoneyBar(g);
}

/* The cash figure ticks up or down instead of jumping, the way the real
   game counts it out. The old value survives re-renders in S.moneyShown. */
function animateMoneyBar(g) {
  g.players.forEach(p => {
    const id = p.id;
    const el = document.querySelector('[data-money="' + id + '"]');
    if (!p || !el) return;
    const from = S.moneyShown[id];
    if (from === undefined) { S.moneyShown[id] = p.money; return; }
    if (from === p.money) return;
    const delta = p.money - from;
    const start = performance.now();
    // bigger swings count a little longer, small ones stay snappy
    const dur = Math.min(650, 300 + Math.abs(delta) * 0.35);
    // a quiet tick under the count, the way a till counts out notes
    let lastTick = 0;
    const step = now => {
      const k = Math.min(1, (now - start) / dur);
      const ease = 1 - Math.pow(1 - k, 3);
      const v = Math.round(from + delta * ease);
      // remember where the count got to: a re-render mid-count (the bar is
      // rebuilt on every snapshot) resumes from here instead of jumping
      S.moneyShown[id] = v;
      el.textContent = '$' + v;
      if (now - lastTick > 90) { lastTick = now; cue('tick', { rate: 1.5, gain: 0.35 }); }
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    // the delta, with its minus, floats under the chip and fades: the same
    // thing the reference does under its cash chips. Once per balance, so a
    // resumed count does not float the remainder as a second delta.
    S.moneyFloated = S.moneyFloated || {};
    if (delta && S.moneyFloated[id] !== p.money) { S.moneyFloated[id] = p.money; floatMoney(id, delta); }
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
  el.innerHTML = '<i class="mf-coin"></i>' + (delta > 0 ? '+$' : '-$') + Math.abs(delta);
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
  const ids = g.players.filter(p => !p.bankrupt).map(p => p.id);
  Object.keys(S.tokenEls).forEach(id => {
    if (ids.indexOf(id) === -1) {
      if (S.tokenEls[id].parentNode) S.tokenEls[id].parentNode.removeChild(S.tokenEls[id]);
      delete S.tokenEls[id];
    }
  });
  g.players.filter(p => !p.bankrupt).forEach(p => {
    let el = S.tokenEls[p.id];
    if (!el) {
      el = document.createElement('div');
      el.className = 'token';
      el.dataset.pid = p.id;
      layer.appendChild(el);
      S.tokenEls[p.id] = el;
    }
    const sig = p.color + '|' + charFor(p) + '|' + (p.name || '') + '|' + (p.bankrupt ? 'out' : 'in');
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.innerHTML = '<span class="token-shadow"></span><span class="token-body">' + charSvg(p, { badge: false }) + '</span>' +
        (p.bankrupt ? '<span class="token-x">&times;</span>' : '');
    }
    el.classList.toggle('out', !!p.bankrupt);
    el.classList.toggle('mine', p.id === S.snap.you);
    el.classList.toggle('active', g.turnPlayerId === p.id && g.phase !== 'over');
  });
}

function positionTokens(skipId) {
  const g = S.snap.game;
  if (!g) return;
  const byTile = {};
  g.players.filter(p => !p.bankrupt).forEach(p => {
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

function tokenSvg(p) {
  return charSvg(typeof p === 'object' ? p : { color: p, name: '?' });
}

function tokenSize(tileW, tileH) {
  // A clean disc that does not swallow the tile's name: ~68% of the tile's
  // shorter side (about 20px on a 360px phone, 24px at 430px). Stacks
  // still shrink to their grid cell.
  const short = Math.min(tileW || 0, tileH || tileW || 0) || 0;
  return Math.max(14, Math.min(24, Math.round(short * 0.54)));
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
  const count = S.tileEls.length;
  const tiles = S.tileEls.map((el, i) => {
    const rect = tileLayoutRect(i, count, br.width, br.height);
    if (rect) return rect;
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
  const size = Math.max(13, Math.min(tokenSize(w, h), Math.floor(cell)));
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
  const body = el.querySelector('.token-body') || el.firstElementChild;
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
            { transform: 'translateY(0) scale(1.12,.88)' },
            { transform: 'translateY(-42%) scale(1.06,1.1)' },
            { transform: 'translateY(0) scale(1.14,.86)', offset: 0.82 },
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
  box.classList.add('tumbling');
  clearInterval(diceTumble);
  const start = performance.now();
  diceTumble = setInterval(() => {
    if (performance.now() - start > 430) {
      clearInterval(diceTumble);
      diceTumble = null;
      box.classList.remove('tumbling');
      box.classList.add('settled');
      setTimeout(() => box.classList.remove('settled'), 380);
      renderDice();
      cue('throw');
      return;
    }
    box.innerHTML = dieHtml(1 + Math.floor(Math.random() * 6)) + dieHtml(1 + Math.floor(Math.random() * 6));
  }, 55);
}

/* Rent: a few coins travel from the payer's token to the owner's. */
function flyRent(fromId, toId, amount) {
  if (REDUCED) return;
  const a = S.tokenEls[fromId], b = S.tokenEls[toId];
  const layer = $('#fx-layer');
  if (!a || !b || !layer) return;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), rl = layer.getBoundingClientRect();
  const x0 = ra.left - rl.left + ra.width / 2, y0 = ra.top - rl.top + ra.height / 2;
  const x1 = rb.left - rl.left + rb.width / 2, y1 = rb.top - rl.top + rb.height / 2;
  for (let i = 0; i < 6; i++) {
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
  if (amount) {
    const lab = document.createElement('div');
    lab.className = 'rent-label';
    lab.textContent = '-$' + amount;
    lab.style.left = x0 + 'px';
    lab.style.top = (y0 - 16) + 'px';
    layer.appendChild(lab);
    const dx = x1 - x0, dy = y1 - y0;
    const anim = lab.animate([
      { transform: 'translate(-50%,0) scale(.8)', opacity: 0 },
      { transform: 'translate(calc(-50% + ' + dx * 0.5 + 'px),' + (dy * 0.5 - 22) + 'px) scale(1.15)', opacity: 1, offset: 0.45 },
      { transform: 'translate(calc(-50% + ' + dx + 'px),' + dy + 'px) scale(.9)', opacity: 0 }
    ], { duration: 720, easing: 'cubic-bezier(.35,0,.45,1)', fill: 'forwards' });
    anim.onfinish = () => lab.remove();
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

// Consecutive identical log lines collapse into one row with a count.
// The server history stays complete; the centre panel just stops repeating
// itself when several similar offers/rolls land back to back.
function collapseCenterLog(lines) {
  const collapsed = [];
  for (const line of lines || []) {
    const last = collapsed[collapsed.length - 1];
    if (last && last.text === line.text && (last.kind || '') === (line.kind || '')) {
      last.count++;
      last.ids.push(line.id);
    } else {
      collapsed.push(Object.assign({}, line, { count: 1, ids: [line.id] }));
    }
  }
  return collapsed;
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
    text = 'You owe <b>$' + g.debt.amount + '</b>';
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
      pot.textContent = 'Om Zakaria pot: $' + g.pot;
      pot.style.display = '';
    } else {
      pot.style.display = 'none';
    }
  }

  const boardLog = $('#center-log');
  if (boardLog) {
    // newest first, like the reference: the last thing that happened is the
    // first thing you read. 80 lines rendered so the log actually scrolls
    // (v7.5: it rendered 5, which fit exactly - nothing to scroll, and every
    // snapshot re-render reset the position anyway).
    const lines = g.log.slice(-80).reverse();
    const newestId = lines.length ? lines[0].id : null;
    const freshId = (newestId !== null && S.lastLogId !== undefined && newestId !== S.lastLogId) ? newestId : null;
    const unchanged = newestId !== null && newestId === S.lastLogId && boardLog.children.length;
    S.lastLogId = newestId;
    if (unchanged) return; // keep the reader's scroll position
    const prevTop = boardLog.scrollTop;
    const prevHeight = boardLog.scrollHeight;
    const atTop = prevTop < 8; // reading the latest: stay pinned to it
    // no faces in the log: it is a quiet record, not a second scoreboard
    const face = () => '';
    const cls = (l) => {
      const k = l.kind || '';
      if (k === 'money') return ' money';
      if (k === 'bankrupt-voluntary') return ' bad voluntary';
      if (k === 'bad' || k === 'bankrupt') return ' bad';
      if (k === 'turn' || k === 'card') return ' strong';
      return '';
    };
    const displayLines = collapseCenterLog(lines);
    boardLog.innerHTML = displayLines.length
      ? displayLines.map(l => '<div class="feed-line' + cls(l) +
          (l.ids.indexOf(freshId) !== -1 ? ' fresh' : '') + '">' +
          '<span class="feed-text">' + esc(l.text) + '</span>' +
          (l.count > 1
            ? '<span class="feed-count" aria-label="repeated ' + l.count + ' times">×' + l.count + '</span>'
            : '') +
          '</div>').join('')
      : '<div class="log-empty">' + (myTurn ? 'Tap the dice to roll.' : 'Waiting for the first move.') + '</div>';
    // newest is at the top: pinned readers stay at the top, readers scrolled
    // into history keep their place (new lines push content down by their height)
    boardLog.scrollTop = atTop ? 0 : prevTop + (boardLog.scrollHeight - prevHeight);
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

  if (me.bankrupt && g.phase !== 'over') {
    parts.push('<div class="action-note playing"><span>You went bankrupt. You are spectating.</span></div>');
    parts.push('<button class="btn grow" data-act="leave">Leave room</button>');
    if (g.auction) {
      const at = g.tiles[g.auction.tileIdx];
      parts.push('<button class="btn grow" data-act="openAuction">Watch auction: ' + esc(at.name) + ' · $' + g.auction.high + '</button>');
    }
  } else if (g.phase === 'over') {
    const isHost = snap.you === snap.hostId;
    parts.push('<button class="btn primary grow" data-act="' + (isHost ? 'restart' : 'none') + '">' + (isHost ? 'Back to lobby' : 'Game over') + '</button>');
    if (me.bankrupt) parts.push('<button class="btn grow" data-act="leave">Leave room</button>');
  } else if (g.debt && g.debt.playerId === snap.you) {
    // Debt banner is Bankrupt only (Great v7.8): raise cash through
    // properties/trade as usual; getting back to $0 auto-settles.
    parts.push('<button class="btn bad grow" data-act="bankrupt">Bankrupt</button>');
  } else if (g.debt) {
    const debtor = g.players.find(p => p.id === g.debt.playerId);
    parts.push('<div class="action-note">' + esc(debtor ? debtor.name : 'Someone') + ' is $' + g.debt.amount + ' short. You can trade with them now to help them out.</div>');
    if (debtor) parts.push('<button class="btn warn grow" data-act="tradeDebtor">Trade with ' + esc(debtor.name) + '</button>');
    const incomingWait = g.trades.filter(t => t.toId === snap.you);
    if (incomingWait.length) parts.push('<button class="btn warn grow" data-act="openTrade">Trade offer waiting</button>');
  } else if (g.auction) {
    const at = g.tiles[g.auction.tileIdx];
    parts.push('<button class="btn primary grow auction-cta" data-act="openAuction">Auction: ' + esc(at.name) + ' · $' + g.auction.high + ' — bid now</button>');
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
    const can = !!(g.pendingBuy && g.pendingBuy.affordable); // server affordability, never cached cash
    parts.push('<div class="action-note deed-note">' + esc(t.name) + ' · $' + t.price + (t.rents ? ' · rent $' + t.rents[0] : '') + '</div>');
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
  if (act === 'leave') { leaveRoom(); return; }
  if (act === 'bankrupt') { openBankruptConfirm(); return; }
  if (act === 'openAuction') { openAuction(); return; }
  if (act === 'tradeDebtor') {
    const g2 = S.snap.game;
    if (g2 && g2.debt) openTradeBuilder(g2.debt.playerId);
    return;
  }
  if (act === 'tradeAnytime') {
    S.tab = 'trade'; renderGame(); toggleSideSheet(true);
    return;
  }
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
  // turn-change highlight: the new player's chip pops once
  if (S.prevTurnId !== undefined && S.prevTurnId !== g.turnPlayerId && g.phase !== 'over') {
    S.turnJustChanged = true;
    clearTimeout(S._turnPopT);
    S._turnPopT = setTimeout(() => { S.turnJustChanged = false; }, 700);
    const line = $('#center-line');
    if (line && !REDUCED) { line.classList.remove('turn-flash'); void line.offsetWidth; line.classList.add('turn-flash'); }
  }
  S.prevTurnId = g.turnPlayerId;
  const sheetEl = $('#action-sheet');
  if (sheetEl) sheetEl.classList.toggle('debt-alert', !!(g.debt && g.debt.playerId === snap.you));
  renderPlayersBar();
  renderTurnPill();
  renderActions();
  renderPanel();
  renderActionDrawer();
  tickClock();
  // An open tile card follows the game: building, selling or mortgaging keeps
  // it on screen and shows the new state without a close and a re-open.
  if (S.modalKind === 'tile' && S.modalTile != null) {
    const card = $('#modal-card');
    const keep = card ? card.scrollTop : 0;
    openTile(S.modalTile);
    if (card) card.scrollTop = keep;
  }
  // A trade modal whose offer was cancelled (bankruptcy) or whose partner
  // went bankrupt closes instead of stranding a dead offer on screen.
  if (S.modalKind === 'trade') {
    const meNow = g.players.find(p => p.id === snap.you);
    const partner = S.trade && S.trade.toId
      ? g.players.find(p => p.id === S.trade.toId) : null;
    const viewedGone = S.modalTradeId &&
      !g.trades.some(t => t.id === S.modalTradeId);
    const viewed = S.modalTradeId
      ? g.trades.find(t => t.id === S.modalTradeId) : null;
    const spectatingView = !!(viewed && meNow && meNow.bankrupt &&
      viewed.fromId !== snap.you && viewed.toId !== snap.you);
    if (!spectatingView &&
        ((meNow && meNow.bankrupt) || (partner && partner.bankrupt) || viewedGone)) {
      closeModal();
    }
  }
  syncAuctionModal();
  const over = g.phase === 'over';
  if (over) showGameOver(); else hideModalIf('gameover');
  // A new offer slides in as a banner + badges; it never hijacks the screen.
  const inc = g.trades.filter(t => t.toId === snap.you);
  if (inc.length && S.seenTrade !== inc[0].id) {
    S.seenTrade = inc[0].id;
    S.tradeBannerDismissed = null;
  }
  if (!inc.length) { S.seenTrade = null; S.tradeBannerDismissed = null; }
  renderTradeBanner();
  renderChatBadge(snap);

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
  badge.title = incoming.length + ' incoming trade offer' + (incoming.length === 1 ? '' : 's') +
    ' (' + g.trades.length + ' live trade' + (g.trades.length === 1 ? '' : 's') + ' at the table)';
  badge.setAttribute('aria-label', badge.title);

  const panel = $('#panel');
  // chat: a snapshot landing mid-typing must not eat the draft, so while
  // the input has focus only the message list is refreshed
  const chatInput = S.tab === 'chat' ? panel.querySelector('#chat-input') : null;
  if (chatInput && document.activeElement === chatInput) {
    const list = panel.querySelector('#chat-list');
    if (list) { list.innerHTML = chatListHtml(snap); list.scrollTop = list.scrollHeight; }
    markChatSeen(snap);
    return;
  }
  if (S.tab === 'players') panel.innerHTML = playersPanel(snap, g);
  else if (S.tab === 'props') panel.innerHTML = propsPanel(snap, g);
  else if (S.tab === 'trade') panel.innerHTML = tradePanel(snap, g);
  else if (S.tab === 'help') panel.innerHTML = helpPanel(snap, g);
  else panel.innerHTML = chatPanel(snap);

  bindPanel(panel);
  if (S.tab === 'chat') {
    const list = panel.querySelector('#chat-list');
    if (list) list.scrollTop = list.scrollHeight;
    markChatSeen(snap);
  }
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
    ['Om Zakaria cash pot', on(s.vacationCash)],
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
      '<li><b>Prison</b>: roll doubles, pay the fine, or use a Pardon card. Paying the fine is your turn — you roll again next turn. Three failed doubles tries and you get out free next turn. Doubles still give another roll.</li>' +
      '<li><b>Om Zakaria</b>: land there to collect the pot, and you skip your next turn.</li>' +
      '<li><b>Trade</b> any time, even on someone else\'s turn — offers pop up as a banner you can answer whenever.</li>' +
      '<li><b>Building</b> houses and hotels (and selling them) is only on <b>your own turn</b>. <b>Mortgaging</b> is any time.</li>' +
      '<li><b>Bankrupt</b> is the only way out: your properties go back to the board and you spectate. Once bankrupt you can <b>Leave room</b> to play another game.</li>' +
      '<li><b>Away timer:</b> three timed-out turns in a row bankrupts you for being away. Any action resets the count. In the final stretch, another player can <b>Give 1 minute</b>, once per absence.</li>' +
      '<li>Last player standing wins.' + (g && g.map && g.map.winCondition === 'all-properties' ? ' On World Wonders, owning <b>all seven wonders</b> wins immediately.' : '') + '</li>' +
    '</ul>' +
    '<h3>This room</h3>' +
    '<div class="help-rows">' + rows.map(r => '<div><span>' + esc(r[0]) + '</span><b>' + r[1] + '</b></div>').join('') + '</div>' +
    '<p class="sub">Tap a city on the board for its rent, or a player in the cash row to see what they own.</p>' +
    '</div>';
}

function playersPanel(snap, g) {
  const rows = displayPlayers(g).map(p => {
    const tags = [];
    if (p.jail) tags.push('in prison');
    if (p.bankrupt) tags.push('bankrupt, spectating');
    if (p.cards > 0) tags.push(p.cards + ' prison card');
    return '<div class="pcard' + (g.turnPlayerId === p.id && g.phase !== 'over' ? ' turn' : '') + (p.bankrupt ? ' out' : '') + '" data-player="' + p.id + '">' +
      avatarHtml(p) +
      '<div class="info"><div class="nm">' + esc(p.name) + (p.id === snap.you ? ' <span class="pill you">You</span>' : '') + '</div>' +
      '<div class="sub">' + plural(p.props.length, 'property', 'properties') + (tags.length ? ' · ' + tags.join(', ') : '') + '</div></div>' +
      '<div class="cash' + (p.money < 0 ? ' neg' : '') + '">$' + p.money + '</div></div>';
  }).join('');
  const me = g.players.find(p => p.id === snap.you);
  return rows + '<div class="empty" style="padding:8px">' +
    (me && me.bankrupt ? 'You are spectating. Tap a player to see their holdings.'
      : 'Tap a player to start a trade with them.') + '</div>';
}

function propsPanel(snap, g) {
  const me = g.players.find(p => p.id === snap.you);
  const mine = g.tiles.filter(t => t.owner === snap.you);
  let html = '<div class="pcard"><div class="info"><div class="nm">$' + me.money + ' in cash</div>' +
    '<div class="sub">Net worth $' + me.worth + (me.cards ? ' · ' + me.cards + ' prison card' : '') + '</div>' +
    '<div class="sub">Build on your turn · mortgage &amp; trade any time. Tap a property:</div></div></div>';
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
  const sideText = (props, cash, cards) => {
    const parts = props.map(i => g.tiles[i].name);
    if (cash) parts.push('$' + cash);
    if (cards) parts.push('1 Pardon card');
    return parts.length ? esc(parts.join(' + ')) : 'nothing';
  };
  const termsHtml = t => {
    return '<div class="sub" style="line-height:1.5">' +
      '<b>' + esc(nameOf(t.fromId)) + '</b> gives ' + sideText(t.giveProps, t.giveCash, t.giveCards) + '<br>' +
      '<b>' + esc(nameOf(t.toId)) + '</b> gives ' + sideText(t.wantProps, t.wantCash, t.wantCards) +
      '</div>';
  };

  let html = '';
  // Every open trade at the table is listed and reopenable (v7.5): closing
  // the View trade popup used to strand the offer with no way back in.
  // List rows carry View only (Great, 2026-12-23) - Accept/Decline/Counter
  // on the row was busy. Answering happens inside View: the recipient can
  // interact, the sender can withdraw, a spectator just looks.
  g.trades.filter(t => t.toId === snap.you).forEach(t => {
    html += '<div class="trade-col" style="border-color:var(--accent)"><h4>Offer from ' + esc(nameOf(t.fromId)) + '</h4>' +
      termsHtml(t) +
      '<div class="trade-actions" style="margin-top:10px">' +
      '<button class="btn small" data-trade-view="' + t.id + '">View</button>' +
      '</div></div>';
  });
  g.trades.filter(t => t.fromId === snap.you).forEach(t => {
    html += '<div class="trade-col"><h4>Waiting on ' + esc(nameOf(t.toId)) + '</h4>' + termsHtml(t) +
      '<div class="trade-actions" style="margin-top:10px">' +
      '<button class="btn small" data-trade-view="' + t.id + '">View</button>' +
      '</div></div>';
  });
  g.trades.filter(t => t.fromId !== snap.you && t.toId !== snap.you).forEach(t => {
    html += '<div class="trade-col"><h4>' + esc(nameOf(t.fromId)) + ' → ' + esc(nameOf(t.toId)) + '</h4>' + termsHtml(t) +
      '<div class="trade-actions" style="margin-top:10px">' +
      '<button class="btn small" data-trade-view="' + t.id + '">View</button></div></div>';
  });

  const me = g.players.find(p => p.id === snap.you);
  if (me && me.bankrupt) {
    return html + '<div class="empty">You are spectating. Open trades are view-only.</div>';
  }
  const others = g.players.filter(p => p.id !== snap.you && !p.bankrupt);
  if (!others.length) return html + '<div class="empty">Nobody to trade with yet.</div>';

  // the pick is a row of faces, the way the reference does it
  html += '<div class="trade-col"><h4>Start a trade</h4><div class="face-row">' +
    others.map(p => '<button class="face-pick" data-trade-with="' + p.id + '">' +
      faceHtml(p) + '<b>' + esc(p.name) + '</b><i>$' + p.money + '</i></button>').join('') +
    '</div></div>';
  return html;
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
  const meHold = g.players.find(x => x.id === snap.you);
  if (pid !== snap.you && !p.bankrupt && !(meHold && meHold.bankrupt)) {
    html += '<div class="modal-actions"><button class="btn primary grow" data-trade-with="' + pid + '">Trade with ' + esc(p.name) + '</button></div>';
  }
  openModal('holdings', html);
}

function openTradeBuilder(partnerId, prefill) {
  const g0 = S.snap && S.snap.game;
  const me0 = g0 && g0.players.find(p => p.id === S.snap.you);
  const partner0 = g0 && g0.players.find(p => p.id === partnerId);
  if ((me0 && me0.bankrupt) || (partner0 && partner0.bankrupt)) {
    if (partner0) openHoldings(partnerId);
    return;
  }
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
  S.modalTradeId = null;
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
  S.modalTradeId = tradeId;
  const other = g.players.find(p => p.id === t.fromId);
  const recipient = g.players.find(p => p.id === t.toId);
  if (!other || !recipient) return;
  const mine = t.toId === snap.you;      // I answer it
  const sentByMe = t.fromId === snap.you; // I can withdraw it
  const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h13l-3-3M20 15H7l3 3" ' +
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const html =
    '<button class="trade-x" data-close="1" aria-label="Close">&times;</button>' +
    '<div class="trade-title">View trade</div>' +
    '<div class="trade-grid">' +
      tradeSide(g, 'give', other, t.giveProps.map(i => g.tiles[i]), t.giveCash || 0, [], t.giveCards || 0, 'view') +
      '<div class="trade-mid">' + arrow + '</div>' +
      tradeSide(g, 'want', recipient, t.wantProps.map(i => g.tiles[i]), t.wantCash || 0, [], t.wantCards || 0, 'view') +
    '</div>' +
    (mine ? '<div class="trade-answer">' +
      '<button class="btn good" data-answer="accept">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        'Confirm</button>' +
      '<button class="btn bad" data-answer="decline">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>' +
        'Decline</button>' +
    '</div>' +
    '<button class="btn negotiate" data-answer="counter">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' +
      'Negotiate</button>'
    : sentByMe
      ? '<div class="trade-answer"><button class="btn bad" data-answer="withdraw">Withdraw offer</button></div>'
      : '<div class="action-note" style="text-align:center;margin-top:12px">Waiting on ' + esc(recipient.name) + ' to answer.</div>');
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
      if (a === 'withdraw') post('game', { action: 'tradeCancel', payload: { tradeId: t.id } });
      else post('game', { action: 'tradeRespond', payload: { tradeId: t.id, action: a } });
    };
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

/* Room chat, Richup-style: the speech-bubble button. Messages live on
   the room (server), so they survive lobby -> game and reconnects. The
   centre board log is the only game log now. */
function chatListHtml(snap) {
  const msgs = snap.chat || [];
  if (!msgs.length) return '<div class="empty">No messages yet. Say something.</div>';
  return msgs.map(m =>
    '<div class="chat-line' + (m.playerId === snap.you ? ' mine' : '') + '">' +
    '<span class="chat-who" style="color:' + esc(m.color || '#a78bfa') + '">' + esc(m.name) + '</span>' +
    '<span class="chat-text">' + esc(m.text) + '</span></div>'
  ).join('');
}
function chatPanel(snap) {
  return '<div class="chat-wrap">' +
    '<div class="chat-list" id="chat-list">' + chatListHtml(snap) + '</div>' +
    '<div class="chat-row">' +
    '<input id="chat-input" class="chat-input" maxlength="240" placeholder="Message the table…" ' +
    'autocomplete="off" enterkeyhint="send" aria-label="Chat message">' +
    '<button class="btn primary chat-send" id="chat-send">Send</button>' +
    '</div></div>';
}
function markChatSeen(snap) {
  const msgs = snap.chat || [];
  S.chatSeen = msgs.length ? msgs[msgs.length - 1].id : 0;
  const badge = $('#chat-badge');
  if (badge) badge.classList.add('hidden');
}
function renderChatBadge(snap) {
  const badge = $('#chat-badge');
  if (!badge) return;
  const msgs = snap.chat || [];
  if (S.chatSeen === undefined) S.chatSeen = msgs.length ? msgs[msgs.length - 1].id : 0;
  const unread = msgs.filter(m => m.id > S.chatSeen && m.playerId !== snap.you).length;
  badge.textContent = String(unread);
  badge.classList.toggle('hidden', unread === 0);
}

function bindPanel(panel) {
  const snap = S.snap;
  const g = snap.game;

  const chatInput = panel.querySelector('#chat-input');
  const chatSend = panel.querySelector('#chat-send');
  if (chatInput && chatSend) {
    const send = () => {
      const text = chatInput.value.trim();
      if (!text) return;
      chatInput.value = '';
      post('chat', { text });
    };
    chatSend.onclick = send;
    chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  }

  panel.querySelectorAll('[data-player]').forEach(el => {
    el.onclick = () => {
      const id = el.dataset.player;
      if (id === snap.you) return;
      const me = g.players.find(p => p.id === snap.you);
      const target = g.players.find(p => p.id === id);
      if ((me && me.bankrupt) || (target && target.bankrupt)) { openHoldings(id); return; }
      openTradeBuilder(id);
    };
  });

  panel.querySelectorAll('[data-chip]').forEach(el => {
    el.onclick = () => openTile(Number(el.dataset.chip));
  });

  panel.querySelectorAll('[data-trade-with]').forEach(el => {
    el.onclick = () => openTradeBuilder(el.dataset.tradeWith);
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

  // View only on list rows; answering lives inside openTradeView.
  panel.querySelectorAll('[data-trade-view]').forEach(el => {
    el.onclick = () => openTradeView(el.dataset.tradeView);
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
  if (kind === 'mappreview') {
    const sel = card.querySelector('[data-map-select]');
    if (sel) sel.onclick = () => { post('map', { mapId: sel.dataset.mapSelect }); closeModal(); };
    card.querySelectorAll('[data-close]').forEach(b => { b.onclick = closeModal; });
  }
  if (kind === 'holdings') {
    const t = card.querySelector('[data-trade-with]');
    if (t) t.onclick = () => openTradeBuilder(t.dataset.tradeWith);
  }
  if (kind === 'auction') {
    card.querySelectorAll('[data-bid]').forEach(b => {
      b.onclick = () => post('game', { action: 'bid', payload: { amount: Number(b.dataset.bid) } });
    });
    const rentToggle = card.querySelector('[data-rent-toggle]');
    if (rentToggle) rentToggle.onclick = () => {
      S.auctionRentOpen = !S.auctionRentOpen;
      renderAuctionModal();
    };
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
    const bankruptBtn = card.querySelector('[data-bankrupt]');
    if (bankruptBtn) bankruptBtn.onclick = openBankruptConfirm;
    const leaveBtn = card.querySelector('[data-leave]');
    if (leaveBtn) leaveBtn.onclick = () => { closeModal(); leaveRoom(); };
  }
  if (kind === 'bankrupt-confirm') {
    card.querySelectorAll('[data-close]').forEach(b => { b.onclick = closeModal; });
    const confirmBtn = card.querySelector('[data-bankrupt-confirm]');
    if (confirmBtn) confirmBtn.onclick = () => {
      confirmBtn.disabled = true;
      closeModal();
      post('game', { action: 'bankrupt', payload: { voluntary: true } });
    };
  }
}

function openBankruptConfirm() {
  const g = S.snap && S.snap.game;
  const me = g && g.players.find(p => p.id === S.snap.you);
  if (me && me.voluntaryBankruptBlock) { toast(me.voluntaryBankruptBlock, true); return; }
  openModal('bankrupt-confirm',
    '<div class="modal-head"><div style="flex:1">' +
     '<div class="modal-title">Go bankrupt?</div>' +
    '<div class="modal-sub bankrupt-confirm-text">Every property you own goes back to the board. You stay and watch, but you can\'t rejoin the game.</div></div>' +
    '<button class="modal-close" data-close="1" aria-label="Close">×</button></div>' +
    '<div class="modal-actions">' +
    '<button class="btn" data-close="1">Cancel</button>' +
     '<button class="btn bad" data-bankrupt-confirm="1">Bankrupt</button>' +
    '</div>');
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
  } else if (t.type === 'refund') {
    rows = '<div class="kv"><span>Collect</span><b>$' + t.amount + '</b></div>';
  } else if (t.type === 'vacation') {
    rows = '<div class="kv"><span>Pot</span><b>$' + (g.pot || 0) + '</b></div>' +
      '<div class="action-note">Land here and Om Zakaria pays out the pot. You skip your next turn.</div>';
  }

  let actions = '';
  const myTurn = g.turnPlayerId === snap.you && g.phase !== 'over';
  if (isMine && t.price) {
    const set = g.groups[t.group] ? g.tiles.filter(x => x.group === t.group) : [];
    const fullSet = set.length && set.every(x => x.owner === snap.you);
    const canBuild = t.type === 'property' && fullSet && !set.some(x => x.mortgaged) && t.houses < 5;
    if (t.type === 'property') {
      // building: your turn only. Selling buildings: your turn, or any time
      // you are the debtor raising cash (server allows it; the button used
      // to stay disabled off-turn and strand debtors - v7.5).
      const amDebtor = (g.debt && g.debt.playerId === snap.you) ||
        (g.debtQueue || []).some(d => d.playerId === snap.you);
      actions += '<button class="btn" data-act="sellHouse" data-tile="' + t.i + '"' + (t.houses > 0 && (myTurn || amDebtor) ? '' : ' disabled') +
        ' title="Sell one building">Sell building · +$' + Math.floor(t.houseCost / 2) + '</button>';
      const canPayHouse = me.money >= t.houseCost;
      actions += '<button class="btn ' + (canBuild && canPayHouse && myTurn ? 'good' : '') + '" data-act="build" data-tile="' + t.i + '"' +
        (canBuild && canPayHouse && myTurn ? '' : ' disabled') + ' title="Build one">' +
        (t.houses === 4 ? 'Build hotel' : 'Build house') + ' · $' + t.houseCost + '</button>';
      if (!myTurn && (canBuild || t.houses > 0)) {
        actions += '<div class="action-note build-hint">Build on your turn</div>';
      } else if (!fullSet) {
        actions += '<div class="action-note build-hint">Own every city in ' +
          esc((g.groups[t.group] || {}).name || 'the set') + ' to build</div>';
      }
    }
    if (g.settings.mortgage) {
      if (t.mortgaged) {
        const cost = Math.ceil(t.mortgage * 1.1);
        actions += '<button class="btn warn" data-act="unmortgage" data-tile="' + t.i + '"' + (me.money >= cost ? '' : ' disabled') + '>Lift mortgage · $' + cost + '</button>';

      } else {
        // Richup rule: any buildings in the set block every mortgage in it.
        // Never offer a mortgage the server will reject (v7.5) - disable it
        // with the reason, sell buildings first.
        const setBuilt = set.some(x => x.houses > 0);
        actions += '<button class="btn warn" data-act="mortgage" data-tile="' + t.i + '"' + (!setBuilt ? '' : ' disabled') + '>Mortgage · +$' + t.mortgage + '</button>';
        if (t.houses > 0) actions += '<div class="action-note build-hint">Sell the buildings on ' + esc(t.name) + ' before mortgaging it</div>';
        else if (setBuilt) actions += '<div class="action-note build-hint">Cannot mortgage ' + esc(t.name) + ' while ' +
          esc((g.groups[t.group] || {}).name || 'the set') + ' has buildings. Sell them first.</div>';
      }
    }
  }

  const sub = owner
    ? 'Owned by ' + owner.name + (t.mortgaged ? ' · mortgaged' : '') + (t.houses ? ' · ' + (t.houses === 5 ? 'hotel' : t.houses + ' house' + (t.houses > 1 ? 's' : '')) : '')
    : (t.price ? 'Unowned · price $' + t.price : 'Board space');

  openModal('tile',
    '<div class="deed-banner" style="background:color-mix(in srgb, ' + (meta ? meta.color : groupColor(g, t)) + ' 42%, #211c3d);color:#ffffff">' +
    '<span class="deed-flag">' + (t.type === 'property' ? (tileArt(g, t) || '') : kindIcon(t)) + '</span>' +
    '<span class="deed-name">' + esc(t.name) + '</span>' +
    (t.houses ? '<span class="deed-houses">' + housesHtml(t) + '</span>' : '') +
    '</div>' +
    '<div class="modal-head"><div style="flex:1">' +
    '<div class="modal-sub deed-sub">' + (owner ? faceHtml(owner) : '') + '<span>' + esc(sub) + '</span></div></div>' +
    '<button class="modal-close" data-close="1" aria-label="Close">×</button></div>' +
    rows +
    (t.price ? '<div class="kv"><span>Price</span><b>$' + t.price + '</b></div>' : '') +
    (actions ? '<div class="modal-actions">' + actions + '</div>' : ''));
}

function auctionRentRows(g, t) {
  const money = v => '$' + v;
  let tiers = [];
  if (t.type === 'property' && t.rents) {
    tiers.push(['Rent', money(t.rents[0])]);
    const set = g.groups[t.group] ? g.tiles.filter(x => x.group === t.group) : [];
    if (g.settings.doubleRentFullSet && set.length > 1) {
      tiers.push(['Full set rent', money(t.rents[0] * 2)]);
    }
    const labels = ['1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];
    labels.forEach((label, idx) => {
      if (t.rents[idx + 1] != null) tiers.push([label, money(t.rents[idx + 1])]);
    });
    if (t.houseCost) tiers.push(['House cost', money(t.houseCost)]);
  } else if (t.type === 'airport') {
    tiers = [['1 airport', '$25'], ['2 airports', '$50'],
      ['3 airports', '$100'], ['4 airports', '$200']];
  } else if (t.type === 'utility') {
    tiers = [['1 utility', '4x dice'], ['2 utilities', '10x dice']];
  }
  if (t.mortgage) tiers.push(['Mortgage', money(t.mortgage)]);
  if (!tiers.length) return '';
  // Collapsible, default collapsed always (sam/Jeremy debate): the summary
  // row carries the two numbers bidders actually compare, tapping it opens
  // the full When/Get table.
  const open = !!S.auctionRentOpen;
  let summary;
  if (t.type === 'property' && t.rents) {
    summary = 'Rent $' + t.rents[0] + ', hotel $' + t.rents[t.rents.length - 1];
  } else if (t.type === 'airport') {
    summary = 'Rent $25–$200';
  } else if (t.type === 'utility') {
    summary = 'Rent 4x–10x dice';
  } else {
    summary = 'Rent card';
  }
  return '<div class="auction-rent' + (open ? ' open' : '') + '">' +
    '<button class="auction-rent-summary" data-rent-toggle="1" aria-expanded="' + open + '">' +
    '<span>' + esc(summary) + '</span><span class="auction-rent-chevron" aria-hidden="true">' +
    (open ? '▾' : '▸') + '</span></button>' +
    (open
      ? '<div role="table" aria-label="Rent card">' +
        '<div class="auction-rent-head" role="row"><span>When</span><span>Get</span></div>' +
        tiers.map((row, idx) =>
          '<div class="auction-rent-row' + (idx % 2 ? ' alt' : '') + '" role="row">' +
          '<span>' + esc(row[0]) + '</span><b>' + esc(row[1]) + '</b></div>').join('') +
        '</div>'
      : '') +
    '</div>';
}

// Bid increments scale with list price (sam/Jeremy debate, Hatem ruling):
// 5% / 20% / 50%, each rounded to the nearest $5 with a $5 floor, so a
// cheap tile crawls in small steps and a Cairo-class tile jumps properly.
function bidIncrements(price) {
  return [0.05, 0.20, 0.50].map(frac =>
    Math.max(5, Math.round(price * frac / 5) * 5));
}

function renderAuctionModal() {
  const snap = S.snap;
  const g = snap.game;
  const a = g.auction;
  const t = g.tiles[a.tileIdx];
  const me = g.players.find(p => p.id === snap.you);
  const high = a.highBidder ? g.players.find(p => p.id === a.highBidder) : null;
  const passed = a.active.indexOf(snap.you) === -1;
  const meta = g.groups[t.group];
  const leftMs = Math.max(0, a.endsAt - Date.now());
  const leftS = Math.ceil(leftMs / 1000);
  const progress = Math.max(0, Math.min(1, leftMs / 10000));
  const leaderColor = high ? high.color : '#ffb020';

  let controls = '';
  if (me.bankrupt) {
    controls = '<div class="empty">You are spectating this auction.</div>';
  } else if (passed) {
    controls = '<div class="empty">You passed on this one.</div>';
  } else {
    const increments = bidIncrements(t.price);
    controls = '<div class="bid-row">' +
      increments.map((inc, idx) => {
        const total = a.high + inc;
        const afford = total <= me.money;
        return '<button class="btn bid-btn' + (idx === increments.length - 1 ? ' bid-big' : '') +
          '" data-bid="' + total + '"' + (afford ? '' : ' disabled') + '>' +
          '<b>$' + total + '</b><small>+$' + inc + '</small></button>';
      }).join('') +
      '</div><div class="modal-actions"><button class="btn bad" data-pass="1">Pass</button></div>' +
      (a.high + increments[0] > me.money ? '<div class="action-note">You cannot cover the next bid.</div>' : '');
  }

  // Green +$amount float on a new bid: delta against the previous high we
  // rendered. Same-high re-renders do not float again.
  const prevHigh = S._auctionHigh;
  const bidDelta = (prevHigh !== undefined && a.high > prevHigh) ? a.high - prevHigh : 0;
  S._auctionHigh = a.high;

  const activeNames = a.active.map(id => {
    const p = g.players.find(x => x.id === id);
    return p ? esc(p.name) : '';
  }).filter(Boolean).join(', ');

  openModal('auction',
    '<div class="auction-head">' +
    '<div class="deed-banner auction-banner" style="background:color-mix(in srgb, ' +
      (meta ? meta.color : groupColor(g, t)) + ' 42%, #211c3d);color:#ffffff">' +
    '<span class="deed-flag">' + (t.type === 'property' ? (tileArt(g, t) || '') : kindIcon(t)) + '</span>' +
    '<span class="deed-name auction-name">' + esc(t.name) + '</span>' +
    '</div>' +
    '<button class="modal-close" data-close="1" aria-label="Close">×</button></div>' +
    '<div class="auction-meta"><span>List price <b>$' + t.price + '</b></span>' +
    '<span>Your cash <b>$' + me.money + '</b></span>' +
    '<span>Still bidding <b>' + (activeNames || 'nobody') + '</b></span></div>' +
    '<div class="auction-bid-cluster">' +
    (high ? faceHtml(high, 'face auction-avatar')
      : '<div class="face auction-avatar auction-avatar-empty" aria-hidden="true">?</div>') +
    '<div class="auction-bid-copy">' +
    '<span class="auction-bid-label">Current bid</span>' +
    '<span class="auction-bid-amount' + (bidDelta ? ' bid-pop' : '') + '">$' + a.high + '</span>' +
    '<span class="auction-bidder">' + esc(high ? high.name + ' leads' : 'No bids yet') + '</span>' +
    '</div>' +
    (bidDelta ? '<span class="auction-bid-float">+$' + bidDelta + '</span>' : '') +
    '</div>' +
    '<div class="auction-timer"><span id="auction-clock" class="auction-clock">🔨 Sold in ' + leftS + '</span></div>' +
    '<div class="auction-bar"><div id="auction-bar-fill" style="transform:scaleX(' + progress +
      ');background:' + leaderColor + '"></div>' +
    '<span id="auction-bar-dot" class="auction-bar-dot" style="left:' + (progress * 100) +
      '%;background:' + leaderColor + '"></span></div>' +
    auctionRentRows(g, t) +
    controls);
}

function syncAuctionModal() {
  const g = S.snap.game;
  if (!g.auction) {
    S._auctionHigh = undefined; S.auctionSpan = null;
    S.auctionRentOpen = false; S._auctionTile = undefined;
    hideModalIf('auction'); return;
  }
  // Rent card starts collapsed for every new auction, always.
  if (S._auctionTile !== g.auction.tileIdx) {
    S._auctionTile = g.auction.tileIdx;
    S.auctionRentOpen = false;
  }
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
  confetti();
  const standings = g.players.slice().sort((a, b) => b.worth - a.worth).map((p, idx) =>
    '<div class="pcard">' + avatarHtml(p) + '<div class="info"><div class="nm">' + (idx + 1) + '. ' + esc(p.name) + (idx === 0 ? ' 👑' : '') + '</div>' +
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

/* Drag/tap on a sheet handle. A short press is a tap; moving 24px or more
   vertically is a pull in that direction. Pointer events cover touch and
   mouse; the handle is a <button>, so keyboard Enter/Space fire click,
   which we treat as the tap when no pointer drag preceded it. */
function bindSheetHandle(el, handlers) {
  if (!el) return;
  let startY = null;
  let dragged = false;
  el.addEventListener('pointerdown', e => {
    startY = e.clientY;
    dragged = false;
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
  });
  el.addEventListener('pointermove', e => {
    if (startY == null) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) < 24) return;
    dragged = true;
    startY = null;
    if (dy < 0) handlers.onDragUp(); else handlers.onDragDown();
  });
  el.addEventListener('pointerup', () => {
    if (startY != null && !dragged) handlers.onTap();
    startY = null;
    // swallow the click that follows a handled pointer tap/drag
    el.dataset.handledAt = String(Date.now());
  });
  el.addEventListener('pointercancel', () => { startY = null; });
  el.addEventListener('click', () => {
    if (Date.now() - Number(el.dataset.handledAt || 0) < 400) return;
    handlers.onTap();
  });
}

function setActionSheetOpen(open) {
  S.actionSheetOpen = !!open;
  const sheet = $('#action-sheet');
  const drawer = $('#action-sheet-drawer');
  const handle = $('#action-sheet-handle');
  if (sheet) sheet.classList.toggle('expanded', S.actionSheetOpen);
  if (drawer) drawer.hidden = !S.actionSheetOpen;
  if (handle) {
    handle.setAttribute('aria-expanded', S.actionSheetOpen ? 'true' : 'false');
    handle.setAttribute('aria-label', S.actionSheetOpen
      ? 'Pull down to close players and properties'
      : 'Pull up for players and your properties');
  }
  if (S.actionSheetOpen) renderActionDrawer();
}

function renderActionDrawer() {
  const content = $('#action-sheet-content');
  if (!content || !S.actionSheetOpen || !S.snap || !S.snap.game) return;
  const keep = content.scrollTop;
  content.innerHTML =
    '<h4 class="drawer-sub">Players</h4>' + playersPanel(S.snap, S.snap.game) +
    '<h4 class="drawer-sub">Your properties</h4>' + propsPanel(S.snap, S.snap.game);
  bindPanel(content);
  content.scrollTop = keep;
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
  renderTradeBanner();
  placeToast();
}

function openMenu() {
  const snap = S.snap;
  if (!snap) return;
  const me = snap.game && snap.game.players.find(p => p.id === snap.you);
  const bankruptBlock = me ? me.voluntaryBankruptBlock : null;
  const link = location.origin + '/?room=' + snap.code;
  openModal('menu',
    '<div class="modal-head"><div style="flex:1"><div class="modal-title">Room ' + esc(snap.code) + '</div>' +
    '<div class="modal-sub">' + esc((snap.game ? snap.game.map.name + ' board · ' : '') + link) + '</div></div>' +
    '<button class="modal-close" data-close="1">×</button></div>' +
    '<button class="btn" data-copy="1">Copy invite link</button>' +
    '<button class="btn" data-rules="1">Rules, board and current settings</button>' +
    (snap.game && snap.game.phase !== 'over' && me && !me.bankrupt
      ? '<button class="btn bad" data-bankrupt="1"' + (bankruptBlock ? ' disabled' : '') + '>Bankrupt</button>' : '') +
    (me && me.bankrupt ? '<button class="btn" data-leave="1">Leave room</button>' : '') +
    (bankruptBlock ? '<div class="action-note bankrupt-block-note">' + esc(bankruptBlock) + '</div>' : ''));
}

function openRules() {
  const snap = S.snap;
  const s = snap ? snap.settings : null;
  const on = v => (v ? 'on' : 'off');
  const settingsBlock = s ? (
    '<div class="rent-table">' +
    '<div class="kv"><span>x2 rent on a full country</span><b>' + on(s.doubleRentFullSet) + '</b></div>' +
    '<div class="kv"><span>Om Zakaria cash</span><b>' + on(s.vacationCash) + '</b></div>' +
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
    '<b style="color:#fff">Turns.</b> Roll two dice and move. Doubles roll again; three doubles in a row sends you to Prison. Passing Start pays $' + ((snap.game && snap.game.map.goSalary) || 200) + '. Landing exactly on Start pays $' + ((snap.game && snap.game.map.goLanding) || 300) + ', and a card that sends you to Start pays both.<br><br>' +
    '<b style="color:#fff">Buying.</b> Land on an unowned city, airport or utility and buy it or pass. If auctions are on, passing sends it to the highest bidder.<br><br>' +
    '<b style="color:#fff">Rent.</b> Landing on someone else\'s space pays rent. Every country has its own prices and rent scale. Own every city in a country and the base rent doubles; houses and then a hotel raise it much more.<br><br>' +
    '<b style="color:#fff">Building.</b> You need the whole country before you can build, and building or selling buildings is only on your own turn. Even build keeps the set level.<br><br>' +
    '<b style="color:#fff">Mortgage.</b> Any time: take 50% of a property\'s price in cash; no rent is collected while mortgaged. Lift it for the loan plus 10%.<br><br>' +
    '<b style="color:#fff">Trading.</b> Any time, even on someone else\'s turn. Trade tab: pick a player, choose properties and cash on both sides, send the offer. They can accept, decline or counter. The swap happens all at once.<br><br>' +
    '<b style="color:#fff">Cards.</b> Treasure and Surprise run in a fixed order and loop back to the first card; they do not shuffle. The amounts come from a player-compiled list, not the real game, and a few cards may be missing.<br><br>' +
    '<b style="color:#fff">Placeholders.</b> City prices, rents, house costs, the tax squares, the prison fine and the bankruptcy rules are reconstructed placeholders, not the real game\'s numbers.<br><br>' +
    '<b style="color:#fff">Losing.</b> If you cannot pay, mortgage or sell to raise the cash, or go bankrupt from the menu. Bankrupt players spectate, and can Leave room to play another game. Three timed-out turns in a row bankrupts a player for being away, and another player can Give 1 minute in the final stretch, once per absence. Last player standing wins.' +
    (snap.game && snap.game.map.winCondition === 'all-properties'
      ? ' <b style="color:#fff">World Wonders:</b> own all seven wonders and you win immediately, however the last one arrived. Each wonder builds on its own, no set needed.'
      : '') +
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

$('#modal').addEventListener('click', e => {
  if (e.target.id === 'modal') closeModal();
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
