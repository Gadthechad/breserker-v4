'use strict';

// The bot: plays complete games with six bots and checks the rules on every
// action. Same policy the server uses for real bot players (lib/bots.js), so
// what this proves about the engine is what the game actually does.
//
//   node test/fullgame.js                200 games, random seeds
//   node test/fullgame.js --games 500    more games
//   node test/fullgame.js --seed 12345   one reproducible run
//
// Exit code 1 on the first broken assertion, and the seed is printed so the
// failing game can be replayed.

const C = require('../lib/core');
const A = require('../lib/actions');
const P = require('../lib/play');
const Bots = require('../lib/bots');

const args = process.argv.slice(2);
function arg(name, dflt) {
  const i = args.indexOf('--' + name);
  return i === -1 ? dflt : Number(args[i + 1]);
}
const GAMES = arg('games', 200);
const SEED = arg('seed', 0);
const MAX_ACTIONS = arg('max-actions', 4000);

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

let checks = 0, failures = 0, firstFailure = null;
const seen = {};
function ok(cond, msg, extra) {
  checks++;
  if (cond) return true;
  failures++;
  seen[msg] = (seen[msg] || 0) + 1;
  if (!firstFailure) firstFailure = { msg, extra };
  return false;
}

function boardLen(game) { return game.tiles.length; }

function moneySum(game) {
  return game.players.reduce((s, p) => s + p.money, 0) + (game.pot || 0);
}

