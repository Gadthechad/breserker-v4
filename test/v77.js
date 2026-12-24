'use strict';
// v7.7: no Leave anywhere; Bankrupt is the only exit and bankrupt players
// stay spectating. Three consecutive timed-out turns bankrupt a player
// for being away; other players can Give 1 minute in the final stretch
// (max(10s, preset/4)), once per absence.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const C = require('../lib/core');
const A = require('../lib/actions');
const P = require('../lib/play');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
function fresh(n, settings, bots) {
  const ids = ['a', 'b', 'c', 'd'].slice(0, n || 3);
  const g = C.createGame(ids.map(id => ({
    id, name: id.toUpperCase(), color: '#8ef0b6', bot: !!(bots && bots.indexOf(id) !== -1)
  })), Object.assign({ startingCash: 1500, auction: true, mortgage: true, turnTimer: 60 }, settings || {}), 'world');
  g.turn = g.order.indexOf('a');
  g.phase = 'roll';
  C.setDeadline(g);
  return g;
}
const prop = g => g.tiles.find(t => t.type === 'property' && t.price);
// Put the player on the clock idle for secsAgo seconds (both idle-clock
// inputs), so the grant's idle gate can be exercised independently.
function idle(g, secsAgo) {
  g.deadlineSetAt = Date.now() - secsAgo * 1000;
  g.lastTurnActionAt = Date.now() - secsAgo * 1000;
}
function timeoutTurn(g, id) {
  g.turn = g.order.indexOf(id);
  C.beginTurn(g);
  g.phase = 'end';
  g.deadline = Date.now() - 1;
  A.tick(g);
}

// --- grant window: max(10s, preset/4) ---
for (const [preset, want] of [[30, 10], [60, 15], [120, 30]]) {
  const g = fresh(3, { turnTimer: preset });
  check('grant window ' + preset + 's preset -> ' + want + 's',
    C.grantWindowSeconds(g) === want &&
    A.viewState(g).minuteGrant.windowSeconds === want,
    C.grantWindowSeconds(g));
  check('grant idle gate ' + preset + 's preset -> ' + (preset / 2) + 's idle',
    C.grantIdleSeconds(g) === preset / 2 &&
    A.viewState(g).minuteGrant.idleSeconds === preset / 2,
    C.grantIdleSeconds(g));
}
{
  const g = fresh(3, { turnTimer: 0 });
  check('no timer, no grant', C.grantWindowSeconds(g) === 0 && A.viewState(g).minuteGrant === null);
  check('grant refused with timer off', !A.applyAction(g, 'b', 'giveMinute', {}).ok);
}

// --- give a minute: final stretch only, +60s, once per absence ---
{
  const g = fresh(4);
  const a = C.getPlayer(g, 'a'), b = C.getPlayer(g, 'b'), c = C.getPlayer(g, 'c');
  a.awayStrikes = 2; b.awayStrikes = 2;
  idle(g, 40);
  g.deadline = Date.now() + 16000; // 60s preset: window is final 15s
  check('grant too early refused', !A.applyAction(g, 'b', 'giveMinute', {}).ok);
  g.deadline = Date.now() + 14000;
  check('self grant refused', !A.applyAction(g, 'a', 'giveMinute', {}).ok);
  // present and playing: inside the final window but acted 5s ago
  // (idle gate is half the 60s preset = 30s) -> no grant
  idle(g, 5);
  check('grant refused while player on clock is present',
    !A.applyAction(g, 'b', 'giveMinute', {}).ok);
  idle(g, 31);
  const before = g.deadline;
  const r = A.applyAction(g, 'b', 'giveMinute', {});
  check('grant accepted in final stretch', r.ok, r.error);
  check('grant adds exactly 60s', g.deadline - before === 60000, g.deadline - before);
  check('grant does not reset absent strikes', a.awayStrikes === 2);
  check('granting does not reset giver strikes', b.awayStrikes === 2);
  check('view shows grant used', A.viewState(g).minuteGrant.used === true);
  g.deadline = Date.now() + 5000; // back in final stretch, same absence
  check('second grant same absence refused (any giver)',
    !A.applyAction(g, 'c', 'giveMinute', {}).ok && !A.applyAction(g, 'b', 'giveMinute', {}).ok);
  // still used on a later turn of the same absence (c times out; b is
  // sitting on two strikes precisely because granting kept them)
  timeoutTurn(g, 'c');
  g.turn = g.order.indexOf('a'); C.beginTurn(g);
  g.deadline = Date.now() + 5000;
  check('grant stays used next turn until absent acts',
    !A.applyAction(g, 'c', 'giveMinute', {}).ok);
  // absent acts: strikes and grant both reset, new absence can be granted
  const act = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [], giveCash: 5, wantCash: 0 });
  check('absent action accepted', act.ok, act.error);
  check('any action resets strikes and grant', a.awayStrikes === 0 && a.awayGrantUsed === false);
  idle(g, 40); // absent goes quiet again
  g.deadline = Date.now() + 5000;
  check('grant available again after absent acted',
    A.applyAction(g, 'c', 'giveMinute', {}).ok);
  check('grant logged', g.log.some(l => /gives A 1 minute/.test(l.text)));
}

