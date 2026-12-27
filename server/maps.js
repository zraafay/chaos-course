// Six hand-built obstacle courses. Each has its own layout, obstacles, win rule
// and objective. Coordinates: x = left/right, y = up, z = depth. Courses run
// toward -z. A platform is { x, y (top surface), z, w, d, h (thickness), kind }.
import { C } from '../shared/constants.js';

const B = (x, y, z, w, d, kind = 'normal', h = 0.7) => ({ x, y, z, w, d, kind, h });
const row = (n, x0, dx, z, y = 0, yaw = Math.PI) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ x: x0 + dx * i, y, z, yaw });
  return out;
};
const rad = (d) => (d * Math.PI) / 180;

// ---------------------------------------------------------------- 1. Gauntlet
function gauntlet() {
  const dyn = [];
  // rotating hammers over the second platform
  dyn.push({ type: 'hammer', x: 0, y: 1.05, z: -12.2, len: 4.0, speed: 2.1, phase: 0.4, r: 0.9 });
  dyn.push({ type: 'hammer', x: 0, y: 1.05, z: -16.2, len: 4.0, speed: -2.5, phase: 2.0, r: 0.9 });
  // two moving platforms across the first big gap
  dyn.push({ type: 'mover', x: 0, y: 0, z: -21.2, ox: 3.4, oy: 0, oz: 0, w: 3.2, d: 3.2, h: 0.5, period: 4.2, phase: 0 });
  dyn.push({ type: 'mover', x: 0, y: 0, z: -24.9, ox: 3.4, oy: 0, oz: 0, w: 3.2, d: 3.2, h: 0.5, period: 4.2, phase: 0.5 });
  // swinging pendulums over the third platform
  dyn.push({ type: 'pendulum', x: 0, y: 7.5, z: -29.4, len: 6.5, amp: 0.5, period: 2.6, axis: 'x', r: 0.85, phase: 0 });
  dyn.push({ type: 'pendulum', x: 0, y: 7.5, z: -33.2, len: 6.5, amp: 0.5, period: 2.6, axis: 'x', r: 0.85, phase: 1.2 });
  // collapsing bridge: 2 columns x 5 rows of tiles
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 2; c++) {
      dyn.push({
        type: 'tile', x: c ? 1.6 : -1.6, y: 0, z: -36.7 - r * 1.9, w: 3.0, h: 0.45, d: 1.7,
        mode: 'cycle', period: 4.6, onTime: 3.3, phase: ((r * 0.19 + c * 0.11) % 1) * 0.45,
      });
    }
  }
  return {
    id: 'gauntlet', name: 'The Gauntlet', tagline: 'Hammers, movers, pendulums and a crumbling bridge. Run!',
    goal: 'race', objective: 'Race to the finish line!',
    ach: { id: 'hammer', text: 'Daredevil: get hit by a hammer and still finish (+5)' },
    theme: { top: '#ffb347', top2: '#ff7a5c', side: '#8a4b2a', accent: '#ffe066', sky: ['#5ec8ff', '#ffe6b0'] },
    timeLimit: 100, killY: -9, center: { x: 0, z: -28 },
    cam: { yaw: Math.PI, pitch: 0.42, dist: 12 },
    static: [
      B(0, 0, 0, 10, 8),                    // start
      B(0, 0.2, -6.9, 3, 2.4),              // jump pad
      B(0, 0, -14.2, 10, 8.6),              // hammer platform
      B(0, 0, -31.2, 9, 8.4),               // pendulum platform
      B(0, 0, -51.4, 10, 10),               // finish island
      B(6.6, 0.1, -40.5, 2.4, 2.4, 'bonus'), // hidden side platform
    ],
    dynamic: dyn,
    spawns: row(8, -4.2, 1.2, 1.8),
    checkpoints: [{ x: 0, y: 0, z: -14.2, r: 3.8 }, { x: 0, y: 0, z: -31.2, r: 3.8 }],
    finish: { x: 0, y: 0, z: -53, r: 2.0 },
    powerupPads: [
      { x: -4, y: 0, z: 1.5 }, { x: 4, y: 0, z: -14 }, { x: 3.6, y: 0, z: -30 }, { x: -3.8, y: 0, z: -49 },
    ],
    bonus: { x: 6.6, y: 0.1, z: -40.5, r: 1.25 },
  };
}