function playGame(seed, gameNo) {
  const rnd = mulberry32(seed);
  const real = Math.random;
  Math.random = rnd;
  try {
    const players = [];
    for (let i = 0; i < 6; i++) {
      players.push({ id: 'b' + i, name: Bots.BOT_NAMES[i], color: ['#7cf29a', '#ffd166', '#7ab8ff', '#ff8fb1', '#c9a4ff', '#8ee6c8'][i] });
    }
    const game = C.createGame(players, { startingCash: 1500, auction: true, mortgage: true, vacationCash: true, doubleRentFullSet: true, evenBuild: true }, 'world');
    let turns = 0, actions = 0, rollsThisTurn = 0, lastTurnKey = null, lastPlayerMoney = null;

    while (game.phase !== 'over' && actions < MAX_ACTIONS) {
      const cur = C.currentPlayer(game);
      const key = cur.id + ':' + game.turn;
      if (key !== lastTurnKey) {
        lastTurnKey = key;
        rollsThisTurn = 0;
        turns++;
      }

      const othersAllSkipping = game.order
        .filter(id => id !== cur.id)
        .every(id => { const p = C.getPlayer(game, id); return p && p.skipNextTurn; });
      const before = {
        logId: game.log.length ? game.log[game.log.length - 1].id : 0,
        money: moneySum(game),
        pos: game.players.map(p => p.pos),
        phase: game.phase
      };
      let act = Bots.nextAction(game, cur.id);
      let actor = cur.id;
      if (!act) {
        // an auction can be waiting on someone other than the player whose
        // turn it is, so look for the next bot with something legal to do
        for (const other of game.players) {
          const a = Bots.nextAction(game, other.id);
          if (a) { act = a; actor = other.id; break; }
        }
      }
      if (!act) { ok(false, 'a bot always has an action', { phase: game.phase, player: cur.name }); break; }
      const res = A.applyAction(game, actor, act.action, act.payload || {});
      ok(res && res.ok, 'the engine accepts the bot action', { action: act.action, error: res && res.error, phase: before.phase, actor });
      actions++;
      if (act.action === 'roll') rollsThisTurn++;

      // ---- positions: legal, and only where a move can put them ----
      game.players.forEach((p, i) => {
        ok(Number.isInteger(p.pos) && p.pos >= 0 && p.pos < boardLen(game), 'position is a real tile', { pos: p.pos, player: p.name });
        if (p.pos !== before.pos[i]) {
          const moved = game.lastMove && game.lastMove.playerId === p.id;
          ok(moved, 'a player only moves on their own move', { player: p.name, from: before.pos[i], to: p.pos });
          if (moved) {
            const mv = game.lastMove;
            ok(mv.to === p.pos, 'the move ends where the player is', { to: mv.to, pos: p.pos });
            ok(mv.path.length >= 1 && mv.path.length < boardLen(game) + 1, 'the path is a real length', { len: mv.path.length });
            const n = boardLen(game);
            let forward = true, backward = true;
            for (let k = 0; k < mv.path.length; k++) {
              if (mv.path[k] !== (mv.from + k + 1) % n) forward = false;
              if (mv.path[k] !== ((mv.from - k - 1) % n + n) % n) backward = false;
              ok(mv.path[k] >= 0 && mv.path[k] < n, 'every path step is a tile', { step: mv.path[k] });
            }
            ok(forward || backward || mv.jump, 'the path walks tile by tile from the start', { from: mv.from, path: mv.path.slice(0, 5) });
            ok(mv.path[mv.path.length - 1] === p.pos, 'the path ends on the player', { last: mv.path[mv.path.length - 1], pos: p.pos });
          }
        }
      });

      // ---- money: never appears or vanishes without a line in the log ----
      const after = moneySum(game);
      if (after !== before.money) {
        ok((game.log.length ? game.log[game.log.length - 1].id : 0) > before.logId, 'money only moves with a log line', { before: before.money, after, phase: before.phase, action: act.action, who: cur.name, delta: after - before.money });
      }
      ok((game.log.length ? game.log[game.log.length - 1].id : 0) >= before.logId, 'the log never goes backwards');
      const newest = game.log[game.log.length - 1];
      if (newest) {
        ok(typeof newest.text === 'string' && newest.text.length > 0, 'every log line has text');
        ok(newest.text.indexOf('undefined') === -1 && newest.text.indexOf('NaN') === -1, 'no log line leaks a bad value', { text: newest.text });
      }

      // ---- the turn advances, and doubles never buy more than two extra rolls ----
      // three doubles in a row is the cap; a roll that gets a player out of
      // Prison does not count toward it, so a turn can hold one more
      ok(game.doublesThisTurn <= 3, 'doubles never count past three', { doubles: game.doublesThisTurn, player: cur.name });
      ok(rollsThisTurn <= 4, 'a turn holds at most three rolls plus a Prison escape', { rolls: rollsThisTurn, player: cur.name });
      if (game.doublesThisTurn >= 3) {
        ok(cur.jail, 'three doubles sends the roller to Prison', { phase: game.phase, doubles: game.doublesThisTurn });
      }
      if (act.action === 'endTurn') {
        const next = C.currentPlayer(game);
        // Om Zakaria: if every other solvent player is skipping, the turn
        // legitimately comes back to the same player.
        ok(next.id !== cur.id || game.phase === 'over' || othersAllSkipping,
          'ending a turn moves to the next player', { was: cur.name, now: next.name, othersAllSkipping });
      }
      // A skipped table can hand the turn straight back to the same player
      // at the same order index, so the turn key alone does not spot the
      // new turn; ending a turn always starts the roll count again.
      if (act.action === 'endTurn') { rollsThisTurn = 0; lastTurnKey = null; }
      lastPlayerMoney = game.players.map(p => p.money);
    }

    ok(game.phase === 'over' || actions >= MAX_ACTIONS, 'the game reaches an end', { phase: game.phase, actions });
    return { turns, actions, ended: game.phase === 'over' };
  } finally {
    Math.random = real;
  }
}

const started = Date.now();
let totalTurns = 0, totalActions = 0, played = 0, ended = 0;
const baseSeed = SEED || 1;
for (let g = 0; g < GAMES; g++) {
  const seed = baseSeed + g;
  const before = failures;
  const r = playGame(seed, g);
  played++;
  totalTurns += r.turns;
  totalActions += r.actions;
  if (r.ended) ended++;
  if (failures > before) {
    console.log('FAILED on seed ' + seed + ': ' + firstFailure.msg + '  ' + JSON.stringify(firstFailure.extra));
    break;
  }
  if (g % 25 === 0) process.stdout.write('.');
}
console.log('');
const secs = ((Date.now() - started) / 1000).toFixed(1);
console.log('bot: ' + played + ' games (' + ended + ' played to a winner), ' + totalTurns + ' turns, ' + totalActions + ' actions, ' +
  checks + ' assertions, ' + failures + ' failures, seeds ' + baseSeed + '-' + (baseSeed + played - 1) + ', ' + secs + 's');
if (failures) {
  console.log('first failure: ' + JSON.stringify(firstFailure));
  console.log('by kind: ' + JSON.stringify(seen));
  process.exit(1);
}
