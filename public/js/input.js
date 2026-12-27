// Keyboard, mouse camera orbit, and touch controls (floating joystick + buttons).
import { C } from '/shared/constants.js';

export class Input {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.camYaw = Math.PI;
    this.camOffset = 0;      // user camera offset (mouse / drag)
    this.camPitchOffset = 0;
    this.camSens = 1;
    this.ctrlScale = 1;
    this.keys = new Set();
    this.jumpEdge = false; this.diveEdge = false; this.grabEdge = false; this.useEdge = false; this.emoteEdge = false;
    this.touchMove = { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.stickEl = null;
    this.enabled = false;
    this.touchVisible = false;
    this.layout = 'right';
    this.onPause = opts.onPause || null;
    this.onGesture = opts.onGesture || null;
    this.buttons = new Map();
    this._bound = [];
    this._attach();
  }

  _on(target, type, fn, opt) {
    target.addEventListener(type, fn, opt);
    this._bound.push([target, type, fn, opt]);
  }

  destroy() {
    for (const [t, ty, fn, opt] of this._bound) t.removeEventListener(ty, fn, opt);
    this._bound = [];
  }

  _attach() {
    const canvas = this.canvas;
    // ------------------------------------------------ keyboard
    this._on(window, 'keydown', (e) => {
      if (this._typing(e)) return;
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (this.enabled && this.onPause) { this.onPause(); e.preventDefault(); }
        return;
      }
      if (!this.enabled) return;
      if (this.onGesture) this.onGesture();
      const k = e.code;
      if (k === 'Space' || k === 'ShiftLeft' || k === 'ShiftRight' || k === 'KeyE' || k === 'KeyF' || k === 'KeyQ' || k.startsWith('Arrow')) e.preventDefault();
      if (!this.keys.has(k)) {
        if (k === 'Space') this.jumpEdge = true;
        else if (k === 'ShiftLeft' || k === 'ShiftRight') this.diveEdge = true;
        else if (k === 'KeyE') this.grabEdge = true;
        else if (k === 'KeyF') this.useEdge = true;
        else if (k === 'KeyQ') this.emoteEdge = true;
      }
      this.keys.add(k);
    });
    this._on(window, 'keyup', (e) => { this.keys.delete(e.code); });
    this._on(window, 'blur', () => { this.keys.clear(); this.touchMove.active = false; });

