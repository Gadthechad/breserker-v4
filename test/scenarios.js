'use strict';
// Scenario tests for the flows a UI playthrough cannot reliably reach:
// auctions, mortgages, even-build, debt, bankruptcy/win, trades, jail, cards.
const C = require('../lib/core');
const A = require('../lib/actions');
const P = require('../lib/play');
const Maps = require('../lib/maps');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}

function mkGame(opts) {
  opts = opts || {};
  const players = (opts.players || ['a', 'b', 'c']).map(id => ({ id, name: id.toUpperCase(), color: '#fff' }));
  const g = C.createGame(players, Object.assign({ startingCash: 1500, auction: false, mortgage: true }, opts.settings || {}), opts.map || 'world');
  return g;
}

// deterministic dice: values are 0..1 fractions
function dice(seq) {
  let i = 0;
  const real = Math.random;
  Math.random = () => (i < seq.length ? seq[i++] : 0);
  return () => { Math.random = real; };
}

// Puts the player just behind the target tile and rolls 5 (2+3) onto it.
// Passing Start is handled by the engine, so callers compare money deltas.
function rollTo(game, playerId, tileIdx) {
  const p = C.getPlayer(game, playerId);
  const total = 5;
  p.pos = ((tileIdx - total) % 40 + 40) % 40;
  const restore = dice([1 / 6 + 0.01, 2 / 6 + 0.01]);
  const r = A.applyAction(game, playerId, 'roll', {});
  restore();
  return r;
}
function money(game, id) { return C.getPlayer(game, id).money; }

console.log('\nAuction');
{
  const g = mkGame({ settings: { auction: true } });
  g.phase = 'roll';
  rollTo(g, 'a', 1);            // Salvador, unowned
  ok('landing on an unowned tile offers a buy', g.phase === 'buy', g.phase);
  const r = A.applyAction(g, 'a', 'decline', {});
  ok('decline starts the auction', r.ok && g.phase === 'auction', r);
  ok('everyone is bidding', g.auction.active.length === 3);
  const bid = A.applyAction(g, 'b', 'bid', { amount: 40 });
  ok('bid accepted', bid.ok && g.auction.high === 40, bid);
  const low = A.applyAction(g, 'c', 'bid', { amount: 30 });
  ok('lower bid refused', !low.ok, low);
  A.applyAction(g, 'c', 'pass', {});
  A.applyAction(g, 'a', 'pass', {});
  ok('auction finalises when one bidder is left', g.tiles[1].owner === 'b', g.tiles[1].owner);
  ok('winner paid the bid', C.getPlayer(g, 'b').money === 1460, C.getPlayer(g, 'b').money);
  ok('turn returns to end phase', g.phase === 'end', g.phase);
}
{
  const g = mkGame({ settings: { auction: true } });
  rollTo(g, 'a', 1);
  A.applyAction(g, 'a', 'decline', {});
  A.applyAction(g, 'a', 'pass', {});
  A.applyAction(g, 'b', 'pass', {});
  A.applyAction(g, 'c', 'pass', {});
  ok('auction with no bids leaves it with the bank', g.tiles[1].owner === null && g.phase === 'end', g.phase);
}

console.log('\nBuying and rent');
{
  const g = mkGame();
  rollTo(g, 'a', 1);
  const r = A.applyAction(g, 'a', 'buy', {});
  ok('buy works', r.ok && g.tiles[1].owner === 'a', r);
  ok('cash went down by the price', C.getPlayer(g, 'a').money === 1640, C.getPlayer(g, 'a').money);
  A.applyAction(g, 'a', 'endTurn', {});
  rollTo(g, 'b', 1);
  ok('rent charged on another player', C.getPlayer(g, 'b').money === 1700 - g.tiles[1].rents[0], C.getPlayer(g, 'b').money);
  ok('owner received rent', C.getPlayer(g, 'a').money === 1640 + g.tiles[1].rents[0], C.getPlayer(g, 'a').money);
}
{
  const g = mkGame();
  g.tiles[1].owner = 'a';
  C.getPlayer(g, 'a').jail = true;
  g.turn = 1;
  rollTo(g, 'b', 1);
  ok('no rent while the owner is in prison', C.getPlayer(g, 'b').money === 1700, C.getPlayer(g, 'b').money);
}

