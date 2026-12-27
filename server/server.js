// CHAOS COURSE LAN server: static file host, health check, WebSocket lobby,
// match management and the authoritative 60 Hz simulation loop.
// Uses only Node built-in modules, so the whole game runs offline.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { attachWebSocket } from './ws.js';
import { C } from '../shared/constants.js';
import { MAPS, MAP_BY_ID } from './maps.js';
import { Round } from './game.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SHARED_DIR = path.join(ROOT_DIR, 'shared');

const VERSION = '1.0.0';
const GAME_NAME = 'Chaos Course';
const WS_PATH = '/ws';
const MAX_PLAYERS = 8;
const MIN_PLAYERS = 2;
const DEFAULT_PORT = 3000;
const MAX_PORT_TRIES = 20;
const MAX_CONNECTIONS = 48;
const MSG_LIMIT_PER_SEC = 180;
const STEP = 1 / 60;
const ROUND_GAP = 6500;      // ms shown on the round results screen
const GAP_LAST = 6500;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss:; " +
    "worker-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'",
};

// ---------------------------------------------------------------- arguments

function parseArgs(argv) {
  const out = { port: Number(process.env.PORT) || DEFAULT_PORT, open: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--open') out.open = true;
    else if (a === '--port' && argv[i + 1]) {
      const p = Number(argv[i + 1]);
      if (Number.isInteger(p) && p > 0 && p < 65536) { out.port = p; i++; }
    } else if (a.startsWith('--port=')) {
      const p = Number(a.slice(7));
      if (Number.isInteger(p) && p > 0 && p < 65536) out.port = p;
    }
  }
  return out;
}

const ARGS = parseArgs(process.argv.slice(2));
let actualPort = ARGS.port;

// ------------------------------------------------------------------- lobby

const defaultSettings = () => {
  const s = C.DEFAULT_SETTINGS;
  return { rounds: s.rounds, difficulty: s.difficulty, collisions: s.collisions, powerups: s.powerups, selection: s.selection, manualModes: [...s.manualModes] };
};

const lobby = {
  phase: 'idle', // idle | lobby | match | results
  hostId: null,
  players: new Map(),
  settings: defaultSettings(),
  match: null,
  results: null,
  hostTimer: null,
};

let joinCounter = 0;
const connections = new Set();
const startedAt = Date.now();
let simAcc = 0;
let snapSteps = 0;

function sortedPlayers() {
  return [...lobby.players.values()].sort((a, b) => a.order - b.order);
}
function connectedPlayers() {
  return sortedPlayers().filter((p) => p.connected);
}

function lobbyState() {
  const s = lobby.settings;
  const m = lobby.match;
  return {
    phase: lobby.phase,
    hostId: lobby.hostId,
    settings: { rounds: s.rounds, difficulty: s.difficulty, collisions: s.collisions, powerups: s.powerups, selection: s.selection, manualModes: [...s.manualModes] },
    modes: C.MODES.map((id) => ({ id, name: C.MODE_NAMES[id] })),
    awards: C.POINTS,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    round: m ? { no: m.roundNo + 1, total: m.totalRounds, modes: [...m.modes], totals: totalsObj(m) } : null,
    players: sortedPlayers().map((p) => ({
      id: p.id, name: p.name, color: p.color, accessory: p.accessory,
      ready: p.id === lobby.hostId ? true : p.ready && p.connected,
      connected: p.connected, host: p.id === lobby.hostId, order: p.order,
    })),
  };
}

function totalsObj(m) {
  const out = {};
  for (const [id, t] of m.totals) out[id] = { total: t.total, rounds: t.rounds };
  return out;
}

function metaList() {
  return sortedPlayers().map((p) => ({ id: p.id, name: p.name, color: p.color, accessory: p.accessory }));
}

function send(conn, obj) {
  if (conn && conn.open) conn.send(JSON.stringify(obj));
}
function sendPlayer(p, obj) {
  if (p && p.socket) send(p.socket, obj);
}
function broadcast(obj) {
  const text = JSON.stringify(obj);
  for (const p of lobby.players.values()) {
    if (p.socket && p.socket.open) p.socket.send(text);
  }
}
function broadcastLobby() { broadcast(Object.assign({ type: 'lobby' }, lobbyState())); }
function notice(kind, text) { broadcast({ type: 'notice', kind, text }); }
function fail(conn, code, message) { send(conn, { type: 'error', code, message }); }

