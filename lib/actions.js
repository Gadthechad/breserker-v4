'use strict';

const C = require('./core');
const P = require('./play');

const JAIL_FEE = 50;
// Richup-style pace: a bid buys the table ~10 seconds to answer, and the
// auction opens with the same ~10 seconds for a first bid (see startAuction
// in lib/play.js). Bidding itself starts low: the first bid can be $2.
const AUCTION_WINDOW_MS = 10000;
// Anti-snipe (sam/Jeremy debate): a bid inside the final 2s resets the
// clock to 3s, at most 5 times, so a last-instant bid cannot steal the
// tile before anyone can answer - and extensions cannot stall forever.
const AUCTION_SNIPE_WINDOW_MS = 2000;
const AUCTION_SNIPE_RESET_MS = 3000;
const AUCTION_MAX_EXTENSIONS = 5;
const TRADE_TTL_MS = 180000;
// Prison (Great's rule, 2026-12-23): up to three doubles tries; failing the
// third still gets you out for the next turn, no fine - three skipped turns
// is punishment enough.

function fail(msg) { return { ok: false, error: msg }; }
function done(extra) { return Object.assign({ ok: true }, extra || {}); }

function myTurn(game, p) { return C.currentPlayer(game).id === p.id; }

function activePhase(game) {
  return game.phase !== 'over' && !!game.winner === false;
}

// ---------- dice ----------

function doRoll(game, p) {
  if (!myTurn(game, p)) return fail('It is not your turn.');
  if (game.phase !== 'roll') return fail('You cannot roll right now.');
  const d1 = 1 + Math.floor(Math.random() * 6);
  const d2 = 1 + Math.floor(Math.random() * 6);
  const total = d1 + d2;
  const doubles = d1 === d2;
  game.dice = { d1, d2, total, doubles };
  C.setEvent(game, { kind: 'roll', playerId: p.id, d1, d2, total });
  C.addLog(game, p.name + ' rolls ' + d1 + ' + ' + d2 + ' = ' + total + (doubles ? ' (doubles)' : '') + '.', 'roll');

  if (doubles) {
    game.doublesThisTurn += 1;
    if (game.doublesThisTurn >= 3) {
      C.addLog(game, 'Three doubles in a row: straight to Prison.', 'warn');
      P.sendToJail(game, p, 'three doubles');
      game.phase = 'end';
      C.setDeadline(game);
      return done();
    }
  }
  P.moveBy(game, p, total);
  P.landOn(game, p, total, 0);
  return done();
}

function doJailRoll(game, p) {
  const d1 = 1 + Math.floor(Math.random() * 6);
  const d2 = 1 + Math.floor(Math.random() * 6);
  const doubles = d1 === d2;
  game.dice = { d1, d2, total: d1 + d2, doubles };
  C.setEvent(game, { kind: 'roll', playerId: p.id, d1, d2, total: d1 + d2 });
  C.addLog(game, p.name + ' tries for doubles and rolls ' + d1 + ' + ' + d2 + '.', 'roll');
  if (doubles) {
    p.jail = false;
    p.jailTurns = 0;
    game.doublesThisTurn = 0;
    // marked so afterLanding does not hand out a second roll: doubles get you
    // out of Prison and move you, they do not roll twice
    game.dice.fromJail = true;
    C.addLog(game, p.name + ' rolls doubles and leaves Jail.', 'info');
    P.moveBy(game, p, d1 + d2);
    P.landOn(game, p, d1 + d2, 0);
    return done();
  }
  p.jailTurns += 1;
  if (p.jailTurns >= 3) {
    // Third failed try: served. Out for the next turn without paying -
    // the three skipped turns were the punishment. This turn still ends.
    p.jail = false;
    p.jailTurns = 0;
    C.addLog(game, p.name + ' has served three turns in Prison and gets out free next turn.', 'info');
  } else {
    C.addLog(game, p.name + ' stays in Prison (try ' + p.jailTurns + ' of 3). Roll a double or pay the ' +
      game.currency + (game.jailFine || JAIL_FEE) + ' bail to get out.', 'info');
  }
  game.phase = 'end';
  C.setDeadline(game);
  return done();
}

function doEndTurn(game, p) {
  if (!myTurn(game, p)) return fail('It is not your turn.');
  if (['end'].indexOf(game.phase) === -1) return fail('Finish your action first.');
  C.nextTurn(game);
  return done();
}

// ---------- property ----------

// Buy invariant: the button is shown iff the server would accept it now.
// One predicate drives doBuy and viewState's pendingBuy.affordable.
function buyAcceptable(game, p) {
  if (!p || game.phase !== 'buy' || !game.pendingBuy) return false;
  if (game.pendingBuy.playerId !== p.id) return false;
  if (C.currentPlayer(game).id !== p.id) return false;
  const tile = game.tiles[game.pendingBuy.tileIdx];
  if (!tile || tile.owner) return false;
  if (game.debt && game.debt.playerId === p.id) return false;
  if ((game.debtQueue || []).some(d => d.playerId === p.id)) return false;
  return p.money >= tile.price;
}

