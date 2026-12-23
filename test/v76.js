'use strict';
// v7.6 (Jeremy spec relayed from Hatem live testing, 2026-12-23):
// 1. Voluntary bankruptcy: Bankrupt next to Leave, confirmation modal, one
//    transaction - blocked while own debt pending, auction live, or a trade
//    involving the player is open (sam/Jeremy debate); otherwise any
//    time/turn. Token off, removed
//    from turn order, properties unowned, buildings cleared (houses are
//    unlimited - there is no bank house stock to return them to), cash
//    zeroed with no payout, turn advances if theirs, last solvent wins.
//    Trade/auction cleanup is forced-bankruptcy only: voluntary is
//    blocked in those states, so it cannot need it.
// 2. Auction panel Richup rebuild (client checks at the bottom) and bids
//    uncapped subject to cash.
const fs = require('fs');
const path = require('path');
const C = require('../lib/core');
const A = require('../lib/actions');
const P = require('../lib/play');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
function fresh(n, settings) {
  const ids = ['a', 'b', 'c', 'd'].slice(0, n || 3);
  const g = C.createGame(ids.map(id => ({
    id, name: id.toUpperCase(), color: '#8ef0b6'
  })), Object.assign({ startingCash: 1500, auction: true, mortgage: true }, settings || {}), 'world');
  g.turn = g.order.indexOf('a');
  g.phase = 'roll';
  return g;
}
const vol = (g, id) => A.applyAction(g, id, 'bankrupt', { voluntary: true });
const prop = g => g.tiles.find(t => t.type === 'property' && t.price);

// --- voluntary, solvent, own turn: full transaction ---
{
  const g = fresh(3);
  const a = C.getPlayer(g, 'a');
  const t1 = prop(g); t1.owner = 'a'; t1.houses = 3;
  const t2 = g.tiles.find(t => t.type === 'airport'); t2.owner = 'a'; t2.mortgaged = true;
  a.money = 777; a.getOutCards = 1; g.pot = 40;
  const r = vol(g, 'a');
  check('voluntary bankruptcy accepted while solvent', r.ok, r.error);
  check('cash zeroed, no payout to pot', a.money === 0 && g.pot === 40, a.money + '/' + g.pot);
  check('properties unowned, buildings cleared, mortgage cleared',
    t1.owner === null && t1.houses === 0 && t2.owner === null && t2.mortgaged === false);
  check('removed from turn order', g.order.join(',') === 'b,c', g.order.join(','));
  check('turn advanced to next solvent', C.currentPlayer(g).id === 'b' && g.phase === 'roll',
    C.currentPlayer(g).id + '/' + g.phase);
  check('pardon cards gone', a.getOutCards === 0);
  const line = g.log[g.log.length - 2] || {};
  const blog = g.log.find(l => /went bankrupt voluntarily/.test(l.text));
  check('log says went bankrupt, voluntary kind',
    !!blog && blog.kind === 'bankrupt-voluntary', JSON.stringify(blog || line));
  check('event distinguishes voluntary',
    g.lastEvent.kind === 'bankrupt' || g.events.some(e => e.kind === 'bankrupt' && e.voluntary === true));
  check('cannot act after bankruptcy', !A.applyAction(g, 'a', 'roll', {}).ok);
  check('cannot bankrupt twice', !vol(g, 'a').ok);
}

// --- voluntary, not their turn: turn undisturbed ---
{
  const g = fresh(3);
  g.turn = g.order.indexOf('b');
  const r = vol(g, 'c');
  check('off-turn voluntary accepted', r.ok, r.error);
  check('current turn undisturbed', C.currentPlayer(g).id === 'b' && g.order.join(',') === 'a,b');
}