// ----------------------------------------------------------------- players

function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  let name = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return null;
  const chars = Array.from(name);
  if (chars.length > 14) name = chars.slice(0, 14).join('').trim();
  if (!name) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name)) return null;
  return name;
}
function nameTaken(name) {
  const lower = name.toLowerCase();
  for (const p of lobby.players.values()) if (p.name.toLowerCase() === lower) return true;
  return false;
}
function pickColor() {
  const used = new Set([...lobby.players.values()].map((p) => p.color));
  for (const c of C.COLORS) if (!used.has(c)) return c;
  return C.COLORS[lobby.players.size % C.COLORS.length];
}
function pickAccessory() {
  const used = new Set([...lobby.players.values()].map((p) => p.accessory));
  const pool = C.ACCESSORIES.filter((a) => a !== 'none' && !used.has(a));
  if (lobby.players.size === 0) return 'none';
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : 'hat';
}
function cleanColor(raw, fallback) {
  return typeof raw === 'string' && C.COLORS.includes(raw) ? raw : fallback;
}
function cleanAccessory(raw, fallback) {
  return typeof raw === 'string' && C.ACCESSORIES.includes(raw) ? raw : fallback;
}

function createPlayer(name, color, accessory) {
  return {
    id: crypto.randomBytes(8).toString('hex'),
    token: crypto.randomBytes(16).toString('hex'),
    name,
    color: cleanColor(color, pickColor()),
    accessory: cleanAccessory(accessory, pickAccessory()),
    ready: false,
    connected: true,
    socket: null,
    order: ++joinCounter,
    removeTimer: null,
  };
}

function sendWelcome(p) {
  sendPlayer(p, {
    type: 'welcome',
    you: { id: p.id, name: p.name, color: p.color, accessory: p.accessory, token: p.token, host: p.id === lobby.hostId },
    lobby: lobbyState(),
    match: lobby.phase === 'match' ? matchWelcome() : null,
    results: lobby.phase === 'results' ? lobby.results : null,
  });
}

function matchWelcome() {
  const m = lobby.match;
  if (!m) return null;
  const round = m.round;
  return {
    roundNo: m.roundNo, total: m.totalRounds, modes: [...m.modes], settings: m.settings,
    totals: totalsObj(m), standings: m.standings || null,
    active: !!(round && round.phase !== 'ended'),
    between: !!(m.betweenUntil && Date.now() < m.betweenUntil),
    last: m.roundNo === m.totalRounds - 1,
    map: round ? round.map : null, mode: round ? round.map.id : m.modes[m.roundNo],
    players: metaList(), lastRound: m.lastRound || null,
  };
}

// ------------------------------------------------------------- lobby flow

function clearHostTimer() {
  if (lobby.hostTimer) { clearTimeout(lobby.hostTimer); lobby.hostTimer = null; }
}

function closeLobby() {
  clearHostTimer();
  const players = [...lobby.players.values()];
  lobby.players.clear();
  lobby.phase = 'idle';
  lobby.hostId = null;
  lobby.match = null;
  lobby.results = null;
  lobby.settings = defaultSettings();
  for (const p of players) {
    clearTimeout(p.removeTimer);
    p.removeTimer = null;
    p.connected = false;
    if (p.socket) {
      p.socket.ctx.player = null;
      p.socket.close(4000, 'Lobby closed');
      p.socket = null;
    }
  }
  console.log('[lobby] closed');
}

function promoteHost() {
  clearHostTimer();
  if (lobby.phase === 'idle') return;
  const cands = connectedPlayers();
  if (cands.length === 0) { closeLobby(); return; }
  if (lobby.hostId && lobby.players.has(lobby.hostId) && lobby.players.get(lobby.hostId).connected) return;
  const next = cands[0];
  lobby.hostId = next.id;
  next.ready = true;
  broadcastLobby();
  notice('host', next.name + ' is now the host');
}

function scheduleHostTransfer() {
  clearHostTimer();
  lobby.hostTimer = setTimeout(() => {
    lobby.hostTimer = null;
    const host = lobby.hostId ? lobby.players.get(lobby.hostId) : null;
    if (lobby.phase === 'idle') return;
    if (host && host.connected) return;
    console.log('[lobby] host did not return, choosing a new host');
    promoteHost();
  }, 15000);
}

