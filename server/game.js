// Authoritative simulation of one round (one challenge). The server steps this
// at 60 Hz; clients only send inputs and receive compact snapshots.
import { C } from '../shared/constants.js';
import { buildWorld, angleDelta } from '../shared/obstacles.js';
import { createBody, stepBody, overlapsXZ } from '../shared/physics.js';
import { cloneMap, applyDifficulty } from './maps.js';

export const INTRO_TIME = 3.5;

export const FLAG = {
  ALIVE: 1, FINISHED: 2, STUN: 4, SLIP: 8, SHIELD: 16, GRABBED: 32, HOLDING: 64,
  DIVE: 128, PRONE: 256, INVULN: 512, SPEED: 1024, CONNECTED: 2048,
};

const r2 = (v) => Math.round(v * 100) / 100;

export class Round {
  constructor(mapDef, settings, players, roundNo, totalRounds, rng = Math.random) {
    this.rng = rng;
    this.baseMap = mapDef;
    this.map = applyDifficulty(cloneMap(mapDef), settings.difficulty);
    this.settings = settings;
    this.roundNo = roundNo;
    this.totalRounds = totalRounds;
    this.phase = 'intro';
    this.introT = INTRO_TIME;
    this.t = 0;
    this.introStepT = 0;
    this.events = [];
    this.finishCount = 0;
    this.elimCount = 0;
    this.nextPowerId = 1;
    this.bananas = [];
    this.padItems = this.map.powerupPads.map(() => null);
    this.padRespawn = this.map.powerupPads.map(() => 0);
    this.tickCount = 0;
    this.results = null;
    this.players = new Map();
    this.order = [];

    players.forEach((p, i) => {
      const sp = this.map.spawns[i % this.map.spawns.length];
      const body = createBody(sp.x, sp.y, sp.z, sp.yaw);
      const rp = {
        id: p.id, name: p.name, color: p.color, accessory: p.accessory || 'none',
        body, input: { mx: 0, mz: 0, flags: 0 },
        alive: true, finished: false, finishT: null, place: null, elimT: null,
        checkpoint: -1, falls: 0, hazardHits: 0, bonus: false,
        grabbedBy: null, grabTarget: null, grabT: 0, grabCdT: 0,
        power: null, speedT: 0, shield: false, invulnT: 0, useCd: 0,
        connected: true,
      };
      this.players.set(p.id, rp);
      this.order.push(p.id);
      this.settle(rp);
    });

    if (settings.powerups) {
      const n = Math.min(this.padItems.length, C.MAX_FIELD_POWERUPS);
      for (let i = 0; i < this.padItems.length; i++) {
        if (i < n) {
          this.padItems[i] = C.POWERUP_TYPES[Math.floor(this.rng() * C.POWERUP_TYPES.length)];
        }
        this.padRespawn[i] = C.PAD_RESPAWN + this.rng() * 2;
      }
    }
  }

  event(e) { this.events.push(e); }

  // Put a freshly created body firmly on the platform under its spawn point.
  settle(rp) {
    const w = buildWorld(this.map, 0, 0);
    const b = rp.body;
    let best = -1, bestY = -Infinity;
    for (let i = 0; i < w.solids.length; i++) {
      const q = w.solids[i];
      if (q.on === false) continue;
      if (Math.abs(q.y - b.y) < 0.7 && q.y > bestY && overlapsXZ(q, b.x, b.z)) { best = i; bestY = q.y; }
    }
    if (best >= 0) {
      const q = w.solids[best];
      b.gIdx = best; b.y = bestY; b.grounded = true; b.gKind = q.kind;
      b.gOmega = q.omega || 0; b.gcx = q.x; b.gcz = q.z;
    } else {
      b.grounded = false; b.gIdx = -1;
    }
  }