    // ------------------------------------------------ mouse drag camera
    let dragging = false, lastX = 0, lastY = 0;
    this._on(canvas, 'pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      dragging = true; lastX = e.clientX; lastY = e.clientY;
      if (this.onGesture) this.onGesture();
    });
    this._on(window, 'pointermove', (e) => {
      if (!dragging || e.pointerType === 'touch') return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      this.camOffset -= dx * 0.005 * this.camSens;
      this.camPitchOffset = Math.max(-0.25, Math.min(0.35, this.camPitchOffset + dy * 0.003 * this.camSens));
    });
    this._on(window, 'pointerup', () => { dragging = false; });
    this._on(window, 'pointercancel', () => { dragging = false; });

    // ------------------------------------------------ touch joystick (whole screen zone)
    const zone = document.getElementById('scr-game');
    this.stickEl = document.getElementById('touch-stick');
    const leftHanded = () => this.layout === 'left';
    this._on(zone, 'pointerdown', (e) => {
      if (e.pointerType !== 'touch' || !this.enabled || !this.touchVisible) return;
      if (e.target && e.target.closest && e.target.closest('.tbtn, .btn-pause, .overlay, .panel')) return;
      const w = window.innerWidth;
      const isStickSide = leftHanded() ? e.clientX > w * 0.42 : e.clientX < w * 0.58;
      if (!isStickSide) return;
      if (this.touchMove.active) return;
      if (this.onGesture) this.onGesture();
      this.touchMove.active = true; this.touchMove.id = e.pointerId;
      this.touchMove.ox = e.clientX; this.touchMove.oy = e.clientY;
      this.touchMove.x = 0; this.touchMove.y = 0;
      if (this.stickEl) {
        this.stickEl.style.display = 'block';
        this.stickEl.style.left = e.clientX + 'px';
        this.stickEl.style.top = e.clientY + 'px';
      }
      try { zone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    this._on(zone, 'pointermove', (e) => {
      if (!this.touchMove.active || e.pointerId !== this.touchMove.id) return;
      let dx = e.clientX - this.touchMove.ox, dy = e.clientY - this.touchMove.oy;
      const max = 48;
      const len = Math.hypot(dx, dy);
      if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
      this.touchMove.x = dx / max; this.touchMove.y = dy / max;
      if (this.stickEl) {
        this.stickEl.style.left = (this.touchMove.ox + dx) + 'px';
        this.stickEl.style.top = (this.touchMove.oy + dy) + 'px';
      }
    });
    const endStick = (e) => {
      if (!this.touchMove.active || e.pointerId !== this.touchMove.id) return;
      this.touchMove.active = false; this.touchMove.id = null;
      this.touchMove.x = 0; this.touchMove.y = 0;
      if (this.stickEl) this.stickEl.style.display = 'none';
    };
    this._on(zone, 'pointerup', endStick);
    this._on(zone, 'pointercancel', endStick);

    // ------------------------------------------------ touch buttons
    document.querySelectorAll('.tbtn').forEach((btn) => {
      const act = btn.dataset.act;
      const down = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (!this.enabled) return;
        if (this.onGesture) this.onGesture();
        btn.classList.add('on');
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        this.press(act);
      };
      const up = () => btn.classList.remove('on');
      this._on(btn, 'pointerdown', down);
      this._on(btn, 'pointerup', up);
      this._on(btn, 'pointercancel', up);
      this._on(btn, 'contextmenu', (e) => e.preventDefault());
    });
  }

  _typing(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  }

  press(act) {
    if (act === 'jump') this.jumpEdge = true;
    else if (act === 'dive') this.diveEdge = true;
    else if (act === 'grab') this.grabEdge = true;
    else if (act === 'use') this.useEdge = true;
    else if (act === 'emote') this.emoteEdge = true;
  }

  setCamera(yaw, pitchOffsetAllowed = true) {
    this.camYaw = yaw;
    if (!pitchOffsetAllowed) this.camPitchOffset = 0;
  }
  setSensitivity(camSens, ctrlSens) { this.camSens = camSens; this.ctrlScale = ctrlSens; }
  setTouchVisible(show, layout) {
    this.touchVisible = show;
    this.layout = layout || 'right';
    const ui = document.getElementById('touch-ui');
    if (ui) {
      ui.classList.toggle('hidden', !show);
      ui.classList.toggle('lefty', this.layout === 'left');
    }
  }
  setEnabled(on) {
    this.enabled = on;
    if (!on) { this.reset(); }
  }
  reset() {
    this.keys.clear();
    this.jumpEdge = this.diveEdge = this.grabEdge = this.useEdge = this.emoteEdge = false;
    this.touchMove.active = false; this.touchMove.id = null; this.touchMove.x = 0; this.touchMove.y = 0;
    if (this.stickEl) this.stickEl.style.display = 'none';
    document.querySelectorAll('.tbtn.on').forEach((b) => b.classList.remove('on'));
  }
  resetCamera() { this.camOffset = 0; this.camPitchOffset = 0; }

  // Returns the world-space move wish and pending edge flags.
  take() {
    // local axes: forward = up / W, strafe = right / D
    let fwd = 0, strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
    if (this.touchMove.active) {
      strafe += this.touchMove.x * 1.15;
      fwd += -this.touchMove.y * 1.15;
    }
    const l = Math.hypot(fwd, strafe);
    if (l > 1) { fwd /= l; strafe /= l; }
    fwd *= this.ctrlScale; strafe *= this.ctrlScale;
    const yaw = this.camYaw + this.camOffset;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = -fz, rz = fx;
    const mx = fx * fwd + rx * strafe;
    const mz = fz * fwd + rz * strafe;
    let f = 0;
    if (this.jumpEdge) f |= C.F_JUMP;
    if (this.diveEdge) f |= C.F_DIVE;
    if (this.grabEdge) f |= C.F_GRAB;
    if (this.useEdge) f |= C.F_USE;
    if (this.emoteEdge) f |= C.F_EMOTE;
    this.jumpEdge = this.diveEdge = this.grabEdge = this.useEdge = this.emoteEdge = false;
    return { mx, mz, f };
  }
}
