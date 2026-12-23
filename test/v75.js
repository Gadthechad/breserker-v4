'use strict';
// v7.5 (Great live playtest 2026-12-23):
// 1. House repairs real Richup flat $20/house $25/hotel (Hatem via Jeremy,
//    2026-12-23). Was $30/$120, which produced the $480 screenshot bill.
// 2. Mortgage blocked while any set-mate has buildings (Great ruling:
//    buildings Cairo+Alexandria block unbuilt Luxor), with clear reason;
//    debt window sells buildings first, then mortgage. Never auto-bankrupt.
const C = require('../lib/core');
const A = require('../lib/actions');
const P = require('../lib/play');
const B = require('../lib/bots');
const deck = require('../lib/deck');
const wonders = require('../maps/world-wonders.json');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
function fresh(map) {
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, auction: false }, map || 'middle-east');
  g.turn = g.order.indexOf('p0');
  return g;
}

// --- House repairs: real Richup flat $20/house $25/hotel ---
const rep = deck.treasure.find(c => c.effect.kind === 'repairs');
check('standard repairs card exists', !!rep);
check('flat $20/house $25/hotel pinned',
  rep.effect.perHouse === 20 && rep.effect.perHotel === 25,
  JSON.stringify(rep.effect));
check('card wording House repairs $20/$25',
  rep.text.indexOf('House repairs') !== -1 &&
  rep.text.indexOf('$20 per house') !== -1 &&
  rep.text.indexOf('$25 per hotel') !== -1, rep.text);
const wrep = (wonders.cards && wonders.cards.treasure || [])
  .find(c => c.effect && c.effect.kind === 'repairs');
check('wonders repairs flat $20/$25 too', !!wrep &&
  wrep.effect.perHouse === 20 && wrep.effect.perHotel === 25,
  JSON.stringify(wrep && wrep.effect));

// 12 houses + 1 hotel = $265, breakdown log, debt window first
{
  const g = fresh('middle-east');
  const p1 = C.getPlayer(g, 'p1');
  const jo = g.tiles.filter(t => t.group === 'jo');
  jo.forEach(t => { t.owner = 'p1'; });
  jo[0].houses = 4; jo[1].houses = 4; jo[2].houses = 0;
  const others = g.tiles.filter(t => t.type === 'property' && t.group !== 'jo').slice(0, 2);
  others[0].owner = 'p1'; others[0].houses = 4;
  others[1].owner = 'p1'; others[1].houses = 5;
  p1.money = 10;
  P.applyEffect(g, p1, rep.effect);
  check('12 houses + 1 hotel = $265', p1.money === 10 - 265, 'money=' + p1.money);
  const logLine = g.log.map(l => l.text).find(t => t.indexOf('House repairs') !== -1);
  check('log breakdown houses vs hotels',
    !!logLine && /12 houses \(\$240\)/.test(logLine) &&
    /1 hotels \(\$25\)/.test(logLine) && /= \$265/.test(logLine), logLine);
  check('debt window opened, not instant bankruptcy',
    !!g.debt && g.debt.playerId === 'p1' && p1.bankrupt === false);
  let r = A.applyAction(g, 'p1', 'mortgage', { tile: jo[2].i });
  check('mortgage blocked while set has buildings, clear reason',
    !r.ok && /sell all buildings/i.test(r.error || ''), r.error);
  check('blocked mortgage did not bankrupt', p1.bankrupt === false && !!g.debt);
  let guard = 0;
  while (p1.money < 0 && guard++ < 30) {
    const builtTile = g.tiles.find(t => t.owner === 'p1' && t.houses > 0 &&
      t.houses === Math.max.apply(null, g.tiles.filter(x => x.group === t.group).map(x => x.houses)));
    if (!builtTile) break;
    A.applyAction(g, 'p1', 'sellHouse', { tile: builtTile.i });
  }
  check('raised cash clears the red', p1.money >= 0, 'money=' + p1.money);
  A.tick(g);
  check('no bankruptcy after covering repairs', p1.bankrupt === false);
  check('debt settled', !g.debt || g.debt.playerId !== 'p1');
}

// no buildings, no charge
{
  const g = fresh('world');
  const p1 = C.getPlayer(g, 'p1');
  p1.money = 100;
  P.applyEffect(g, p1, rep.effect);
  check('no buildings, no repairs charge', p1.money === 100, 'money=' + p1.money);
}