function doBuy(game, p) {
  if (!myTurn(game, p)) return fail('It is not your turn.');
  if (game.phase !== 'buy' || !game.pendingBuy || game.pendingBuy.playerId !== p.id) return fail('Nothing to buy.');
  const tile = game.tiles[game.pendingBuy.tileIdx];
  if (tile.owner) return fail('Already owned.');
  if (game.debt && game.debt.playerId === p.id) return fail('Clear your debt first.');
  if (p.money < tile.price) return fail('Not enough cash.');
  p.money -= tile.price;
  tile.owner = p.id;
  C.addLog(game, p.name + ' buys ' + tile.name + ' for ' + game.currency + tile.price + '.', 'buy');
  C.setEvent(game, { kind: 'buyok', playerId: p.id, tileIdx: tile.i });
  game.pendingBuy = null;
  if (!C.checkWin(game)) C.afterLanding(game, p);
  return done();
}

function doDecline(game, p) {
  if (!myTurn(game, p)) return fail('It is not your turn.');
  if (game.phase !== 'buy' || !game.pendingBuy || game.pendingBuy.playerId !== p.id) return fail('Nothing to decline.');
  const tile = game.tiles[game.pendingBuy.tileIdx];
  C.addLog(game, p.name + ' declines ' + tile.name + '.', 'info');
  game.pendingBuy = null;
  if (game.settings.auction) { P.startAuction(game, tile.i); return done(); }
  C.afterLanding(game, p);
  return done();
}

function setHouses(game, tile, n) {
  tile.houses = n;
  C.setEvent(game, { kind: 'build', tileIdx: tile.i, houses: n, owner: tile.owner });
}

function doBuild(game, p, tileIdx) {
  // Building is the one table action that is turn-bound: houses and hotels
  // only go up on your own turn (any phase of it). Trading and mortgaging
  // are any-time; see the trading section below.
  if (!myTurn(game, p)) return fail('You can only build on your turn.');
  const tile = game.tiles[tileIdx];
  if (!tile || tile.type !== 'property') return fail('You cannot build there.');
  if (tile.owner !== p.id) return fail('You do not own that property.');
  if (!C.ownsFullSet(game, p.id, tile.group)) return fail('You need every city in ' + game.groups[tile.group].name + ' first.');
  if (tile.houses >= 5) return fail('Already a hotel.');
  const set = C.groupTiles(game, tile.group);
  if (set.some(t => t.mortgaged)) return fail('Unmortgage the set before building.');
  if (game.settings.evenBuild) {
    const min = Math.min.apply(null, set.map(t => t.houses));
    if (tile.houses > min) return fail('Even build: build on the other properties in the set first.');
  }
  if (p.money < tile.houseCost) return fail('Not enough cash.');
  p.money -= tile.houseCost;
  setHouses(game, tile, tile.houses + 1);
  C.addLog(game, p.name + (tile.houses === 5 ? ' builds a hotel on ' : ' builds a house on ') + tile.name + ' (' + game.currency + tile.houseCost + ').', 'build');
  return done();
}

function doSellHouse(game, p, tileIdx) {
  // Selling a building is building's other half, so it is turn-bound too.
  // Exception: a debtor raising cash — a collect-from-every-player card can
  // put a non-current player in the red, and they must be able to sell
  // buildings to recover, not just mortgage and trade.
  const isDebtor = (game.debt && game.debt.playerId === p.id) ||
    (game.debtQueue || []).some(d => d.playerId === p.id);
  if (!myTurn(game, p) && !isDebtor) return fail('You can only sell buildings on your turn.');
  const tile = game.tiles[tileIdx];
  if (!tile || tile.type !== 'property') return fail('Nothing to sell there.');
  if (tile.owner !== p.id) return fail('You do not own that property.');
  if (tile.houses <= 0) return fail('Nothing to sell there.');
  const set = C.groupTiles(game, tile.group);
  if (game.settings.evenBuild) {
    const max = Math.max.apply(null, set.map(t => t.houses));
    if (tile.houses < max) return fail('Even build: sell from the properties with the most houses first.');
  }
  const refund = Math.floor(tile.houseCost / 2);
  p.money += refund;
  setHouses(game, tile, tile.houses - 1);
  C.addLog(game, p.name + ' sells a building on ' + tile.name + ' for ' + game.currency + refund + '.', 'build');
  P.settleDebt(game);
  return done();
}

function doMortgage(game, p, tileIdx) {
  if (!game.settings.mortgage) return fail('Mortgage is turned off in this game.');
  const tile = game.tiles[tileIdx];
  if (!tile || !tile.price) return fail('That property cannot be mortgaged.');
  if (tile.owner !== p.id) return fail('You do not own that property.');
  if (tile.mortgaged) return fail('Already mortgaged.');
  if (tile.houses > 0) return fail('Sell the buildings on ' + tile.name + ' first.');
  // Richup rule (Great, 2026-12-23): no property in a set can be mortgaged
  // while any property in that set has buildings - buildings on Cairo and
  // Alexandria block mortgaging unbuilt Luxor. The bug was the game
  // offering the mortgage, rejecting it, and the debt timer bankrupting
  // the player; the fix is a clear block plus sell-buildings-first in the
  // debt window, never auto-bankruptcy from a blocked action.
  if (tile.type === 'property') {
    const set = C.groupTiles(game, tile.group);
    if (set.some(t => t.houses > 0)) {
      return fail('Cannot mortgage ' + tile.name + ': sell all buildings in ' +
        game.groups[tile.group].name + ' first.');
    }
  }
  tile.mortgaged = true;
  p.money += tile.mortgage;
  C.addLog(game, p.name + ' mortgages ' + tile.name + ' for ' + game.currency + tile.mortgage + '.', 'money');
  C.setEvent(game, { kind: 'mortgage', tileIdx });
  P.settleDebt(game);
  return done();
}