function scheduleRemove(p, ms) {
  clearTimeout(p.removeTimer);
  p.removeTimer = setTimeout(() => {
    p.removeTimer = null;
    if (!p.connected && lobby.players.has(p.id)) removePlayer(p, false);
  }, ms);
}

function removePlayer(p, explicit) {
  if (!lobby.players.has(p.id)) return;
  clearTimeout(p.removeTimer);
  p.removeTimer = null;
  lobby.players.delete(p.id);
  if (p.socket) {
    const sock = p.socket;
    p.socket = null;
    sock.ctx.player = null;
    if (explicit) sock.close(4000, 'Left');
  }
  p.connected = false;
  if (lobby.match && lobby.match.round) lobby.match.round.removePlayer(p.id);
  const wasHost = p.id === lobby.hostId;
  console.log('[lobby] ' + p.name + ' removed' + (explicit ? ' (left)' : ' (timeout)'));

  if (lobby.phase === 'match') {
    notice('leave', p.name + ' left the match');
    if (lobby.players.size === 0) { closeLobby(); return; }
    if (wasHost) promoteHost();
    broadcastLobby();
    const m = lobby.match;
    if (m && m.round && m.round.phase === 'ended') { /* round already finished */ }
    return;
  }

  notice('leave', p.name + ' left the lobby');
  if (lobby.players.size === 0) { closeLobby(); return; }
  if (wasHost) {
    lobby.hostId = null;
    promoteHost();
    if (lobby.phase === 'idle') return;
  }
  broadcastLobby();
}

function handleHost(conn, msg) {
  if (conn.ctx.player) return fail(conn, 'ALREADY_IN', 'You are already in the lobby.');
  const name = cleanName(msg.name);
  if (!name) return fail(conn, 'INVALID_NAME', 'Enter a name with 1-14 letters, numbers or spaces.');
  if (lobby.phase !== 'idle') return fail(conn, 'LOBBY_EXISTS', 'A lobby is already open on this server. Use Join Game instead.');

  const p = createPlayer(name, msg.color, msg.accessory);
  p.ready = true;
  lobby.players.set(p.id, p);
  lobby.phase = 'lobby';
  lobby.hostId = p.id;
  lobby.settings = defaultSettings();
  lobby.results = null;
  lobby.match = null;
  p.socket = conn;
  conn.ctx.player = p;
  console.log('[lobby] opened by ' + p.name);
  sendWelcome(p);
  broadcastLobby();
}

function handleJoin(conn, msg) {
  if (conn.ctx.player) return fail(conn, 'ALREADY_IN', 'You are already in the lobby.');

  if (typeof msg.token === 'string' && msg.token.length >= 16 && msg.token.length <= 128) {
    let found = null;
    for (const p of lobby.players.values()) if (p.token === msg.token) { found = p; break; }
    if (!found) return fail(conn, 'UNKNOWN_SESSION', 'Your previous session has ended. Please join again.');
    if (found.socket && found.socket !== conn) {
      const old = found.socket;
      old.ctx.player = null;
      old.close(4001, 'Replaced by a newer connection');
    }
    clearTimeout(found.removeTimer);
    found.removeTimer = null;
    if (found.id === lobby.hostId) clearHostTimer();
    found.socket = conn;
    found.connected = true;
    conn.ctx.player = found;
    if (lobby.match && lobby.match.round) lobby.match.round.setConnected(found.id, true);
    console.log('[lobby] ' + found.name + ' reconnected (' + lobby.phase + ')');
    sendWelcome(found);
    broadcastLobby();
    notice('reconnect', found.name + ' reconnected');
    return;
  }

  if (lobby.phase === 'idle') return fail(conn, 'NO_LOBBY', 'No lobby exists yet. Ask the host to open a lobby first.');
  if (lobby.phase === 'match') return fail(conn, 'MATCH_IN_PROGRESS', 'A match is in progress. You can join when it ends.');
  const name = cleanName(msg.name);
  if (!name) return fail(conn, 'INVALID_NAME', 'Enter a name with 1-14 letters, numbers or spaces.');
  if (nameTaken(name)) return fail(conn, 'NAME_TAKEN', 'The name "' + name + '" is already in use. Pick another name.');
  if (lobby.players.size >= MAX_PLAYERS) return fail(conn, 'LOBBY_FULL', 'The lobby is full (max 8 players).');

  const p = createPlayer(name, msg.color, msg.accessory);
  lobby.players.set(p.id, p);
  p.socket = conn;
  conn.ctx.player = p;
  console.log('[lobby] ' + p.name + ' joined');
  sendWelcome(p);
  broadcastLobby();
  notice('join', p.name + ' joined the lobby');
}

