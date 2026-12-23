'use strict';

// Debt, rescue trades and bankruptcy settlement.
//
// The money model these tests pin down: charge() pays the creditor in full
// the moment the bill lands, even if that takes the payer below zero. The
// negative balance is the shortfall the payer still has to raise. So a
// player who owes $355 sits at -$355, the creditor already has the $355,
// and bankruptcy must not hand the creditor -$355 on top.
//
//   node test/debt-trade-bankruptcy.js

const C = require('../lib/core');
const P = require('../lib/play');
const A = require('../lib/actions');
const Bots = require('../lib/bots');

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) pass++;
  else { fail++; console.log('  FAIL ' + name + (extra === undefined ? '' : ' (' + extra + ')')); }
}
function game(ids) {
  return C.createGame((ids || ['a', 'b', 'c']).map(id => ({ id, name: id.toUpperCase(), color: '#fff' })), {}, 'world');
}
const total = g => g.players.reduce((sum, p) => sum + p.money, 0);
function aProp(g) { return g.tiles.find(t => t.price && t.type === 'property'); }

// 1. Bankruptcy to a player: creditor keeps the +355 they were already paid.
{
  const g = game();
  const [a, , c] = g.players;
  a.money = 0; c.money = 1000; g.turn = 0;
  P.charge(g, a, 355, 'c', 'rent');
  check('rent takes the payer to -355', a.money === -355, a.money);
  check('creditor is paid the 355 straight away', c.money === 1355, c.money);
  check('debt records the 355 shortfall', g.debt && g.debt.amount === 355, g.debt && g.debt.amount);
  const before = total(g);
  const r = A.applyAction(g, 'a', 'bankrupt', {});
  check('giving up is accepted', r.ok === true, r.error);
  check('creditor does NOT get -355 on bankruptcy', c.money === 1355, c.money);
  check('bankrupt balance is zeroed', a.money === 0 && a.bankrupt, a.money);
  check('only the written-off shortfall leaves the table total', total(g) === before + 355, before + ' -> ' + total(g));
  check('debt is cleared and the turn moves on', !g.debt && C.currentPlayer(g).id === 'b' && g.order.indexOf('a') === -1, JSON.stringify({ debt: g.debt, turn: g.turn, order: g.order }));
}

// 2. Bankruptcy to the bank: pot keeps what was charged, no negative transfer.
{
  const g = game();
  const [a] = g.players;
  a.money = 0; g.turn = 0;
  P.charge(g, a, 355, null, 'tax');
  check('bank charge feeds the vacation pot in full', g.pot === 355, g.pot);
  const r = A.applyAction(g, 'a', 'bankrupt', {});
  check('bankruptcy to the bank is accepted', r.ok === true, r.error);
  check('pot is unchanged by the write-off', g.pot === 355, g.pot);
  check('no player is docked the shortfall', g.players.every(p => p.money >= 0), g.players.map(p => p.money).join(','));
}

// 3. A debtor can be traded with and given money, out of turn, to rescue them.
{
  const g = game();
  const [a, b, c] = g.players;
  const prop = aProp(g); prop.owner = 'b';
  b.money = 0; c.money = 1000;
  g.turn = 1; // B's turn, and B is about to go into debt to C
  P.charge(g, b, 355, 'c', 'rent');
  check('debtor sits at -355 in the debt phase', b.money === -355 && g.phase === 'debt', b.money + '/' + g.phase);
  const before = total(g);
  // A is not the current player, but a rescue trade with the debtor is allowed.
  const offer = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [prop.i], giveCash: 400, wantCash: 0 });
  check('rescuer can offer cash to a debtor out of turn', offer.ok === true, offer.error);
  const accept = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  check('debtor can accept the rescue trade', accept.ok === true, accept.error);
  check('debtor received the cash and is out of debt', b.money === 45 && !g.debt, b.money);
  check('property moved to the rescuer', prop.owner === 'a', prop.owner);
  check('trade conserves money exactly', total(g) === before, before + ' -> ' + total(g));
  check('clearing the debt ends the debtor turn phase', g.phase === 'end', g.phase);
}

