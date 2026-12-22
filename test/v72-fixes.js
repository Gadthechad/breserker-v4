'use strict';

// v7.2 fixes, against Hatem's rulings (2026-12-22):
//  - Treasure player-to-player card: card executes first, payer goes
//    negative, then mortgages/trades after. No instant bankruptcy.
//  - Disconnect while in debt: automatically bankrupt.
//  - Debt screen on the turn timer: running it out bankrupts the debtor.
//
//   node test/v72-fixes.js

const C = require('../lib/core');
const P = require('../lib/play');
const A = require('../lib/actions');

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) pass++;
  else { fail++; console.log('  FAIL ' + name + (extra === undefined ? '' : ' (' + extra + ')')); }
}
function game(ids, settings) {
  return C.createGame((ids || ['a', 'b', 'c']).map(id => ({ id, name: id.toUpperCase(), color: '#fff' })), settings || {}, 'world');
}
function berlin(g) {
  return g.tiles.find(t => t.name === 'Berlin') ||
    g.tiles.find(t => t.type === 'property' && t.price >= 200);
}

// 1. The exact repro: $30 cash + Berlin, "collect $50 from every player".
{
  const g = game();
  const [a, b] = g.players;
  const prop = berlin(g);
  prop.owner = 'b'; b.money = 30; a.money = 1000;
  g.turn = g.order.indexOf('a');
  P.applyEffect(g, a, { kind: 'each', amount: 50 }, 0);
  check('treasure: payer not instantly bankrupt', b.bankrupt === false);
  check('treasure: payer goes negative', b.money === -20, b.money);
  check('treasure: payer keeps Berlin', prop.owner === 'b');
  check('treasure: collector paid in full', a.money === 1100, a.money);
  check('treasure: debt window opens for payer',
    !!g.debt && g.debt.playerId === 'b' && g.debt.amount === 20 && g.phase === 'debt',
    JSON.stringify(g.debt) + ' phase=' + g.phase);
  // and the window works: mortgage Berlin, debt settles, turn can move on
  const r = A.applyAction(g, 'b', 'mortgage', { tile: prop.i });
  check('treasure: debtor can mortgage to recover', r.ok === true, JSON.stringify(r));
  check('treasure: debt settled after mortgage', g.debt === null && b.money >= 0,
    'money=' + b.money + ' debt=' + JSON.stringify(g.debt));
  check('treasure: phase leaves debt', g.phase !== 'debt', g.phase);
}

// 2. Several payers in the red at once: debts queue, none is lost.
{
  const g = game(['a', 'b', 'c', 'd']);
  const [a, b, c] = g.players;
  b.money = 10; c.money = 20; a.money = 1000;
  g.players[3].money = 1000;
  g.turn = g.order.indexOf('a');
  P.applyEffect(g, a, { kind: 'each', amount: 50 }, 0);
  check('queue: first debtor owns the screen', !!g.debt && g.debt.playerId === 'b',
    JSON.stringify(g.debt));
  check('queue: second debtor queued, not overwritten',
    g.debtQueue.length === 1 && g.debtQueue[0].playerId === 'c',
    JSON.stringify(g.debtQueue));
  check('queue: nobody bankrupt', !b.bankrupt && !c.bankrupt);
  b.money = 0;
  P.settleDebt(g);
  check('queue: settling promotes the next debtor',
    !!g.debt && g.debt.playerId === 'c' && g.debt.amount === 30 && g.phase === 'debt',
    JSON.stringify(g.debt) + ' phase=' + g.phase);
  c.money = 5;
  P.settleDebt(g);
  check('queue: last settle clears debt and phase', g.debt === null && g.phase === 'end',
    'phase=' + g.phase);
}

// 3. Drawer pays every player and cannot cover it: one growing debt.
{
  const g = game();
  const [a] = g.players;
  a.money = 60;
  g.turn = g.order.indexOf('a');
  P.applyEffect(g, a, { kind: 'each', amount: -50 }, 0);
  check('pay-each: drawer negative, not bankrupt', a.money === -40 && !a.bankrupt, a.money);
  check('pay-each: single debt record for the full shortfall',
    !!g.debt && g.debt.playerId === 'a' && g.debt.amount === 40 && g.debtQueue.length === 0,
    JSON.stringify(g.debt) + ' queue=' + g.debtQueue.length);
}