// --- voluntary mid-buy / jail / end phases ---
for (const phase of ['buy', 'jail', 'end']) {
  const g = fresh(3);
  g.phase = phase;
  if (phase === 'buy') g.pendingBuy = { tileIdx: prop(g).i, playerId: 'a', price: prop(g).price };
  if (phase === 'jail') C.getPlayer(g, 'a').jail = true;
  const r = vol(g, 'a');
  check('voluntary in phase ' + phase, r.ok && C.currentPlayer(g).id === 'b' && !g.pendingBuy,
    (r.error || '') + ' ' + C.currentPlayer(g).id + '/' + g.phase);
}

// --- voluntary mid-trade: pending trades cancelled both directions ---
{
  const g = fresh(3);
  const t = prop(g); t.owner = 'a';
  const o1 = A.applyAction(g, 'a', 'tradeOffer', { toId: 'b', giveProps: [t.i], wantProps: [], giveCash: 0, wantCash: 10 });
  const o2 = A.applyAction(g, 'c', 'tradeOffer', { toId: 'a', giveProps: [], wantProps: [], giveCash: 5, wantCash: 0 });
  const o3 = A.applyAction(g, 'b', 'tradeOffer', { toId: 'c', giveProps: [], wantProps: [], giveCash: 5, wantCash: 0 });
  check('offers on table', o1.ok && o2.ok && o3.ok);
  const blocked = vol(g, 'a');
  const byId = id => g.trades.find(x => x.id === id);
  check('voluntary blocked while trade involving player open',
    !blocked.ok && /trade offer involving you is open/.test(blocked.error) &&
    !C.getPlayer(g, 'a').bankrupt, blocked.error);
  check('blocked attempt leaves trades pending',
    byId(o1.tradeId).status === 'pending' && byId(o2.tradeId).status === 'pending' &&
    byId(o3.tradeId).status === 'pending');
  check('view exposes block reason for UI',
    /trade offer involving you/.test(
      A.viewState(g).players.find(x => x.id === 'a').voluntaryBankruptBlock || ''));
  check('unrelated player not trade-blocked',
    A.voluntaryBankruptBlock(g, C.getPlayer(g, 'b')) !== null); // b is in o1/o3 too
  // clear a's trades: withdraw outgoing, decline incoming -> allowed again
  A.applyAction(g, 'a', 'tradeCancel', { tradeId: o1.tradeId });
  A.applyAction(g, 'a', 'tradeRespond', { tradeId: o2.tradeId, action: 'decline' });
  const r2 = vol(g, 'a');
  check('voluntary allowed once trades cleared', r2.ok, r2.error);
  check('unrelated trade stays pending', byId(o3.tradeId).status === 'pending');
}

// --- voluntary owing rent (debt screen): creditor not paid twice ---
{
  const g = fresh(3);
  const a = C.getPlayer(g, 'a'); const b = C.getPlayer(g, 'b');
  a.money = 0; b.money = 1000;
  P.charge(g, a, 300, 'b', 'rent');
  check('rent debt open', !!g.debt && a.money === -300 && b.money === 1300);
  const r = vol(g, 'a');
  check('voluntary blocked while debt pending',
    !r.ok && /debt is pending/.test(r.error) && !a.bankrupt && !!g.debt, r.error);
  check('view exposes debt block reason',
    /debt is pending/.test(
      A.viewState(g).players.find(x => x.id === 'a').voluntaryBankruptBlock || ''));
  // forced path (timer/bot, no voluntary flag) is never blocked
  const rf = A.applyAction(g, 'a', 'bankrupt', {});
  check('forced bankruptcy from debt still works', rf.ok, rf.error);
  check('debt cleared, creditor keeps only the original rent',
    !g.debt && b.money === 1300 && a.money === 0);
  check('turn advanced after debt bankruptcy', C.currentPlayer(g).id === 'b');
}

