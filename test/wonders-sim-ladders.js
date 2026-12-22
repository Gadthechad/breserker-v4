'use strict';
// Locked World Wonders ladder candidates, 4 players, no-trade bots.
// Hatem: nobody trades on Wonders (each wonder is its own set; only
// cash-for-wonder / seven-win / bailout deals exist), so the no-trade
// bot sim is representative here.
//
//   node test/wonders-sim-ladders.js [games]
//
// All at $3,500 start / $1,000 salary unless noted, house = 1/4 price,
// $500 prison release, mortgage half price, shipped card deck.
//   A hot price ladder    rents 0.15/0.75/2.0/5.5/9.0/14.0 x price
//   B soft price ladder   rents 0.10/0.5/1.5/4.0/6.5/10.0 x price
//   C pure cash ladder    rents 3.5/15/30/65/95/133% of starting cash,
//                         same for every wonder
//   D hybrid              cash ladder x price/2600
//   E hybrid              cash ladder x price/3200
//                         (Great Wall hotel $4,655, Petra $2,910 at $3,500)
//   E at $4,000/$700 salary as well.

const Maps = require('../lib/maps');
const C = require('../lib/core');
const A = require('../lib/actions');
const B = require('../lib/bots');

const GAMES = Number(process.argv[2]) || 1000;
const CAP = 800;
const CASH_LADDER = [0.035, 0.15, 0.30, 0.65, 0.95, 1.33];

function setEconomy(v) {
  const m = Maps.get('world-wonders');
  m.startingCash = v.start; m.goSalary = v.salary;
  m.goLanding = Math.round(v.salary * 1.5); m.jailFine = 500;
  m.tiles.forEach(t => {
    if (t.type !== 'property') return;
    t.houseCost = t.price / 4;
    if (v.mult) t.rents = v.mult.map(x => Math.round(t.price * x));
    else if (v.divisor) t.rents = CASH_LADDER.map(f => Math.round(v.start * f * t.price / v.divisor));
    else t.rents = CASH_LADDER.map(f => Math.round(v.start * f));
  });
}

function sim(games) {
  const lens = [], bankr = [], sevenTurns = [];
  let seven = 0, chain = 0, timeout = 0, hotelDecided = 0, firstBankrHotel = 0;
  let mortgages = 0, housesBuilt = 0, hotelsBuilt = 0;
  for (let gi = 0; gi < games; gi++) {
    const players = Array.from({ length: 4 }, (_, i) =>
      ({ id: 'p' + i, name: 'P' + i, color: '#f00' }));
    const g = C.createGame(players,
      { auction: false, mortgage: true, vacationCash: true, doubleRentFullSet: true, evenBuild: false },
      'world-wonders');
    let turns = 0, firstBankr = null, guard = 0;
    let prevMort = new Set(), prevHouses = g.tiles.map(() => 0);
    let bankruptByHotel = false;
    const observe = () => {
      const mort = new Set(g.tiles.filter(t => t.mortgaged).map(t => t.i));
      mort.forEach(i => { if (!prevMort.has(i)) mortgages++; });
      prevMort = mort;
      g.tiles.forEach((t, i) => {
        if (t.houses > prevHouses[i]) {
          housesBuilt += t.houses - prevHouses[i];
          if (t.houses === 5) hotelsBuilt++;
        }
        prevHouses[i] = t.houses;
      });
      // a bankruptcy counts as hotel-decided when the bankrupt player
      // is standing on a hotel tile owned by someone else
      for (const p of g.players) {
        if (!p.bankrupt || p._hotelCounted) continue;
        p._hotelCounted = true;
        const t = g.tiles[p.pos];
        if (t && t.houses === 5 && t.owner && t.owner !== p.id) {
          bankruptByHotel = true;
          if (firstBankr === null) firstBankrHotel++;
        }
      }
    };
    while (!g.winner && turns < CAP && guard++ < 40000) {
      let acted = false;
      for (const p of g.players) {
        if (p.bankrupt) continue;
        const act = B.nextAction(g, p.id);
        if (!act) continue;
        const r = A.applyAction(g, p.id, act.action, act.payload || {});
        if (r.ok) {
          acted = true;
          if (act.action === 'endTurn') turns++;
          observe();
          if (firstBankr === null && g.players.some(x => x.bankrupt)) firstBankr = turns;
          break;
        }
      }
      if (!acted && !A.tick(g)) {
        const cur = C.currentPlayer(g);
        const r = A.applyAction(g, cur.id,
          (g.phase === 'roll' || g.phase === 'jail') ? 'roll' : 'endTurn', {});
        if (!r.ok) break;
        observe();
      }
    }
    if (firstBankr !== null) bankr.push(firstBankr);
    if (bankruptByHotel) hotelDecided++;
    if (g.winner) {
      lens.push(turns);
      const w = C.getPlayer(g, g.winner);
      if (g.tiles.filter(t => t.owner === w.id).length === 7) { seven++; sevenTurns.push(turns); }
      else chain++;
    } else timeout++;
  }
  const q = (a, f) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : null;
  const pct = (a, b) => (a / b * 100).toFixed(1) + '%';
  console.log('  endings: seven-wonder ' + pct(seven, games) +
    ' (median turn ' + q(sevenTurns, .5) + ' = round ' +
    (q(sevenTurns, .5) ? Math.round(q(sevenTurns, .5) / 4) : '-') + ')' +
    ' | bankruptcy chain ' + pct(chain, games) + ' | timeout ' + pct(timeout, games));
  console.log('  pace: median first bankruptcy turn ' + q(bankr, .5) +
    ' | median end ' + q(lens, .5) + ' (p10 ' + q(lens, .1) + ', p25 ' + q(lens, .25) +
    ', p75 ' + q(lens, .75) + ', p90 ' + q(lens, .9) + ')');
  console.log('  hotel-decided games ' + pct(hotelDecided, games) +
    ' | first bankruptcy on a hotel ' + pct(firstBankrHotel, games) +
    ' | mortgages/game ' + (mortgages / games).toFixed(2) +
    ' | houses/game ' + (housesBuilt / games).toFixed(1) +
    ' | hotels/game ' + (hotelsBuilt / games).toFixed(2));
}

const candidates = [
  ['A hot price ladder 0.15->14.0x', { start: 3500, salary: 1000, mult: [.15, .75, 2, 5.5, 9, 14] }],
  ['B soft price ladder 0.10->10.0x (shipped)', { start: 3500, salary: 1000, mult: [.1, .5, 1.5, 4, 6.5, 10] }],
  ['C pure cash ladder 3.5%->133% start', { start: 3500, salary: 1000 }],
  ['D hybrid cash x price/2600', { start: 3500, salary: 1000, divisor: 2600 }],
  ['E hybrid cash x price/3200', { start: 3500, salary: 1000, divisor: 3200 }],
  ['E hybrid at 4000 start / 700 salary', { start: 4000, salary: 700, divisor: 3200 }],
  ['E hybrid at 3500 start / 1500 salary (Jeremy variant)', { start: 3500, salary: 1500, divisor: 3200 }],
];
for (const [label, v] of candidates) {
  console.log(label);
  setEconomy(v);
  const petra = Maps.get('world-wonders').tiles[2];
  const wall = Maps.get('world-wonders').tiles[11];
  console.log('  Petra rents ' + petra.rents.join('/') + ' | Great Wall ' + wall.rents.join('/'));
  sim(GAMES);
}
