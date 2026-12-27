// CHAOS COURSE client: screens, lobby, networking glue, prediction and HUD.
import { C } from '/shared/constants.js';
import { buildWorld } from '/shared/obstacles.js';
import { createBody, stepBody } from '/shared/physics.js';
import { Net } from './net.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { GameScene, LobbyPreview } from './scene.js';

const $ = (id) => document.getElementById(id);
const FLAG = { ALIVE: 1, FINISHED: 2, STUN: 4, SLIP: 8, SHIELD: 16, GRABBED: 32, HOLDING: 64, DIVE: 128, PRONE: 256, INVULN: 512, SPEED: 1024, CONNECTED: 2048 };
const ACC_NAMES = { none: 'None', hat: 'Hat', crown: 'Crown', antenna: 'Antenna', horns: 'Horns', ears: 'Ears', halo: 'Halo', shades: 'Shades' };
const INTERP_DELAY = 0.105;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}
function loadJSON(key, def) {
  try { const raw = localStorage.getItem(key); if (raw) return Object.assign({}, def, JSON.parse(raw)); } catch (e) { /* ignore */ }
  return Object.assign({}, def);
}
function saveJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ } }

// ------------------------------------------------------------------ state
const DEF_SETTINGS = { music: 50, sfx: 70, mute: false, quality: 'medium', camSens: 50, ctrlSens: 100, touch: 'auto', layout: 'right' };
const settings = loadJSON('cc_settings', DEF_SETTINGS);
const profile = loadJSON('cc_profile', { name: '', color: C.COLORS[1], accessory: 'none' });
const lastJoin = loadJSON('cc_lastjoin', { ip: '', port: '' });

const state = {
  screen: 'menu', net: null, you: null, lobby: null, token: null, wsUrl: '',
  round: null, myRound: { ckDone: 0, place: 0 }, totals: {}, meta: new Map(),
  finishOrder: new Map(), snaps: [], snap: null, clockOffset: 0, clockInit: false,
  pred: null, corr: { x: 0, y: 0, z: 0 }, pendingInput: { mx: 0, mz: 0, f: 0 },
  scene: null, preview: null, input: null, sound: new Sound(),
  roundEndInfo: null, nextRoundAt: 0, roundEndShown: false,
  results: null, paused: false, lastCount: -1, resumeData: null,
  reconnect: { active: false, attempts: 0, timer: null, url: '', failed: false },
  connectMode: null, pendingErrScreen: '', resultsRefresh: 0,
};
window.__cc = state; // tiny debug handle (also used by the automated browser check)

// ------------------------------------------------------------------ helpers
function showScreen(name) {
  state.screen = name;
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === 'scr-' + name));
  updateTouchVisibility();
  if (name === 'lobby') { refreshLobbyPreview(); }
  if (name === 'host') refreshHostInfo();
  if (name === 'settings') syncSettingsUI();
}
function toast(text, kind = '') {
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
  while (box.children.length > 4) box.firstChild.remove();
}
function setErr(id, text) { const el = $(id); if (el) el.textContent = text || ''; }
function goMenu() {
  state.roundEndShown = false;
  state.round = null;
  state.results = null;
  if (state.scene) { state.scene.clearRound(); }
  $('hud').classList.add('hidden');
  $('round-results').classList.add('hidden');
  $('pause-menu').classList.add('hidden');
  $('hud-intro').classList.add('hidden');
  state.input.setEnabled(false);
  state.paused = false;
  showScreen('menu');
  state.sound.startMusic('lobby');
}
function touchWanted() {
  if (settings.touch === 'on') return true;
  if (settings.touch === 'off') return false;
  return (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
}
function updateTouchVisibility() {
  const show = state.screen === 'game' && touchWanted();
  state.input.setTouchVisible(show, settings.layout);
}
function saveSession() {
  try { if (state.token) sessionStorage.setItem('cc_session', JSON.stringify({ token: state.token, url: state.wsUrl })); } catch (e) { /* ignore */ }
}
function clearSession() { try { sessionStorage.removeItem('cc_session'); } catch (e) { /* ignore */ } }

// ------------------------------------------------------------------ pickers
function renderPicker(container, color, accessory, onChange) {
  container.innerHTML = '';
  for (const c of C.COLORS) {
    const b = document.createElement('button');
    b.className = 'swatch' + (c === color ? ' sel' : '');
    b.style.background = c;
    b.title = c;
    b.addEventListener('click', () => { state.sound.unlock(); state.sound.play('click'); onChange({ color: c, accessory }); });
    container.appendChild(b);
  }
  for (const a of C.ACCESSORIES) {
    const b = document.createElement('button');
    b.className = 'acc-btn' + (a === accessory ? ' sel' : '');
    b.textContent = ACC_NAMES[a] || a;
    b.addEventListener('click', () => { state.sound.unlock(); state.sound.play('click'); onChange({ color, accessory: a }); });
    container.appendChild(b);
  }
}

// ------------------------------------------------------------------ audio + settings
function applySettings() {
  state.sound.setVolumes(settings.music / 100, settings.sfx / 100, settings.mute);
  state.input.setSensitivity(0.5 + settings.camSens / 100 * 1.5, 0.5 + (settings.ctrlSens - 50) / 100);
  if (state.scene && state.scene.quality !== settings.quality) state.scene.setQuality(settings.quality);
  updateTouchVisibility();
}
function syncSettingsUI() {
  $('set-music').value = settings.music; $('set-music-val').textContent = settings.music + '%';
  $('set-sfx').value = settings.sfx; $('set-sfx-val').textContent = settings.sfx + '%';
  $('set-mute').checked = settings.mute;
  $('set-quality').value = settings.quality;
  $('set-cam').value = settings.camSens; $('set-cam-val').textContent = settings.camSens + '%';
  $('set-ctrl').value = settings.ctrlSens; $('set-ctrl-val').textContent = settings.ctrlSens + '%';
  $('set-touch').value = settings.touch;
  $('set-layout').value = settings.layout;
  $('pause-music').value = settings.music;
  $('pause-sfx').value = settings.sfx;
}
function bindSettings() {
  const upd = (key, val) => { settings[key] = val; saveJSON('cc_settings', settings); applySettings(); syncSettingsUI(); };
  $('set-music').addEventListener('input', (e) => upd('music', Number(e.target.value)));
  $('set-sfx').addEventListener('input', (e) => upd('sfx', Number(e.target.value)));
  $('set-mute').addEventListener('change', (e) => upd('mute', e.target.checked));
  $('set-quality').addEventListener('change', (e) => upd('quality', e.target.value));
  $('set-cam').addEventListener('input', (e) => upd('camSens', Number(e.target.value)));
  $('set-ctrl').addEventListener('input', (e) => upd('ctrlSens', Number(e.target.value)));
  $('set-touch').addEventListener('change', (e) => upd('touch', e.target.value));
  $('set-layout').addEventListener('change', (e) => upd('layout', e.target.value));
  $('pause-music').addEventListener('input', (e) => upd('music', Number(e.target.value)));
  $('pause-sfx').addEventListener('input', (e) => upd('sfx', Number(e.target.value)));
}

// ------------------------------------------------------------------ host info
async function refreshHostInfo() {
  const st = $('host-status'), box = $('host-addresses');
  st.className = 'host-status'; st.textContent = 'Checking this PC…';
  box.innerHTML = '';
  try {
    const res = await fetch('/api/info', { cache: 'no-store' });
    const info = await res.json();
    const addrs = info.addresses || [];
    if (addrs.length === 0) {
      st.className = 'host-status bad';
      st.textContent = 'No Wi-Fi / LAN address found. Connect this PC to Wi-Fi or a hotspot, then come back.';
    } else {
      st.className = 'host-status ok';
      st.textContent = 'Ready to host on this PC (port ' + info.port + '). Friends on the same Wi-Fi use the address below.';
    }
    addrs.forEach((a, i) => {
      const row = document.createElement('div');
      row.className = 'addr-row' + (i === 0 ? ' preferred' : '');
      row.innerHTML = `<div class="addr-main"><div class="addr-url">${esc(a.url)}</div><div class="addr-iface">${esc(a.iface)}${i === 0 ? ' · share this one' : ''}</div></div>`;
      const b = document.createElement('button');
      b.className = 'btn btn-yellow copy-btn';
      b.textContent = 'Copy';
      b.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(a.url); toast('Address copied: ' + a.url, 'good'); }
        catch (e) { toast('Copy failed. Select the address by hand: ' + a.url, 'warn'); }
      });
      row.appendChild(b);
      box.appendChild(row);
    });
    const local = document.createElement('div');
    local.className = 'hint';
    local.textContent = 'On this PC you can also use http://localhost:' + info.port + '/';
    box.appendChild(local);
  } catch (e) {
    st.className = 'host-status bad';
    st.textContent = 'Could not read host info from the server. Is StartGame.bat still running?';
  }
}