// bot debtor: house sales offered before giving up; mortgage unbuilt sibling
{
  const g = fresh('middle-east');
  const p1 = C.getPlayer(g, 'p1');
  const jo = g.tiles.filter(t => t.group === 'jo');
  jo.forEach(t => { t.owner = 'p1'; });
  jo[0].houses = 2; jo[1].houses = 2; jo[2].houses = 0;
  p1.money = -500;
  g.debt = { playerId: 'p1', amount: 500, creditorId: null, reason: 'repairs', resume: 'end' };
  g.phase = 'debt';
  const act = B.nextAction(g, 'p1');
  check('bot debtor raises cash, never instant bankrupt',
    act && (act.action === 'sellHouse' || act.action === 'mortgage'),
    JSON.stringify(act));
}

// --- Jordan: mortgage blocked while set has buildings (Great ruling) ---
for (const evenBuild of [true, false]) {
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, auction: false, evenBuild }, 'middle-east');
  g.turn = g.order.indexOf('p0');
  const p1 = C.getPlayer(g, 'p1');
  const jordan = g.tiles.filter(t => t.group === 'jo');
  check('jordan set has 3 cities (evenBuild=' + evenBuild + ')', jordan.length === 3);
  jordan.forEach(t => { t.owner = 'p1'; });
  jordan[0].houses = 2; jordan[1].houses = 1; jordan[2].houses = 0;
  p1.money = -500;
  g.debt = { playerId: 'p1', amount: 500, creditorId: null, reason: 'House repairs', resume: 'end' };
  g.phase = 'debt';
  let r = A.applyAction(g, 'p1', 'mortgage', { tile: jordan[2].i });
  check('unbuilt sibling mortgage blocked (evenBuild=' + evenBuild + ')', !r.ok, r.error);
  check('reason says sell all buildings in set first',
    /sell all buildings in .* first/i.test(r.error || ''), r.error);
  check('blocked action never auto-bankrupts',
    p1.bankrupt === false && p1.money === -500 && jordan[2].mortgaged === false);
  // debt window path: sell buildings first (half price), then mortgage
  let guard = 0;
  while (jordan.some(t => t.houses > 0) && guard++ < 20) {
    const max = Math.max.apply(null, jordan.map(t => t.houses));
    const t = jordan.find(x => x.houses === max);
    const sr = A.applyAction(g, 'p1', 'sellHouse', { tile: t.i });
    if (!sr.ok) break;
  }
  check('all buildings sold in debt window (evenBuild=' + evenBuild + ')',
    jordan.every(t => t.houses === 0));
  r = A.applyAction(g, 'p1', 'mortgage', { tile: jordan[2].i });
  check('mortgage works after selling buildings (evenBuild=' + evenBuild + ')',
    r.ok && jordan[2].mortgaged === true, r.error);
  check('player survived (evenBuild=' + evenBuild + ')', p1.bankrupt === false);
}

// mortgaging a tile WITH buildings still blocked, with a clear reason
let g = fresh('middle-east');
let p1 = C.getPlayer(g, 'p1');
const j2 = g.tiles.filter(t => t.group === 'jo');
j2.forEach(t => { t.owner = 'p1'; });
j2[0].houses = 3;
let r = A.applyAction(g, 'p1', 'mortgage', { tile: j2[0].i });
check('mortgage built tile blocked', !r.ok);
check('block reason names buildings', /building/i.test(r.error || ''), r.error);
check('blocked mortgage changed nothing',
  j2[0].mortgaged === false && p1.bankrupt === false);

// debtor (not current player) can sell buildings to recover
g = fresh('middle-east');
p1 = C.getPlayer(g, 'p1');
const j3 = g.tiles.filter(t => t.group === 'jo');
j3.forEach(t => { t.owner = 'p1'; });
j3[0].houses = 2; j3[1].houses = 2;
p1.money = -50;
g.debt = { playerId: 'p1', amount: 50, creditorId: null, reason: 'rent', resume: 'end' };
g.phase = 'debt';
check('current player is p0, debtor is p1', C.currentPlayer(g).id === 'p0');
const cashBefore = p1.money;
r = A.applyAction(g, 'p1', 'sellHouse', { tile: j3[0].i });
check('debtor sells building off-turn', r.ok, r.error);
check('sale paid refund', p1.money > cashBefore, cashBefore + ' -> ' + p1.money);