function handleReady(conn, msg) {
  const p = conn.ctx.player;
  if (!p) return;
  if (lobby.phase !== 'lobby') return;
  if (p.id === lobby.hostId) { p.ready = true; return; }
  p.ready = msg.ready === true;
  broadcastLobby();
}

function handleCustomize(conn, msg) {
  const p = conn.ctx.player;
  if (!p) return;
  const color = cleanColor(msg.color, p.color);
  const accessory = cleanAccessory(msg.accessory, p.accessory);
  if (color === p.color && accessory === p.accessory) return;
  p.color = color; p.accessory = accessory;
  if (lobby.match && lobby.match.round) {
    const rp = lobby.match.round.players.get(p.id);
    if (rp) { rp.color = color; rp.accessory = accessory; lobby.match.round.event({ e: 'cosmetic', id: p.id, color, accessory }); }
  }
  broadcastLobby();
}

function handleConfig(conn, msg) {
  const p = conn.ctx.player;
  if (!p || p.id !== lobby.hostId) return fail(conn, 'NOT_HOST', 'Only the host can change settings.');
  if (lobby.phase !== 'lobby') return fail(conn, 'BAD_PHASE', 'Settings can only be changed in the lobby.');
  const s = msg.settings;
  if (!s || typeof s !== 'object') return;
  const cur = lobby.settings;
  let changed = false;
  if (Number.isInteger(s.rounds) && s.rounds >= 1 && s.rounds <= 5 && s.rounds !== cur.rounds) { cur.rounds = s.rounds; changed = true; }
  if (typeof s.difficulty === 'string' && C.DIFFICULTY[s.difficulty] && s.difficulty !== cur.difficulty) { cur.difficulty = s.difficulty; changed = true; }
  if (typeof s.collisions === 'boolean' && s.collisions !== cur.collisions) { cur.collisions = s.collisions; changed = true; }
  if (typeof s.powerups === 'boolean' && s.powerups !== cur.powerups) { cur.powerups = s.powerups; changed = true; }
  if ((s.selection === 'random' || s.selection === 'manual') && s.selection !== cur.selection) { cur.selection = s.selection; changed = true; }
  if (Array.isArray(s.manualModes)) {
    const next = cur.manualModes.slice();
    for (let i = 0; i < 5; i++) {
      const v = s.manualModes[i];
      if (typeof v === 'string' && MAP_BY_ID.has(v) && next[i] !== v) { next[i] = v; changed = true; }
    }
    cur.manualModes = next;
  }
  if (changed) broadcastLobby();
}

function pickModes(settings, rounds) {
  if (settings.selection === 'manual') {
    const out = [];
    for (let i = 0; i < rounds; i++) {
      const id = settings.manualModes[i];
      out.push(MAP_BY_ID.has(id) ? id : C.MODES[i % C.MODES.length]);
    }
    return out;
  }
  const out = [];
  while (out.length < rounds) {
    const pool = C.MODES.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (const id of pool) { if (out.length < rounds) out.push(id); }
  }
  return out;
}

function dropDisconnected() {
  for (const p of sortedPlayers()) if (!p.connected) removePlayer(p, false);
}

function startMatch(list) {
  const settings = { ...lobby.settings, manualModes: [...lobby.settings.manualModes] };
  const rounds = settings.rounds;
  const m = {
    roundNo: 0, totalRounds: rounds, modes: pickModes(settings, rounds), settings,
    round: null, totals: new Map(), betweenUntil: 0, lastRound: null, standings: null,
  };
  for (const p of list) m.totals.set(p.id, { total: 0, rounds: [] });
  for (const p of lobby.players.values()) {
    if (!m.totals.has(p.id)) m.totals.set(p.id, { total: 0, rounds: [] });
    p.ready = p.id === lobby.hostId;
  }
  lobby.match = m;
  lobby.phase = 'match';
  lobby.results = null;
  console.log('[match] started: ' + list.map((p) => p.name).join(', ') + ' | ' + m.modes.join(', ') + ' | diff=' + settings.difficulty);
  beginRound(0);
}

