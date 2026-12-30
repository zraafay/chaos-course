// Three.js rendering: the round scene, animated characters, obstacles and the
// lobby character preview. Obstacles are evaluated locally from the round time
// with the same shared code the server uses.
import * as THREE from '/vendor/three.module.min.js';
import { evalDynamic } from '/shared/obstacles.js';
import { C } from '/shared/constants.js';
import { createSky, setSkyTheme, applySurfaceShader, makeShieldMaterial } from './shaders.js';

const POWER_HEX = { speed: 0xffd23f, shield: 0x27c2ff, punch: 0xff5a5f, banana: 0xffe066 };
const EMOTE_TEX = {};

function makeMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough == null ? 0.85 : opts.rough, metalness: 0, flatShading: !!opts.flat });
}
function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function makeLabel(text, bg = '#1b1446') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);
  ctx.font = '900 32px "Trebuchet MS", sans-serif';
  const tw = Math.min(236, ctx.measureText(text).width);
  roundRect(ctx, 128 - tw / 2 - 18, 8, tw + 36, 48, 22);
  ctx.fillStyle = bg; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34, 232);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.0, 0.5, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function buildAccessory(type) {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
    g.add(m);
    return m;
  };
  const dark = makeMat(0x2a2350);
  const gold = makeMat(0xffd23f, { rough: 0.4 });
  switch (type) {
    case 'hat':
      add(new THREE.CylinderGeometry(0.34, 0.36, 0.06, 14), dark, 0, 1.52, 0);
      add(new THREE.ConeGeometry(0.26, 0.4, 14), makeMat(0xff5a5f), 0, 1.74, 0);
      break;
    case 'crown':
      add(new THREE.CylinderGeometry(0.24, 0.2, 0.2, 12), gold, 0, 1.68, 0);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        add(new THREE.ConeGeometry(0.06, 0.16, 8), gold, Math.cos(a) * 0.2, 1.84, Math.sin(a) * 0.2);
      }
      break;
    case 'antenna':
      add(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 6), dark, 0, 1.76, 0);
      add(new THREE.SphereGeometry(0.09, 10, 8), makeMat(0xff6bd6, { rough: 0.4 }), 0, 1.98, 0);
      break;
    case 'horns':
      add(new THREE.ConeGeometry(0.08, 0.3, 8), makeMat(0xff5a5f), -0.2, 1.68, 0, 0, 0, 0.5);
      add(new THREE.ConeGeometry(0.08, 0.3, 8), makeMat(0xff5a5f), 0.2, 1.68, 0, 0, 0, -0.5);
      break;
    case 'ears':
      add(new THREE.SphereGeometry(0.14, 10, 8), makeMat(0xffb1c1), -0.3, 1.62, 0, 0, 0, 0.2, 0.8, 1.15, 0.7);
      add(new THREE.SphereGeometry(0.14, 10, 8), makeMat(0xffb1c1), 0.3, 1.62, 0, 0, 0, -0.2, 0.8, 1.15, 0.7);
      break;
    case 'halo':
      add(new THREE.TorusGeometry(0.22, 0.045, 8, 20), new THREE.MeshStandardMaterial({ color: 0xffe27a, emissive: 0xffb300, emissiveIntensity: 0.6, roughness: 0.3 }), 0, 1.95, 0, Math.PI / 2);
      break;
    case 'shades':
      add(new THREE.BoxGeometry(0.5, 0.12, 0.06), new THREE.MeshStandardMaterial({ color: 0x14102a, roughness: 0.2 }), 0, 1.3, 0.3);
      break;
    default: break;
  }
  return g;
}