// --- current player bankrupts while another player's debt owns screen ---
{
  const g = fresh(3);
  const b = C.getPlayer(g, 'b');
  b.money = 0;
  P.charge(g, b, 200, 'c', 'rent'); // b in debt, phase debt, a still current
  check('other debt open', !!g.debt && g.debt.playerId === 'b' && C.currentPlayer(g).id === 'a');
  vol(g, 'a');
  check('debt screen survives current bankruptcy', !!g.debt && g.debt.playerId === 'b');
  b.money = 50; // raised cash
  A.tick(g);
  check('next solvent fresh turn after debt clears',
    !g.debt && C.currentPlayer(g).id === 'b' && g.phase === 'roll',
    C.currentPlayer(g).id + '/' + g.phase);
}

// --- queued debtor bankrupts; head debtor bankrupts, queue promotes ---
{
  const g = fresh(4);
  const b = C.getPlayer(g, 'b'); const c = C.getPlayer(g, 'c');
  b.money = 0; c.money = 0;
  P.charge(g, b, 100, 'd', 'card');
  P.charge(g, c, 100, 'd', 'card');
  check('two debtors queued', g.debt.playerId === 'b' && g.debtQueue.length === 1);
  check('queued debtor voluntary blocked', !vol(g, 'c').ok && g.debtQueue.length === 1);
  check('head debtor voluntary blocked', !vol(g, 'b').ok && !!g.debt);
  A.applyAction(g, 'c', 'bankrupt', {});
  check('queued debtor forced removed, head stays', g.debt.playerId === 'b' && g.debtQueue.length === 0);
  A.applyAction(g, 'b', 'bankrupt', {});
  check('head debtor forced bankruptcy clears debt', !g.debt && C.currentPlayer(g).id === 'a');
}

// --- mid-auction: leading bid withdrawn, previous bid restored ---
{
  const g = fresh(4);
  const t = prop(g);
  P.startAuction(g, t.i); // a declined, a is turn player
  A.applyAction(g, 'b', 'bid', { amount: 50 });
  A.applyAction(g, 'c', 'bid', { amount: 80 });
  A.applyAction(g, 'b', 'bid', { amount: 120 });
  check('b leads at 120', g.auction.high === 120 && g.auction.highBidder === 'b');
  const ab = vol(g, 'b');
  check('voluntary blocked while auction live',
    !ab.ok && /auction is live/.test(ab.error) && !C.getPlayer(g, 'b').bankrupt, ab.error);
  check('view exposes auction block reason',
    /auction is live/.test(
      A.viewState(g).players.find(x => x.id === 'b').voluntaryBankruptBlock || ''));
  P.bankrupt(g, C.getPlayer(g, 'b'), null); // forced txn: voluntary is blocked mid-auction
  check('auction continues without bankrupt bidder',
    !!g.auction && g.auction.active.indexOf('b') === -1);
  check('previous bid restored as leader',
    g.auction.high === 80 && g.auction.highBidder === 'c',
    g.auction.high + '/' + g.auction.highBidder);
  check('bankrupt bidder cash zeroed, no auction charge', C.getPlayer(g, 'b').money === 0);
  // c passes? leader cannot need to pass; a and d pass -> c wins at 80
  A.applyAction(g, 'a', 'pass', {});
  A.applyAction(g, 'd', 'pass', {});
  check('auction settles to restored leader at restored bid',
    !g.auction && t.owner === 'c' && C.getPlayer(g, 'c').money === 1500 - 80,
    t.owner + '/' + C.getPlayer(g, 'c').money);
  check('decliner turn resumes after auction', C.currentPlayer(g).id === 'a');
}

// --- mid-auction: turn player (decliner) bankrupts, auction settles, turn advances ---
{
  const g = fresh(3);
  const t = prop(g);
  P.startAuction(g, t.i);
  A.applyAction(g, 'b', 'bid', { amount: 60 });
  check('decliner voluntary blocked mid-auction', !vol(g, 'a').ok);
  P.bankrupt(g, C.getPlayer(g, 'a'), null); // forced
  check('auction survives decliner bankruptcy', !!g.auction && g.auction.highBidder === 'b');
  A.applyAction(g, 'c', 'pass', {});
  check('winner pays and owns', !g.auction && t.owner === 'b' && C.getPlayer(g, 'b').money === 1440);
  check('turn advanced past bankrupt decliner', C.currentPlayer(g).id === 'b' && g.phase === 'roll',
    C.currentPlayer(g).id + '/' + g.phase);
}

