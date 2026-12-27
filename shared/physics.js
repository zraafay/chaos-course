// Platformer physics for one character. Used by the authoritative server for
// every player, and by the browser only to predict the local player.
import { C } from './constants.js';

export function overlapsXZ(s, x, z, margin = C.EDGE) {
  if (s.shape === 'disc') return Math.hypot(x - s.x, z - s.z) <= s.r + margin * 0.4;
  return Math.abs(x - s.x) <= s.w / 2 + margin && Math.abs(z - s.z) <= s.d / 2 + margin;
}

export function createBody(x, y, z, yaw = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw,
    grounded: false, gIdx: -1, gKind: 'normal', gOmega: 0, gcx: 0, gcz: 0,
    coyote: 0, diveT: 0, diveCd: 0, proneT: 0, stunT: 0, slipT: 0,
    diveDx: 0, diveDz: 1,
  };
}

function approach(v, target, maxDelta) {
  if (v < target) return Math.min(v + maxDelta, target);
  if (v > target) return Math.max(v - maxDelta, target);
  return v;
}

function airControl(b, mx, mz, top, accel, dt) {
  const dx = mx, dz = mz;
  const along = b.vx * dx + b.vz * dz;
  if (along < top) {
    const add = Math.min(accel * dt, top - along);
    b.vx += dx * add; b.vz += dz * add;
  }
}

