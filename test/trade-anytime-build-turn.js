'use strict';

// v6 turn rules: trading whenever, building only on your own turn.
//
// Trading is not turn-bound any more: any player still in the game can
// offer, accept, decline, counter or withdraw a trade during anyone's turn
// (or while a debt is open). The guards that remain are the auction guard
// (no offering/accepting/countering mid-auction, so the high bidder cannot
// be drained below their bid) and all of validateTrade, re-checked on
// accept. Building is the opposite: houses/hotels go up, and come down,
// only on your own turn. Mortgage/unmortgage stay any-time.
//
//   node test/trade-anytime-build-turn.js

const C = require('../lib/core');
const P = require('../lib/play');
const A = require('../lib/actions');
const Bots = require('../lib/bots');

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) pass++;
  else { fail++; console.log('  FAIL ' + name + (extra === undefined ? '' : ' (' + extra + ')')); }
}

function game(settings) {
  const g = C.createGame(
    ['a', 'b', 'c'].map(id => ({ id, name: id.toUpperCase(), color: '#fff' })),
    Object.assign({ startingCash: 1500, auction: true, mortgage: true }, settings || {}),
    'world');
  g.phase = 'roll';
  return g;
}
function turnOf(g, id) { g.turn = g.order.indexOf(id); }
function props(g) { return g.tiles.filter(t => t.type === 'property' && t.price); }
// a two-city set, for building checks
function pairSet(g) {
  const groups = {};
  g.tiles.forEach(t => { if (t.group && t.type === 'property') (groups[t.group] = groups[t.group] || []).push(t); });
  return Object.keys(groups).map(k => groups[k]).find(s => s.length === 2);
}

// 1. Offered and accepted during a third player's turn.
{
  const g = game();
  const [t1, t2] = props(g);
  t1.owner = 'a'; t2.owner = 'b';
  turnOf(g, 'c');                       // neither trader is the current player
  const offer = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [t1.i], wantProps: [t2.i], giveCash: 100, wantCash: 0 });
  check('offer during a third player\'s turn', offer.ok === true, offer.error);
  const accept = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  check('accept during a third player\'s turn', accept.ok === true, accept.error);
  check('properties swapped out of turn', t1.owner === 'b' && t2.owner === 'a');
  check('cash moved out of turn',
    C.getPlayer(g, 'a').money === 1400 && C.getPlayer(g, 'b').money === 1600);
  check('the turn never moved', C.currentPlayer(g).id === 'c' && g.phase === 'roll');
}

// 2. Counter-offer, decline and withdraw, all out of turn.
{
  const g = game();
  const [t1, t2] = props(g);
  t1.owner = 'a'; t2.owner = 'b';
  turnOf(g, 'c');
  const offer = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [t1.i], wantProps: [], giveCash: 0, wantCash: 0 });
  const counter = A.applyAction(g, 'b', 'tradeCounter',
    { tradeId: offer.tradeId, giveProps: [t2.i], wantProps: [t1.i], giveCash: 0, wantCash: 50 });
  check('counter-offer out of turn', counter.ok === true, counter.error);
  const accept = A.applyAction(g, 'a', 'tradeRespond', { tradeId: counter.tradeId, action: 'accept' });
  check('counter accepted out of turn', accept.ok === true, accept.error);
  check('counter swapped the properties', t1.owner === 'b' && t2.owner === 'a');

  const offer2 = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 });
  const decline = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer2.tradeId, action: 'decline' });
  check('decline out of turn', decline.ok === true, decline.error);

  const offer3 = A.applyAction(g, 'b', 'tradeOffer',
    { toId: 'a', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 });
  const cancel = A.applyAction(g, 'b', 'tradeCancel', { tradeId: offer3.tradeId });
  check('withdraw out of turn', cancel.ok === true, cancel.error);
}

