'use strict';

// The bot's side of a trade: a fair offer is accepted, a bad one refused, and
// the two cases that must never happen - a deal it cannot cover, or handing a
// rival a full set for nothing - are refused.
//
// Offers go through the engine's own tradeOffer action, so the tile indices
// are the ones the engine validates.
//
//   node test/bot-trade.js

const C = require('../lib/core');
const A = require('../lib/actions');
const Bots = require('../lib/bots');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) pass++;
  else { fail++; console.log('  FAIL ' + name + (extra === undefined ? '' : ' (' + extra + ')')); }
}

function game() {
  const g = C.createGame([
    { id: 'human', name: 'Hatem', color: '#7cf29a' },
    { id: 'bot', name: 'Ada', color: '#ffd166' }
  ], { startingCash: 5000, auction: false, mortgage: true, vacationCash: true, doubleRentFullSet: true, evenBuild: true, turnTimer: 0 }, 'world');
  g.players.forEach(p => { p.money = 5000; });
  return g;
}

const at = (g, t) => g.tiles.indexOf(t);

function makeOffer(g, payload) {
  g.turn = g.order.indexOf('human');
  g.phase = 'end';
  const r = A.applyAction(g, 'human', 'tradeOffer', payload);
  if (!r.ok) return { ok: false, error: r.error };
  g.turn = g.order.indexOf('bot');
  g.phase = 'end';
  return { ok: true, id: r.tradeId };
}

function botAnswer(g) {
  g.turn = g.order.indexOf('bot');
  g.phase = 'end';
  const act = Bots.nextAction(g, 'bot');
  return act && act.action === 'tradeRespond' ? act.payload.action : (act && act.action);
}

// 1. a fair offer: the human gives the dearer city and asks for the cheaper one
{
  const g = game();
  const props = g.tiles.filter(t => t.type === 'property');
  const dear = props.slice().sort((a, b) => b.price - a.price)[0];
  const cheap = props.filter(t => t.price < dear.price && t.group !== dear.group)[0];
  dear.owner = 'human'; cheap.owner = 'bot';
  const o = makeOffer(g, { toId: 'bot', giveProps: [at(g, dear)], wantProps: [at(g, cheap)], giveCash: 0, wantCash: 0 });
  check('a fair offer is created', o.ok === true, o.error);
  check('a fair offer is accepted', botAnswer(g) === 'accept', botAnswer(g));
}

// 2. a bad offer: the cheap city for the dear one, no cash
{
  const g = game();
  const props = g.tiles.filter(t => t.type === 'property');
  const dear = props.slice().sort((a, b) => b.price - a.price)[0];
  const cheap = props.filter(t => t.price < dear.price && t.group !== dear.group)[0];
  dear.owner = 'bot'; cheap.owner = 'human';
  const o = makeOffer(g, { toId: 'bot', giveProps: [at(g, cheap)], wantProps: [at(g, dear)], giveCash: 0, wantCash: 0 });
  check('a bad offer is created', o.ok === true, o.error);
  check('a bad offer is refused', botAnswer(g) === 'decline', botAnswer(g));
}

// 3. cash makes the same bad swap good
{
  const g = game();
  const props = g.tiles.filter(t => t.type === 'property');
  const dear = props.slice().sort((a, b) => b.price - a.price)[0];
  const cheap = props.filter(t => t.price < dear.price && t.group !== dear.group)[0];
  dear.owner = 'bot'; cheap.owner = 'human';
  const o = makeOffer(g, { toId: 'bot', giveProps: [at(g, cheap)], wantProps: [at(g, dear)], giveCash: dear.price * 2, wantCash: 0 });
  check('the cash offer is created', o.ok === true, o.error);
  check('the same swap is accepted once the cash covers it', botAnswer(g) === 'accept', botAnswer(g));
}

// 4. it never takes on cash it cannot cover
{
  const g = game();
  const props = g.tiles.filter(t => t.type === 'property');
  const dear = props.slice().sort((a, b) => b.price - a.price)[0];
  const cheap = props.filter(t => t.price < dear.price && t.group !== dear.group)[0];
  dear.owner = 'bot'; cheap.owner = 'human';
  C.getPlayer(g, 'bot').money = 40;
  const o = makeOffer(g, { toId: 'bot', giveProps: [at(g, cheap)], wantProps: [at(g, dear)], giveCash: 0, wantCash: 500 });
  const answer = o.ok ? botAnswer(g) : 'rejected by the engine';
  check('a deal it cannot cover is never accepted', answer !== 'accept', answer);
}

// 5. it does not hand a rival a full set for pocket change
{
  const g = game();
  const groups = {};
  g.tiles.forEach(t => { if (t.group) (groups[t.group] = groups[t.group] || []).push(t); });
  const set = Object.keys(groups).map(k => groups[k]).find(s => s.length >= 3);
  set[0].owner = 'human'; set[1].owner = 'human'; set[2].owner = 'bot';
  const o = makeOffer(g, { toId: 'bot', giveProps: [], wantProps: [at(g, set[2])], giveCash: 5, wantCash: 0 });
  check('the set offer is created', o.ok === true, o.error);
  check('completing a rival set for pocket change is refused', botAnswer(g) === 'decline', botAnswer(g));
}

// 6. with no offer on the table the bot just ends its turn
{
  const g = game();
  check('with no offer the bot ends its turn', botAnswer(g) === 'endTurn', botAnswer(g));
}

console.log(fail ? `bot trade: ${pass} passed, ${fail} failed` : `bot trade: ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