  // ---------------------------------------------------------------- inputs
  setInput(id, msg) {
    const rp = this.players.get(id);
    if (!rp) return;
    let mx = Number(msg.mx), mz = Number(msg.mz);
    if (!Number.isFinite(mx) || !Number.isFinite(mz)) { mx = 0; mz = 0; }
    mx = Math.max(-1, Math.min(1, mx));
    mz = Math.max(-1, Math.min(1, mz));
    rp.input.mx = mx; rp.input.mz = mz;
    const fl = Number(msg.f);
    if (Number.isFinite(fl)) rp.input.flags |= (fl & 31);
  }

  setConnected(id, on) {
    const rp = this.players.get(id);
    if (!rp) return;
    rp.connected = !!on;
    if (!on) { rp.input.mx = 0; rp.input.mz = 0; rp.input.flags = 0; }
  }

  removePlayer(id) {
    const rp = this.players.get(id);
    if (!rp) return;
    if (rp.grabbedBy) { const h = this.players.get(rp.grabbedBy); if (h) this.releaseGrab(h); }
    if (rp.grabTarget) this.releaseGrab(rp);
    this.players.delete(id);
    this.order = this.order.filter((x) => x !== id);
    if (this.phase === 'playing') this.checkEnd();
  }

  // ------------------------------------------------------------- power-ups
  updatePads(dt) {
    if (!this.settings.powerups) return;
    let onField = 0;
    for (const it of this.padItems) if (it) onField++;
    for (let i = 0; i < this.padItems.length; i++) {
      if (this.padItems[i]) continue;
      this.padRespawn[i] -= dt;
      if (this.padRespawn[i] <= 0) {
        if (onField < C.MAX_FIELD_POWERUPS) {
          this.padItems[i] = C.POWERUP_TYPES[Math.floor(this.rng() * C.POWERUP_TYPES.length)];
          onField++;
          this.padRespawn[i] = C.PAD_RESPAWN + this.rng() * 2;
        } else {
          this.padRespawn[i] = 1.0;
        }
      }
    }
  }

  updateBananas(dt, list) {
    for (let i = this.bananas.length - 1; i >= 0; i--) {
      const bn = this.bananas[i];
      bn.age += dt; bn.ttl -= dt;
      if (bn.ttl <= 0) { this.bananas.splice(i, 1); continue; }
      if (bn.age < C.BANANA_ARM) continue;
      let removed = false;
      for (const rp of list) {
        if (rp.id === bn.owner || rp.invulnT > 0) continue;
        const b = rp.body;
        if (Math.abs(b.x - bn.x) < 0.85 && Math.abs(b.z - bn.z) < 0.85 && Math.abs(b.y - bn.y) < 1.4) {
          if (rp.shield) {
            rp.shield = false; rp.invulnT = 0.6;
            this.event({ e: 'shieldbreak', id: rp.id, kind: 'banana' });
          } else if (b.slipT <= 0) {
            b.slipT = C.SLIP_TIME;
            if (Math.hypot(b.vx, b.vz) < 1.5) {
              const ang = b.yaw + Math.PI * 0.5;
              b.vx += Math.sin(ang) * 5.5; b.vz += Math.cos(ang) * 5.5;
            } else { b.vx *= 1.35; b.vz *= 1.35; }
            this.event({ e: 'slip', id: rp.id, owner: bn.owner });
          }
          removed = true;
          break;
        }
      }
      if (removed) this.bananas.splice(i, 1);
    }
  }

  usePower(rp, list) {
    if (!rp.power || rp.useCd > 0 || !rp.connected) return;
    const kind = rp.power;
    rp.power = null;
    rp.useCd = 0.35;
    if (kind === 'speed') {
      rp.speedT = C.SPEED_TIME;
      this.event({ e: 'boost', id: rp.id });
    } else if (kind === 'shield') {
      rp.shield = true;
      this.event({ e: 'shield', id: rp.id });
    } else if (kind === 'punch') {
      const b = rp.body;
      const hit = [];
      for (const o of list) {
        if (o.id === rp.id || o.grabbedBy === rp.id || o.invulnT > 0) continue;
        const dx = o.body.x - b.x, dz = o.body.z - b.z, dy = o.body.y - b.y;
        const d = Math.hypot(dx, dz);
        if (d < C.PUNCH_RADIUS && Math.abs(dy) < 2.0) {
          const l = d || 1;
          if (this.hitPlayer(o, (dx / l) * C.PUNCH_POWER, 5.2, (dz / l) * C.PUNCH_POWER, 'punch', 0.5, false)) hit.push(o.id);
        }
      }
      this.event({ e: 'punch', id: rp.id, n: hit.length });
    } else if (kind === 'banana') {
      const b = rp.body;
      this.bananas.push({ id: this.nextPowerId++, owner: rp.id, x: b.x, y: b.y, z: b.z, age: 0, ttl: C.BANANA_LIFE });
      this.event({ e: 'banana', id: rp.id });
    }
  }

