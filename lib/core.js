'use strict';

const Maps = require('./maps');

const DEFAULT_SETTINGS = {
  startingCash: 1500,
  doubleRentFullSet: true,
  vacationCash: true,
  auction: false,
  noRentInPrison: true,
  mortgage: true,
  evenBuild: false,
  randomizeOrder: false,
  turnTimer: 0
};

const CASH_PRESETS = [1000, 1500, 2000, 2500, 3000, 5000, 10000];
const TIMER_PRESETS = [0, 30, 60, 120];

const GO_TILE = 0;
// Corner positions come from the map (40-square boards: jail 10, vacation
// 20, go-to-prison 30; World Wonders: 3, 6, 9). See createGame.

function normalizeSettings(raw) {
  const s = Object.assign({}, DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return s;
  const cash = Number(raw.startingCash);
  if (Number.isFinite(cash)) s.startingCash = Math.max(100, Math.min(100000, Math.round(cash / 100) * 100));
  for (const k of ['doubleRentFullSet', 'vacationCash', 'auction', 'noRentInPrison', 'mortgage', 'evenBuild', 'randomizeOrder']) {
    if (typeof raw[k] === 'boolean') s[k] = raw[k];
  }
  const t = Number(raw.turnTimer);
  if (TIMER_PRESETS.indexOf(t) !== -1) s.turnTimer = t;
  return s;
}

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

function createGame(lobbyPlayers, rawSettings, mapId) {
  const map = Maps.get(mapId);
  const settings = normalizeSettings(rawSettings);
  // A board can carry its own economy (World Wonders starts at $15,000):
  // unless the host explicitly picked a starting cash, the map's wins.
  if (!(rawSettings && Number.isFinite(Number(rawSettings.startingCash)))) {
    settings.startingCash = map.startingCash;
  }
  const players = lobbyPlayers.map(p => ({
    id: p.id,
    name: p.name,
    color: p.color,
    character: p.character || null,
    money: settings.startingCash,
    pos: GO_TILE,
    jail: false,
    jailTurns: 0,
    skipNextTurn: false,
    getOutCards: 0,
    bankrupt: false,
    bot: !!p.bot,
    awayStrikes: 0,
    awayGrantUsed: false
  }));
  const tiles = map.tiles.map(t => Object.assign({}, t, { owner: null, houses: 0, mortgaged: false }));
  let order = players.map(p => p.id);
  if (settings.randomizeOrder) order = shuffle(order);

  const game = {
    mapId: map.id,
    mapName: map.name,
    currency: map.currency,
    goSalary: map.goSalary,
    goLanding: map.goLanding,
    jailFine: map.jailFine,
    tileCount: map.tileCount,
    corners: map.corners,
    jailTile: map.tiles.findIndex(t => t.type === 'jail'),
    vacationTile: map.tiles.findIndex(t => t.type === 'vacation'),
    winCondition: map.winCondition || null,
    groups: map.groups,
    settings,
    players,
    tiles,
    order,
    turn: 0,
    phase: 'roll',
    dice: null,
    doublesThisTurn: 0,
    log: [],
    pot: 0,
    auction: null,
    trades: [],
    debt: null,
    // further debtors waiting behind game.debt (a collect-from-every-player
    // card can put several players in the red at once); game.debt is always
    // the head of this queue while it is non-empty
    debtQueue: [],
    winner: null,
    pendingBuy: null,
    // The decks do not shuffle: they run in a fixed order and loop back to the
    // first card when they run out (see drawCard in lib/play.js).
    decks: {
      treasure: map.cards.treasure.slice(),
      surprise: map.cards.surprise.slice()
    },
    seq: 0,
    // a stable id for this game: the browser must be able to tell a new game
    // from the same game with a longer log
    gameId: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    lastEvent: null,
    events: [],
    lastMove: null,
    moves: [],
    deadline: null,
    deadlineSetAt: null,
    turnSerial: 1,
    timeoutCountedTurnSerial: 0,
    lastTurnActionAt: Date.now(),
    startedAt: Date.now()
  };

  addLog(game, map.name + ' board \u00b7 ' + players.length + ' players \u00b7 ' +
    map.currency + settings.startingCash + ' each.', 'system');
  addLog(game, currentPlayer(game).name + ' goes first.', 'turn');
  setDeadline(game);
  return game;
}

// ---------- helpers ----------

function addLog(game, text, kind) {
  game.log.push({ id: ++game.seq, text, kind: kind || 'info', at: Date.now() });
  if (game.log.length > 300) game.log.splice(0, game.log.length - 300);
}

function setEvent(game, event) {
  game.lastEvent = Object.assign({ id: ++game.seq, at: Date.now() }, event);
  // One action can raise several events (a roll that lands on a tile also
  // offers a buy). Only the newest used to reach the browser, so the earlier
  // cues were lost. Keep a short history and let the client replay it.
  if (!game.events) game.events = [];
  game.events.push(game.lastEvent);
  if (game.events.length > 24) game.events.shift();
}

/* Every move from one action, in order. A single lastMove lost the dice move
   as soon as a card moved the same player again, so the browser only ever saw
   the last hop and the token jumped there. */
function addMove(game, move) {
  game.lastMove = move;
  if (!game.moves) game.moves = [];
  game.moves.push(move);
  if (game.moves.length > 24) game.moves.shift();
  return move;
}

function getPlayer(game, id) {
  return game.players.find(p => p.id === id) || null;
}

function currentPlayer(game) {
  const id = game.order[game.turn];
  return getPlayer(game, id) || game.players[0];
}

function alive(game) {
  return game.players.filter(p => !p.bankrupt);
}

function ownedTiles(game, playerId) {
  return game.tiles.filter(t => t.owner === playerId);
}

function groupTiles(game, group) {
  return game.tiles.filter(t => t.type === 'property' && t.group === group);
}

function ownsFullSet(game, playerId, group) {
  const set = groupTiles(game, group);
  if (!set.length) return false;
  return set.every(t => t.owner === playerId);
}

function countKind(game, playerId, kind) {
  return game.tiles.filter(t => t.owner === playerId && t.type === kind).length;
}

function grantWindowSeconds(game) {
  const secs = game && game.settings ? Number(game.settings.turnTimer) || 0 : 0;
  return secs > 0 ? Math.max(10, secs / 4) : 0;
}

// A grant is for a player who has actually gone quiet, not for anyone who
// happens to be near the end of an ordinary turn: the player on the clock
// must have been idle at least half the preset as well as being inside
// the final grant window. Idle runs from the later of the deadline being
// set and that player's last successful action (or chat line) - the same
// clock the visible turn-timer pill uses.
function grantIdleSeconds(game) {
  const secs = game && game.settings ? Number(game.settings.turnTimer) || 0 : 0;
  return secs > 0 ? secs / 2 : 0;
}

function clockIdleMs(game, now) {
  const idleSince = Math.max(game.deadlineSetAt || 0, game.lastTurnActionAt || 0);
  return idleSince ? (now || Date.now()) - idleSince : 0;
}

function resetAway(p) {
  if (!p) return;
  p.awayStrikes = 0;
  p.awayGrantUsed = false;
}

function setDeadline(game) {
  const secs = game.settings.turnTimer;
  const timed = secs > 0 && ['roll', 'buy', 'end', 'jail', 'debt'].indexOf(game.phase) !== -1;
  game.deadline = timed ? Date.now() + secs * 1000 : null;
  game.deadlineSetAt = timed ? Date.now() : null;
}

function addToPot(game, amount) {
  if (!amount || amount <= 0) return;
  if (game.settings.vacationCash) game.pot += amount;
}

function money(game, player, delta, reason) {
  player.money += delta;
  if (delta < 0) addToPot(game, -delta);
  if (reason) {
    const sign = delta >= 0 ? '+' : '-';
    addLog(game, player.name + ' ' + (delta >= 0 ? 'collects' : 'pays') + ' ' + game.currency + Math.abs(delta) + ' (' + reason + ').', 'money');
  }
}

function totalWorth(game, player) {
  let worth = player.money;
  for (const t of ownedTiles(game, player.id)) {
    worth += t.mortgaged ? 0 : t.mortgage;
    if (t.houses > 0) worth += t.houses * t.houseCost * 0.5;
  }
  return Math.round(worth);
}

// ---------- turn flow ----------

function afterLanding(game, p) {
  // a player who went bankrupt on a card is not the current player any more
  if (p && p.bankrupt && !game.winner) {
    if (currentPlayer(game).id === p.id) nextTurn(game);
    return;
  }
  if (game.debt || game.auction || game.winner) return;
  if (game.pendingBuy) return;
  // Roll again only if THIS roll was doubles. doublesThisTurn is a running
  // count for the three-doubles rule and stays above zero for the rest of the
  // turn, so testing it here gave a free roll after every later roll too.
  // Leaving Prison on doubles does not buy an extra roll either.
  const rolledDoubles = !!(game.dice && game.dice.doubles && !game.dice.fromJail);
  // Landing on Om Zakaria ends this turn even on doubles; the skip itself
  // is consumed when the player's next turn would start (nextTurn).
  if (rolledDoubles && !p.jail && !p.skipNextTurn && game.doublesThisTurn < 3) {
    game.phase = 'roll';
  } else {
    game.phase = 'end';
  }
  setDeadline(game);
}

// Start the turn for whoever game.turn already points at. Bankruptcy removes
// a player from game.order and points game.turn at the next solvent player;
// this is the shared landing spot for that advance, an auction whose turn
// player went bankrupt, and a debt that outlived the turn player.
function beginTurn(game) {
  if (game.winner || !game.order.length) return;
  game.turnSerial = (game.turnSerial || 1) + 1;
  game.dice = null;
  game.doublesThisTurn = 0;
  game.pendingBuy = null;
  game.advanceAfterDebt = false;
  const n = game.order.length;
  game.turn = ((game.turn % n) + n) % n;
  // Consume Om Zakaria skips: landing on Vacation skips that player's NEXT
  // turn (Great, 2026-12-23). Each flag clears as it is consumed, so this
  // loop terminates; the cap only guards a corrupt state. Bankrupt players
  // are removed from order, but skip any stale entry defensively.
  for (let k = 0; k < n * 3; k++) {
    const cand = currentPlayer(game);
    if (cand.bankrupt) { game.turn = (game.turn + 1) % n; continue; }
    if (cand.skipNextTurn) {
      cand.skipNextTurn = false;
      addLog(game, cand.name + ' is at Om Zakaria and skips this turn.', 'info');
      game.turn = (game.turn + 1) % n;
      continue;
    }
    break;
  }
  const p = currentPlayer(game);
  // Safety net for a state saved before the three-tries rule: three failed
  // Prison turns means out, free, at the start of the next turn.
  if (p.jail && p.jailTurns >= 3) { p.jail = false; p.jailTurns = 0; }
  game.phase = p.jail ? 'jail' : 'roll';
  setDeadline(game);
  addLog(game, p.name + "'s turn.", 'turn');
}

function nextTurn(game) {
  if (game.winner || !game.order.length) return;
  game.turn = (game.turn + 1) % game.order.length;
  if (game.debt) {
    const owed = getPlayer(game, game.debt.playerId);
    if (!owed || owed.money >= 0) game.debt = null;
  }
  beginTurn(game);
}

function checkWin(game) {
  if (game.winner) return true;
  // World Wonders ending: own every wonder and the game stops on the spot,
  // however the last one arrived (buy, auction, trade, bankruptcy transfer).
  if (game.winCondition === 'all-properties') {
    const props = game.tiles.filter(t => t.price > 0);
    const ownerId = props.length && props[0].owner;
    if (ownerId && props.every(t => t.owner === ownerId)) {
      const w = getPlayer(game, ownerId);
      if (w && !w.bankrupt) {
        game.winner = w.id;
        game.phase = 'over';
        game.deadline = null;
        game.pendingBuy = null;
        game.auction = null;
        addLog(game, w.name + ' owns all ' + props.length + ' wonders and wins the game!', 'win');
        setEvent(game, { kind: 'gameover', playerId: w.id });
        return true;
      }
    }
  }
  const live = alive(game);
  if (live.length <= 1 && game.players.length > 1) {
    game.winner = live[0] ? live[0].id : null;
    game.phase = 'over';
    game.deadline = null;
    game.pendingBuy = null;
    game.auction = null;
    if (live[0]) {
      addLog(game, live[0].name + ' wins the game with ' + game.currency + live[0].money + '!', 'win');
      setEvent(game, { kind: 'gameover', playerId: live[0].id });
    }
    return true;
  }
  return false;
}

module.exports = {
  DEFAULT_SETTINGS, CASH_PRESETS, TIMER_PRESETS, normalizeSettings,
  createGame, addLog, setEvent, addMove, getPlayer, currentPlayer, alive, ownedTiles,
  groupTiles, ownsFullSet, countKind, setDeadline, grantWindowSeconds, grantIdleSeconds, clockIdleMs, resetAway, addToPot, money, totalWorth,
  afterLanding, beginTurn, nextTurn, checkWin,
  GO_TILE
};