// ------------------------------------------------------------------ connect flow
function wsUrlForHost() {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  return proto + location.host + '/ws';
}
function attachNetHandlers(net) {
  net.handlers.onMessage = onMessage;
  net.handlers.onClose = (ev, unexpected) => {
    if (net !== state.net) return;
    if (state.reconnect.active) return; // reconnect loop handles its own connections
    if (unexpected && (state.screen === 'lobby' || state.screen === 'game' || state.screen === 'results')) startReconnect();
  };
}
async function doHost() {
  const name = $('host-name').value.trim();
  setErr('host-error', '');
  if (!name) { setErr('host-error', 'Enter your name first.'); return; }
  profile.name = name; saveJSON('cc_profile', profile);
  state.sound.unlock();
  const btn = $('btn-create-lobby');
  btn.disabled = true;
  try {
    const net = new Net({});
    attachNetHandlers(net);
    await net.connect(wsUrlForHost());
    state.net = net;
    state.wsUrl = wsUrlForHost();
    state.connectMode = 'host';
    net.send({ type: 'host', name, color: profile.color, accessory: profile.accessory });
  } catch (e) {
    btn.disabled = false;
    setErr('host-error', 'Could not reach the local server. Start StartGame.bat and open the address it shows.');
  }
}
async function doJoin() {
  const name = $('join-name').value.trim();
  let ip = $('join-ip').value.trim();
  let port = $('join-port').value.trim();
  setErr('join-error', ''); $('join-status').textContent = '';
  if (!name) { setErr('join-error', 'Enter your name first.'); return; }
  if (!ip) ip = location.hostname;
  if (!port) port = location.port || '3000';
  if (!/^[a-zA-Z0-9.\-:]+$/.test(ip) || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    setErr('join-error', 'Enter a valid host address like 192.168.1.105 and port 3000.');
    return;
  }
  profile.name = name; saveJSON('cc_profile', profile);
  lastJoin.ip = ip; lastJoin.port = port; saveJSON('cc_lastjoin', lastJoin);
  state.sound.unlock();
  const url = 'ws://' + ip + ':' + port + '/ws';
  const btn = $('btn-connect');
  btn.disabled = true;
  $('join-status').textContent = 'Connecting to ' + ip + ':' + port + ' …';
  try {
    const net = new Net({});
    attachNetHandlers(net);
    await net.connect(url);
    state.net = net;
    state.wsUrl = url;
    state.connectMode = 'join';
    $('join-status').textContent = 'Connected. Joining the lobby…';
    net.send({ type: 'join', name, color: profile.color, accessory: profile.accessory });
  } catch (e) {
    $('join-status').textContent = '';
    setErr('join-error', 'Could not connect to ' + ip + ':' + port + '. Check that you are on the same Wi-Fi, the address is right, and the host allowed the firewall.');
  } finally {
    btn.disabled = false;
  }
}

