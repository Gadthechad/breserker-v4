'use strict';
// Deep World Wonders simulation: how games end, mortgage churn, and
// whether houses/hotels ever get built. Bot-vs-bot through the real
// engine, 4 players.
//
//   node test/wonders-sim-deep.js [games]
//
// Limitation: shipped bots never initiate trades, and their trade
// judge values every wonder as a set-completing tile (worth 1.9x
// price, sell only above ~2.4x), so bot tables almost never trade
// wonders. The "trading" variant adds a human-like heuristic: a
// player holding 2+ wonders offers 1.3x price in cash for another
// wonder when they can keep an $800 reserve, and sellers accept at
// >=1.2x price. That is a model of friends haggling, not shipped AI.

const Maps = require('../lib/maps');
const C = require('../lib/core');
const A = require('../lib/actions');
const B = require('../lib/bots');

const GAMES = Number(process.argv[2]) || 1000;
const CAP = 800;

function setEconomy(v) {
  const m = Maps.get('world-wonders');
  m.startingCash = v.start; m.goSalary = v.salary;
  m.goLanding = Math.round(v.salary * 1.5); m.jailFine = 500;
  m.tiles.forEach(t => {
    if (t.type === 'property') {
      t.houseCost = Math.round(t.price * v.houseFrac);
      t.rents = v.mult.map(x => Math.round(t.price * x));
    }
  });
}

