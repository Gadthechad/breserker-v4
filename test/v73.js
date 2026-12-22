'use strict';
// v7.3: exact maps, 12-square World Wonders + collect-all win, Tax
// Refund square, room chat, owner-colour block / no owned price,
// Zakaria + Om Zakaria, real-tile Preview payload.
// Run with: node test/v73.js

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const Maps = require('../lib/maps');
const C = require('../lib/core');
const P = require('../lib/play');
const A = require('../lib/actions');

let failures = 0;
function check(name, cond, detail) {
  if (cond) { console.log('  ok   ' + name); }
  else { failures++; console.log('  FAIL ' + name + (detail ? ' -> ' + JSON.stringify(detail) : '')); }
}
const two = () => [{ id: 'a', name: 'A', color: '#f00' }, { id: 'b', name: 'B', color: '#0f0' }];
const wonders = () => C.createGame(two(), { auction: true }, 'world-wonders');

console.log('\nWorld Wonders engine (12 squares)');
{
  const g = wonders();
  check('12 tiles, jail at 3, Om Zakaria at 6', g.tiles.length === 12 && g.jailTile === 3 && g.vacationTile === 6);
  check('starts with $3,500 (any one wonder, not the board)',
    g.players.every(p => p.money === 3500) && g.goSalary === 1000 && g.jailFine === 500);
  const a = C.getPlayer(g, 'a');
  // wrap past zero: from Great Wall (11) roll 3 -> Petra (2), salary paid
  a.pos = 11; a.money = 1000;
  P.moveBy(g, a, 3);
  check('wrap past zero lands on Petra and pays salary', a.pos === 2 && a.money === 2000, [a.pos, a.money]);
  // landing exactly on Start from tile 11 with a 1: landing bonus, not salary+bonus twice
  a.pos = 11; a.money = 0;
  P.moveBy(g, a, 1);
  P.landOn(g, a, 1, 0);
  check('landing on Start pays $1,000, same as passing', a.pos === 0 && a.money === 1000, a.money);
  // go to prison corner is tile 9, prison itself tile 3
  a.pos = 7; a.jail = false;
  P.moveBy(g, a, 2);
  P.landOn(g, a, 2, 0);
  check('Go to Prison sends to tile 3', a.pos === 3 && a.jail === true, [a.pos, a.jail]);
}

console.log('\nCards on the 12-board');
{
  const g = wonders();
  const a = C.getPlayer(g, 'a');
  a.pos = 11; a.money = 5000; // Great Wall; next wonder wraps to Petra
  P.applyEffect(g, a, { kind: 'nearest', type: 'property' }, 0);
  check('advance to next wonder wraps to Petra with a buy offer',
    a.pos === 2 && g.pendingBuy && g.pendingBuy.tileIdx === 2, [a.pos, g.pendingBuy]);
  check('salary collected on the wrap', a.money === 6000, a.money);
  g.pendingBuy = null; g.phase = 'end';
  a.pos = 0; a.jail = false;
  P.applyEffect(g, a, { kind: 'back', steps: 3 }, 0);
  check('go back three wraps to Go to Prison -> jail', a.pos === 3 && a.jail === true, [a.pos, a.jail]);
  const g2 = wonders();
  const a2 = C.getPlayer(g2, 'a');
  a2.pos = 8; a2.money = 0;
  P.applyEffect(g2, a2, { kind: 'move', tile: 0 }, 0);
  check('card to Start pays salary + landing ($2,000)', a2.pos === 0 && a2.money === 2000, a2.money);
  // every shipped card validates against its own board size
  for (const entry of Maps.list()) {
    const map = Maps.get(entry.id);
    const bad = [];
    for (const deck of Object.values(map.cards)) for (const c of deck) {
      if (c.effect.kind === 'move' && !(c.effect.tile < map.tiles.length)) bad.push(c.text);
      if (c.effect.kind === 'nearest' && !map.tiles.some(t => t.type === c.effect.type)) bad.push(c.text);
    }
    check(entry.id + ' cards all valid on its board', bad.length === 0, bad);
  }
}