// 4. The debtor can offer their own property for cash; the other side answers
//    out of turn, and a pure cash gift to a debtor also works.
{
  const g = game();
  const [a, b] = g.players;
  const prop = aProp(g); prop.owner = 'a';
  a.money = -355; g.turn = 0; g.phase = 'debt';
  g.debt = { playerId: 'a', amount: 355, creditorId: 'c', reason: 'rent', resume: 'end' };
  const offer = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [prop.i], wantProps: [], giveCash: 0, wantCash: 355 });
  check('debtor offering a property for $0 of their own cash is valid', offer.ok === true, offer.error);
  const accept = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  check('the other player can answer a rescue offer out of turn', accept.ok === true, accept.error);
  check('debtor is back to exactly $0 and square', a.money === 0 && !g.debt, a.money);

  const g2 = game();
  const [a2, b2] = g2.players;
  a2.money = -100; g2.turn = 0; g2.phase = 'debt';
  g2.debt = { playerId: 'a', amount: 100, creditorId: null, reason: 'tax', resume: 'end' };
  const gift = A.applyAction(g2, 'b', 'tradeOffer', { toId: 'a', giveProps: [], wantProps: [], giveCash: 150, wantCash: 0 });
  check('a pure cash gift to a debtor can be offered', gift.ok === true, gift.error);
  const got = A.applyAction(g2, 'a', 'tradeRespond', { tradeId: gift.tradeId, action: 'accept' });
  check('a pure cash gift to a debtor can be accepted', got.ok === true && a2.money === 50 && b2.money === 1350, got.error || a2.money);
}

// 5. Genuinely invalid trades are still refused.
{
  const g = game();
  const [a, b] = g.players;
  const prop = aProp(g); prop.owner = 'b';
  a.money = -355; g.turn = 0; g.phase = 'debt';
  g.debt = { playerId: 'a', amount: 355, creditorId: 'c', reason: 'rent', resume: 'end' };
  check('debtor cannot offer cash they do not have',
    !A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 }).ok);
  check('nobody can demand cash a debtor does not have',
    !A.applyAction(g, 'b', 'tradeOffer', { toId: 'a', giveProps: [], wantProps: [], giveCash: 0, wantCash: 10 }).ok);
  check('cannot trade a property you do not own',
    !A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [prop.i], wantProps: [], giveCash: 0, wantCash: 10 }).ok);
  b.bankrupt = true;
  check('cannot trade with a bankrupt player',
    !A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [], giveCash: 0, wantCash: 0, giveCards: 1 }).ok);
  // Since v6 ordinary (non-debt) trades are any-time too, not just rescue
  // trades: b can offer while it is a's turn and no debt is open.
  const g2 = game();
  check('ordinary out-of-turn trade offers are allowed (v6 trade-anytime)',
    A.applyAction(g2, 'b', 'tradeOffer', { toId: 'a', giveProps: [], wantProps: [], giveCash: 10, wantCash: 0 }).ok === true);
}

// 6. Cash on both sides is judged net, the way it actually moves.
{
  const g = game();
  const [a, b] = g.players;
  a.money = 100; b.money = 100; g.turn = 0;
  const offer = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [], wantProps: [], giveCash: 500, wantCash: 450 });
  check('a two-way cash offer only needs the net in hand', offer.ok === true, offer.error);
  g.turn = 1; // ordinary trades are answered on the other player's turn
  const accept = A.applyAction(g, 'b', 'tradeRespond', { tradeId: offer.tradeId, action: 'accept' });
  check('net cash trade settles correctly', accept.ok === true && a.money === 50 && b.money === 150, a.money + '/' + b.money);
}

// 7. Paying a debt means getting back to $0, not holding the shortfall again.
{
  const g = game();
  const [a] = g.players;
  a.money = 0; g.turn = 0;
  P.charge(g, a, 355, 'b', 'rent');
  a.money = 10; // raised a little more than the shortfall
  check('view shows the remaining shortfall only', A.viewState(g).debt.amount === 0, A.viewState(g).debt.amount);
  const r = A.applyAction(g, 'a', 'payDebt', {});
  check('payDebt succeeds once the balance is square', r.ok === true && !g.debt && g.phase === 'end', r.error || g.phase);

  const g2 = game();
  const [a2] = g2.players;
  a2.money = -355; g2.phase = 'debt';
  g2.debt = { playerId: 'a', amount: 355, creditorId: 'b', reason: 'rent', resume: 'end' };
  a2.money = -100; // partially raised
  check('view tracks a partially raised debt', A.viewState(g2).debt.amount === 100, A.viewState(g2).debt.amount);
  check('payDebt still refuses while in the red', !A.applyAction(g2, 'a', 'payDebt', {}).ok);
  a2.money = 0;
  A.tick(g2);
  check('tick settles a square balance', !g2.debt, JSON.stringify(g2.debt));
}

