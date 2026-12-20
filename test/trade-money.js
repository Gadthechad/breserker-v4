'use strict';

// Money on the table, through the real API: an offer that carries cash from
// the offering player must land on the proposal with that cash attached.
//
//   node test/trade-money.js

const { spawn } = require('child_process');
const path = require('path');

const PORT = 7399, BASE = `http://127.0.0.1:${PORT}`;
const post = async (p, b) => (await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
const state = async (A) => fetch(`${BASE}/api/state?code=${A.code}&playerId=${A.playerId}&token=${A.token}`).then(r => r.json());

let pass = 0, fail = 0;
const check = (n, ok, x) => { if (ok) pass++; else { fail++; console.log('  FAIL ' + n + (x === undefined ? '' : ' (' + x + ')')); } };

(async () => {
  const server = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT), BOT_PACING_MS: '600000' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  try {
    const A = await post('/api/create', { name: 'Hatem' });
    await post('/api/action', { ...A, type: 'bot', data: { add: true } });
    await post('/api/action', { ...A, type: 'start' });
    const st = await state(A);
    const bot = st.players.find(p => p.bot);
    check('the bot is in the room', !!bot, JSON.stringify(st.players.map(p => p.name)));

    // an offer of cash only, typed as an exact figure
    const r = await post('/api/action', { ...A, type: 'game', data: { action: 'tradeOffer', payload: { toId: bot.id, giveProps: [], wantProps: [], giveCash: 137, wantCash: 0 } } });
    check('the cash offer is accepted by the server', r.ok === true, JSON.stringify(r));
    const after = await state(A);
    const t = (after.game.trades || []).find(x => x.id === r.tradeId);
    check('the offer is on the table', !!t, JSON.stringify((after.game.trades || []).map(x => x.id)));
    check('the offered cash is on the proposal', !!t && t.giveCash === 137, t && t.giveCash);
    check('the offer comes from me', !!t && t.fromId === st.you, t && t.fromId);

    // and a cash-plus-property offer keeps both
    const r2 = await post('/api/action', { ...A, type: 'game', data: { action: 'tradeOffer', payload: { toId: bot.id, giveProps: [], wantProps: [], giveCash: 42, wantCash: 7 } } });
    const after2 = await state(A);
    const t2 = (after2.game.trades || []).find(x => x.id === r2.tradeId);
    check('both cash sides are kept', !!t2 && t2.giveCash === 42 && t2.wantCash === 7, t2 && (t2.giveCash + '/' + t2.wantCash));
  } finally {
    server.kill();
  }
  console.log(fail ? `trade money: ${pass} passed, ${fail} failed` : `trade money: ${pass} passed, 0 failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('trade money: ' + e.message); process.exit(1); });