// --- invariant: never bankrupt while legal raise-cash remains ---
{
  // Jordan built, mortgage blocked, debt timer expires: capacity covers
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, auction: false, turnTimer: 60 }, 'middle-east');
  g.turn = g.order.indexOf('p0');
  const p1 = C.getPlayer(g, 'p1');
  const jo = g.tiles.filter(t => t.group === 'jo');
  jo.forEach(t => { t.owner = 'p1'; });
  jo[0].houses = 2; jo[1].houses = 1;
  p1.money = -83;
  g.debt = { playerId: 'p1', amount: 83, creditorId: null, reason: 'House repairs', resume: 'end' };
  g.phase = 'debt';
  check('raise-cash capacity counts sell + mortgage',
    A.raiseCashCapacity(g, p1) >= 83, 'capacity=' + A.raiseCashCapacity(g, p1));
  g.deadline = Date.now() - 1000;
  A.tick(g);
  check('timer expiry does not bankrupt while capacity covers',
    p1.bankrupt === false && !!g.debt);
  check('deadline extended, not cleared', g.deadline > Date.now());
  // sell buildings half price offered in debt window
  const cash0 = p1.money;
  const sr = A.applyAction(g, 'p1', 'sellHouse', { tile: jo[0].i });
  check('sell building half price in debt window',
    sr.ok && p1.money === cash0 + Math.floor(jo[0].houseCost / 2),
    (sr.error || '') + ' ' + cash0 + '->' + p1.money);
}
{
  // truly short: all legal actions combined still cannot cover -> bankrupt
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, auction: false, turnTimer: 60 }, 'middle-east');
  g.turn = g.order.indexOf('p0');
  const p1 = C.getPlayer(g, 'p1');
  const jo = g.tiles.filter(t => t.group === 'jo');
  jo[2].owner = 'p1'; // one unbuilt city, mortgage $100
  p1.money = -500;
  g.debt = { playerId: 'p1', amount: 500, creditorId: null, reason: 'rent', resume: 'end' };
  g.phase = 'debt';
  check('capacity truly short', p1.money + A.raiseCashCapacity(g, p1) < 0,
    'capacity=' + A.raiseCashCapacity(g, p1));
  g.deadline = Date.now() - 1000;
  A.tick(g);
  check('bankruptcy only when all legal actions still short',
    p1.bankrupt === true);
}


// --- buy recheck: land short, raise cash same turn, buy offered ---
function landShort() {
  const g = fresh('middle-east');
  const p0 = C.getPlayer(g, 'p0');
  const target = g.tiles.find(t => t.price === 220) ||
    g.tiles.filter(t => t.type === 'property').sort((a, b) => Math.abs(a.price - 220) - Math.abs(b.price - 220))[0];
  const own = g.tiles.find(t => t.type === 'property' && t.i !== target.i && t.group !== target.group);
  own.owner = 'p0';
  p0.money = 200;
  p0.pos = target.i;
  g.phase = 'roll';
  P.landOn(g, p0, 7, 0);
  return { g, p0, target, own };
}
{
  const { g, p0, target, own } = landShort();
  check('landed short still gets buy offer', g.phase === 'buy' &&
    !!g.pendingBuy && g.pendingBuy.tileIdx === target.i,
    'phase=' + g.phase + ' price=' + target.price);
  let r = A.applyAction(g, 'p0', 'buy', {});
  check('buy refused while short', !r.ok, r.error);
  r = A.applyAction(g, 'p0', 'mortgage', { tile: own.i });
  check('mortgage during buy turn works', r.ok && p0.money >= target.price,
    (r.error || '') + ' money=' + p0.money);
  check('buy still offered after mortgage', g.phase === 'buy' && !!g.pendingBuy);
  r = A.applyAction(g, 'p0', 'buy', {});
  check('buy succeeds same turn after mortgage',
    r.ok && target.owner === 'p0', r.error);
}
{
  // trade cash in -> buy offered
  const { g, p0, target } = landShort();
  const p1 = C.getPlayer(g, 'p1');
  p1.money = 1000;
  let r = A.applyAction(g, 'p1', 'tradeOffer',
    { toId: 'p0', giveProps: [], wantProps: [], giveCash: 100, wantCash: 0 });
  check('trade offer during buy phase', r.ok, r.error);
  const trade = g.trades[g.trades.length - 1];
  r = A.applyAction(g, 'p0', 'tradeRespond', { tradeId: trade.id, action: 'accept' });
  check('trade cash lands', r.ok && p0.money === 300, (r.error || '') + ' money=' + p0.money);
  r = A.applyAction(g, 'p0', 'buy', {});
  check('buy succeeds after trade cash in', r.ok && target.owner === 'p0', r.error);
}
{
  // end turn (decline) -> no buy afterwards
  const { g, p0, target, own } = landShort();
  A.applyAction(g, 'p0', 'mortgage', { tile: own.i });
  let r = A.applyAction(g, 'p0', 'decline', {});
  check('decline accepted', r.ok, r.error);
  if (g.phase === 'end') A.applyAction(g, 'p0', 'endTurn', {});
  r = A.applyAction(g, 'p0', 'buy', {});
  check('no buy after turn ended', !r.ok && target.owner !== 'p0', r.error);
}