// ------------------------------------------------------------------ reconnect
function showReconnect(title, text) {
  $('rc-title').textContent = title;
  $('rc-text').textContent = text;
  $('reconnect').classList.remove('hidden');
  state.input.setEnabled(false);
}
function hideReconnect() { $('reconnect').classList.add('hidden'); }
function startReconnect() {
  if (state.reconnect.active) { return; }
  const rc = state.reconnect;
  rc.active = true; rc.attempts = 0; rc.failed = false; rc.url = state.wsUrl;
  showReconnect('Connection lost', 'Trying to reconnect to the host… The game continues without you until you are back.');
  if (state.screen === 'game') state.input.setEnabled(false);
  clearTimeout(rc.timer);
  rc.timer = setTimeout(tryReconnect, 400);
}
async function tryReconnect() {
  const rc = state.reconnect;
  if (!rc.active) return;
  rc.attempts++;
  if (rc.attempts > 1 && !rc.failed) {
    $('rc-text').textContent = 'Still trying to reach the host… (attempt ' + rc.attempts + '/12)';
  }
  const net = new Net({});
  net.handlers.onMessage = onMessage;
  net.handlers.onClose = () => {};
  try {
    await net.connect(rc.url);
    if (!rc.active) { net.close(); return; }
    state.net = net;
    attachNetHandlers(net);
    net.send({ type: 'join', token: state.token });
    // Welcome is handled in onMessage; if the session is gone, an error arrives.
    setTimeout(() => {
      if (rc.active && !rc.failed && rc.attempts <= 12) { scheduleRetry(); }
    }, 1500);
  } catch (e) {
    if (rc.attempts >= 12) {
      rc.failed = true;
      showReconnect('Cannot reach the host', 'The host PC may have closed the game or left the Wi-Fi. Ask the host to start StartGame.bat again, then press "Retry now".');
    } else scheduleRetry();
  }
}
function scheduleRetry() {
  const rc = state.reconnect;
  if (!rc.active) return;
  clearTimeout(rc.timer);
  rc.timer = setTimeout(() => { if (rc.active && !rc.failed) tryReconnect(); }, 1400);
}
function retryNow() {
  const rc = state.reconnect;
  if (!rc.active) { rc.active = true; }
  rc.failed = false; rc.attempts = 0;
  $('rc-text').textContent = 'Trying to reconnect to the host…';
  clearTimeout(rc.timer);
  tryReconnect();
}
function endReconnect() {
  const rc = state.reconnect;
  rc.active = false; rc.failed = false;
  clearTimeout(rc.timer);
  hideReconnect();
}

// ------------------------------------------------------------------ messages
function onMessage(msg) {
  switch (msg.type) {
    case 'welcome': return onWelcome(msg);
    case 'lobby': return onLobby(msg);
    case 'round_start': return startRound(msg);
    case 's': return onSnapshot(msg);
    case 'round_end': return onRoundEnd(msg);
    case 'match_end': return onMatchEnd(msg);
    case 'notice': return toast(msg.text);
    case 'error': return onError(msg);
    default: return;
  }
}
function onError(msg) {
  if (state.reconnect.active) {
    if (msg.code === 'UNKNOWN_SESSION') {
      endReconnect();
      clearSession();
      state.net && state.net.close();
      goMenu();
      toast('Your old session has ended. Join the lobby again.', 'warn');
    }
    return;
  }
  const scr = state.screen;
  if (scr === 'join') { $('join-status').textContent = ''; setErr('join-error', msg.message || 'Connection failed'); $('btn-connect').disabled = false; }
  else if (scr === 'host') { $('btn-create-lobby').disabled = false; setErr('host-error', msg.message || 'Could not create the lobby'); }
  else if (scr === 'lobby') setErr('lobby-error', msg.message || '');
  else if (scr === 'results') setErr('res-error', msg.message || '');
  else toast(msg.message || 'Something went wrong', 'warn');
}

function onWelcome(msg) {
  state.you = msg.you;
  state.token = msg.you.token;
  state.lobby = msg.lobby;
  profile.color = msg.you.color; profile.accessory = msg.you.accessory; profile.name = msg.you.name;
  saveJSON('cc_profile', profile);
  saveSession();
  state.connectMode = null;
  if (state.reconnect.active) { endReconnect(); }
  setErr('host-error', ''); setErr('join-error', ''); setErr('lobby-error', ''); setErr('res-error', '');
  const m = msg.match;
  if (msg.results && !msg.match) {
    state.results = msg.results;
    state.round = null;
    showScreen('results');
    renderResults();
    state.sound.startMusic('lobby');
    return;
  }
  if (m && m.map) {
    if (m.active) {
      startRound({ round: m.roundNo + 1, total: m.total, mode: m.mode, map: m.map, players: m.players, settings: m.settings, totals: m.totals });
    } else if (m.between && m.lastRound) {
      startRound({ round: m.roundNo + 1, total: m.total, mode: m.mode, map: m.map, players: m.players, settings: m.settings, totals: m.totals }, { roundEnd: m.lastRound, last: m.last, gapLeftMs: 3000 });
    } else {
      startRound({ round: m.roundNo + 1, total: m.total, mode: m.mode, map: m.map, players: m.players, settings: m.settings, totals: m.totals });
    }
    return;
  }
  if (state.lobby.phase === 'lobby') {
    showScreen('lobby');
    renderLobby();
    state.sound.startMusic('lobby');
  } else if (state.lobby.phase === 'results' && state.results) {
    showScreen('results');
    renderResults();
    state.sound.startMusic('lobby');
  } else if (state.lobby.phase === 'idle') {
    goMenu();
  } else {
    showScreen('lobby');
    renderLobby();
  }
}

function onLobby(msg) {
  state.lobby = msg;
  if (msg.phase === 'results' && state.results && state.screen === 'results') {
    // host changed etc: refresh buttons
    renderResults();
  }
  if (state.screen === 'lobby') renderLobby();
}