// ------------------------------------------------------- 2. Last One Standing
function lastone() {
  const dyn = [];
  const grid = [-6.6, -3.3, 0, 3.3, 6.6];
  for (let ix = 0; ix < 5; ix++) {
    for (let iz = 0; iz < 5; iz++) {
      const ring = Math.max(Math.abs(ix - 2), Math.abs(iz - 2));
      const base = { type: 'tile', x: grid[ix], y: 0, z: grid[iz], w: 3.0, h: 0.4, d: 3.0, kind: ring === 0 ? 'goal' : 'normal' };
      if (ring === 2) dyn.push(Object.assign(base, { mode: 'collapse', tOff: 20 }));
      else if (ring === 1) dyn.push(Object.assign(base, { mode: 'cycle', period: 5.2, onTime: 3.7, phase: ((ix * 0.37 + iz * 0.23) % 1) * 0.45, until: 38 }));
      else dyn.push(Object.assign(base, { mode: 'collapse', tOff: 46 }));
    }
  }
  dyn.push({ type: 'arm', x: 0, y: 1.0, z: 0, len: 4.5, speed: 1.25, ramp: 0.022, phase: 0 });
  dyn.push({ type: 'arm', x: 0, y: 1.35, z: 0, len: 6.6, speed: -0.9, ramp: 0.015, phase: 0.8 });
  const spawnPts = [[3.3, 3.3], [-3.3, 3.3], [0, 3.3], [3.3, 0], [-3.3, 0], [3.3, -3.3], [0, -3.3], [-3.3, -3.3]];
  return {
    id: 'lastone', name: 'Last One Standing', tagline: 'The floor is falling away. Do not be on it.',
    goal: 'last', objective: 'Stay on the tiles. Be the last one standing!',
    ach: { id: 'untouchable', text: 'Untouchable: win without a hazard hit or fall (+5)' },
    theme: { top: '#7be0ff', top2: '#6aa8ff', side: '#3a4fa0', accent: '#ffd23f', sky: ['#3a7bd5', '#c9ecff'] },
    timeLimit: 70, killY: -7, center: { x: 0, z: 0 },
    cam: { yaw: Math.PI, pitch: 0.66, dist: 15 },
    static: [],
    dynamic: dyn,
    spawns: spawnPts.map(([x, z]) => ({ x, y: 0, z, yaw: Math.atan2(-x, -z) })),
    checkpoints: [],
    finish: null,
    powerupPads: [
      { x: -6.6, y: 0, z: 3.3 }, { x: 6.6, y: 0, z: -3.3 }, { x: 3.3, y: 0, z: 6.6 }, { x: -3.3, y: 0, z: -6.6 },
    ],
    bonus: { x: 6.6, y: 0, z: 6.6, r: 1.5 },
  };
}

