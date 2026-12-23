'use strict';

const C = require('./core');

const AIRPORT_RENT = [0, 25, 50, 100, 200];

function boardLen(game) {
  return game.tiles.length;
}

function rentFor(game, tile, diceTotal, opts) {
  opts = opts || {};
  const owner = C.getPlayer(game, tile.owner);
  if (!owner || tile.mortgaged) return { amount: 0, note: 'mortgaged' };
  if (game.settings.noRentInPrison && owner.jail) return { amount: 0, note: 'owner in prison' };
  if (tile.type === 'property') {
    if (tile.houses > 0) {
      return {
        amount: tile.rents[tile.houses],
        note: tile.houses === 5 ? 'hotel' : tile.houses + ' house' + (tile.houses > 1 ? 's' : '')
      };
    }
    let base = tile.rents[0];
    const full = C.ownsFullSet(game, owner.id, tile.group);
    // a one-tile set (each World Wonder) already has its set bonus baked
    // into the ladder, so the full-set double must not stack on it
    const setSize = game.groups[tile.group] ? game.groups[tile.group].size : 0;
    if (full && setSize > 1 && game.settings.doubleRentFullSet) base = base * 2;
    return { amount: base, note: full && setSize > 1 ? game.groups[tile.group].name + ' set' : '' };
  }
  if (tile.type === 'airport') {
    const n = C.countKind(game, owner.id, 'airport');
    let amount = AIRPORT_RENT[Math.max(1, Math.min(4, n))];
    if (opts.doubleRent) amount *= 2;
    return { amount, note: n + ' airports' };
  }
  if (tile.type === 'utility') {
    const n = C.countKind(game, owner.id, 'utility');
    const mult = opts.utilityMultiplier || (n >= 2 ? 10 : 4);
    return { amount: (diceTotal || 7) * mult, note: mult + 'x dice' };
  }
  return { amount: 0, note: '' };
}

// Pays from one player to another, or to the bank when creditorId is null.
function charge(game, p, amount, creditorId, reason) {
  if (!amount || amount <= 0) return true;
  // The money moves either way: a balance that cannot cover the bill simply
  // goes below zero and shows as negative. The turn is not blocked; the
  // player raises cash with houses and mortgages, or gives up.
  p.money -= amount;
  if (creditorId) {
    const c = C.getPlayer(game, creditorId);
    if (c) c.money += amount;
  } else {
    C.addToPot(game, amount);
  }
  C.addLog(game, p.name + ' pays ' + game.currency + amount + ' (' + reason + ').', 'money');
  if (p.money < 0) {
    if (!game.debtQueue) game.debtQueue = [];
    const existing = (game.debt && game.debt.playerId === p.id)
      ? game.debt
      : game.debtQueue.find(d => d.playerId === p.id);
    if (existing) {
      // already in the red: the shortfall just grows, one debt record per player
      existing.amount = -p.money;
      existing.creditorId = creditorId || existing.creditorId;
      existing.reason = reason;
    } else {
      const record = {
        playerId: p.id,
        // the real shortfall, not zero: the debt screen has to say what is owed
        amount: -p.money,
        creditorId: creditorId || null,
        reason,
        // clearing a debt ends the turn. Resuming on 'roll' handed a free extra
        // roll to anyone who went into the red on a double.
        resume: 'end'
      };
      // A collect-from-every-player card can put several players in the red
      // at once. The first debtor owns the debt screen; the rest queue
      // behind them instead of overwriting (and losing) each other's debt.
      if (game.debt) game.debtQueue.push(record);
      else game.debt = record;
    }
    C.addLog(game, p.name + ' is ' + game.currency + (-p.money) + ' in the red after ' + reason + '.', 'warn');
    C.setEvent(game, { kind: 'debt', playerId: p.id, amount: -p.money });
    // the debt screen owns the turn until it is settled: without this the
    // phase stayed on 'roll' and the player kept the dice after raising cash
    game.phase = 'debt';
    // with a turn timer on, the debt screen gets the same clock; running it
    // out bankrupts the debtor (see tick in lib/actions.js)
    C.setDeadline(game);
  }
  return true;
}

