'use strict';

// Maps are data. Every board lives in /maps/<id>.json and this module loads,
// validates and normalises them. Adding a new board (Egypt, Middle East, ...)
// is a new JSON file, no engine changes.
//
// The numbers in those files (city prices, rent ladders, house costs, tax
// amounts) are UNVERIFIED placeholders. They are indexed in VALUES-UNVERIFIED.md.

const fs = require('fs');
const path = require('path');
const DECK = require('./deck');

const MAP_DIR = path.join(__dirname, '..', 'maps');
const DEFAULT_MAP = 'world';
// Boards are not all 40 squares: World Wonders is 12. Tile count and the
// four corners come from the map itself (corners at 0, n/4, n/2, 3n/4).
const CORNER_TYPES = ['go', 'jail', 'vacation', 'gotojail'];
function cornersFor(count) {
  const q = count / 4;
  return { 0: 'go', [q]: 'jail', [q * 2]: 'vacation', [q * 3]: 'gotojail' };
}

function fail(file, msg) {
  throw new Error('Map ' + file + ': ' + msg);
}

function normalise(raw, file) {
  if (!raw || typeof raw !== 'object') fail(file, 'not an object');
  if (!raw.id || !/^[a-z0-9-]+$/.test(raw.id)) fail(file, 'missing or bad id');
  if (!raw.name) fail(file, 'missing name');
  // icon is a client-side glyph name (globe, pyramids, ...); unknown ones fall back
  // to a plain map glyph, so a new board can never break the lobby.

  if (!Array.isArray(raw.tiles) || raw.tiles.length < 12 || raw.tiles.length % 4 !== 0) {
    fail(file, 'needs a tile count divisible by 4 (40 on the big boards, 12 on World Wonders)');
  }
  const tileCount = raw.tiles.length;
  if (!Array.isArray(raw.groups) || !raw.groups.length) fail(file, 'needs groups');

  const groups = {};
  for (const g of raw.groups) {
    if (!g.id || !g.name) fail(file, 'group needs id and name');
    groups[g.id] = {
      id: g.id,
      name: g.name,
      color: g.color || '#5b4b8a',
      flag: g.flag || null,
      icon: g.icon || null,
      houseCost: Number(g.houseCost) || 100,
      rentScale: Number(g.rentScale) || 1,
      size: 0
    };
  }

  const tiles = raw.tiles.map((t, i) => {
    if (!t || !t.type) fail(file, 'tile ' + i + ' has no type');
    const tile = {
      i,
      type: t.type,
      name: t.name || t.type,
      group: t.group || null,
      price: Number(t.price) || 0,
      amount: Number(t.amount) || 0,
      percent: Number(t.percent) || 0,
      rents: Array.isArray(t.rents) ? t.rents.map(Number) : null,
      houseCost: 0,
      mortgage: 0
    };
    if (tile.type === 'property') {
      if (!groups[tile.group]) fail(file, 'tile ' + i + ' has unknown group ' + tile.group);
      if (!(tile.price > 0)) fail(file, 'property ' + tile.name + ' needs a price');
      if (!tile.rents || tile.rents.length !== 6) fail(file, 'property ' + tile.name + ' needs 6 rents');
      for (let k = 1; k < 6; k++) {
        if (!(tile.rents[k] > tile.rents[k - 1])) fail(file, 'rents not ascending on ' + tile.name);
      }
      tile.houseCost = groups[tile.group].houseCost;
      groups[tile.group].size += 1;
    }
    if (tile.type === 'airport' || tile.type === 'utility') {
      if (!(tile.price > 0)) fail(file, tile.type + ' ' + tile.name + ' needs a price');
    }
    if (tile.type === 'refund' && !(tile.amount > 0)) {
      fail(file, 'refund ' + tile.name + ' needs a positive amount');
    }
    if (tile.price > 0) tile.mortgage = Math.floor(tile.price / 2);
    return tile;
  });

  for (const [idx, type] of Object.entries(cornersFor(tileCount))) {
    if (tiles[idx].type !== type) fail(file, 'tile ' + idx + ' must be ' + type);
  }
  for (const type of CORNER_TYPES) {
    if (tiles.filter(t => t.type === type).length !== 1) {
      fail(file, 'needs exactly one ' + type + ' corner');
    }
  }

  // One deck for every board: lib/deck.js. A map may still carry its own
  // cards block, which wins over the shared deck.
  const cards = {};
  for (const deck of ['treasure', 'surprise']) {
    const list = (raw.cards && raw.cards[deck]) || DECK[deck] || [];
    if (!list.length) fail(file, 'deck ' + deck + ' is empty');
    cards[deck] = list.map((c, k) => {
      if (!c.text || !c.effect || !c.effect.kind) fail(file, deck + ' card ' + k + ' is incomplete');
      if (c.effect.kind === 'move' && !(c.effect.tile >= 0 && c.effect.tile < tileCount)) {
        fail(file, deck + ' card ' + k + ' moves to a tile that does not exist');
      }
      if (c.effect.kind === 'nearest' && !tiles.some(t => t.type === c.effect.type)) {
        fail(file, deck + ' card ' + k + ' advances to a ' + c.effect.type + ' this board does not have');
      }
      return { id: deck + '-' + k, text: c.text, effect: c.effect };
    });
  }

  const byKind = kind => tiles.filter(t => t.type === kind).length;

  return {
    id: raw.id,
    name: raw.name,
    icon: raw.icon || null,
    pricingNote: raw.pricingNote || null,
    tagline: raw.tagline || '',
    currency: raw.currency || '$',
    goSalary: Number(raw.goSalary) || 200,
    goLanding: Number(raw.goLanding) || 300,
    jailFine: Number(raw.jailFine) || 50,
    startingCash: Number(raw.startingCash) || 1500,
    tileCount,
    corners: cornersFor(tileCount),
    // 'all-properties' (World Wonders): owning every property wins at once
    winCondition: raw.winCondition || null,
    groups,
    tiles,
    cards,
    stats: {
      properties: byKind('property') + byKind('airport') + byKind('utility'),
      cities: byKind('property'),
      airports: byKind('airport'),
      utilities: byKind('utility'),
      treasure: byKind('treasure'),
      surprise: byKind('surprise'),
      taxes: byKind('tax'),
      refunds: byKind('refund'),
      groups: Object.keys(groups).length
    }
  };
}