// 8. Mortgaged property of a bankrupt player reverts clean; pending trades end.
{
  const g = game();
  const [a] = g.players;
  const prop = aProp(g); prop.owner = 'a'; prop.mortgaged = true; prop.houses = 0;
  a.money = -50; g.turn = 0; g.phase = 'debt';
  g.debt = { playerId: 'a', amount: 50, creditorId: 'b', reason: 'rent', resume: 'end' };
  g.trades.push({ id: 'tx', fromId: 'a', toId: 'b', giveProps: [prop.i], wantProps: [], giveCash: 0, wantCash: 10, status: 'pending', createdAt: Date.now() });
  A.applyAction(g, 'a', 'bankrupt', {});
  check('mortgaged property reverts unowned and unmortgaged', prop.owner === null && prop.mortgaged === false);
  check('pending trades with the bankrupt player are ended, not vanished',
    g.trades[0].status === 'declined' && !!g.trades[0].doneAt, g.trades[0].status);
}

// 9. Bots: a bot debtor accepts free money, and a bot answers a rescue offer.
{
  const g = game();
  const [a, b] = g.players;
  a.money = -355; g.turn = 0; g.phase = 'debt';
  g.debt = { playerId: 'a', amount: 355, creditorId: 'c', reason: 'rent', resume: 'end' };
  const offer = A.applyAction(g, 'b', 'tradeOffer', { toId: 'a', giveProps: [], wantProps: [], giveCash: 400, wantCash: 0 });
  check('rescue offer to a bot debtor is on the table', offer.ok === true, offer.error);
  const act = Bots.nextAction(g, 'a');
  check('bot debtor accepts money coming in', !!act && act.action === 'tradeRespond' && act.payload.action === 'accept', JSON.stringify(act));

  const g2 = game();
  const [a2] = g2.players;
  const prop = aProp(g2); prop.owner = 'a'; a2.money = -100; g2.turn = 0; g2.phase = 'debt';
  g2.debt = { playerId: 'a', amount: 100, creditorId: 'c', reason: 'rent', resume: 'end' };
  const offer2 = A.applyAction(g2, 'a', 'tradeOffer', { toId: 'b', giveProps: [prop.i], wantProps: [], giveCash: 0, wantCash: 120 });
  check('debtor offer to a bot is on the table', offer2.ok === true, offer2.error);
  const act2 = Bots.nextAction(g2, 'b');
  check('bot answers a rescue offer out of turn', !!act2 && act2.action === 'tradeRespond', JSON.stringify(act2));
}

// 10. Small related guards.
{
  const g = game();
  const [a] = g.players;
  a.money = -100;
  const tax = g.tiles.find(t => t.percent);
  a.pos = tax.i;
  P.landOn(g, a, 7, 0);
  check('percent tax on a negative balance charges nothing', a.money === -100, a.money);

  const g2 = game();
  const prop = aProp(g2); prop.owner = 'a';
  const offer = A.applyAction(g2, 'a', 'tradeOffer', { toId: 'b', giveProps: [prop.i, prop.i], wantProps: [], giveCash: 0, wantCash: 10 });
  check('duplicate properties in an offer are de-duplicated',
    offer.ok === true && g2.trades[0].giveProps.length === 1, JSON.stringify(g2.trades[0] && g2.trades[0].giveProps));
  g2.turn = 1;
  check('an ordinary offer can be withdrawn out of turn (trading is any-time)',
    A.applyAction(g2, 'a', 'tradeCancel', { tradeId: offer.tradeId }).ok === true);
}

console.log(fail ? `debt/trade/bankruptcy: ${pass} passed, ${fail} failed` : `debt/trade/bankruptcy: ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