// Drop queue entries whose player is back at zero or above (or out), then
// promote the next debtor to the debt screen. Returns true when a debtor
// still owns the screen afterwards.
function advanceDebt(game) {
  if (!game.debtQueue) game.debtQueue = [];
  game.debtQueue = game.debtQueue.filter(d => {
    const p = C.getPlayer(game, d.playerId);
    return p && !p.bankrupt && p.money < 0;
  });
  for (const d of game.debtQueue) {
    const p = C.getPlayer(game, d.playerId);
    if (p) d.amount = -p.money;
  }
  if (game.debt) return true;
  if (!game.debtQueue.length) return false;
  game.debt = game.debtQueue.shift();
  game.phase = 'debt';
  C.setDeadline(game);
  const p = C.getPlayer(game, game.debt.playerId);
  if (p) {
    C.addLog(game, p.name + ' is ' + game.currency + game.debt.amount + ' in the red after ' + game.debt.reason + '.', 'warn');
    C.setEvent(game, { kind: 'debt', playerId: p.id, amount: game.debt.amount });
  }
  return true;
}

// The bill has already been paid (the balance went negative). Settling now
// just clears the red marker once the player is back at zero or above.
function settleDebt(game) {
  if (!game.debtQueue) game.debtQueue = [];
  // a queued debtor may have raised the cash before reaching the screen
  const before = game.debtQueue.length;
  advanceDebt(game);
  const d = game.debt;
  if (!d) return before > 0;
  const p = C.getPlayer(game, d.playerId);
  if (!p) { game.debt = null; return advanceDebt(game); }
  if (p.money < 0) { d.amount = -p.money; return false; }
  game.debt = null;
  if (advanceDebt(game)) return true;
  // The turn player went bankrupt while someone else's debt owned the screen:
  // game.turn already points at the next solvent player, whose fresh turn
  // starts now instead of inheriting the bankrupt player's end phase.
  if (game.advanceAfterDebt) { C.beginTurn(game); return true; }
  // Settling a debt ends the turn, whatever the phase was: a debt raised after
  // a roll used to leave the phase on 'roll', which handed back the dice.
  if (['debt', 'roll', 'buy', 'jail'].indexOf(game.phase) !== -1) {
    game.phase = d.resume === 'roll' ? 'roll' : 'end';
    C.setDeadline(game);
  }
  return true;
}

// Transfer used by card effects. Confirmed rule: the card executes first
// and the payer goes into the red, then mortgages/trades to recover — the
// same debt window rent opens, never instant bankruptcy. So this is just
// charge() with a player as creditor.
function payPlayer(game, from, to, amount) {
  charge(game, from, amount, to.id, 'card');
  return from.money >= 0;
}

function sendToJail(game, p, reason) {
  const from = p.pos;
  const jailTile = typeof game.jailTile === 'number' ? game.jailTile : 10;
  p.pos = jailTile;
  p.jail = true;
  p.jailTurns = 0;
  game.doublesThisTurn = 0;
  C.addLog(game, p.name + ' goes to Prison' + (reason ? ' (' + reason + ')' : '') + '.', 'warn');
  // a jump, not a walk: the token appears in Prison instead of strolling there,
  // and lastMove always agrees with the player's real position
  C.addMove(game, { playerId: p.id, from, to: jailTile, path: [jailTile], seq: ++game.seq, jump: true });
  C.setEvent(game, { kind: 'jail', playerId: p.id });
}