// --- buy edge cases: shown iff server accepts now ---
{
  // affordability down: trade cash out during buy turn
  const { g, p0, target } = landShort();
  A.applyAction(g, 'p0', 'mortgage', { tile: g.tiles.find(t => t.owner === 'p0').i });
  check('affordable after mortgage (server view)',
    A.viewState(g).pendingBuy.affordable === true);
  const p1 = C.getPlayer(g, 'p1'); p1.money = 1000;
  A.applyAction(g, 'p0', 'tradeOffer',
    { toId: 'p1', giveProps: [], wantProps: [], giveCash: 200, wantCash: 0 });
  const tr = g.trades[g.trades.length - 1];
  A.applyAction(g, 'p1', 'tradeRespond', { tradeId: tr.id, action: 'accept' });
  check('affordability down removes Buy (server view)',
    A.viewState(g).pendingBuy.affordable === false, 'money=' + p0.money);
  const r = A.applyAction(g, 'p0', 'buy', {});
  check('server refuses buy when affordability dropped', !r.ok, r.error);
}
{
  // idempotent one-shot: double-click buy charges once
  const { g, p0, target } = landShort();
  A.applyAction(g, 'p0', 'mortgage', { tile: g.tiles.find(t => t.owner === 'p0').i });
  const cash = p0.money;
  const r1 = A.applyAction(g, 'p0', 'buy', {});
  const r2 = A.applyAction(g, 'p0', 'buy', {});
  check('first buy succeeds', r1.ok && target.owner === 'p0', r1.error);
  check('second buy refused, no double charge',
    !r2.ok && p0.money === cash - target.price, 'money=' + p0.money);
}
{
  // decline -> auction closes window permanently
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, auction: true }, 'middle-east');
  g.turn = g.order.indexOf('p0');
  const p0 = C.getPlayer(g, 'p0');
  const target = g.tiles.find(t => t.type === 'property' && t.price === 220) ||
    g.tiles.filter(t => t.type === 'property')[0];
  p0.money = 1000; p0.pos = target.i; g.phase = 'roll';
  P.landOn(g, p0, 7, 0);
  A.applyAction(g, 'p0', 'decline', {});
  check('decline starts auction, buy window closed',
    g.phase === 'auction' && !g.pendingBuy);
  const r = A.applyAction(g, 'p0', 'buy', {});
  check('buy refused during/after decline-auction', !r.ok, r.error);
}
{
  // recheck does not extend turn timer
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, auction: false, turnTimer: 60 }, 'middle-east');
  g.turn = g.order.indexOf('p0');
  const p0 = C.getPlayer(g, 'p0');
  const target = g.tiles.filter(t => t.type === 'property')
    .sort((a, b) => Math.abs(a.price - 220) - Math.abs(b.price - 220))[0];
  const own = g.tiles.find(t => t.type === 'property' && t.i !== target.i && t.group !== target.group);
  own.owner = 'p0'; p0.money = 200; p0.pos = target.i; g.phase = 'roll';
  P.landOn(g, p0, 7, 0);
  const deadline = g.deadline;
  A.applyAction(g, 'p0', 'mortgage', { tile: own.i });
  A.viewState(g);
  check('mortgage recheck does not extend turn timer', g.deadline === deadline);
}
{
  // tile acquired via trade/other path removes Buy
  const { g, p0, target } = landShort();
  target.owner = 'p1';
  A.tick(g);
  check('acquired tile removes pending buy',
    !g.pendingBuy && A.viewState(g).pendingBuy === null);
  const r = A.applyAction(g, 'p0', 'buy', {});
  check('buy refused for acquired tile', !r.ok, r.error);
}
{
  // player in debt: no Buy
  const { g, p0, target } = landShort();
  A.applyAction(g, 'p0', 'mortgage', { tile: g.tiles.find(t => t.owner === 'p0').i });
  g.debt = { playerId: 'p0', amount: 10, creditorId: null, reason: 'rent', resume: 'end' };
  check('debtor buy not affordable in server view',
    A.viewState(g).pendingBuy.affordable === false);
  const r = A.applyAction(g, 'p0', 'buy', {});
  check('debtor buy refused by server', !r.ok, r.error);
}