  // ---------------------------------------------------------- grab / throw
  releaseGrab(holder) {
    const tid = holder.grabTarget;
    if (tid) {
      const tg = this.players.get(tid);
      if (tg && tg.grabbedBy === holder.id) tg.grabbedBy = null;
    }
    holder.grabTarget = null;
    holder.grabT = 0;
  }

  tryGrab(rp, list) {
    const b = rp.body;
    let best = null, bd = C.GRAB_RANGE;
    for (const o of list) {
      if (o.id === rp.id || o.grabbedBy || o.grabTarget || o.invulnT > 0) continue;
      const d = Math.hypot(o.body.x - b.x, o.body.y - b.y, o.body.z - b.z);
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) return;
    rp.grabTarget = best.id;
    rp.grabT = C.GRAB_TIME;
    best.grabbedBy = rp.id;
    best.body.vx = 0; best.body.vz = 0; best.body.vy = 0;
    best.body.diveT = 0; best.body.proneT = 0;
    this.event({ e: 'grab', a: rp.id, b: best.id });
  }

  throwTarget(holder, tgt) {
    this.releaseGrab(holder);
    holder.grabCdT = C.GRAB_CD;
    if (tgt.shield) {
      tgt.shield = false; tgt.invulnT = 0.7;
      this.event({ e: 'shieldbreak', id: tgt.id, kind: 'throw' });
      return;
    }
    const fx = Math.sin(holder.body.yaw), fz = Math.cos(holder.body.yaw);
    const b = tgt.body;
    b.vx = fx * C.THROW_SPEED; b.vz = fz * C.THROW_SPEED; b.vy = C.THROW_UP;
    b.stunT = C.STUN_TIME; b.grounded = false; b.gIdx = -1; b.gOmega = 0;
    b.diveT = 0; b.proneT = 0; b.slipT = 0;
    tgt.invulnT = 0.25;
    holder.body.vx -= fx * 1.5; holder.body.vz -= fz * 1.5;
    this.event({ e: 'throw', a: holder.id, b: tgt.id });
  }

  // ------------------------------------------------------------ damage
  hitPlayer(rp, vx, vy, vz, kind, stun, countsAsHazard = true) {
    if (!rp.alive || rp.finished || rp.invulnT > 0) return false;
    if (rp.shield) {
      rp.shield = false; rp.invulnT = 0.7;
      this.event({ e: 'shieldbreak', id: rp.id, kind });
      return true;
    }
    if (countsAsHazard) rp.hazardHits++;
    if (rp.grabTarget) this.releaseGrab(rp);
    if (rp.grabbedBy) {
      const h = this.players.get(rp.grabbedBy);
      if (h) this.releaseGrab(h);
    }
    const b = rp.body;
    b.vx = vx; b.vz = vz; b.vy = vy;
    b.stunT = stun; b.grounded = false; b.gIdx = -1; b.gOmega = 0;
    b.diveT = 0; b.proneT = 0; b.slipT = 0;
    rp.invulnT = 0.3;
    this.event({ e: 'hit', id: rp.id, kind });
    return true;
  }