function moveTo(game, p, tileIdx, opts) {
  opts = opts || {};
  const len = boardLen(game);
  const from = p.pos;
  let path = [];
  let collectedGo = false;
  if (opts.backwards) {
    for (let k = 1; k <= opts.backwards; k++) path.push(((from - k) % len + len) % len);
    p.pos = path[path.length - 1];
  } else {
    const steps = ((tileIdx - from) % len + len) % len;
    for (let k = 1; k <= steps; k++) path.push((from + k) % len);
    p.pos = tileIdx;
    if (steps > 0 && (from + steps) >= len && opts.collectGo !== false) {
      p.money += game.goSalary;
      collectedGo = true;
      C.addLog(game, p.name + ' passes Start and collects ' + game.currency + game.goSalary + '.', 'money');
      C.setEvent(game, { kind: 'gopass', playerId: p.id });
    }
  }
  if (!path.length) path = [p.pos];
  C.addMove(game, { playerId: p.id, from, to: p.pos, path, seq: ++game.seq, collectedGo });
  // A card can send a player almost the whole way round ("Advance to Start"
  // from tile 7 is 33 tiles). The path is correct, but walking it tile by
  // tile reads as a lap of the board, so a card move is flagged to jump.
  if (opts.jump) game.lastMove.jump = true;
}

function moveBy(game, p, steps) {
  const len = boardLen(game);
  const from = p.pos;
  const to = (from + steps) % len;
  const path = [];
  for (let k = 1; k <= steps; k++) path.push((from + k) % len);
  p.pos = to;
  let collectedGo = false;
  if (from + steps >= len) {
    p.money += game.goSalary;
    collectedGo = true;
    C.addLog(game, p.name + ' passes Start and collects ' + game.currency + game.goSalary + '.', 'money');
    C.setEvent(game, { kind: 'gopass', playerId: p.id });
  }
  C.addMove(game, { playerId: p.id, from, to, path, seq: ++game.seq, collectedGo });
  return to;
}

