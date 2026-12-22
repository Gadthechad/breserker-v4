'use strict';
// Every board in maps/: structure, price logic, preview, and that a game can
// actually be created, rolled and built on. Run with: node test/maps.js

const fs = require('fs');
const path = require('path');
const Maps = require('../lib/maps');
const C = require('../lib/core');
const A = require('../lib/actions');

let failures = 0;
function check(name, cond, detail) {
  if (cond) { console.log('  ok   ' + name); }
  else { failures++; console.log('  FAIL ' + name + (detail ? ' -> ' + JSON.stringify(detail) : '')); }
}

const list = Maps.list();
check('at least the five shipped boards load', list.length >= 5, list.map(m => m.id));
for (const id of ['world', 'middle-east', 'lucky-wheel', 'death-valley', 'world-wonders']) {
  check('board ' + id + ' is listed', list.some(m => m.id === id));
}

for (const entry of list) {
  const map = Maps.get(entry.id);
  console.log('\n' + map.name + ' (' + map.id + ')');
  check('list entry id matches map', entry.id === map.id);
  check('40 tiles', map.tiles.length === 40);
  check('corners go/jail/vacation/gotojail',
    map.tiles[0].type === 'go' && map.tiles[10].type === 'jail' &&
    map.tiles[20].type === 'vacation' && map.tiles[30].type === 'gotojail');

  // preview for the lobby mini-board
  check('preview has 40 entries', Array.isArray(entry.preview) && entry.preview.length === 40);
  check('preview types match tiles in order',
    entry.preview.every((p, i) => p.t === map.tiles[i].type));
  check('preview colours only on properties, from their group',
    entry.preview.every((p, i) => {
      const t = map.tiles[i];
      return t.type === 'property'
        ? p.c === map.groups[t.group].color
        : p.c === null;
    }));

  // composition: original-map pattern
  const s = map.stats;
  check('22 cities, 4 airports, 2 companies, 3 treasure, 3 surprise, 2 taxes',
    s.cities === 22 && s.airports === 4 && s.utilities === 2 &&
    s.treasure === 3 && s.surprise === 3 && s.taxes === 2, s);
  check('8 colour sets', s.groups === 8, s);
  const sizes = Object.values(map.groups).map(g => g.size);
  check('every set has 2-3 cities', sizes.every(n => n === 2 || n === 3), sizes);
  check('sets total 22 cities', sizes.reduce((a, b) => a + b, 0) === 22, sizes);

  // flags, when set, must be a shipped svg (missing ones are null on purpose)
  for (const g of Object.values(map.groups)) {
    if (g.flag) {
      check('flag ' + g.flag + ' exists for ' + g.name,
        fs.existsSync(path.join(__dirname, '..', 'public', 'flags', g.flag + '.svg')));
    }
  }

  const props = map.tiles.filter(t => t.type === 'property');
  check('airports all $200', map.tiles.filter(t => t.type === 'airport').every(t => t.price === 200));
  check('companies all $150', map.tiles.filter(t => t.type === 'utility').every(t => t.price === 150));
  const taxes = map.tiles.filter(t => t.type === 'tax');
  check('Earnings Tax is 10%', taxes.some(t => t.name === 'Earnings Tax' && t.percent === 10), taxes);
  check('Premium Tax is $75', taxes.some(t => t.name === 'Premium Tax' && t.amount === 75), taxes);

  check('every city has 6 ascending rents',
    props.every(t => t.rents.length === 6 && t.rents.every((r, i) => i === 0 || r > t.rents[i - 1])));
  check('house costs are 50/100/150/200 by side',
    Object.values(map.groups).every(g => [50, 100, 150, 200].includes(g.houseCost)));

  // price logic: 60 -> 400, never going backwards around the board
  const prices = props.map(t => t.price);
  check('cheapest city is $60', Math.min(...prices) === 60, prices);
  check('dearest city is $400 on the last tile',
    map.tiles[39].type === 'property' && map.tiles[39].price === 400, map.tiles[39]);
  check('city prices never decrease around the board',
    prices.every((p, i) => i === 0 || p >= prices[i - 1]), prices);
  const sideMax = [0, 1, 2, 3].map(side =>
    Math.max(...map.tiles.slice(side * 10, side * 10 + 10)
      .filter(t => t.type === 'property').map(t => t.price)));
  check('each side dearer than the last', sideMax.every((p, i) => i === 0 || p > sideMax[i - 1]), sideMax);

  // a game can be created, rolled and built on (incl. even-build on 2- and 3-sets)
  const players = [
    { id: 'p0', name: 'P0', color: '#f00' },
    { id: 'p1', name: 'P1', color: '#0f0' }
  ];
  const game = C.createGame(players, { evenBuild: true, startingCash: 5000 }, map.id);
  check('game created on this board', game.mapId === map.id && game.tiles.length === 40 && game.phase === 'roll');
  const roll = A.applyAction(game, game.order[game.turn], 'roll', {});
  check('first roll works', roll.ok === true, roll.error);
  if (game.phase === 'buy') A.applyAction(game, game.pendingBuy.playerId, 'decline', {});

  const builder = C.currentPlayer(game);
  builder.money = 5000;
  for (const size of [2, 3]) {
    const gid = Object.keys(game.groups).find(k => game.groups[k].size === size);
    const set = C.groupTiles(game, gid);
    set.forEach(t => { t.owner = builder.id; t.houses = 0; t.mortgaged = false; });
    check(size + '-city set completes (' + game.groups[gid].name + ')',
      C.ownsFullSet(game, builder.id, gid));
    const first = A.applyAction(game, builder.id, 'build', { tile: set[0].i });
    check('build on ' + size + '-city set', first.ok === true, first.error);
    const uneven = A.applyAction(game, builder.id, 'build', { tile: set[0].i });
    check('even-build blocks a second house on the same ' + size + '-set city',
      uneven.ok === false, uneven);
    set.forEach(t => { t.owner = null; t.houses = 0; });
  }
}

console.log('\nMiddle East: Egypt is the crown');
{
  const map = Maps.get('middle-east');
  const cairo = map.tiles.find(t => t.name === 'Cairo');
  const props = map.tiles.filter(t => t.type === 'property');
  check('Cairo is the single most expensive tile ($400, last tile)',
    cairo.price === 400 && cairo.i === 39 && props.every(t => t === cairo || t.price < 400));
  const avg = gid => {
    const set = props.filter(t => t.group === gid);
    return set.reduce((a, t) => a + t.price, 0) / set.length;
  };
  const egyptAvg = avg('eg');
  check('Egypt group average is the highest on the board',
    Object.keys(map.groups).every(gid => gid === 'eg' || avg(gid) < egyptAvg),
    Object.keys(map.groups).map(gid => gid + '=' + Math.round(avg(gid))));
  check('Egypt sits on the last side', props.filter(t => t.group === 'eg').every(t => t.i > 30));
  check('pricing note says Egypt is the crown',
    /Egypt is the crown/.test(map.pricingNote || ''), map.pricingNote);
}

console.log('\nWorld Wonders: Pyramids crown the board');
{
  const map = Maps.get('world-wonders');
  check('Pyramids of Giza are $400 on the last tile',
    map.tiles[39].name === 'Pyramids of Giza' && map.tiles[39].price === 400);
}

console.log(failures ? '\n' + failures + ' FAILURES' : '\nAll map checks passed');
process.exit(failures ? 1 : 0);