// --- vacation skips next turn; paying bail is the turn (Great 2026-12-23) ---
{
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' },
    { id: 'p2', name: 'Omar', color: '#7ab8ff' }
  ], { startingCash: 1500, auction: false }, 'world');
  g.turn = g.order.indexOf('p0');
  const p0 = C.getPlayer(g, 'p0');
  g.pot = 130;
  p0.pos = g.vacationTile;
  g.dice = { d1: 3, d2: 3, total: 6, doubles: true };
  g.doublesThisTurn = 1;
  const cash = p0.money;
  P.landOn(g, p0, 6, 0);
  check('vacation collects pot', p0.money === cash + 130 && g.pot === 0);
  check('vacation sets skip-next-turn', p0.skipNextTurn === true);
  check('vacation ends turn even on doubles', g.phase === 'end', 'phase=' + g.phase);
  A.applyAction(g, 'p0', 'endTurn', {});
  check('next player plays normally', C.currentPlayer(g).id === 'p1' && g.phase === 'roll');
  g.phase = 'end';
  A.applyAction(g, 'p1', 'endTurn', {});
  check('third player plays before the skip comes round',
    C.currentPlayer(g).id === 'p2' && p0.skipNextTurn === true);
  g.phase = 'end';
  A.applyAction(g, 'p2', 'endTurn', {});
  check('vacation player skipped, turn passes back to p1',
    C.currentPlayer(g).id === 'p1' && p0.skipNextTurn === false,
    'current=' + C.currentPlayer(g).id);
  check('skip is logged', g.log.some(l => /Om Zakaria and skips this turn/.test(l.text)));
  g.phase = 'end';
  A.applyAction(g, 'p1', 'endTurn', {});
  g.phase = 'end';
  A.applyAction(g, 'p2', 'endTurn', {});
  check('skipped player plays the turn after', C.currentPlayer(g).id === 'p0' && g.phase === 'roll');
  check('snapshot carries skip flag', A.viewState(g).players[0].skipNextTurn === false);
}
{
  // card sends you to vacation: same skip
  const g = fresh('world');
  const p0 = C.getPlayer(g, 'p0');
  g.dice = { d1: 2, d2: 2, total: 4, doubles: true };
  P.applyEffect(g, p0, { kind: 'move', tile: g.vacationTile }, 0);
  check('card to vacation sets skip and ends turn',
    p0.skipNextTurn === true && g.phase === 'end', 'phase=' + g.phase);
}
{
  // paying the $50 fine consumes the turn; fine does not feed the pot
  const g = fresh('world');
  const p0 = C.getPlayer(g, 'p0');
  p0.jail = true; p0.pos = g.jailTile; g.phase = 'jail';
  const cash = p0.money, pot = g.pot;
  const r = A.applyAction(g, 'p0', 'payJail', {});
  check('pay bail frees and ends turn', r.ok && p0.jail === false && g.phase === 'end',
    (r.error || '') + ' phase=' + g.phase);
  check('bail fine does NOT feed pot (Great ruling)', g.pot === pot && p0.money === cash - 50);
  const roll = A.applyAction(g, 'p0', 'roll', {});
  check('no roll after paying bail', !roll.ok, roll.error);
  A.applyAction(g, 'p0', 'endTurn', {});
  check('turn passes after bail', C.currentPlayer(g).id === 'p1');
}

// --- trade list View-only, wording, badge, banner overlap (static UI) ---
{
  const fs = require('fs');
  const app = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
  const panel = app.slice(app.indexOf('function tradePanel'), app.indexOf('function openHoldings'));
  check('trade list rows have View only',
    panel.indexOf('data-trade-view') !== -1 &&
    panel.indexOf('data-trade-accept') === -1 &&
    panel.indexOf('data-trade-decline') === -1 &&
    panel.indexOf('data-trade-counter') === -1 &&
    panel.indexOf('data-trade-cancel') === -1);
  check('no gives-nothing-plus-cash wording',
    app.indexOf("parts.push('$' + cash)") !== -1 &&
    panel.indexOf("'nothing') + (t.giveCash") === -1);
  const view = app.slice(app.indexOf('function openTradeView'), app.indexOf('function bindTradeModal'));
  check('recipient answers inside View (Confirm/Decline/Negotiate)',
    view.indexOf("data-answer=\"accept\"") !== -1 &&
    view.indexOf("data-answer=\"decline\"") !== -1 &&
    view.indexOf("data-answer=\"counter\"") !== -1 &&
    view.indexOf('const mine = t.toId === snap.you') !== -1);
  check('spectator View is look-only',
    view.indexOf('Waiting on') !== -1 &&
    /sentByMe[\s\S]*Withdraw offer/.test(view));
  check('badge labelled incoming vs live',
    app.indexOf('incoming trade offer') !== -1 &&
    app.indexOf('live trade') !== -1);
  check('banner stands down while side sheet open',
    app.indexOf('sheetOpen || S.tradeBannerDismissed') !== -1);
}

