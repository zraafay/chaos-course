// All sound is synthesized locally with the Web Audio API: no audio files needed.
export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.vol = { music: 0.5, sfx: 0.7 };
    this.mute = false;
    this.music = { timer: null, mode: null, step: 0, nextTime: 0 };
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.connect(this.master);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.master);
      this.apply();
    } catch (e) { this.ctx = null; }
  }

  setVolumes(musicVol, sfxVol, mute) {
    this.vol.music = musicVol; this.vol.sfx = sfxVol; this.mute = !!mute;
    this.apply();
  }

  apply() {
    if (!this.ctx) return;
    this.master.gain.value = this.mute ? 0 : 1;
    this.musicGain.gain.value = this.vol.music * 0.32;
    this.sfxGain.gain.value = this.vol.sfx * 0.6;
  }

  // ------------------------------------------------------------ primitives
  tone({ freq = 440, to = null, dur = 0.15, type = 'sine', vol = 1, delay = 0, dest = null }) {
    if (!this.ctx || this.mute) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to != null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(dest || this.sfxGain);
    osc.start(t); osc.stop(t + dur + 0.03);
  }

  noise({ dur = 0.15, vol = 0.6, hp = 300, delay = 0 }) {
    if (!this.ctx || this.mute) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = hp;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.sfxGain);
    src.start(t);
  }

  // ------------------------------------------------------------ effects
  play(name) {
    if (!this.ctx || this.mute) return;
    const T = (o) => this.tone(o);
    switch (name) {
      case 'click': T({ freq: 660, to: 880, dur: 0.06, type: 'triangle', vol: 0.5 }); break;
      case 'jump': T({ freq: 320, to: 720, dur: 0.16, type: 'square', vol: 0.35 }); break;
      case 'land': T({ freq: 140, to: 70, dur: 0.12, type: 'sine', vol: 0.9 }); this.noise({ dur: 0.08, vol: 0.25, hp: 200 }); break;
      case 'dive': T({ freq: 520, to: 180, dur: 0.2, type: 'sawtooth', vol: 0.3 }); break;
      case 'hit': T({ freq: 260, to: 90, dur: 0.2, type: 'square', vol: 0.5 }); this.noise({ dur: 0.14, vol: 0.5, hp: 400 }); break;
      case 'punch': T({ freq: 180, to: 60, dur: 0.16, type: 'square', vol: 0.7 }); this.noise({ dur: 0.12, vol: 0.6, hp: 300 }); break;
      case 'fall': T({ freq: 700, to: 110, dur: 0.5, type: 'triangle', vol: 0.5 }); break;
      case 'respawn': T({ freq: 300, to: 900, dur: 0.25, type: 'sine', vol: 0.4 }); break;
      case 'powerup': T({ freq: 520, dur: 0.09, type: 'triangle', vol: 0.5 }); T({ freq: 780, dur: 0.09, type: 'triangle', vol: 0.5, delay: 0.07 }); T({ freq: 1040, dur: 0.16, type: 'triangle', vol: 0.55, delay: 0.14 }); break;
      case 'boost': T({ freq: 400, to: 1200, dur: 0.3, type: 'sawtooth', vol: 0.3 }); break;
      case 'shield': T({ freq: 880, to: 1320, dur: 0.3, type: 'sine', vol: 0.45 }); break;
      case 'shieldbreak': T({ freq: 900, to: 200, dur: 0.25, type: 'square', vol: 0.35 }); this.noise({ dur: 0.18, vol: 0.4, hp: 900 }); break;
      case 'banana': T({ freq: 300, to: 500, dur: 0.12, type: 'triangle', vol: 0.5 }); break;
      case 'slip': T({ freq: 900, to: 250, dur: 0.45, type: 'sine', vol: 0.45 }); break;
      case 'grab': T({ freq: 240, to: 340, dur: 0.1, type: 'square', vol: 0.35 }); break;
      case 'throw': T({ freq: 500, to: 160, dur: 0.22, type: 'triangle', vol: 0.5 }); break;
      case 'checkpoint': T({ freq: 660, dur: 0.1, type: 'triangle', vol: 0.45 }); T({ freq: 990, dur: 0.16, type: 'triangle', vol: 0.45, delay: 0.08 }); break;
      case 'bonus': T({ freq: 660, dur: 0.08, type: 'triangle', vol: 0.5 }); T({ freq: 880, dur: 0.08, type: 'triangle', vol: 0.5, delay: 0.07 }); T({ freq: 1320, dur: 0.08, type: 'triangle', vol: 0.5, delay: 0.14 }); T({ freq: 1760, dur: 0.22, type: 'triangle', vol: 0.5, delay: 0.21 }); break;
      case 'emote': T({ freq: 500, to: 700, dur: 0.1, type: 'sine', vol: 0.3 }); break;
      case 'count': T({ freq: 660, dur: 0.14, type: 'square', vol: 0.35 }); break;
      case 'go': T({ freq: 990, dur: 0.45, type: 'square', vol: 0.4 }); T({ freq: 1320, dur: 0.45, type: 'triangle', vol: 0.3 }); break;
      case 'finish': T({ freq: 523, dur: 0.12, type: 'triangle', vol: 0.5 }); T({ freq: 659, dur: 0.12, type: 'triangle', vol: 0.5, delay: 0.1 }); T({ freq: 784, dur: 0.2, type: 'triangle', vol: 0.55, delay: 0.2 }); break;
      case 'victory': {
        const notes = [523, 659, 784, 1047, 1319, 1568];
        notes.forEach((f, i) => T({ freq: f, dur: 0.24, type: 'triangle', vol: 0.55, delay: i * 0.13 }));
        T({ freq: 1047, dur: 0.7, type: 'triangle', vol: 0.45, delay: 0.85 });
        T({ freq: 1319, dur: 0.7, type: 'triangle', vol: 0.4, delay: 0.85 });
        this.noise({ dur: 0.4, vol: 0.2, hp: 4000, delay: 0.85 });
        break;
      }
      case 'lose': T({ freq: 400, dur: 0.2, type: 'triangle', vol: 0.45 }); T({ freq: 320, dur: 0.2, type: 'triangle', vol: 0.45, delay: 0.18 }); T({ freq: 240, dur: 0.45, type: 'triangle', vol: 0.45, delay: 0.36 }); break;
      case 'roundend': T({ freq: 392, dur: 0.15, type: 'triangle', vol: 0.4 }); T({ freq: 523, dur: 0.15, type: 'triangle', vol: 0.4, delay: 0.12 }); T({ freq: 659, dur: 0.3, type: 'triangle', vol: 0.45, delay: 0.24 }); break;
      default: break;
    }
  }

  // ------------------------------------------------------------ music
  // A tiny step sequencer with a bass line and a bouncy arpeggio.
  startMusic(mode) {
    if (this.music.mode === mode && this.music.timer) return;
    this.stopMusic();
    this.music.mode = mode;
    if (!this.ctx) return;
    const bpm = mode === 'game' ? 132 : 100;
    const stepDur = 60 / bpm / 2; // eighth notes
    this.music.step = 0;
    this.music.nextTime = this.ctx.currentTime + 0.08;
    const bassGame = [130.81, 130.81, 174.61, 174.61, 196, 196, 164.81, 164.81];
    const bassLobby = [130.81, 130.81, 146.83, 146.83, 174.61, 174.61, 164.81, 164.81];
    const arpGame = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880, 698.46, 493.88, 587.33, 739.99, 587.33, 523.25, 659.25, 783.99, 1046.5];
    const arpLobby = [392, 493.88, 587.33, 493.88, 440, 523.25, 659.25, 523.25, 392, 493.88, 587.33, 739.99, 659.25, 587.33, 523.25, 440];
    const bass = mode === 'game' ? bassGame : bassLobby;
    const arp = mode === 'game' ? arpGame : arpLobby;
    const schedule = () => {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      if (this.music.nextTime < now) this.music.nextTime = now + 0.05;
      while (this.music.nextTime < now + 0.35) {
        const s = this.music.step;
        const t = this.music.nextTime;
        const delay = Math.max(0, t - now);
        // bass on every quarter (every 2 steps)
        if (s % 2 === 0) {
          this.tone({ freq: bass[(s >> 1) % bass.length], dur: stepDur * 1.7, type: 'triangle', vol: 0.55, delay, dest: this.musicGain });
        }
        // arpeggio every step, quieter
        this.tone({ freq: arp[s % arp.length], dur: stepDur * 0.9, type: 'square', vol: 0.16, delay, dest: this.musicGain });
        // little hat on off beats in game mode
        if (mode === 'game' && s % 2 === 1) this.tone({ freq: 2400, to: 1600, dur: 0.04, type: 'square', vol: 0.07, delay, dest: this.musicGain });
        this.music.step++;
        this.music.nextTime += stepDur;
      }
    };
    this.music.timer = setInterval(schedule, 120);
    schedule();
  }

  stopMusic() {
    if (this.music.timer) { clearInterval(this.music.timer); this.music.timer = null; }
    this.music.mode = null;
  }
}