console.log('\nStart salary');
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  p.pos = 38;
  const restore = dice([0.01, 0.01]);
  A.applyAction(g, 'a', 'roll', {});   // 1+1 = 2 steps onto Start
  restore();
  ok('landing exactly on Start pays 300', p.money === 1800, p.money);
}
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  p.pos = 39;
  const restore = dice([0.01, 0.01]);   // 1+1 = 2 -> passes Start onto Salvador
  A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('passing Start pays 200', p.money === 1700, p.money);
}
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  g.decks.treasure.unshift({ id: 'go', text: 'Advance to Start.', effect: { kind: 'move', tile: 0 } });
  g.tiles[17].type = 'treasure';
  rollTo(g, 'a', 17);
  ok('a card that sends you to Start pays 500', p.money === 2000, p.money);
}

console.log('\nBuilding');
{
  const g = mkGame();
  const set = g.tiles.filter(t => t.group === 'br');
  set.forEach(t => { t.owner = 'a'; });
  const p = C.getPlayer(g, 'a');
  const r = A.applyAction(g, 'a', 'build', { tile: set[0].i });
  ok('build on a full set', r.ok && set[0].houses === 1, r);
  g.settings.evenBuild = true;
  const r2 = A.applyAction(g, 'a', 'build', { tile: set[0].i });
  ok('even build blocks a second house on the same tile', !r2.ok, r2);
  const r3 = A.applyAction(g, 'a', 'build', { tile: set[1].i });
  ok('even build allows the other tile', r3.ok && set[1].houses === 1, r3);
  g.settings.evenBuild = false;
  for (let k = 0; k < 4; k++) { set[0].houses = 4; A.applyAction(g, 'a', 'build', { tile: set[0].i }); }
  ok('hotel at five', set[0].houses === 5, set[0].houses);
  const r4 = A.applyAction(g, 'a', 'build', { tile: set[0].i });
  ok('no sixth building', !r4.ok, r4);
  const before = p.money;
  A.applyAction(g, 'a', 'sellHouse', { tile: set[0].i });
  ok('selling a hotel refunds half', p.money > before, p.money - before);
}
{
  const g = mkGame();
  g.tiles[1].owner = 'a';
  const r = A.applyAction(g, 'a', 'build', { tile: 1 });
  ok('cannot build without the full set', !r.ok, r);
}

console.log('\nMortgage');
{
  const g = mkGame();
  g.tiles[1].owner = 'a';
  const p = C.getPlayer(g, 'a');
  const r = A.applyAction(g, 'a', 'mortgage', { tile: 1 });
  ok('mortgage pays half the price', r.ok && p.money === 1530, p.money);
  const r2 = A.applyAction(g, 'a', 'unmortgage', { tile: 1 });
  ok('unmortgage costs 10% on top', r2.ok && p.money === 1497, p.money);
  g.settings.mortgage = false;
  const r3 = A.applyAction(g, 'a', 'mortgage', { tile: 1 });
  ok('mortgage off in settings blocks it', !r3.ok, r3);
}