function beginRound(i) {
  const m = lobby.match;
  if (!m) return;
  m.roundNo = i;
  m.betweenUntil = 0;
  m.lastRound = null;
  const base = MAP_BY_ID.get(m.modes[i]) || MAPS[0];
  const list = sortedPlayers();
  const round = new Round(base, m.settings, list.map((p) => ({ id: p.id, name: p.name, color: p.color, accessory: p.accessory })), i, m.totalRounds);
  // Test hook: shorten round time limits for fast automated tests (never set in normal play).
  if (process.env.CHAOS_TEST_TIMELIMIT) {
    const tl = Number(process.env.CHAOS_TEST_TIMELIMIT);
    if (Number.isFinite(tl) && tl > 0) round.map.timeLimit = tl;
  }
  for (const p of list) if (!p.connected) round.setConnected(p.id, false);
  m.round = round;
  simAcc = 0; snapSteps = 0;
  broadcast({
    type: 'round_start',
    round: i + 1, total: m.totalRounds, mode: base.id, map: round.map,
    players: list.map((p) => ({ id: p.id, name: p.name, color: p.color, accessory: p.accessory })),
    settings: m.settings, totals: totalsObj(m),
  });
  broadcastLobby();
  console.log('[round] ' + (i + 1) + '/' + m.totalRounds + ' ' + base.name + ' (' + m.settings.difficulty + ')');
}

function finishRound() {
  const m = lobby.match;
  if (!m || !m.round) return;
  const round = m.round;
  const res = round.results || [];
  for (const r of res) {
    const t = m.totals.get(r.id);
    if (t) { t.rounds[round.roundNo] = { points: r.points, place: r.place }; t.total += r.points; }
  }
  const last = round.roundNo === m.totalRounds - 1;
  m.lastRound = { round: round.roundNo + 1, results: res, ach: round.map.ach, mode: round.map.id, baseOnly: false };
  m.betweenUntil = Date.now() + (last ? GAP_LAST : ROUND_GAP);
  broadcast({
    type: 'round_end', round: round.roundNo + 1, total: m.totalRounds, results: res,
    totals: totalsObj(m), last, gap: m.betweenUntil - Date.now(), ach: round.map.ach, mode: round.map.id,
  });
  console.log('[round] ended ' + (round.roundNo + 1) + ' winner: ' + (res[0] ? res[0].name + ' (+' + res[0].points + ')' : 'nobody'));
  if (last) m.pendingFinish = true;
}

function computeStandings(m) {
  const rows = [];
  for (const [id, t] of m.totals) {
    const p = lobby.players.get(id);
    if (!p) continue;
    const rounds = t.rounds || [];
    const firsts = rounds.filter((r) => r && r.place === 1).length;
    const best = rounds.reduce((a, r) => Math.max(a, r ? r.points : 0), 0);
    rows.push({ id, name: p.name, color: p.color, accessory: p.accessory, connected: p.connected, order: p.order, total: t.total, rounds, firsts, best });
  }
  rows.sort((a, b) => (b.total - a.total) || (b.firsts - a.firsts) || (b.best - a.best) || (a.order - b.order));
  rows.forEach((r, i) => { r.place = i + 1; });
  return rows;
}

function finishMatch() {
  const m = lobby.match;
  if (!m) return;
  const standings = computeStandings(m);
  m.standings = standings;
  m.pendingFinish = false;
  m.betweenUntil = 0;
  m.round = null;
  lobby.phase = 'results';
  lobby.results = standings;
  for (const q of lobby.players.values()) q.ready = q.id === lobby.hostId;
  console.log('[match] finished. Winner: ' + (standings[0] ? standings[0].name + ' (' + standings[0].total + ')' : 'nobody'));
  broadcast({ type: 'match_end', standings, totals: totalsObj(m) });
  broadcastLobby();
}

