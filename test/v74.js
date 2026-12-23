'use strict';
// v7.4 prison rule (Great, 2026-12-23): three doubles tries, third failure
// still gets out free for the next turn. Doubles/pay exits unchanged, and a
// normal doubles roll still earns another roll.
const C = require('../lib/core');
const A = require('../lib/actions');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
const queue = [];
const realRandom = Math.random;
Math.random = () => (queue.length ? queue.shift() : realRandom());
function roll(a, b) { queue.length = 0; queue.push((a - 1) / 6 + 0.001, (b - 1) / 6 + 0.001); }
function fresh() {
  const g = C.createGame([
    { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
    { id: 'p1', name: 'Omar', color: '#ffd166' }
  ], { startingCash: 1500, auction: false }, 'world');
  g.turn = g.order.indexOf('p0');
  return g;
}
function jailTurn(g) {
  const p = C.getPlayer(g, 'p0');
  g.turn = g.order.indexOf('p0');
  g.phase = p.jail ? 'jail' : 'roll';
  g.dice = null; g.doublesThisTurn = 0; g.pendingBuy = null;
}

// --- three failed tries: out on the fourth turn, no payment ---
let g = fresh();
let p0 = C.getPlayer(g, 'p0');
p0.jail = true; p0.jailTurns = 0; p0.pos = 10;
const cash0 = p0.money;
for (let i = 1; i <= 3; i++) {
  jailTurn(g);
  roll(1, 2);
  const r = A.applyAction(g, 'p0', 'roll', {});
  check('failed try ' + i + ' accepted', r.ok, r.error);
  if (i < 3) check('still in Prison after try ' + i, p0.jail === true && p0.jailTurns === i,
    'jail=' + p0.jail + ' turns=' + p0.jailTurns);
  check('try ' + i + ' ends the turn in place', g.phase === 'end' && p0.pos === 10,
    'phase=' + g.phase + ' pos=' + p0.pos);
}
check('third failure releases the player', p0.jail === false && p0.jailTurns === 0,
  'jail=' + p0.jail + ' turns=' + p0.jailTurns);
check('release costs nothing', p0.money === cash0, cash0 + ' -> ' + p0.money);
// cycle through the other player: fourth turn starts as a normal roll
A.applyAction(g, 'p0', 'endTurn', {});
g.phase = 'end';
A.applyAction(g, 'p1', 'endTurn', {});
check('fourth turn is a normal roll turn', C.currentPlayer(g).id === 'p0' && g.phase === 'roll',
  'cur=' + C.currentPlayer(g).id + ' phase=' + g.phase);
// doubles still earn another roll after release
roll(2, 2);
let r = A.applyAction(g, 'p0', 'roll', {});
check('released player moves on doubles', r.ok && p0.pos === 14, r.error || ('pos=' + p0.pos));
if (g.phase === 'buy') A.applyAction(g, 'p0', 'decline', {});
check('doubles still earn another roll', g.phase === 'roll', 'phase=' + g.phase);

// --- doubles exit still works, no extra roll ---
g = fresh(); p0 = C.getPlayer(g, 'p0');
p0.jail = true; p0.jailTurns = 2; p0.pos = 10;
jailTurn(g);
roll(5, 5);
r = A.applyAction(g, 'p0', 'roll', {});
check('doubles get you out of Prison', r.ok && p0.jail === false && p0.pos === 20,
  r.error || ('jail=' + p0.jail + ' pos=' + p0.pos));
check('escaping doubles buy no extra roll', g.phase === 'end', 'phase=' + g.phase);

// --- pay exit still works ---
g = fresh(); p0 = C.getPlayer(g, 'p0');
p0.jail = true; p0.jailTurns = 1; p0.pos = 10;
jailTurn(g);
const cashBefore = p0.money;
r = A.applyAction(g, 'p0', 'payJail', {});
// Great (2026-12-23): paying the fine is that turn, no immediate roll.
check('pay exit works, costs the fine, ends the turn', r.ok && p0.jail === false &&
  p0.money === cashBefore - g.jailFine && g.phase === 'end',
  r.error || ('money=' + p0.money + ' phase=' + g.phase));

Math.random = realRandom;
console.log('\nv7.4 prison: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