  applyHazards(world, list) {
    for (const rp of list) {
      if (rp.invulnT > 0) continue;
      const b = rp.body;
      const cx = b.x, cy = b.y + 0.85, cz = b.z;
      for (const hz of world.hazards) {
        if (rp.invulnT > 0) break;
        if (hz.hk === 'sphere') {
          const dx = cx - hz.x, dy = cy - hz.y, dz = cz - hz.z;
          const rr = hz.r + 0.72;
          if (dx * dx + dy * dy + dz * dz <= rr * rr) {
            let l = Math.hypot(hz.vx, hz.vz);
            let nx = l > 0.01 ? hz.vx / l : 0, nz = l > 0.01 ? hz.vz / l : 0;
            if (l <= 0.01) { const d = Math.hypot(dx, dz) || 1; nx = dx / d; nz = dz / d; }
            if (hz.kind === 'ball') this.hitPlayer(rp, nx * 11.5, 4.8, nz * 11.5, 'ball', 0.55);
            else if (hz.kind === 'hammer') this.hitPlayer(rp, nx * 10.5 + (dx ? 0 : 0), 4.6, nz * 10.5, 'hammer', 0.45);
            else this.hitPlayer(rp, nx * 9.8, 4.4, nz * 9.8, 'pendulum', 0.45);
          }
        } else if (hz.hk === 'box') {
          if (!hz.active) continue;
          if (Math.abs(cx - hz.x) <= hz.w / 2 + 0.45 && Math.abs(cz - hz.z) <= hz.d / 2 + 0.45 && Math.abs(cy - hz.y) <= hz.h / 2 + 0.95) {
            let dx = cx - hz.x, dz = cz - hz.z;
            let d = Math.hypot(dx, dz);
            if (d < 0.05) { dx = 1; dz = 0; d = 1; }
            this.hitPlayer(rp, (dx / d) * 8.5, 2.6, (dz / d) * 8.5, 'faller', 0.35);
          }
        } else if (hz.hk === 'arm') {
          const dx = cx - hz.x, dz = cz - hz.z;
          const d = Math.hypot(dx, dz);
          if (d > hz.len + 0.35) continue;
          if (hz.y < b.y + 0.15 || hz.y > b.y + 1.55) continue;
          const phi = d < 0.001 ? 0 : Math.atan2(dz, dx);
          const nx = d < 0.001 ? 0 : dx / d, nz = d < 0.001 ? 0 : dz / d;
          for (let k = 0; k < 2; k++) {
            const a = hz.a + k * Math.PI;
            // Arc distance from the bar; at the hub itself the bar is always there.
            if (d < 0.05 || Math.abs(angleDelta(phi, a)) * d < 0.55) {
              const sgn = hz.omega >= 0 ? 1 : -1;
              const tx = -Math.sin(phi) * sgn, tz = Math.cos(phi) * sgn;
              this.hitPlayer(rp, tx * 10.5 + nx * 2.8, 4.8, tz * 10.5 + nz * 2.8, 'arm', 0.5);
              break;
            }
          }
        }
      }
    }
  }

  // ------------------------------------------------------------- falling
  onFall(rp) {
    const map = this.map;
    if (rp.grabbedBy) { const h = this.players.get(rp.grabbedBy); if (h) this.releaseGrab(h); }
    if (rp.grabTarget) this.releaseGrab(rp);
    rp.falls++;
    const b = rp.body;
    if (map.goal === 'race') {
      const cp = rp.checkpoint >= 0 ? map.checkpoints[rp.checkpoint] : null;
      const sp = map.spawns[this.order.indexOf(rp.id) % map.spawns.length];
      const p = cp || { x: sp.x, y: sp.y, z: sp.z };
      b.x = p.x; b.y = p.y + 0.05; b.z = p.z;
      b.vx = 0; b.vy = 0; b.vz = 0;
      b.stunT = 0; b.slipT = 0; b.proneT = 0; b.diveT = 0;
      b.grounded = false; b.gIdx = -1; b.gOmega = 0; b.yaw = Math.PI;
      rp.invulnT = 1.0;
      rp.speedT = 0;
      this.event({ e: 'fall', id: rp.id });
      this.event({ e: 'respawn', id: rp.id });
    } else {
      rp.alive = false;
      rp.elimT = this.t;
      rp.place = this.order.length - (++this.elimCount) + 1;
      this.event({ e: 'fall', id: rp.id });
      this.event({ e: 'out', id: rp.id, place: rp.place });
    }
  }