// Bankruptcy is one transaction, voluntary or forced (v7.6): token off,
// removed from the turn order, every property back to the board unowned
// with buildings removed and mortgages cleared, and the turn advanced if
// it was theirs. Every bankruptcy ends pending trades and withdraws any
// auction bid: a debtor can go bankrupt voluntarily mid-auction (v7.8),
// and leaving them in the participant list made the auction run its full
// clock before awarding (Jeremy review). Voluntary
// bankruptcy pays nobody: cash is zeroed, never handed to a creditor or the
// pot. Forced bankruptcy keeps the older settlement: real cash still held
// goes to the creditor (or the pot), a shortfall is written off because
// charge() already paid the creditor in full when the bill landed.
function bankrupt(game, p, creditorId, opts) {
  if (!p || p.bankrupt) return false;
  opts = opts || {};
  const voluntary = !!opts.voluntary;
  const away = !!opts.away;
  const phaseBefore = game.phase;
  const orderIdx = game.order.indexOf(p.id);
  const wasCurrent = orderIdx !== -1 && game.turn === orderIdx;
  const wasDebtor = !!((game.debt && game.debt.playerId === p.id) ||
    (game.debtQueue || []).some(d => d.playerId === p.id));

  p.bankrupt = true;
  p.jail = false;
  p.jailTurns = 0;
  p.skipNextTurn = false;
  p.getOutCards = 0;

  // Removed from the turn order. If they were current, game.turn now points
  // at the next solvent player (the slot they vacated); if they sat before
  // the current player, the index shifts back so the same player stays up.
  if (orderIdx !== -1) {
    game.order = game.order.filter(id => id !== p.id);
    if (game.order.length) {
      if (orderIdx < game.turn) game.turn -= 1;
      else if (wasCurrent) game.turn = orderIdx % game.order.length;
    } else {
      game.turn = 0;
    }
  }

  // Confirmed rule: a bankrupt player's property does NOT pass to the
  // creditor. It goes back to the board unowned, exactly as at the start, and
  // anyone can land on it and buy it. Buildings are removed with it, with
  // no payout for buildings or mortgages.
  for (const t of game.tiles) {
    if (t.owner !== p.id) continue;
    t.owner = null;
    t.houses = 0;
    t.mortgaged = false;
  }

  const creditor = !voluntary && creditorId ? C.getPlayer(game, creditorId) : null;
  const cash = Math.max(0, p.money);
  const shortfall = Math.max(0, -p.money);
  p.money = 0;
  if (away) {
    if (cash > 0) C.addToPot(game, cash);
    C.addLog(game, p.name + ' was bankrupted for being away.', 'bankrupt-away');
  } else if (voluntary) {
    C.addLog(game, p.name + ' went bankrupt voluntarily. Every property goes back to the board unowned.',
      'bankrupt-voluntary');
  } else if (creditor && cash > 0) {
    creditor.money += cash;
    C.addLog(game, p.name + ' is bankrupt. ' + game.currency + cash + ' cash goes to ' + creditor.name +
      ', and every property goes back to the board unowned.', 'warn');
  } else if (creditor && shortfall > 0) {
    C.addLog(game, p.name + ' is bankrupt. ' + creditor.name + ' was already paid in full; the ' +
      game.currency + shortfall + ' shortfall is written off, and every property goes back to the board unowned.', 'warn');
  } else {
    if (cash > 0) C.addToPot(game, cash);
    C.addLog(game, p.name + ' is bankrupt.' + (shortfall > 0
      ? ' The ' + game.currency + shortfall + ' shortfall is written off.'
      : '') + ' Their property goes back to the board unowned.', 'warn');
  }

  if (game.pendingBuy && game.pendingBuy.playerId === p.id) game.pendingBuy = null;
  if (game.debt && game.debt.playerId === p.id) game.debt = null;
  if (game.debtQueue) game.debtQueue = game.debtQueue.filter(d => d.playerId !== p.id);
  {
    for (const t of game.trades) {
      if (t.status === 'pending' && (t.fromId === p.id || t.toId === p.id)) {
        t.status = 'declined';
        t.doneAt = Date.now();
      }
    }
  }

  // Auction bid withdrawn: drop every bid they made and restore the next
  // highest remaining bid as the leader, instead of wiping the auction back
  // to zero. Passed players stay passed.
  let settleAuction = false;
  if (game.auction) {
    const a = game.auction;
    a.active = (a.active || []).filter(id => id !== p.id);
    a.passed = (a.passed || []).filter(id => id !== p.id);
    if (Array.isArray(a.bids)) {
      a.bids = a.bids.filter(b => b.playerId !== p.id &&
        !(C.getPlayer(game, b.playerId) || {}).bankrupt);
      const top = a.bids.length ? a.bids[a.bids.length - 1] : null;
      a.high = top ? top.amount : 0;
      a.highBidder = top ? top.playerId : null;
    } else if (a.highBidder === p.id) {
      a.high = 0;
      a.highBidder = null;
    }
    // Give the table a fresh window to answer a withdrawn leading bid.
    if (a.active.length > 1) a.endsAt = Date.now() + 10000;
    settleAuction = a.active.length === 0 ||
      (a.active.length === 1 && a.highBidder === a.active[0]);
  }

  C.setEvent(game, { kind: 'bankrupt', playerId: p.id, voluntary, away });
  if (C.checkWin(game)) return true;

  if (game.auction) {
    if (settleAuction) finalizeAuction(game);
    return true;
  }
  // Another debtor queued behind them gets the screen. If the bankrupt
  // player was current, the next solvent player's turn starts when the
  // debt clears (settleDebt), not underneath the debt screen.
  if (advanceDebt(game)) {
    if (wasCurrent) game.advanceAfterDebt = true;
    return true;
  }
  if (wasCurrent) {
    C.beginTurn(game);
  } else if (phaseBefore === 'debt' && wasDebtor) {
    // A non-current debtor went bankrupt: the current player's interrupted
    // turn ends rather than handing back the dice.
    game.phase = 'end';
    C.setDeadline(game);
  } else if (phaseBefore === 'buy' && !game.pendingBuy) {
    game.phase = 'end';
    C.setDeadline(game);
  }
  return true;
}