function advanceAfterRound() {
  const m = lobby.match;
  if (!m || lobby.phase !== 'match') return;
  if (m.roundNo >= m.totalRounds - 1) finishMatch();
  else beginRound(m.roundNo + 1);
}

function handleStart(conn) {
  const p = conn.ctx.player;
  if (!p || p.id !== lobby.hostId) return fail(conn, 'NOT_HOST', 'Only the host can start the match.');
  if (lobby.phase !== 'lobby') return fail(conn, 'BAD_PHASE', 'The match cannot start now.');
  dropDisconnected();
  if (lobby.phase === 'idle') return;
  const list = connectedPlayers();
  if (list.length < MIN_PLAYERS) {
    return fail(conn, 'NOT_ENOUGH_PLAYERS', 'You need at least ' + MIN_PLAYERS + ' players to start. Share the address so friends can join.');
  }
  const notReady = list.filter((q) => q.id !== lobby.hostId && !q.ready);
  if (notReady.length) return fail(conn, 'NOT_ALL_READY', 'Waiting for: ' + notReady.map((q) => q.name).join(', '));
  startMatch(list);
}

function handleContinue(conn) {
  const p = conn.ctx.player;
  if (!p || p.id !== lobby.hostId) return fail(conn, 'NOT_HOST', 'Only the host can continue.');
  const m = lobby.match;
  if (lobby.phase !== 'match' || !m || !m.round || m.round.phase !== 'ended') return;
  m.betweenUntil = Date.now();
}

function handleRestart(conn) {
  const p = conn.ctx.player;
  if (!p || p.id !== lobby.hostId) return fail(conn, 'NOT_HOST', 'Only the host can start a new match.');
  if (lobby.phase !== 'results') return fail(conn, 'BAD_PHASE', 'No finished match to restart.');
  dropDisconnected();
  if (lobby.phase === 'idle') return;
  const list = connectedPlayers();
  if (list.length < MIN_PLAYERS) {
    return fail(conn, 'NOT_ENOUGH_PLAYERS', 'You need at least ' + MIN_PLAYERS + ' players to play again.');
  }
  startMatch(list);
}

function handleToLobby(conn) {
  const p = conn.ctx.player;
  if (!p || p.id !== lobby.hostId) return fail(conn, 'NOT_HOST', 'Only the host can return to the lobby.');
  if (lobby.phase !== 'results') return fail(conn, 'BAD_PHASE', 'You are not on the results screen.');
  lobby.phase = 'lobby';
  lobby.match = null;
  lobby.results = null;
  for (const q of lobby.players.values()) q.ready = q.id === lobby.hostId;
  broadcastLobby();
}

function handleLeave(conn) {
  const p = conn.ctx.player;
  if (p) removePlayer(p, true);
}

function handleInput(conn, msg) {
  const p = conn.ctx.player;
  if (!p || lobby.phase !== 'match' || !lobby.match || !lobby.match.round) return;
  lobby.match.round.setInput(p.id, msg);
}

// ------------------------------------------------------------- connections

function onMessage(conn, text) {
  const now = Date.now();
  if (now - conn.ctx.windowStart > 1000) { conn.ctx.windowStart = now; conn.ctx.msgCount = 0; }
  conn.ctx.msgCount++;
  if (conn.ctx.msgCount > MSG_LIMIT_PER_SEC) return;

  let msg;
  try { msg = JSON.parse(text); } catch (e) { return; }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'ping': if (Number.isFinite(msg.t)) send(conn, { type: 'pong', t: msg.t, now: Date.now() }); return;
    case 'host': handleHost(conn, msg); return;
    case 'join': handleJoin(conn, msg); return;
    case 'ready': handleReady(conn, msg); return;
    case 'customize': handleCustomize(conn, msg); return;
    case 'config': handleConfig(conn, msg); return;
    case 'start': handleStart(conn); return;
    case 'continue': handleContinue(conn); return;
    case 'restart': handleRestart(conn); return;
    case 'toLobby': handleToLobby(conn); return;
    case 'input': handleInput(conn, msg); return;
    case 'leave': handleLeave(conn); return;
    default: return;
  }
}