// 3. Trading while a debt is open: the debtor, and also two bystanders.
{
  const g = game();
  const [t1] = props(g);
  t1.owner = 'b';
  const a = C.getPlayer(g, 'a');
  a.money = -100; turnOf(g, 'a'); g.phase = 'debt';
  g.debt = { playerId: 'a', amount: 100, creditorId: 'c', reason: 'rent', resume: 'end' };
  const gift = A.applyAction(g, 'b', 'tradeOffer',
    { toId: 'a', giveProps: [], wantProps: [], giveCash: 150, wantCash: 0 });
  check('rescue offer while debt is open', gift.ok === true, gift.error);
  const got = A.applyAction(g, 'a', 'tradeRespond', { tradeId: gift.tradeId, action: 'accept' });
  check('debtor accepts and the debt clears', got.ok === true && a.money === 50 && !g.debt,
    got.error || (a.money + '/' + !!g.debt));

  // a fresh debt, and a trade that does not involve the debtor at all
  a.money = -100; g.phase = 'debt';
  g.debt = { playerId: 'a', amount: 100, creditorId: 'c', reason: 'rent', resume: 'end' };
  const side = A.applyAction(g, 'b', 'tradeOffer',
    { toId: 'c', giveProps: [t1.i], wantProps: [], giveCash: 0, wantCash: 80 });
  check('bystanders can trade while a debt is open', side.ok === true, side.error);
  const sideAcc = A.applyAction(g, 'c', 'tradeRespond', { tradeId: side.tradeId, action: 'accept' });
  check('bystander trade settles, debt untouched',
    sideAcc.ok === true && t1.owner === 'c' && !!g.debt && a.money === -100, sideAcc.error);
}

// 4. Building only on your own turn: house, hotel and selling.
{
  const g = game();
  const set = pairSet(g);
  set.forEach(t => { t.owner = 'a'; });
  const a = C.getPlayer(g, 'a');
  a.money = 5000;
  turnOf(g, 'b');

  const before = a.money;
  const house = A.applyAction(g, 'a', 'build', { tile: set[0].i });
  check('house refused out of turn', house.ok === false &&
    house.error === 'You can only build on your turn.', house.error);
  check('refused house changed nothing', set[0].houses === 0 && a.money === before);

  set[0].houses = 4;
  const hotel = A.applyAction(g, 'a', 'build', { tile: set[0].i });
  check('hotel refused out of turn', hotel.ok === false &&
    hotel.error === 'You can only build on your turn.', hotel.error);
  check('refused hotel changed nothing', set[0].houses === 4 && a.money === before);

  const sell = A.applyAction(g, 'a', 'sellHouse', { tile: set[0].i });
  check('selling a building refused out of turn', sell.ok === false &&
    sell.error === 'You can only sell buildings on your turn.', sell.error);
  check('refused sale changed nothing', set[0].houses === 4 && a.money === before);

  // the same actions on a's own turn
  turnOf(g, 'a');
  const built = A.applyAction(g, 'a', 'build', { tile: set[0].i });
  check('hotel allowed on your own turn', built.ok === true && set[0].houses === 5, built.error);
  const sold = A.applyAction(g, 'a', 'sellHouse', { tile: set[0].i });
  check('selling allowed on your own turn', sold.ok === true && set[0].houses === 4, sold.error);
  set[0].houses = 0;
  const house2 = A.applyAction(g, 'a', 'build', { tile: set[0].i });
  check('house allowed on your own turn', house2.ok === true && set[0].houses === 1, house2.error);
}

// 5. A debtor (always the current player) can still sell buildings to raise cash.
{
  const g = game();
  const set = pairSet(g);
  set.forEach(t => { t.owner = 'a'; });
  set[0].houses = 2;
  const a = C.getPlayer(g, 'a');
  a.money = -30; turnOf(g, 'a'); g.phase = 'debt';
  g.debt = { playerId: 'a', amount: 30, creditorId: 'b', reason: 'rent', resume: 'end' };
  const sell = A.applyAction(g, 'a', 'sellHouse', { tile: set[0].i });
  check('debtor can sell a building on their (stuck) turn', sell.ok === true, sell.error);
}

// 6. Mortgage and unmortgage stay any-time.
{
  const g = game();
  const [t1] = props(g);
  t1.owner = 'a';
  const a = C.getPlayer(g, 'a');
  turnOf(g, 'c');
  const mort = A.applyAction(g, 'a', 'mortgage', { tile: t1.i });
  check('mortgage out of turn still works', mort.ok === true && t1.mortgaged, mort.error);
  check('mortgage paid out', a.money === 1500 + t1.mortgage, a.money);
  const unmort = A.applyAction(g, 'a', 'unmortgage', { tile: t1.i });
  check('unmortgage out of turn still works', unmort.ok === true && !t1.mortgaged, unmort.error);
}