// ------------------------------------------------------------------ lobby UI
function renderLobby() {
  const lob = state.lobby;
  if (!lob) return;
  const me = state.you;
  const isHost = me && me.id === lob.hostId;
  const conn = lob.players.filter((p) => p.connected);
  $('lobby-count').textContent = conn.length + ' / ' + lob.maxPlayers + ' players';
  const chip = $('lobby-conn');
  chip.textContent = state.net && state.net.connected ? 'Connected' : 'Reconnecting…';
  chip.className = 'chip ' + (state.net && state.net.connected ? 'ok' : 'bad');
  const list = $('lobby-list');
  list.innerHTML = '';
  const readyCount = lob.players.filter((p) => p.ready).length;
  $('lobby-readycount').textContent = `(${readyCount} ready)`;
  // sort: host first then join order
  const players = lob.players.slice().sort((a, b) => (b.host ? 1 : 0) - (a.host ? 1 : 0) || a.order - b.order);
  for (const p of players) {
    const row = document.createElement('div');
    row.className = 'p-row' + (p.id === me.id ? ' me' : '') + (p.connected ? '' : ' offline');
    const dot = document.createElement('div'); dot.className = 'p-dot'; dot.style.background = p.color;
    const name = document.createElement('div'); name.className = 'p-name';
    name.textContent = p.name + (p.id === me.id ? ' (you)' : '');
    const acc = document.createElement('span'); acc.className = 'p-acc'; acc.textContent = ACC_NAMES[p.accessory] && p.accessory !== 'none' ? '· ' + ACC_NAMES[p.accessory] : '';
    name.appendChild(acc);
    row.appendChild(dot); row.appendChild(name);
    const tag = document.createElement('span'); tag.className = 'p-tag';
    if (!p.connected) { tag.textContent = 'Offline'; tag.classList.add('offline'); }
    else if (p.host) { tag.textContent = '👑 Host'; tag.classList.add('host'); }
    else if (p.ready) { tag.textContent = 'Ready'; tag.classList.add('ready'); }
    else { tag.textContent = 'Not ready'; tag.classList.add('notready'); }
    row.appendChild(tag);
    list.appendChild(row);
  }
  // your picker
  const meLobby = lob.players.find((p) => p.id === me.id);
  if (meLobby) {
    renderPicker($('lobby-picker'), meLobby.color, meLobby.accessory, ({ color, accessory }) => {
      state.net.send({ type: 'customize', color, accessory });
    });
  }
  // settings card
  const s = lob.settings;
  const card = $('lobby-settings-card');
  card.classList.toggle('host-mode', isHost);
  $('cfg-rounds').value = String(s.rounds);
  $('cfg-difficulty').value = s.difficulty;
  $('cfg-collisions').checked = !!s.collisions;
  $('cfg-powerups').checked = !!s.powerups;
  $('cfg-selection').value = s.selection;
  for (const id of ['cfg-rounds', 'cfg-difficulty', 'cfg-collisions', 'cfg-powerups', 'cfg-selection']) $(id).disabled = !isHost;
  const manual = $('cfg-manual');
  if (s.selection === 'manual') {
    manual.classList.remove('hidden');
    manual.innerHTML = '';
    for (let i = 0; i < s.rounds; i++) {
      const row = document.createElement('div'); row.className = 'setting-row';
      const lab = document.createElement('label'); lab.textContent = 'Round ' + (i + 1);
      const sel = document.createElement('select'); sel.className = 'input small'; sel.disabled = !isHost;
      for (const m of lob.modes) {
        const o = document.createElement('option'); o.value = m.id; o.textContent = m.name;
        sel.appendChild(o);
      }
      sel.value = s.manualModes[i] || lob.modes[i % lob.modes.length].id;
      sel.addEventListener('change', () => {
        const next = s.manualModes.slice();
        next[i] = sel.value;
        state.net.send({ type: 'config', settings: { manualModes: next } });
      });
      row.appendChild(lab); row.appendChild(sel);
      manual.appendChild(row);
    }
  } else manual.classList.add('hidden');
  // ready + start
  const readyBtn = $('btn-ready');
  const startBtn = $('btn-start');
  const others = conn.filter((p) => p.id !== lob.hostId);
  const notReady = others.filter((p) => !p.ready);
  if (isHost) {
    readyBtn.classList.add('hidden');
    startBtn.classList.remove('hidden');
    startBtn.disabled = notReady.length > 0 || conn.length < lob.minPlayers;
    $('lobby-hint').textContent = conn.length < lob.minPlayers ? 'You need at least 2 players. Share the address so friends can join.'
      : notReady.length ? 'Waiting for: ' + notReady.map((p) => p.name).join(', ')
        : 'Everyone is ready. Start the match!';
  } else {
    readyBtn.classList.remove('hidden');
    startBtn.classList.add('hidden');
    readyBtn.textContent = meLobby && meLobby.ready ? 'Not Ready ✋' : "I'm Ready!";
    readyBtn.className = 'btn ' + (meLobby && meLobby.ready ? 'btn-yellow' : 'btn-green');
    $('lobby-hint').textContent = meLobby && meLobby.ready ? 'You are ready. Waiting for the host to start…' : 'Press Ready when you are set.';
  }
  refreshLobbyPreview();
  $('lobby-count').textContent = conn.length + ' / ' + lob.maxPlayers + ' players';
}

function refreshLobbyPreview() {
  if (!state.preview || !state.lobby || !state.you) return;
  if (state.screen !== 'lobby') return;
  const list = state.lobby.players.slice().sort((a, b) => a.order - b.order);
  state.preview.setPlayers(list, state.you.id);
  state.preview.resize();
}
function sendConfig(patch) { state.net && state.net.send({ type: 'config', settings: patch }); }
function bindLobby() {
  $('cfg-rounds').addEventListener('change', (e) => sendConfig({ rounds: Number(e.target.value) }));
  $('cfg-difficulty').addEventListener('change', (e) => sendConfig({ difficulty: e.target.value }));
  $('cfg-collisions').addEventListener('change', (e) => sendConfig({ collisions: e.target.checked }));
  $('cfg-powerups').addEventListener('change', (e) => sendConfig({ powerups: e.target.checked }));
  $('cfg-selection').addEventListener('change', (e) => sendConfig({ selection: e.target.value }));
  $('btn-ready').addEventListener('click', () => {
    state.sound.unlock();
    const lob = state.lobby;
    const me = lob && lob.players.find((p) => p.id === state.you.id);
    state.net && state.net.send({ type: 'ready', ready: !(me && me.ready) });
  });
  $('btn-start').addEventListener('click', () => {
    state.sound.unlock(); state.sound.play('click');
    setErr('lobby-error', '');
    state.net && state.net.send({ type: 'start' });
  });
  $('btn-leave-lobby').addEventListener('click', () => { leaveGame(); });
}
function leaveGame() {
  if (state.net) { state.net.send({ type: 'leave' }); state.net.close(); }
  state.net = null;
  clearSession();
  if (state.token) state.token = null;
  endReconnect();
  goMenu();
}

// ------------------------------------------------------------------ round flow
function resizeCanvas() {
  if (state.scene) state.scene.onResize();
}
function startRound(msg, resume) {
  state.round = { round: msg.round, total: msg.total, mode: msg.mode, map: msg.map, players: msg.players, settings: msg.settings };
  state.totals = msg.totals || state.totals || {};
  state.meta = new Map((msg.players || []).map((p) => [p.id, p]));
  state.snaps = []; state.snap = null; state.clockInit = false; state.clockOffset = 0;
  state.finishOrder = new Map(); state.myRound = { ckDone: 0, place: 0 };
  state.roundEndInfo = null; state.roundEndShown = false;
  state.pred = null; state.corr = { x: 0, y: 0, z: 0 }; state.pendingInput = { mx: 0, mz: 0, f: 0 };
  state.paused = false;
  state.results = null;
  state.lastCount = -1;
  if (!state.scene) state.scene = new GameScene($('game-canvas'), settings.quality);
  try { state.scene.buildRound(msg.map, msg.players, state.you.id); } catch (e) { console.error('scene build failed', e); }
  state.input.setCamera(msg.map.cam.yaw, true);
  state.input.resetCamera();
  state.input.reset();
  showScreen('game');
  $('hud').classList.remove('hidden');
  $('round-results').classList.add('hidden');
  $('pause-menu').classList.add('hidden');
  $('hud-intro').classList.remove('hidden');
  $('hud-intro').innerHTML = `<div class="hud-mode-card"><b>${esc(C.MODE_NAMES[msg.mode] || msg.mode)}</b><span>Round ${msg.round} of ${msg.total} · ${esc(msg.map.objective)}</span></div>`;
  $('hud-round').textContent = 'Round ' + msg.round + '/' + msg.total;
  $('hud-mode').textContent = C.MODE_NAMES[msg.mode] || msg.mode;
  $('hud-objective').textContent = msg.map.objective;
  state.input.setEnabled(true);
  updateTouchVisibility();
  state.sound.unlock();
  state.sound.startMusic('game');
  state.roundStartAt = performance.now();
  resizeCanvas();
  if (resume && resume.roundEnd) {
    onRoundEnd(Object.assign({}, resume.roundEnd, { last: resume.last, totals: msg.totals, gap: resume.gapLeftMs || 3000, resumed: true }));
  }
}