let cache = null;

function load() {
  if (cache) return cache;
  const files = fs.readdirSync(MAP_DIR).filter(f => f.endsWith('.json')).sort();
  const maps = {};
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(MAP_DIR, file), 'utf8'));
    const map = normalise(raw, file);
    maps[map.id] = map;
  }
  if (!maps[DEFAULT_MAP]) throw new Error('Default map "' + DEFAULT_MAP + '" is missing from /maps');
  cache = maps;
  return cache;
}

function list() {
  const maps = load();
  const ids = Object.keys(maps).sort((a, b) => {
    if (a === DEFAULT_MAP) return -1;
    if (b === DEFAULT_MAP) return 1;
    return maps[a].name.localeCompare(maps[b].name);
  });
  return ids.map(id => ({
    id,
    name: maps[id].name,
    icon: maps[id].icon || null,
    pricingNote: maps[id].pricingNote || null,
    tagline: maps[id].tagline,
    groups: maps[id].stats.groups,
    properties: maps[id].stats.properties,
    tileCount: maps[id].tileCount,
    startingCash: maps[id].startingCash,
    goSalary: maps[id].goSalary,
    jailFine: maps[id].jailFine,
    winCondition: maps[id].winCondition,
    groupMeta: maps[id].groups,
    // The real board, for the lobby Preview: every tile with its name,
    // price and flag, so Preview renders the actual map (buildings slot
    // included, zero before a game starts) instead of an abstract ring.
    preview: maps[id].tiles.map(t => ({
      i: t.i,
      name: t.name,
      t: t.type,
      type: t.type,
      group: t.group,
      c: t.group && maps[id].groups[t.group] ? maps[id].groups[t.group].color : null,
      flag: t.group && maps[id].groups[t.group] ? maps[id].groups[t.group].flag : null,
      price: t.price || 0,
      amount: t.amount || 0,
      percent: t.percent || 0,
      houses: 0,
      owner: null
    }))
  }));
}

function get(id) {
  const maps = load();
  return maps[id] || maps[DEFAULT_MAP];
}

module.exports = { list, get, DEFAULT_MAP, cornersFor };