// ------------------------------------------------------- 3. Rolling Disaster
function rolling() {
  const dyn = [];
  // giant balls rolling along three lanes, some coming toward you, some from behind
  const lanes = [-3.2, 0, 3.2];
  const balls = [
    { lane: 0, dir: -1, speed: 9.5, phase: 0.0, ramp: 0.008 },
    { lane: 0, dir: -1, speed: 11.0, phase: 0.5, ramp: 0.008 },
    { lane: -1, dir: -1, speed: 10.0, phase: 0.25, ramp: 0.008 },
    { lane: -1, dir: -1, speed: 12.0, phase: 0.75, ramp: 0.008 },
    { lane: 1, dir: 1, speed: 9.0, phase: 0.1, ramp: 0.008 },
    { lane: 1, dir: 1, speed: 11.5, phase: 0.6, ramp: 0.008 },
  ];
  for (const b of balls) {
    const x = lanes[b.lane];
    const z = b.dir < 0 ? 5 : -42;
    dyn.push({ type: 'ball', x, y: 1.35, z, dx: 0, dz: b.dir, len: 46, speed: b.speed, r: 1.35, phase: b.phase, ramp: b.ramp });
  }
  // two sweeper bars spinning across the deck
  dyn.push({ type: 'arm', x: 0, y: 1.0, z: -14, len: 4.2, speed: 1.1, ramp: 0.012, phase: 0 });
  dyn.push({ type: 'arm', x: 0, y: 1.0, z: -30, len: 4.2, speed: -1.0, ramp: 0.012, phase: 0.5 });
  return {
    id: 'rolling', name: 'Rolling Disaster', tagline: 'Giants balls. Narrow deck. Small safe ledges. Good luck.',
    goal: 'last', objective: 'Dodge the balls and stay on the deck!',
    ach: { id: 'matador', text: 'Matador: survive to the end after a ball hit (+5)' },
    theme: { top: '#8fe05a', top2: '#57c785', side: '#2f7a4f', accent: '#ffb347', sky: ['#ff9a5a', '#ffe9c7'] },
    timeLimit: 70, killY: -6, center: { x: 0, z: -18 },
    cam: { yaw: Math.PI, pitch: 0.58, dist: 15 },
    static: [
      B(0, 0, -18, 9, 38),                        // main deck
      B(-5.95, 0.85, -8, 2.1, 5, 'safe'),         // safe ledges
      B(5.95, 0.85, -8, 2.1, 5, 'safe'),
      B(-5.95, 0.85, -29, 2.1, 5, 'safe'),
      B(5.95, 0.85, -29, 2.1, 5, 'safe'),
      B(0, 1.0, -41.5, 3, 2.4, 'bonus'),          // hidden bonus island
    ],
    dynamic: dyn,
    spawns: row(8, -3.5, 1.0, -2.5),
    checkpoints: [],
    finish: null,
    powerupPads: [
      { x: -5.95, y: 0.85, z: -8 }, { x: 5.95, y: 0.85, z: -8 },
      { x: -5.95, y: 0.85, z: -29 }, { x: 5.95, y: 0.85, z: -29 },
    ],
    bonus: { x: 0, y: 1.0, z: -41.5, r: 1.3 },
  };
}

// ------------------------------------------------------ 4. Slippery Business
function slippery() {
  const dyn = [];
  dyn.push({ type: 'hammer', x: 3.2, y: 1.05, z: -21, len: 1.5, speed: 2.6, phase: 0, r: 0.8 });
  dyn.push({ type: 'pendulum', x: -3.2, y: 7.4, z: -21, len: 6.5, amp: 0.28, period: 2.0, axis: 'x', r: 0.8, phase: 0 });
  dyn.push({ type: 'mover', x: -1.8, y: 0, z: -36.2, ox: 0, oy: 0, oz: 1.6, w: 2.8, d: 2.8, h: 0.5, period: 4.0, phase: 0 });
  dyn.push({ type: 'mover', x: 1.8, y: 0, z: -40.2, ox: 0, oy: 0, oz: 1.6, w: 2.8, d: 2.8, h: 0.5, period: 4.0, phase: 0.5 });
  dyn.push({ type: 'pendulum', x: 0, y: 7.4, z: -49.6, len: 6.5, amp: 0.5, period: 2.3, axis: 'x', r: 0.85, phase: 0 });
  dyn.push({ type: 'pendulum', x: 0, y: 7.4, z: -53.4, len: 6.5, amp: 0.5, period: 2.7, axis: 'x', r: 0.85, phase: 1.0 });
  return {
    id: 'slippery', name: 'Slippery Business', tagline: 'Ice rinks, narrow bridges and two ways around. Slow down or slide off.',
    goal: 'race', objective: 'Slide to the finish line!',
    ach: { id: 'skater', text: 'Ice Skater: finish without falling (+5)' },
    theme: { top: '#bfeaff', top2: '#8fd4ff', side: '#3f6fb5', accent: '#ff6bd6', sky: ['#2f5fa8', '#d9f4ff'] },
    timeLimit: 100, killY: -9, center: { x: 0, z: -28 },
    cam: { yaw: Math.PI, pitch: 0.44, dist: 12 },
    static: [
      B(0, 0, 0, 10, 7),                         // start
      B(0, 0, -10.6, 10, 11, 'ice'),             // ice rink
      B(-3.2, 0, -21, 2.0, 7.6, 'ice', 0.5),     // left narrow ice bridge
      B(3.2, 0, -21, 2.6, 7.6, 'ice', 0.5),      // right ice bridge
      B(0, 0, -29.5, 10, 7),                     // middle island
      B(0, 0, -45.4, 8, 4.6),                    // landing island
      B(0, 0, -52, 5.6, 8.2, 'ice'),             // final ice strip
      B(-5.3, 0.1, -49.5, 2.0, 2.0, 'bonus'),    // hidden ice ledge
    ],
    dynamic: dyn,
    spawns: row(8, -4.2, 1.2, 1.4),
    checkpoints: [{ x: 0, y: 0, z: -10.6, r: 3.8 }, { x: 0, y: 0, z: -29.5, r: 3.8 }, { x: 0, y: 0, z: -45.4, r: 2.6 }],
    finish: { x: 0, y: 0, z: -54.8, r: 1.8 },
    powerupPads: [
      { x: 4, y: 0, z: -1.5 }, { x: -4, y: 0, z: -29.5 }, { x: 3.5, y: 0, z: -45.4 }, { x: -1.6, y: 0, z: -52.8 },
    ],
    bonus: { x: -5.3, y: 0.1, z: -49.5, r: 1.15 },
  };
}