// cmd: { mx, mz, jump, dive } — mx/mz are world-space wish direction (in -1..1).
// mods: { speedMult, control }
export function stepBody(b, cmd, world, dt, mods = {}) {
  const ev = { jumped: false, dived: false, landed: 0 };

  b.stunT = Math.max(0, b.stunT - dt);
  b.slipT = Math.max(0, b.slipT - dt);
  b.proneT = Math.max(0, b.proneT - dt);
  b.diveCd = Math.max(0, b.diveCd - dt);

  const mult = mods.speedMult || 1;
  const canAct = mods.control !== false && b.stunT <= 0 && b.proneT <= 0 && b.slipT <= 0 && b.diveT <= 0;

  let mx = cmd.mx || 0, mz = cmd.mz || 0;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const hasMove = ml > 0.08;

  if (canAct) {
    if (cmd.jump && (b.grounded || b.coyote > 0)) {
      ev.jumped = true;
      b.vy = C.JUMP_V;
      if (b.grounded && b.gOmega) { // keep the spin of a rotating platform
        b.vx += -b.gOmega * (b.z - b.gcz);
        b.vz += b.gOmega * (b.x - b.gcx);
      }
      b.grounded = false; b.gIdx = -1; b.coyote = 0; b.gOmega = 0;
    } else if (cmd.dive && b.diveCd <= 0) {
      ev.dived = true;
      let dx = mx, dz = mz;
      const dl = Math.hypot(dx, dz);
      if (dl > 0.08) { dx /= dl; dz /= dl; } else { dx = Math.sin(b.yaw); dz = Math.cos(b.yaw); }
      if (dl <= 0.08 && dx === 0 && dz === 0) { dx = 0; dz = -1; }
      b.diveT = C.DIVE_TIME; b.diveCd = C.DIVE_COOLDOWN; b.diveDx = dx; b.diveDz = dz;
      b.vx = dx * C.DIVE_SPEED * mult;
      b.vz = dz * C.DIVE_SPEED * mult;
      b.vy = b.grounded ? C.DIVE_UP : Math.max(b.vy, 0);
      b.grounded = false; b.gIdx = -1; b.gOmega = 0; b.proneT = 0;
    }
  }

  if (canAct) {
    if (b.grounded) {
      const ice = b.gKind === 'ice';
      const accel = ice ? C.ICE_ACCEL : C.ACCEL;
      const fric = ice ? C.ICE_FRICTION : C.GROUND_FRICTION;
      const top = C.MOVE_SPEED * mult;
      if (hasMove) {
        b.vx = approach(b.vx, mx * top, accel * dt);
        b.vz = approach(b.vz, mz * top, accel * dt);
      } else {
        const f = Math.max(0, 1 - fric * dt);
        b.vx *= f; b.vz *= f;
        if (Math.abs(b.vx) < 0.04) b.vx = 0;
        if (Math.abs(b.vz) < 0.04) b.vz = 0;
      }
    } else if (b.diveT <= 0) {
      if (hasMove) airControl(b, mx, mz, C.MOVE_SPEED * mult, C.AIR_ACCEL * mult, dt);
    }
  } else if (b.diveT > 0) {
    // keep dive momentum
  } else if (b.slipT > 0) {
    if (b.grounded) { const f = Math.max(0, 1 - C.SLIP_FRICTION * dt); b.vx *= f; b.vz *= f; }
  } else if (b.proneT > 0) {
    if (b.grounded) { const f = Math.max(0, 1 - 16 * dt); b.vx *= f; b.vz *= f; }
  } else if (b.stunT > 0) {
    const f = Math.max(0, 1 - 1.1 * dt); b.vx *= f; b.vz *= f;
  }

  if (b.diveT > 0) {
    b.diveT -= dt;
    if (b.diveT < 0) b.diveT = 0;
  }

  if (!b.grounded) {
    b.vy -= C.GRAVITY * dt;
    if (b.vy < -45) b.vy = -45;
  }

  // Carry by the platform we stand on (moving platforms and rotating discs).
  if (b.grounded && b.gIdx >= 0) {
    const s = world.solids[b.gIdx];
    if (s && s.on !== false) {
      if (s.rot) {
        const c = Math.cos(s.rot), sn = Math.sin(s.rot);
        const rx = b.x - s.x, rz = b.z - s.z;
        b.x = s.x + rx * c - rz * sn;
        b.z = s.z + rx * sn + rz * c;
      }
      if (s.dx || s.dy || s.dz) { b.x += s.dx; b.z += s.dz; b.y += s.dy; }
    }
  }

  b.x += b.vx * dt;
  b.z += b.vz * dt;

  const prevY = b.y;
  if (!b.grounded) b.y += b.vy * dt;

  if (b.grounded) {
    const s = world.solids[b.gIdx];
    if (s && s.on !== false && overlapsXZ(s, b.x, b.z) && Math.abs(s.y - b.y) <= 0.5) {
      b.y = s.y; b.gKind = s.kind; b.gOmega = s.omega || 0; b.gcx = s.x; b.gcz = s.z;
    } else {
      // Step up onto a small ledge, or walk off the edge.
      let best = -1, bestY = -Infinity;
      for (let i = 0; i < world.solids.length; i++) {
        const q = world.solids[i];
        if (q.on === false) continue;
        if (q.y <= b.y + C.STEP_UP + 0.001 && q.y >= b.y - 0.4 && q.y > bestY && overlapsXZ(q, b.x, b.z)) {
          best = i; bestY = q.y;
        }
      }
      if (best >= 0) {
        const q = world.solids[best];
        b.gIdx = best; b.y = q.y; b.gKind = q.kind; b.gOmega = q.omega || 0; b.gcx = q.x; b.gcz = q.z;
      } else {
        b.grounded = false; b.gIdx = -1; b.gKind = 'normal'; b.gOmega = 0; b.coyote = C.COYOTE;
      }
    }
  }

  if (!b.grounded) {
    b.coyote = Math.max(0, b.coyote - dt);
    if (b.vy <= 0) {
      let best = -1, bestY = -Infinity;
      for (let i = 0; i < world.solids.length; i++) {
        const q = world.solids[i];
        if (q.on === false) continue;
        if (q.y <= prevY + C.LAND_TOL && q.y >= b.y - 0.0001 && q.y > bestY && overlapsXZ(q, b.x, b.z)) {
          best = i; bestY = q.y;
        }
      }
      if (best >= 0) {
        const q = world.solids[best];
        ev.landed = -b.vy;
        b.y = q.y; b.vy = 0;
        b.grounded = true; b.gIdx = best; b.gKind = q.kind; b.coyote = C.COYOTE;
        b.gOmega = q.omega || 0; b.gcx = q.x; b.gcz = q.z;
        if (b.diveT > 0) { b.diveT = 0; b.proneT = C.DIVE_PRONE; b.vx *= 0.3; b.vz *= 0.3; }
      }
    }
  }

  if (b.stunT <= 0 && b.proneT <= 0 && b.slipT <= 0 && b.diveT <= 0) {
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 0.6) b.yaw = Math.atan2(b.vx, b.vz);
  }

  return ev;
}