// --- grant to a debtor on the clock; bankrupt/bot cannot give or receive ---
{
  const g = fresh(3);
  const a = C.getPlayer(g, 'a');
  a.money = 0;
  P.charge(g, a, 100, 'b', 'rent');
  idle(g, 40);
  g.deadline = Date.now() + 5000;
  const before = g.deadline;
  check('grant to debtor accepted', A.applyAction(g, 'c', 'giveMinute', {}).ok &&
    g.deadline - before === 60000);
}
{
  const g = fresh(3, {}, ['a']);
  g.deadline = Date.now() + 5000;
  check('bot on clock gets no grant', A.viewState(g).minuteGrant === null &&
    !A.applyAction(g, 'b', 'giveMinute', {}).ok);
}
{
  const g = fresh(3);
  A.applyAction(g, 'c', 'bankrupt', { voluntary: true });
  g.deadline = Date.now() + 5000;
  check('bankrupt spectator cannot give a minute',
    !A.applyAction(g, 'c', 'giveMinute', {}).ok);
}

// --- timed-out turns: counted once per turn, third bankrupts ---
{
  const g = fresh(3, { auction: false });
  const a = C.getPlayer(g, 'a');
  // one turn, two deadline expiries (buy -> end): one strike
  g.phase = 'buy';
  g.pendingBuy = { tileIdx: prop(g).i, playerId: 'a', price: prop(g).price };
  g.deadline = Date.now() - 1;
  A.tick(g);
  check('buy timeout auto-declines, strike 1', a.awayStrikes === 1 && g.phase === 'end',
    a.awayStrikes + '/' + g.phase);
  g.deadline = Date.now() - 1;
  A.tick(g);
  check('second expiry same turn does not double-count',
    a.awayStrikes === 1 && C.currentPlayer(g).id === 'b', a.awayStrikes);
}
{
  const g = fresh(4);
  const a = C.getPlayer(g, 'a');
  const t = prop(g); t.owner = 'a'; t.houses = 2;
  a.money = 333; g.pot = 10;
  const offer = A.applyAction(g, 'b', 'tradeOffer', { toId: 'a', giveProps: [], wantProps: [], giveCash: 5, wantCash: 0 });
  timeoutTurn(g, 'a');
  check('first timed-out turn strike 1, auto-played', a.awayStrikes === 1 && !a.bankrupt);
  timeoutTurn(g, 'a');
  check('second timed-out turn strike 2', a.awayStrikes === 2 && !a.bankrupt);
  timeoutTurn(g, 'a');
  check('third timed-out turn auto-bankrupts', a.bankrupt && a.awayStrikes === 3);
  check('away log exact', g.log.some(l => l.text === 'A was bankrupted for being away.'));
  check('away cleanup: property unowned, buildings cleared',
    t.owner === null && t.houses === 0);
  check('away cleanup: cash zeroed', a.money === 0);
  check('away cleanup: pending trade ended',
    g.trades.find(x => x.id === offer.tradeId).status !== 'pending');
  check('away bankrupt removed from turn order, turn moved on',
    g.order.indexOf('a') === -1 && C.currentPlayer(g).id !== 'a');
  const view = A.viewState(g).players.find(p => p.id === 'a');
  check('spectator in view: out, $0, no properties',
    view.bankrupt && view.money === 0 && view.props.length === 0 && view.awayStrikes === 3);
  check('spectator cannot act', !A.applyAction(g, 'a', 'roll', {}).ok &&
    !A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [], giveCash: 1, wantCash: 0 }).ok);
  check('nobody can trade with spectator',
    !A.applyAction(g, 'b', 'tradeOffer', { toId: 'a', giveProps: [], wantProps: [], giveCash: 1, wantCash: 0 }).ok);
  P.startAuction(g, prop(g).i);
  check('spectator not in auction', g.auction.active.indexOf('a') === -1);
}
{
  // action between timeouts breaks the streak
  const g = fresh(3);
  const a = C.getPlayer(g, 'a');
  timeoutTurn(g, 'a'); timeoutTurn(g, 'a');
  check('two strikes banked', a.awayStrikes === 2);
  g.turn = g.order.indexOf('a'); C.beginTurn(g);
  A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [], giveCash: 5, wantCash: 0 });
  check('action resets streak', a.awayStrikes === 0);
  timeoutTurn(g, 'a');
  check('next timeout is strike 1 again', a.awayStrikes === 1 && !a.bankrupt);
}
{
  // bots never strike
  const g = fresh(3, {}, ['a']);
  timeoutTurn(g, 'a');
  check('bot timeout auto-plays, no strike',
    C.getPlayer(g, 'a').awayStrikes === 0 && !C.getPlayer(g, 'a').bankrupt);
}
{
  // third timeout with two players: other wins, spectator stays in view
  const g = fresh(2);
  timeoutTurn(g, 'a'); timeoutTurn(g, 'a'); timeoutTurn(g, 'a');
  check('last solvent wins after away bankruptcy',
    g.winner === 'b' && g.phase === 'over');
  check('spectator still listed at game over',
    A.viewState(g).players.length === 2);
}