function onSnapshot(msg) {
  msg.recv = performance.now() / 1000;
  state.snap = msg;
  state.snaps.push(msg);
  if (state.snaps.length > 16) state.snaps.shift();
  if (msg.ph === 1) {
    const o = msg.k - msg.recv;
    if (!state.clockInit) { state.clockOffset = o; state.clockInit = true; }
    else state.clockOffset += (o - state.clockOffset) * 0.06;
  }
  if (msg.ph === 0) { state.clockOffset = 0; }
  if (msg.ev) processEvents(msg.ev, msg);
  if (msg.ph === 1) reconcile(msg);
}

function reconcile(msg) {
  if (!state.you) return;
  const row = msg.p.find((r) => r[0] === state.you.id);
  if (!row) return;
  const [, x, y, z, yaw, flags] = row;
  if (!state.pred) { state.pred = createBody(x, y, z, yaw); state.corr = { x: 0, y: 0, z: 0 }; return; }
  const hard = !(flags & FLAG.ALIVE) || (flags & FLAG.GRABBED) || (flags & FLAG.FINISHED);
  if (hard) {
    state.pred.x = x; state.pred.y = y; state.pred.z = z; state.pred.yaw = yaw;
    state.pred.vx = 0; state.pred.vy = 0; state.pred.vz = 0; state.pred.grounded = false; state.pred.gIdx = -1;
    state.corr.x = 0; state.corr.y = 0; state.corr.z = 0;
    return;
  }
  const ex = x - (state.pred.x + state.corr.x), ey = y - (state.pred.y + state.corr.y), ez = z - (state.pred.z + state.corr.z);
  const err = Math.hypot(ex, ey, ez);
  if (err > 3.2) {
    state.pred.x = x; state.pred.y = y; state.pred.z = z; state.pred.yaw = yaw;
    state.pred.vx = 0; state.pred.vy = 0; state.pred.vz = 0; state.pred.grounded = false; state.pred.gIdx = -1;
    state.corr.x = 0; state.corr.y = 0; state.corr.z = 0;
  } else {
    state.corr.x += ex * 0.22; state.corr.y += ey * 0.22; state.corr.z += ez * 0.22;
  }
}

function processEvents(ev, msg) {
  const me = state.you ? state.you.id : null;
  const snd = (n) => state.sound.play(n);
  const nameOf = (id) => { const m = state.meta.get(id); return m ? m.name : 'Someone'; };
  for (const e of ev) {
    switch (e.e) {
      case 'go': snd('go'); break;
      case 'jump': if (e.id === me) snd('jump'); break;
      case 'dive': if (e.id === me) snd('dive'); break;
      case 'land': if (e.id === me && e.v > 0.3) snd('land'); break;
      case 'hit': if (e.id === me) { snd(e.kind === 'punch' ? 'punch' : 'hit'); haptic(40); } break;
      case 'punch': if (e.id === me && e.n > 0) snd('punch'); break;
      case 'fall': if (e.id === me) { snd('fall'); haptic(60); } break;
      case 'respawn': if (e.id === me) snd('respawn'); break;
      case 'out': toast(nameOf(e.id) + ' is out! (' + ordinal(e.place) + ')'); break;
      case 'finish':
        state.finishOrder.set(e.id, e.place);
        if (e.id === me) { state.myRound.place = e.place; toast('You finished ' + ordinal(e.place) + '!', 'good'); snd('finish'); }
        else { toast(nameOf(e.id) + ' finished ' + ordinal(e.place)); if (e.place === 1) snd('finish'); }
        break;
      case 'cp': if (e.id === me) { state.myRound.ckDone = e.idx + 1; snd('checkpoint'); toast('Checkpoint ' + (e.idx + 1) + '!', 'good'); } break;
      case 'bonus':
        if (e.id === me) { snd('bonus'); toast('Hidden bonus area found! +5', 'good'); }
        else toast(nameOf(e.id) + ' found the hidden bonus!');
        break;
      case 'pickup': if (e.id === me) { snd('powerup'); toast('Picked up ' + (C.POWERUP_NAMES[e.kind] || e.kind) + '! Press F / POWER to use.', 'good'); } break;
      case 'boost': if (e.id === me) snd('boost'); break;
      case 'shield': if (e.id === me) snd('shield'); break;
      case 'banana': if (e.id === me) snd('banana'); break;
      case 'slip': if (e.id === me) snd('slip'); else if (e.owner === me) { snd('banana'); } break;
      case 'grab': if (e.a === me || e.b === me) snd('grab'); break;
      case 'throw': if (e.a === me || e.b === me) snd('throw'); break;
      case 'shieldbreak': if (e.id === me) { snd('shieldbreak'); toast('Shield blocked a hit!', 'good'); } break;
      case 'emote':
        if (state.scene) state.scene.triggerEmote(e.id, e.text);
        if (e.id === me) snd('emote');
        break;
      case 'cosmetic': {
        const m = state.meta.get(e.id);
        if (m) { m.color = e.color; m.accessory = e.accessory; }
        if (state.scene) state.scene.setCosmetic(e.id, e.color, e.accessory, m && m.name);
        break;
      }
      default: break;
    }
  }
  void msg;
}
function haptic(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ } }

function onRoundEnd(msg) {
  state.roundEndInfo = msg;
  state.totals = msg.totals || state.totals;
  if (!msg.resumed) {
    state.nextRoundAt = performance.now() + (msg.gap || 6500);
    state.roundEndShown = true;
    state.sound.play('roundend');
    state.input.reset();
  } else {
    state.nextRoundAt = performance.now() + (msg.gap || 3000);
    state.roundEndShown = true;
  }
  $('hud-intro').classList.add('hidden');
  showRoundResults(msg);
  if (state.net && !msg.resumed) state.net.send({ type: 'input', mx: 0, mz: 0, f: 0 });
}

function showRoundResults(msg) {
  const isHost = state.you && state.lobby && state.you.id === state.lobby.hostId;
  $('rr-title').textContent = 'Round ' + msg.round + ' of ' + msg.total + ' — ' + (C.MODE_NAMES[msg.mode] || msg.mode || '');
  const ach = msg.ach || (state.round && state.round.map.ach);
  $('rr-ach').textContent = ach ? 'Achievement: ' + ach.text : '';
  const list = $('rr-list');
  list.innerHTML = '';
  for (const r of msg.results || []) {
    const row = document.createElement('div');
    row.className = 'rr-row' + (r.place === 1 ? ' win' : '');
    const meta = state.meta.get(r.id);
    const bonuses = [];
    if (r.bonusNoFall) bonuses.push('+10 no-fall');
    if (r.bonusAch) bonuses.push('+5 achievement');
    if (r.bonusHidden) bonuses.push('+5 hidden');
    row.innerHTML = `<span class="res-place">${ordinal(r.place)}</span><span class="p-dot" style="background:${esc(meta ? meta.color : '#fff')}"></span>`
      + `<span class="p-name">${esc(r.name)}${r.id === state.you.id ? ' (you)' : ''}</span>`
      + `<span class="p-acc">${esc(r.finished ? 'finished' : (r.falls ? r.falls + ' fall' + (r.falls > 1 ? 's' : '') : '—'))}${bonuses.length ? ' · ' + bonuses.join(' · ') : ''}</span>`
      + `<span class="res-total">+${r.points}</span>`;
    list.appendChild(row);
  }
  const btn = $('btn-next-round');
  btn.classList.toggle('hidden', !(isHost && !msg.last));
  $('rr-next').textContent = msg.last ? 'Final standings coming up…' : 'Next round starting soon…';
  $('round-results').classList.remove('hidden');
  const hud = $('hud');
  hud.classList.remove('hidden');
}

function onMatchEnd(msg) {
  state.results = msg.standings || [];
  state.totals = msg.totals || {};
  state.roundEndShown = true;
  $('round-results').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('hud-intro').classList.add('hidden');
  $('pause-menu').classList.add('hidden');
  state.paused = false;
  state.input.setEnabled(false);
  state.input.reset();
  showScreen('results');
  renderResults();
  const win = state.results[0];
  if (win && win.id === state.you.id) state.sound.play('victory');
  else state.sound.play('roundend');
  state.sound.startMusic('lobby');
}

function renderResults() {
  const res = state.results || [];
  const isHost = state.you && state.lobby && state.you.id === state.lobby.hostId;
  const win = res[0];
  $('res-winner').textContent = win ? '🏆 ' + win.name + ' wins!' : 'No winner';
  const list = $('res-list');
  list.innerHTML = '';
  const totalRounds = Math.max(1, ...res.map((r) => (r.rounds || []).length));
  for (const r of res) {
    const row = document.createElement('div');
    row.className = 'res-row' + (r.place === 1 ? ' win' : '');
    const chips = [];
    for (let i = 0; i < totalRounds; i++) {
      const rr = r.rounds && r.rounds[i];
      chips.push(`<span>R${i + 1}: ${rr ? '+' + rr.points + ' (#' + rr.place + ')' : '—'}</span>`);
    }
    row.innerHTML = `<span class="res-place">${ordinal(r.place)}</span><span class="p-dot" style="background:${esc(r.color)}"></span>`
      + `<span class="p-name">${esc(r.name)}${state.you && r.id === state.you.id ? ' (you)' : ''}${r.connected ? '' : ' · offline'}</span>`
      + `<span class="res-rounds">${chips.join('')}</span><span class="res-total">${r.total}</span>`;
    list.appendChild(row);
  }
  $('btn-play-again').classList.toggle('hidden', !isHost);
  $('btn-res-lobby').classList.toggle('hidden', !isHost);
  $('res-hint').textContent = isHost ? 'You are the host. Play Again starts a new match for everyone.' : 'Waiting for the host to start a new match or return to the lobby…';
}

// ------------------------------------------------------------------ game loop
function updateInterp(interpPerf) {
  const buf = state.snaps;
  const out = new Map();
  if (!buf.length) return out;
  let s1 = buf[0], s2 = buf[buf.length - 1];
  for (let i = buf.length - 1; i > 0; i--) {
    if (buf[i - 1].recv <= interpPerf) { s1 = buf[i - 1]; s2 = buf[i]; break; }
  }
  let alpha = 0;
  if (s2 !== s1 && s2.recv > s1.recv) alpha = Math.max(0, Math.min(1, (interpPerf - s1.recv) / (s2.recv - s1.recv)));
  const m1 = new Map(s1.p.map((r) => [r[0], r]));
  for (const r2 of s2.p) {
    const r1 = m1.get(r2[0]);
    if (!r1) { out.set(r2[0], { id: r2[0], x: r2[1], y: r2[2], z: r2[3], yaw: r2[4], flags: r2[5], power: r2[6] }); continue; }
    let dy = r2[4] - r1[4];
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    out.set(r2[0], {
      id: r2[0],
      x: r1[1] + (r2[1] - r1[1]) * alpha, y: r1[2] + (r2[2] - r1[2]) * alpha, z: r1[3] + (r2[3] - r1[3]) * alpha,
      yaw: r1[4] + dy * alpha, flags: r2[5], power: r2[6],
    });
  }
  return out;
}