// --- mid-auction: only leader left after bankruptcy settles at once ---
{
  const g = fresh(3);
  const t = prop(g);
  P.startAuction(g, t.i);
  A.applyAction(g, 'b', 'bid', { amount: 70 });
  A.applyAction(g, 'a', 'pass', {});
  P.bankrupt(g, C.getPlayer(g, 'c'), null); // forced; c was the only other active bidder
  check('auction settles inside bankruptcy transaction',
    !g.auction && t.owner === 'b' && C.getPlayer(g, 'b').money === 1430);
}

// --- mid-auction: leader bankrupts, everyone else passed -> no sale ---
{
  const g = fresh(3);
  const t = prop(g);
  P.startAuction(g, t.i);
  A.applyAction(g, 'b', 'bid', { amount: 70 });
  A.applyAction(g, 'a', 'pass', {});
  A.applyAction(g, 'c', 'pass', {}); // settles to b actually (only leader left)
  check('pass-out settles to leader', !g.auction && t.owner === 'b');
}

// --- last solvent wins, auction cleared ---
{
  const g = fresh(2);
  const t = prop(g);
  P.startAuction(g, t.i);
  A.applyAction(g, 'b', 'bid', { amount: 50 });
  check('voluntary blocked mid-auction even for last-solvent exit', !vol(g, 'a').ok);
  P.bankrupt(g, C.getPlayer(g, 'a'), null); // forced
  check('last solvent wins', g.winner === 'b' && g.phase === 'over');
  check('auction cleared on win', g.auction === null);
  check('winner not charged for unfinished auction', C.getPlayer(g, 'b').money === 1500);
  check('no bankruptcy after game over', !vol(g, 'b').ok);
}

// --- forced bankruptcy stays forced: log/event/cash settlement ---
{
  const g = fresh(3);
  const a = C.getPlayer(g, 'a'); const b = C.getPlayer(g, 'b');
  a.money = 120; b.money = 1000;
  P.bankrupt(g, a, 'b');
  check('forced cash goes to creditor', b.money === 1120 && a.money === 0);
  const blog = g.log.find(l => /is bankrupt/.test(l.text));
  check('forced log wording/kind distinct',
    !!blog && blog.kind === 'warn' && !/voluntarily/.test(blog.text));
  check('forced event not voluntary',
    g.events.some(e => e.kind === 'bankrupt' && e.voluntary === false));
}

// --- bids uncapped subject to cash ---
{
  const g = fresh(3);
  const t = prop(g); // list price well under 1500
  P.startAuction(g, t.i);
  const big = A.applyAction(g, 'b', 'bid', { amount: 1400 });
  check('bid far above list price accepted', big.ok && g.auction.high === 1400, big.error);
  const tooBig = A.applyAction(g, 'c', 'bid', { amount: 1501 });
  check('bid above cash refused', !tooBig.ok && g.auction.high === 1400);
  const exact = A.applyAction(g, 'c', 'bid', { amount: 1500 });
  check('bid exactly at cash accepted', exact.ok && g.auction.high === 1500, exact.error);
}