// ------------------------------------------------------------- 5. Spin Cycle
function spin() {
  const dyn = [];
  dyn.push({ type: 'rotator', x: 0, y: 0, z: 0, r: 8.2, h: 0.8, omega: 0.42, wobble: 0.4, wob: 0.33, ramp: 0.006, phase: 0 });
  dyn.push({ type: 'rotator', x: 0, y: -0.8, z: 0, r: 11.6, h: 0.7, omega: -0.24, wobble: 0.3, wob: 0.4, ramp: -0.004, phase: 1.0 });
  dyn.push({ type: 'arm', x: 0, y: 1.0, z: 0, len: 7.6, speed: 1.05, ramp: 0.022, phase: 0 });
  dyn.push({ type: 'arm', x: 0, y: -0.35, z: 0, len: 11.0, speed: -0.65, ramp: -0.010, phase: 0.6 });
  dyn.push({ type: 'tile', x: 0, y: -1.5, z: 12.9, w: 2.2, h: 0.4, d: 1.8, mode: 'cycle', period: 6, onTime: 3.6, phase: 0.2, kind: 'bonus' });
  const spawns = [];
  for (let i = 0; i < 8; i++) {
    const a = rad(i * 45);
    const x = 5.2 * Math.cos(a), z = 5.2 * Math.sin(a);
    spawns.push({ x, y: 0, z, yaw: Math.atan2(-x, -z) });
  }
  return {
    id: 'spin', name: 'Spin Cycle', tagline: 'Two spinning discs and two sweeping arms that only get faster.',
    goal: 'last', objective: 'Stay on the spinners. Avoid the arms!',
    ach: { id: 'wallflower', text: 'Wallflower: survive without getting hit (+5)' },
    theme: { top: '#c58bff', top2: '#ff7ad9', side: '#5b2f9e', accent: '#5ef2ff', sky: ['#3b1e7a', '#ffc7f2'] },
    timeLimit: 70, killY: -7.5, center: { x: 0, z: 0 },
    cam: { yaw: Math.PI, pitch: 0.66, dist: 17 },
    static: [],
    dynamic: dyn,
    spawns,
    checkpoints: [],
    finish: null,
    powerupPads: [
      { x: 7.3, y: -0.8, z: 7.3 }, { x: -7.3, y: -0.8, z: 7.3 }, { x: 7.3, y: -0.8, z: -7.3 }, { x: -7.3, y: -0.8, z: -7.3 },
    ],
    bonus: { x: 0, y: -1.5, z: 12.9, r: 1.1 },
  };
}

