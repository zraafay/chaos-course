// Shared game constants used by both the authoritative server and the browser client.
export const C = {
  // movement / physics
  GRAVITY: 30,
  JUMP_V: 11.5,
  MOVE_SPEED: 7.5,
  ACCEL: 38,
  AIR_ACCEL: 24,
  GROUND_FRICTION: 14,
  ICE_FRICTION: 1.0,
  ICE_ACCEL: 12,
  SLIP_FRICTION: 0.7,
  BOOST_MULT: 1.4,
  PLAYER_R: 0.38,
  EDGE: 0.22,       // how far past an edge the feet may hang before falling
  LAND_TOL: 0.18,
  STEP_UP: 0.45,
  COYOTE: 0.1,

  // dive
  DIVE_TIME: 0.32,
  DIVE_SPEED: 11,
  DIVE_UP: 4.2,
  DIVE_COOLDOWN: 1.6,
  DIVE_PRONE: 0.34,

  // grab and throw
  GRAB_RANGE: 1.45,
  GRAB_TIME: 0.95,
  GRAB_CD: 0.45,
  THROW_SPEED: 13,
  THROW_UP: 5.5,
  STUN_TIME: 0.45,

  // power-ups
  SPEED_TIME: 4,
  PUNCH_RADIUS: 2.8,
  PUNCH_POWER: 11.5,
  BANANA_LIFE: 12,
  BANANA_ARM: 0.5,
  SLIP_TIME: 1.3,
  PAD_RESPAWN: 6,
  MAX_FIELD_POWERUPS: 3,
  PAD_PICK_R: 1.1,

  // scoring
  POINTS: [100, 75, 55, 40, 30, 20, 10, 5],
  BONUS_NOFALL: 10,
  BONUS_ACH: 5,
  BONUS_HIDDEN: 5,

  // network
  SIM_HZ: 60,
  SNAP_EVERY: 2, // broadcast a snapshot every 2 simulation steps (30 Hz)

  // input flag bits
  F_JUMP: 1,
  F_DIVE: 2,
  F_GRAB: 4,
  F_USE: 8,
  F_EMOTE: 16,

  COLORS: ['#ff5a5f', '#27c2ff', '#ffd23f', '#53df6e', '#b07cff', '#ff9b3d', '#ff6bd6', '#9dff4d', '#ff4fa3', '#4dffe0', '#ffe9a8', '#ff8a8a'],
  ACCESSORIES: ['none', 'hat', 'crown', 'antenna', 'horns', 'ears', 'halo', 'shades'],
  POWERUP_TYPES: ['speed', 'shield', 'punch', 'banana'],
  POWERUP_NAMES: { speed: 'Speed Boost', shield: 'Shield', punch: 'Punch', banana: 'Banana Trap' },
  EMOTES: ['GG!', 'LOL', 'HI!', 'NO!', 'WOW', 'OOPS'],
  MODES: ['gauntlet', 'lastone', 'rolling', 'slippery', 'spin', 'dontlook'],
  MODE_NAMES: {
    gauntlet: 'The Gauntlet',
    lastone: 'Last One Standing',
    rolling: 'Rolling Disaster',
    slippery: 'Slippery Business',
    spin: 'Spin Cycle',
    dontlook: "Don't Look Down",
  },
  DEFAULT_SETTINGS: {
    rounds: 3,
    difficulty: 'normal',
    collisions: true,
    powerups: true,
    selection: 'random',
    manualModes: ['gauntlet', 'lastone', 'rolling', 'slippery', 'spin'],
  },
  DIFFICULTY: {
    easy: { speed: 0.8, ramp: 0.55, time: 1.15, label: 'Easy' },
    normal: { speed: 1, ramp: 1, time: 1, label: 'Normal' },
    hard: { speed: 1.22, ramp: 1.45, time: 0.9, label: 'Hard' },
  },
};