// Confirmed rule: disconnecting while in debt is automatic bankruptcy —
// the table does not wait on a debtor who closed the tab. Returns true
// when the disconnect bankrupted the player.
function handleDisconnect(game, playerId) {
  const p = C.getPlayer(game, playerId);
  if (!p || p.bankrupt || game.winner) return false;
  const inDebt = p.money < 0 ||
    (game.debt && game.debt.playerId === p.id) ||
    (game.debtQueue || []).some(d => d.playerId === p.id);
  if (!inDebt) return false;
  const record = (game.debt && game.debt.playerId === p.id)
    ? game.debt
    : (game.debtQueue || []).find(d => d.playerId === p.id);
  C.addLog(game, p.name + ' disconnected while in debt.', 'warn');
  bankrupt(game, p, record ? record.creditorId : null);
  return true;
}

const DECK_LABEL = { treasure: 'Treasure', surprise: 'Surprise' };

function drawCard(game, p, deckKey) {
  const deck = game.decks[deckKey];
  const card = deck.shift();
  deck.push(card);
  const label = DECK_LABEL[deckKey] || deckKey;
  C.addLog(game, p.name + ' draws ' + label + ': ' + card.text, 'card');
  C.setEvent(game, { kind: 'card', playerId: p.id, deck: deckKey, text: card.text });
  applyEffect(game, p, card.effect, 0);
}

function applyEffect(game, p, effect, depth) {
  if (!effect || depth > 4) return;
  switch (effect.kind) {
    case 'collect':
      C.money(game, p, effect.amount, 'card');
      break;
    case 'pay':
      charge(game, p, effect.amount, null, 'card');
      break;
    case 'move':
      moveTo(game, p, effect.tile, { collectGo: true, jump: true });
      landOn(game, p, game.dice ? game.dice.total : 7, depth + 1);
      // Confirmed rule: being sent to Vacation skips that player's turn.
      if (game.tiles[effect.tile].type === 'vacation' && !game.debt && !game.winner) {
        // the card ends the turn, doubles or not: clear the flag that would
        // otherwise hand the dice back
        if (game.dice) game.dice.doubles = false;
        game.phase = 'end';
        C.setDeadline(game);
      }
      break;
    case 'back':
      moveTo(game, p, 0, { backwards: effect.steps, jump: true });
      landOn(game, p, game.dice ? game.dice.total : 7, depth + 1);
      break;
    case 'jail':
      sendToJail(game, p, 'card');
      C.afterLanding(game, p);
      break;
    case 'jailCard':
      p.getOutCards += 1;
      C.addLog(game, p.name + ' keeps a Get out of Prison free card.', 'card');
      break;
    case 'nearest': {
      const targetKind = effect.type;
      const len = boardLen(game);
      let idx = p.pos;
      for (let k = 1; k <= len; k++) {
        const cand = (p.pos + k) % len;
        if (game.tiles[cand].type === targetKind) { idx = cand; break; }
      }
      if (game.tiles[idx].type !== targetKind) break; // board has none; map validation prevents this
      moveTo(game, p, idx, { collectGo: true, jump: true });
      const tile = game.tiles[idx];
      if (tile.owner && tile.owner !== p.id) {
        const roll = 1 + Math.floor(Math.random() * 6) + 1 + Math.floor(Math.random() * 6);
        const rent = rentFor(game, tile, roll, {
          doubleRent: !!effect.doubleRent,
          utilityMultiplier: effect.multiplier
        });
        C.addLog(game, p.name + ' lands on ' + tile.name + ' and owes ' + game.currency + rent.amount + '.', 'info');
        C.setEvent(game, { kind: 'rent', playerId: p.id, toId: tile.owner, tileIdx: tile.i, amount: rent.amount });
        charge(game, p, rent.amount, tile.owner, 'rent on ' + tile.name);
      } else if (!tile.owner && tile.price) {
        game.pendingBuy = { tileIdx: idx, playerId: p.id, price: tile.price };
        game.phase = 'buy';
        C.setDeadline(game);
        return;
      }
      break;
    }
    case 'each': {
      const others = C.alive(game).filter(o => o.id !== p.id);
      for (const o of others) {
        if (effect.amount > 0) payPlayer(game, o, p, effect.amount);
        else payPlayer(game, p, o, -effect.amount);
      }
      if (effect.amount > 0) C.addLog(game, p.name + ' collects ' + game.currency + effect.amount + ' from each player.', 'money');
      else C.addLog(game, p.name + ' pays ' + game.currency + (-effect.amount) + ' to each player.', 'money');
      break;
    }
    case 'repairs': {
      // Real Richup values (Hatem, 2026-12-23): flat $20 per house,
      // $25 per hotel. No scaling, no rounding.
      let houses = 0, hotels = 0;
      for (const t of game.tiles) {
        if (t.owner !== p.id || !t.houses) continue;
        if (t.houses === 5) hotels += 1;
        else houses += t.houses;
      }
      const houseBill = houses * effect.perHouse;
      const hotelBill = hotels * effect.perHotel;
      const total = houseBill + hotelBill;
      C.addLog(game, p.name + ' pays House repairs: ' + houses + ' houses (' +
        game.currency + houseBill + ') + ' + hotels + ' hotels (' +
        game.currency + hotelBill + ') = ' + game.currency + total + '.', 'info');
      // charge() opens the debt window before any bankruptcy, always
      if (total > 0) charge(game, p, total, null, 'House repairs');
      break;
    }
  }
}