// --- centre log: duplicates, dice overlap, contrast (Jeremy review) ---
{
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' },
    { id: 'p2', name: 'Omar', color: '#7ab8ff' }
  ], { startingCash: 1500, auction: false }, 'world');
  const payload = { toId: 'p2', giveProps: [], wantProps: [], giveCash: 25, wantCash: 0 };
  const first = A.applyAction(g, 'p1', 'tradeOffer', payload);
  const retry = A.applyAction(g, 'p1', 'tradeOffer', payload);
  check('exact duplicate pending trade offer refused', first.ok && !retry.ok &&
    /exact trade offer is already open/i.test(retry.error || ''), retry.error);
  check('duplicate offer creates one trade and one log line',
    g.trades.filter(t => t.status === 'pending').length === 1 &&
    g.log.filter(l => l.text === 'Lighter sends a trade offer to Omar.').length === 1);
  const different = A.applyAction(g, 'p1', 'tradeOffer',
    { toId: 'p2', giveProps: [], wantProps: [], giveCash: 26, wantCash: 0 });
  check('different trade terms still allowed', different.ok, different.error);

  const fs = require('fs');
  const vm = require('vm');
  const app = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
  const css = fs.readFileSync(__dirname + '/../public/style.css', 'utf8');
  const helper = app.slice(app.indexOf('function collapseCenterLog'),
    app.indexOf('function renderCenter'));
  const collapse = vm.runInNewContext(helper + '; collapseCenterLog;');
  const collapsed = collapse([
    { id: 5, text: 'Lighter sends a trade offer to Omar.', kind: 'trade' },
    { id: 4, text: 'Lighter sends a trade offer to Omar.', kind: 'trade' },
    { id: 3, text: 'Lighter sends a trade offer to Omar.', kind: 'trade' },
    { id: 2, text: 'Omar declines the trade from Lighter.', kind: 'trade' },
    { id: 1, text: 'Lighter sends a trade offer to Omar.', kind: 'trade' }
  ]);
  check('consecutive identical centre-log lines collapse with count',
    collapsed.length === 3 && collapsed[0].count === 3 &&
    collapsed[0].ids.join(',') === '5,4,3' && collapsed[2].count === 1,
    JSON.stringify(collapsed));
  check('collapsed log row renders repeat count',
    app.indexOf('feed-count') !== -1 && app.indexOf('repeated ') !== -1);
  check('dice button has no negative-margin overlap',
    /\.board-center > #center-dice \{[\s\S]*?margin: 0;[\s\S]*?\}/.test(css));
  check('centre rows keep separate layout boxes',
    css.indexOf('.board-center > .center-line') !== -1 &&
    css.indexOf('.board-center > .center-log') !== -1 &&
    css.indexOf('min-height: 0;') !== -1);
  check('centre log text is high contrast and unfaded',
    css.indexOf('color: #d9d2f2;') !== -1 &&
    css.indexOf('.board-center > .center-log .feed-line:nth-child(n) { opacity: 1; }') !== -1 &&
    css.indexOf('-webkit-mask-image: none;') !== -1);
}