// A round, colorful cartoon character. Forward is local +z.
export function buildCharacter(colorHex, accessory, name) {
  const group = new THREE.Group();
  const col = new THREE.Color(colorHex).getHex();
  const bodyMat = applySurfaceShader(makeMat(col, { rough: 0.65 }), { detail: 0.06, rim: 0.35, rimColor: new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.55).getHex() });
  const skinMat = applySurfaceShader(makeMat(new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.25).getHex(), { rough: 0.65 }), { detail: 0.04, rim: 0.3, rimColor: 0xffffff });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 14), bodyMat);
  body.scale.set(1, 1.1, 0.95); body.position.y = 0.6; body.castShadow = true;
  group.add(body);
  const footGeo = new THREE.SphereGeometry(0.15, 10, 8);
  const footMat = makeMat(0x2a2350);
  const f1 = new THREE.Mesh(footGeo, footMat); f1.position.set(-0.2, 0.12, 0.06); f1.scale.set(1, 0.65, 1.25); f1.castShadow = true;
  const f2 = f1.clone(); f2.position.x = 0.2;
  group.add(f1, f2);
  const armGeo = new THREE.SphereGeometry(0.15, 10, 8);
  const a1 = new THREE.Mesh(armGeo, bodyMat); a1.position.set(-0.44, 0.64, 0.06); a1.castShadow = true;
  const a2 = a1.clone(); a2.position.x = 0.44;
  group.add(a1, a2);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), skinMat);
  head.position.y = 1.22; head.castShadow = true;
  group.add(head);
  // eyes
  const eyeGeo = new THREE.SphereGeometry(0.095, 10, 8);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const pupMat = new THREE.MeshBasicMaterial({ color: 0x1b1446 });
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat); e.position.set(sx * 0.125, 1.27, 0.26); e.scale.set(1, 1.2, 0.7);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), pupMat); p.position.set(sx * 0.125, 1.27, 0.33);
    group.add(e, p);
  }
  // cheeky smile
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 6, 12, Math.PI), pupMat);
  smile.position.set(0, 1.1, 0.29); smile.rotation.set(Math.PI, 0, 0);
  group.add(smile);
  let acc = buildAccessory(accessory || 'none');
  group.add(acc);
  let label = null;
  if (name) {
    label = makeLabel(name);
    label.position.set(0, 2.15, 0);
    group.add(label);
  }
  // shield bubble (fresnel shader)
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 16), makeShieldMaterial());
  bubble.position.y = 0.85; bubble.visible = false;
  bubble.renderOrder = 15;
  group.add(bubble);
  return {
    group, body, head, bubble, label, acc,
    bodyMat, skinMat,
    setCosmetic(color, accessory, name) {
      const c = new THREE.Color(color).getHex();
      bodyMat.color.setHex(c); a1.material = bodyMat; a2.material = bodyMat;
      if (bodyMat.userData.rimUniform) bodyMat.userData.rimUniform.value.set(new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55));
      skinMat.color.set(new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.25));
      group.remove(acc);
      acc = buildAccessory(accessory || 'none');
      group.add(acc);
      if (label && name) {
        group.remove(label);
        const nl = makeLabel(name);
        nl.position.set(0, 2.15, 0);
        group.add(nl);
        label = nl;
      }
    },
  };
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.map && m.map.isCanvasTexture && !m.map.userData.shared) m.map.dispose();
        m.dispose();
      }
    }
  });
}

function emoteTexture(text) {
  if (EMOTE_TEX[text]) return EMOTE_TEX[text];
  const c = document.createElement('canvas');
  c.width = 192; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 192, 96);
  roundRect(ctx, 8, 8, 176, 80, 36);
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = '#1b1446'; ctx.stroke();
  ctx.fillStyle = '#1b1446'; ctx.font = '900 44px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 96, 50, 160);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  EMOTE_TEX[text] = tex;
  return tex;
}

