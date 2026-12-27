// Deterministic obstacle evaluation. Both server and client evaluate every
// moving obstacle from the round time, so no obstacle data must be synced.
import { C } from './constants.js';

const TAU = Math.PI * 2;

export function angleDelta(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// State of one dynamic obstacle at round time t (seconds since "GO").
export function evalDynamic(d, t) {
  switch (d.type) {
    case 'mover': {
      const per = d.period || 4;
      const tau = TAU * (t / per) + (d.phase || 0) * TAU;
      const f = 0.5 - 0.5 * Math.cos(tau);
      const df = 0.5 * Math.sin(tau) * TAU / per;
      return {
        k: 'mover',
        x: d.x + (d.ox || 0) * f, y: d.y + (d.oy || 0) * f, z: d.z + (d.oz || 0) * f,
        vx: (d.ox || 0) * df, vy: (d.oy || 0) * df, vz: (d.oz || 0) * df,
      };
    }
    case 'rotator': {
      const wob = d.wob || 0.33;
      const wobble = d.wobble || 0;
      const ramp = d.ramp || 0;
      const ph = d.phase || 0;
      const omega = d.omega * (1 + wobble * Math.sin(wob * t + ph)) + ramp * t;
      const angle = d.omega * t - (d.omega * wobble / wob) * Math.cos(wob * t + ph)
        + (d.omega * wobble / wob) + 0.5 * ramp * t * t + (d.angle || 0);
      return { k: 'disc', angle, omega };
    }
    case 'tile': {
      const until = d.until == null ? Infinity : d.until;
      if (d.mode === 'collapse') {
        const left = Math.min(d.tOff, until) - t;
        return { k: 'tile', solid: left > 0, warn: left > 0 && left < 1.2 ? 1 - left / 1.2 : 0, sinceOff: left > 0 ? -1 : -left };
      }
      const period = d.period || 5;
      const onTime = d.onTime || 3;
      const u = ((t + (d.phase || 0) * period) % period + period) % period;
      const solid = u < onTime && t < until;
      const rem = Math.min(onTime - u, until - t);
      return { k: 'tile', solid, warn: solid && rem < 0.9 ? 1 - rem / 0.9 : 0, sinceOff: solid ? -1 : (t >= until ? 0 : u - onTime) };
    }
    case 'hammer': {
      const a = d.speed * t + (d.phase || 0);
      return {
        k: 'hammer', a,
        x: d.x + d.len * Math.cos(a), y: d.y, z: d.z + d.len * Math.sin(a),
        vx: -Math.sin(a) * d.speed * d.len, vz: Math.cos(a) * d.speed * d.len,
      };
    }
    case 'pendulum': {
      const w = TAU / (d.period || 2.4);
      const arg = w * t + (d.phase || 0);
      const th = d.amp * Math.sin(arg);
      const dth = d.amp * w * Math.cos(arg);
      const sp = d.len * Math.cos(th) * dth;
      return {
        k: 'pendulum', a: th,
        x: d.x + (d.axis === 'x' ? d.len * Math.sin(th) : 0),
        y: d.y - d.len * Math.cos(th),
        z: d.z + (d.axis === 'z' ? d.len * Math.sin(th) : 0),
        vx: d.axis === 'x' ? sp : 0, vz: d.axis === 'z' ? sp : 0,
      };
    }
    case 'arm': {
      const ramp = d.ramp || 0;
      const omega = d.speed + ramp * t;
      const a = d.speed * t + 0.5 * ramp * t * t + (d.phase || 0);
      return { k: 'arm', a, omega };
    }
    case 'ball': {
      const ramp = d.ramp || 0;
      const s = d.speed * (t + 0.5 * ramp * t * t);
      const u = ((s / d.len + (d.phase || 0)) % 1 + 1) % 1;
      const dist = u * d.len;
      const sp = d.speed * (1 + ramp * t);
      return { k: 'ball', x: d.x + d.dx * dist, z: d.z + d.dz * dist, y: d.y, vx: d.dx * sp, vz: d.dz * sp, u };
    }
    case 'faller': {
      const period = d.period || 3.2;
      const fallTime = d.fallTime || 0.8;
      const u = (((t / period + (d.phase || 0)) % 1) + 1) % 1 * period;
      const idle = period - fallTime;
      if (u < idle) return { k: 'faller', y: d.y0, active: false, vy: 0, u };
      const k = (u - idle) / fallTime;
      return { k: 'faller', y: d.y0 - (d.y0 - d.y1) * k, active: true, vy: -(d.y0 - d.y1) / fallTime, u };
    }
    default:
      return { k: 'none' };
  }
}

// Build the physics world at round time t. `dt` is used for platform carrying.
// Solid entries keep a stable index for a given map, so the physics can keep
// a reference to the platform a player stands on.
export function buildWorld(map, t, dt = 0) {
  const solids = [];
  const hazards = [];
  const states = [];
  for (let i = 0; i < map.static.length; i++) {
    const s = map.static[i];
    solids.push({
      shape: 'box', x: s.x, y: s.y, z: s.z, w: s.w, h: s.h == null ? 0.7 : s.h, d: s.d,
      kind: s.kind || 'normal', on: true, si: i, dyn: -1, dx: 0, dy: 0, dz: 0, rot: 0, cx: 0, cz: 0, omega: 0,
    });
  }
  const dynamic = map.dynamic || [];
  for (let i = 0; i < dynamic.length; i++) {
    const d = dynamic[i];
    const st = evalDynamic(d, t);
    states.push(st);
    if (d.type === 'mover') {
      solids.push({
        shape: 'box', x: st.x, y: st.y, z: st.z, w: d.w, h: d.h == null ? 0.5 : d.h, d: d.d,
        kind: d.kind || 'normal', on: true, si: solids.length, dyn: i,
        dx: st.vx * dt, dy: st.vy * dt, dz: st.vz * dt, rot: 0, cx: 0, cz: 0, omega: 0,
      });
    } else if (d.type === 'tile') {
      solids.push({
        shape: 'box', x: d.x, y: d.y, z: d.z, w: d.w, h: d.h == null ? 0.4 : d.h, d: d.d,
        kind: d.kind || 'normal', on: st.solid, si: solids.length, dyn: i,
        dx: 0, dy: 0, dz: 0, rot: 0, cx: 0, cz: 0, omega: 0,
      });
    } else if (d.type === 'rotator') {
      solids.push({
        shape: 'disc', x: d.x, y: d.y, z: d.z, w: d.r * 2, h: d.h == null ? 0.7 : d.h, d: d.r * 2, r: d.r,
        kind: d.kind || 'normal', on: true, si: solids.length, dyn: i,
        dx: 0, dy: 0, dz: 0, rot: st.omega * dt, cx: d.x, cz: d.z, omega: st.omega,
      });
    } else if (d.type === 'hammer') {
      hazards.push({ hk: 'sphere', kind: 'hammer', x: st.x, y: st.y, z: st.z, r: d.r || 0.85, vx: st.vx, vz: st.vz, ref: i });
    } else if (d.type === 'pendulum') {
      hazards.push({ hk: 'sphere', kind: 'pendulum', x: st.x, y: st.y, z: st.z, r: d.r || 0.85, vx: st.vx, vz: st.vz, ref: i });
    } else if (d.type === 'ball') {
      hazards.push({ hk: 'sphere', kind: 'ball', x: st.x, y: st.y, z: st.z, r: d.r || 1.4, vx: st.vx, vz: st.vz, ref: i });
    } else if (d.type === 'arm') {
      hazards.push({ hk: 'arm', kind: 'arm', x: d.x, y: d.y, z: d.z, len: d.len, a: st.a, omega: st.omega, ref: i });
    } else if (d.type === 'faller') {
      hazards.push({
        hk: 'box', kind: 'faller', x: d.x, y: st.y, z: d.z, w: d.w, h: d.h || 1.2, d: d.d,
        active: st.active, vy: st.vy, ref: i,
      });
    }
  }
  return { solids, hazards, states };
}

// Axis-aligned extent helper for camera/rendering.
export function mapExtent(map) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of map.static) {
    minX = Math.min(minX, s.x - s.w / 2); maxX = Math.max(maxX, s.x + s.w / 2);
    minZ = Math.min(minZ, s.z - s.d / 2); maxZ = Math.max(maxZ, s.z + s.d / 2);
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
}

export { TAU };
