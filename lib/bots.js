'use strict';

// One brain for bot players.
//
// The server's bots and the test harness both call nextAction(). It only ever
// returns an action name and payload that a human client could send, so a bot
// goes through exactly the same applyAction path and the same validation as a
// person. Nothing here touches game state directly - that is the point: if the
// bots can play it, the engine is playable.

const C = require('./core');

// How long a bot waits before acting, so a human can follow the table.
// The harness sets both to 0 and the games run instantly.
const PACING = { roll: 900, act: 400 };
function setPacing(ms) { PACING.roll = ms; PACING.act = ms; return PACING; }

const BOT_NAMES = ['Ada', 'Boris', 'Cleo', 'Dmitri', 'Esme', 'Farid', 'Greta', 'Hugo'];
const KEEP_CASH = 120;          // never buy if it leaves less than this
const BUILD_CASH = 350;         // build only with this much left over
const JAIL_PATIENCE = 200;      // under this much cash, pay the fine and get out

function tilesOf(game, playerId) {
  return game.tiles.filter(t => t.owner === playerId);
}

function groupsOf(game) {
  const out = {};
  game.tiles.forEach(t => {
    if (!t.group) return;
    if (!out[t.group]) out[t.group] = [];
    out[t.group].push(t);
  });
  return out;
}

// the cheapest set the bot fully owns, ready to build on
function buildTarget(game, p) {
  const groups = groupsOf(game);
  let best = null;
  for (const id of Object.keys(groups)) {
    const set = groups[id];
    if (!set.length || !set.every(t => t.owner === p.id)) continue;
    if (set.some(t => t.mortgaged)) continue;
    if (set.some(t => t.houses >= 5)) continue;
    // even build: only the lowest house count in the set may go up
    const min = Math.min.apply(null, set.map(t => t.houses));
    const tile = set.filter(t => t.houses === min).sort((a, b) => a.houseCost - b.houseCost)[0];
    if (!tile) continue;
    if (p.money - tile.houseCost < BUILD_CASH) continue;
    if (!best || tile.houseCost < best.houseCost) best = tile;
  }
  return best;
}

// cheapest property that is not mortgaged and has no buildings
function mortgageTarget(game, p) {
  const groups = groupsOf(game);
  // Richup rule: no mortgage in a set while any set-mate has buildings
  const own = tilesOf(game, p.id).filter(t => t.price && !t.mortgaged && !t.houses &&
    !(groups[t.group] || []).some(x => x.houses > 0));
  own.sort((a, b) => (a.mortgage || Math.floor(a.price / 2)) - (b.mortgage || Math.floor(b.price / 2)));
  return own[0] || null;
}

function sellTarget(game, p) {
  // even build: a house may only come off the tile with the most in its set
  const groups = groupsOf(game);
  const own = tilesOf(game, p.id).filter(t => t.houses > 0);
  const legal = own.filter(t => {
    const set = groups[t.group] || [];
    const max = Math.max.apply(null, set.map(x => x.houses));
    return t.houses === max;
  });
  legal.sort((a, b) => a.houseCost - b.houseCost);
  return legal[0] || null;
}

/* What a property is worth to the player who would hold it: its price, the
   buildings standing on it, and a real bonus for the city that completes a
   set. A set is where the rent is, so the last piece is worth far more than
   its face price. */
function tileWorth(game, t, forId) {
  const price = Number(t.price || 0);
  let worth = price + Number(t.houses || 0) * Number(t.houseCost || 0);
  if (t.group) {
    const set = game.tiles.filter(x => x.group === t.group);
    const held = set.filter(x => x.owner === forId).length;
    if (held === set.length - 1) worth += price * 0.9;      // completes the set
    else if (held > 0) worth += price * 0.15;               // starts one
  }
  return worth;
}

function sideWorth(game, forId, props, cash) {
  let v = Number(cash || 0);
  (props || []).forEach(i => { if (game.tiles[i]) v += tileWorth(game, game.tiles[i], forId); });
  return v;
}

/* Accept when what the bot gets is worth at least what it gives up, when it
   can cover the cash it owes, and never when the deal hands a rival a full set
   for less than that set is worth to the rival. */
function judgeTrade(game, p, t) {
  // An offer can go stale while it sits on the table (a property traded away,
  // buildings put up, cash spent). The engine re-validates on accept and
  // would refuse, so decline a stale offer instead of answering "accept"
  // forever. This mirrors validateTrade in lib/actions.js, nothing smarter.
  const from = C.getPlayer(game, t.fromId);
  if (!from || from.bankrupt) return false;
  for (const i of (t.giveProps || [])) {
    const tile = game.tiles[i];
    if (!tile || tile.owner !== t.fromId || tile.houses > 0) return false;
  }
  for (const i of (t.wantProps || [])) {
    const tile = game.tiles[i];
    if (!tile || tile.owner !== p.id || tile.houses > 0) return false;
  }
  if ((t.giveCards || 0) > (from.getOutCards || 0)) return false;
  if ((t.wantCards || 0) > (p.getOutCards || 0)) return false;
  if (Math.max(0, (t.wantCash || 0) - (t.giveCash || 0)) > Math.max(0, p.money)) return false;
  if (Math.max(0, (t.giveCash || 0) - (t.wantCash || 0)) > Math.max(0, from.money)) return false;
  // from the bot's side of the table: the offerer gives giveProps/giveCash,
  // and wants wantProps/wantCash back
  const receiveProps = t.giveProps || [];
  const receiveCash = Number(t.giveCash || 0);
  const giveProps = t.wantProps || [];
  const giveCash = Number(t.wantCash || 0);
  const cashOut = Math.max(0, giveCash - receiveCash);
  // Only guard the reserve when cash actually leaves: a bot in the red must
  // still be able to accept money (or a property) coming in for free.
  if (cashOut > 0 && p.money < cashOut + KEEP_CASH / 2) return false;
  const receive = sideWorth(game, p.id, receiveProps, receiveCash);
  const give = sideWorth(game, p.id, giveProps, giveCash);
  // what the other side is really getting, from their point of view
  const theirGain = sideWorth(game, t.fromId, giveProps, giveCash);
  const givesRivalSet = giveProps.some(i => {
    const tile = game.tiles[i];
    if (!tile || !tile.group) return false;
    const set = game.tiles.filter(x => x.group === tile.group);
    const rivalHeld = set.filter(x => x.owner === t.fromId).length;
    return rivalHeld === set.length - 1;
  });
  if (givesRivalSet && receive < theirGain * 1.25) return false;
  return receive >= give;
}

