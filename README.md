# CHAOS COURSE — LAN Party Obstacle Course

CHAOS COURSE is an offline party game for **2–8 players on the same Wi-Fi**.
One Windows PC runs a small local server. Everyone else joins from a browser on
a phone, tablet or another PC. **No app install, no accounts, no internet.**

- Six challenges, each with its own 3D map, rules and win condition.
- 1–5 rounds per match (3 by default). Most points over all rounds wins.
- Jump, dive, grab and throw rivals, use power-ups, find the hidden bonus spot.
- Server-authoritative: the host PC calculates all positions, hits, scores and timers.

Built with only browser standards and Node.js built-ins: **zero npm dependencies,
no CDN and no remote assets.** The 3D graphics use Three.js 0.160.0, which is
included in this folder (`public/vendor/three.module.min.js`). Sound effects and
music are generated in the browser.

---

## 1. Requirements

| Who | Needs |
| --- | --- |
| Host PC | Windows 10/11, [Node.js LTS](https://nodejs.org) (18 or newer, install once with the default options), a web browser with WebGL (Chrome, Edge, Firefox), Wi-Fi or a phone hotspot |
| Players | A modern browser on the same Wi-Fi: Chrome or Edge on Windows, Chrome on Android, Safari on iPhone |

**There is no `requirements.txt` and you do not need to install any packages.**
The game needs only Node.js. Do **not** run `pip` or `npm install`: the server
imports only built-in Node modules (`node:http`, `node:fs`, `node:os`,
`node:crypto` …), and Three.js is already stored in `public/vendor/`. Nothing
is downloaded when you play.

---

## 2. Quick start (host)

1. Double-click **`StartGame.bat`** in this folder.
   - A black window opens and shows the share address, for example `http://192.168.1.105:3000`.
   - Your browser opens `http://localhost:3000` automatically.
   - Keep the black window open while you play.
   - If Windows shows a firewall prompt for Node.js, tick **Private networks** and click **Allow access**.
2. In the browser click **Host Game**, enter your name, pick a character, then click **Create Lobby**.
3. Share the address shown on screen (or the "Share this" line in the black window) with the other players.
4. Players connect to the same Wi-Fi, open that address in their browser, click **Join Game**, enter the address and their name, then **Connect**.
5. Players tap **Ready** (the host is ready automatically). In the lobby the host picks the settings, then clicks **Start Match**.

If a phone cannot connect, see [Troubleshooting](#9-troubleshooting).

### Starting without the .bat file

Open a terminal in this folder and run one of these:

```
node server/server.js               start the server only
node server/server.js --open        also open the browser
node server/server.js --port 3100   use another port
```

`npm start` and `npm run serve` do the same (no install step is needed).

---

## 3. Joining a game (players)

1. Connect your phone or PC to the **same Wi-Fi** as the host.
2. Open the browser and type the host address, e.g. `http://192.168.1.105:3000`.
   The game loads from the host PC, so the address is already filled in on the Join screen.
3. Tap **Join Game**, enter your name, pick a character, tap **Connect**.
4. Wait in the lobby and tap **Ready**.
5. The match starts when the host clicks Start Match.

New players can join while the lobby is open or on the results screen. A match
in progress is closed to new players; a player whose connection dropped rejoins
automatically with the same name and score.

---

## 4. Controls

| Action | Computer | Phone / tablet |
| --- | --- | --- |
| Move | `W A S D` or arrow keys | Left thumb: floating joystick |
| Jump | `Space` | **JUMP** |
| Dive | `Shift` | **DIVE** |
| Grab a rival | `E` | **GRAB** |
| Throw a grabbed rival | `Shift` (dive) while holding | **DIVE** while holding |
| Use power-up | `F` | **POWER** |
| Emote | `Q` | ☺ button |
| Camera | Move the mouse or drag | Drag on the right side of the screen |
| Pause menu | `P` or `Esc` | Pause button (top right) |

On a computer, the pause menu is local only: the match keeps running for
everyone else.

---

## 5. The six challenges

Each challenge has its own map, its own win rule, a secret achievement
(+5 points) and a hidden bonus spot (+5 points).

| Challenge | Type | How you win | Hazard and map | Achievement |
| --- | --- | --- | --- | --- |
| **The Gauntlet** | Race | Reach the finish arch first | Hammers, moving platforms, pendulums, a crumbling bridge | *Daredevil*: get hit by a hammer and still finish |
| **Last One Standing** | Survival | Be the last player on the arena | The floor tiles fall away one by one | *Untouchable*: win without a hazard hit or fall |
| **Rolling Disaster** | Survival | Be the last player on the deck | Giant rolling balls cross a narrow deck with small safe ledges | *Matador*: survive to the end after a ball hit |
| **Slippery Business** | Race | Reach the finish arch first | Ice rinks, narrow bridges, two routes | *Ice Skater*: finish without falling |
| **Spin Cycle** | Survival | Be the last player on the spinners | Two spinning discs and two sweeping arms that get faster | *Wallflower*: survive without getting hit |
| **Don't Look Down** | Race | Cross the sky bridge to the finish | Swinging wrecking balls, falling blocks, moving platforms | *Comeback Kid*: fall at least once and still finish |

In races, falling sends you back to the last checkpoint you touched. In
survival modes, falling (or being on a tile that collapses) takes you out of
the round. A round also ends when time runs out.

---

## 6. Power-ups

Power-up pads lie on every map. A pad gives a random power-up, then needs a few
seconds to come back. You can hold one power-up at a time.

| Power-up | Effect |
| --- | --- |
| **Speed Boost** | Move faster for 4 seconds |
| **Shield** | Blocks one hit (hazard, punch, throw or banana), then breaks |
| **Punch** | Knocks nearby rivals away |
| **Banana Trap** | Drops a banana behind you; rivals who touch it slip and slide |

The host can turn power-ups off in the lobby. With power-ups off, no pads appear.

---

## 7. Scoring and match flow

Places in each round give points:

| Place | 1st | 2nd | 3rd | 4th | 5th | 6th | 7th | 8th |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Points | 100 | 75 | 55 | 40 | 30 | 20 | 10 | 5 |

Bonuses in each round:

- **+10** no-fall bonus: you never fell in that round.
- **+5** mode achievement: you earned the challenge's achievement (see the table in section 5).
- **+5** hidden bonus area: you touched the marked spot on the map.

A round starts with a 3.5-second introduction, then the timer runs. When the
round ends, the round results screen shows the places, points and bonuses.
After a short pause the next round starts. After the last round, the final
standings screen appears.

On the final standings screen the host can click **Play Again** (a new match
with the same players and settings) or **Return to Lobby**. The player with the
most total points wins.

---

## 8. Lobby settings and personal settings

The **host** can change these in the lobby. Other players cannot change them.

| Setting | Options |
| --- | --- |
| Rounds | 1–5 (default 3) |
| Difficulty | Easy, Normal, Hard (changes obstacle speed, ramp-up and time limit) |
| Player collisions | On / Off (also needed for grabbing) |
| Power-ups | On / Off |
| Challenges | Random (no repeated challenge in one match) or Manual (host picks the challenge for each round) |

Every player can pick a **name** (1–14 characters, unique in the lobby), a
**colour** and an **accessory** (hat, crown, antenna, horns, ears, halo,
shades or none). These are cosmetic only.

Each device also has local **Settings** (they only affect that device):

- Music volume, sound effects volume, mute all audio
- Graphics quality (Low, Medium, High)
- Camera sensitivity, control sensitivity
- Touch controls (Auto, Always on, Off)
- Mobile button layout (buttons on the right, or on the left with the joystick on the right)

---

## 9. Multiplayer behaviour

- 2–8 players. A 9th player is refused with a clear message.
- **Server-authoritative**: clients send only a movement direction and key presses. Positions, jump, dive, grab, throws, power-ups, hazards, checkpoints, scores and the timer are calculated on the host PC at 60 steps per second. Snapshots go out about 30 times per second.
- **Prediction**: your own character moves immediately on your device, then softly corrects to the server position. Other players are shown smoothly between snapshots.
- **Reconnect**: the browser keeps a random session token. If Wi-Fi drops or the page reloads, it rejoins by itself with the same player, name, colour and score. A dropped player is kept for 60 seconds in the lobby/results and 180 seconds during a match.
- **Host disconnect**: after 15 seconds the host role moves to the next connected player. If nobody is connected, the lobby closes.
- **Leaving**: a player who clicks Leave is removed at once.

---

## 10. Project structure

```
StartGame.bat          Windows launcher (starts the server and opens the browser)
AllowFirewall.bat      Optional helper: adds a firewall rule (run as administrator)
README.md              This file
TESTING.md             Test report, results and manual device checklist
package.json           npm metadata (no dependencies)
shared/                Code used by BOTH the server and the browser
  constants.js         Tunable values: physics, points, colours, accessories, modes
  obstacles.js         Obstacle and platform evaluation for a given round time
  physics.js           Character movement: run, jump, dive, ice, carry by platforms
server/
  server.js            HTTP host, /health, /api/info, lobby, protocol, match loop
  ws.js                Minimal RFC 6455 WebSocket server (built-ins only)
  maps.js              Six maps and difficulty scaling
  game.js              Authoritative round simulation
public/
  index.html           All screens (menu, host, join, settings, how to play, lobby, game, results)
  css/style.css        Responsive interface
  js/main.js           Screens, lobby, HUD, results, reconnection
  js/net.js            WebSocket client with readable errors
  js/input.js          Keyboard, mouse and touch controls
  js/scene.js          Three.js 3D rendering, characters, effects and lobby preview
  js/audio.js          Web Audio sound effects and music (no audio files)
  vendor/three.module.min.js   Three.js 0.160.0 (local copy, works offline)
tools/
  test-rules.js        Game-rule tests on the shared simulation (157 checks)
  test-multiplayer.js  Automated end-to-end multiplayer test with real WebSocket clients (103 checks)
  wsclient.js          Tiny WebSocket client used by the tests
```

---

## 11. Networking and security

- HTTP and WebSocket server on **`0.0.0.0`** (all network adapters), default port 3000.
- If port 3000 is busy, the server tries 3001, 3002 … up to 3020 and shows the real port.
- Endpoints: `GET /health` (health check), `GET /api/info` (port and LAN addresses for the screen), `GET /…` (game files from `public/` and `/shared/`), WebSocket `/ws` (game protocol). Nothing else is exposed.
- Static files are read-only. Path traversal (`..`, encoded or not, null bytes) is rejected with 400/403/404; dotfiles are not served.
- Security headers on every response: Content-Security-Policy (`script-src 'self'`, no inline scripts, no external origins), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- Message validation: only JSON objects with a known `type` are handled; junk is ignored. Message floods (over 180 per second per socket) are dropped. WebSocket frames must be masked and are limited in size.
- Names: 1–14 letters, numbers, spaces, `. _ -` after trimming control characters; duplicates are refused case-insensitively.
- Identities: player id + secret 128-bit token. A second connection with the same token takes over the old socket; a forged token is refused.
- Only the host can change settings, start, continue, restart or return to the lobby. Clients cannot set scores or positions.
- A heartbeat ping every 15 seconds removes dead connections.
- Limits: one lobby, 8 players, 48 connections.

### Protocol summary

Client → server: `host {name}` · `join {name, token?}` · `ready {ready}` ·
`customize {color, accessory}` · `config {settings}` · `start` · `continue` ·
`restart` · `toLobby` · `input {mx, mz, f}` · `leave` · `ping {t}`

Server → client: `welcome` · `lobby` · `round_start` · `s` (snapshot: round
time, phase, time left, players as compact arrays, pads, bananas, events) ·
`round_end {results, totals}` · `match_end {standings, totals}` · `notice` ·
`error {code, message}` · `pong`

---

## 12. Offline use

- No internet access is needed at any point: no CDNs, no remote fonts, images, scripts or audio, no analytics, no accounts.
- The host PC sends every file and every game message itself. Phones and PCs only need a route to the host's LAN IP.
- If your router has no internet, the game still works. Do not enable "client isolation" / "AP isolation" on the router (see Troubleshooting).

---

## 13. Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| Phones cannot reach the host, or the page does not load | 1) Both devices must be on the **same** Wi-Fi or hotspot. 2) Allow Node.js through the firewall (Private networks). If no prompt appears, right-click **`AllowFirewall.bat`** → *Run as administrator*, or use `Windows Security → Firewall & network protection → Allow an app through firewall → change settings → allow Node.js on Private`. 3) On the host, run **`StartGame.bat`** and share the address it shows (the Wi-Fi address is preferred automatically). |
| Wrong address on the Host screen | A PC can have several IPv4 addresses (Wi-Fi, Ethernet, VMware, VirtualBox…). The server lists the Wi-Fi one first. If it is still wrong, use another listed address in the browser address bar. |
| Phone opens only the "Share" address but nothing else | Router "AP isolation" / "guest network" blocks device-to-device traffic. Use a normal Wi-Fi network, or make the host PC a mobile hotspot and let everyone join it. |
| "Port 3000 is busy" message | The server tries 3001–3020 automatically and prints the port it uses. Use that port in the address, or run `node server/server.js --port 3100` and share that port. |
| "A lobby is already open on this server" | Someone already clicked Host Game on this server. Click **Join Game** instead. |
| "The lobby is full" | Already 8 players. |
| "The name … is already in use" | Names must be unique in one lobby (case-insensitive). Pick another name. |
| "A match is in progress" | New players can join when the match ends. A player who dropped rejoins automatically with the same browser tab. |
| "Connection lost — trying to reconnect" | The phone or PC lost Wi-Fi, or the host PC went to sleep. Keep the page open: it reconnects by itself when the network is back. Closing and opening the page also rejoins. |
| Player was removed after a disconnect | A disconnected player keeps the slot for 60 seconds in the lobby/results and 180 seconds during a match. Join again after that. |
| Host disconnects | After 15 seconds the host role moves to the next connected player (toast: "X is now the host"). |
| No sound | Browsers start audio only after the first tap or click. Tap once on the page, and check the mute switch in Settings or in the pause menu. |
| Game runs slowly on a phone | Open Settings → Graphics quality → Low. |
| Game shows a black 3D view or a message that WebGL is missing | The browser or device has WebGL turned off. Update the browser, or enable hardware acceleration. Chrome, Edge and Safari support WebGL by default. |
| iPhone Safari address bar covers the game | Rotate to landscape. Full-screen mode works when the page is added to the Home Screen. |
| `StartGame.bat` closes immediately | Node.js is not installed or not found. Install Node.js LTS from nodejs.org and run it again. The window stays open if the server stops with an error. |
| Another program (for example a coding tool) sets `NODE_OPTIONS` | `StartGame.bat` clears `NODE_OPTIONS` so the server always listens on `0.0.0.0`. If you start the server by hand and phones cannot connect, run `set NODE_OPTIONS=` first. |

---

## 14. Testing

`TESTING.md` has the full report: automated tests, checks on a fresh clone from
GitHub, and what could not be checked here (real phones, a second PC, a truly
internet-free router, the Windows firewall prompt, and the 3D view in a real
browser). The automated suites run with:

```
node tools/test-rules.js        game rules on the shared simulation
node tools/test-multiplayer.js  real server + real WebSocket clients, full matches
npm test                        both
```

The multiplayer test starts a real server on port 3344 with shortened round
times (`CHAOS_TEST_TIMELIMIT`, a test-only setting) and plays complete matches
with scripted players. It checks the lobby rules, settings, ready flags,
difficulty, mode selection, round flow, snapshots, results, totals, Play Again,
Return to Lobby, reconnects, host transfer, an 8-player match and protocol
hardening. It takes about 1.5–2 minutes.

---

## 15. Known limits

- One lobby per server (the first Host Game owns it).
- Practice alone is not possible: at least 2 players are needed. There are no computer-controlled players in the game.
- The pause menu is local only; it does not stop the match for other players.
- Voice chat and text chat are not included.
- The 3D view was not yet checked in a real browser here (see `TESTING.md` for what this means).