// ---------------------------------------------------------- 6. Don't Look Down
function dontlook() {
  const dyn = [];
  dyn.push({ type: 'pendulum', x: 0, y: 7.4, z: -15.6, len: 6.4, amp: 0.5, period: 2.2, axis: 'x', r: 0.8, phase: 0 });
  dyn.push({ type: 'pendulum', x: 0, y: 7.4, z: -20.4, len: 6.4, amp: 0.5, period: 2.6, axis: 'x', r: 0.8, phase: 1.1 });
  dyn.push({ type: 'faller', x: 0, y0: 7.5, y1: -2, z: -27.2, w: 1.7, h: 1.3, d: 1.7, period: 3.2, fallTime: 0.85, phase: 0.1 });
  dyn.push({ type: 'faller', x: 0, y0: 7.5, y1: -2, z: -31.4, w: 1.7, h: 1.3, d: 1.7, period: 3.7, fallTime: 0.85, phase: 0.55 });
  dyn.push({ type: 'mover', x: -2.2, y: 0, z: -43.6, ox: 0, oy: 0, oz: 1.7, w: 2.8, d: 3.0, h: 0.5, period: 4.2, phase: 0 });
  dyn.push({ type: 'mover', x: 2.2, y: 0, z: -47.6, ox: 0, oy: 0, oz: 1.7, w: 2.8, d: 3.0, h: 0.5, period: 4.2, phase: 0.5 });
  return {
    id: 'dontlook', name: "Don't Look Down", tagline: 'A thin bridge in the clouds, swinging wrecking balls and falling blocks.',
    goal: 'race', objective: 'Cross the sky bridge to the finish!',
    ach: { id: 'comeback', text: 'Comeback Kid: fall at least once and still finish (+5)' },
    theme: { top: '#7ef0d0', top2: '#4fc3ff', side: '#2a6f8f', accent: '#ffd23f', sky: ['#4a9fe8', '#f4fbff'] },
    timeLimit: 100, killY: -10, center: { x: 0, z: -29 },
    cam: { yaw: Math.PI, pitch: 0.5, dist: 13 },
    static: [
      B(0, 0, 0, 7, 6),                          // start
      B(0, 0, -8.4, 1.8, 8, 'normal', 0.5),      // narrow beam
      B(0, 0, -18.2, 4.6, 10.2),                 // pendulum bridge
      B(0, 1.5, -29.2, 1.8, 10, 'normal', 0.5),  // upper beam (route A)
      B(-2.4, 0.8, -25.4, 2.2, 2.2),             // lower stepping pads (route B)
      B(2.4, 0.5, -28.6, 2.2, 2.2),
      B(-2.4, 0.9, -31.8, 2.2, 2.2),
      B(5.0, 1.2, -30, 2.2, 2.2, 'bonus'),       // hidden bonus platform
      B(0, 0, -37.6, 6, 6),                      // merge island
      B(0, 0, -54.6, 7, 7),                      // finish island
    ],
    dynamic: dyn,
    spawns: row(8, -2.8, 0.8, 0.8),
    checkpoints: [{ x: 0, y: 0, z: -18.2, r: 3.4 }, { x: 0, y: 0, z: -37.6, r: 2.9 }],
    finish: { x: 0, y: 0, z: -55.2, r: 1.9 },
    powerupPads: [
      { x: 2.2, y: 0, z: -0.8 }, { x: -2, y: 0, z: -37.6 }, { x: 2.3, y: 0, z: -54.4 },
    ],
    bonus: { x: 5.0, y: 1.2, z: -30, r: 1.2 },
  };
}

const builders = { gauntlet, lastone, rolling, slippery, spin, dontlook };
export const MAPS = C.MODES.map((id) => builders[id]());
export const MAP_BY_ID = new Map(MAPS.map((m) => [m.id, m]));

// Deep copy so each round can apply difficulty scaling without touching the base.
export function cloneMap(map) {
  return JSON.parse(JSON.stringify(map));
}

// Scale speeds and timers for the chosen difficulty.
export function applyDifficulty(map, difficulty) {
  const d = C.DIFFICULTY[difficulty] || C.DIFFICULTY.normal;
  map.timeLimit = Math.round(map.timeLimit * d.time);
  for (const o of map.dynamic) {
    switch (o.type) {
      case 'mover': o.period = (o.period || 4) / d.speed; break;
      case 'rotator': o.omega *= d.speed; o.ramp = (o.ramp || 0) * d.ramp; break;
      case 'arm': o.speed *= d.speed; o.ramp = (o.ramp || 0) * d.ramp; break;
      case 'hammer': o.speed *= d.speed; break;
      case 'pendulum': o.period = (o.period || 2.4) / d.speed; break;
      case 'ball': o.speed *= d.speed; o.ramp = (o.ramp || 0) * d.ramp; break;
      case 'faller': o.period = (o.period || 3.2) / d.speed; o.fallTime = Math.max(0.45, (o.fallTime || 0.8) / d.speed); break;
      default: break;
    }
  }
  return map;
}