function landOn(game, p, diceTotal, depth) {
  const tile = game.tiles[p.pos];
  C.addLog(game, p.name + ' lands on ' + tile.name + '.', 'info');
  switch (tile.type) {
    case 'go': {
      // Passing Start (finishing a lap) pays the lap salary, which moveBy/moveTo
      // already paid. Landing exactly on Start is worth more than a lap:
      // 300 by dice, and 200 + 300 when a card sends you there.
      const fromCard = (depth || 0) > 0;
      const landBonus = game.goLanding || 300;
      const alreadyPaidLap = !!(game.lastMove && game.lastMove.collectedGo);
      if (fromCard) {
        C.money(game, p, landBonus, 'landing on Start');
      } else if (alreadyPaidLap) {
        C.money(game, p, Math.max(0, landBonus - game.goSalary), 'landing on Start');
      } else {
        C.money(game, p, landBonus, 'landing on Start');
      }
      break;
    }
    case 'jail':
      C.addLog(game, p.name + ' is just passing by the prison.', 'info');
      break;
    case 'vacation':
      // Great's rule (2026-12-23): sitting at Om Zakaria skips your next
      // turn. The flag is consumed in nextTurn; afterLanding ends this
      // turn even on doubles while the flag is set.
      p.skipNextTurn = true;
      if (game.settings.vacationCash && game.pot > 0) {
        C.addLog(game, p.name + ' collects the ' + game.currency + game.pot + ' pot at Om Zakaria and will skip their next turn.', 'money');
        p.money += game.pot;
        game.pot = 0;
      } else {
        C.addLog(game, p.name + ' takes a break at Om Zakaria and will skip their next turn.', 'info');
      }
      break;
    case 'refund':
      // Tax Refund pays the player; it is not a tax and not a card
      p.money += tile.amount;
      C.addLog(game, p.name + ' collects ' + game.currency + tile.amount + ' (' + tile.name + ').', 'money');
      C.setEvent(game, { kind: 'refund', playerId: p.id, amount: tile.amount });
      break;
    case 'gotojail':
      sendToJail(game, p, 'landed on Go to Prison');
      break;
    case 'tax': {
      const amount = tile.percent
        ? Math.max(0, Math.round(p.money * tile.percent / 100))
        : tile.amount;
      C.addLog(game, p.name + ' pays ' + tile.name + ': ' + game.currency + amount + '.', 'info');
      charge(game, p, amount, null, tile.name);
      break;
    }
    case 'treasure':
      drawCard(game, p, 'treasure');
      break;
    case 'surprise':
      drawCard(game, p, 'surprise');
      break;
    case 'property':
    case 'airport':
    case 'utility': {
      if (!tile.owner) {
        // Always offer the buy while the player stands on the tile, even
        // short of cash (Great, 2026-12-23): affordability is rechecked
        // live, so mortgaging/trading during the same turn unlocks Buy.
        // Declining is what starts the auction / ends the turn.
        game.pendingBuy = { tileIdx: tile.i, playerId: p.id, price: tile.price };
        game.phase = 'buy';
        C.setDeadline(game);
        C.addLog(game, p.name + ' may buy ' + tile.name + ' for ' + game.currency + tile.price + '.', 'info');
        C.setEvent(game, { kind: 'buy', playerId: p.id, tileIdx: tile.i });
        return;
      }
      if (tile.owner === p.id) {
        C.addLog(game, p.name + ' already owns ' + tile.name + '.', 'info');
        break;
      }
      if (tile.mortgaged) {
        C.addLog(game, tile.name + ' is mortgaged, no rent is due.', 'info');
        break;
      }
      const owner = C.getPlayer(game, tile.owner);
      if (game.settings.noRentInPrison && owner.jail) {
        C.addLog(game, owner.name + ' is in prison, so no rent is collected.', 'info');
        break;
      }
      const rent = rentFor(game, tile, diceTotal);
      C.setEvent(game, { kind: 'rent', playerId: p.id, toId: tile.owner, tileIdx: tile.i, amount: rent.amount });
      charge(game, p, rent.amount, tile.owner, 'rent on ' + tile.name + (rent.note ? ' (' + rent.note + ')' : ''));
      break;
    }
  }
  C.afterLanding(game, p);
}

