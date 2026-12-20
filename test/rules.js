'use strict';

// The rules the client has to be able to trust. Each one is a case the
// presentation depends on: a debt that reads as zero, a free extra roll after
// clearing a debt, a Prison turn with no clock, a vacation card that grants a
// second roll, and a cash trade that leaves a debt standing.
//
//   node test/rules.js

const C = require('../lib/core');
const A = require('../lib/actions');
const P = require('../lib/play');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) pass++;
  else { fail++; console.log('  FAIL ' + name + (extra === undefined ? '' : ' (' + extra + ')')); }
}

function game(settings) {
  const players = [
    { id: 'a', name: 'Hatem', color: '#7cf29a' },
    { id: 'b', name: 'Ada', color: '#ffd166' }
  ];
  const g = C.createGame(players, Object.assign({ startingCash: 1500, auction: true, mortgage: true, vacationCash: true, doubleRentFullSet: true, evenBuild: true, turnTimer: 0 }, settings || {}), 'world');
  g.turn = 0;
  return g;
}

// 1. the debt says what is owed, not zero
{
  const g = game();
  const a = C.getPlayer(g, 'a');
  a.money = 100;
  P.charge(g, a, 350, null, 'tax');
  check('a debt is raised', !!g.debt, 'debt=' + !!g.debt);
  check('the debt records the real shortfall', g.debt.amount === 250, g.debt.amount);
  const view = A.viewState(g, 'a');
  check('the view shows the real amount', view.debt && view.debt.amount === 250, view.debt && view.debt.amount);
}

// 2. clearing a debt ends the turn, it does not hand back the dice
{
  const g = game();
  const a = C.getPlayer(g, 'a');
  a.money = 100;
  g.phase = 'roll';
  P.charge(g, a, 350, null, 'tax');
  a.money = 300;                       // raised the cash
  const r = A.applyAction(g, 'a', 'payDebt', {});
  check('the debt can be paid', r.ok === true, r.error);
  check('the debt is gone', !g.debt);
  check('paying a debt ends the turn', g.phase === 'end', g.phase);
  check('no free extra roll after a debt', g.debt === null && g.phase !== 'roll', g.phase);
}

// 3. cash arriving settles a debt and ends the turn - the same call the trade
// accept makes when it moves cash
{
  const g = game();
  const a = C.getPlayer(g, 'a');
  a.money = 100;
  g.phase = 'roll';
  P.charge(g, a, 400, null, 'rent');
  check('a debt exists before the cash arrives', !!g.debt);
  a.money = 500;                        // cash arrives
  const settled = P.settleDebt(g);
  check('settling the debt succeeds', settled === true);
  check('the debt is gone', !g.debt);
  check('settling a debt ends the turn', g.phase === 'end', g.phase);
}

// 4. a vacation card does not grant another roll, even on doubles
{
  const g = game();
  const a = C.getPlayer(g, 'a');
  g.turn = 0;
  g.phase = 'roll';
  g.dice = { d1: 2, d2: 2, total: 4, doubles: true };
  g.doublesThisTurn = 1;
  a.pos = 36;
  P.applyEffect(g, a, { kind: 'move', tile: 30 }, 0);   // Vacation
  check('a card to Vacation ends the turn', g.phase === 'end', g.phase);
}

// 5. a player in Prison still has a clock on their turn
{
  const g = game({ turnTimer: 30 });
  const a = C.getPlayer(g, 'a');
  P.sendToJail(g, a, 'test');
  g.phase = 'jail';
  C.setDeadline(g);
  check('a Prison turn sets a deadline', typeof g.deadline === 'number' && g.deadline > Date.now(), g.deadline);
}

// 6. going bankrupt clears the debt instead of leaving the game stuck
{
  const g = game();
  const a = C.getPlayer(g, 'a');
  a.money = 10;
  g.phase = 'roll';
  P.charge(g, a, 900, null, 'rent');
  const r = A.applyAction(g, 'a', 'bankrupt', {});
  check('giving up is accepted', r.ok === true, r.error);
  check('the debt is cleared by giving up', !g.debt);
  check('the game moves on', g.phase !== 'roll' || !!g.winner, g.phase);
}

console.log(fail ? `rules: ${pass} passed, ${fail} failed` : `rules: ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