function doUnmortgage(game, p, tileIdx) {
  const tile = game.tiles[tileIdx];
  if (!tile || tile.owner !== p.id) return fail('You do not own that property.');
  if (!tile.mortgaged) return fail('Not mortgaged.');
  const cost = Math.ceil(tile.mortgage * 1.1);
  if (p.money < cost) return fail('You need ' + game.currency + cost + ' to lift the mortgage.');
  p.money -= cost;
  tile.mortgaged = false;
  C.addLog(game, p.name + ' lifts the mortgage on ' + tile.name + ' for ' + game.currency + cost + '.', 'money');
  C.setEvent(game, { kind: 'unmortgage', tileIdx });
  return done();
}

// ---------- jail ----------

function doPayJail(game, p) {
  if (game.phase !== 'jail' || !myTurn(game, p)) return fail('You are not in Prison.');
  const fee = game.jailFine || JAIL_FEE;
  if (p.money < fee) return fail('Not enough cash.');
  p.money -= fee;
  // Great's ruling (2026-12-23): the pot gets everything EXCEPT the prison
  // fine. Taxes, card payments and House repairs feed Om Zakaria; bail
  // money leaves the game.
  p.jail = false;
  p.jailTurns = 0;
  // Great's rule (2026-12-23): paying the fine is that turn - you are out,
  // and you roll again on your next turn, not immediately.
  C.addLog(game, p.name + ' pays the ' + game.currency + fee + ' fine and leaves Prison. That was their turn.', 'money');
  game.phase = 'end';
  C.setDeadline(game);
  return done();
}

function doUseCard(game, p) {
  if (game.phase !== 'jail' || !myTurn(game, p)) return fail('You are not in Jail.');
  if (p.getOutCards <= 0) return fail('You have no Get Out of Jail Free card.');
  p.getOutCards -= 1;
  p.jail = false;
  p.jailTurns = 0;
  C.addLog(game, p.name + ' uses a Get Out of Jail Free card.', 'info');
  game.phase = 'roll';
  C.setDeadline(game);
  return done();
}

// ---------- debt / bankruptcy ----------

function doPayDebt(game, p) {
  if (!game.debt || game.debt.playerId !== p.id) return fail('No debt to pay.');
  // The bill was already deducted when it landed (that is what took the
  // balance below zero), so the debt is cleared by getting back to $0 -
  // not by holding the whole shortfall again on top of a square balance.
  if (p.money < 0) return fail('You still need ' + game.currency + (-p.money) + '.');
  P.settleDebt(game);
  return done();
}

// Voluntary bankruptcy guards: debt is exactly when bankruptcy must be
// easy (Great playtest v7.8) — a debtor can always go bankrupt, trade
// offers involving them are cleaned up by the bankruptcy transaction.
// Blocked only while an auction is live or (outside debt) a trade offer
// involving them is open. Returns the reason, or null.
function voluntaryBankruptBlock(game, p) {
  const inDebt = (game.debt && game.debt.playerId === p.id) ||
    (game.debtQueue || []).some(d => d.playerId === p.id);
  if (inDebt) return null;
  if (game.auction && game.phase === 'auction') {
    return "You can't go bankrupt while an auction is live. Wait for it to finish.";
  }
  if ((game.trades || []).some(t => t.status === 'pending' &&
      (t.fromId === p.id || t.toId === p.id))) {
    return "You can't go bankrupt while a trade offer involving you is open. Answer or withdraw it first.";
  }
  return null;
}

function doDeclareBankrupt(game, p, data) {
  if (game.winner || game.phase === 'over') return fail('The game is over.');
  const record = (game.debt && game.debt.playerId === p.id)
    ? game.debt
    : (game.debtQueue || []).find(d => d.playerId === p.id);
  // Voluntary bankruptcy (v7.6, Hatem live testing): the Bankrupt action
  // in the menu, behind a client confirm. Bots/timer/disconnect never
  // set the flag, so forced bankruptcy is never blocked by the guards.
  const voluntary = !!(data && data.voluntary);
  if (voluntary) {
    const block = voluntaryBankruptBlock(game, p);
    if (block) return fail(block);
  }
  const creditorId = voluntary ? null : (record ? record.creditorId : null);
  P.bankrupt(game, p, creditorId, { voluntary });
  return done();
}

// ---------- away timer / give a minute ----------

// The player the visible clock is running on: the debtor while the debt
// screen owns it, otherwise the turn player in an auto-play phase.
function clockPlayer(game) {
  if (game.phase === 'debt' && game.debt) return C.getPlayer(game, game.debt.playerId);
  if (['roll', 'buy', 'end', 'jail'].indexOf(game.phase) !== -1) return C.currentPlayer(game);
  return null;
}