export class GameScene {
  constructor(canvas, quality) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xcfd8ff, 60, 150);
    this.sky = createSky();
    this.scene.add(this.sky);
    this.shaderMats = [];
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
    this.hemi = new THREE.HemisphereLight(0xeaf4ff, 0x6a5a9a, 1.15);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.75);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 1; sc.far = 80;
    this.sun.shadow.bias = -0.0015;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.quality = quality;
    this.setQuality(quality);
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.playerGroup = new THREE.Group();
    this.scene.add(this.playerGroup);
    this.cloudGroup = new THREE.Group();
    this.scene.add(this.cloudGroup);
    this.map = null;
    this.dyn = [];
    this.pads = [];
    this.players = new Map();
    this.bananas = [];
    this.bonus = null;
    this.finishArch = null;
    this.checkFlags = [];
    this.camTarget = new THREE.Vector3(0, 1, 0);
    this.camLook = new THREE.Vector3();
    this.camInit = false;
    this.clouds = [];
    this.prevPos = new Map();
    this.onResize();
  }

  setQuality(q) {
    this.quality = q;
    const pr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(pr);
    const shadows = q !== 'low';
    this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.sun.castShadow = shadows;
    if (q === 'high') this.sun.shadow.mapSize.set(2048, 2048);
    else this.sun.shadow.mapSize.set(1024, 1024);
    if (this.sky) this.sky.material.uniforms.uClouds.value = q === 'low' ? 0 : 1;
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.onResize();
  }

  onResize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  clearRound() {
    disposeTree(this.world);
    this.world.clear();
    for (const p of this.players.values()) disposeTree(p.char.group);
    this.playerGroup.clear();
    this.players.clear();
    this.dyn = [];
    this.pads = [];
    this.bananas = [];
    this.bonus = null;
    this.finishArch = null;
    this.checkFlags = [];
    this.prevPos.clear();
    this.camInit = false;
    this.shaderMats = [];
  }

  _box(w, h, d, color, opts = {}) {
    const mat = makeMat(color, opts);
    applySurfaceShader(mat, {
      detail: opts.detail == null ? 0.24 : opts.detail,
      rim: opts.rim == null ? 0.05 : opts.rim,
      rimColor: opts.rimColor == null ? 0xffffff : opts.rimColor,
      ice: !!opts.ice,
    });
    this.shaderMats.push(mat);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.castShadow = opts.noShadow !== true;
    m.receiveShadow = true;
    return m;
  }

  buildRound(map, metaList, myId) {
    this.clearRound();
    this.map = map;
    this.myId = myId;
    const th = map.theme;
    const world = this.world;

    // ---- sky + fog colors follow the map theme
    setSkyTheme(this.sky, th.sky[0], th.sky[1]);
    this.scene.fog.color.set(th.sky[1]);
    this.sky.material.uniforms.uClouds.value = this.quality === 'low' ? 0 : 1;

    // ---- static platforms
    const rimByKind = { ice: [0.45, 0xbfeaff], goal: [0.35, th.accent], bonus: [0.3, 0xff6bd6], safe: [0.18, 0xffd23f] };
    map.static.forEach((s, i) => {
      let color = i % 2 ? th.top : th.top2;
      if (s.kind === 'ice') color = '#bfeaff';
      else if (s.kind === 'safe') color = '#ffd23f';
      else if (s.kind === 'bonus') color = '#ff6bd6';
      else if (s.kind === 'goal') color = th.accent;
      const rk = rimByKind[s.kind] || [0.06, 0xffffff];
      const mesh = this._box(s.w, s.h, s.d, color, { ice: s.kind === 'ice', rim: rk[0], rimColor: rk[1] });
      mesh.position.set(s.x, s.y - s.h / 2, s.z);
      world.add(mesh);
      // floating island underside for larger platforms
      if (s.w >= 2.4 && s.d >= 2.4) {
        const cr = Math.min(s.w, s.d) * 0.36;
        const ch = 2.4 + s.h;
        const coneMat = applySurfaceShader(makeMat(shade(color, 0.62), { flat: true }), { detail: 0.2, rim: 0 });
        this.shaderMats.push(coneMat);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(cr, ch, 4), coneMat);
        cone.rotation.y = Math.PI / 4;
        cone.position.set(s.x, s.y - s.h - ch / 2 + 0.02, s.z);
        world.add(cone);
      }
    });

    // ---- finish arch
    if (map.finish) {
      const f = map.finish;
      const g = new THREE.Group();
      const poleMat = makeMat(0xffffff);
      for (const sx of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.6, 10), poleMat);
        p.position.set(f.x + sx * (f.r + 0.4), f.y + 1.8, f.z); p.castShadow = true;
        g.add(p);
      }
      // checkered banner
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const ctx = c.getContext('2d');
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 16; xx++) {
        ctx.fillStyle = (xx + yy) % 2 ? '#1b1446' : '#ffffff';
        ctx.fillRect(xx * 16, yy * 16, 16, 16);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const banner = new THREE.Mesh(new THREE.BoxGeometry((f.r + 0.4) * 2 + 0.4, 0.7, 0.14), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
      banner.position.set(f.x, f.y + 3.6, f.z);
      g.add(banner);
      world.add(g);
      this.finishArch = g;
    }

    // ---- checkpoints
    (map.checkpoints || []).forEach((cp) => {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 8), makeMat(0xdddddd));
      pole.position.y = 1.3;
      const flagMat = new THREE.MeshStandardMaterial({ color: 0x9aa0b8, roughness: 0.7, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), flagMat);
      flag.position.set(0.48, 2.2, 0);
      g.add(pole, flag);
      g.position.set(cp.x, cp.y, cp.z);
      world.add(g);
      this.checkFlags.push({ flagMat, cp });
    });

    // ---- hidden bonus star
    if (map.bonus) {
      const b = map.bonus;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffaa00, emissiveIntensity: 0.7, roughness: 0.3, flatShading: true }));
      star.position.set(b.x, b.y + 1.1, b.z);
      world.add(star);
      star.material.emissiveIntensity = 0.9;
      this.bonus = star;
    }

    // ---- power-up pads
    (map.powerupPads || []).forEach((p) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.07, 8, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x8866ff, emissiveIntensity: 0.5, roughness: 0.4 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.08;
      const item = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0x332200, emissiveIntensity: 0.5, roughness: 0.25, flatShading: true }));
      item.position.y = 1.0;
      g.add(ring, item);
      g.position.set(p.x, p.y, p.z);
      world.add(g);
      this.pads.push({ group: g, item, ring, x: p.x, y: p.y, z: p.z });
    });

    // ---- dynamic obstacles
    map.dynamic.forEach((d, i) => this.dyn.push(this._buildDyn(d, th, i)));

    // ---- players
    const spawns = map.spawns;
    metaList.forEach((m, i) => {
      const char = buildCharacter(m.color, m.accessory, m.name);
      const sp = spawns[i % spawns.length];
      char.group.position.set(sp.x, sp.y, sp.z);
      char.group.rotation.y = sp.yaw;
      this.playerGroup.add(char.group);
      this.players.set(m.id, {
        char, meta: m, flags: 0, power: 0, x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw,
        emote: { text: '', until: 0, sprite: null }, phase: i * 1.7,
      });
    });

    // ---- clouds around the course
    this._buildClouds(map);
    const c = map.center || { x: 0, z: 0 };
    this.camTarget.set(c.x, 1, c.z + 6);
    this.camInit = false;
  }

  _buildDyn(d, th, idx) {
    switch (d.type) {
      case 'mover': {
        const m = this._box(d.w, d.h == null ? 0.5 : d.h, d.d, th.accent);
        const stripe = this._box(d.w * 0.7, 0.06, d.d * 0.7, shade(th.accent, 0.75), { noShadow: true });
        stripe.position.y = (d.h == null ? 0.5 : d.h) / 2 + 0.03;
        m.add(stripe);
        m.receiveShadow = true;
        this.world.add(m);
        return { kind: 'mover', obj: m, d };
      }
      case 'rotator': {
        const g = new THREE.Group();
        const h = d.h == null ? 0.7 : d.h;
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(d.r, d.r * 0.94, h, 36), makeMat(th.top2));
        disc.position.y = -h / 2; disc.receiveShadow = true; disc.castShadow = true;
        g.add(disc);
        const stripeMat = makeMat(shade(th.top2, 0.7));
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          const st = new THREE.Mesh(new THREE.BoxGeometry(d.r * 0.8, 0.05, 0.42), stripeMat);
          st.position.set(Math.cos(a) * d.r * 0.48, 0.03, Math.sin(a) * d.r * 0.48);
          st.rotation.y = -a;
          g.add(st);
        }
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.3, 18), makeMat(th.accent));
        hub.position.y = 0.12; hub.castShadow = true;
        g.add(hub);
        g.position.set(d.x, d.y, d.z);
        this.world.add(g);
        return { kind: 'rotator', obj: g, d };
      }
      case 'tile': {
        const baseColor = d.kind === 'goal' ? '#ffd23f' : d.kind === 'bonus' ? '#ff6bd6' : (idx % 2 ? th.top : th.top2);
        const m = this._box(d.w, d.h == null ? 0.4 : d.h, d.d, baseColor);
        m.position.set(d.x, d.y - (d.h == null ? 0.4 : d.h) / 2, d.z);
        this.world.add(m);
        return { kind: 'tile', obj: m, d, baseColor: new THREE.Color(baseColor), warnColor: new THREE.Color('#ff5a5f'), idx };
      }
      case 'hammer': {
        const g = new THREE.Group();
        const poleH = Math.abs(d.y) + 2.6;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, poleH, 10), makeMat(0x9aa0b8));
        pole.position.y = (2.6 - d.y) / 2;
        pole.castShadow = true;
        g.add(pole);
        const arm = this._box(d.len, 0.26, 0.3, 0x9aa0b8);
        arm.position.set(d.len / 2, 0, 0);
        g.add(arm);
        const head = new THREE.Mesh(new THREE.SphereGeometry(d.r || 0.85, 16, 12), makeMat(0xff5a5f, { rough: 0.4 }));
        head.position.set(d.len, 0, 0); head.castShadow = true;
        const band = new THREE.Mesh(new THREE.TorusGeometry((d.r || 0.85) * 0.98, 0.1, 8, 20), makeMat(0xffd23f, { rough: 0.4 }));
        band.rotation.x = Math.PI / 2;
        head.add(band);
        g.add(head);
        g.position.set(d.x, d.y, d.z);
        this.world.add(g);
        return { kind: 'hammer', obj: g, head, d };
      }
      case 'pendulum': {
        const g = new THREE.Group();
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, d.len, 6), makeMat(0x9aa0b8));
        rope.position.y = -d.len / 2;
        g.add(rope);
        const bob = new THREE.Mesh(new THREE.SphereGeometry(d.r || 0.85, 16, 12), makeMat(0xff5a5f, { rough: 0.4 }));
        bob.position.y = -d.len; bob.castShadow = true;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), makeMat(0xffd23f));
        cap.position.y = 0.06;
        g.add(bob, cap);
        g.position.set(d.x, d.y, d.z);
        this.world.add(g);
        return { kind: 'pendulum', obj: g, d };
      }
      case 'arm': {
        const g = new THREE.Group();
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.9, 12), makeMat(0xffd23f));
        hub.castShadow = true;
        g.add(hub);
        const bar = this._box(d.len * 2, 0.3, 0.5, 0xff5a5f);
        g.add(bar);
        for (const sx of [-1, 1]) {
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), makeMat(0xffd23f));
          tip.position.set(sx * d.len, 0, 0);
          g.add(tip);
        }
        g.position.set(d.x, d.y, d.z);
        this.world.add(g);
        return { kind: 'arm', obj: g, d };
      }
      case 'ball': {
        const g = new THREE.Group();
        const r = d.r || 1.35;
        const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 16), makeMat(0xff9b3d, { rough: 0.55 }));
        ball.castShadow = true;
        g.add(ball);
        const bandMat = makeMat(0x7a3a12, { rough: 0.6 });
        const b1 = new THREE.Mesh(new THREE.TorusGeometry(r * 0.99, 0.12, 8, 24), bandMat); b1.rotation.y = Math.PI / 2;
        const b2 = new THREE.Mesh(new THREE.TorusGeometry(r * 0.99, 0.12, 8, 24), bandMat); b2.rotation.x = Math.PI / 2;
        g.add(b1, b2);
        g.position.set(d.x, d.y, d.z);
        this.world.add(g);
        return { kind: 'ball', obj: g, d };
      }
      case 'faller': {
        const m = this._box(d.w, d.h || 1.2, d.d, 0xff5a5f);
        m.position.set(d.x, d.y0, d.z);
        this.world.add(m);
        return { kind: 'faller', obj: m, d, idx };
      }
      default:
        return { kind: 'none', obj: null, d };
    }
  }

  _buildClouds(map) {
    for (const c of this.clouds) { this.cloudGroup.remove(c.g); disposeTree(c.g); }
    this.clouds = [];
    const ext = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
    for (const s of map.static) {
      ext.minX = Math.min(ext.minX, s.x - s.w / 2); ext.maxX = Math.max(ext.maxX, s.x + s.w / 2);
      ext.minZ = Math.min(ext.minZ, s.z - s.d / 2); ext.maxZ = Math.max(ext.maxZ, s.z + s.d / 2);
    }
    if (map.static.length === 0) { ext.minX = -20; ext.maxX = 20; ext.minZ = -20; ext.maxZ = 20; }
    const cx = (ext.minX + ext.maxX) / 2, cz = (ext.minZ + ext.maxZ) / 2;
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const n = this.quality === 'low' ? 8 : 14;
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const parts = 3 + (i % 3);
      for (let k = 0; k < parts; k++) {
        const m = new THREE.Mesh(geo, cloudMat);
        const sc = 1.6 + ((i * 7 + k * 3) % 5) * 0.45;
        m.scale.set(sc * 1.4, sc * 0.8, sc);
        m.position.set((k - parts / 2) * sc * 0.9, (k % 2) * 0.3, ((k * 5 + i) % 3 - 1) * 0.6);
        g.add(m);
      }
      const ang = (i / n) * Math.PI * 2 + (i % 3) * 0.4;
      const rad = 26 + (i % 4) * 9;
      g.position.set(cx + Math.cos(ang) * rad, 5 + (i % 5) * 3.2, cz + Math.sin(ang) * rad);
      this.cloudGroup.add(g);
      this.clouds.push({ g, baseX: g.position.x, speed: 0.25 + (i % 4) * 0.12, sway: i * 1.3 });
    }
    this.cloudCenter = { cx, cz };
  }

  setCosmetic(id, color, accessory, name) {
    const p = this.players.get(id);
    if (!p) return;
    p.char.setCosmetic(color, accessory, name || p.meta.name);
    p.meta.color = color; p.meta.accessory = accessory;
  }

  triggerEmote(id, text) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.emote.sprite) { p.char.group.remove(p.emote.sprite); p.emote.sprite.material.dispose(); p.emote.sprite = null; }
    const mat = new THREE.SpriteMaterial({ map: emoteTexture(text), transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(1.5, 0.75, 1);
    sp.position.set(0, 2.6, 0);
    sp.renderOrder = 21;
    p.char.group.add(sp);
    p.emote = { text, until: performance.now() + 1400, sprite: sp };
  }

  // view: { dt, time, renderT, phase, players:[{id,x,y,z,yaw,flags,power}], pads, bananas,
  //         camYaw, camOff, camPitchOff, camTarget:{x,y,z} }
  update(view) {
    const dt = Math.min(0.05, view.dt || 0.016);
    const time = view.time;
    const map = this.map;
    if (!map) return;

    // shader time
    if (this.sky) this.sky.material.uniforms.uTime.value = time;
    for (let i = 0; i < this.shaderMats.length; i++) {
      const tU = this.shaderMats[i].userData.timeUniform;
      if (tU) tU.value = time;
    }

    // clouds drift
    for (const c of this.clouds) {
      c.g.position.x = c.baseX + time * c.speed;
      c.g.position.y += Math.sin(time * 0.4 + c.sway) * 0.002;
    }

    // dynamic obstacles
    const t = view.renderT || 0;
    for (let i = 0; i < this.dyn.length; i++) {
      const o = this.dyn[i];
      if (!o.obj) continue;
      const d = o.d;
      const st = evalDynamic(d, t);
      if (o.kind === 'mover') {
        o.obj.position.set(st.x, st.y - (d.h == null ? 0.5 : d.h) / 2, st.z);
        o.obj.rotation.y = 0;
      } else if (o.kind === 'rotator') {
        o.obj.rotation.y = -st.angle;
      } else if (o.kind === 'tile') {
        const h = d.h == null ? 0.4 : d.h;
        if (st.solid) {
          o.obj.visible = true;
          o.obj.position.set(d.x + (st.warn > 0 ? Math.sin(time * 42 + o.idx) * 0.06 * st.warn : 0), d.y - h / 2, d.z);
          o.obj.scale.set(1, 1, 1);
          if (st.warn > 0) o.obj.material.color.copy(o.baseColor).lerp(o.warnColor, 0.5 + 0.5 * Math.sin(time * 26));
          else o.obj.material.color.copy(o.baseColor);
        } else if (st.sinceOff >= 0 && st.sinceOff < 0.45) {
          o.obj.visible = true;
          o.obj.position.set(d.x, d.y - h / 2 - 14 * st.sinceOff * st.sinceOff, d.z);
          o.obj.material.color.copy(o.baseColor);
        } else {
          o.obj.visible = false;
        }
      } else if (o.kind === 'hammer') {
        o.obj.rotation.y = -st.a;
      } else if (o.kind === 'pendulum') {
        if (d.axis === 'x') { o.obj.rotation.z = st.a; o.obj.rotation.x = 0; }
        else { o.obj.rotation.x = -st.a; o.obj.rotation.z = 0; }
      } else if (o.kind === 'arm') {
        o.obj.rotation.y = -st.a;
      } else if (o.kind === 'ball') {
        o.obj.position.set(st.x, st.y, st.z);
        const dir = d.dz !== 0 ? Math.sign(d.dz) : 1;
        o.obj.rotation.x = -dir * ((st.u * d.len) / (d.r || 1.35));
      } else if (o.kind === 'faller') {
        o.obj.position.set(d.x + (st.active ? 0 : Math.sin(time * 3 + o.idx) * 0.12), st.y, d.z);
        o.obj.rotation.y = st.active ? 0 : Math.sin(time * 2 + o.idx) * 0.2;
      }
    }

    // power-up pads
    if (view.pads) {
      for (let i = 0; i < this.pads.length; i++) {
        const pad = this.pads[i];
        const item = view.pads[i];
        pad.item.visible = !!item;
        if (item) {
          pad.item.material.color.setHex(POWER_HEX[item] || 0xffd23f);
          pad.item.rotation.y = time * 2.2;
          pad.item.position.y = 1.0 + Math.sin(time * 3 + i) * 0.12;
          pad.ring.material.emissive.setHex(POWER_HEX[item] || 0x8866ff);
        } else {
          pad.ring.material.emissive.setHex(0x553399);
        }
      }
    }

    // bananas
    const bans = view.bananas || [];
    while (this.bananas.length < bans.length) {
      const g = new THREE.Group();
      const peelMat = makeMat(0xffe066, { rough: 0.5 });
      for (let k = 0; k < 3; k++) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.08), peelMat);
        const a = (k / 3) * Math.PI * 2;
        p.position.set(Math.cos(a) * 0.16, 0.14, Math.sin(a) * 0.16);
        p.rotation.set(Math.cos(a) * 0.7, -a, Math.sin(a) * 0.7);
        g.add(p);
      }
      this.world.add(g);
      this.bananas.push(g);
    }
    while (this.bananas.length > bans.length) {
      const g = this.bananas.pop();
      this.world.remove(g);
      disposeTree(g);
    }
    for (let i = 0; i < bans.length; i++) this.bananas[i].position.set(bans[i][0], bans[i][1] + 0.05, bans[i][2]);

    if (this.bonus) {
      this.bonus.rotation.y = time * 1.6;
      this.bonus.position.y += Math.sin(time * 2.5) * 0.0015;
    }

    // checkpoints lighting up when reached: derived from view.cp (local player's progress array) if present
    if (view.ckDone) {
      for (let i = 0; i < this.checkFlags.length; i++) {
        const c = this.checkFlags[i];
        c.flagMat.color.setHex(i < view.ckDone ? 0x38d06a : 0x9aa0b8);
      }
    }

    // players
    const now = performance.now();
    for (const pv of view.players) {
      const p = this.players.get(pv.id);
      if (!p) continue;
      p.flags = pv.flags; p.power = pv.power;
      const g = p.char.group;
      const alive = (pv.flags & 1) !== 0;
      g.visible = alive;
      if (!alive) { p.prevPos.delete(pv.id); continue; }
      const prev = this.prevPos.get(pv.id);
      let sp = 0;
      if (prev && dt > 0) sp = Math.hypot(pv.x - prev.x, pv.z - prev.z) / dt;
      this.prevPos.set(pv.id, { x: pv.x, z: pv.z });
      let y = pv.y;
      let bob = 0;
      let tiltX = 0, tiltZ = 0;
      let yaw = pv.yaw;
      const dive = (pv.flags & 128) !== 0;
      const prone = (pv.flags & 256) !== 0;
      const stun = (pv.flags & 4) !== 0;
      const slip = (pv.flags & 8) !== 0;
      const grabbed = (pv.flags & 32) !== 0;
      const finished = (pv.flags & 2) !== 0;
      if (dive || prone) tiltX = 1.25;
      else if (sp > 1.2) tiltX = Math.min(0.18, sp * 0.02);
      if (sp > 1 && !dive && !prone && !grabbed) bob = Math.abs(Math.sin(time * 13 + p.phase)) * 0.09;
      if (stun) { yaw = pv.yaw + time * 16; bob = 0.05; }
      if (slip) tiltZ = Math.sin(time * 17) * 0.35;
      if (grabbed) { tiltZ = Math.sin(time * 18) * 0.3; y += 0.15; }
      if (finished) { bob = Math.abs(Math.sin(time * 6 + p.phase)) * 0.35; yaw += Math.sin(time * 4) * 0.4; }
      g.position.set(pv.x, y + bob, pv.z);
      g.rotation.set(tiltX, yaw, tiltZ);
      p.char.bubble.visible = (pv.flags & 16) !== 0;
      if (p.char.bubble.visible) {
        p.char.bubble.rotation.y = time * 1.5;
        const s = 1 + Math.sin(time * 5) * 0.04;
        p.char.bubble.scale.set(s, s, s);
        if (p.char.bubble.material.uniforms) p.char.bubble.material.uniforms.uTime.value = time;
      }
      // blink while invulnerable after a respawn
      if ((pv.flags & 512) !== 0 && g.visible) g.visible = Math.floor(time * 16) % 2 === 0;
      // emote sprite
      if (p.emote.sprite) {
        const left = p.emote.until - now;
        if (left <= 0) { g.remove(p.emote.sprite); p.emote.sprite.material.dispose(); p.emote.sprite = null; p.emote.text = ''; }
        else {
          const k = 1 - left / 1400;
          p.emote.sprite.position.y = 2.55 + k * 0.7;
          const sc = left > 1200 ? (1400 - left) / 200 : 1;
          p.emote.sprite.scale.set(1.5 * sc, 0.75 * sc, 1);
          p.emote.sprite.material.opacity = Math.min(1, left / 300);
        }
      }
      p.x = pv.x; p.y = pv.y; p.z = pv.z; p.yaw = pv.yaw;
    }

    // camera
    const ct = view.camTarget || { x: view.players[0] ? view.players[0].x : 0, y: 1, z: view.players[0] ? view.players[0].z : 0 };
    if (!this.camInit) { this.camTarget.set(ct.x, ct.y + 0.9, ct.z); this.camInit = true; }
    const k = 1 - Math.exp(-7 * dt);
    this.camTarget.x += (ct.x - this.camTarget.x) * k;
    this.camTarget.y += (ct.y + 0.9 - this.camTarget.y) * k;
    this.camTarget.z += (ct.z - this.camTarget.z) * k;

    const yaw = map.cam.yaw + (view.camOff || 0);
    const portrait = this.camera.aspect < 0.85;
    let pitch = map.cam.pitch + (view.camPitchOff || 0) + (portrait ? 0.08 : 0);
    pitch = Math.max(0.2, Math.min(1.05, pitch));
    const dist = map.cam.dist * (portrait ? 1.3 : 1);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const camX = this.camTarget.x - fx * dist * Math.cos(pitch);
    const camY = this.camTarget.y + dist * Math.sin(pitch);
    const camZ = this.camTarget.z - fz * dist * Math.cos(pitch);
    this.camera.position.set(camX, camY, camZ);
    this.camLook.set(this.camTarget.x + fx * 1.8, this.camTarget.y + 0.2, this.camTarget.z + fz * 1.8);
    this.camera.lookAt(this.camLook);
    if (this.sky) this.sky.position.copy(this.camera.position);

    // sun follows the camera target so shadows stay sharp
    this.sun.position.set(this.camTarget.x + 12, this.camTarget.y + 24, this.camTarget.z + 8);
    this.sun.target.position.set(this.camTarget.x, this.camTarget.y - 1, this.camTarget.z);
    this.sun.target.updateMatrixWorld();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