console.log('\nDebt and bankruptcy');
{
  const g = mkGame({ players: ['a', 'b'] });
  g.tiles[5].owner = 'b';
  const a = C.getPlayer(g, 'a');
  a.money = 5;
  rollTo(g, 'a', 5);
  ok("a short player's balance goes negative", a.money === -20, a.money);
  // the debt screen owns the turn until it is settled: the phase says so, and
  // there is no clock running on a player who has to find cash
  ok('the debt owns the turn', g.phase === 'debt', g.phase);
  ok('no clock runs while a debt is open', g.deadline === null, g.deadline);
  ok('the creditor is paid in full', C.getPlayer(g, 'b').money === 1525, C.getPlayer(g, 'b').money);
  const r = A.applyAction(g, 'a', 'payDebt', {});
  ok('the debt cannot be settled while still in the red', !r.ok, r);
  const r2 = A.applyAction(g, 'a', 'bankrupt', {});
  ok('giving up ends the game', r2.ok && g.phase === 'over' && g.winner === 'b', { phase: g.phase, winner: g.winner });
}
{
  const g = mkGame({ players: ['a', 'b', 'c'] });
  g.tiles[5].owner = 'b';
  const a = C.getPlayer(g, 'a');
  a.money = 5;
  g.tiles[3].owner = 'a';   // something to mortgage
  rollTo(g, 'a', 5);
  ok('the short player is in the red', a.money < 0, a.money);
  A.applyAction(g, 'a', 'mortgage', { tile: 3 });
  ok('mortgaging brings the balance back to zero or above', a.money >= 0, a.money);
  // raising cash clears the red marker the moment the balance is square again
  ok('the red marker clears once the player is square', g.debt === null, g.debt);
  const r = A.applyAction(g, 'a', 'payDebt', {});
  ok('there is nothing left to pay once square', !r.ok, r);
  ok('creditor was paid', C.getPlayer(g, 'b').money === 1525, C.getPlayer(g, 'b').money);
}

console.log('\nJail');
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  g.doublesThisTurn = 2;
  const restore = dice([0, 0]);
  A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('third double sends you to prison', p.jail === true && p.pos === 10, { jail: p.jail, pos: p.pos });
  const fee = p.money;
  g.phase = 'jail'; g.turn = 0;
  const r = A.applyAction(g, 'a', 'payJail', {});
  ok('paying the fine frees you', r.ok && !p.jail && p.money === fee - 50, { r, money: p.money, phase: g.phase });
}
{
  // Confirmed rule: no forced fine. Without doubles you stay in Prison and
  // keep rolling each turn; only bail or a double gets you out.
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  p.jail = true; p.jailTurns = 5; g.phase = 'jail';
  const cash = p.money;
  const restore = dice([0, 0.5]);   // 1 + 4, no doubles
  A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('no doubles keeps you in Prison, no fine taken',
    p.jail === true && p.money === cash, { jail: p.jail, money: p.money, turns: p.jailTurns });
}
{
  // A player who cannot pay the 50 keeps rolling; doubles then release them.
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  p.jail = true; p.money = 10; g.phase = 'jail'; g.turn = 0;
  const pay = A.applyAction(g, 'a', 'payJail', {});
  ok('bail is refused without the cash', !pay.ok, pay);
  const restore = dice([0.5, 0.5]);  // 4 + 4, doubles
  const r = A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('doubles release a broke prisoner and they move', r.ok && !p.jail && p.pos !== 10, { jail: p.jail, pos: p.pos });
}