// --- building needs the FULL country set, every map (Great, 2026-12-23) ---
// Death Valley split each country into regional halves (Northern UK etc.),
// so owning Glasgow+Cambridge+Liverpool counted as a "full set" and houses
// went up while London was unowned. One set per country now; the server
// already required ownsFullSet, the set definitions were the bug.
{
  const Maps = require('../lib/maps');
  for (const entry of Maps.list()) {
    const map = Maps.get(entry.id);
    const flags = Object.values(map.groups).map(g => g.flag);
    check(entry.id + ': one set per country flag',
      new Set(flags).size === flags.length, flags.join(','));
    for (const group of Object.values(map.groups)) {
      const set = map.tiles.filter(t => t.type === 'property' && t.group === group.id);
      const g = C.createGame([
        { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
        { id: 'p1', name: 'Lighter', color: '#ffd166' }
      ], { startingCash: 100000, evenBuild: true }, entry.id);
      g.turn = g.order.indexOf('p0');
      const p0 = C.getPlayer(g, 'p0');
      p0.money = 100000;
      // all but one city: building refused (singletons exempt by definition)
      set.slice(0, -1).forEach(t => { g.tiles[t.i].owner = 'p0'; });
      if (set.length > 1) {
        const r = A.applyAction(g, 'p0', 'build', { tile: set[0].i });
        check(entry.id + '/' + group.name + ': no build without full set (' +
          (set.length - 1) + '/' + set.length + ')',
          !r.ok && /every city/i.test(r.error || '') && g.tiles[set[0].i].houses === 0,
          r.error);
      }
      // full set: building allowed
      set.forEach(t => { g.tiles[t.i].owner = 'p0'; });
      const okBuild = A.applyAction(g, 'p0', 'build', { tile: set[0].i });
      check(entry.id + '/' + group.name + ': build with full set (' + set.length + ')',
        okBuild.ok && g.tiles[set[0].i].houses === 1, okBuild.error);
    }
  }
  // the exact screenshot case: Northern UK owned, London unowned
  const g = fresh('death-valley');
  const p0 = C.getPlayer(g, 'p0'); p0.money = 5000;
  ['Glasgow', 'Cambridge', 'Liverpool', 'Birmingham', 'Manchester'].forEach(name => {
    g.tiles.find(t => t.name === name).owner = 'p0';
  });
  const liverpool = g.tiles.find(t => t.name === 'Liverpool');
  const r = A.applyAction(g, 'p0', 'build', { tile: liverpool.i });
  check('Death Valley: 5/6 UK cities, London unowned, build refused',
    !r.ok && /United Kingdom/.test(r.error || ''), r.error);
  g.tiles.find(t => t.name === 'London').owner = 'p0';
  check('Death Valley: all 6 UK cities, build allowed',
    A.applyAction(g, 'p0', 'build', { tile: liverpool.i }).ok);
}

// --- Jeremy build battery: mortgaged sibling, even build, hotel, cash ---
{
  // no mortgaged sibling
  const g = fresh('world');
  const p0 = C.getPlayer(g, 'p0'); p0.money = 5000;
  const gb = g.tiles.filter(t => t.group === 'gb');
  gb.forEach(t => { t.owner = 'p0'; });
  gb[1].mortgaged = true;
  let r = A.applyAction(g, 'p0', 'build', { tile: gb[0].i });
  check('build refused with a mortgaged sibling',
    !r.ok && /[Uu]nmortgage/.test(r.error || ''), r.error);
  gb[1].mortgaged = false;
  // even build: only the lowest in the set may go up
  g.settings.evenBuild = true;
  check('even build: first house on lowest ok',
    A.applyAction(g, 'p0', 'build', { tile: gb[0].i }).ok);
  r = A.applyAction(g, 'p0', 'build', { tile: gb[0].i });
  check('even build: second house on same tile refused (lowest+1)',
    !r.ok && /Even build/.test(r.error || ''), r.error);
  check('even build: house on a lowest sibling ok',
    A.applyAction(g, 'p0', 'build', { tile: gb[1].i }).ok);
  // even selling conditional (Great): ON sells evenly, OFF sells freely
  r = A.applyAction(g, 'p0', 'sellHouse', { tile: gb[2].i });
  check('even sell ON: nothing to sell on the empty sibling', !r.ok);
  gb[0].houses = 2; gb[1].houses = 1; gb[2].houses = 1;
  r = A.applyAction(g, 'p0', 'sellHouse', { tile: gb[1].i });
  check('even sell ON: selling below the max refused',
    !r.ok && /Even build/.test(r.error || ''), r.error);
  check('even sell ON: selling from the max ok',
    A.applyAction(g, 'p0', 'sellHouse', { tile: gb[0].i }).ok && gb[0].houses === 1);
  g.settings.evenBuild = false;
  gb[0].houses = 3;
  check('even sell OFF: selling below the max allowed',
    A.applyAction(g, 'p0', 'sellHouse', { tile: gb[1].i }).ok && gb[1].houses === 0);
  check('even build OFF: building above the min allowed',
    A.applyAction(g, 'p0', 'build', { tile: gb[0].i }).ok && gb[0].houses === 4);
  // hotel: 4 houses -> hotel, selling returns to 4 houses, refund half
  const before = p0.money;
  r = A.applyAction(g, 'p0', 'build', { tile: gb[0].i });
  check('hotel builds at 4 houses', r.ok && gb[0].houses === 5, r.error);
  check('hotel charged one house cost', p0.money === before - gb[0].houseCost);
  r = A.applyAction(g, 'p0', 'build', { tile: gb[0].i });
  check('no building past a hotel', !r.ok && /hotel/i.test(r.error || ''), r.error);
  const beforeSell = p0.money;
  r = A.applyAction(g, 'p0', 'sellHouse', { tile: gb[0].i });
  check('selling a hotel returns to 4 houses at half refund',
    r.ok && gb[0].houses === 4 &&
    p0.money === beforeSell + Math.floor(gb[0].houseCost / 2), r.error);
  // cash required: refused outright, never debt
  p0.money = gb[0].houseCost - 1;
  r = A.applyAction(g, 'p0', 'build', { tile: gb[1].i });
  check('build without cash refused, no debt, money untouched',
    !r.ok && /Not enough cash/.test(r.error || '') &&
    p0.money === gb[0].houseCost - 1 && !g.debt && !p0.bankrupt, r.error);
}

// --- visible turn timer: server idle fields + client pill guards ---
{
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, turnTimer: 60 }, 'world');
  g.turn = g.order.indexOf('p0');
  C.setDeadline(g);
  const view = A.viewState(g);
  check('timer: 60s lobby setting sets a deadline ~60s out',
    !!view.deadline && Math.abs(view.deadline - Date.now() - 60000) < 2000,
    view.deadline - Date.now());
  check('timer: deadlineSetAt and lastTurnActionAt exposed',
    !!view.deadlineSetAt && !!view.lastTurnActionAt);
  const idle0 = g.lastTurnActionAt;
  g.lastTurnActionAt = Date.now() - 30000;
  // bystander action must not reset the idle clock
  const trade = A.applyAction(g, 'p1', 'tradeOffer',
    { toId: 'p0', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 });
  check('timer: bystander trade does not reset idle clock',
    trade.ok && Date.now() - g.lastTurnActionAt >= 29000);
  // turn player's own action resets it
  const gb = g.tiles.filter(t => t.group === 'gb');
  gb.forEach(t => { t.owner = 'p0'; });
  C.getPlayer(g, 'p0').money = 5000;
  const built = A.applyAction(g, 'p0', 'build', { tile: gb[0].i });
  check('timer: turn player action resets idle clock',
    built.ok && Date.now() - g.lastTurnActionAt < 2000 && g.lastTurnActionAt > idle0 - 30000);
  // timer off: no deadline, nothing to show
  const g2 = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Lighter', color: '#ffd166' }
  ], { startingCash: 1500, turnTimer: 0 }, 'world');
  check('timer: off means no deadline', !A.viewState(g2).deadline);

  const fs = require('fs');
  const app = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
  const html = fs.readFileSync(__dirname + '/../public/index.html', 'utf8');
  const css = fs.readFileSync(__dirname + '/../public/style.css', 'utf8');
  check('timer pill mounted in the dead space',
    html.indexOf('id="turn-timer"') !== -1 &&
    html.indexOf('sheet-gap') < html.indexOf('id="turn-timer"') &&
    html.indexOf('id="turn-timer"') < html.indexOf('float-bar'));
  check('timer pill shows only after 20s idle with a deadline',
    app.indexOf('idleMs >= 20000') !== -1 &&
    app.indexOf('g.settings.turnTimer') !== -1 &&
    app.indexOf('lastTurnActionAt') !== -1);
  check('lobby timer setting still mounted (30/60/120)',
    app.indexOf("key: 'turnTimer'") !== -1 &&
    app.indexOf("{ v: 60, label: '60s' }") !== -1);
  check('pull-up handle is a button wired to the drawer',
    html.indexOf('id="action-sheet-handle"') !== -1 &&
    html.indexOf('id="action-sheet-drawer"') !== -1 &&
    app.indexOf('bindSheetHandle') !== -1 &&
    app.indexOf('setActionSheetOpen') !== -1 &&
    app.indexOf('renderActionDrawer') !== -1);
  check('drawer reveals players and properties',
    app.indexOf("playersPanel(S.snap, S.snap.game)") !== -1 &&
    app.indexOf("propsPanel(S.snap, S.snap.game)") !== -1);
  check('handle drag threshold and collapse paths exist',
    app.indexOf('Math.abs(dy) < 24') !== -1 &&
    app.indexOf('onDragDown: () => setActionSheetOpen(false)') !== -1 &&
    css.indexOf('touch-action: none') !== -1);
}

console.log('v75: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
