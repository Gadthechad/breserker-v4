'use strict';
// Rule checks and a randomised soak test. Run with: npm test

const C = require('../lib/core');
const P = require('../lib/play');
const A = require('../lib/actions');
const Maps = require('../lib/maps');

let failures = 0;
function check(name, cond, detail) {
  if (cond) { console.log('  ok   ' + name); }
  else { failures++; console.log('  FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}

function freshGame(settings, n, mapId) {
  const players = [];
  for (let i = 0; i < (n || 4); i++) {
    players.push({ id: 'p' + i, name: 'P' + i, color: ['#f00', '#0f0', '#00f', '#ff0'][i] });
  }
  return C.createGame(players, settings || {}, mapId);
}

function playRandom(game, steps) {
  let acted = 0;
  for (let i = 0; i < steps; i++) {
    if (game.phase === 'over') break;
    const cur = C.currentPlayer(game);
    let r;
    if (game.phase === 'auction') {
      const a = game.auction;
      const bidder = a.active.find(id => id !== a.highBidder) || a.active[0];
      const bp = C.getPlayer(game, bidder);
      if (Math.random() < 0.6 && bp.money > a.high + 10) r = A.applyAction(game, bp.id, 'bid', { amount: a.high + 10 + Math.floor(Math.random() * 100) });
      else r = A.applyAction(game, bp.id, 'pass', {});
      if (!r.ok) { r = A.applyAction(game, bp.id, 'pass', {}); }
    } else if (game.phase === 'debt') {
      const p = C.getPlayer(game, game.debt.playerId);
      const mine = C.ownedTiles(game, p.id).filter(t => t.houses === 0 && !t.mortgaged);
      const built = C.ownedTiles(game, p.id).filter(t => t.houses > 0);
      if (built.length) r = A.applyAction(game, p.id, 'sellHouse', { tile: built[0].i });
      else if (mine.length) r = A.applyAction(game, p.id, 'mortgage', { tile: mine[0].i });
      else r = A.applyAction(game, p.id, 'bankrupt', {});
    } else if (game.phase === 'buy') {
      const p = C.getPlayer(game, game.pendingBuy.playerId);
      r = Math.random() < 0.7 ? A.applyAction(game, p.id, 'buy', {}) : A.applyAction(game, p.id, 'decline', {});
      if (!r.ok) r = A.applyAction(game, p.id, 'decline', {});
    } else if (game.phase === 'jail') {
      r = Math.random() < 0.5 && cur.money > 200 ? A.applyAction(game, cur.id, 'payJail', {}) : A.applyAction(game, cur.id, 'roll', {});
    } else if (game.phase === 'roll') {
      r = A.applyAction(game, cur.id, 'roll', {});
    } else if (game.phase === 'end') {
      const props = C.ownedTiles(game, cur.id);
      if (props.length && Math.random() < 0.35) {
        const t = props[Math.floor(Math.random() * props.length)];
        const act = ['build', 'sellHouse', 'mortgage', 'unmortgage'][Math.floor(Math.random() * 4)];
        A.applyAction(game, cur.id, act, { tile: t.i });
      }
      r = A.applyAction(game, cur.id, 'endTurn', {});
    } else {
      r = { ok: true };
    }
    if (r && r.ok === false && game.phase !== 'over') {
      if (game.phase === 'end') A.applyAction(game, cur.id, 'endTurn', {});
      else if (game.phase === 'buy') A.applyAction(game, cur.id, 'decline', {});
      else if (game.phase === 'roll') A.applyAction(game, cur.id, 'roll', {});
      else if (game.phase === 'jail') A.applyAction(game, cur.id, 'roll', {});
    }
    A.tick(game);
    acted++;
  }
  return acted;
}

console.log('Board data (world)');
{
  const map = Maps.get('world');
  const s = map.stats;
  check('40 spaces', map.tiles.length === 40);
  check('28 buyable spaces', s.properties === 28, JSON.stringify(s));
  check('22 cities', s.cities === 22);
  check('4 airports', s.airports === 4);
  check('2 utilities', s.utilities === 2);
  check('3 Treasure', s.treasure === 3);
  check('3 Surprise', s.surprise === 3);
  check('2 taxes', s.taxes === 2);
  check('8 country groups', s.groups === 8);
  const sizes = Object.values(map.groups).map(g => g.size).sort();
  check('six groups of three and two of two',
    JSON.stringify(sizes) === JSON.stringify([2, 2, 3, 3, 3, 3, 3, 3]), JSON.stringify(sizes));

  const names = map.tiles.map(t => t.name);
  check('space 0 is Start', map.tiles[0].type === 'go');
  check('Salvador then Treasure then Rio', names[1] === 'Salvador' && names[2] === 'Treasure' && names[3] === 'Rio');
  check('Earnings Tax at 4', map.tiles[4].type === 'tax' && map.tiles[4].percent === 10);
  check('TLV Airport at 5', names[5] === 'TLV Airport');
  check('Israel block Tel Aviv / Haifa / Jerusalem', names[6] === 'Tel Aviv' && names[7] === 'Haifa' && names[9] === 'Jerusalem');
  check('prison corner at 10', map.tiles[10].type === 'jail');
  check('Venice / Power Company / Milan', names[11] === 'Venice' && names[12] === 'Power Company' && names[13] === 'Milan');
  check('MUC Airport at 15', names[15] === 'MUC Airport');
  check('Frankfurt / Munich / Berlin', names[16] === 'Frankfurt' && names[18] === 'Munich' && names[19] === 'Berlin');
  check('vacation corner at 20', map.tiles[20].type === 'vacation');
  check('Shenzhen / Beijing / Shanghai', names[21] === 'Shenzhen' && names[23] === 'Beijing' && names[24] === 'Shanghai');
  check('Lyon / Water Company / Toulouse / Paris', names[26] === 'Lyon' && names[27] === 'Water Company' && names[28] === 'Toulouse' && names[29] === 'Paris');
  check('go to prison corner at 30', map.tiles[30].type === 'gotojail');
  check('Liverpool / Manchester / London', names[31] === 'Liverpool' && names[32] === 'Manchester' && names[34] === 'London');
  check('JFK Airport at 35', names[35] === 'JFK Airport');
  check('San Francisco / Premium Tax / New York', names[37] === 'San Francisco' && names[38] === 'Premium Tax' && names[39] === 'New York');

  // The full rent table, from the community sheet that matches every card the
  // user photographed. A wrong rent is the first thing players notice.
  const RENTS = {
    Salvador: [2, 10, 30, 90, 150, 240], Rio: [4, 20, 60, 190, 330, 460],
    'Tel Aviv': [6, 30, 90, 260, 380, 540], Haifa: [6, 30, 90, 280, 400, 560],
    Jerusalem: [8, 40, 110, 300, 460, 610], Venice: [10, 50, 140, 440, 600, 740],
    Milan: [10, 50, 160, 460, 630, 760], Rome: [12, 60, 180, 500, 700, 900],
    Frankfurt: [14, 70, 190, 540, 760, 950], Munich: [15, 70, 210, 560, 760, 960],
    Berlin: [15, 80, 220, 600, 780, 1000], Shenzhen: [18, 90, 240, 680, 850, 1000],
    Beijing: [20, 90, 260, 710, 900, 1100], Shanghai: [20, 100, 290, 740, 920, 1100],
    Lyon: [20, 100, 320, 800, 950, 1100], Toulouse: [20, 120, 350, 825, 1000, 1150],
    Paris: [25, 120, 350, 850, 1000, 1200], Liverpool: [25, 120, 380, 850, 1050, 1250],
    Manchester: [26, 140, 400, 950, 1150, 1300], London: [30, 140, 440, 1000, 1200, 1400],
    'San Francisco': [35, 180, 550, 1150, 1350, 1525], 'New York': [50, 200, 600, 1400, 1700, 2000]
  };
  const bad = Object.keys(RENTS).filter(n => {
    const t = map.tiles.find(x => x.name === n);
    return !t || String(t.rents) !== String(RENTS[n]);
  });
  check('every rent ladder matches the real board', bad.length === 0, bad.join(', '));

  const price = name => map.tiles.find(t => t.name === name).price;
  check('prices match the real board',
    price('Salvador') === 60 && price('Rio') === 60 && price('Tel Aviv') === 110 && price('Haifa') === 110 &&
    price('Jerusalem') === 120 && price('Venice') === 130 && price('Milan') === 140 && price('Rome') === 160 &&
    price('Frankfurt') === 180 && price('Munich') === 190 && price('Berlin') === 200 && price('Shenzhen') === 210 &&
    price('Beijing') === 220 && price('Shanghai') === 240 && price('Lyon') === 260 && price('Toulouse') === 270 &&
    price('Paris') === 280 && price('Liverpool') === 290 && price('Manchester') === 300 && price('London') === 320 &&
    price('San Francisco') === 360 && price('New York') === 400,
    [price('Salvador'), price('New York'), price('Munich')].join(','));

  const munich = map.tiles.find(t => t.name === 'Munich');
  check('Munich card matches the real ladder 15/70/210/560/760/960',
    JSON.stringify(munich.rents) === JSON.stringify([15, 70, 210, 560, 760, 960]), JSON.stringify(munich.rents));
  check('Munich house costs 100', munich.houseCost === 100);

  // Real cards sent by the user, exact ladders.
  const CARD = {
    Haifa: [6, 30, 90, 280, 400, 560],
    Jerusalem: [8, 40, 110, 300, 460, 610],
    Frankfurt: [14, 70, 190, 540, 760, 950],
    Lyon: [20, 100, 320, 800, 950, 1100],
    Paris: [25, 120, 350, 850, 1000, 1200],
    London: [30, 140, 440, 1000, 1200, 1400],
    'San Francisco': [35, 180, 550, 1150, 1350, 1525],
    'New York': [50, 200, 600, 1400, 1700, 2000]
  };
  for (const [name, rents] of Object.entries(CARD)) {
    const t = map.tiles.find(x => x.name === name);
    check(name + ' card ladder is exact', JSON.stringify(t.rents) === JSON.stringify(rents), JSON.stringify(t.rents));
  }

  // House cost: two groups per tier, 50 / 100 / 150 / 200.
  const houseOf = g => map.groups[g].houseCost;
  check('house costs sit on the real tiers',
    houseOf('br') === 50 && houseOf('il') === 50 && houseOf('it') === 100 && houseOf('de') === 100 &&
    houseOf('cn') === 150 && houseOf('fr') === 150 && houseOf('gb') === 200 && houseOf('us') === 200,
    ['br', 'il', 'it', 'de', 'cn', 'fr', 'gb', 'us'].map(houseOf).join(','));

  const us = map.groups.us, br = map.groups.br;
  check('US group is the priciest to build on', us.houseCost > br.houseCost);
  const ny = map.tiles.find(t => t.name === 'New York');
  const salvador = map.tiles.find(t => t.name === 'Salvador');
  const nyPer = ny.rents[0] / ny.price, brPer = salvador.rents[0] / salvador.price;
  check('rent per dollar differs by country', nyPer > brPer, nyPer + ' vs ' + brPer);
}

console.log('Cards');
{
  const map = Maps.get('world');
  const texts = map.cards.treasure.concat(map.cards.surprise).map(c => c.text);
  check('deck carries the reconstructed Start card', texts.some(t => t === 'Advance to Start. Collect $500.'));
  check('card text says Go to Prison', texts.some(t => t === 'Go to Prison.'));
  check('deck has the Pardon card', map.cards.treasure.some(c => c.effect.kind === 'jailCard'));
  check('no Monopoly leftovers', !texts.some(t => /Mayfair|Pall Mall|Community Chest|GO\b/.test(t)));
  let bad = 0;
  for (const deck of ['treasure', 'surprise']) {
    for (const c of map.cards[deck]) {
      if (c.effect.kind === 'move' && !map.tiles[c.effect.tile]) bad++;
    }
  }
  check('every move card points at a real space', bad === 0);

  // "Advance to Start" from tile 7 is a 33-tile path. The engine walks the
  // real path (that is the rule), but the move is flagged so the client flies
  // the token there instead of strolling round the board.
  const g2 = freshGame({});
  const p2 = g2.players[0];
  p2.pos = 7;
  g2.turn = 0;
  P.drawCard(g2, p2, 'surprise');           // the deck starts with the Start card
  check('Start card lands the player on Start', p2.pos === 0, 'pos=' + p2.pos);
  check('Start card move is flagged as a jump', g2.lastMove.jump === true, 'jump=' + g2.lastMove.jump);
  check('the jump still carries the real path', g2.lastMove.path.length === 33, 'path=' + g2.lastMove.path.length);
  check('Start card pays the salary', p2.money > 1500, 'money=' + p2.money);

  // a dice move is a walk, not a jump
  const g3 = freshGame({});
  const p3 = g3.players[0];
  g3.turn = 0;
  g3.phase = 'roll';
  const rr = Math.random;
  Math.random = () => 0.2;                  // 2 + 2
  A.applyAction(g3, p3.id, 'roll', {});
  Math.random = rr;
  check('a dice move is not a jump', g3.lastMove && g3.lastMove.jump !== true, JSON.stringify(g3.lastMove && g3.lastMove.jump));
}

console.log('Rent and sets');
{
  const g = freshGame({ startingCash: 2500, doubleRentFullSet: false });
  const a = g.players[0], b = g.players[1];
  g.tiles[1].owner = a.id;   // Salvador
  g.tiles[3].owner = a.id;   // Rio
  check('Brazil set detected', C.ownsFullSet(g, a.id, 'br'));
  check('Israel set not held', !C.ownsFullSet(g, a.id, 'il'));
  const base = P.rentFor(g, g.tiles[3], 7);
  check('base rent uses the city ladder', base.amount === g.tiles[3].rents[0], JSON.stringify(base));
  g.settings.doubleRentFullSet = true;
  const doubled = P.rentFor(g, g.tiles[3], 7);
  check('full country doubles rent before houses', doubled.amount === g.tiles[3].rents[0] * 2, JSON.stringify(doubled));
  g.tiles[3].houses = 3;
  check('houses use the city ladder', P.rentFor(g, g.tiles[3], 7).amount === g.tiles[3].rents[3]);
  g.tiles[3].mortgaged = true;
  check('no rent when mortgaged', P.rentFor(g, g.tiles[3], 7).amount === 0);
  g.tiles[3].mortgaged = false;
  a.jail = true;
  check('no rent while owner in prison', P.rentFor(g, g.tiles[3], 7).amount === 0);
  a.jail = false;

  g.tiles[5].owner = b.id;   // TLV Airport
  check('airport rent 1 owned', P.rentFor(g, g.tiles[5], 7).amount === 25);
  g.tiles[15].owner = b.id;
  check('airport rent 2 owned', P.rentFor(g, g.tiles[5], 7).amount === 50);
  g.tiles[12].owner = b.id;  // Power Company
  check('utility rent 1 owned', P.rentFor(g, g.tiles[12], 8).amount === 32);
  g.tiles[27].owner = b.id;
  check('utility rent 2 owned', P.rentFor(g, g.tiles[12], 8).amount === 80);
}

console.log('Build rules');
{
  const g = freshGame({ startingCash: 2500, evenBuild: true });
  const a = g.players[0];
  g.tiles[1].owner = a.id;
  const r1 = A.applyAction(g, a.id, 'build', { tile: 1 });
  check('cannot build without the whole country', r1.ok === false, r1.error);
  g.tiles[3].owner = a.id;
  const before = a.money;
  const r2 = A.applyAction(g, a.id, 'build', { tile: 1 });
  check('build on the full set', r2.ok === true, r2.error);
  check('house cost comes from the country', a.money === before - g.tiles[1].houseCost);
  const r3 = A.applyAction(g, a.id, 'build', { tile: 1 });
  check('even build blocks a second house on the same tile', r3.ok === false, r3.error);
  const r4 = A.applyAction(g, a.id, 'build', { tile: 3 });
  check('even build allows the partner city', r4.ok === true, r4.error);
  const israel = A.applyAction(g, a.id, 'build', { tile: 6 });
  check('cannot build in a country you do not hold', israel.ok === false, israel.error);
}

console.log('Doubles');
{
  const g = freshGame({ startingCash: 2500 }, 2);
  const a = g.players[0];
  g.tiles.forEach(t => { if (t.price) t.owner = a.id; });
  a.pos = 8;
  g.phase = 'roll';
  const realRandom = Math.random;
  Math.random = () => 0;                     // always 1 + 1
  A.applyAction(g, a.id, 'roll', {});
  check('doubles roll again', g.phase === 'roll' && g.doublesThisTurn === 1, g.phase + '/' + g.doublesThisTurn);
  A.applyAction(g, a.id, 'roll', {});
  check('second doubles still going', g.phase === 'roll' && g.doublesThisTurn === 2, g.phase + '/' + g.doublesThisTurn);
  A.applyAction(g, a.id, 'roll', {});
  Math.random = realRandom;
  check('three doubles sends you to prison', a.jail === true && a.pos === 10, 'jail=' + a.jail + ' pos=' + a.pos);
  check('three doubles ends the turn', g.phase === 'end', g.phase);
}

console.log('Trade checks');
{
  const g = freshGame({ startingCash: 2500 });
  const a = g.players[0], b = g.players[1];
  // trading is any-time since v6; TR still hands the turn to the actor so
  // these checks also cover the on-your-own-turn path
  const TR = (pid, type, payload) => { g.turn = g.order.indexOf(pid); return A.applyAction(g, pid, type, payload); };
  g.tiles[1].owner = a.id;
  g.tiles[6].owner = b.id;
  const off = TR(a.id, 'tradeOffer', { toId: b.id, giveProps: [1], wantProps: [6], giveCash: 100, wantCash: 0 });
  check('offer created', off.ok === true, off.error);
  const tid = off.tradeId;
  const bad = TR(a.id, 'tradeRespond', { tradeId: tid, action: 'accept' });
  check('proposer cannot accept their own offer', bad.ok === false, bad.error);
  const moneyA = a.money, moneyB = b.money;
  const acc = TR(b.id, 'tradeRespond', { tradeId: tid, action: 'accept' });
  check('counterparty accepts', acc.ok === true, acc.error);
  check('property swapped to B', g.tiles[1].owner === b.id);
  check('property swapped to A', g.tiles[6].owner === a.id);
  check('cash moved', a.money === moneyA - 100 && b.money === moneyB + 100);
  const again = TR(b.id, 'tradeRespond', { tradeId: tid, action: 'accept' });
  check('cannot accept twice', again.ok === false);

  const o2 = TR(b.id, 'tradeOffer', { toId: a.id, giveProps: [1], wantProps: [6], giveCash: 0, wantCash: 50 });
  check('second offer created', o2.ok === true, o2.error);
  const c2 = TR(a.id, 'tradeCounter', { tradeId: o2.tradeId, giveProps: [6], wantProps: [1], giveCash: 0, wantCash: 200 });
  check('counter created', c2.ok === true, c2.error);
  const orig = g.trades.find(t => t.id === o2.tradeId);
  check('original marked countered', orig.status === 'countered');
  const acc2 = TR(b.id, 'tradeRespond', { tradeId: c2.tradeId, action: 'accept' });
  check('counter accepted', acc2.ok === true, acc2.error);
  check('counter swapped back', g.tiles[1].owner === a.id && g.tiles[6].owner === b.id);
  const empty = TR(a.id, 'tradeOffer', { toId: b.id, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0 });
  check('empty offer rejected', empty.ok === false, empty.error);
  const notOwned = TR(a.id, 'tradeOffer', { toId: b.id, giveProps: [6], wantProps: [], giveCash: 0, wantCash: 0 });
  check('cannot offer a property you do not own', notOwned.ok === false, notOwned.error);
  const self = TR(a.id, 'tradeOffer', { toId: a.id, giveProps: [1], wantProps: [], giveCash: 0, wantCash: 0 });
  check('cannot trade with yourself', self.ok === false, self.error);

  // Pardon cards travel with a trade
  a.getOutCards = 2;
  b.getOutCards = 0;
  const tooMany = TR(a.id, 'tradeOffer', { toId: b.id, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 3 });
  check('cannot offer more Pardon cards than you hold', tooMany.ok === false, tooMany.error);
  const cardOnly = TR(a.id, 'tradeOffer', { toId: b.id, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 1 });
  check('a Pardon card alone is a real offer', cardOnly.ok === true, cardOnly.error);
  const cardAcc = TR(b.id, 'tradeRespond', { tradeId: cardOnly.tradeId, action: 'accept' });
  check('Pardon card trade accepted', cardAcc.ok === true, cardAcc.error);
  check('Pardon card moved to B', a.getOutCards === 1 && b.getOutCards === 1, a.getOutCards + '/' + b.getOutCards);
  const cardBack = TR(b.id, 'tradeOffer', { toId: a.id, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 1 });
  const cardCounter = TR(a.id, 'tradeCounter', { tradeId: cardBack.tradeId, giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 1 });
  check('a counter can carry the Pardon card back', cardCounter.ok === true, cardCounter.error);
  TR(b.id, 'tradeRespond', { tradeId: cardCounter.tradeId, action: 'accept' });
  // the counter was A giving a card, so the card leaves A and lands with B
  check('a countered card follows the give side', a.getOutCards === 0 && b.getOutCards === 2, a.getOutCards + '/' + b.getOutCards);
}

console.log('Prison and debt');
{
  const g = freshGame({ startingCash: 500 });
  const a = g.players[0];
  P.sendToJail(g, a, 'test');
  g.phase = 'jail';
  const r = A.applyAction(g, a.id, 'payJail', {});
  check('pay the prison fine', r.ok === true && a.jail === false, r.error);
  check('fine left the player', a.money === 450);
  g.tiles[1].owner = g.players[1].id;
  g.players[1].jail = true;
  g.settings.noRentInPrison = true;
  check('prison toggle honoured', P.rentFor(g, g.tiles[1], 5).amount === 0);
}

console.log('Bankruptcy ends the game');
{
  const g = freshGame({ startingCash: 100 }, 2);
  const [a, b] = g.players;
  g.tiles[1].owner = b.id;
  g.tiles[3].owner = b.id;
  g.tiles[3].houses = 5;
  a.money = 10;
  a.pos = 3;
  g.phase = 'roll';
  g.order = [a.id, b.id];
  g.turn = 0;
  P.moveTo(g, a, 3);
  P.landOn(g, a, 5, 0);
  check('debt opened', !!g.debt || a.bankrupt, JSON.stringify(g.debt));
  const r = A.applyAction(g, a.id, 'bankrupt', {});
  check('bankrupt accepted', r.ok === true, r.error);
  check('game has a winner', g.winner === b.id, 'winner=' + g.winner + ' phase=' + g.phase);
}

console.log('Middle East map swaps in');
{
  const g = freshGame({ startingCash: 2000 }, 3, 'middle-east');
  check('middle east board loaded', g.mapId === 'middle-east' && g.mapName === 'Middle East');
  check('40 spaces on the middle east board', g.tiles.length === 40);
  const names = g.tiles.map(t => t.name);
  check('Cairo and Dubai are on the board', names.indexOf('Cairo') !== -1 && names.indexOf('Dubai') !== -1);
  check('no world cities leaked in', names.indexOf('New York') === -1);
  const cairo = g.tiles.find(t => t.name === 'Cairo');
  check('Cairo has its own rents', cairo && cairo.rents.length === 6 && cairo.rents[5] > 100, JSON.stringify(cairo && cairo.rents));
  const istanbul = g.tiles.find(t => t.name === 'Istanbul');
  check('Cairo is the most expensive city (Egypt crowns the board)', cairo && istanbul && cairo.price > istanbul.price && cairo.price === Math.max.apply(null, g.tiles.map(t => t.price || 0)), JSON.stringify({ cairo: cairo.price, istanbul: istanbul && istanbul.price }));
  const group = Object.keys(g.groups).find(k => g.tiles.filter(t => t.group === k).length === 2);
  const pair = g.tiles.filter(t => t.group === group).map(t => t.i);
  pair.forEach(i => { g.tiles[i].owner = g.players[0].id; });
  check('short group completes the set', C.ownsFullSet(g, g.players[0].id, group));
  const before = g.players[0].money;
  const built = A.applyAction(g, g.players[0].id, 'build', { tile: pair[0] });
  check('can build on the middle east board', built.ok === true, built.error);
  check('middle east house cost charged', g.players[0].money === before - g.tiles[pair[0]].houseCost);
}

console.log('Soak test: random full games on both boards');
for (let n = 0; n < 8; n++) {
  const mapId = n < 5 ? 'world' : 'middle-east';
  const g = freshGame({
    startingCash: [1500, 2500, 5000][n % 3],
    auction: n % 2 === 0,
    evenBuild: n % 3 === 0,
    doubleRentFullSet: n % 4 !== 1,
    vacationCash: true,
    turnTimer: 0
  }, 2 + (n % 3), mapId);
  let steps = 0;
  try {
    steps = playRandom(g, 4000);
  } catch (e) {
    failures++;
    console.log('  FAIL crash in game ' + n + ': ' + e.message + '\n' + e.stack.split('\n').slice(0, 4).join('\n'));
    continue;
  }
  const alive = C.alive(g).length;
  const total = g.players.reduce((s, p) => s + p.money, 0);
  console.log('  game ' + n + ' (' + mapId + '): phase=' + g.phase + ' steps=' + steps + ' alive=' + alive +
    ' winner=' + (g.winner || '-') + ' log=' + g.log.length + ' money=' + total);
  if (!Number.isFinite(total)) { failures++; console.log('  FAIL money went NaN'); }
  if (g.players.some(p => p.money < 0)) { failures++; console.log('  FAIL negative money'); }
}

console.log('Client state contract');
{
  const g = freshGame({}, 3);
  const v = A.viewState(g);
  check('view state names the board', v.map && v.map.id === 'world' && v.map.name === 'World');
  check('tiles carry type and rents', v.tiles[1].type === 'property' && v.tiles[1].rents.length === 6);
  check('groups carry colour, flag and size', !!v.groups.br.color && v.groups.br.flag === 'br' && v.groups.br.size === 2);
  check('no short labels left', v.tiles[1].short === undefined);
}

console.log(failures === 0 ? '\nAll checks passed.' : '\n' + failures + ' check(s) failed.');
process.exit(failures === 0 ? 0 : 1);