console.log('\nTrading');
{
  const g = mkGame();
  g.tiles[1].owner = 'a';
  g.tiles[12].owner = 'b';
  const offer = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [1], wantProps: [12], giveCash: 0, wantCash: 50 });
  ok('offer sent', offer.ok && g.trades.length === 1, offer);
  const bad = A.applyAction(g, 'c', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  ok('only the target can accept', !bad.ok, bad);
  // trading is on your own turn: the offer waits for b's turn
  const early = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  ok('an offer cannot be answered out of turn', !early.ok && /your turn/i.test(early.error || ''), early);
  ok('the offer is still on the table after the turn moved on', g.trades.filter(t => t.status === 'pending').length === 1, g.trades.map(t => t.status));
  g.turn = g.order.indexOf('b');
  g.phase = 'roll';
  const acc = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  ok('accept swaps the properties', acc.ok && g.tiles[1].owner === 'b' && g.tiles[12].owner === 'a', { t1: g.tiles[1].owner, t12: g.tiles[12].owner });
  ok('cash moved with it', C.getPlayer(g, 'b').money === 1450, C.getPlayer(g, 'b').money);
}
{
  const g = mkGame();
  g.tiles[1].owner = 'a';
  g.tiles[12].owner = 'b';
  const o = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [1], wantProps: [], giveCash: 0, wantCash: 0 });
  g.turn = g.order.indexOf('b');
  g.phase = 'roll';
  const c = A.applyAction(g, 'b', 'tradeCounter', { tradeId: o.tradeId, giveProps: [12], wantProps: [1], giveCash: 0, wantCash: 100 });
  ok('counter offer created', c.ok && g.trades.length === 2, c);
  g.turn = g.order.indexOf('a');
  g.phase = 'roll';
  const back = A.applyAction(g, 'a', 'tradeRespond', { tradeId: c.tradeId, action: 'accept' });
  ok('counter accepted by the original owner', back.ok && g.tiles[1].owner === 'b' && g.tiles[12].owner === 'a', { t1: g.tiles[1].owner, t12: g.tiles[12].owner });
}
{
  const g = mkGame();
  g.tiles[1].owner = 'a';
  const r = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [], giveCash: 0, wantCash: 0 });
  ok('empty offer refused', !r.ok, r);
}
{
  // the rule the owner asked for: no trading off your own turn
  const g = mkGame();
  g.tiles[1].owner = 'a';
  g.tiles[12].owner = 'b';
  g.turn = g.order.indexOf('b');
  g.phase = 'roll';
  const off = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [1], wantProps: [12], giveCash: 0, wantCash: 0 });
  ok('a trade cannot be proposed off your turn', !off.ok && /your turn/i.test(off.error || ''), off);
  g.turn = g.order.indexOf('a');
  const on = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [1], wantProps: [12], giveCash: 0, wantCash: 0 });
  ok('the same trade is fine on your own turn', on.ok, on);
  g.turn = g.order.indexOf('b');
  const cancelOff = A.applyAction(g, 'a', 'tradeCancel', { tradeId: on.tradeId });
  ok('a trade cannot be cancelled off your turn', !cancelOff.ok && /your turn/i.test(cancelOff.error || ''), cancelOff);
}

console.log('\nCards');
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  const before = p.money;
  g.decks.treasure.unshift({ id: 'x', text: 'test', effect: { kind: 'collect', amount: 100 } });
  g.tiles[17].type = 'treasure';
  rollTo(g, 'a', 17);
  ok('treasure collect adds cash', p.money === before + 100, p.money - before);
}
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  g.decks.surprise.unshift({ id: 'y', text: 'go to jail', effect: { kind: 'jail' } });
  g.tiles[22].type = 'surprise';
  rollTo(g, 'a', 22);
  ok('surprise jail card works', p.jail === true, p.jail);
}

console.log('\nTurn order');
{
  const g = mkGame();
  ok('first player is up', C.currentPlayer(g).id === 'a');
  const restore = dice([1 / 6 + 0.01, 2 / 6 + 0.01]);   // 2 + 3
  A.applyAction(g, 'a', 'roll', {});
  restore();
  if (g.phase === 'buy') A.applyAction(g, 'a', 'decline', {});
  A.applyAction(g, 'a', 'endTurn', {});
  ok('turn passes on', C.currentPlayer(g).id === 'b', C.currentPlayer(g).id);
  const r = A.applyAction(g, 'a', 'roll', {});
  ok('out of turn roll refused', !r.ok, r);
}

console.log('\nDecks run in a fixed order');
{
  const map = Maps.get('world');
  const g1 = mkGame(), g2 = mkGame();
  const order1 = g1.decks.treasure.map(c => c.id).join(',');
  const order2 = g2.decks.treasure.map(c => c.id).join(',');
  ok('decks are not shuffled between games', order1 === order2);
  ok('treasure deck is the 17 confirmed cards', g1.decks.treasure.length === 17, g1.decks.treasure.length);
  ok('surprise deck is the 6 documented cards', g1.decks.surprise.length === 6, g1.decks.surprise.length);
  const ids = g1.decks.treasure.map(c => c.id);
  const p = C.getPlayer(g1, 'a');
  P.drawCard(g1, p, 'treasure');
  const after = g1.decks.treasure.map(c => c.id);
  ok('first card comes off the top of the fixed order', after[after.length - 1] === ids[0] && after[0] === ids[1], { ids: ids.slice(0, 3), after: after.slice(0, 3) });
  for (let k = 0; k < ids.length - 1; k++) P.drawCard(g1, p, 'treasure');
  ok('the deck loops back to the first card', g1.decks.treasure[0].id === ids[0], g1.decks.treasure[0].id);
}