console.log('\nCollect-all win');
{
  // by purchase
  const g = wonders();
  const a = C.getPlayer(g, 'a');
  a.money = 99999;
  g.tiles.filter(t => t.type === 'property' && t.i !== 2).forEach(t => { t.owner = 'a'; });
  a.pos = 2; g.phase = 'buy'; g.pendingBuy = { tileIdx: 2, playerId: 'a', price: 2000 };
  g.turn = g.order.indexOf('a');
  const r = A.applyAction(g, 'a', 'buy', {});
  check('buying the seventh wonder wins immediately', r.ok && g.winner === 'a' && g.phase === 'over', [r, g.winner]);
}
{
  // by trade
  const g = wonders();
  g.tiles.filter(t => t.type === 'property' && t.i !== 2).forEach(t => { t.owner = 'a'; });
  g.tiles[2].owner = 'b';
  C.getPlayer(g, 'a').money = 5000;
  const offer = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [], wantProps: [2], giveCash: 2500, wantCash: 0 });
  const r = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  check('trading for the seventh wonder wins immediately', r.ok && g.winner === 'a', [r, g.winner]);
}
{
  // by auction
  const g = wonders();
  g.tiles.filter(t => t.type === 'property' && t.i !== 2).forEach(t => { t.owner = 'a'; });
  C.getPlayer(g, 'a').money = 99999;
  P.startAuction(g, 2);
  A.applyAction(g, 'a', 'bid', { amount: 100 });
  A.applyAction(g, 'b', 'pass', {});
  check('winning the seventh wonder at auction wins the game', g.winner === 'a' && g.phase === 'over', g.winner);
}
{
  // building on a single wonder (own set), rent not doubled
  const g = wonders();
  const a = C.getPlayer(g, 'a');
  a.money = 99999; g.turn = g.order.indexOf('a'); g.phase = 'end';
  g.tiles[2].owner = 'a';
  const r = A.applyAction(g, 'a', 'build', { tile: 2 });
  check('build on a single wonder, house = half price',
    r.ok && g.tiles[2].houses === 1 && a.money === 99999 - 1000, [r, a.money]);
  g.tiles[2].houses = 0;
  const rent = P.rentFor(g, g.tiles[2], 7);
  check('base wonder rent is the ladder value, not doubled', rent.amount === 300, rent);
}

console.log('\nDebt-window recovery on Wonders (zero cash, one wonder mortgaged)');
{
  const g = wonders();
  const a = C.getPlayer(g, 'a');
  a.money = 0;
  g.tiles[8].owner = 'a'; g.tiles[8].mortgaged = true;   // Taj Mahal, already mortgaged
  g.tiles[7].owner = 'a'; g.tiles[7].houses = 2;        // Chichen Itza, 2 houses
  g.tiles[2].owner = 'b'; g.tiles[2].houses = 1;        // Petra, 1 house: $1,500 rent
  a.pos = 2;
  P.landOn(g, a, 7, 0);
  check('rent at zero cash opens the debt window, no instant bankruptcy',
    g.phase === 'debt' && a.money === -1500 && !a.bankrupt, [g.phase, a.money]);
  let ok = true;
  for (let i = 0; i < 2; i++) ok = A.applyAction(g, 'a', 'sellHouse', { tile: 7 }).ok && ok;
  check('selling buildings inside the debt window works', ok && g.tiles[7].houses === 0 && a.money === -200, a.money);
  const m = A.applyAction(g, 'a', 'mortgage', { tile: 7 });
  check('mortgaging the second wonder inside the debt window works',
    m.ok && g.tiles[7].mortgaged && a.money === 1100, [m, a.money]);
  check('debt auto-settles once back above zero; player survives with both wonders',
    !g.debt && !a.bankrupt && g.tiles[7].owner === 'a' && g.tiles[8].owner === 'a',
    [g.debt, a.bankrupt]);
}