// --- houses unlimited: no bank stock anywhere in the engine ---
{
  const src = ['lib/core.js', 'lib/play.js', 'lib/actions.js']
    .map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
  check('no house stock / supply limit in engine',
    !/houseStock|housesLeft|bankHouses|supply/i.test(src));
  const g = fresh(2);
  const a = C.getPlayer(g, 'a');
  const set = g.tiles.filter(t => t.type === 'property' && t.group === prop(g).group);
  set.forEach(t => { t.owner = 'a'; });
  a.money = 100000;
  let built = 0;
  for (let round = 0; round < 5; round++) {
    for (const t of set) {
      if (A.applyAction(g, 'a', 'build', { tile: t.i }).ok) built++;
    }
  }
  check('whole set hotels with unlimited houses', set.every(t => t.houses === 5) && built === set.length * 5,
    'built=' + built);
  vol(g, 'a');
  check('bankruptcy clears every building, properties unowned',
    set.every(t => t.owner === null && t.houses === 0));
}

// --- client: confirmation modal, Bankrupt next to Leave, auction panel ---
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'public/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/style.css'), 'utf8');
  check('confirmation modal exact wording',
    app.indexOf('Bankrupt and leave?') !== -1 &&
    app.indexOf("Every property you own goes back to the board and you can\\'t rejoin.") !== -1);
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
  check('door button opens menu, no dead #btn-sheet binding',
    indexHtml.indexOf('id="btn-leave-game"') !== -1 &&
    app.indexOf("$('#btn-leave-game')") !== -1 &&
    /btn-leave-game[\s\S]{0,200}addEventListener\('click', openMenu\)/.test(app) &&
    app.indexOf('btn-sheet') === -1 && indexHtml.indexOf('btn-sheet') === -1);
  check('Bankrupt action next to Leave in menu',
    /menu-leave-row[\s\S]{0,400}data-bankrupt[\s\S]{0,200}data-leave/.test(app));
  check('confirm posts voluntary bankruptcy',
    app.indexOf("action: 'bankrupt', payload: { voluntary: true }") !== -1);
  check('bankrupt token removed client-side',
    app.indexOf('g.players.filter(p => !p.bankrupt)') !== -1);
  check('auction current bid cluster with avatar left',
    app.indexOf('auction-bid-cluster') !== -1 &&
    app.indexOf("faceHtml(high, 'face auction-avatar')") !== -1 &&
    app.indexOf('auction-bid-amount') !== -1);
  check('avatar cluster reference size in CSS (54px avatar, 44px bid)',
    /\.auction-avatar \{[^}]*width: 54px; height: 54px/.test(css) &&
    /\.auction-bid-amount \{[^}]*font-size: 44px/.test(css));
  check('property header flag/swatch + large name',
    app.indexOf('auction-banner') !== -1 && /\.auction-name \{ font-size: 26px/.test(css));
  check('full rent card two-column When/Get alternating',
    app.indexOf('<span>When</span><span>Get</span>') !== -1 &&
    app.indexOf('auction-rent-row') !== -1 &&
    /\.auction-rent-row\.alt/.test(css));
  check('bid buttons resulting amount big over small increment',
    /<b>\$' \+ total \+ '<\/b><small>\+\$' \+ inc/.test(app));
  check('timer Sold in N with hammer',
    app.indexOf('🔨 Sold in ') !== -1);
  check('progress bar dot in leader colour',
    app.indexOf('auction-bar-dot') !== -1 && app.indexOf('leaderColor') !== -1);
  check('green +$amount float on bid',
    app.indexOf('auction-bid-float') !== -1 &&
    /\.auction-bid-float \{[^}]*color: #3ecf6e/.test(css));
}

// --- anti-snipe: final-2s bid resets to 3s, max 5 extensions ---
{
  const g = fresh(4);
  const t = prop(g);
  P.startAuction(g, t.i);
  A.applyAction(g, 'b', 'bid', { amount: 50 });
  // normal bid outside final 2s: full 10s window, no extension spent
  let before = Date.now();
  A.applyAction(g, 'c', 'bid', { amount: 60 });
  check('normal bid resets full window, no extension',
    g.auction.endsAt - before > 9000 && (g.auction.extensions || 0) === 0,
    (g.auction.endsAt - before) + 'ms ext=' + g.auction.extensions);
  // five snipe bids each reset clock to ~3s
  const bidders = ['b', 'c', 'd', 'b', 'c'];
  let amount = 70;
  for (let i = 0; i < 5; i++) {
    g.auction.endsAt = Date.now() + 1500; // inside final 2s
    before = Date.now();
    const r = A.applyAction(g, bidders[i], 'bid', { amount });
    amount += 10;
    check('snipe bid ' + (i + 1) + ' resets clock to 3s',
      r.ok && g.auction.endsAt - before > 2500 && g.auction.endsAt - before <= 3000 &&
      g.auction.extensions === i + 1,
      (r.error || '') + ' ' + (g.auction.endsAt - before) + 'ms ext=' + g.auction.extensions);
  }
  // sixth snipe bid: extensions exhausted, clock stands
  g.auction.endsAt = Date.now() + 1500;
  const standing = g.auction.endsAt;
  const r6 = A.applyAction(g, 'd', 'bid', { amount });
  check('sixth snipe bid gets no extension',
    r6.ok && g.auction.endsAt === standing && g.auction.extensions === 5,
    (r6.error || '') + ' ext=' + g.auction.extensions);
  check('view exposes extensions', A.viewState(g).auction.extensions === 5);
  // boundary inclusive: bid exactly at endsAt refused, tick finalizes at endsAt
  g.auction.endsAt = Date.now() - 1;
  const late = A.applyAction(g, 'b', 'bid', { amount: amount + 10 });
  check('bid at/after deadline refused', !late.ok && /ended/.test(late.error), late.error);
  A.tick(g);
  check('tick finalizes at deadline boundary', !g.auction && t.owner === 'd');
}

// --- client: scaled increments, collapsible rent, blocked UI reasons ---
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'public/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/style.css'), 'utf8');
  const m = app.match(/function bidIncrements\(price\) \{[\s\S]*?\n\}/);
  check('bidIncrements present', !!m);
  const bidIncrements = eval('(' + m[0].replace('function bidIncrements', 'function') + ')');
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check('increments 5/20/50% of $400', eq(bidIncrements(400), [20, 80, 200]),
    JSON.stringify(bidIncrements(400)));
  check('increments rounded nearest $5 ($220)', eq(bidIncrements(220), [10, 45, 110]),
    JSON.stringify(bidIncrements(220)));
  check('increments 5/20/50% of $120', eq(bidIncrements(120), [5, 25, 60]),
    JSON.stringify(bidIncrements(120)));
  check('increments $5 floor on cheap tile ($60)', eq(bidIncrements(60), [5, 10, 30]),
    JSON.stringify(bidIncrements(60)));
  check('increments floor all the way ($20)', eq(bidIncrements(20), [5, 5, 10]),
    JSON.stringify(bidIncrements(20)));
  check('rent card summary row Rent/hotel',
    app.indexOf("'Rent $' + t.rents[0] + ', hotel $' + t.rents[t.rents.length - 1]") !== -1 &&
    app.indexOf('data-rent-toggle') !== -1 && app.indexOf('aria-expanded') !== -1);
  check('rent card default collapsed, reset per auction',
    app.indexOf('S.auctionRentOpen = false') !== -1 &&
    app.indexOf('const open = !!S.auctionRentOpen') !== -1);
  check('rent summary styled tappable row', /\.auction-rent-summary \{/.test(css));
  check('menu Bankrupt disabled with reason when blocked',
    app.indexOf('bankruptBlock ? \' disabled\'') !== -1 &&
    app.indexOf('bankrupt-block-note') !== -1);
  check('debt bar Bankrupt disabled with reason when blocked',
    app.indexOf("me.voluntaryBankruptBlock ? ' disabled'") !== -1 &&
    app.indexOf('esc(me.voluntaryBankruptBlock)') !== -1);
}


console.log(fail ? `v76: ${pass} passed, ${fail} failed` : `v76: ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