function minuteGrantState(game) {
  const absent = clockPlayer(game);
  const windowSeconds = C.grantWindowSeconds(game);
  if (!absent || absent.bankrupt || absent.bot || !windowSeconds || !game.deadline) return null;
  return {
    playerId: absent.id,
    used: !!absent.awayGrantUsed,
    windowSeconds,
    idleSeconds: C.grantIdleSeconds(game)
  };
}

function doGiveMinute(game, giver) {
  if (game.winner || game.phase === 'over') return fail('The game is over.');
  const absent = clockPlayer(game);
  if (!absent || absent.bankrupt || absent.bot) return fail('Nobody is on the clock.');
  if (giver.id === absent.id) return fail('You cannot give yourself a minute.');
  if (giver.bot) return fail('Bots cannot give a minute.');
  const windowSeconds = C.grantWindowSeconds(game);
  if (!windowSeconds || !game.deadline) return fail('The turn timer is off.');
  if (absent.awayGrantUsed) return fail(absent.name + ' already got a minute for this absence.');
  const leftMs = game.deadline - Date.now();
  if (leftMs <= 0 || leftMs > windowSeconds * 1000) {
    return fail('You can give a minute in the final ' + windowSeconds + ' seconds.');
  }
  if (C.clockIdleMs(game) < C.grantIdleSeconds(game) * 1000) {
    return fail(absent.name + ' is still playing.');
  }
  game.deadline += 60000;
  absent.awayGrantUsed = true;
  C.addLog(game, giver.name + ' gives ' + absent.name + ' 1 minute.', 'info');
  C.setEvent(game, { kind: 'minuteGrant', playerId: giver.id, toId: absent.id });
  return done();
}

// ---------- auction ----------

function auctionActive(game) {
  return game.auction && game.phase === 'auction';
}

const finalizeAuction = P.finalizeAuction;

function doAuctionBid(game, p, amount) {
  if (!auctionActive(game)) return fail('No auction is running.');
  const a = game.auction;
  if (a.active.indexOf(p.id) === -1) return fail('You have passed on this auction.');
  const bid = Math.floor(Number(amount));
  if (!Number.isFinite(bid) || bid <= a.high) return fail('Your bid must be higher than ' + game.currency + a.high + '.');
  if (bid < 2) return fail('The first bid is at least ' + game.currency + '2.');
  if (bid > p.money) return fail('You only have ' + game.currency + p.money + '.');
  const now = Date.now();
  // Boundary is inclusive: at endsAt the auction is already sold, a bid
  // landing exactly on the deadline does not resurrect it.
  if (now >= a.endsAt) return fail('The auction has ended.');
  // Bids are uncapped (Richup): any amount above the high bid is legal as
  // long as the bidder holds the cash, list price is no ceiling.
  a.high = bid;
  a.highBidder = p.id;
  if (!Array.isArray(a.bids)) a.bids = [];
  a.bids.push({ playerId: p.id, amount: bid });
  if (a.endsAt - now <= AUCTION_SNIPE_WINDOW_MS) {
    // Anti-snipe: final-2s bid resets to 3s, max 5 extensions; once the
    // extensions run out the clock stands and the auction can close.
    if ((a.extensions || 0) < AUCTION_MAX_EXTENSIONS) {
      a.extensions = (a.extensions || 0) + 1;
      a.endsAt = now + AUCTION_SNIPE_RESET_MS;
    }
  } else {
    a.endsAt = now + AUCTION_WINDOW_MS;
  }
  C.addLog(game, p.name + ' bids ' + game.currency + bid + ' for ' + game.tiles[a.tileIdx].name + '.', 'auction');
  C.setEvent(game, { kind: 'bid', playerId: p.id, amount: bid });
  return done();
}

function doAuctionPass(game, p) {
  if (!auctionActive(game)) return fail('No auction is running.');
  const a = game.auction;
  if (a.active.indexOf(p.id) === -1) return fail('You already passed.');
  a.active = a.active.filter(id => id !== p.id);
  a.passed.push(p.id);
  C.addLog(game, p.name + ' passes on ' + game.tiles[a.tileIdx].name + '.', 'auction');
  if (a.active.length === 0 || (a.active.length === 1 && a.highBidder === a.active[0])) {
    finalizeAuction(game);
  }
  return done();
}

// ---------- trading ----------

function cleanProps(list, game) {
  if (!Array.isArray(list)) return [];
  const len = game ? game.tiles.length : 40;
  return Array.from(new Set(list.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < len)));
}