// 7. Invalid trades are still refused, turn or no turn.
{
  const g = game();
  const [t1, t2] = props(g);
  t1.owner = 'a'; t2.owner = 'b';
  turnOf(g, 'c');
  const offer = (pid, payload) => A.applyAction(g, pid, 'tradeOffer', payload);
  check('cash you do not have refused',
    !offer('a', { toId: 'b', giveProps: [], wantProps: [], giveCash: 99999, wantCash: 0 }).ok);
  check('cash they do not have refused',
    !offer('a', { toId: 'b', giveProps: [], wantProps: [], giveCash: 0, wantCash: 99999 }).ok);
  check('property you do not own refused',
    !offer('a', { toId: 'b', giveProps: [t2.i], wantProps: [], giveCash: 0, wantCash: 0 }).ok);
  check('property that is not theirs refused',
    !offer('a', { toId: 'b', giveProps: [], wantProps: [t1.i], giveCash: 0, wantCash: 0 }).ok);
  check('empty offer refused',
    !offer('a', { toId: 'b', giveProps: [], wantProps: [], giveCash: 0, wantCash: 0 }).ok);
  check('trading with yourself refused',
    !offer('a', { toId: 'a', giveProps: [t1.i], wantProps: [], giveCash: 0, wantCash: 0 }).ok);
  t1.houses = 1;
  check('property with buildings refused',
    !offer('a', { toId: 'b', giveProps: [t1.i], wantProps: [], giveCash: 0, wantCash: 0 }).ok);
  t1.houses = 0;

  const dup = offer('a', { toId: 'b', giveProps: [t1.i, t1.i], wantProps: [], giveCash: 0, wantCash: 10 });
  check('duplicate properties still de-duplicated',
    dup.ok === true && g.trades[g.trades.length - 1].giveProps.length === 1, dup.error);
  A.applyAction(g, 'a', 'tradeCancel', { tradeId: dup.tradeId });

  // an offer that goes stale before it is answered is re-validated on accept
  const stale = offer('a', { toId: 'b', giveProps: [], wantProps: [], giveCash: 1400, wantCash: 0 });
  C.getPlayer(g, 'a').money = 100;                 // a spends the cash meanwhile
  const staleAcc = A.applyAction(g, 'b', 'tradeRespond', { tradeId: stale.tradeId, action: 'accept' });
  check('stale offer refused on accept', staleAcc.ok === false, staleAcc.error);
  check('stale offer is still pending, not half-settled',
    g.trades.find(t => t.id === stale.tradeId).status === 'pending' &&
    C.getPlayer(g, 'b').money === 1500);
  C.getPlayer(g, 'a').money = 1500;

  // bankrupt players are out of trading entirely, both ways
  C.getPlayer(g, 'b').bankrupt = true;
  check('trading with a bankrupt player refused',
    !offer('a', { toId: 'b', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 }).ok);
  check('a bankrupt player cannot offer',
    !offer('b', { toId: 'a', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 }).ok);
}

// 8. The auction guard survives trade-anytime.
{
  const g = game();
  const [t1, t2, t3] = props(g);
  t1.owner = 'a'; t2.owner = 'b';
  turnOf(g, 'c');
  const offer = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [t1.i], wantProps: [t2.i], giveCash: 0, wantCash: 0 });
  check('offer on the table before the auction', offer.ok === true, offer.error);

  P.startAuction(g, t3.i);              // c declined t3, auction running
  check('auction phase entered', g.phase === 'auction');
  const bid = A.applyAction(g, 'b', 'bid', { amount: 500 });
  check('high bid placed', bid.ok === true && g.auction.highBidder === 'b', bid.error);

  const during = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'c', giveProps: [t1.i], wantProps: [], giveCash: 0, wantCash: 10 });
  check('new offer refused mid-auction', during.ok === false &&
    during.error === 'Finish the auction first.', during.error);
  const accept = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  check('accept refused mid-auction (high bidder protected)', accept.ok === false &&
    accept.error === 'Finish the auction first.', accept.error);
  const counter = A.applyAction(g, 'b', 'tradeCounter',
    { tradeId: offer.tradeId, giveProps: [t2.i], wantProps: [t1.i], giveCash: 0, wantCash: 10 });
  check('counter refused mid-auction', counter.ok === false &&
    counter.error === 'Finish the auction first.', counter.error);
  check('high bidder still holds their bid money', C.getPlayer(g, 'b').money === 1500);

  const decline = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'decline' });
  check('decline still allowed mid-auction', decline.ok === true, decline.error);

  // and once the auction settles, trading resumes straight away
  A.applyAction(g, 'a', 'pass', {});
  A.applyAction(g, 'c', 'pass', {});
  check('auction settled to the high bidder', t3.owner === 'b' && g.phase !== 'auction', g.phase);
  const after = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [t1.i], wantProps: [t2.i], giveCash: 0, wantCash: 0 });
  check('trading resumes after the auction', after.ok === true, after.error);
}