function updateGame(t, dt, now) {
  const r = state.round;
  const scene = state.scene;
  if (!r || !scene) return;
  const snap = state.snap;
  const phase = snap ? snap.ph : 0;
  const tNow = state.clockInit ? t + state.clockOffset : 0;
  const interpAt = t - INTERP_DELAY;
  let rows = updateInterp(interpAt);
  let myView = state.you ? rows.get(state.you.id) : null;
  const me = state.you ? state.you.id : null;
  const meRow = snap && me ? snap.p.find((p) => p[0] === me) : null;

  if (snap && meRow && state.pred) {
    const flags = meRow[5];
    const canPredict = phase === 1 && (flags & FLAG.ALIVE) && !(flags & (FLAG.GRABBED | FLAG.FINISHED));
    if (canPredict) {
      const inp = state.pendingInput;
      const f = inp.f;
      inp.f = 0;
      const stunned = (flags & (FLAG.STUN | FLAG.SLIP | FLAG.PRONE)) !== 0;
      const world = buildWorld(r.map, Math.max(0, tNow), dt);
      const speedMult = (flags & FLAG.SPEED) ? C.BOOST_MULT : 1;
      // keep pred timers in sync with server stun/slip so the local player cannot wiggle while stunned
      if (stunned) { state.pred.stunT = Math.max(state.pred.stunT, 0.12); state.pendingInput.f = 0; }
      stepBody(state.pred, {
        mx: stunned ? 0 : (inp.mx || 0), mz: stunned ? 0 : (inp.mz || 0),
        jump: !stunned && !!(f & C.F_JUMP), dive: !stunned && !!(f & C.F_DIVE),
      }, world, dt, { speedMult });
      const k = Math.exp(-6 * dt);
      state.corr.x *= k; state.corr.y *= k; state.corr.z *= k;
      myView = {
        id: me, x: state.pred.x + state.corr.x, y: state.pred.y + state.corr.y, z: state.pred.z + state.corr.z,
        yaw: state.pred.yaw, flags, power: meRow[6],
      };
    } else if (myView) {
      myView = { id: me, x: meRow[1], y: meRow[2], z: meRow[3], yaw: meRow[4], flags, power: meRow[6] };
    }
  }
  const playersView = [];
  for (const [id, pv] of rows) playersView.push(id === me && myView ? myView : pv);

  scene.update({
    dt, time: t,
    renderT: phase === 1 ? Math.max(0, tNow) : 0,
    players: playersView,
    pads: snap && snap.pad ? snap.pad : null,
    bananas: snap && snap.ban ? snap.ban : [],
    camOff: state.input.camOffset,
    camPitchOff: state.input.camPitchOffset,
    camTarget: myView ? { x: myView.x, y: myView.y, z: myView.z } : null,
    ckDone: state.myRound.ckDone,
  });

  // intro card / countdown
  const introEl = $('hud-intro');
  if (snap && !state.roundEndShown) {
    if (phase === 0) {
      introEl.classList.remove('hidden');
      const sinceStart = (now - state.roundStartAt) / 1000;
      if (sinceStart < 1.7 && !snap.resumedCard) {
        // keep the mode card a moment
      }
      const n = Math.ceil(snap.it - 0.5);
      if (n >= 1 && sinceStart >= 1.4) {
        if (state.lastCount !== n) { state.lastCount = n; state.sound.play('count'); }
        introEl.innerHTML = `<div class="hud-intro-count">${n}</div>`;
      } else if (n < 1) {
        if (state.lastCount !== 0) { state.lastCount = 0; }
        introEl.innerHTML = '<div class="hud-intro-count">GO!</div>';
      }
    } else if (phase === 1 && snap.k < 0.75) {
      if (state.lastCount !== 0) { state.lastCount = 0; }
      introEl.classList.remove('hidden');
      introEl.innerHTML = '<div class="hud-intro-count">GO!</div>';
    } else {
      introEl.classList.add('hidden');
    }
  }
  updateHud(now);
}

function distToFinish(r, f) {
  // progress heuristic for live ranking: next gate the player can reach
  return Math.hypot(r[1] - f.x, r[3] - f.z);
}

function updateHud(now) {
  const snap = state.snap, r = state.round;
  if (!snap || !r || !state.you) return;
  $('hud-time').textContent = fmtTime(snap.tl);
  const meRow = snap.p.find((p) => p[0] === state.you.id);
  if (meRow) {
    const flags = meRow[5];
    const alive = snap.p.filter((p) => p[5] & FLAG.ALIVE).length;
    if (r.map.goal === 'race') {
      $('hud-place-label').textContent = 'Position';
      let place;
      if (state.finishOrder.has(state.you.id)) place = state.finishOrder.get(state.you.id);
      else {
        const finished = snap.p.filter((p) => p[5] & FLAG.FINISHED).length;
        const myD = distToFinish(meRow, r.map.finish);
        const ahead = snap.p.filter((p) => p[0] !== state.you.id && (p[5] & FLAG.ALIVE) && !(p[5] & FLAG.FINISHED) && distToFinish(p, r.map.finish) < myD).length;
        place = finished + 1 + ahead;
      }
      $('hud-place').textContent = ordinal(place);
      $('hud-alive').textContent = alive + ' in';
    } else {
      $('hud-place-label').textContent = 'Players left';
      $('hud-place').textContent = (flags & FLAG.ALIVE) ? String(alive) : 'OUT';
      $('hud-alive').textContent = (flags & FLAG.ALIVE) ? 'of ' + snap.p.length : 'spectating';
    }
    const tot = state.totals[state.you.id];
    $('hud-score').textContent = String(tot ? tot.total : 0);
    const pw = meRow[6];
    const pwEl = $('hud-power');
    if (pw) { pwEl.classList.remove('hidden'); $('hud-power-name').textContent = C.POWERUP_NAMES[pw] || pw; }
    else pwEl.classList.add('hidden');
    const tp = $('tbtn-power');
    if (tp) tp.classList.toggle('off', !pw);
  }
  if (state.roundEndShown && state.roundEndInfo) {
    const left = Math.max(0, (state.nextRoundAt - now) / 1000);
    const isHost = state.lobby && state.you.id === state.lobby.hostId;
    if (state.roundEndInfo.last) $('rr-next').textContent = 'Final standings in ' + Math.ceil(left) + 's…';
    else $('rr-next').textContent = isHost ? 'Next round in ' + Math.ceil(left) + 's… (you can skip)' : 'Next round in ' + Math.ceil(left) + 's…';
  }
  if (state.screen === 'game' && state.paused) {
    // paused: local menu only
  }
}

function togglePause() {
  if (state.screen !== 'game' || !state.round) return;
  if (state.roundEndShown) return;
  state.paused = !state.paused;
  $('pause-menu').classList.toggle('hidden', !state.paused);
  state.input.setEnabled(!state.paused);
  if (state.paused) {
    state.input.reset();
    state.pendingInput = { mx: 0, mz: 0, f: 0 };
    if (state.net) state.net.send({ type: 'input', mx: 0, mz: 0, f: 0 });
  }
  syncSettingsUI();
}

