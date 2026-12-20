'use strict';
// A scripted 3-player game through the real engine: every rule the player
// asked about, driven with forced dice, reported as PASS/FAIL.
// Run: node test/playthrough.js

const C = require('../lib/core');
const A = require('../lib/actions');
const Maps = require('../lib/maps');

const world = Maps.get('world');
let bugs = [];
let pass = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { bugs.push(name + (detail ? ' -> ' + detail : '')); console.log('  FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}

const queue = [];
const realRandom = Math.random;
Math.random = () => (queue.length ? queue.shift() : realRandom());
function roll(a, b) { queue.length = 0; queue.push((a - 1) / 6 + 0.001, (b - 1) / 6 + 0.001); }

const players = [
  { id: 'p0', name: 'Hatem', color: '#8ef0b6' },
  { id: 'p1', name: 'Omar', color: '#ffd166' },
  { id: 'p2', name: 'Yousef', color: '#ff9f43' }
];
const g = C.createGame(players, { startingCash: 1500, auction: false, vacationCash: true }, 'world');
const p0 = C.getPlayer(g, 'p0'), p1 = C.getPlayer(g, 'p1'), p2 = C.getPlayer(g, 'p2');
const act = (id, type, data) => A.applyAction(g, id, type, data);
const cur = () => C.currentPlayer(g).id;
function turnOf(id) {
  g.turn = g.order.indexOf(id);
  g.dice = null; g.doublesThisTurn = 0; g.pendingBuy = null;
  g.phase = C.getPlayer(g, id).jail ? 'jail' : 'roll';
}
function moveTo(id, tile, a, b) {
  const p = C.getPlayer(g, id);
  turnOf(id);
  p.pos = (tile - (a + b) + 40) % 40;
  roll(a, b);
  const res = act(id, 'roll');
  return res;
}
function endIfNeeded(id) { if (g.phase === 'end' && cur() === id) act(id, 'endTurn'); }

console.log('--- roll, land, buy ---');
turnOf('p0'); p0.pos = 0;
roll(1, 2);
let r = act('p0', 'roll');
check('roll moves the player', r.ok && p0.pos === 3, r.error || ('pos ' + p0.pos));
check('landing on an unowned property offers a buy', g.phase === 'buy' && g.pendingBuy && g.pendingBuy.tileIdx === 3, g.phase);
const beforeBuy = p0.money;
r = act('p0', 'buy');
check('buy takes the price and gives the deed', r.ok && g.tiles[3].owner === 'p0' && p0.money === beforeBuy - g.tiles[3].price,
  r.error || ('owner ' + g.tiles[3].owner + ' money ' + p0.money));
r = act('p0', 'endTurn');
check('turn passes to the next player', r.ok && cur() === 'p1', r.error || cur());

console.log('--- decline ---');
turnOf('p1'); p1.pos = 4;
roll(1, 1); // 2 -> Tel Aviv Airport (6)? no: 4+2=6
r = act('p1', 'roll');
check('doubles are recognised', r.ok && g.dice.doubles === true, r.error || JSON.stringify(g.dice));
check('p1 lands on TLV Airport', p1.pos === 6, 'pos ' + p1.pos);
check('an airport can be bought', g.phase === 'buy', g.phase);
r = act('p1', 'decline');
check('declining leaves it unowned', r.ok && g.tiles[6].owner === null, r.error || String(g.tiles[6].owner));
endIfNeeded('p1');
if (cur() === 'p1' && g.phase === 'roll') { roll(2, 3); act('p1', 'roll'); endIfNeeded('p1'); }

console.log('--- rent ---');
const rentBefore = { p0: p0.money, p1: p1.money };
r = moveTo('p1', 3, 1, 1); // Rio, owned by p0
const rentPaid = p0.money - rentBefore.p0;
check('landing on an owned property charges rent', r.ok && p1.money < rentBefore.p1 && rentPaid > 0,
  r.error || ('p1 ' + rentBefore.p1 + '->' + p1.money + ', p0 ' + rentBefore.p0 + '->' + p0.money));
check('rent equals the base ladder value', rentPaid === g.tiles[3].rents[0], 'paid ' + rentPaid + ' base ' + g.tiles[3].rents[0]);
endIfNeeded('p1');

console.log('--- complete a set, four houses, then a hotel ---');
const il = [6, 7, 9];
g.tiles[6].owner = 'p0'; g.tiles[7].owner = 'p0'; g.tiles[9].owner = 'p0';
turnOf('p0');
const cashBeforeBuild = p0.money;
let built = 0;
for (let i = 0; i < 12; i++) {
  const min = Math.min.apply(null, il.map(j => g.tiles[j].houses));
  const target = il.find(idx => g.tiles[idx].houses === min);
  const b = act('p0', 'build', { tile: target });
  if (b.ok) built++; else { check('build house ' + (i + 1), false, b.error); break; }
}
check('four houses on every tile of the set', built === 12 && il.every(i => g.tiles[i].houses === 4), il.map(i => g.tiles[i].houses).join('/'));
check('even build keeps the set level', Math.max.apply(null, il.map(i => g.tiles[i].houses)) - Math.min.apply(null, il.map(i => g.tiles[i].houses)) <= 1,
  il.map(i => g.tiles[i].houses).join('/'));
const hotelTile = il[0];
const hb = act('p0', 'build', { tile: hotelTile });
check('the next build becomes a hotel', hb.ok && g.tiles[hotelTile].houses === 5, hb.error || String(g.tiles[hotelTile].houses));
const spent = cashBeforeBuild - p0.money;
check('thirteen builds cost thirteen house rates', spent === 13 * g.tiles[hotelTile].houseCost, 'spent ' + spent + ' expected ' + 13 * g.tiles[hotelTile].houseCost);

console.log('--- hotel rent ---');
const hotelRent = g.tiles[hotelTile].rents[5];
const hb2 = { p0: p0.money, p1: p1.money };
r = moveTo('p1', hotelTile, 1, 2);
check('landing on the hotel pays hotel rent', r.ok && (p0.money - hb2.p0) === hotelRent,
  r.error || ('p0 gained ' + (p0.money - hb2.p0) + ' expected ' + hotelRent));
endIfNeeded('p1');

console.log('--- treasure and surprise ---');
let mark = g.log.length;
let res = moveTo('p2', 2, 1, 1);
check('landing on Treasure draws a card', res.ok && g.log.slice(mark).some(l => /Treasure|treasure|card/i.test(l.text)), res.error || 'no card in the log');
endIfNeeded('p2');
mark = g.log.length;
res = moveTo('p2', 8, 1, 1);
check('landing on Surprise draws a card', res.ok && g.log.slice(mark).some(l => /Surprise|surprise|card/i.test(l.text)), res.error || 'no card in the log');
endIfNeeded('p2');

console.log('--- taxes ---');
const cashBeforeTax = p2.money;
res = moveTo('p2', 4, 1, 1);
const taxPaid = cashBeforeTax - p2.money;
check('Earnings Tax takes 10% of cash', res.ok && taxPaid === Math.round(cashBeforeTax * 0.1), res.error || ('paid ' + taxPaid + ' on ' + cashBeforeTax));
endIfNeeded('p2');
const cashBeforePremium = p2.money;
res = moveTo('p2', 38, 1, 1);
check('Premium Tax charges its fixed amount', res.ok && cashBeforePremium - p2.money === 75, res.error || ('paid ' + (cashBeforePremium - p2.money)));
endIfNeeded('p2');
check('taxes feed the Vacation pot', g.pot > 0, 'pot ' + g.pot);

console.log('--- Vacation collects the pot ---');
const pot = g.pot;
const beforeVac = p2.money;
res = moveTo('p2', 20, 1, 1);
check('landing on Vacation collects the pot', res.ok && p2.money === beforeVac + pot, res.error || ('pot ' + pot + ', ' + beforeVac + ' -> ' + p2.money));
check('the pot is emptied once collected', g.pot === 0, 'pot ' + g.pot);
endIfNeeded('p2');

console.log('--- prison by three doubles ---');
turnOf('p0');
roll(2, 2); act('p0', 'roll');
if (g.phase === 'buy') act('p0', 'decline');
if (g.phase === 'roll' && cur() === 'p0') { roll(3, 3); act('p0', 'roll'); }
if (g.phase === 'buy') act('p0', 'decline');
if (g.phase === 'roll' && cur() === 'p0') { roll(4, 4); act('p0', 'roll'); }
if (g.phase === 'buy') act('p0', 'decline');
check('three doubles send you to Prison', p0.jail === true, 'jail ' + p0.jail + ' phase ' + g.phase);
endIfNeeded('p0');
turnOf('p0');
roll(5, 5);
r = act('p0', 'roll');
check('doubles get you out of Prison', r.ok && p0.jail === false, r.error || ('jail ' + p0.jail));
check('the escaping roll moves the player', p0.pos !== 10, 'pos ' + p0.pos);
endIfNeeded('p0');

console.log('--- bail ---');
p1.jail = true; p1.jailTurns = 0; p1.pos = 10;
turnOf('p1');
const cashBeforeBail = p1.money;
r = act('p1', 'payJail');
check('bail costs the map fine', r.ok && p1.money === cashBeforeBail - g.jailFine && p1.jail === false,
  r.error || (cashBeforeBail + ' -> ' + p1.money + ', fine ' + g.jailFine));
endIfNeeded('p1');

console.log('--- bankruptcy reverts property ---');
g.tiles[11].owner = 'p0'; g.tiles[11].houses = 0;
g.tiles[16].owner = 'p2'; g.tiles[16].houses = 0; // Frankfurt, so p2 has something to lose
p2.money = 5;
r = moveTo('p2', 11, 1, 1);
check('a rent you cannot pay becomes a debt', (g.debt && g.debt.playerId === 'p2') || p2.bankrupt === true,
  r.error || ('phase ' + g.phase + ' debt ' + JSON.stringify(g.debt)));
if (g.debt && g.debt.playerId === 'p2') {
  const giveUp = act('p2', 'bankrupt', {});
  check('giving up ends the player', p2.bankrupt === true, giveUp.error || String(p2.bankrupt));
}
check('a bankrupt player\'s property reverts to unowned', g.tiles[16].owner === null, 'owner ' + g.tiles[16].owner);
endIfNeeded('p2');
const cashB1 = p1.money;
r = moveTo('p1', 16, 1, 1);
let boughtBack = false;
if (g.phase === 'buy') boughtBack = act('p1', 'buy').ok;
check('another player can buy the reverted property', boughtBack && g.tiles[16].owner === 'p1',
  'phase ' + g.phase + ' owner ' + g.tiles[16].owner + ' cash ' + cashB1);
endIfNeeded('p1');

Math.random = realRandom;
console.log('');
console.log('--- summary ---');
console.log(pass + ' checks passed, ' + bugs.length + ' failed');
bugs.forEach(b => console.log('  BUG ' + b));
