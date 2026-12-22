// Layout gate. The header has regressed three times, so this is a test now:
// it fails if the wordmark's top edge is less than 8px below the top of the
// screen, if the room code overlaps the board, or if the card bubble covers
// any tile.
//
//   node test/layout.js
//
// Needs Playwright with Chrome. Without it the test says so and skips; the
// server tests (engine-test, scenarios, playthrough, fullgame) never need it.
const { spawn } = require('child_process');
const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  console.log('layout: skipped (playwright is not installed here)');
  process.exit(0);
}

const PORT = 7371, BASE = `http://127.0.0.1:${PORT}`;
const SIZES = [[360, 640], [390, 844], [412, 915], [1280, 800]];
const post = async (p, b) => (await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();

let failed = 0;
const check = (name, ok, extra) => {
  if (!ok) failed++;
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (extra ? ' (' + extra + ')' : ''));
};

(async () => {
  const server = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  try {
    const A = await post('/api/create', { name: 'Hatem' });
    for (let i = 0; i < 5; i++) await post('/api/action', { ...A, type: 'bot', data: { add: true } });
    await post('/api/action', { ...A, type: 'start' });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    for (const [w, h] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.addInitScript(s => localStorage.setItem('landlord.session', JSON.stringify(s)), A);
      await page.goto(BASE);
      await page.waitForSelector('#screen-game.active');
      await page.waitForTimeout(700);
      console.log(`Layout ${w}x${h}, six players`);
      const m = await page.evaluate(() => {
        const R = s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; };
        const inter = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const logo = R('.wordmark'), code = R('#mark-room'), board = R('#board');
        window.__debugCard('surprise', 'Advance to Start. Collect $500.');
        const bub = R('#card-bubble');
        const tiles = S.tileEls.map(e => e.getBoundingClientRect());
        const coversTile = tiles.filter(t => bub.left < t.right - 0.5 && t.left < bub.right - 0.5 && bub.top < t.bottom - 0.5 && t.top < bub.bottom - 0.5).length;
        return {
          logoTop: Math.round(logo.top), logoBottom: Math.round(logo.bottom),
          codeHitsBoard: inter(code, board), coversTile,
          insideBoard: bub.left >= board.left - 1 && bub.right <= board.right + 1 && bub.top >= board.top - 1 && bub.bottom <= board.bottom + 1,
          tokens: Object.keys(S.tokenEls).length,
        };
      });
      check('wordmark top is at least 8px below the screen top', m.logoTop >= 8, 'top=' + m.logoTop);
      check('room code does not overlap the board', !m.codeHitsBoard);
      check('card bubble covers no tile', m.coversTile === 0, 'tiles=' + m.coversTile);
      check('card bubble stays inside the board', m.insideBoard);

      // the board's box must not move when the cash row's contents change
      const box1 = await page.evaluate(() => { const r = document.querySelector('#board').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(','); });
      await page.evaluate(() => { S.snap.game.players.forEach((p, i) => { p.money = 123456 + i; }); renderGame(); });
      await page.waitForTimeout(500);
      const box2 = await page.evaluate(() => { const r = document.querySelector('#board').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(','); });
      check('board box is unchanged when money changes', box1 === box2, box1 + ' -> ' + box2);

      // and no token may move between two renders of the same state
      const t1 = await page.evaluate(() => Object.keys(S.tokenEls).map(k => S.tokenEls[k].dataset.tf).join('|'));
      await page.evaluate(() => { renderGame(); renderGame(); });
      await page.waitForTimeout(300);
      const t2 = await page.evaluate(() => Object.keys(S.tokenEls).map(k => S.tokenEls[k].dataset.tf).join('|'));
      check('no token moves across two renders of an unchanged state', t1 === t2);
      await ctx.close();
    }
    // World Wonders: token centres inside tile rects on every square,
    // single token and a six-token pile, at 360 and 430
    const W = await post('/api/create', { name: 'Hatem' });
    await post('/api/join', { code: W.code, name: 'Friend' });
    await post('/api/action', { ...W, type: 'map', data: { mapId: 'world-wonders' } });
    await post('/api/action', { ...W, type: 'start' });
    for (const [w, h] of [[360, 780], [430, 900]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.addInitScript(s => localStorage.setItem('landlord.session', JSON.stringify(s)), W);
      await page.goto(BASE);
      await page.waitForSelector('#screen-game.active');
      await page.waitForTimeout(700);
      const bad = await page.evaluate(() => {
        const layer = document.getElementById('token-layer');
        const out = [];
        for (const count of [1, 6]) {
          for (let i = 0; i < 12; i++) {
            const el = document.createElement('div');
            el.className = 'token'; el.style.transition = 'none'; el.innerHTML = '<div class="token-body"></div>';
            layer.appendChild(el);
            for (let k = 0; k < count; k++) {
              placeToken(el, S.tileEls[i], k, count);
              const tr = S.tileEls[i].getBoundingClientRect(), er = el.getBoundingClientRect();
              const cx = er.left + er.width / 2, cy = er.top + er.height / 2;
              if (!(cx >= tr.left && cx <= tr.right && cy >= tr.top && cy <= tr.bottom)) {
                out.push('tile ' + i + ' pile ' + count + ' #' + k);
              }
            }
            el.remove();
          }
        }
        return out;
      });
      check('wonders token centres inside tile rects every square at ' + w, bad.length === 0, bad.join('; '));
      await ctx.close();
    }
    await browser.close();
  } finally {
    server.kill();
  }
  console.log(failed ? `layout: ${failed} failed` : 'layout: all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('layout: ' + e.message); process.exit(1); });
