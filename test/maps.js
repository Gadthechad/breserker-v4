'use strict';
// Every board in maps/: structure, exact Richup layouts for the added
// maps, real-tile preview payload, and that a game can be created, rolled
// and built on. Run with: node test/maps.js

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
  const n = map.tiles.length;
  const q = n / 4;
  console.log('\n' + map.name + ' (' + map.id + ')');
  check('list entry id matches map', entry.id === map.id);
  check(n + ' tiles, divisible by 4', n % 4 === 0 && entry.tileCount === n);
  check('corners go/jail/om-zakaria/gotojail at 0/' + q + '/' + q * 2 + '/' + q * 3,
    map.tiles[0].type === 'go' && map.tiles[q].type === 'jail' &&
    map.tiles[q * 2].type === 'vacation' && map.tiles[q * 3].type === 'gotojail');
  check('vacation corner is named Om Zakaria', map.tiles[q * 2].name === 'Om Zakaria', map.tiles[q * 2].name);

  // preview carries the real board: names, prices, flags, building slots
  check('preview has one entry per tile', Array.isArray(entry.preview) && entry.preview.length === n);
  check('preview names/types/prices match tiles in order',
    entry.preview.every((p, i) => p.name === map.tiles[i].name &&
      p.type === map.tiles[i].type && p.price === (map.tiles[i].price || 0)));
  check('preview flags come from the group',
    entry.preview.every((p, i) => {
      const t = map.tiles[i];
      const flag = t.group && map.groups[t.group] ? map.groups[t.group].flag : null;
      return p.flag === flag;
    }));
  check('preview has building/owner slots', entry.preview.every(p => p.houses === 0 && p.owner === null));

  for (const g of Object.values(map.groups)) {
    if (g.flag) {
      check('flag ' + g.flag + ' exists for ' + g.name,
        fs.existsSync(path.join(__dirname, '..', 'public', 'flags', g.flag + '.svg')));
    }
  }

  const props = map.tiles.filter(t => t.type === 'property');
  check('every property has 6 ascending rents',
    props.every(t => t.rents.length === 6 && t.rents.every((r, i) => i === 0 || r > t.rents[i - 1])));
  check('mortgage is half price', props.every(t => t.mortgage === Math.floor(t.price / 2)));

  // a game can be created and rolled on this board
  const players = [
    { id: 'p0', name: 'P0', color: '#f00' },
    { id: 'p1', name: 'P1', color: '#0f0' }
  ];
  const game = C.createGame(players, { evenBuild: true }, map.id);
  check('game created on this board', game.mapId === map.id && game.tiles.length === n && game.phase === 'roll');
  check('starting cash comes from the map', game.players[0].money === map.startingCash,
    game.players[0].money + ' vs ' + map.startingCash);
  const roll = A.applyAction(game, game.order[game.turn], 'roll', {});
  check('first roll works', roll.ok === true, roll.error);
}

console.log('\nBig boards keep the original composition');
for (const id of ['world', 'middle-east', 'death-valley']) {
  const s = Maps.get(id).stats;
  // Death Valley is 4 countries: one set per country, not regional halves -
  // building needs every city in the country (Great, 2026-12-23).
  const sets = id === 'death-valley' ? 4 : 8;
  check(id + ': 22 cities, 4 airports, 2 companies, 3+3 cards, 2 taxes, ' + sets + ' sets',
    s.cities === 22 && s.airports === 4 && s.utilities === 2 &&
    s.treasure === 3 && s.surprise === 3 && s.taxes === 2 && s.groups === sets, s);
}

console.log('\nMiddle East: Egypt is the crown');
{
  const map = Maps.get('middle-east');
  const cairo = map.tiles.find(t => t.name === 'Cairo');
  const props = map.tiles.filter(t => t.type === 'property');
  check('Cairo is the single most expensive tile ($400, last tile)',
    cairo.price === 400 && cairo.i === 39 && props.every(t => t === cairo || t.price < 400));
  check('Egypt sits on the last side', props.filter(t => t.group === 'eg').every(t => t.i > 30));
}

console.log('\nDeath Valley: exact screenshot board');
{
  const map = Maps.get('death-valley');
  const names = map.tiles.map(t => t.name);
  check('top run Ottawa..Toronto', names.slice(1, 10).join(',') ===
    'Ottawa,Treasure,Quebec City,Earnings Tax,YYZ Airport,Montreal,Surprise,Vancouver,Toronto', names.slice(1, 10));
  check('bottom run Glasgow..London', names.slice(21, 30).join(',') ===
    'Glasgow,Surprise,Cambridge,Liverpool,LHR Airport,Birmingham,Manchester,Water Company,London', names.slice(21, 30));
  check('New York $400 last, San Francisco $350', map.tiles[39].name === 'New York' &&
    map.tiles[39].price === 400 && map.tiles[37].name === 'San Francisco' && map.tiles[37].price === 350);
}

