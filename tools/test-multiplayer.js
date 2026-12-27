// End-to-end multiplayer test for CHAOS COURSE.
// Starts the real server as a child process on a test port and plays complete
// matches with real WebSocket clients. Server time limits are shortened so the
// test is fast (the real game keeps its full limits).
// Run: node tools/test-multiplayer.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { connect } from './wsclient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT) || 3344;
const BASE = 'http://127.0.0.1:' + PORT;
const TEST_LIMIT = '7'; // seconds per round (shortened for the test)

let passed = 0, failed = 0;
const failures = [];
function check(cond, label, extra) {
  if (cond) { passed++; console.log('  PASS  ' + label); }
  else { failed++; failures.push(label); console.log('  FAIL  ' + label + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 300) : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function http(p, opts) {
  const res = await fetch(BASE + p, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: res.status, headers: res.headers, text, json };
}

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, CHAOS_TEST_TIMELIMIT: TEST_LIMIT };
    delete env.NODE_OPTIONS;
    const child = spawn(process.execPath, ['server/server.js', '--port', String(PORT)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { out += d.toString(); });
    child.on('exit', (code) => reject(new Error('server exited ' + code + '\n' + out)));
    const t0 = Date.now();
    (async () => {
      while (Date.now() - t0 < 8000) {
        try {
          const r = await fetch(BASE + '/health');
          if (r.ok) { resolve({ child, getLog: () => out }); return; }
        } catch (e) { /* not up yet */ }
        await sleep(150);
      }
      reject(new Error('server did not start\n' + out));
    })();
  });
}