// UNVERIFIED: these trade restrictions (no buildings on a traded property, no
// cash you do not hold, no empty offers) are our reconstruction of the real
// rules. See VALUES-UNVERIFIED.md.
function validateTrade(game, from, to, terms) {
  if (!from || !to) return 'Unknown player.';
  if (from.id === to.id) return 'Pick another player.';
  if (from.bankrupt || to.bankrupt) return 'That player is out of the game.';
  const giveProps = cleanProps(terms.giveProps, game);
  const wantProps = cleanProps(terms.wantProps, game);
  const giveCash = Math.max(0, Math.floor(Number(terms.giveCash) || 0));
  const wantCash = Math.max(0, Math.floor(Number(terms.wantCash) || 0));
  const giveCards = Math.max(0, Math.floor(Number(terms.giveCards) || 0));
  const wantCards = Math.max(0, Math.floor(Number(terms.wantCards) || 0));
  if (!giveProps.length && !wantProps.length && !giveCash && !wantCash && !giveCards && !wantCards) {
    return 'The offer is empty.';
  }
  // A Pardon card can be part of a trade, the way a held card changes hands
  // in the real game. Only the cards the player actually holds.
  if (giveCards > (from.getOutCards || 0)) return 'You do not hold that many Pardon cards.';
  if (wantCards > (to.getOutCards || 0)) return 'They do not hold that many Pardon cards.';
  // Confirmed rule: a country with buildings on it cannot be traded. Sell the
  // buildings first. Everything else (cash, property, Pardon cards, uneven
  // offers) is fair game.
  for (const idx of giveProps) {
    const t = game.tiles[idx];
    if (!t.price) return 'You cannot trade that.';
    if (t.owner !== from.id) return 'You do not own ' + t.name + '.';
    if (t.houses > 0) return 'Sell the buildings on ' + t.name + ' first.';
  }
  for (const idx of wantProps) {
    const t = game.tiles[idx];
    if (!t.price) return 'That is not a property.';
    if (t.owner !== to.id) return t.name + ' is not theirs to trade.';
    if (t.houses > 0) return t.name + ' has buildings on it. They must sell first.';
  }
  // Cash moves both ways at once, so only the net amount has to be in hand.
  // A player in the red holds no cash to give, but $0 is still $0: comparing
  // against the raw negative balance rejected every trade with a debtor,
  // including the rescue trade that would bring them back above zero.
  const netGive = Math.max(0, giveCash - wantCash);
  const netWant = Math.max(0, wantCash - giveCash);
  if (netGive > Math.max(0, from.money)) return 'You do not have $' + netGive + '.';
  if (netWant > Math.max(0, to.money)) return 'They do not have $' + netWant + '.';
  return null;
}

/* Trading is not turn-bound: any player still in the game can offer,
   accept, decline, counter or withdraw a trade at any time - on their own
   turn, during someone else's, or while a debt is open (the v5 debt-rescue
   exception is now simply how all trading works). Two guards remain, and
   neither is about turns: no new/accepted/countered trade while an auction
   is running (accepting could drain the high bidder below their bid;
   declining and withdrawing stay allowed), and no trading once the game is
   over. Everything else is validateTrade's job, re-checked on accept. */
function doTradeOffer(game, p, data) {
  if (game.phase === 'over') return fail('The game is over.');
  if (game.phase === 'auction') return fail('Finish the auction first.');
  const to = C.getPlayer(game, data.toId);
  const terms = {
    giveProps: cleanProps(data.giveProps, game),
    wantProps: cleanProps(data.wantProps, game),
    giveCash: Math.max(0, Math.floor(Number(data.giveCash) || 0)),
    wantCash: Math.max(0, Math.floor(Number(data.wantCash) || 0)),
    giveCards: Math.max(0, Math.floor(Number(data.giveCards) || 0)),
    wantCards: Math.max(0, Math.floor(Number(data.wantCards) || 0))
  };
  const err = validateTrade(game, p, to, terms);
  if (err) return fail(err);
  // A retry/double-submit that slips past the client's in-flight guard must
  // not create a second identical pending offer (or a second identical log
  // line). Different terms are still a different offer.
  const sameProps = (a, b) => {
    const aa = cleanProps(a, game).slice().sort((x, y) => x - y);
    const bb = cleanProps(b, game).slice().sort((x, y) => x - y);
    return aa.length === bb.length && aa.every((v, i) => v === bb[i]);
  };
  const duplicate = game.trades.some(t => t.status === 'pending' &&
    t.fromId === p.id && t.toId === to.id &&
    sameProps(t.giveProps, terms.giveProps) &&
    sameProps(t.wantProps, terms.wantProps) &&
    (t.giveCash || 0) === terms.giveCash &&
    (t.wantCash || 0) === terms.wantCash &&
    (t.giveCards || 0) === terms.giveCards &&
    (t.wantCards || 0) === terms.wantCards);
  if (duplicate) return fail('That exact trade offer is already open.');
  const offer = {
    id: 't' + (++game.seq),
    fromId: p.id,
    toId: to.id,
    giveProps: terms.giveProps,
    wantProps: terms.wantProps,
    giveCash: terms.giveCash,
    wantCash: terms.wantCash,
    giveCards: terms.giveCards,
    wantCards: terms.wantCards,
    status: 'pending',
    createdAt: Date.now()
  };
  game.trades.push(offer);
  C.addLog(game, p.name + ' sends a trade offer to ' + to.name + '.', 'trade');
  C.setEvent(game, { kind: 'trade', playerId: p.id, toId: to.id, tradeId: offer.id });
  return done({ tradeId: offer.id });
}

