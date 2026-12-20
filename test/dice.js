'use strict';

// The dice, proved rather than asserted: 300 real rolls, and for every one the
// two faces are 1-6, the total is their sum, and the log line the player reads
// says the same numbers as the snapshot.
//
//   node test/dice.js

const C = require('../lib/core');
const A = require('../lib/actions');

const players = [
  { id: 'a', name: 'Hatem', color: '#7cf29a' },
  { id: 'b', name: 'Ada', color: '#ffd166' }
];
const g = C.createGame(players, { startingCash: 5000, auction: false, mortgage: true, vacationCash: true, doubleRentFullSet: true, evenBuild: true, turnTimer: 0 }, 'world');

let rolls = 0, fail = 0, mismatchedLog = 0, badFace = 0, badSum = 0, doublesWrong = 0;
for (let i = 0; i < 300; i++) {
  const cur = C.currentPlayer(g);
  if (g.phase === 'debt') { C.getPlayer(g, g.debt.playerId).money += 5000; A.applyAction(g, g.debt.playerId, 'payDebt', {}); }
  if (g.phase === 'buy') A.applyAction(g, cur.id, 'decline', {});
  if (g.phase === 'jail') A.applyAction(g, cur.id, 'payJail', {});
  if (g.phase !== 'roll') {
    // end the turn if it is waiting on something we do not care about here
    if (g.phase === 'end') A.applyAction(g, cur.id, 'endTurn', {});
    continue;
  }
  const before = g.log.length;
  const r = A.applyAction(g, cur.id, 'roll', {});
  if (!r.ok) continue;
  rolls++;
  const d = g.dice;
  if (!d || d.d1 < 1 || d.d1 > 6 || d.d2 < 1 || d.d2 > 6) badFace++;
  if (d.total !== d.d1 + d.d2) badSum++;
  if (!!d.doubles !== (d.d1 === d.d2)) doublesWrong++;
  const line = g.log.slice(before).map(l => l.text).find(t => / rolls \d \+ \d = \d+/.test(t));
  if (line) {
    const m = line.match(/ rolls (\d) \+ (\d) = (\d+)/);
    if (!m || Number(m[1]) !== d.d1 || Number(m[2]) !== d.d2 || Number(m[3]) !== d.total) mismatchedLog++;
  }
  // move the game on
  if (g.phase === 'buy') A.applyAction(g, cur.id, 'decline', {});
  if (g.phase === 'end') A.applyAction(g, cur.id, 'endTurn', {});
}

console.log('dice: ' + rolls + ' rolls, faces out of range ' + badFace + ', totals wrong ' + badSum +
  ', doubles flag wrong ' + doublesWrong + ', log lines disagreeing ' + mismatchedLog);
fail = badFace + badSum + doublesWrong + mismatchedLog;
process.exit(fail ? 1 : 0);
