'use strict';
// World Wonders economy simulation: bot-vs-bot games through the real
// engine (Bots.nextAction -> applyAction, same path as humans).
// Bots never initiate trades, so seven-wonder wins are rarer here than
// at a human table; game length and first bankruptcy are the signal.
//
//   node test/wonders-sim.js [games]
//
// Candidates (4 players, 7 wonders):
//   A shipped : $3,200 start, $800 salary, house 1/4 price,
//               rents 0.20/1.0/2.5/6.0/10.0/15.0 x price
//   B Jeremy  : $3,500 start, $1,000 salary, house 1/4 price,
//               soft rents 0.10/0.5/1.5/4.0/6.5/10.0 x price
//   C sam     : $4,000 start, $700 salary, house 1/4 price,
//               hotter rents 0.25/1.2/3.0/7.0/12.0/18.0 x price
// All: $500 prison release, mortgage half price, shipped card deck.

const Maps = require('../lib/maps');
const C = require('../lib/core');
const A = require('../lib/actions');
const B = require('../lib/bots');

const GAMES = Number(process.argv[2]) || 1000;
const CAP = 800; // player-turns

function setEconomy(v) {
  const m = Maps.get('world-wonders');
  m.startingCash = v.start; m.goSalary = v.salary;
  m.goLanding = Math.round(v.salary * 1.5); m.jailFine = 500;
  m.tiles.forEach(t => {
    if (t.type === 'property') {
      t.houseCost = t.price / 4;
      t.rents = v.mult.map(x => Math.round(t.price * x));
    }
  });
}

function sim(nPlayers, games) {
  const wins = [], bankr = [], lens = [], second = [];
  let winCount = 0, over = 0;
  for (let gi = 0; gi < games; gi++) {
    const players = Array.from({ length: nPlayers }, (_, i) =>
      ({ id: 'p' + i, name: 'P' + i, color: '#f00' }));
    const g = C.createGame(players,
      { auction: false, mortgage: true, vacationCash: true, doubleRentFullSet: true, evenBuild: false },
      'world-wonders');
    let turns = 0, firstBankr = null, secondAt = null, guard = 0;
    while (!g.winner && turns < CAP && guard++ < 30000) {
      if (secondAt === null &&
          g.players.some(p => g.tiles.filter(t => t.owner === p.id).length >= 2)) secondAt = turns;
      let acted = false;
      for (const p of g.players) {
        if (p.bankrupt) continue;
        const act = B.nextAction(g, p.id);
        if (!act) continue;
        const r = A.applyAction(g, p.id, act.action, act.payload || {});
        if (r.ok) {
          acted = true;
          if (act.action === 'endTurn') turns++;
          if (firstBankr === null && g.players.some(x => x.bankrupt)) firstBankr = turns;
          break;
        }
      }
      if (!acted && !A.tick(g)) {
        const cur = C.currentPlayer(g);
        const r = A.applyAction(g, cur.id,
          (g.phase === 'roll' || g.phase === 'jail') ? 'roll' : 'endTurn', {});
        if (!r.ok) break;
      }
    }
    if (secondAt !== null) second.push(secondAt);
    if (firstBankr !== null) bankr.push(firstBankr);
    if (g.winner) {
      over++; lens.push(turns);
      const w = C.getPlayer(g, g.winner);
      if (g.tiles.filter(t => t.owner === w.id).length === 7) { wins.push(turns); winCount++; }
    }
  }
  const q = (a, f) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : null;
  const pct = (a, b) => (a / b * 100).toFixed(1) + '%';
  console.log('  ' + nPlayers + 'p finished ' + pct(over, games) +
    ' | median first bankruptcy turn ' + q(bankr, .5) +
    ' | median end turn ' + q(lens, .5) +
    ' (p10 ' + q(lens, .1) + ', p90 ' + q(lens, .9) + ')' +
    ' | seven-wonder wins ' + winCount + ' (' + pct(winCount, games) + ', median turn ' + q(wins, .5) + ')' +
    ' | median 2nd wonder turn ' + q(second, .5));
}

const candidates = [
  ['A shipped 3200/800 rents .20/1/2.5/6/10/15', { start: 3200, salary: 800, mult: [.2, 1, 2.5, 6, 10, 15] }],
  ['B Jeremy  3500/1000 soft .10/.5/1.5/4/6.5/10', { start: 3500, salary: 1000, mult: [.1, .5, 1.5, 4, 6.5, 10] }],
  ['C sam     4000/700 hot .25/1.2/3/7/12/18', { start: 4000, salary: 700, mult: [.25, 1.2, 3, 7, 12, 18] }],
];
for (const [label, v] of candidates) {
  console.log(label);
  setEconomy(v);
  sim(4, GAMES);
  sim(2, GAMES);
}