function doTradeRespond(game, p, data) {
  const offer = game.trades.find(t => t.id === data.tradeId);
  if (!offer) return fail('That offer is gone.');
  if (offer.status !== 'pending') return fail('That offer was already answered.');
  if (offer.toId !== p.id) return fail('That offer is not yours to answer.');
  const from = C.getPlayer(game, offer.fromId);
  if (data.action === 'decline') {
    offer.status = 'declined';
    offer.doneAt = Date.now();
    C.addLog(game, p.name + ' declines the trade from ' + from.name + '.', 'trade');
    C.setEvent(game, { kind: 'tradedeclined', playerId: p.id, tradeId: offer.id });
    return done();
  }
  // Accepting mid-auction could drain the high bidder below their bid.
  if (game.phase === 'auction') return fail('Finish the auction first.');
  const err = validateTrade(game, from, p, offer);
  if (err) return fail(err);
  for (const idx of offer.giveProps) game.tiles[idx].owner = p.id;
  for (const idx of offer.wantProps) game.tiles[idx].owner = from.id;
  if (offer.giveCash) { from.money -= offer.giveCash; p.money += offer.giveCash; }
  if (offer.wantCash) { p.money -= offer.wantCash; from.money += offer.wantCash; }
  if (offer.giveCards) { from.getOutCards -= offer.giveCards; p.getOutCards += offer.giveCards; }
  if (offer.wantCards) { p.getOutCards -= offer.wantCards; from.getOutCards += offer.wantCards; }
  // cash from a trade can clear a debt the moment it lands
  if (game.debt && game.debt.playerId === p.id && p.money >= 0) P.settleDebt(game);
  if (game.debt && game.debt.playerId === from.id && from.money >= 0) P.settleDebt(game);
  offer.status = 'accepted';
  offer.doneAt = Date.now();
  C.addLog(game, p.name + ' accepts the trade from ' + from.name + '.', 'trade');
  C.checkWin(game);
  C.setEvent(game, { kind: 'tradeaccepted', playerId: p.id, tradeId: offer.id });
  for (const other of game.trades) {
    if (other.status !== 'pending' || other.id === offer.id) continue;
    const touched = other.giveProps.concat(other.wantProps);
    const used = offer.giveProps.concat(offer.wantProps);
    if (touched.some(i => used.indexOf(i) !== -1)) { other.status = 'declined'; other.doneAt = Date.now(); }
  }
  return done();
}

function doTradeCounter(game, p, data) {
  const offer = game.trades.find(t => t.id === data.tradeId);
  if (game.phase === 'auction') return fail('Finish the auction first.');
  if (!offer) return fail('That offer is gone.');
  if (offer.status !== 'pending') return fail('That offer was already answered.');
  if (offer.toId !== p.id) return fail('That offer is not yours to answer.');
  const from = C.getPlayer(game, offer.fromId);
  const terms = {
    giveProps: cleanProps(data.giveProps, game),
    wantProps: cleanProps(data.wantProps, game),
    giveCash: Math.max(0, Math.floor(Number(data.giveCash) || 0)),
    wantCash: Math.max(0, Math.floor(Number(data.wantCash) || 0)),
    giveCards: Math.max(0, Math.floor(Number(data.giveCards) || 0)),
    wantCards: Math.max(0, Math.floor(Number(data.wantCards) || 0))
  };
  const err = validateTrade(game, p, from, terms);
  if (err) return fail(err);
  offer.status = 'countered';
  offer.doneAt = Date.now();
  const counter = {
    id: 't' + (++game.seq),
    fromId: p.id,
    toId: from.id,
    giveProps: terms.giveProps,
    wantProps: terms.wantProps,
    giveCash: terms.giveCash,
    wantCash: terms.wantCash,
    giveCards: terms.giveCards,
    wantCards: terms.wantCards,
    status: 'pending',
    createdAt: Date.now(),
    counterOf: offer.id
  };
  game.trades.push(counter);
  C.addLog(game, p.name + ' counters ' + from.name + "'s trade.", 'trade');
  C.setEvent(game, { kind: 'trade', playerId: p.id, toId: from.id, tradeId: counter.id });
  return done({ tradeId: counter.id });
}

function doTradeCancel(game, p, data) {
  // withdrawing your own offer is allowed any time, auction included
  const offer = game.trades.find(t => t.id === data.tradeId);
  if (!offer) return fail('That offer is gone.');
  if (offer.fromId !== p.id) return fail('That is not your offer.');
  if (offer.status !== 'pending') return fail('Already answered.');
  offer.status = 'cancelled';
  offer.doneAt = Date.now();
  C.addLog(game, p.name + ' withdraws a trade offer.', 'trade');
  return done();
}

// ---------- dispatcher ----------