console.log('\nLucky Wheel refund + sides');
{
  const g = C.createGame(two(), {}, 'lucky-wheel');
  const a = C.getPlayer(g, 'a');
  a.pos = 37; a.money = 1000;
  P.landOn(g, a, 7, 0);
  check('Tax Refund pays +$50', a.money === 1050, a.money);
  check('sides hold no cities',
    g.tiles.slice(11, 20).concat(g.tiles.slice(31, 40)).every(t => t.type !== 'property'));
}

console.log('\nPreview payload + client surface');
{
  const entry = Maps.list().find(m => m.id === 'world-wonders');
  check('preview is the real 12-tile board with names/prices/flags',
    entry.preview.length === 12 && entry.preview[11].name === 'Great Wall of China' &&
    entry.preview[11].price === 3200 && entry.preview[11].flag === 'cn' &&
    entry.preview[6].name === 'Om Zakaria');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  check('Zakaria the monkey is a character', /id: 'zakaria', label: 'Zakaria'/.test(app) && /zakaria:/.test(app));
  check('Om Zakaria corner label', /vacation: 'Om Zakaria'/.test(app));
  check('no TILE_SHORT abbreviations', !/TILE_SHORT/.test(app));
  check('owned tiles render owner block, not price',
    /owner-block/.test(app) && !/\.tile\.owned \.tprice \{ display: flex/.test(css));
  check('chat tab replaces log tab', /data-tab="chat"/.test(html) && !/data-tab="log"/.test(html));
  check('no past-trades board in client', !/tradeBoard|tradeLog/.test(app));
  check('price pill format "2000 $" / "%10"',
    /t\.price \+ ' ' \+ esc\(cur\)/.test(app) && /'%' \+ t\.percent/.test(app));
}

console.log('\nRoom chat over HTTP');
(async () => {
  const PORT = 7393, BASE = 'http://127.0.0.1:' + PORT;
  const server = spawn('node', ['server.js'],
    { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  const post = async (p, b) => (await fetch(BASE + p, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b)
  })).json();
  try {
    await new Promise(r => setTimeout(r, 1200));
    const host = await post('/api/create', { name: 'Hatem' });
    const guest = await post('/api/join', { code: host.code, name: 'Friend' });
    let r = await post('/api/action', { ...host, type: 'chat', data: { text: '  salaam <b>table</b>  ' } });
    check('chat send ok', r.ok === true, r);
    r = await post('/api/action', { ...guest, type: 'chat', data: { text: '' } });
    check('empty chat refused', r.ok === false, r);
    // map pick sets starting cash for World Wonders
    await post('/api/action', { ...host, type: 'map', data: { mapId: 'world-wonders' } });
    let state = await (await fetch(BASE + '/api/state?code=' + host.code +
      '&playerId=' + host.playerId + '&token=' + host.token)).json();
    check('chat is in the snapshot', Array.isArray(state.chat) && state.chat.length === 1 &&
      state.chat[0].name === 'Hatem' && /salaam/.test(state.chat[0].text), state.chat);
    check('picking World Wonders sets $3,500 starting cash (map default preselected)',
      state.settings.startingCash === 3500, state.settings);
    await post('/api/action', { ...host, type: 'start' });
    state = await (await fetch(BASE + '/api/state?code=' + guest.code +
      '&playerId=' + guest.playerId + '&token=' + guest.token)).json();
    check('chat survives into the game, 12 tiles, $3,500 each',
      state.chat.length === 1 && state.game.tiles.length === 12 &&
      state.game.players.every(p => p.money === 3500),
      [state.chat.length, state.game.tiles.length, state.game.players.map(p => p.money)]);
    r = await post('/api/action', { ...guest, type: 'chat', data: { text: 'gg' } });
    check('chat works mid-game', r.ok === true, r);
  } finally {
    server.kill();
  }
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nAll v7.3 checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