// ------------------------------------------------------------ lobby preview
export class LobbyPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8877cc, 1.3));
    const dir = new THREE.DirectionalLight(0xffffff, 1.4);
    dir.position.set(4, 8, 6);
    this.scene.add(dir);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.7, 0.5, 36), makeMat(0xffd23f, { rough: 0.8 }));
    stage.position.y = -0.25;
    this.scene.add(stage);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.12, 8, 40), makeMat(0xff5a9a, { rough: 0.6 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.05;
    this.scene.add(rim);
    this.chars = [];
    this.lastKey = '';
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setPlayers(list, myId) {
    const key = list.map((p) => p.id + p.color + p.accessory).join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (const c of this.chars) { this.group.remove(c.char.group); disposeTree(c.char.group); }
    this.chars = [];
    const n = list.length;
    const cols = Math.min(4, Math.max(1, n));
    const rows = Math.ceil(n / cols);
    list.forEach((p, i) => {
      const char = buildCharacter(p.color, p.accessory, p.id === myId ? p.name + ' (you)' : p.name);
      const col = i % cols, row = Math.floor(i / cols);
      const x = (col - (cols - 1) / 2) * 1.45;
      const z = (row - (rows - 1) / 2) * 1.6;
      char.group.position.set(x, 0, z);
      char.group.scale.setScalar(0.82);
      char.group.rotation.y = 0.25 * (x < 0 ? -1 : 1);
      this.group.add(char.group);
      this.chars.push({ char, baseX: x, baseZ: z, phase: i * 1.3, p });
    });
    this.resize();
  }

  update(time) {
    if (!this.chars.length) return;
    for (const c of this.chars) {
      c.char.group.position.y = Math.abs(Math.sin(time * 3 + c.phase)) * 0.22;
      c.char.group.rotation.y = Math.sin(time * 1.2 + c.phase) * 0.5;
      c.char.group.rotation.z = Math.sin(time * 3 + c.phase) * 0.06;
    }
    this.group.rotation.y = time * 0.22;
    const r = 8.2;
    this.camera.position.set(Math.sin(0.35) * r * 0.4, 3.4, r);
    this.camera.lookAt(0, 1.0, 0);
    this.renderer.render(this.scene, this.camera);
  }
}