// 9. Auction values: starts low ($2), ~10s window, shape unchanged.
{
  const g = game();
  const [t1] = props(g);
  turnOf(g, 'a');
  const t0 = Date.now();
  P.startAuction(g, t1.i);
  check('auction opens with a ~10s window',
    g.auction.endsAt - t0 > 9000 && g.auction.endsAt - t0 <= 10000, g.auction.endsAt - t0);
  check('auction starts at no bid', g.auction.high === 0 && g.auction.highBidder === null);
  const one = A.applyAction(g, 'b', 'bid', { amount: 1 });
  check('a $1 first bid is refused', one.ok === false, one.error);
  const two = A.applyAction(g, 'b', 'bid', { amount: 2 });
  check('a $2 first bid is accepted (Richup opening)', two.ok === true && g.auction.high === 2, two.error);
  const t1ms = Date.now();
  const jump = A.applyAction(g, 'c', 'bid', { amount: 102 });
  check('a +$100 jump is accepted', jump.ok === true && g.auction.high === 102, jump.error);
  check('each bid resets the window to ~10s',
    g.auction.endsAt - t1ms > 9000 && g.auction.endsAt - t1ms <= 10000, g.auction.endsAt - t1ms);
  const v = A.viewState(g);
  check('auction state shape (incl. anti-snipe extensions)',
    JSON.stringify(Object.keys(v.auction).sort()) ===
    JSON.stringify(['active', 'endsAt', 'extensions', 'high', 'highBidder', 'passed', 'tileIdx']),
    Object.keys(v.auction).join(','));
}

// 10. Trade expiry still cleans up a stale pending offer.
{
  const g = game();
  turnOf(g, 'c');
  const offer = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 });
  const t = g.trades.find(x => x.id === offer.tradeId);
  t.createdAt = Date.now() - 181000;    // past the 3-minute TTL
  A.tick(g);
  check('pending offer expires after its TTL', t.status === 'expired', t.status);
  const late = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  check('an expired offer cannot be accepted', late.ok === false, late.error);
}

// 11. Bots obey the same rules: answer trades any time, build only on turn.
{
  const g = game();
  const [t1, t2] = props(g);
  t1.owner = 'a'; t2.owner = 'b';
  turnOf(g, 'c');                       // bot b is not the current player
  const offer = A.applyAction(g, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [t1.i], wantProps: [t2.i], giveCash: 500, wantCash: 0 });
  check('offer to the bot is on the table', offer.ok === true, offer.error);
  const act = Bots.nextAction(g, 'b');
  check('bot answers a trade out of turn',
    !!act && act.action === 'tradeRespond', JSON.stringify(act));

  // mid-auction a bot must not try to accept (the engine would refuse and
  // the bot driver would spin on it); it bids or passes instead
  const g2 = game();
  const [u1, u2, u3] = props(g2);
  u1.owner = 'a'; u2.owner = 'b';
  turnOf(g2, 'c');
  A.applyAction(g2, 'a', 'tradeOffer',
    { toId: 'b', giveProps: [u1.i], wantProps: [u2.i], giveCash: 500, wantCash: 0 });
  P.startAuction(g2, u3.i);
  const act2 = Bots.nextAction(g2, 'b');
  check('bot does not accept a trade mid-auction',
    !act2 || act2.action !== 'tradeRespond' || act2.payload.action === 'decline',
    JSON.stringify(act2));

  // a bot with a full set and cash does nothing out of turn (no building)
  const g3 = game();
  const set = pairSet(g3);
  set.forEach(t => { t.owner = 'b'; });
  C.getPlayer(g3, 'b').money = 5000;
  turnOf(g3, 'a'); g3.phase = 'end';
  check('bot does not build out of turn', Bots.nextAction(g3, 'b') === null,
    JSON.stringify(Bots.nextAction(g3, 'b')));
  turnOf(g3, 'b');
  const act3 = Bots.nextAction(g3, 'b');
  check('bot builds on its own turn',
    !!act3 && act3.action === 'build', JSON.stringify(act3));
}

console.log(fail
  ? 'trade-anytime/build-turn: ' + pass + ' passed, ' + fail + ' failed'
  : 'trade-anytime/build-turn: ' + pass + ' passed, 0 failed');
process.exit(fail ? 1 : 0);
