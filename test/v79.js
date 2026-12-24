'use strict';
// v7.9 Great playtest 2026-12-23: character icons must be the same for
// everyone (he was King, friend saw Robot; friend was Zakaria, he saw Cat),
// and a bankrupt spectator must be able to leave the room instead of being
// trapped / rejoined from browser storage.
const { spawn } = require('child_process');
const fs = require('fs');
let pass = 0, fail = 0;
const check = (n, c, d) => { c ? (pass++, console.log('  PASS ' + n)) : (fail++, console.log('  FAIL ' + n + (d ? ' -> ' + d : ''))); };

const PORT = 38179;
const base = 'http://127.0.0.1:' + PORT;
async function req(path, body) {
  const r = await fetch(base + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  } : undefined);
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
const act = (s, type, data) => req('/api/action', { code: s.code, playerId: s.playerId, token: s.token, type, data: data || {} });
const state = s => req('/api/state?code=' + s.code + '&playerId=' + s.playerId + '&token=' + s.token);

async function main() {
  const srv = spawn(process.execPath, ['server.js'], {
    cwd: __dirname + '/..', env: Object.assign({}, process.env, { PORT: String(PORT) }), stdio: 'ignore'
  });
  try {
    for (let i = 0; i < 50; i++) {
      try { const h = await req('/api/health'); if (h.data.ok) break; } catch (e) {}
      await new Promise(r => setTimeout(r, 100));
    }
    // Great picks King, friend picks Zakaria: both screens must agree.
    const host = (await req('/api/create', { name: 'Great', character: 'crown' })).data;
    const friend = (await req('/api/join', { code: host.code, name: 'Friend', character: 'zakaria' })).data;
    let snapH = (await state(host)).data, snapF = (await state(friend)).data;
    const chars = s => Object.fromEntries(s.players.map(p => [p.name, p.character]));
    check('host sees King + Zakaria', chars(snapH).Great === 'crown' && chars(snapH).Friend === 'zakaria', JSON.stringify(chars(snapH)));
    check('friend sees the same King + Zakaria', JSON.stringify(chars(snapF)) === JSON.stringify(chars(snapH)), JSON.stringify(chars(snapF)));

    // A third player asking for a taken character gets a free one, never a duplicate.
    const third = (await req('/api/join', { code: host.code, name: 'Third', character: 'crown' })).data;
    snapH = (await state(host)).data;
    const all = snapH.players.map(p => p.character);
    check('taken character on join -> unique fallback', new Set(all).size === 3 && chars(snapH).Third !== 'crown', all.join(','));

    // Lobby change: to a taken character is refused, to a free one sticks for everyone.
    let r = await act(friend, 'profile', { character: 'crown' });
    check('lobby change to taken character refused', r.data.ok === false, JSON.stringify(r.data));
    r = await act(friend, 'profile', { character: 'fox' });
    snapH = (await state(host)).data;
    check('lobby change to free character syncs', r.data.ok && chars(snapH).Friend === 'fox', JSON.stringify(chars(snapH)));
    await act(friend, 'profile', { character: 'zakaria' });

    // Garbage character never reaches a snapshot.
    const fourth = (await req('/api/join', { code: host.code, name: 'Fourth', character: '<script>' })).data;
    snapH = (await state(host)).data;
    check('invalid character replaced', ['robot','cat','rocket','crown','frog','panda','alien','fox','zakaria'].includes(chars(snapH).Fourth), chars(snapH).Fourth);

    // Start: game snapshot carries the same characters.
    await act(host, 'start');
    snapH = (await state(host)).data; snapF = (await state(friend)).data;
    const gchars = s => Object.fromEntries(s.game.players.map(p => [p.name, p.character]));
    check('in-game characters match lobby', gchars(snapH).Great === 'crown' && gchars(snapH).Friend === 'zakaria', JSON.stringify(gchars(snapH)));
    check('in-game characters identical on both screens', JSON.stringify(gchars(snapF)) === JSON.stringify(gchars(snapH)));

    // Solvent players still have no Leave.
    r = await act(friend, 'leave');
    check('solvent leave refused', r.data.ok === false, JSON.stringify(r.data));

    // Host goes bankrupt, then Leave room works and the seat is gone:
    // reopening (rejoin with the saved session) must not trap him again.
    r = await act(host, 'game', { action: 'bankrupt', payload: { voluntary: true } });
    check('host bankrupt', r.data.ok === true, JSON.stringify(r.data));
    r = await act(host, 'leave');
    check('bankrupt spectator can leave', r.data.ok === true, JSON.stringify(r.data));
    const re = await req('/api/rejoin', { code: host.code, playerId: host.playerId, token: host.token });
    check('left seat cannot rejoin', re.status === 404, String(re.status));
    snapF = (await state(friend)).data;
    check('leaver out of room list, still Out in game record',
      !snapF.players.some(p => p.name === 'Great') &&
      snapF.game.players.some(p => p.name === 'Great' && p.bankrupt && p.character === 'crown'));
    check('host handed over after leave', snapF.hostId === friend.playerId, snapF.hostId);

    // Client wiring: button, session clear, character sent + adopted.
    const app = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
    check('Leave room button in action bar + menu', (app.match(/Leave room/g) || []).length >= 3);
    check('leave clears saved session', app.includes("post('leave')") && app.includes('clearSession();'));
    check('character sent on create/join', (app.match(/character: myCharacter\(\)/g) || []).length === 2);
    check('no stale "no Leave" copy', !app.includes('there is no Leave') && !app.includes('Just for your screen'));
  } finally {
    srv.kill();
  }
  console.log(`v79: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