console.log('\nLucky Wheel: exact screenshot board');
{
  const map = Maps.get('lucky-wheel');
  const names = map.tiles.map(t => t.name);
  const expect = ['Start', 'Antalya', 'Istanbul', 'Brasov', 'Bucharest', 'TLV Airport', 'Milan', 'Rome',
    'Munich', 'Berlin', 'Prison', 'Treasure', 'Earnings Tax', 'Surprise', 'Treasure', 'MUC Airport',
    'Surprise', 'Treasure', 'Premium Tax', 'Surprise', 'Om Zakaria', 'Beijing', 'Shanghai', 'Belfast',
    'Dublin', 'CDG Airport', 'Manchester', 'London', 'San Francisco', 'New York', 'Go to Prison',
    'Treasure', 'Surprise', 'Premium Tax', 'Treasure', 'JFK Airport', 'Surprise', 'Tax Refund',
    'Treasure', 'Surprise'];
  check('all 40 squares match the screenshot', JSON.stringify(names) === JSON.stringify(expect), names);
  const prices = map.tiles.filter(t => t.type === 'property').map(t => t.price);
  check('16 cities on the 60..400 ladder', JSON.stringify(prices) ===
    JSON.stringify([60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 350, 400]), prices);
  check('countries hold pairs', Object.values(map.groups).every(g => g.size === 2));
  check('no utilities, 6 treasure, 6 surprise, 1 refund',
    map.stats.utilities === 0 && map.stats.treasure === 6 &&
    map.stats.surprise === 6 && map.stats.refunds === 1, map.stats);
  check('Tax Refund is its own +50 square', map.tiles[37].type === 'refund' && map.tiles[37].amount === 50);
  check('tagline says 16 cities', /16 cities/.test(map.tagline), map.tagline);
  for (const gone of ['Cluj', 'Naples', 'Frankfurt', 'Shenzhen', 'Cork', 'Liverpool']) {
    check('invented city ' + gone + ' is gone', !names.includes(gone));
  }
}

console.log('\nWorld Wonders: 12 squares, 7 wonders');
{
  const map = Maps.get('world-wonders');
  const names = map.tiles.map(t => t.name);
  check('board is exactly the screenshot', JSON.stringify(names) === JSON.stringify(
    ['Start', 'Surprise', 'Petra', 'Prison', 'Machu Picchu', 'Christ the Redeemer', 'Om Zakaria',
     'Chichen Itza', 'Taj Mahal', 'Go to Prison', 'Colosseum', 'Great Wall of China']), names);
  const prices = map.tiles.filter(t => t.type === 'property').map(t => t.price);
  check('wonder prices 2000..3200', JSON.stringify(prices) ===
    JSON.stringify([2000, 2200, 2400, 2600, 2800, 3000, 3200]), prices);
  check('economy: $3,500 start (any one wonder), $1,000 salary, $500 jail',
    map.startingCash === 3500 && map.goSalary === 1000 && map.goLanding === 1000 && map.jailFine === 500,
    [map.startingCash, map.goSalary, map.goLanding, map.jailFine]);
  check('house cost is half the wonder price',
    map.tiles.filter(t => t.type === 'property').every(t => t.houseCost === t.price / 2));
  const petra = map.tiles[2];
  check('Petra rent ladder 300/1500/4000/11000/18000/28000',
    JSON.stringify(petra.rents) === JSON.stringify([300, 1500, 4000, 11000, 18000, 28000]), petra.rents);
  const wall = map.tiles[11];
  check('Great Wall rent ladder 480/2400/6400/17600/28800/44800',
    JSON.stringify(wall.rents) === JSON.stringify([480, 2400, 6400, 17600, 28800, 44800]), wall.rents);
  check('each wonder is its own set', Object.values(map.groups).every(g => g.size === 1));
  check('flags jo/pe/br/mx/in/it/cn',
    JSON.stringify(map.tiles.filter(t => t.type === 'property').map(t => map.groups[t.group].flag)) ===
    JSON.stringify(['jo', 'pe', 'br', 'mx', 'in', 'it', 'cn']));
  check('win condition is all-properties', map.winCondition === 'all-properties');
}

console.log(failures ? '\n' + failures + ' FAILURES' : '\nAll map checks passed');
process.exit(failures ? 1 : 0);