function startAuction(game, tileIdx) {
  const tile = game.tiles[tileIdx];
  game.auction = {
    tileIdx,
    turnPlayerId: C.currentPlayer(game).id,
    high: 0,
    highBidder: null,
    bids: [],
    extensions: 0,
    passed: [],
    active: C.alive(game).map(p => p.id),
    // ~10s for a first bid, Richup-style; each bid resets the same window
    // (AUCTION_WINDOW_MS in lib/actions.js)
    endsAt: Date.now() + 10000
  };
  game.pendingBuy = null;
  game.phase = 'auction';
  game.deadline = null;
  C.addLog(game, 'Auction started for ' + tile.name + ' (list price ' + game.currency + tile.price + ').', 'auction');
  C.setEvent(game, { kind: 'auction', tileIdx });
}

function finalizeAuction(game) {
  const a = game.auction;
  if (!a) return;
  const tile = game.tiles[a.tileIdx];
  const winner = a.highBidder ? C.getPlayer(game, a.highBidder) : null;
  if (winner && !winner.bankrupt && a.high > 0) {
    winner.money -= a.high;
    tile.owner = winner.id;
    C.addLog(game, winner.name + ' wins the auction for ' + tile.name + ' at ' + game.currency + a.high + '.', 'auction');
    C.setEvent(game, { kind: 'auctionwon', playerId: winner.id, tileIdx: tile.i, amount: a.high });
  } else {
    C.addLog(game, 'No bids for ' + tile.name + '. It stays with the bank.', 'auction');
  }
  const turnPlayerId = a.turnPlayerId;
  game.auction = null;
  if (C.checkWin(game)) return;
  if (game.debt || (game.debtQueue && game.debtQueue.length)) {
    if (advanceDebt(game)) return;
  }
  const turnPlayer = turnPlayerId ? C.getPlayer(game, turnPlayerId) : C.currentPlayer(game);
  if (!turnPlayer || turnPlayer.bankrupt) {
    // The player whose decline opened the auction went bankrupt mid-auction:
    // game.turn already points at the next solvent player.
    C.beginTurn(game);
  } else {
    C.afterLanding(game, turnPlayer);
  }
}


module.exports = {
  rentFor, charge, settleDebt, advanceDebt, payPlayer, sendToJail, moveTo, moveBy,
  bankrupt, handleDisconnect, drawCard, landOn, startAuction, finalizeAuction, applyEffect, AIRPORT_RENT
};