// 4. Disconnect while in debt: automatic bankruptcy, property to board.
{
  const g = game();
  const [a, b] = g.players;
  const prop = berlin(g);
  prop.owner = 'b'; b.money = 30; a.money = 1000;
  g.turn = g.order.indexOf('a');
  P.applyEffect(g, a, { kind: 'each', amount: 50 }, 0);
  check('disconnect: debt open before disconnect', !!g.debt && g.debt.playerId === 'b');
  const hit = P.handleDisconnect(g, 'b');
  check('disconnect: handled', hit === true);
  check('disconnect: debtor bankrupt', b.bankrupt === true);
  check('disconnect: property back to the board', prop.owner === null);
  check('disconnect: debt cleared, phase unstuck', g.debt === null && g.phase !== 'debt',
    'phase=' + g.phase);
  check('disconnect: collector keeps what the card paid', a.money === 1100, a.money);
  // a solvent disconnect does nothing
  check('disconnect: solvent player untouched', P.handleDisconnect(g, 'a') === false && !a.bankrupt);
}

// 5. Disconnect of a queued (not on-screen) debtor.
{
  const g = game(['a', 'b', 'c', 'd']);
  const [a, b, c] = g.players;
  b.money = 10; c.money = 20; a.money = 1000; g.players[3].money = 1000;
  g.turn = g.order.indexOf('a');
  P.applyEffect(g, a, { kind: 'each', amount: 50 }, 0);
  check('queued disconnect: handled', P.handleDisconnect(g, 'c') === true && c.bankrupt);
  check('queued disconnect: screen debtor untouched',
    !!g.debt && g.debt.playerId === 'b' && g.debtQueue.length === 0);
}

// 6. Debt deadline: turn timer on, debt screen gets a clock, expiry bankrupts.
{
  const g = game(['a', 'b', 'c'], { turnTimer: 30 });
  const [a] = g.players;
  a.money = 0; g.turn = g.order.indexOf('a'); g.phase = 'roll';
  P.charge(g, a, 355, 'b', 'rent');
  check('deadline: debt phase has a deadline with timer on',
    g.phase === 'debt' && typeof g.deadline === 'number' && g.deadline > Date.now(),
    'deadline=' + g.deadline);
  g.deadline = Date.now() - 1000;
  const changed = A.tick(g);
  check('deadline: expired debt timer bankrupts debtor', changed && a.bankrupt === true);
  check('deadline: table unstuck after expiry', g.debt === null && g.phase !== 'debt',
    'phase=' + g.phase);
}

// 7. Timer off: no debt deadline (disconnect rule is the backstop).
{
  const g = game();
  const [a] = g.players;
  a.money = 0; g.turn = g.order.indexOf('a'); g.phase = 'roll';
  P.charge(g, a, 100, 'b', 'rent');
  check('deadline: no clock when timer off', g.phase === 'debt' && g.deadline === null);
  check('deadline: tick does not bankrupt without a clock',
    A.tick(g) === false && !a.bankrupt && !!g.debt);
}

// 8. Non-current debtor can sell buildings to raise cash.
{
  const g = game();
  const [a, b] = g.players;
  const set = g.tiles.filter(t => t.type === 'property' && t.group === berlin(g).group);
  set.forEach(t => { t.owner = 'b'; });
  set[0].houses = 1;
  b.money = 10; a.money = 1000;
  g.turn = g.order.indexOf('a');
  P.applyEffect(g, a, { kind: 'each', amount: 50 }, 0);
  check('sell: non-current player in debt', !!g.debt && g.debt.playerId === 'b' && b.money === -40);
  const r = A.applyAction(g, 'b', 'sellHouse', { tile: set[0].i });
  check('sell: debtor may sell buildings off-turn', r.ok === true, JSON.stringify(r));
}

console.log('v72-fixes: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