// --- client: no Leave, menu contents, spectating, grant button ---
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'public/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const all = app + html + server;
  check('Leave only for bankrupt spectators (v7.9, was no Leave v7.7)',
    /leaveRoom/.test(all) && server.indexOf('Only a bankrupt player can leave') !== -1 &&
    !/btn-leave|lobby-leave|Leave the game|\(left\)/.test(all));
  const menu = app.slice(app.indexOf('function openMenu()'), app.indexOf('function openRules()'));
  check('menu is copy invite + rules + Bankrupt (+ Leave when bankrupt, v7.9)',
    menu.indexOf('Copy invite link') !== -1 &&
    menu.indexOf('Rules, board and current settings') !== -1 &&
    menu.indexOf('data-bankrupt') !== -1 &&
    menu.indexOf('data-leave') !== -1 &&
    (menu.match(/<button/g) || []).length === 5); // close + copy + rules + bankrupt + leave(bankrupt only)
  check('bankrupt confirm says stay and watch',
    app.indexOf('Go bankrupt?') !== -1 && app.indexOf('You stay and watch') !== -1);
  check('spectator action note + watch auction',
    app.indexOf('You are spectating.') !== -1 &&
    app.indexOf('Watch auction: ') !== -1 &&
    app.indexOf('You are spectating this auction.') !== -1);
  check('bankrupt shown out in strip and sheet',
    app.indexOf('displayPlayers(g)') !== -1 &&
    app.indexOf('out-label') !== -1 &&
    app.indexOf('bankrupt, spectating') !== -1);
  check('spectator trade panel view-only, no start',
    app.indexOf('Open trades are view-only.') !== -1);
  check('give-minute button wired, other solvent only',
    html.indexOf('id="btn-give-minute"') !== -1 &&
    app.indexOf("action: 'giveMinute'") !== -1 &&
    app.indexOf('!me.bankrupt') !== -1 &&
    app.indexOf('grant.windowSeconds * 1000') !== -1 &&
    app.indexOf('idleMs >= grant.idleSeconds * 1000') !== -1);
}

// --- server: leave rejected, seat never becomes a bot, rejoin keeps state ---
(async () => {
  const PORT = 7397, BASE = 'http://127.0.0.1:' + PORT;
  const post = async (p, b) => (await fetch(BASE + p, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b)
  })).json();
  const server = spawn('node', ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore'
  });
  await new Promise(r => setTimeout(r, 1500));
  try {
    const host = await post('/api/create', { name: 'Hatem' });
    const guest = await post('/api/join', { code: host.code, name: 'Ada' });
    await post('/api/action', { ...host, type: 'bot', data: { add: true } });
    await post('/api/action', { ...host, type: 'settings', data: { settings: { turnTimer: 60 } } });
    await post('/api/action', { ...host, type: 'start' });
    const leave = await post('/api/action', { ...guest, type: 'leave' });
    check('server rejects leave', leave.ok === false, JSON.stringify(leave));
    const state = await (await fetch(BASE + '/api/state?code=' + guest.code +
      '&playerId=' + guest.playerId + '&token=' + guest.token)).json();
    const seat = state.players.find(p => p.id === guest.playerId);
    check('seat not turned into a bot, no (left) label',
      seat && !seat.bot && seat.name === 'Ada', JSON.stringify(seat));
    check('lobby bot fill still works', state.players.some(p => p.bot));
    check('game view carries away fields',
      state.game.players.every(p => typeof p.awayStrikes === 'number' &&
        typeof p.awayGrantUsed === 'boolean'));
    const rejoin = await post('/api/rejoin', guest);
    check('rejoin same seat works', rejoin.ok !== false && rejoin.playerId === guest.playerId);
  } finally {
    server.kill();
  }
  console.log(fail ? `v77: ${pass} passed, ${fail} failed` : `v77: ${pass} passed, 0 failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('v77: ' + e.message); process.exit(1); });