  // ------------------------------------------------------------ main step
  step(dt) {
    if (this.phase === 'intro') {
      this.introT -= dt;
      this.introStepT += dt;
      if (this.introT <= 0) {
        this.phase = 'playing';
        this.introT = 0;
        this.event({ e: 'go' });
      }
      return;
    }
    if (this.phase !== 'playing') return;

    this.t += dt;
    this.tickCount++;
    const map = this.map;
    const world = buildWorld(map, this.t, dt);
    const rps = this.order.map((id) => this.players.get(id)).filter(Boolean);
    const list = rps.filter((rp) => rp.alive && !rp.finished);

    for (const rp of list) {
      rp.grabCdT = Math.max(0, rp.grabCdT - dt);
      rp.useCd = Math.max(0, rp.useCd - dt);
      rp.invulnT = Math.max(0, rp.invulnT - dt);
      if (rp.speedT > 0) rp.speedT = Math.max(0, rp.speedT - dt);
      if (rp.grabbedBy) {
        const h = this.players.get(rp.grabbedBy);
        if (!h || h.grabTarget !== rp.id) rp.grabbedBy = null;
      }
    }

    this.updatePads(dt);
    this.updateBananas(dt, list);

    // Controls + physics.
    for (const rp of list) {
      if (rp.grabbedBy) { rp.input.flags = 0; continue; }
      const flags = rp.connected ? rp.input.flags : 0;
      rp.input.flags = 0;
      const b = rp.body;

      if (flags & C.F_GRAB) {
        if (rp.grabTarget) { this.releaseGrab(rp); rp.grabCdT = C.GRAB_CD; }
        else if (this.settings.collisions && rp.grabCdT <= 0) this.tryGrab(rp, list);
      }
      let threw = false;
      if ((flags & C.F_DIVE) && rp.grabTarget) {
        const tg = this.players.get(rp.grabTarget);
        if (tg) { this.throwTarget(rp, tg); threw = true; }
      }
      if (flags & C.F_USE) this.usePower(rp, list);
      if ((flags & C.F_EMOTE) && rp.connected) {
        this.event({ e: 'emote', id: rp.id, text: C.EMOTES[Math.floor(this.rng() * C.EMOTES.length)] });
      }

      const mods = {
        speedMult: (rp.speedT > 0 ? C.BOOST_MULT : 1) * (rp.grabTarget ? 0.75 : 1),
        control: rp.connected,
      };
      const ev = stepBody(b, {
        mx: rp.input.mx, mz: rp.input.mz,
        jump: !!(flags & C.F_JUMP),
        dive: !!(flags & C.F_DIVE) && !threw,
      }, world, dt, mods);
      if (ev.jumped) this.event({ e: 'jump', id: rp.id });
      if (ev.dived) this.event({ e: 'dive', id: rp.id });
      if (ev.landed > 5) this.event({ e: 'land', id: rp.id, v: Math.min(1, Math.round(ev.landed / 20 * 10) / 10) });

      // Power-up pickup.
      if (this.settings.powerups && !rp.power && rp.connected) {
        for (let i = 0; i < this.padItems.length; i++) {
          const it = this.padItems[i];
          if (!it) continue;
          const pad = map.powerupPads[i];
          if (Math.hypot(b.x - pad.x, b.z - pad.z) < C.PAD_PICK_R && Math.abs(b.y - pad.y) < 1.8) {
            rp.power = it;
            this.padItems[i] = null;
            this.padRespawn[i] = C.PAD_RESPAWN + this.rng() * 2;
            this.event({ e: 'pickup', id: rp.id, kind: it });
            break;
          }
        }
      }

      // Carry the grabbed player in front of the holder.
      if (rp.grabTarget) {
        const tg = this.players.get(rp.grabTarget);
        if (!tg || !tg.alive || tg.grabbedBy !== rp.id) { this.releaseGrab(rp); }
        else {
          rp.grabT -= dt;
          if (rp.grabT <= 0) this.releaseGrab(rp);
          else {
            const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
            const tb = tg.body;
            tb.x = b.x + fx * 0.95; tb.z = b.z + fz * 0.95; tb.y = b.y;
            tb.vx = b.vx; tb.vz = b.vz; tb.vy = 0;
            tb.grounded = b.grounded; tb.gIdx = b.gIdx; tb.gOmega = b.gOmega || 0;
            tb.gcx = b.gcx; tb.gcz = b.gcz;
            tb.stunT = Math.max(tb.stunT, 0.2); tb.diveT = 0; tb.proneT = 0; tb.slipT = 0;
          }
        }
      }
    }

    // Soft push between players when collisions are on.
    if (this.settings.collisions) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], c = list[j];
          if (a.grabbedBy || c.grabbedBy || a.grabTarget || c.grabTarget) continue;
          let dx = c.body.x - a.body.x, dz = c.body.z - a.body.z;
          let dist = Math.hypot(dx, dz);
          const min = C.PLAYER_R * 2 + 0.06;
          if (dist < min && Math.abs(a.body.y - c.body.y) < 1.4) {
            if (dist < 0.001) { dx = 1; dz = 0; dist = 1; }
            const push = (min - dist) * 0.5;
            const nx = dx / dist, nz = dz / dist;
            a.body.x -= nx * push; a.body.z -= nz * push;
            c.body.x += nx * push; c.body.z += nz * push;
          }
        }
      }
    }

    this.applyHazards(world, list);

    // Goals, checkpoints and falls.
    for (const rp of list) {
      const b = rp.body;
      if (b.y < map.killY) { this.onFall(rp); continue; }
      if (map.goal === 'race' && !rp.finished) {
        const nxt = rp.checkpoint + 1;
        if (nxt < map.checkpoints.length) {
          const cp = map.checkpoints[nxt];
          if (Math.hypot(b.x - cp.x, b.z - cp.z) < cp.r && Math.abs(b.y - cp.y) < 3) {
            rp.checkpoint = nxt;
            this.event({ e: 'cp', id: rp.id, idx: nxt });
          }
        }
        const f = map.finish;
        if (Math.abs(b.x - f.x) < f.r && Math.abs(b.z - f.z) < f.r && Math.abs(b.y - f.y) < 2.5) {
          rp.finished = true; rp.finishT = this.t; rp.place = ++this.finishCount;
          if (rp.grabTarget) this.releaseGrab(rp);
          if (rp.grabbedBy) { const h = this.players.get(rp.grabbedBy); if (h) this.releaseGrab(h); }
          b.vx = 0; b.vz = 0; b.vy = 0;
          this.event({ e: 'finish', id: rp.id, place: rp.place });
        }
      }
      const bn = map.bonus;
      if (bn && !rp.bonus) {
        if (Math.hypot(b.x - bn.x, b.z - bn.z) < bn.r && Math.abs(b.y - bn.y) < 1.6) {
          rp.bonus = true;
          this.event({ e: 'bonus', id: rp.id });
        }
      }
    }

    this.checkEnd();
  }

  checkEnd() {
    if (this.phase !== 'playing') return;
    const rps = this.order.map((id) => this.players.get(id)).filter(Boolean);
    let ended = false;
    if (rps.length === 0) ended = true;
    else if (this.map.goal === 'race') {
      const active = rps.filter((p) => p.connected && p.alive && !p.finished);
      if (active.length === 0) ended = true;
    } else {
      const aliveConnected = rps.filter((p) => p.alive && p.connected).length;
      if (aliveConnected <= 1) ended = true;
    }
    if (!ended && this.t >= this.map.timeLimit) ended = true;
    if (ended) this.finalize();
  }

  achievement(p) {
    switch (this.map.id) {
      case 'gauntlet': return !!(p.finished && p.hazardHits > 0);
      case 'lastone': return !!(p.place === 1 && p.hazardHits === 0 && p.falls === 0);
      case 'rolling': return !!(p.alive && p.hazardHits > 0);
      case 'slippery': return !!(p.finished && p.falls === 0);
      case 'spin': return !!(p.alive && p.hazardHits === 0);
      case 'dontlook': return !!(p.finished && p.falls > 0);
      default: return false;
    }
  }

  finalize() {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    const map = this.map;
    const rps = this.order.map((id) => this.players.get(id)).filter(Boolean);
    if (map.goal === 'race') {
      const unf = rps.filter((p) => !p.finished);
      const distToNext = (p) => {
        const cp = map.checkpoints[p.checkpoint + 1];
        const tgt = cp || map.finish;
        return Math.hypot(p.body.x - tgt.x, p.body.z - tgt.z);
      };
      unf.sort((a, b) => (b.checkpoint - a.checkpoint) || (distToNext(a) - distToNext(b)));
      for (const p of unf) p.place = ++this.finishCount;
    } else {
      const surv = rps.filter((p) => p.alive);
      const c = map.center;
      surv.sort((a, b) => ((b.connected ? 1 : 0) - (a.connected ? 1 : 0))
        || (Math.hypot(a.body.x - c.x, a.body.z - c.z) - Math.hypot(b.body.x - c.x, b.body.z - c.z)));
      let place = 1;
      for (const p of surv) p.place = place++;
    }

    const results = rps.map((p) => {
      const place = p.place || rps.length;
      const base = C.POINTS[Math.min(place - 1, C.POINTS.length - 1)];
      const noFall = map.goal === 'race' ? !!(p.finished && p.falls === 0) : !!(place === 1 && p.falls === 0);
      const ach = this.achievement(p);
      const bonusNoFall = noFall ? C.BONUS_NOFALL : 0;
      const bonusAch = ach ? C.BONUS_ACH : 0;
      const bonusHidden = p.bonus ? C.BONUS_HIDDEN : 0;
      return {
        id: p.id, name: p.name, place, base, bonusNoFall, bonusAch, bonusHidden,
        points: base + bonusNoFall + bonusAch + bonusHidden,
        finished: p.finished, falls: p.falls, finishT: p.finishT == null ? null : r2(p.finishT),
        connected: p.connected,
        achId: ach ? map.ach.id : null, noFall, hidden: p.bonus,
      };
    });
    results.sort((a, b) => a.place - b.place);
    this.results = results;
    this.event({ e: 'roundend' });
  }

  // ------------------------------------------------------------- snapshot
  snapshot() {
    const p = [];
    for (const id of this.order) {
      const rp = this.players.get(id);
      if (!rp) continue;
      const b = rp.body;
      let f = 0;
      if (rp.alive) f |= FLAG.ALIVE;
      if (rp.finished) f |= FLAG.FINISHED;
      if (b.stunT > 0) f |= FLAG.STUN;
      if (b.slipT > 0) f |= FLAG.SLIP;
      if (rp.shield) f |= FLAG.SHIELD;
      if (rp.grabbedBy) f |= FLAG.GRABBED;
      if (rp.grabTarget) f |= FLAG.HOLDING;
      if (b.diveT > 0) f |= FLAG.DIVE;
      if (b.proneT > 0) f |= FLAG.PRONE;
      if (rp.invulnT > 0) f |= FLAG.INVULN;
      if (rp.speedT > 0) f |= FLAG.SPEED;
      if (rp.connected) f |= FLAG.CONNECTED;
      p.push([id, r2(b.x), r2(b.y), r2(b.z), r2(b.yaw), f, rp.power || 0]);
    }
    const snap = {
      type: 's', k: r2(this.t),
      ph: this.phase === 'intro' ? 0 : (this.phase === 'playing' ? 1 : 2),
      tl: r2(Math.max(0, this.map.timeLimit - this.t)),
      it: this.phase === 'intro' ? r2(this.introT) : 0,
      p,
    };
    if (this.settings.powerups) snap.pad = this.padItems.map((x) => x || 0);
    if (this.bananas.length) snap.ban = this.bananas.map((bn) => [r2(bn.x), r2(bn.y), r2(bn.z)]);
    if (this.events.length) { snap.ev = this.events; this.events = []; }
    return snap;
  }
}