function sim(games, trading, cautiousReserve) {
  const lens = [], bankr = [];
  let seven = 0, chain = 0, timeout = 0;
  let mortgages = 0, redemptions = 0, gamesWithMortgage = 0;
  let housesBuilt = 0, hotelsBuilt = 0, gamesWithHouse = 0, gamesBeyond2 = 0;
  const maxHousesDist = [0, 0, 0, 0, 0, 0]; // games by max houses on one wonder
  let tradesDone = 0, gamesWithTrade = 0;

  for (let gi = 0; gi < games; gi++) {
    const players = Array.from({ length: 4 }, (_, i) =>
      ({ id: 'p' + i, name: 'P' + i, color: '#f00' }));
    const g = C.createGame(players,
      { auction: false, mortgage: true, vacationCash: true, doubleRentFullSet: true, evenBuild: false },
      'world-wonders');
    let turns = 0, firstBankr = null, guard = 0, lastTradeTurn = -99;
    let prevMort = new Set(), prevHouses = g.tiles.map(() => 0);
    let gameMort = 0, gameHouses = 0, gameTrades = 0, maxHouses = 0;

    const observe = () => {
      const mort = new Set(g.tiles.filter(t => t.mortgaged).map(t => t.i));
      mort.forEach(i => { if (!prevMort.has(i)) { mortgages++; gameMort++; } });
      prevMort.forEach(i => {
        if (!mort.has(i) && g.tiles[i].owner) { redemptions++; }
      });
      prevMort = mort;
      g.tiles.forEach((t, i) => {
        if (t.houses > prevHouses[i]) {
          const built = t.houses - prevHouses[i];
          housesBuilt += built; gameHouses += built;
          if (t.houses === 5) hotelsBuilt++;
        }
        if (t.houses > maxHouses) maxHouses = t.houses;
        prevHouses[i] = t.houses;
      });
    };

    while (!g.winner && turns < CAP && guard++ < 40000) {
      // trading heuristic: consolidation offers, once per few turns
      if (trading && turns - lastTradeTurn >= 2 && !g.pendingBuy && g.phase !== 'auction' && g.phase !== 'debt') {
        const counts = g.players.map(p => g.tiles.filter(t => t.owner === p.id).length);
        const buyerIdx = counts.indexOf(Math.max(...counts));
        const buyer = g.players[buyerIdx];
        if (!buyer.bankrupt && counts[buyerIdx] >= 2 && counts[buyerIdx] < 7) {
          const target = g.tiles.find(t => t.type === 'property' && t.owner && t.owner !== buyer.id && !t.houses);
          if (target) {
            const offer = Math.round(target.price * 1.3);
            if (buyer.money > offer + 800) {
              const r = A.applyAction(g, buyer.id, 'tradeOffer',
                { toId: target.owner, giveProps: [], wantProps: [target.i], giveCash: offer, wantCash: 0 });
              if (r.ok) {
                lastTradeTurn = turns;
                const seller = C.getPlayer(g, target.owner);
                const accept = offer >= target.price * 1.2 && seller.money < 2500;
                const rr = A.applyAction(g, target.owner, 'tradeRespond',
                  { tradeId: r.tradeId, action: accept ? 'accept' : 'decline' });
                if (rr.ok && accept) { tradesDone++; gameTrades++; }
                observe();
                continue;
              }
            }
          }
        }
      }
      let acted = false;
      for (const p of g.players) {
        if (p.bankrupt) continue;
        let act = B.nextAction(g, p.id);
        if (act && cautiousReserve && act.action === 'build') {
          const t = g.tiles[act.payload.tile];
          if (p.money - t.houseCost < cautiousReserve) act = { action: 'endTurn', payload: {} };
        }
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
      observe();
    }
    if (firstBankr !== null) bankr.push(firstBankr);
    if (gameMort > 0) gamesWithMortgage++;
    if (gameHouses > 0) gamesWithHouse++;
    if (maxHouses > 2) gamesBeyond2++;
    if (gameTrades > 0) gamesWithTrade++;
    maxHousesDist[Math.min(5, maxHouses)]++;
    if (g.winner) {
      lens.push(turns);
      const w = C.getPlayer(g, g.winner);
      if (g.tiles.filter(t => t.owner === w.id).length === 7) seven++;
      else chain++;
    } else timeout++;
  }
  const q = (a, f) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : null;
  const pct = (a, b) => (a / b * 100).toFixed(1) + '%';
  console.log('  endings: seven-wonder ' + pct(seven, games) +
    ' | bankruptcy chain ' + pct(chain, games) + ' | timeout/stall ' + pct(timeout, games));
  console.log('  median first bankruptcy turn ' + q(bankr, .5) +
    ' | median end turn ' + q(lens, .5) + ' (p10 ' + q(lens, .1) + ', p90 ' + q(lens, .9) + ')');
  console.log('  mortgages/game ' + (mortgages / games).toFixed(2) +
    ' (in ' + pct(gamesWithMortgage, games) + ' of games)' +
    ' | redemption rate ' + (mortgages ? pct(redemptions, mortgages) : 'n/a'));
  console.log('  houses built/game ' + (housesBuilt / games).toFixed(2) +
    ' | hotels/game ' + (hotelsBuilt / games).toFixed(2) +
    ' | games with any house ' + pct(gamesWithHouse, games) +
    ' | games past 2 houses on a wonder ' + pct(gamesBeyond2, games));
  console.log('  max houses on one wonder, % of games: ' +
    maxHousesDist.map((n, i) => i + ':' + pct(n, games)).join(' '));
  if (trading) console.log('  trades/game ' + (tradesDone / games).toFixed(2) +
    ' (in ' + pct(gamesWithTrade, games) + ' of games)');
}

const candidates = [
  ['A 3200/800 hot rents, house 1/4', { start: 3200, salary: 800, houseFrac: .25, mult: [.2, 1, 2.5, 6, 10, 15] }],
  ['B shipped 3500/1000 soft rents, house 1/4', { start: 3500, salary: 1000, houseFrac: .25, mult: [.1, .5, 1.5, 4, 6.5, 10] }],
  ['C 4000/700 hottest rents, house 1/4', { start: 4000, salary: 700, houseFrac: .25, mult: [.25, 1.2, 3, 7, 12, 18] }],
  ['B + cheap houses 1/8 price', { start: 3500, salary: 1000, houseFrac: .125, mult: [.1, .5, 1.5, 4, 6.5, 10] }],
  ['B + houses 1/10 price', { start: 3500, salary: 1000, houseFrac: .10, mult: [.1, .5, 1.5, 4, 6.5, 10] }],
];
for (const [label, v] of candidates) {
  console.log(label + ' (bots, no trade initiation)');
  setEconomy(v);
  sim(GAMES, false);
}
console.log('B shipped + trading heuristic (human-like haggling model)');
setEconomy(candidates[1][1]);
sim(GAMES, true);
console.log('B shipped, cautious builders (keep $875 reserve; shipped bots keep $350)');
setEconomy(candidates[1][1]);
sim(GAMES, false, 875);
console.log('B shipped + trading + cautious builders');
setEconomy(candidates[1][1]);
sim(GAMES, true, 875);
console.log('A + trading heuristic');
setEconomy(candidates[0][1]);
sim(GAMES, true);