function onConnection(conn) {
  if (connections.size >= MAX_CONNECTIONS) { conn.close(1013, 'Server busy'); return; }
  connections.add(conn);
  conn.ctx = { player: null, windowStart: Date.now(), msgCount: 0 };
  conn.on('message', (text) => {
    try { onMessage(conn, text); } catch (err) {
      console.error('[error] message handler:', err && err.stack ? err.stack : err);
    }
  });
  conn.on('close', () => {
    connections.delete(conn);
    onDisconnect(conn);
  });
}

function onDisconnect(conn) {
  const p = conn.ctx.player;
  if (!p) return;
  conn.ctx.player = null;
  if (p.socket !== conn) return;
  p.socket = null;
  p.connected = false;
  p.ready = false;
  if (lobby.match && lobby.match.round) lobby.match.round.setConnected(p.id, false);
  console.log('[lobby] ' + p.name + ' disconnected (' + lobby.phase + ')');

  if (lobby.phase === 'match') {
    notice('disconnect', p.name + ' lost connection');
    scheduleRemove(p, 180000);
    if (p.id === lobby.hostId) scheduleHostTransfer();
    broadcastLobby();
    return;
  }
  notice('disconnect', p.name + ' disconnected');
  scheduleRemove(p, 60000);
  if (p.id === lobby.hostId) scheduleHostTransfer();
  broadcastLobby();
}

// --------------------------------------------------------- simulation loop

let lastLoopNs = process.hrtime.bigint();
setInterval(() => {
  // Use real elapsed time: Windows timer resolution is ~15.6 ms, so counting
  // one fixed step per tick would run the simulation too slowly.
  const nowNs = process.hrtime.bigint();
  let dtReal = Number(nowNs - lastLoopNs) / 1e9;
  lastLoopNs = nowNs;
  if (dtReal > 0.25) dtReal = 0.25;
  if (lobby.phase !== 'match' || !lobby.match) return;
  const m = lobby.match;

  if (m.round && m.round.phase !== 'ended') {
    simAcc += dtReal;
    let steps = 0;
    while (simAcc >= STEP && steps < 6) {
      m.round.step(STEP);
      simAcc -= STEP;
      steps++;
      snapSteps++;
      if (m.round.phase === 'ended') break;
    }
    if (simAcc > STEP) simAcc = 0;
    if (snapSteps >= C.SNAP_EVERY || m.round.phase === 'ended') {
      snapSteps = 0;
      broadcast(m.round.snapshot());
    }
    if (m.round.phase === 'ended') finishRound();
    return;
  }

  if (m.pendingFinish) {
    // Keep the final round results on screen for the gap, then show the standings.
    if (!m.betweenUntil || Date.now() >= m.betweenUntil) finishMatch();
    return;
  }
  if (m.betweenUntil && Date.now() >= m.betweenUntil) advanceAfterRound();
}, 8);

// Heartbeat: drop dead connections (for example a phone that lost Wi-Fi).
setInterval(() => {
  for (const conn of connections) {
    if (!conn.open) { connections.delete(conn); continue; }
    if (!conn.isAlive) { conn.destroy(); continue; }
    conn.isAlive = false;
    conn.ping();
  }
}, 15000);

// -------------------------------------------------------------- HTTP server

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const ni of ifaces[name] || []) {
      if (ni.family !== 'IPv4' || ni.internal) continue;
      if (ni.address.startsWith('169.254.')) continue;
      out.push({ ip: ni.address, iface: name });
    }
  }
  const virtualRe = /(virtual|vmware|vbox|virtualbox|hyper-v|vethernet|wsl|docker|tailscale|zerotier|bluetooth|radmin|hamachi|^tun|^tap|npcap|loopback|wintun|wireguard)/i;
  const wifiRe = /(wi-?fi|wlan|wireless)/i;
  const score = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  const rank = (a) => (virtualRe.test(a.iface) ? 4 : 0) + (wifiRe.test(a.iface) ? 0 : 2) + score(a.ip) * 0.1;
  out.sort((a, b) => rank(a) - rank(b));
  return out;
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  }, SECURITY_HEADERS));
  res.end(body);
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Length': 0 });
    res.end();
    return;
  }
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { rel = null; }
  if (rel === null || rel.includes('\0')) { res.writeHead(400, { 'Content-Length': 0 }); res.end(); return; }
  let baseDir = PUBLIC_DIR;
  if (rel === '/') rel = '/index.html';
  else if (rel.startsWith('/shared/')) { baseDir = SHARED_DIR; rel = rel.slice('/shared'.length); }
  const filePath = path.normalize(path.join(baseDir, rel));
  if (filePath !== baseDir && !filePath.startsWith(baseDir + path.sep)) {
    res.writeHead(403, { 'Content-Length': 0 });
    res.end();
    return;
  }
  const base = path.basename(filePath);
  if (base.startsWith('.')) { res.writeHead(404, { 'Content-Length': 0 }); res.end(); return; }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, SECURITY_HEADERS));
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = Object.assign({
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    }, SECURITY_HEADERS);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => { try { res.destroy(); } catch (e) { /* ignore */ } });
    stream.pipe(res);
  });
}

