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
    if (full && game.settings.doubleRentFullSet) base = base * 2;
    return { amount: base, note: full ? game.groups[tile.group].name + ' set' : '' };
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
    game.debt = {
      playerId: p.id,
      // the real shortfall, not zero: the debt screen has to say what is owed
      amount: -p.money,
      creditorId: creditorId || null,
      reason,
      // clearing a debt ends the turn. Resuming on 'roll' handed a free extra
      // roll to anyone who went into the red on a double.
      resume: 'end'
    };
    C.addLog(game, p.name + ' is ' + game.currency + (-p.money) + ' in the red after ' + reason + '.', 'warn');
    C.setEvent(game, { kind: 'debt', playerId: p.id, amount: -p.money });
    // the debt screen owns the turn until it is settled: without this the
    // phase stayed on 'roll' and the player kept the dice after raising cash
    game.phase = 'debt';
    game.deadline = null;
  }
  return true;
}

// The bill has already been paid (the balance went negative). Settling now
// just clears the red marker once the player is back at zero or above.
function settleDebt(game) {
  const d = game.debt;
  if (!d) return false;
  const p = C.getPlayer(game, d.playerId);
  if (!p || p.money < 0) return false;
  game.debt = null;
  // Settling a debt ends the turn, whatever the phase was: a debt raised after
  // a roll used to leave the phase on 'roll', which handed back the dice.
  if (['debt', 'roll', 'buy', 'jail'].indexOf(game.phase) !== -1) {
    game.phase = d.resume === 'roll' ? 'roll' : 'end';
    C.setDeadline(game);
  }
  return true;
}

// Small transfer used by card effects; a player who cannot pay goes bankrupt.
function payPlayer(game, from, to, amount) {
  if (from.money >= amount) {
    from.money -= amount;
    to.money += amount;
    return true;
  }
  const paid = Math.max(0, from.money);
  from.money = 0;
  to.money += paid;
  C.addLog(game, from.name + ' cannot pay ' + game.currency + amount + ' and goes bankrupt.', 'warn');
  bankrupt(game, from, to.id);
  return false;
}

function sendToJail(game, p, reason) {
  const from = p.pos;
  p.pos = C.JAIL_TILE;
  p.jail = true;
  p.jailTurns = 0;
  game.doublesThisTurn = 0;
  C.addLog(game, p.name + ' goes to Prison' + (reason ? ' (' + reason + ')' : '') + '.', 'warn');
  // a jump, not a walk: the token appears in Prison instead of strolling there,
  // and lastMove always agrees with the player's real position
  C.addMove(game, { playerId: p.id, from, to: C.JAIL_TILE, path: [C.JAIL_TILE], seq: ++game.seq, jump: true });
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

// UNVERIFIED: what a bankrupt player's assets do (cash and property to the
// creditor, buildings cashed in at half) is our reconstruction.
// See VALUES-UNVERIFIED.md.
function bankrupt(game, p, creditorId) {
  if (p.bankrupt) return;
  p.bankrupt = true;
  const creditor = creditorId ? C.getPlayer(game, creditorId) : null;
  // Confirmed rule: a bankrupt player's property does NOT pass to the
  // creditor. It goes back to the board unowned, exactly as at the start, and
  // anyone can land on it and buy it. Buildings are removed with it.
  for (const t of game.tiles) {
    if (t.owner !== p.id) continue;
    t.owner = null;
    t.houses = 0;
    t.mortgaged = false;
  }
  const cash = p.money;
  p.money = 0;
  if (creditor) {
    creditor.money += cash;
    C.addLog(game, p.name + ' is bankrupt. ' + game.currency + cash + ' cash goes to ' + creditor.name +
      ', and every property goes back to the board unowned.', 'warn');
  } else {
    C.addLog(game, p.name + ' is bankrupt. Their property goes back to the board unowned.', 'warn');
  }
  if (game.debt && game.debt.playerId === p.id) game.debt = null;
  game.trades = game.trades.filter(t => t.status !== 'pending' || (t.fromId !== p.id && t.toId !== p.id));
  if (game.auction) {
    game.auction.active = game.auction.active.filter(id => id !== p.id);
  }
  C.setEvent(game, { kind: 'bankrupt', playerId: p.id });
  if (!C.checkWin(game)) {
    if (C.currentPlayer(game).id === p.id) {
      game.phase = 'end';
      C.setDeadline(game);
    }
  }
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
      } else if (!tile.owner && tile.price && p.money >= tile.price) {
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
      let houses = 0, hotels = 0;
      for (const t of game.tiles) {
        if (t.owner !== p.id) continue;
        if (t.houses === 5) hotels += 1;
        else houses += t.houses;
      }
      const total = houses * effect.perHouse + hotels * effect.perHotel;
      C.addLog(game, p.name + ' has ' + houses + ' houses and ' + hotels + ' hotels: ' + game.currency + total + ' in repairs.', 'info');
      if (total > 0) charge(game, p, total, null, 'repairs');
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
      if (game.settings.vacationCash && game.pot > 0) {
        C.addLog(game, p.name + ' collects the ' + game.currency + game.pot + ' vacation pot.', 'money');
        p.money += game.pot;
        game.pot = 0;
      } else {
        C.addLog(game, p.name + ' takes a vacation.', 'info');
      }
      break;
    case 'gotojail':
      sendToJail(game, p, 'landed on Go to Prison');
      break;
    case 'tax': {
      const amount = tile.percent
        ? Math.max(1, Math.round(p.money * tile.percent / 100))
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
        if (p.money >= tile.price) {
          game.pendingBuy = { tileIdx: tile.i, playerId: p.id, price: tile.price };
          game.phase = 'buy';
          C.setDeadline(game);
          C.addLog(game, p.name + ' may buy ' + tile.name + ' for ' + game.currency + tile.price + '.', 'info');
          C.setEvent(game, { kind: 'buy', playerId: p.id, tileIdx: tile.i });
          return;
        }
        C.addLog(game, p.name + ' cannot afford ' + tile.name + '.', 'warn');
        if (game.settings.auction) { startAuction(game, tile.i); return; }
        break;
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
    high: 0,
    highBidder: null,
    passed: [],
    active: C.alive(game).map(p => p.id),
    endsAt: Date.now() + 20000
  };
  game.pendingBuy = null;
  game.phase = 'auction';
  game.deadline = null;
  C.addLog(game, 'Auction started for ' + tile.name + ' (list price ' + game.currency + tile.price + ').', 'auction');
  C.setEvent(game, { kind: 'auction', tileIdx });
}

module.exports = {
  rentFor, charge, settleDebt, payPlayer, sendToJail, moveTo, moveBy,
  bankrupt, drawCard, landOn, startAuction, applyEffect, AIRPORT_RENT
};