function applyAction(game, playerId, type, data) {
  data = data || {};
  const p = C.getPlayer(game, playerId);
  if (!p) return fail('You are not in this game.');
  if (p.bankrupt && type !== 'tradeCancel') return fail('You are out of the game.');
  if (game.phase === 'over' && ['tradeOffer', 'tradeRespond', 'tradeCounter'].indexOf(type) !== -1) {
    return fail('The game is over.');
  }
  // Idle clock for the visible turn timer: only the turn player's (or the
  // debtor's) own successful action resets it. A bystander trading must not
  // hide that the player on the clock has gone quiet.
  const onClock = C.currentPlayer(game).id === p.id ||
    (game.debt && game.debt.playerId === p.id) ||
    (game.debtQueue || []).some(d => d.playerId === p.id);
  let result;
  switch (type) {
    case 'roll': result = game.phase === 'jail' ? doJailRoll(game, p) : doRoll(game, p); break;
    case 'buy': result = doBuy(game, p); break;
    case 'decline': result = doDecline(game, p); break;
    case 'endTurn': result = doEndTurn(game, p); break;
    case 'build': result = doBuild(game, p, Number(data.tile)); break;
    case 'sellHouse': result = doSellHouse(game, p, Number(data.tile)); break;
    case 'mortgage': result = doMortgage(game, p, Number(data.tile)); break;
    case 'unmortgage': result = doUnmortgage(game, p, Number(data.tile)); break;
    case 'payJail': result = doPayJail(game, p); break;
    case 'useCard': result = doUseCard(game, p); break;
    case 'payDebt': result = doPayDebt(game, p); break;
    case 'bankrupt': result = doDeclareBankrupt(game, p, data); break;
    case 'giveMinute': result = doGiveMinute(game, p); break;
    case 'bid': result = doAuctionBid(game, p, data.amount); break;
    case 'pass': result = doAuctionPass(game, p); break;
    case 'tradeOffer': result = doTradeOffer(game, p, data); break;
    case 'tradeRespond': result = doTradeRespond(game, p, data); break;
    case 'tradeCounter': result = doTradeCounter(game, p, data); break;
    case 'tradeCancel': result = doTradeCancel(game, p, data); break;
    default: result = fail('Unknown action.');
  }
  if (result.ok) {
    // A successful action proves the actor is back: consecutive timed-out
    // turns and the one-grant-per-absence both reset. Giving a minute is
    // the exception - it must not wipe the giver's own strikes, or a
    // player on two strikes could clear his record by granting someone
    // else a minute. The absent player's state is untouched either way.
    if (type !== 'giveMinute') C.resetAway(p);
    if (onClock) game.lastTurnActionAt = Date.now();
  }
  return result;
}

// Everything a debtor could still legally raise: sell every building at
// half price (which also unblocks every set), then mortgage every
// unmortgaged property. Bankruptcy is only legal when cash + this < 0.
function raiseCashCapacity(game, p) {
  let capacity = 0;
  for (const t of game.tiles) {
    if (t.owner !== p.id) continue;
    if (t.houses > 0) capacity += t.houses * Math.floor((t.houseCost || 0) / 2);
    if (t.price && !t.mortgaged && game.settings.mortgage) capacity += t.mortgage || 0;
  }
  return capacity;
}

function tick(game) {
  if (!game || game.phase === 'over') return false;
  let changed = false;
  const now = Date.now();

  if (game.phase === 'auction' && game.auction && now >= game.auction.endsAt) {
    finalizeAuction(game);
    changed = true;
  }
  for (const t of game.trades) {
    if (t.status === 'pending' && now - t.createdAt > TRADE_TTL_MS) {
      t.status = 'expired';
      t.doneAt = Date.now();
      const from = C.getPlayer(game, t.fromId);
      const to = C.getPlayer(game, t.toId);
      C.addLog(game, 'A trade offer from ' + (from ? from.name : '?') + ' to ' + (to ? to.name : '?') + ' expired.', 'trade');
      changed = true;
    }
  }
  // pending tile acquired some other way (trade/auction): Buy window dies
  if (game.pendingBuy) {
    const t = game.tiles[game.pendingBuy.tileIdx];
    if (t && t.owner) {
      game.pendingBuy = null;
      if (game.phase === 'buy') { game.phase = 'end'; C.setDeadline(game); }
      changed = true;
    }
  }
  if (game.debt || (game.debtQueue && game.debtQueue.length)) {
    const before = game.debt ? game.debt.playerId : null;
    P.settleDebt(game);
    if ((game.debt ? game.debt.playerId : null) !== before) changed = true;
  }
  // Debt screen on the clock (turn timer on): running it out is giving up -
  // but ONLY when every legal raise-cash action combined still falls short
  // (invariant, 2026-12-23). While selling buildings (half price) and then
  // mortgaging could still cover the shortfall, the timer extends instead
  // of bankrupting: a blocked mortgage must never kill a player who still
  // has a legal way to raise the cash.
  if (game.phase === 'debt' && game.debt && game.deadline && now > game.deadline) {
    const p = C.getPlayer(game, game.debt.playerId);
    if (p && p.money < 0) {
      if (p.money + raiseCashCapacity(game, p) >= 0) {
        C.setDeadline(game);
        changed = true;
      } else {
        C.addLog(game, 'Debt timer ran out for ' + p.name + '.', 'warn');
        P.bankrupt(game, p, game.debt.creditorId);
        if (!game.winner && !game.debt && C.currentPlayer(game).id === p.id) C.nextTurn(game);
        changed = true;
      }
    }
  }
  if (game.deadline && now > game.deadline && ['roll', 'buy', 'end', 'jail'].indexOf(game.phase) !== -1) {
    const p = C.currentPlayer(game);
    // Count a timed-out TURN once, however many auto-play deadlines it
    // burns through (roll -> buy/end, doubles). Bots never strike: they
    // only fill seats. The third consecutive timed-out turn bankrupts
    // instead of auto-playing; any successful action resets the count.
    let awayBankrupt = false;
    if (p && !p.bot && !p.bankrupt &&
        game.timeoutCountedTurnSerial !== game.turnSerial) {
      game.timeoutCountedTurnSerial = game.turnSerial;
      p.awayStrikes = (p.awayStrikes || 0) + 1;
      awayBankrupt = p.awayStrikes >= 3;
    }
    if (awayBankrupt) {
      P.bankrupt(game, p, null, { away: true });
    } else {
      if (game.phase === 'roll') doRoll(game, p);
      else if (game.phase === 'jail') doJailRoll(game, p);
      else if (game.phase === 'buy') doDecline(game, p);
      else if (game.phase === 'end') doEndTurn(game, p);
      C.addLog(game, 'Turn timer ran out for ' + p.name + '.', 'warn');
    }
    changed = true;
  }
  return changed;
}