function nextAction(game, playerId) {
  if (!game || game.phase === 'over') return null;
  const p = C.getPlayer(game, playerId);
  if (!p || p.bankrupt) return null;
  const cur = C.currentPlayer(game);
  const myTurn = cur && cur.id === playerId;

  // 0. an offer waiting on me: trading is not turn-bound, so value it and
  // answer it whenever it arrives. The one exception is accepting while an
  // auction is running, which the engine refuses (it could drain the high
  // bidder) - then fall through and deal with the auction; the offer is
  // still there when it settles. Declining mid-auction is fine.
  const incoming = (game.trades || []).find(t => t.status === 'pending' && t.toId === playerId);
  if (incoming) {
    const verdict = judgeTrade(game, p, incoming);
    if (verdict && game.phase === 'auction') {
      // wait for the auction to settle before accepting
    } else {
      return { action: 'tradeRespond', payload: { tradeId: incoming.id, action: verdict ? 'accept' : 'decline' } };
    }
  }

  // 1. a debt of my own (on the screen or queued behind another debtor):
  // raise the cash, then pay, or give up
  const myDebt = (game.debt && game.debt.playerId === playerId) ||
    (game.debtQueue || []).some(d => d.playerId === playerId);
  if (myDebt) {
    if (p.money >= 0) {
      // queued and already square: tick prunes the queue entry
      return (game.debt && game.debt.playerId === playerId) ? { action: 'payDebt', payload: {} } : null;
    }
    // a debtor may sell buildings even off-turn to raise cash
    const sell = sellTarget(game, p);
    if (sell) return { action: 'sellHouse', payload: { tile: sell.i } };
    const mort = mortgageTarget(game, p);
    if (mort) return { action: 'mortgage', payload: { tile: mort.i } };
    return { action: 'bankrupt', payload: {} };
  }

  // 2. an auction I am still in: bid one step up while there is room in the
  //    budget, otherwise pass. Without this nothing is ever bought at auction
  //    and a table of bots can play forever without a winner.
  if (game.auction) {
    // already out of this auction: nothing for me to do until it settles
    if (!game.auction.active || game.auction.active.indexOf(playerId) === -1) return null;
    const high = game.auction.high || 0;
    const next = high + 10;
    const tile = game.tiles[game.auction.tileIdx];
    const ceiling = Math.max(20, Math.round((tile.price || 100) * 1.1));
    if (next <= ceiling && p.money - next >= KEEP_CASH) return { action: 'bid', payload: { amount: next } };
    return { action: 'pass', payload: {} };
  }

  if (!myTurn) return null;

  // 3. a property to buy
  if (game.phase === 'buy' && game.pendingBuy && game.pendingBuy.playerId === playerId) {
    const tile = game.tiles[game.pendingBuy.tileIdx];
    const price = tile.price;
    if (p.money - price >= KEEP_CASH) return { action: 'buy', payload: {} };
    if (p.money < price) {
      // raise cash first, buy rechecks live (v7.5)
      const mort = mortgageTarget(game, p);
      if (mort) return { action: 'mortgage', payload: { tile: mort.i } };
      const sell = sellTarget(game, p);
      if (sell) return { action: 'sellHouse', payload: { tile: sell.i } };
    }
    return { action: 'decline', payload: {} };
  }

  // 4. in Prison: pay when the cash is short (get out and earn), otherwise
  //    take the free gamble on doubles
  if (game.phase === 'jail') {
    const fine = game.jailFine || 50;
    if (p.money >= fine && p.money < JAIL_PATIENCE) return { action: 'payJail', payload: {} };
    return { action: 'roll', payload: {} };
  }

  // 5. the roll
  if (game.phase === 'roll') return { action: 'roll', payload: {} };

  // 6. end of turn: build if there is a full set and cash to spare
  if (game.phase === 'end') {
    const target = buildTarget(game, p);
    if (target) return { action: 'build', payload: { tile: target.i } };
    return { action: 'endTurn', payload: {} };
  }

  // 7. nothing legal to do (e.g. someone else's debt owns the screen):
  // wait, do not spam an endTurn the engine must refuse and that blocks
  // the debtor from ever being asked.
  return null;
}

module.exports = { nextAction, setPacing, PACING, BOT_NAMES, KEEP_CASH, BUILD_CASH };