console.log('\nThree ways into Prison');
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  rollTo(g, 'a', 30);
  ok('landing on Go to Prison jails you', p.jail === true && p.pos === 10, { jail: p.jail, pos: p.pos });
}
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  g.doublesThisTurn = 2;
  const restore = dice([0, 0]);
  A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('three doubles in a row jails you', p.jail === true, p.jail);
}
{
  const g = mkGame();
  const p = C.getPlayer(g, 'a');
  g.tiles[2].type = 'treasure';
  g.decks.treasure.unshift({ id: 'x', text: 'Go to Prison.', effect: { kind: 'jail' } });
  rollTo(g, 'a', 2);
  ok('a prison card jails you', p.jail === true, p.jail);
}

console.log('\nMaps');
{
  const list = Maps.list();
  ok('two or more boards load', list.length >= 2, list.map(m => m.id));
  for (const m of list) {
    const map = Maps.get(m.id);
    ok('board ' + m.id + ' has 40 tiles and 8 groups', map.tiles.length === 40 && Object.keys(map.groups).length === 8, { tiles: map.tiles.length, groups: Object.keys(map.groups).length });
    const kinds = {};
    map.tiles.forEach(t => { kinds[t.type] = (kinds[t.type] || 0) + 1; });
    ok('board ' + m.id + ' has airports, utilities, taxes, cards', kinds.airport === 4 && kinds.utility === 2 && kinds.tax >= 2 && kinds.treasure === 3 && kinds.surprise === 3, kinds);
  }
}

console.log('\nDoubles and the turn');
{
  // A double buys one extra roll, not a free roll after every later roll.
  // Park the player so each roll lands on In Prison as a visitor (no buy, no
  // card), which isolates the phase logic from landing effects.
  const g = mkGame({ players: ['a', 'b'] });
  g.phase = 'roll';
  const a = C.getPlayer(g, 'a');
  a.pos = 6;                                  // 4 steps onto tile 10
  let restore = dice([1 / 6 + 0.01, 1 / 6 + 0.01]);   // 2 + 2
  let r = A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('doubles keeps the roll', r.ok && g.phase === 'roll', g.phase);
  if (g.phase === 'buy') { A.applyAction(g, 'a', 'decline', {}); }
  a.pos = 6;                                  // 4 steps onto tile 10 again
  restore = dice([0.01, 2 / 6 + 0.01]);       // 1 + 3, not doubles
  r = A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('a non-doubles roll after a double ends the turn', g.phase === 'end', g.phase);
  ok('exactly two rolls happened this turn',
    g.log.filter(l => l.kind === 'roll' && l.text.indexOf('A rolls') === 0).length === 2,
    g.log.filter(l => l.kind === 'roll').map(l => l.text));
  const again = A.applyAction(g, 'a', 'roll', {});
  ok('no third roll without a new turn', !again.ok, again);

  // ... and it stays ended: a roll, a buy, then no free roll.
  const g2 = mkGame({ players: ['a', 'b'] });
  g2.phase = 'roll';
  const a2 = C.getPlayer(g2, 'a');
  a2.pos = 6;
  restore = dice([1 / 6 + 0.01, 1 / 6 + 0.01]);
  A.applyAction(g2, 'a', 'roll', {});
  restore();
  if (g2.phase === 'buy') A.applyAction(g2, 'a', 'decline', {});
  a2.pos = 38;                                // 4 steps: 38 + 4 = 42 -> tile 2
  restore = dice([0.01, 2 / 6 + 0.01]);       // 1 + 3, not doubles
  A.applyAction(g2, 'a', 'roll', {});
  restore();
  if (g2.phase === 'buy') A.applyAction(g2, 'a', 'buy', {});
  ok('buying after the extra roll still ends the turn', g2.phase === 'end', g2.phase);

  // Three doubles in a row still goes to Prison.
  const g3 = mkGame({ players: ['a', 'b'] });
  g3.phase = 'roll';
  const a3 = C.getPlayer(g3, 'a');
  for (let i = 0; i < 3; i++) {
    a3.pos = 6;
    restore = dice([1 / 6 + 0.01, 1 / 6 + 0.01]);
    A.applyAction(g3, 'a', 'roll', {});
    restore();
    if (g3.phase === 'buy') A.applyAction(g3, 'a', 'decline', {});
  }
  ok('three doubles sends the player to Prison', a3.jail === true && g3.phase === 'end', { jail: a3.jail, phase: g3.phase });

  // Doubles out of Prison move you but do not buy a second roll.
  const g4 = mkGame({ players: ['a', 'b'] });
  const a4 = C.getPlayer(g4, 'a');
  a4.jail = true; a4.pos = 10; a4.jailTurns = 0;
  g4.phase = 'jail';
  restore = dice([1 / 6 + 0.01, 1 / 6 + 0.01]);
  A.applyAction(g4, 'a', 'roll', {});
  restore();
  if (g4.phase === 'buy') A.applyAction(g4, 'a', 'decline', {});
  ok('doubles out of Prison do not roll again', a4.jail === false && g4.phase === 'end', { jail: a4.jail, phase: g4.phase });
}