const httpServer = http.createServer((req, res) => {
  let pathname = '/';
  try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) { pathname = '/'; }

  if (req.method === 'GET' && pathname === '/health') {
    const m = lobby.match;
    json(res, 200, {
      status: 'ok', name: GAME_NAME, version: VERSION,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      phase: lobby.phase, players: connectedPlayers().length,
      round: m ? m.roundNo + 1 : 0, totalRounds: m ? m.totalRounds : 0,
      mode: m ? m.modes[m.roundNo] : null,
      roundPhase: m && m.round ? m.round.phase : null,
      time: new Date().toISOString(),
    });
    return;
  }
  if (req.method === 'GET' && pathname === '/api/info') {
    const addrs = lanAddresses();
    json(res, 200, {
      name: GAME_NAME, version: VERSION, port: actualPort, defaultPort: DEFAULT_PORT,
      addresses: addrs.map((a) => ({ ip: a.ip, iface: a.iface, url: 'http://' + a.ip + ':' + actualPort })),
      phase: lobby.phase, hostOpen: lobby.phase !== 'idle', players: connectedPlayers().length,
    });
    return;
  }
  if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  serveStatic(req, res, pathname);
});

attachWebSocket(httpServer, WS_PATH, onConnection);

// ------------------------------------------------------------- start server

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
  } catch (e) { /* the user can open the address by hand */ }
}

function banner() {
  const addrs = lanAddresses();
  const line = '='.repeat(64);
  console.log('\n' + line);
  console.log('  CHAOS COURSE - LAN party server v' + VERSION);
  console.log(line);
  console.log('  This PC:     http://localhost:' + actualPort);
  if (addrs.length === 0) {
    console.log('  Wi-Fi:       no LAN address found. Connect this PC to Wi-Fi or a hotspot.');
  } else {
    console.log('  Share this:  http://' + addrs[0].ip + ':' + actualPort);
    for (let i = 1; i < addrs.length; i++) {
      console.log('  Other:       http://' + addrs[i].ip + ':' + actualPort + '  (' + addrs[i].iface + ')');
    }
  }
  console.log(line);
  console.log('  1. Click "Host Game" in the browser window.');
  console.log('  2. Friends on the same Wi-Fi open the Share address.');
  console.log('  3. If Windows asks about the firewall, allow Private networks.');
  console.log('  Keep this window open during the game. Press Ctrl+C to stop.');
  console.log(line + '\n');
}

function listen(port, attempt) {
  const onError = (err) => {
    httpServer.removeListener('listening', onListening);
    if (err && err.code === 'EADDRINUSE' && attempt < MAX_PORT_TRIES) {
      console.log('[server] Port ' + port + ' is busy, trying ' + (port + 1) + '...');
      listen(port + 1, attempt + 1);
    } else {
      console.error('[server] Could not start the server: ' + (err && err.message));
      console.error('[server] Try closing other game servers, or run: node server/server.js --port 3100');
      process.exit(1);
    }
  };
  const onListening = () => {
    httpServer.removeListener('error', onError);
    actualPort = port;
    banner();
    if (ARGS.open) openBrowser('http://localhost:' + port + '/');
  };
  httpServer.once('error', onError);
  httpServer.once('listening', onListening);
  httpServer.listen(port, '0.0.0.0');
}

process.on('uncaughtException', (err) => {
  console.error('[error] unexpected:', err && err.stack ? err.stack : err);
});
process.on('SIGINT', () => { console.log('\n[server] stopped'); process.exit(0); });
process.on('SIGTERM', () => { process.exit(0); });

listen(ARGS.port, 0);