// ------------------------------------------------------------------ main loop
let lastFrame = performance.now();
let inputAcc = 0;
let connChipAt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  const t = now / 1000;
  if (state.screen === 'game') {
    if (state.round && !state.roundEndShown && !state.paused && !state.reconnect.active) {
      inputAcc += dt;
      if (inputAcc >= 1 / 30) {
        inputAcc = inputAcc % (1 / 30);
        const inp = state.input.take();
        state.pendingInput.mx = inp.mx; state.pendingInput.mz = inp.mz; state.pendingInput.f |= inp.f;
        if (state.net) state.net.send({ type: 'input', mx: Math.round(inp.mx * 1000) / 1000, mz: Math.round(inp.mz * 1000) / 1000, f: inp.f });
      }
    }
    updateGame(t, dt, now);
    if (state.scene) {
      try { state.scene.render(); } catch (e) { /* keep the loop alive */ }
    }
    if (now - connChipAt > 1000 && state.lobby) {
      connChipAt = now;
    }
  } else if (state.screen === 'lobby' && state.preview) {
    try { state.preview.update(t); } catch (e) { /* ignore */ }
  }
}

// ------------------------------------------------------------------ boot
function bindMenu() {
  const unlock = () => { state.sound.unlock(); state.sound.startMusic('lobby'); };
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });
  $('btn-host').addEventListener('click', () => { state.sound.play('click'); showScreen('host'); });
  $('btn-join').addEventListener('click', () => {
    state.sound.play('click');
    $('join-name').value = $('join-name').value || profile.name;
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.protocol === 'file:';
    $('join-ip').value = $('join-ip').value || (isLocal ? lastJoin.ip : location.hostname);
    $('join-port').value = $('join-port').value || (isLocal ? (lastJoin.port || '3000') : location.port || '3000');
    setErr('join-error', ''); $('join-status').textContent = '';
    showScreen('join');
  });
  $('btn-settings').addEventListener('click', () => { state.sound.play('click'); showScreen('settings'); });
  $('btn-howto').addEventListener('click', () => { state.sound.play('click'); showScreen('howto'); });
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => { state.sound.play('click'); showScreen('menu'); }));
  $('btn-create-lobby').addEventListener('click', () => { state.sound.play('click'); doHost(); });
  $('btn-connect').addEventListener('click', () => { state.sound.play('click'); doJoin(); });
  $('host-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') doHost(); });
  $('join-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
  $('join-port').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
  $('host-name').value = profile.name || '';
  $('join-name').value = profile.name || '';
  bindHostPicker();
  bindJoinPicker();
  function bindHostPicker() {
    renderPicker($('host-picker'), profile.color, profile.accessory, ({ color, accessory }) => {
      profile.color = color; profile.accessory = accessory; saveJSON('cc_profile', profile);
      bindHostPicker();
    });
  }
  function bindJoinPicker() {
    renderPicker($('join-picker'), profile.color, profile.accessory, ({ color, accessory }) => {
      profile.color = color; profile.accessory = accessory; saveJSON('cc_profile', profile);
      bindJoinPicker();
    });
  }
  // in-game buttons
  $('btn-pause').addEventListener('click', () => togglePause());
  $('btn-resume').addEventListener('click', () => togglePause());
  $('btn-leave-game').addEventListener('click', () => { leaveGame(); });
  $('btn-next-round').addEventListener('click', () => {
    state.sound.play('click');
    if (state.net && state.roundEndInfo) state.net.send({ type: 'continue' });
    $('btn-next-round').classList.add('hidden');
  });
  $('btn-play-again').addEventListener('click', () => {
    state.sound.play('click'); setErr('res-error', '');
    if (state.net) state.net.send({ type: 'restart' });
  });
  $('btn-res-lobby').addEventListener('click', () => {
    state.sound.play('click'); setErr('res-error', '');
    if (state.net) state.net.send({ type: 'toLobby' });
  });
  $('btn-rc-retry').addEventListener('click', () => retryNow());
  $('btn-rc-menu').addEventListener('click', () => {
    endReconnect();
    if (state.net) state.net.close();
    state.net = null;
    clearSession();
    goMenu();
  });
}
function decorateClouds() {
  const box = $('clouds');
  for (let i = 0; i < 7; i++) {
    const el = document.createElement('i');
    const w = 90 + (i * 37) % 120;
    el.style.width = w + 'px';
    el.style.height = w * 0.32 + 'px';
    el.style.top = (6 + (i * 13) % 70) + '%';
    el.style.animationDuration = (50 + (i * 17) % 60) + 's';
    el.style.animationDelay = '-' + (i * 9) + 's';
    el.style.opacity = String(0.25 + (i % 3) * 0.12);
    box.appendChild(el);
  }
}

function boot() {
  if (!window.WebGLRenderingContext) {
    $('boot-error').classList.remove('hidden');
    $('boot-error').textContent = 'This browser does not support WebGL, which CHAOS COURSE needs for its 3D graphics. Use a recent Chrome, Edge or Safari.';
    return;
  }
  decorateClouds();
  state.input = new Input($('game-canvas'), { onPause: () => togglePause(), onGesture: () => state.sound.unlock() });
  state.sound.setVolumes(settings.music / 100, settings.sfx / 100, settings.mute);
  state.input.setSensitivity(0.5 + settings.camSens / 100 * 1.5, 0.5 + (settings.ctrlSens - 50) / 100);
  bindMenu();
  bindLobby();
  bindSettings();
  syncSettingsUI();
  try { state.preview = new LobbyPreview($('lobby-preview')); } catch (e) { state.preview = null; }
  window.addEventListener('resize', () => {
    if (state.scene) state.scene.onResize();
    if (state.preview) state.preview.resize();
    if (state.screen === 'lobby') refreshLobbyPreview();
  });
  window.addEventListener('orientationchange', () => setTimeout(() => {
    if (state.scene) state.scene.onResize();
    if (state.preview) state.preview.resize();
  }, 250));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (state.sound.ctx && state.sound.ctx.state === 'suspended') state.sound.ctx.resume().catch(() => {});
      if (state.scene) state.scene.onResize();
    }
  });
  showScreen('menu');
  state.sound.startMusic('lobby');
  requestAnimationFrame(frame);

  // Silent resume after a page reload (for example a phone browser dropped the tab)
  try {
    const raw = sessionStorage.getItem('cc_session');
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.token && s.url) {
        state.token = s.token;
        state.wsUrl = s.url;
        const rc = state.reconnect;
        rc.active = true; rc.attempts = 0; rc.failed = false; rc.url = s.url;
        showReconnect('Rejoining the game', 'Reconnecting to your old session…');
        tryReconnect();
      }
    }
  } catch (e) { /* ignore */ }
}
boot();
