'use strict';

// Leaving mid-game. The seat becomes a bot and the table keeps playing: with
// one human and five bots, after the human leaves the game must still produce
// turns on its own.
//
//   node test/leave.js

const { spawn } = require('child_process');
const path = require('path');

const PORT = 7391, BASE = `http://127.0.0.1:${PORT}`;
const post = async (p, b) => (await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
const state = async (A) => fetch(`${BASE}/api/state?code=${A.code}&playerId=${A.playerId}&token=${A.token}`).then(r => r.json());

(async () => {
  const server = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  let fail = 0;
  const check = (n, ok, x) => { if (!ok) { fail++; console.log('  FAIL ' + n + (x === undefined ? '' : ' (' + x + ')')); } };
  try {
    const A = await post('/api/create', { name: 'Hatem' });
    for (let i = 0; i < 5; i++) await post('/api/action', { ...A, type: 'bot', data: { add: true } });
    await post('/api/action', { ...A, type: 'start' });
    const before = await state(A);
    check('the game started with six seats', before.players.length === 6, before.players.length);
    const r = await post('/api/action', { ...A, type: 'leave' });
    check('leaving is accepted mid-game', r.ok === true, JSON.stringify(r));
    check('the seat became a bot', r.seat === 'bot', r.seat);
    const logLen = before.game.log.length;
    const turn = before.game.turn;
    await new Promise(res => setTimeout(res, 14000));
    const after = await state(A);
    check('the table is still running', !!after.game, 'no game');
    check('turns were produced after the human left', after.game.log.length > logLen + 3, logLen + ' -> ' + after.game.log.length);
    const human = after.players.find(p => p.name.indexOf('Hatem') === 0);
    check('the departed seat is a bot', !!human && human.bot === true, human && human.bot);
    const acted = after.game.log.slice(logLen).some(l => l.text.indexOf('Hatem') === 0);
    check('the bot seat takes its turns', acted, 'no line from the left seat');
  } finally {
    server.kill();
  }
  console.log(fail ? `leave: ${fail} failed` : 'leave: all passed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('leave: ' + e.message); process.exit(1); });