console.log('\nWhat the client needs to animate');
{
  // A roll that lands on a buyable tile used to lose its 'roll' event, because
  // the 'buy' event overwrote it. Every event of the action must survive.
  const g = mkGame({ players: ['a', 'b'] });
  rollTo(g, 'a', 1);
  const kinds = g.events.map(e => e.kind);
  ok('roll and buy events both reach the client, in order',
    kinds.indexOf('roll') !== -1 && kinds.indexOf('buy') > kinds.indexOf('roll'), kinds);
  const v = A.viewState(g);
  ok('the view carries the full event and move history', Array.isArray(v.events) && Array.isArray(v.moves) && !!v.gameId);
}
{
  // Dice walk, then a card that moves you again: both moves are kept.
  const g = mkGame({ players: ['a', 'b'] });
  const idx = g.tiles.findIndex(t => t.type === 'surprise');
  g.decks.surprise = [{ text: 'Go back to Start', effect: { kind: 'move', tile: 0 } }];
  rollTo(g, 'a', idx);
  const mv = g.moves.filter(m => m.playerId === 'a');
  ok('the dice move and the card move are both recorded', mv.length >= 2, mv.map(m => m.from + '>' + m.to));
  ok('the dice move ends on the card tile', mv[0].to === idx, mv[0]);
  ok('the card move starts where the dice move ended', mv[1].from === idx && mv[1].to === 0, mv[1]);
  const ids = g.events.map(e => e.id);
  ok('event ids only go up', ids.every((x, i) => i === 0 || x > ids[i - 1]), ids);
}
{
  // Landing on Go to Prison: walk to the corner, then slide into the cell.
  const g = mkGame({ players: ['a', 'b'] });
  rollTo(g, 'a', 30);
  const mv = g.moves.filter(m => m.playerId === 'a');
  ok('walk to Go to Prison, then a jail slide', mv.length === 2 && mv[0].to === 30 && mv[1].jump === true && mv[1].to === 10, mv);
}
{
  const g = mkGame({ players: ['a', 'b'] });
  const a = C.getPlayer(g, 'a');
  a.pos = 17; g.doublesThisTurn = 2;
  const restore = dice([0, 0]);
  A.applyAction(g, 'a', 'roll', {});
  restore();
  const last = g.moves[g.moves.length - 1];
  ok('three doubles records the slide to Prison from where you stood', last && last.jump === true && last.from === 17 && last.to === 10, last);
}
{
  const g = mkGame({ players: ['a', 'b'] });
  g.tiles[5].owner = 'b';
  C.getPlayer(g, 'a').money = 5;
  rollTo(g, 'a', 5);
  const v = A.viewState(g);
  ok('the debt shown to the player is what they actually owe', v.debt && v.debt.amount === 20, v.debt);
}
{
  // The turn timer in Prison used to call the wrong roll function and do nothing.
  const g = mkGame({ players: ['a', 'b'], settings: { turnTimer: 30 } });
  const a = C.getPlayer(g, 'a');
  a.jail = true; a.pos = 10; g.phase = 'jail';
  g.deadline = Date.now() - 1000;
  const restore = dice([0.1, 0.5]);
  A.tick(g);
  restore();
  ok('the turn timer rolls for a player in Prison', g.dice !== null && g.phase !== 'jail', { phase: g.phase, dice: g.dice });
}
{
  // Sent to Vacation by a card on a double: the turn still ends.
  const g = mkGame({ players: ['a', 'b'] });
  const idx = g.tiles.findIndex(t => t.type === 'treasure');
  g.decks.treasure = [{ text: 'Holiday', effect: { kind: 'move', tile: 20 } }];
  const restore = dice([0, 0]);   // 1 + 1: doubles, total 2
  C.getPlayer(g, 'a').pos = ((idx - 2) % 40 + 40) % 40;
  A.applyAction(g, 'a', 'roll', {});
  restore();
  ok('a card to Vacation ends the turn even on doubles', g.phase === 'end', g.phase);
}