function viewState(game) {
  const cur = C.currentPlayer(game);
  return {
    seq: game.seq,
    phase: game.phase,
    turn: game.turn,
    turnPlayerId: cur ? cur.id : null,
    order: game.order,
    map: { id: game.mapId, name: game.mapName, currency: game.currency, goSalary: game.goSalary, goLanding: game.goLanding, jailFine: game.jailFine, tileCount: game.tiles.length, winCondition: game.winCondition || null },
    players: game.players.map(p => ({
      id: p.id, name: p.name, color: p.color, character: p.character || null, money: p.money, pos: p.pos,
      jail: p.jail, jailTurns: p.jailTurns, skipNextTurn: !!p.skipNextTurn, cards: p.getOutCards,
      bankrupt: p.bankrupt, bot: !!p.bot,
      awayStrikes: p.awayStrikes || 0, awayGrantUsed: !!p.awayGrantUsed,
      worth: C.totalWorth(game, p),
      voluntaryBankruptBlock: p.bankrupt ? null : voluntaryBankruptBlock(game, p),
      props: game.tiles.filter(t => t.owner === p.id).map(t => t.i)
    })),
    tiles: game.tiles.map(t => ({
      i: t.i, name: t.name, type: t.type, group: t.group || null, price: t.price || 0,
      rents: t.rents || null, houseCost: t.houseCost || 0, mortgage: t.mortgage || 0,
      amount: t.amount || 0, percent: t.percent || 0,
      owner: t.owner, houses: t.houses, mortgaged: t.mortgaged
    })),
    groups: game.groups,
    settings: game.settings,
    dice: game.dice,
    doublesThisTurn: game.doublesThisTurn || 0,
    pot: game.pot,
    log: game.log.slice(-120),
    auction: game.auction ? {
      tileIdx: game.auction.tileIdx, high: game.auction.high,
      highBidder: game.auction.highBidder, active: game.auction.active,
      passed: game.auction.passed, endsAt: game.auction.endsAt,
      extensions: game.auction.extensions || 0
    } : null,
    trades: game.trades.filter(t => t.status === 'pending').map(t => ({
      id: t.id, fromId: t.fromId, toId: t.toId,
      giveProps: t.giveProps, wantProps: t.wantProps,
      giveCash: t.giveCash, wantCash: t.wantCash,
      giveCards: t.giveCards || 0, wantCards: t.wantCards || 0, createdAt: t.createdAt
    })),
    debt: game.debt ? { playerId: game.debt.playerId, amount: Math.max(0, -(C.getPlayer(game, game.debt.playerId) || { money: 0 }).money), creditorId: game.debt.creditorId, reason: game.debt.reason } : null,
    debtQueue: (game.debtQueue || []).map(d => ({ playerId: d.playerId, amount: Math.max(0, -(C.getPlayer(game, d.playerId) || { money: 0 }).money), creditorId: d.creditorId, reason: d.reason })),
    winner: game.winner,
    pendingBuy: (() => {
      if (!game.pendingBuy) return null;
      const buyer = C.getPlayer(game, game.pendingBuy.playerId);
      const tile = game.tiles[game.pendingBuy.tileIdx];
      return {
        tileIdx: game.pendingBuy.tileIdx,
        playerId: game.pendingBuy.playerId,
        price: tile ? tile.price : game.pendingBuy.price,
        affordable: buyAcceptable(game, buyer)
      };
    })(),
    lastEvent: game.lastEvent,
    events: (game.events || []).slice(-12),
    lastMove: game.lastMove,
    moves: (game.moves || []).slice(-12),
    gameId: game.gameId,
    deadline: game.deadline,
    deadlineSetAt: game.deadlineSetAt || null,
    lastTurnActionAt: game.lastTurnActionAt || null,
    minuteGrant: minuteGrantState(game)
  };
}

module.exports = { applyAction, tick, viewState, finalizeAuction, raiseCashCapacity, buyAcceptable, voluntaryBankruptBlock, clockPlayer, minuteGrantState, JAIL_FEE };
