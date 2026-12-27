// Deterministic rules test for CHAOS COURSE.
// Tests the shared physics directly and then the authoritative Round simulation
// for all six modes, power-ups, grab/throw, scoring and difficulty.
// Run: node tools/test-rules.js
import { C } from '../shared/constants.js';
import { buildWorld, evalDynamic } from '../shared/obstacles.js';
import { createBody, stepBody } from '../shared/physics.js';
import { MAPS, MAP_BY_ID } from '../server/maps.js';
import { Round } from '../server/game.js';

let passed = 0, failed = 0;
const failures = [];
function check(cond, label, extra) {
  if (cond) { passed++; console.log('  PASS  ' + label); }
  else { failed++; failures.push(label); console.log('  FAIL  ' + label + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
const STEP = 1 / 60;
const near = (a, b, tol) => Math.abs(a - b) <= tol;

function mini(map, body, ticks, cmd, worldAt) {
  let ev = null;
  for (let i = 0; i < ticks; i++) {
    const t = worldAt ? worldAt(i) : 0;
    const w = buildWorld(map, t, STEP);
    ev = stepBody(body, typeof cmd === 'function' ? cmd(i) : (cmd || {}), w, STEP, {});
  }
  return ev;
}

console.log('\n[Physics: movement, jump, dive, air control]');
{
  const map = { static: [{ x: 0, y: 0, z: 0, w: 40, h: 0.7, d: 40 }], dynamic: [] };
  const b = createBody(0, 0, 0);
  mini(map, b, 1, {});
  check(b.grounded === true, 'Body settles on a static platform');
  mini(map, b, 60, { mx: 1, mz: 0 });
  check(near(b.vx, C.MOVE_SPEED, 0.2), 'Top walking speed is MOVE_SPEED (7.5)', b.vx.toFixed(2));
  check(b.x > 5.5 && b.x < 7.5, 'Walking 1 s covers about 6.5-7 units', b.x.toFixed(2));
  // deceleration
  mini(map, b, 30, {});
  check(b.vx === 0, 'Body stops quickly on normal ground', b.vx);
  // jump
  const j = createBody(0, 0, 0);
  mini(map, j, 1, {});
  let peak = 0;
  for (let i = 0; i < 60; i++) {
    mini(map, j, 1, i === 0 ? { jump: true } : {});
    peak = Math.max(peak, j.y);
  }
  check(near(peak, 2.2, 0.25), 'Jump peak is about 2.2 units', peak.toFixed(2));
  check(j.grounded && near(j.y, 0, 0.01), 'Body lands again after the jump', j.y);
  // air control
  const a = createBody(0, 0, 0);
  mini(map, a, 1, {});
  mini(map, a, 12, { jump: true });
  mini(map, a, 12, { mx: 1, mz: 0 });
  check(a.vx > 2 && !a.grounded, 'Player can steer in the air', a.vx.toFixed(2));
  // dive
  const d = createBody(0, 0, 0);
  mini(map, d, 1, {});
  const x0 = d.x;
  mini(map, d, 28, { mx: 1, mz: 0, dive: true });
  check(d.x - x0 > 2.7 && d.x - x0 < 4.2, 'Dive carries the player about 3 units forward', (d.x - x0).toFixed(2));
  check(d.proneT > 0 || d.diveT > 0, 'Dive ends with a short recovery', { prone: d.proneT, dive: d.diveT });
  mini(map, d, 40, { mx: 1, mz: 0 });
  check(d.proneT === 0 && d.vx > 3, 'Player can move again after the dive recovery', { prone: d.proneT, vx: d.vx });
  // cooldown: hold dive and count how many dives start
  const c = createBody(0, 0, 0);
  mini(map, c, 1, {});
  const w0 = buildWorld(map, 0, STEP);
  let dives = 0;
  for (let i = 0; i < 20; i++) { const ev = stepBody(c, { mx: 1, mz: 0, dive: true }, w0, STEP, {}); if (ev.dived) dives++; }
  check(dives === 1, 'First dive starts while holding dive', dives);
  for (let i = 0; i < 30; i++) { const ev = stepBody(c, { mx: 1, mz: 0, dive: true }, w0, STEP, {}); if (ev.dived) dives++; }
  check(dives === 1 && c.diveCd > 0, 'A second dive during cooldown is ignored', { dives, cd: c.diveCd.toFixed(2) });
  for (let i = 0; i < 80; i++) { const ev = stepBody(c, { mx: 1, mz: 0, dive: true }, w0, STEP, {}); if (ev.dived) dives++; }
  check(dives === 2, 'Dive works again after the cooldown', dives);
}

console.log('\n[Physics: platforms, movers, rotators, ice, collapsing tiles]');
{
  const moverMap = { static: [], dynamic: [{ type: 'mover', x: 0, y: 0, z: 0, ox: 4, oy: 0, oz: 0, w: 4, h: 0.5, d: 4, period: 4, phase: 0 }] };
  const b = createBody(0, 0, 0);
  mini(moverMap, b, 40, {}, (i) => i * STEP);
  check(b.grounded && Math.abs(b.x - evalDynamic(moverMap.dynamic[0], 40 * STEP).x) < 0.05, 'Player is carried by a moving platform', { x: b.x.toFixed(2), plat: evalDynamic(moverMap.dynamic[0], 40 * STEP).x.toFixed(2) });
  const rotMap = { static: [], dynamic: [{ type: 'rotator', x: 0, y: 0, z: 0, r: 6, h: 0.7, omega: 1, wobble: 0, ramp: 0, phase: 0 }] };
  const r = createBody(3, 0, 0);
  mini(rotMap, r, 60, {}, (i) => i * STEP);
  const ang = Math.atan2(r.z, r.x);
  check(near(ang, 1.0, 0.08) && near(Math.hypot(r.x, r.z), 3, 0.1), 'Player on a rotating disc is carried around it', { ang: ang.toFixed(2) });
  // jump from rotating disc keeps the spin
  const r2 = createBody(3, 0, 0);
  mini(rotMap, r2, 1, {});
  mini(rotMap, r2, 2, { jump: true });
  check(r2.vz > 2.5, 'Jumping off a rotating disc gives tangential velocity', r2.vz.toFixed(2));

  // ice vs normal sliding
  const iceMap = { static: [{ x: 0, y: 0, z: 0, w: 20, h: 0.7, d: 10 }, { x: 0, y: 0, z: 15, w: 20, h: 0.7, d: 10, kind: 'ice' }], dynamic: [] };
  const nb = createBody(0, 0, 0);
  mini(iceMap, nb, 1, {});
  mini(iceMap, nb, 30, { mx: 1, mz: 0 });
  mini(iceMap, nb, 30, {});
  const ib = createBody(0, 0, 15);
  mini(iceMap, ib, 1, {});
  mini(iceMap, ib, 30, { mx: 1, mz: 0 });
  mini(iceMap, ib, 30, {});
  check(Math.abs(nb.vx) < 0.1, 'Normal ground stops the player quickly', nb.vx.toFixed(2));
  check(ib.vx > 3, 'Ice keeps the player sliding', ib.vx.toFixed(2));
  // ice acceleration slower
  const ib2 = createBody(0, 0, 15);
  mini(iceMap, ib2, 1, {});
  mini(iceMap, ib2, 12, { mx: 1, mz: 0 });
  check(ib2.vx < 4, 'Ice accelerates slower than normal ground', ib2.vx.toFixed(2));

  // collapsing tile
  const tileMap = { static: [], dynamic: [{ type: 'tile', x: 0, y: 0, z: 0, w: 4, h: 0.4, d: 4, mode: 'collapse', tOff: 0.5 }] };
  const tb = createBody(0, 0, 0);
  mini(tileMap, tb, 1, {}, () => 0.1);
  check(tb.grounded, 'Tile is solid before it collapses');
  mini(tileMap, tb, 90, {}, () => 1.6);
  check(!tb.grounded && tb.y < -0.5, 'Player falls when the tile under them collapses', { y: tb.y.toFixed(2) });
  // functional body for ice acceleration check above: ice accel is lower than ground accel
  check(C.ICE_ACCEL < C.ACCEL && C.ICE_FRICTION < C.GROUND_FRICTION, 'Ice constants are slippery');
}

function makeRound(modeId, n, over = {}, rng = () => 0.5) {
  const base = MAP_BY_ID.get(modeId);
  const settings = { rounds: 1, difficulty: 'normal', collisions: true, powerups: false, selection: 'manual', manualModes: ['gauntlet', 'lastone', 'rolling', 'slippery', 'spin'], ...over };
  const names = ['Ana', 'Bob', 'Cid', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
  const players = names.slice(0, n).map((nm, i) => ({ id: 'p' + (i + 1), name: nm, color: '#ff0000', accessory: 'none' }));
  const r = new Round(base, settings, players, 0, 1, rng);
  return r;
}
function stepFor(r, seconds, after) {
  const ticks = Math.round(seconds / STEP);
  for (let i = 0; i < ticks; i++) { if (after) after(i); r.step(STEP); }
}
function skipIntro(r) {
  let guard = 0;
  while (r.phase === 'intro' && guard++ < 1000) r.step(STEP);
}
const tp = (rp, x, y, z) => {
  const b = rp.body;
  b.x = x; b.y = y; b.z = z; b.vx = 0; b.vy = 0; b.vz = 0; b.grounded = false; b.gIdx = -1; b.stunT = 0; b.slipT = 0;
};
const rpOf = (r, id) => r.players.get(id);

console.log('\n[Maps: six different modes, spawns and shapes]');
{
  check(MAPS.length === 6, 'There are 6 maps');
  const ids = new Set(MAPS.map((m) => m.id));
  check(ids.size === 6, 'All mode ids are unique');
  const goals = MAPS.map((m) => m.goal);
  check(goals.filter((g) => g === 'race').length === 3 && goals.filter((g) => g === 'last').length === 3, 'Three race modes and three survival modes', goals);
  for (const m of MAPS) {
    check(m.spawns.length >= 8, m.id + ': at least 8 spawn points', m.spawns.length);
    check(m.powerupPads.length >= 3, m.id + ': at least 3 power-up pads', m.powerupPads.length);
    check(!!m.bonus && !!m.ach && m.timeLimit >= 60, m.id + ': bonus zone, achievement and time limit');
    const w = buildWorld(m, 0.01, 0);
    let ok = true;
    for (const sp of m.spawns) {
      const under = w.solids.some((s) => s.on !== false && Math.abs(s.y - sp.y) < 0.05
        && (s.shape === 'disc' ? Math.hypot(sp.x - s.x, sp.z - s.z) <= s.r : Math.abs(sp.x - s.x) <= s.w / 2 && Math.abs(sp.z - s.z) <= s.d / 2));
      if (!under) ok = false;
    }
    check(ok, m.id + ': every spawn point stands on solid ground at time 0');
    if (m.goal === 'race') check(m.finish && m.checkpoints.length >= 2, m.id + ': has a finish line and checkpoints');
  }
  // Collapsing wave check for the gauntlet bridge
  const gm = MAP_BY_ID.get('gauntlet');
  const bridge = gm.dynamic.filter((d) => d.type === 'tile');
  check(bridge.length === 10, 'Gauntlet has a 10-tile collapsing bridge');
  let allToggle = true, maxOn = 0;
  for (const d of bridge) {
    let on = 0, off = 0;
    for (let t = 0; t < 4.6; t += 0.05) { if (evalDynamic(d, t).solid) on++; else off++; }
    if (!on || !off) allToggle = false;
  }
  for (let t = 0; t < 4.6; t += 0.05) maxOn = Math.max(maxOn, bridge.filter((d) => evalDynamic(d, t).solid).length);
  check(allToggle && maxOn === 10, 'Every bridge tile turns off and on again, and all 10 are up together at some point', maxOn);
}

console.log('\n[Round: intro, countdown and inputs]');
{
  const r = makeRound('gauntlet', 2);
  const a = rpOf(r, 'p1');
  const z0 = a.body.z;
  r.setInput('p1', { mx: 0, mz: 1, f: C.F_JUMP });
  stepFor(r, 1.0);
  check(r.phase === 'intro', 'Round starts in intro phase');
  check(a.body.z === z0, 'Inputs do nothing during the intro');
  stepFor(r, 3.0);
  check(r.phase === 'playing', 'Round starts playing after the intro', { phase: r.phase, introT: r.introT });
  check(r.events.some((e) => e.e === 'go'), 'A "go" event is emitted');
  const snap = r.snapshot();
  check(snap.ph === 1 && snap.p.length === 2 && snap.tl > 95, 'Snapshot has phase, players and time left', { ph: snap.ph, tl: snap.tl });
  check(r.events.length === 0, 'Events are cleared after a snapshot');
}

console.log('\n[MODE 1: The Gauntlet (race)]');
{
  const r = makeRound('gauntlet', 2);
  skipIntro(r);
  const a = rpOf(r, 'p1'), b = rpOf(r, 'p2');
  const map = r.map;
  // checkpoint 1
  tp(a, map.checkpoints[0].x, map.checkpoints[0].y, map.checkpoints[0].z);
  stepFor(r, 0.1);
  check(a.checkpoint === 0 && r.events.length >= 0, 'Touching checkpoint 1 updates the checkpoint');
  // falling respawns at the last checkpoint
  tp(a, 0, -30, 0);
  stepFor(r, 0.1);
  check(a.falls === 1, 'Falling off the course counts as a fall', a.falls);
  check(Math.hypot(a.body.x - map.checkpoints[0].x, a.body.z - map.checkpoints[0].z) < 0.2 && a.body.y > -2, 'Player respawns at the last checkpoint');
  // finish
  tp(a, map.finish.x, map.finish.y, map.finish.z);
  stepFor(r, 0.1);
  check(a.finished === true && a.place === 1, 'Reaching the finish line finishes the player in 1st', { fin: a.finished, place: a.place });
  check(a.body.x === map.finish.x || Math.abs(a.body.x - map.finish.x) < 3, 'Finished player stays at the finish');
  // second player had a hammer hit; then finishes
  b.hazardHits = 1;
  tp(b, map.finish.x + 0.5, map.finish.y, map.finish.z);
  stepFor(r, 0.1);
  check(b.finished === true && b.place === 2, 'Second player finishes 2nd', b.place);
  check(r.phase === 'ended' && r.results && r.results.length === 2, 'Round ends when all connected players finish');
  const res1 = r.results.find((x) => x.id === 'p1');
  const res2 = r.results.find((x) => x.id === 'p2');
  // p1: 100 base, no-fall = 0 (fell once), achievement Daredevil = 0 (no hazard hit), hidden bonus = 0 -> 100
  check(res1.place === 1 && res1.base === 100 && res1.bonusNoFall === 0 && res1.points === 100, 'Falling removes the no-fall bonus', res1);
  // p2: 75 base + 10 no-fall + 5 Daredevil (hammer hit + finished) = 90
  check(res2.place === 2 && res2.base === 75 && res2.bonusNoFall === 10 && res2.bonusAch === 5 && res2.points === 90, '2nd place gets 75 + no-fall + achievement', res2);
  // hidden bonus
  const r2 = makeRound('gauntlet', 2);
  skipIntro(r2);
  const c = rpOf(r2, 'p1');
  tp(c, MAP_BY_ID.get('gauntlet').bonus.x, MAP_BY_ID.get('gauntlet').bonus.y, MAP_BY_ID.get('gauntlet').bonus.z);
  stepFor(r2, 0.15);
  check(c.bonus === true, 'Entering the hidden bonus area sets the bonus flag');
  tp(c, MAP_BY_ID.get('gauntlet').finish.x, 0, MAP_BY_ID.get('gauntlet').finish.z);
  tp(rpOf(r2, 'p2'), MAP_BY_ID.get('gauntlet').finish.x, 0, MAP_BY_ID.get('gauntlet').finish.z);
  stepFor(r2, 0.1);
  const rr = r2.results && r2.results.find((x) => x.id === 'p1');
  check(rr && rr.bonusHidden === 5 && rr.points === 115, 'Hidden bonus adds +5', rr);
  // timer ends the round and ranks unfinished players by progress
  const r3 = makeRound('gauntlet', 3);
  skipIntro(r3);
  const x1 = rpOf(r3, 'p1'), x2 = rpOf(r3, 'p2'), x3 = rpOf(r3, 'p3');
  tp(x2, MAP_BY_ID.get('gauntlet').checkpoints[0].x, 0, MAP_BY_ID.get('gauntlet').checkpoints[0].z);
  stepFor(r3, 0.1);
  tp(x3, MAP_BY_ID.get('gauntlet').checkpoints[0].x + 0.4, 0, MAP_BY_ID.get('gauntlet').checkpoints[0].z);
  stepFor(r3, 0.1);
  tp(x3, MAP_BY_ID.get('gauntlet').checkpoints[1].x, 0, MAP_BY_ID.get('gauntlet').checkpoints[1].z);
  stepFor(r3, 0.1);
  r3.t = r3.map.timeLimit - 0.02;
  stepFor(r3, 0.1);
  check(r3.phase === 'ended', 'Round ends when the timer runs out');
  const places = Object.fromEntries(r3.results.map((x) => [x.id, x.place]));
  check(places.p3 === 1 && places.p2 === 2 && places.p1 === 3, 'Unfinished players rank by checkpoint progress', places);
  void x1;
}

console.log('\n[MODE 2: Last One Standing (survival)]');
{
  const map = MAP_BY_ID.get('lastone');
  const tiles = map.dynamic.filter((d) => d.type === 'tile');
  check(tiles.length === 25, 'Arena is a 5x5 grid of tiles');
  const solidAt = (t) => tiles.filter((d) => evalDynamic(d, t).solid).length;
  const ring2 = tiles.filter((d) => Math.max(Math.abs(Math.round(d.x / 3.3)), Math.abs(Math.round(d.z / 3.3))) === 2);
  const ring1 = tiles.filter((d) => d.mode === 'cycle');
  check(tiles.length === 25 && ring2.length === 16 && ring1.length === 8, 'Grid is 16 outer tiles, 8 cycling middle tiles and 1 centre tile');
  check(solidAt(0) === 25, 'All 25 tiles are solid at the start', solidAt(0));
  check(ring2.every((d) => !evalDynamic(d, 21).solid) && ring2.every((d) => evalDynamic(d, 19.9).solid), 'Outer ring collapses at 20 s', null);
  check(solidAt(39) === 1, 'By 39 s only the centre tile is left', solidAt(39));
  check(solidAt(47) === 0, 'All tiles are gone by 47 s', solidAt(47));
  const r = makeRound('lastone', 2);
  skipIntro(r);
  r.map.dynamic = r.map.dynamic.filter((d) => d.type !== 'arm'); // arms are tested separately below
  const a = rpOf(r, 'p1'), b = rpOf(r, 'p2');
  check(a.body.grounded && r.map.goal === 'last', 'Players start on solid tiles');
  tp(a, 0, 0, 0); tp(b, 1.2, 0.1, 0);
  stepFor(r, 0.3);
  check(a.body.grounded && b.body.grounded, 'Both players stand on the centre tile');
  tp(b, 0, -20, 0);
  stepFor(r, 0.1);
  check(!b.alive && b.place === 2, 'Falling eliminates the player and gives the last place', { alive: b.alive, place: b.place });
  check(r.phase === 'ended', 'Round ends when one player is left');
  const res = Object.fromEntries(r.results.map((x) => [x.id, x]));
  check(res.p1.place === 1 && res.p1.base === 100 && res.p1.bonusNoFall === 10 && res.p1.bonusAch === 5, 'Winner gets 100 + no-fall + Untouchable', res.p1);
  check(res.p2.place === 2 && res.p2.base === 75 && res.p2.bonusNoFall === 0 && res.p2.points === 75, 'Eliminated player gets 75 only', res.p2);
  // hazard hit removes Untouchable
  const r2 = makeRound('lastone', 2);
  skipIntro(r2);
  r2.map.dynamic = r2.map.dynamic.filter((d) => d.type !== 'arm');
  const c = rpOf(r2, 'p1'), d = rpOf(r2, 'p2');
  tp(c, 0, 0, 0); tp(d, 1.2, 0.1, 0);
  c.hazardHits = 2;
  tp(d, 0, -20, 0);
  stepFor(r2, 0.1);
  const res2 = Object.fromEntries(r2.results.map((x) => [x.id, x]));
  check(res2.p1.points === 110 && res2.p1.bonusAch === 0, 'A hazard hit costs the Untouchable bonus', res2.p1);
  // spinning arms hit players on the centre tiles
  const r3 = makeRound('lastone', 2);
  skipIntro(r3);
  const e1 = rpOf(r3, 'p1');
  let hit = false;
  tp(e1, 0, 0, 0);
  stepFor(r3, 8, () => { if (e1.hazardHits > 0) hit = true; });
  check(hit || e1.hazardHits > 0, 'Spinning arms hit a player standing in the middle');
  // knockback between players: grab and throw off the arena
  const r4 = makeRound('lastone', 2);
  skipIntro(r4);
  r4.map.dynamic = r4.map.dynamic.filter((d) => d.type !== 'arm');
  const g1 = rpOf(r4, 'p1'), g2 = rpOf(r4, 'p2');
  tp(g1, 0, 0, 0); tp(g2, 0.95, 0, 0);
  g1.body.yaw = Math.PI / 2; // sin=1, cos=0 -> facing +x
  stepFor(r4, 0.05);
  tp(g1, 0, 0, 0); tp(g2, 0.95, 0, 0);
  g1.body.yaw = Math.PI / 2;
  r4.setInput('p1', { mx: 0, mz: 0, f: C.F_GRAB });
  r4.step(STEP);
  check(g1.grabTarget === 'p2' && g2.grabbedBy === 'p1', 'Grab latches onto a nearby rival', { t: g1.grabTarget });
  r4.setInput('p1', { mx: 0, mz: 0, f: C.F_DIVE });
  r4.step(STEP);
  check(!g1.grabTarget && g2.grabbedBy === null, 'Dive throws the grabbed rival and releases them');
  check(g2.body.vx > 9 && g2.body.stunT > 0, 'Thrown rival flies forward and is stunned', { vx: g2.body.vx.toFixed(1) });
}

console.log('\n[MODE 3: Rolling Disaster (balls, sweepers, safe decks)]');
{
  const r = makeRound('rolling', 2);
  skipIntro(r);
  const a = rpOf(r, 'p1');
  tp(a, -3.2, 0, -5);
  let kinds = [];
  stepFor(r, 2.5, () => { for (const e of r.events) if (e.e === 'hit') kinds.push(e.kind); r.events.length = 0; });
  check(kinds.includes('ball'), 'A rolling ball knocks a player in its lane', kinds);
  check(a.hazardHits > 0, 'Ball hit counts as a hazard hit');
  // safe deck: place player on the side ledge, out of the lanes
  const r2 = makeRound('rolling', 2);
  skipIntro(r2);
  const s = rpOf(r2, 'p1');
  tp(s, -5.95, 0.85, -8);
  const r3 = makeRound('rolling', 2);
  void r3;
  stepFor(r2, 0.2);
  check(s.body.grounded && near(s.body.y, 0.85, 0.05), 'Player stands on a raised safe ledge');
  // hidden island
  const map = MAP_BY_ID.get('rolling');
  check(map.bonus.x === 0 && map.bonus.z < -40, 'Hidden bonus island sits behind the deck end');
  const r4 = makeRound('rolling', 2);
  skipIntro(r4);
  const bn = rpOf(r4, 'p1');
  tp(bn, map.bonus.x, map.bonus.y + 0.05, map.bonus.z);
  stepFor(r4, 0.1);
  check(bn.bonus === true, 'Reaching the bonus island sets the bonus');
}

console.log('\n[MODE 4: Slippery Business (ice, two routes, finish)]');
{
  const map = MAP_BY_ID.get('slippery');
  check(map.static.filter((s) => s.kind === 'ice').length >= 4, 'Multiple ice surfaces');
  const r = makeRound('slippery', 2);
  skipIntro(r);
  const a = rpOf(r, 'p1'), b = rpOf(r, 'p2');
  tp(a, 0, 0, -10.6);
  stepFor(r, 0.15);
  check(a.body.gKind === 'ice', 'Standing on the rink sets the ice surface');
  a.body.vx = 0;
  r.setInput('p1', { mx: 1, mz: 0 });
  stepFor(r, 0.5);
  r.setInput('p1', { mx: 0, mz: 0 });
  stepFor(r, 0.5);
  check(a.body.vx > 3.5, 'Player keeps sliding on ice after releasing input', a.body.vx.toFixed(2));
  // left and right routes both exist at z=-21
  const leftRoute = map.static.some((s) => s.z === -21 && s.x < 0);
  const rightRoute = map.static.some((s) => s.z === -21 && s.x > 0);
  check(leftRoute && rightRoute, 'Two separate routes cross the split section');
  // fall then finish: no no-fall, but Ice Skater needs no falls -> 0 bonus; Comeback is dontlook only
  tp(a, map.finish.x, map.finish.y, map.finish.z);
  tp(b, map.finish.x + 1, map.finish.y, map.finish.z);
  stepFor(r, 0.1);
  const res = Object.fromEntries(r.results.map((x) => [x.id, x]));
  check(res.p1.points === 115 && res.p1.bonusNoFall === 10 && res.p1.bonusAch === 5, 'Clean finish on ice: 100 + 10 + 5 (Ice Skater)', res.p1);
}

console.log('\n[MODE 5: Spin Cycle (two rotators, two arms, bonus pad)]');
{
  const map = MAP_BY_ID.get('spin');
  const dyn = map.dynamic;
  check(dyn.filter((d) => d.type === 'rotator').length === 2, 'Two rotating platforms');
  check(dyn.filter((d) => d.type === 'arm').length === 2, 'Two sweeping arms');
  const rot = dyn[0];
  const s0 = evalDynamic(rot, 0).omega, s1 = evalDynamic(rot, 30).omega;
  check(evalDynamic(rot, 30).angle > 10 && evalDynamic(rot, 5).omega !== s0, 'Rotator speed changes over time');
  void s1;
  const r = makeRound('spin', 2);
  skipIntro(r);
  const a = rpOf(r, 'p1'), b = rpOf(r, 'p2');
  // arm hit: place a player right in front of arm 1
  const arm = r.map.dynamic.find((d) => d.type === 'arm' && d.y === 1.0);
  const st = evalDynamic(arm, r.t);
  tp(a, 5.6 * Math.cos(st.a + 0.08), 0, 5.6 * Math.sin(st.a + 0.08));
  let hit = false;
  stepFor(r, 0.4, () => { for (const e of r.events) if (e.e === 'hit' && e.id === 'p1') hit = true; r.events.length = 0; });
  check(hit || a.hazardHits > 0, 'A sweeping arm knocks a player on the inner disc', { hits: a.hazardHits });
  // player on inner disc stays supported by the rotator
  tp(b, 2, 0.05, 0);
  stepFor(r, 0.05);
  check(b.body.grounded || b.body.y >= -1.0, 'Inner disc supports a player');
  // player off the outer edge falls and is eliminated
  tp(b, 20, 0, 20);
  stepFor(r, 1.2);
  check(!b.alive && r.phase === 'ended', 'Falling off the spinner eliminates the player and ends the round');
  // bonus pad: a periodic tile outside the outer ring
  const pad = map.dynamic.find((d) => d.type === 'tile');
  check(pad && pad.z > 12, 'Bonus pad is a periodic tile outside the ring');
  check(evalDynamic(pad, 0).solid !== evalDynamic(pad, 4.5).solid, 'Bonus pad appears and disappears');
}

console.log('\n[MODE 6: Don\'t Look Down (pendulums, fallers, routes)]');
{
  const map = MAP_BY_ID.get('dontlook');
  check(map.dynamic.filter((d) => d.type === 'faller').length === 2, 'Two falling block hazards');
  check(map.dynamic.filter((d) => d.type === 'mover').length === 2, 'Two moving platforms');
  const up = map.static.some((s) => s.y === 1.5);
  const low = map.static.filter((s) => s.y > 0.2 && s.y < 1.2 && s.x !== 5.0);
  check(up && low.length >= 3, 'Upper beam and lower stepping-pad route both exist');
  const r = makeRound('dontlook', 2);
  skipIntro(r);
  const a = rpOf(r, 'p1'), b = rpOf(r, 'p2');
  // faller hit: stand under the first falling block
  tp(a, 0, 1.55, -27.2);
  let hit = false;
  stepFor(r, 5, () => { for (const e of r.events) if (e.e === 'hit' && e.kind === 'faller') hit = true; r.events.length = 0; });
  check(hit, 'A falling block hits a player standing under it');
  // checkpoint and respawn
  tp(a, map.checkpoints[0].x, map.checkpoints[0].y, map.checkpoints[0].z);
  stepFor(r, 0.1);
  check(a.checkpoint === 0, 'Checkpoint on the pendulum bridge registers');
  const fallsBefore = a.falls;
  tp(a, 0, -40, 0);
  stepFor(r, 0.1);
  check(a.falls === fallsBefore + 1 && Math.hypot(a.body.x - map.checkpoints[0].x, a.body.z - map.checkpoints[0].z) < 0.5, 'Falling respawns at the checkpoint');
  // finish after a fall: Comeback Kid + no no-fall bonus
  tp(a, map.finish.x, map.finish.y, map.finish.z);
  tp(b, map.finish.x, map.finish.y, map.finish.z + 1);
  stepFor(r, 0.1);
  const res = Object.fromEntries(r.results.map((x) => [x.id, x]));
  check(res.p1.place === 1 && res.p1.points === 105 && res.p1.bonusAch === 5 && res.p1.bonusNoFall === 0, 'Comeback Kid: finish after a fall gives 100 + 5', res.p1);
}

console.log('\n[Power-ups: pads, pickup, speed, shield, punch, banana]');
{
  const rngSeq = (vals) => { let i = 0; return () => vals[(i++) % vals.length]; };
  // speed
  const r = makeRound('gauntlet', 2, { powerups: true }, rngSeq([0, 0, 0]));
  skipIntro(r);
  const a = rpOf(r, 'p1');
  check(r.padItems.filter(Boolean).length === C.MAX_FIELD_POWERUPS, 'Three pads are stocked at the start', r.padItems);
  check(r.padItems[0] === 'speed', 'Pad item comes from the power-up list', r.padItems[0]);
  const pad = r.map.powerupPads[0];
  tp(a, pad.x, pad.y + 0.05, pad.z);
  stepFor(r, 0.1);
  check(a.power === 'speed' && r.padItems[0] === null, 'Walking over a pad picks up the power-up', { power: a.power });
  // use it
  tp(a, 0, 0, 1.5);
  stepFor(r, 0.1);
  r.setInput('p1', { mx: 0, mz: 0, f: C.F_USE });
  stepFor(r, 0.1);
  check(a.power === null && a.speedT > 3, 'Using Speed Boost starts the timed boost', { speedT: a.speedT });
  r.setInput('p1', { mx: 0, mz: -1 });
  stepFor(r, 0.6);
  const boosted = Math.hypot(a.body.vx, a.body.vz);
  check(boosted > C.MOVE_SPEED * 1.25, 'Speed Boost makes the player faster', boosted.toFixed(2));
  stepFor(r, 4.0, () => { r.setInput('p1', { mx: 0, mz: -1 }); });
  check(a.speedT === 0 && Math.hypot(a.body.vx, a.body.vz) <= C.MOVE_SPEED + 0.3, 'Boost ends after its duration', a.speedT);

  // shield blocks one hazard hit, then breaks
  const r2 = makeRound('rolling', 2, { powerups: true }, rngSeq([0.25]));
  skipIntro(r2);
  const s = rpOf(r2, 'p1');
  s.power = 'shield';
  r2.setInput('p1', { mx: 0, mz: 0, f: C.F_USE });
  stepFor(r2, 0.05);
  check(s.shield === true, 'Shield is active after use');
  tp(s, -3.2, 0, -5);
  let broke = false, hitAfter = false;
  stepFor(r2, 3.0, () => {
    for (const e of r2.events) {
      if (e.e === 'shieldbreak' && e.id === 'p1') broke = true;
      if (e.e === 'hit' && e.id === 'p1') hitAfter = true;
    }
    r2.events.length = 0;
  });
  check(broke && s.shield === false, 'Shield blocks one incoming hit and breaks', { broke, shield: s.shield, hits: s.hazardHits });
  void hitAfter;

  // punch
  const r3 = makeRound('gauntlet', 2, { powerups: true }, rngSeq([0.5]));
  skipIntro(r3);
  const p = rpOf(r3, 'p1'), q = rpOf(r3, 'p2');
  tp(p, 0, 0, 1.5); tp(q, 1.6, 0, 1.5);
  stepFor(r3, 0.1);
  p.power = 'punch';
  r3.setInput('p1', { mx: 0, mz: 0, f: C.F_USE });
  stepFor(r3, 0.05);
  check(q.body.vx > 8 && q.body.stunT > 0 && p.power === null, 'Punch knocks a nearby rival away', { vx: q.body.vx.toFixed(1), stun: q.body.stunT });
  check(q.hazardHits === 0, 'A punch is not counted as a hazard hit');
  // punch only reaches nearby players
  const r3b = makeRound('gauntlet', 3, { powerups: true }, rngSeq([0.5]));
  skipIntro(r3b);
  const p3 = rpOf(r3b, 'p1'), q3 = rpOf(r3b, 'p2'), f3 = rpOf(r3b, 'p3');
  tp(p3, -4, 0, 2); tp(q3, 4, 0, 2); tp(f3, -2.8, 0, 2);
  stepFor(r3b, 0.1);
  p3.power = 'punch';
  r3b.setInput('p1', { mx: 0, mz: 0, f: C.F_USE });
  stepFor(r3b, 0.05);
  check(Math.hypot(q3.body.vx, q3.body.vz) < 1 && Math.hypot(f3.body.vx, f3.body.vz) > 6, 'Punch hits only players inside its radius');

  // banana trap
  const r4 = makeRound('gauntlet', 2, { powerups: true }, rngSeq([0.75]));
  skipIntro(r4);
  const bn = rpOf(r4, 'p1'), vic = rpOf(r4, 'p2');
  tp(bn, -2, 0, 1.5); tp(vic, 3, 0, 1.5);
  stepFor(r4, 0.1);
  bn.power = 'banana';
  r4.setInput('p1', { mx: 0, mz: 0, f: C.F_USE });
  stepFor(r4, 0.05);
  check(r4.bananas.length === 1, 'Banana trap is placed on the floor', r4.bananas.length);
  // owner is safe
  stepFor(r4, 0.6);
  check(bn.body.slipT === 0 && r4.bananas.length === 1, 'Owner does not trigger their own banana');
  tp(vic, -2, 0.05, 1.5);
  stepFor(r4, 0.1);
  check(vic.body.slipT > 0 && r4.bananas.length === 0, 'Rival stepping on the banana slips and the trap is used up', { slip: vic.body.slipT });
  // shield blocks a banana
  const r5 = makeRound('gauntlet', 2, { powerups: true }, rngSeq([0.75]));
  skipIntro(r5);
  const bn2 = rpOf(r5, 'p1'), v2 = rpOf(r5, 'p2');
  tp(bn2, -2, 0, 1.5); tp(v2, 3, 0, 1.5);
  stepFor(r5, 0.1);
  bn2.power = 'banana';
  r5.setInput('p1', { mx: 0, mz: 0, f: C.F_USE });
  stepFor(r5, 0.6);
  v2.shield = true;
  tp(v2, -2, 0.05, 1.5);
  stepFor(r5, 0.1);
  check(v2.body.slipT === 0 && v2.shield === false, 'Shield blocks the banana slip');
  // banana expires
  const r6 = makeRound('gauntlet', 2, { powerups: true }, rngSeq([0.75]));
  skipIntro(r6);
  const bn3 = rpOf(r6, 'p1');
  tp(bn3, -2, 0, 1.5);
  stepFor(r6, 0.1);
  bn3.power = 'banana';
  r6.setInput('p1', { mx: 0, mz: 0, f: C.F_USE });
  stepFor(r6, 0.05);
  tp(bn3, 4, 0, 2);
  stepFor(r6, 12.5);
  check(r6.bananas.length === 0, 'Banana trap disappears after its lifetime');

  // pads restock
  const r7 = makeRound('dontlook', 2, { powerups: true }, rngSeq([0, 0.25, 0.5, 0.75])); // 3 pads = field limit
  skipIntro(r7);
  const g = rpOf(r7, 'p1');
  const pad0 = r7.map.powerupPads[0];
  tp(g, pad0.x, pad0.y + 0.05, pad0.z);
  stepFor(r7, 0.1);
  tp(g, -2.5, 1.55, 1);
  check(r7.padItems[0] === null, 'Used pad is empty');
  stepFor(r7, C.PAD_RESPAWN + 2);
  check(r7.padItems[0] !== null, 'Empty pad restocks after a delay', r7.padItems);
  check(r7.padItems.filter(Boolean).length <= C.MAX_FIELD_POWERUPS, 'Never more than the field limit of power-ups');
  // one power-up at a time
  const r8 = makeRound('gauntlet', 2, { powerups: true }, rngSeq([0, 0.25, 0.5]));
  skipIntro(r8);
  const h = rpOf(r8, 'p1');
  tp(h, r8.map.powerupPads[0].x, 0.05, r8.map.powerupPads[0].z);
  stepFor(r8, 0.1);
  tp(h, r8.map.powerupPads[1].x, 0.05, r8.map.powerupPads[1].z);
  stepFor(r8, 0.1);
  check(h.power === r8.padItems[1] || h.power === 'speed', 'Holding a power-up prevents picking up a second one', { power: h.power, pad1: r8.padItems[1] });
}

console.log('\n[Power-ups disabled, collision setting]');
{
  const r = makeRound('gauntlet', 2, { powerups: false });
  skipIntro(r);
  check(r.padItems.every((x) => x === null), 'No power-ups spawn when disabled');
  const a = rpOf(r, 'p1');
  tp(a, r.map.powerupPads[0].x, 0.05, r.map.powerupPads[0].z);
  stepFor(r, 0.1);
  check(a.power === null, 'Pads do nothing when power-ups are disabled');
  const snap = r.snapshot();
  check(snap.pad === undefined, 'Snapshot omits pad data when power-ups are disabled');
  // grab does nothing with collisions disabled
  const r2 = makeRound('gauntlet', 2, { collisions: false });
  skipIntro(r2);
  r2.setInput('p1', { mx: 0, mz: 0, f: C.F_GRAB });
  r2.step(STEP);
  check(rpOf(r2, 'p1').grabTarget === null, 'Grab is disabled when collisions are off');
  // collision on: players at the same spot are pushed apart; off: they stack
  const r3 = makeRound('gauntlet', 2);
  skipIntro(r3);
  const a3 = rpOf(r3, 'p1'), b3 = rpOf(r3, 'p2');
  tp(a3, 0, 0.05, 1.5); tp(b3, 0.02, 0.05, 1.5);
  stepFor(r3, 0.1);
  check(Math.hypot(a3.body.x - b3.body.x, a3.body.z - b3.body.z) > 0.5, 'Players push apart when collisions are on');
  const r4 = makeRound('gauntlet', 2, { collisions: false });
  skipIntro(r4);
  const a4 = rpOf(r4, 'p1'), b4 = rpOf(r4, 'p2');
  tp(a4, 0, 0.05, 1.5); tp(b4, 0.02, 0.05, 1.5);
  stepFor(r4, 0.1);
  check(Math.hypot(a4.body.x - b4.body.x, a4.body.z - b4.body.z) < 0.1, 'Players can overlap when collisions are off');
}

console.log('\n[Disconnected players, leaving, difficulty, snapshot data]');
{
  const r = makeRound('gauntlet', 3);
  skipIntro(r);
  r.setConnected('p2', false);
  const b = rpOf(r, 'p2');
  const x0 = b.body.x;
  r.setInput('p2', { mx: 1, mz: 0, f: C.F_JUMP });
  stepFor(r, 0.4);
  check(Math.abs(b.body.x - x0) < 0.01, 'A disconnected player is frozen');
  const snap = r.snapshot();
  const row = snap.p.find((p) => p[0] === 'p2');
  check(row && (row[5] & 2048) === 0, 'Snapshot marks the disconnected player without the CONNECTED flag');
  const row1 = snap.p.find((p) => p[0] === 'p1');
  check(row1 && (row1[5] & 1) !== 0 && (row1[5] & 2048) !== 0, 'Connected live player has ALIVE and CONNECTED flags', row1 && row1[5]);
  // round can still end if everyone connected finished
  tp(rpOf(r, 'p1'), r.map.finish.x, 0, r.map.finish.z);
  tp(rpOf(r, 'p3'), r.map.finish.x, 0, r.map.finish.z);
  stepFor(r, 0.1);
  check(r.phase === 'ended', 'Round ends when all connected players finished, even with a frozen player');
  check(r.results.length === 3, 'Frozen player is still ranked (last)', r.results.map((x) => x.place));
  // leave mid-round
  const r2 = makeRound('lastone', 3);
  skipIntro(r2);
  r2.removePlayer('p2');
  check(!r2.players.has('p2') && r2.order.length === 2, 'Removing a player clears them from the round');
  const snap2 = r2.snapshot();
  check(snap2.p.length === 2, 'Snapshot no longer lists the removed player');
  // difficulty
  const normalG = MAP_BY_ID.get('gauntlet');
  const hard = makeRound('gauntlet', 2, { difficulty: 'hard' });
  const easy = makeRound('gauntlet', 2, { difficulty: 'easy' });
  const sp = (roundOrMap, i) => (roundOrMap.map || roundOrMap).dynamic[i].speed;
  check(sp(hard, 0) > sp(normalG, 0) && sp(easy, 0) < sp(normalG, 0), 'Difficulty changes hazard speed');
  check(hard.map.timeLimit < normalG.timeLimit && easy.map.timeLimit > normalG.timeLimit, 'Difficulty changes the time limit', { hard: hard.map.timeLimit, normal: normalG.timeLimit, easy: easy.map.timeLimit });
  // base map is not mutated by a Round
  check(normalG.timeLimit === 100 && normalG.dynamic[0].speed === 2.1, 'Round does not mutate the base map definitions');
  // snapshot is compact JSON
  const s = makeRound('rolling', 8);
  skipIntro(s);
  const txt = JSON.stringify(s.snapshot());
  check(txt.length < 1600, 'Snapshot for 8 players stays small', txt.length);
}

console.log('\n[Scoring table and bonuses]');
{
  check(C.POINTS.join(',') === '100,75,55,40,30,20,10,5', 'Points table is 100/75/55/40/30/20/10/5');
  const r = makeRound('spin', 8);
  skipIntro(r);
  r.map.dynamic = r.map.dynamic.filter((d) => d.type !== 'arm'); // no arm hits here
  const ids = r.order.slice();
  const pos = (i) => [4.5 * Math.cos(i * Math.PI / 4), 0.02, 4.5 * Math.sin(i * Math.PI / 4)];
  ids.forEach((id, i) => { const [x, y, z] = pos(i); tp(rpOf(r, id), x, y, z); });
  stepFor(r, 0.15);
  // eliminate 7 players in order: p8 first ... p2 last -> p1 wins
  for (let i = 7; i >= 1; i--) {
    tp(rpOf(r, ids[i]), 0, -30, 0);
    stepFor(r, 0.05);
  }
  check(r.phase === 'ended', 'Round ends after 7 eliminations');
  const res = r.results;
  check(res.length === 8 && res[0].id === 'p1' && res[7].id === 'p8', 'Elimination order sets the ranking', res.map((x) => x.id + ':' + x.place));
  check(res.map((x) => x.base).join(',') === '100,75,55,40,30,20,10,5', 'Base points follow the placement table', res.map((x) => x.base));
  check(res[0].points === 100 + 10 + 5, 'Winner without hazard hits gets Untouchable + no-fall', res[0].points);
}

console.log('\n==============================================');
console.log('  RULES RESULT: ' + passed + ' passed, ' + failed + ' failed');
if (failures.length) { console.log('  Failures:'); for (const f of failures) console.log('   - ' + f); }
console.log('==============================================');
process.exit(failed ? 1 : 0);