{
  // A card that makes you pay everyone, when you cannot: bankrupt, and the game must move on.
  const g = mkGame({ players: ['a', 'b', 'c'] });
  const idx = g.tiles.findIndex(t => t.type === 'surprise');
  g.decks.surprise = [{ text: 'Pay each player 50', effect: { kind: 'each', amount: -50 } }];
  const a = C.getPlayer(g, 'a'); a.money = 60;
  rollTo(g, 'a', idx);
  ok('the player who cannot pay is out', a.bankrupt === true);
  ok('the turn passes to the next player instead of freezing', C.currentPlayer(g).id === 'b' && g.phase === 'roll', { cur: C.currentPlayer(g).id, phase: g.phase });
  ok('the next player can roll', A.applyAction(g, 'b', 'roll', {}).ok);
}

console.log('\nTrade history');
{
  // a third player can see what two others traded, and how each trade ended
  const g = mkGame();
  g.tiles[1].owner = 'a'; g.tiles[12].owner = 'b';
  g.turn = g.order.indexOf('a'); g.phase = 'roll';
  const o1 = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [1], wantProps: [12], giveCash: 0, wantCash: 0 });
  let v = A.viewState(g);
  ok('an open trade between a and b is in the view for everyone', v.trades.length === 1 && v.trades[0].fromId === 'a' && v.trades[0].toId === 'b', v.trades);
  ok('nothing is in the history while it is open', v.tradeLog.length === 0, v.tradeLog);
  g.turn = g.order.indexOf('b'); g.phase = 'roll';
  A.applyAction(g, 'b', 'tradeRespond', { tradeId: o1.tradeId, action: 'decline' });
  v = A.viewState(g);
  ok('a declined trade moves to the history with its status', v.tradeLog.length === 1 && v.tradeLog[0].status === 'declined' && v.trades.length === 0, v.tradeLog);
  ok('the history says when it ended', typeof v.tradeLog[0].doneAt === 'number');
  const o2 = A.applyAction(g, 'b', 'tradeOffer', { toId: 'a', giveProps: [12], wantProps: [1], giveCash: 50, wantCash: 0 });
  g.turn = g.order.indexOf('a'); g.phase = 'roll';
  A.applyAction(g, 'a', 'tradeRespond', { tradeId: o2.tradeId, action: 'accept' });
  v = A.viewState(g);
  const last = v.tradeLog[v.tradeLog.length - 1];
  ok('an accepted trade is in the history too, newest last', v.tradeLog.length === 2 && last.status === 'accepted' && last.giveCash === 50, v.tradeLog.map(t => t.status));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