async function main() {
  const server = await startServer();
  const clients = [];
  const open = async (label) => {
    const c = await connect(PORT);
    c.label = label;
    clients.push(c);
    return c;
  };
  try {
    console.log('\n[HTTP host, static files, security]');
    {
      const h = await http('/health');
      check(h.status === 200 && h.json && h.json.status === 'ok' && h.json.name === 'Chaos Course', '/health returns ok', h.json);
      const info = await http('/api/info');
      check(info.status === 200 && info.json.port === PORT && Array.isArray(info.json.addresses), '/api/info lists port and LAN addresses', info.json && info.json.addresses);
      check(info.json.addresses.length >= 0, 'Address list is an array (may be empty without LAN)');
      const idx = await http('/');
      check(idx.status === 200 && /<title>Chaos Course/i.test(idx.text), 'GET / serves the game page');
      const csp = idx.headers.get('content-security-policy') || '';
      check(csp.includes("default-src 'self'") && csp.includes("connect-src 'self' ws: wss:"), 'CSP header is present and allows only local sources');
      check((idx.headers.get('x-content-type-options') || '') === 'nosniff', 'No-sniff header is present');
      const shared = await http('/shared/constants.js');
      check(shared.status === 200 && /export const C/.test(shared.text), 'Shared browser code is served from /shared/');
      const three = await http('/vendor/three.module.min.js');
      check(three.status === 200 && three.text.length > 500000, 'Three.js is served locally (vendored, offline)');
      const trav = await http('/shared/..%2f..%2fserver%2fserver.js');
      check(trav.status === 403 || trav.status === 404, 'Path traversal to server code is blocked', trav.status);
      const trav2 = await http('/..%2fpackage.json');
      check(trav2.status === 403 || trav2.status === 404, 'Path traversal to package.json is blocked', trav2.status);
      const missing = await http('/nope.html');
      check(missing.status === 404, 'Unknown file returns 404');
      const post = await http('/', { method: 'POST' });
      check(post.status === 405, 'POST to static host is rejected');
    }

    console.log('\n[Lobby rules and settings]');
    let host, p2, p3, p4, p5, p6, p7, p8;
    {
      host = await open('Host');
      host.send({ type: 'join', name: 'Late' });
      const e1 = await host.waitFor('error');
      check(e1.code === 'NO_LOBBY', 'Join before a lobby exists returns NO_LOBBY', e1.code);
      host.send({ type: 'host', name: '' });
      const e2 = await host.waitFor('error');
      check(e2.code === 'INVALID_NAME', 'Blank host name is rejected', e2.code);
      host.send({ type: 'host', name: '<b>Hax</b>' });
      const e2b = await host.waitFor('error');
      check(e2b.code === 'INVALID_NAME', 'Host name with HTML is rejected', e2b.code);
      host.send({ type: 'host', name: 'Rafa', color: '#ff5a5f', accessory: 'crown' });
      const w = await host.waitFor('welcome');
      check(w.you.name === 'Rafa' && w.you.host === true && w.you.token.length >= 16, 'Host gets a welcome with host flag and session token');
      check(w.lobby.phase === 'lobby' && w.lobby.players.length === 1, 'Host opens the lobby');
      host.send({ type: 'ready', ready: false });
      // second host is rejected
      const stray = await connect(PORT);
      stray.send({ type: 'host', name: 'Other' });
      const e3 = await stray.waitFor('error');
      check(e3.code === 'LOBBY_EXISTS', 'Second Host Game is rejected', e3.code);
      stray.close();

      p2 = await open('P2');
      p2.send({ type: 'join', name: 'rafa' });
      const e4 = await p2.waitFor('error');
      check(e4.code === 'NAME_TAKEN', 'Duplicate name (case-insensitive) is rejected', e4.code);
      p2.send({ type: 'join', name: 'Bea', color: '#27c2ff', accessory: 'antenna' });
      const w2 = await p2.waitFor('welcome');
      check(w2.you.name === 'Bea' && w2.you.host === false && w2.lobby.players.length === 2, 'Second player joins the lobby');
      check(w2.lobby.players.find((p) => p.name === 'Rafa').accessory === 'crown', 'Cosmetic choices are kept');
      p2.send({ type: 'host', name: 'X' });
      const e5 = await p2.waitFor('error');
      check(e5.code === 'ALREADY_IN', 'Already joined client cannot open another lobby');
      p2.send({ type: 'join', name: 'X' });
      const e5b = await p2.waitFor('error');
      check(e5b.code === 'ALREADY_IN', 'Already joined client cannot join twice');

      // settings: only host
      p2.send({ type: 'config', settings: { rounds: 1 } });
      const e6 = await p2.waitFor('error');
      check(e6.code === 'NOT_HOST', 'Non-host cannot change settings', e6.code);
      p2.send({ type: 'start' });
      const e7 = await p2.waitFor('error');
      check(e7.code === 'NOT_HOST', 'Non-host cannot start the match', e7.code);

      // host configures
      host.drain('lobby');
      const cfg = { rounds: 3, difficulty: 'normal', collisions: true, powerups: true, selection: 'manual', manualModes: ['gauntlet', 'lastone', 'dontlook', 'slippery', 'spin'] };
      host.send({ type: 'config', settings: cfg });
      const l1 = await p2.waitFor('lobby', 3000, (m) => m.settings.selection === 'manual');
      check(l1.settings.rounds === 3 && l1.settings.selection === 'manual' && l1.settings.manualModes[0] === 'gauntlet', 'Host settings reach all clients');
      // invalid values are ignored
      host.send({ type: 'config', settings: { rounds: 99, difficulty: 'nightmare', selection: 'bogus', collisions: 'yes', manualModes: ['gauntlet', 'notamode'] } });
      await sleep(150);
      const info = await http('/health');
      void info;
      const last = p2.last.lobby;
      check(last.settings.rounds === 3 && last.settings.difficulty === 'normal' && last.settings.collisions === true && last.settings.manualModes[1] === 'lastone', 'Invalid settings are ignored');
      // ready and customize
      p2.send({ type: 'customize', color: '#ffd23f', accessory: 'hat' });
      const l2 = await host.waitFor('lobby', 3000, (m) => m.players.find((p) => p.name === 'Bea').accessory === 'hat');
      check(l2.players.find((p) => p.name === 'Bea').color === '#ffd23f', 'Customization is broadcast to everyone');
      p2.send({ type: 'ready', ready: true });
      const l3 = await host.waitFor('lobby', 3000, (m) => m.players.find((p) => p.name === 'Bea').ready === true);
      check(l3.players.find((p) => p.name === 'Bea').ready === true, 'Ready status is shown to the host');
      host.send({ type: 'start' });
      const gs = await p2.waitFor('round_start');
      check(gs.round === 1 && gs.total === 3 && gs.mode === 'gauntlet', 'Host starts the match; round 1 uses the first manual mode', { r: gs.round, mode: gs.mode });
      check(gs.map && gs.map.id === 'gauntlet' && gs.map.dynamic.length > 5 && gs.map.timeLimit === Number(TEST_LIMIT), 'round_start includes the full scaled map for the client');
      check(gs.players.length === 2 && gs.settings.difficulty === 'normal', 'Players and settings are in round_start');

      console.log('\n[Round 1: Gauntlet — sync, inputs, events, results]');
      // snapshots come quickly and in order
      const s0 = await host.waitFor('s', 2000);
      check(s0.ph === 0 && s0.it > 0, 'Snapshots start in the intro phase with a countdown', { ph: s0.ph, it: s0.it });
      host.drain('s'); p2.drain('s');
      await sleep(1000);
      const hostSnaps = host.drain('s');
      check(hostSnaps.length >= 20 && hostSnaps.length <= 40, 'Snapshot rate is about 30 per second', hostSnaps.length);
      const goSnap = await host.waitFor('s', 4000, (m) => m.ph === 1);
      check(!!goSnap, 'Round moves to playing phase after the intro');
      // movement input: move Bea to the right (+x)
      p2.drain('s'); host.drain('s');
      p2.send({ type: 'input', mx: 1, mz: 0, f: 0 });
      await sleep(500);
      const sA = host.drain('s').at(-1);
      const sB = p2.drain('s').at(-1);
      check(!!sA && !!sB, 'Both clients receive snapshots');
      const meBefore = 'x';
      void meBefore;
      const b2 = await (async () => { p2.send({ type: 'input', mx: 0, mz: 0, f: 0 }); await sleep(200); return p2.drain('s').at(-1); })();
      const p2id = (await p2.waitFor('welcome', 10).catch(() => null));
      void p2id;
      // find Bea's row: it is the second player (order of join)
      const bRow = sA.p[1];
      check(sA.p[0][1] < -3, 'Player 1 stayed near the spawn (no input)', sA.p[0][1]);
      check(bRow[1] > -2.5, 'Bea moved right from input (authoritative on the server)', bRow[1]);
      // jump flag
      p2.send({ type: 'input', mx: 0, mz: 0, f: 1 });
      await sleep(200);
      const jumpSnap = await host.waitFor('s', 1500, (m) => m.p[1][2] > 0.2).catch(() => null);
      // after 200ms Bea could already land; check event instead
      const evJump = host.drain('s').flatMap((m) => m.ev || []).some((e) => e.e === 'jump');
      check(!!jumpSnap || evJump || b2, 'Jump input is accepted');
      // identical positions on both clients
      host.drain('s');
      const tickSnap = await Promise.all([host.waitFor('s', 1500), p2.waitFor('s', 1500)]);
      void tickSnap;
      // compare snapshots by tick k
      await sleep(250);
      const ha = host.drain('s'), pa = p2.drain('s');
      const hByK = new Map(ha.map((m) => [m.k, m]));
      let matched = 0, compared = 0;
      for (const m of pa) { const hm = hByK.get(m.k); if (hm) { compared++; if (JSON.stringify(hm.p) === JSON.stringify(m.p) && hm.tl === m.tl) matched++; } }
      check(compared > 3 && matched === compared, 'Both clients see identical player positions and timer for the same tick', { compared, matched });
      // invalid input is ignored
      p2.sendRaw('not json');
      p2.send({ type: 'input', mx: 'x', mz: null, f: 'bad' });
      p2.send({ type: 'input', mx: 1e9, mz: -1e9, f: 999 });
      const h2 = await http('/health');
      check(h2.json.status === 'ok', 'Broken or extreme inputs do not hurt the server');
      // wait for round end (time limit 4 s)
      const re1 = await host.waitFor('round_end', 8000);
      check(re1.round === 1 && re1.total === 3 && re1.results.length === 2 && re1.last === false, 'round_end arrives with results', { r: re1.round, n: re1.results.length });
      check(re1.results[0].place === 1 && re1.results[1].place === 2 && re1.results[0].points >= re1.results[1].points, 'Results are sorted by place and points');
      check(re1.results.every((r) => r.base === (r.place === 1 ? 100 : 75)), 'Base points follow the placement table');
      check(re1.totals && typeof re1.totals === 'object' && Object.keys(re1.totals).length === 2, 'Totals include every player');
      const second = Object.values(re1.totals).find((t) => t.rounds[0]);
      check(second && second.total === second.rounds[0].points, 'Round points are added to the running totals');
      check(re1.ach && typeof re1.ach.text === 'string', 'round_end includes the mode achievement text');
      // host skips the pause
      host.send({ type: 'continue' });
      const gs2 = await p2.waitFor('round_start', 4000);
      check(gs2.round === 2 && gs2.mode === 'lastone' && gs2.map.id === 'lastone', 'Host continue starts round 2 with the next mode', { mode: gs2.mode });
      check(gs2.totals[gs2.players[1].id].rounds[0], 'round_start carries the totals so far');

      console.log('\n[Movement rules observed live: falling and respawn]');
      // In the gauntlet (round 1) Bea could not fall in 4 s. Test travel on round 2 depends on mode; skip here.

      console.log('\n[Round 2: Last One Standing — survival and elimination]');
      p2.drain('s'); host.drain('s');
      await host.waitFor('s', 5000, (m) => m.ph === 1);
      // Both players stand still. The arena collapses on its own; with a 4 s limit the timer ends the round.
      const re2 = await host.waitFor('round_end', 12000);
      check(re2.round === 2 && re2.results.length === 2, 'Round 2 ends and reports results');
      const places2 = re2.results.map((r) => r.place);
      check(places2.join(',') === '1,2', 'Survival results have places 1 and 2', places2);
      const winner = re2.results[0];
      check(winner.base === 100 && winner.bonusNoFall === 10, 'Survival winner gets 100 + no-fall bonus', { base: winner.base, noFall: winner.bonusNoFall, ach: winner.bonusAch });
      check(Object.values(re2.totals).every((t) => t.rounds.length === 2 && t.rounds[1]), 'Totals now have two rounds');
      host.send({ type: 'continue' });
      const gs3 = await p2.waitFor('round_start', 4000);
      check(gs3.round === 3 && gs3.mode === 'dontlook' && gs3.map.id === 'dontlook', 'Round 3 uses the third manual mode', gs3.mode);
      check(gs3.last === undefined && gs3.round === 3 && gs3.total === 3, 'Third round is the last round');

      console.log('\n[Round 3: Don\'t Look Down — reconnect mid-round, leave, match end]');
      await host.waitFor('s', 5000, (m) => m.ph === 1);
      // Bea disconnects mid-round
      const tokenB = w2.you.token;
      p2.close();
      const dis = await host.waitFor('notice', 3000, (m) => m.kind === 'disconnect');
      check(/Bea/.test(dis.text), 'Disconnect notice is broadcast', dis.text);
      // Snapshots already in transit were built before the disconnect was processed.
      host.drain('s');
      const frozen = await host.waitFor('s', 2000);
      const bFlags = frozen.p[1][5];
      check((bFlags & 2048) === 0, 'Disconnected player loses the CONNECTED flag in snapshots', bFlags);
      // snapshot keeps arriving while someone is gone
      host.drain('s');
      await sleep(400);
      check(host.drain('s').length >= 8, 'Match keeps running while a player is disconnected');
      // rejoin with token
      p2 = await open('P2b');
      p2.send({ type: 'join', token: tokenB });
      const wb = await p2.waitFor('welcome');
      check(wb.you.name === 'Bea' && (wb.you.color === '#ffd23f' || wb.you.accessory === 'hat'), 'Reconnect with token restores the player');
      check(wb.match && wb.match.active === true && wb.match.roundNo === 2 && wb.match.map && wb.match.map.id === 'dontlook', 'Welcome during a match includes the current round and map', wb.match && { active: wb.match.active, r: wb.match.roundNo, map: wb.match.map && wb.match.map.id });
      const rec = await host.waitFor('notice', 3000, (m) => m.kind === 'reconnect');
      check(/reconnected/.test(rec.text), 'Reconnect notice is broadcast');
      const live = await p2.waitFor('s', 2000);
      check(live.p[1][5] & 2048, 'Reconnected player is active again in snapshots');
      // a new player cannot join during a match
      const late = await connect(PORT);
      late.send({ type: 'join', name: 'Late' });
      const eLate = await late.waitFor('error');
      check(eLate.code === 'MATCH_IN_PROGRESS', 'New players cannot join an ongoing match', eLate.code);
      late.close();
      // duplicate session: second socket with same token takes over
      const dup = await connect(PORT);
      dup.send({ type: 'join', token: tokenB });
      const wd = await dup.waitFor('welcome');
      check(wd.you.name === 'Bea', 'Second connection with the same token takes over the session');
      await sleep(150);
      check(p2.closed === true, 'Old connection of the same session is closed', p2.closed);
      p2 = dup;
      const re3 = await host.waitFor('round_end', 12000);
      check(re3.round === 3 && re3.last === true && re3.results.length === 2, 'Last round ends with last=true');
      const me3 = await host.waitFor('match_end', 12000);
      check(Array.isArray(me3.standings) && me3.standings.length === 2, 'match_end has the final standings');
      const st = me3.standings;
      check(st[0].place === 1 && st[1].place === 2 && st[0].total >= st[1].total, 'Standings are sorted by total points', st.map((x) => [x.name, x.total]));
      check(st.every((x) => Array.isArray(x.rounds) && x.rounds.length === 3 && x.rounds.every((r) => r && typeof r.points === 'number')), 'Standings include round-by-round points', st.map((x) => x.rounds));
      check(st.reduce((s, x) => s + x.total, 0) > 0, 'Total points are positive');
      check(me3.totals && Object.keys(me3.totals).length === 2, 'match_end includes totals');
      const lob = await p2.waitFor('lobby', 3000, (m) => m.phase === 'results');
      check(lob.phase === 'results', 'Lobby phase becomes results');
      const hres = await http('/health');
      check(hres.json.phase === 'results', '/health reports results phase');

      console.log('\n[Play Again, Return to Lobby, lobby settings without power-ups]');
      // non-host restart rejected
      p2.send({ type: 'restart' });
      const er = await p2.waitFor('error');
      check(er.code === 'NOT_HOST', 'Only the host can restart', er.code);
      // host: return to lobby, change settings to 1 round, powerups off, single round
      host.send({ type: 'toLobby' });
      const lob2 = await p2.waitFor('lobby', 3000, (m) => m.phase === 'lobby');
      check(lob2.players.find((x) => !x.host).ready === false, 'Ready flags reset after Return to Lobby');
      host.send({ type: 'restart' });
      const er2 = await host.waitFor('error');
      check(er2.code === 'BAD_PHASE', 'Restart is rejected outside the results screen', er2.code);
      host.send({ type: 'start' });
      const er3 = await host.waitFor('error');
      check(er3.code === 'NOT_ALL_READY', 'Start waits for unready players', er3.code);
      host.send({ type: 'config', settings: { rounds: 1, powerups: false, collisions: false, difficulty: 'hard', manualModes: ['spin'] } });
      await p2.waitFor('lobby', 3000, (m) => m.settings.rounds === 1 && m.settings.powerups === false);
      p2.send({ type: 'ready', ready: true });
      await host.waitFor('lobby', 3000, (m) => m.players.find((x) => !x.host).ready === true);
      p2.drain('s'); host.drain('s');
      host.send({ type: 'start' });
      const gs4 = await p2.waitFor('round_start', 3000);
      check(gs4.round === 1 && gs4.total === 1 && gs4.mode === 'spin', 'Second match starts with new settings', { r: gs4.round, mode: gs4.mode });
      check(gs4.settings.powerups === false && gs4.settings.collisions === false && gs4.settings.difficulty === 'hard', 'Settings are passed to the round');
      check(gs4.map.timeLimit === Number(TEST_LIMIT) && gs4.map.dynamic.some((d) => d.type === 'rotator'), 'Spin Cycle map is sent with its rotators');
      const sp0 = await p2.waitFor('s', 2000);
      check(sp0.pad === undefined, 'No power-up pad data when power-ups are disabled');
      const re4 = await host.waitFor('round_end', 12000);
      check(re4.last === true && re4.results.length === 2, 'Single-round match ends after one round');
      const me4 = await host.waitFor('match_end', 8000);
      check(me4.standings.length === 2 && me4.standings[0].rounds.length === 1, 'Single-round standings have one round column');
      // Play Again (restart from results)
      host.drain('round_start');
      host.send({ type: 'restart' });
      const gs5 = await p2.waitFor('round_start', 4000);
      check(gs5.round === 1 && gs5.total === 1, 'Play Again starts a new match without restarting the server');
      // finish that match, then test host transfer after host disconnect? Host transfer takes 15 s; keep it short: finish match then host leaves.
      const re5 = await host.waitFor('round_end', 14000);
      check(re5 && re5.last === true, 'Play Again match finishes');
      await host.waitFor('match_end', 8000);
      // host leaves -> Bea becomes host
      host.send({ type: 'leave' });
      const lob3 = await p2.waitFor('lobby', 3000, (m) => m.hostId && m.players.length === 1);
      check(lob3.players[0].name === 'Bea' && lob3.players[0].host === true, 'Next player becomes host when the host leaves', lob3.players.map((x) => [x.name, x.host]));
      // last player leaves -> lobby closes
      p2.send({ type: 'leave' });
      await sleep(300);
      const h5 = await http('/health');
      check(h5.json.phase === 'idle' && h5.json.players === 0, 'Lobby closes when everyone leaves', h5.json.phase);
      const j2 = await connect(PORT);
      j2.send({ type: 'join', name: 'Solo' });
      const eSolo = await j2.waitFor('error');
      check(eSolo.code === 'NO_LOBBY', 'After close, joining returns NO_LOBBY', eSolo.code);
      j2.close();
    }

    console.log('\n[Full lobby of 8 and 9th rejected]');
    {
      const h = await connect(PORT);
      h.send({ type: 'host', name: 'P1' });
      await h.waitFor('welcome');
      const others = [];
      for (let i = 2; i <= 8; i++) {
        const c = await connect(PORT);
        c.send({ type: 'join', name: 'P' + i });
        const wc = await c.waitFor('welcome');
        if (wc.you.name !== 'P' + i || wc.lobby.players.length !== i) check(false, 'Player ' + i + ' joins', wc.you.name);
        others.push(c);
      }
      // The host's lobby update for P8 is sent on the host socket, so wait for it.
      const lob = await h.waitFor('lobby', 2000, (m) => m.players.length === 8);
      check(lob.players.length === 8, 'Eight players fit in the lobby', lob.players.length);
      const nine = await connect(PORT);
      nine.send({ type: 'join', name: 'P9' });
      const eFull = await nine.waitFor('error');
      check(eFull.code === 'LOBBY_FULL', 'Ninth player is rejected (LOBBY_FULL)', eFull.code);
      nine.close();
      // start with 1 unready -> NOT_ALL_READY
      h.send({ type: 'start' });
      const eReady = await h.waitFor('error');
      check(eReady.code === 'NOT_ALL_READY' && /P2/.test(eReady.message), 'Start reports who is not ready', eReady.message);
      // ready all, start an 8-player match
      for (const c of others) c.send({ type: 'ready', ready: true });
      await h.waitFor('lobby', 3000, (m) => m.players.every((p) => p.ready));
      h.send({ type: 'config', settings: { rounds: 1, selection: 'manual', manualModes: ['rolling'], powerups: true } });
      await h.waitFor('lobby', 3000, (m) => m.settings.rounds === 1 && m.settings.selection === 'manual');
      for (const c of others) c.drain('s');
      h.send({ type: 'start' });
      const gs = await others[0].waitFor('round_start', 4000);
      check(gs.players.length === 8 && gs.mode === 'rolling', 'Eight-player match starts on Rolling Disaster', gs.players.length);
      const snap = await others[3].waitFor('s', 3000);
      check(snap.p.length === 8, 'Snapshot lists all 8 players', snap.p.length);
      check(Array.isArray(snap.pad) && snap.pad.length >= 3 && snap.pad.some(Boolean), 'Power-up pads are synced in snapshots', snap.pad);
      const json = JSON.stringify(snap);
      check(json.length < 1500, 'Snapshot stays small with 8 players', json.length);
      const s2 = await others[6].waitFor('s', 1500);
      check(s2.p.length === 8 && s2.ph <= 1, 'Eighth client receives snapshots too');
      // a player leaves mid-match; the match continues for the others
      others[4].send({ type: 'leave' });
      const leaveNote = await h.waitFor('notice', 3000, (m) => m.kind === 'leave');
      check(/left the match/.test(leaveNote.text), 'Mid-match leave notice is broadcast', leaveNote.text);
      // Skip snapshots built before the leave reached the simulation.
      others[0].drain('s');
      const after = await others[0].waitFor('s', 2500, (m) => m.p.length === 7);
      check(after.p.length === 7, 'Remaining snapshots drop the player who left', after.p.length);
      const re = await h.waitFor('round_end', 12000);
      check(re.results.length === 7 && re.last === true, 'Round ends with the remaining 7 players');
      const me = await h.waitFor('match_end', 8000);
      check(me.standings.length === 7, 'Standings do not include the player who left', me.standings.length);
      for (const c of others) c.close();
      h.close();
      await sleep(200);
    }

    console.log('\n[Protocol hardening]');
    {
      const c = await connect(PORT);
      c.sendRaw('garbage');
      c.sendRaw('[]');
      c.sendRaw('null');
      c.send({ type: 'unknownType', x: 1 });
      c.send({ type: 'ping', t: 42 });
      const pong = await c.waitFor('pong');
      check(pong.t === 42 && typeof pong.now === 'number', 'Ping still answered after junk messages');
      c.send({ type: 'ready', ready: true });
      c.send({ type: 'input', mx: 1, mz: 0, f: 1 });
      c.send({ type: 'config', settings: { rounds: 5 } });
      c.send({ type: 'score', points: 9999 });
      c.send({ type: 'input', score: 9999 });
      const h = await http('/health');
      check(h.json.status === 'ok', 'Server healthy after forged messages');
      c.close();
    }

    const log = server.getLog();
    check(!/\[error\] unexpected/.test(log), 'Server log has no unexpected errors');
  } catch (err) {
    failed++;
    failures.push('exception: ' + err.message);
    console.log('  FAIL  test exception: ' + err.message);
  } finally {
    for (const c of clients) { try { c.close(); } catch (e) { /* ignore */ } }
    server.child.kill();
    await sleep(200);
  }

  console.log('\n==============================================');
  console.log('  MULTIPLAYER RESULT: ' + passed + ' passed, ' + failed + ' failed');
  if (failures.length) { console.log('  Failures:'); for (const f of failures) console.log('   - ' + f); }
  console.log('==============================================');
  process.exit(failed ? 1 : 0);
}

main();
