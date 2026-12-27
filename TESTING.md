# CHAOS COURSE — Testing Report

This file records what was tested, how, and what was **not** tested.

## 1. Test environment

- Windows 11 PC, Node.js v26.15.1, Git Bash
- Tests start their own server process. No packages are installed for them.
- Date of the last run: 2026-12-27

## 2. Automated game-rule tests

Command:

```
node tools/test-rules.js
```

Result: **157 passed, 0 failed.**

What it checks directly on the shared simulation (`shared/physics.js`,
`shared/obstacles.js`):

- Movement, acceleration, friction, ice, speed boost, air control
- Jump, coyote time, dive, prone recovery, dive cooldown
- Grab, hold timer, throw (direction, speed, stun), grab cooldown and range
- Moving platforms and rotating discs: carry, step-up, standing on a moving tile
- Every dynamic obstacle type: mover, rotator, tile cycle, collapsing tile, hammer, pendulum, arm, ball, faller
- Hazards: hit detection, knockback, shield blocking one hit and breaking
- Checkpoints, falling and respawn in races; elimination in survival modes
- Power-up pads: pickup, restock, field cap; speed, punch, banana trap (slip), shield
- Round end by time, by finish order, by last player standing
- Points table (100/75/55/40/30/20/10/5), no-fall +10, achievement +5, hidden bonus +5
- Hidden bonus pickup, achievement triggers for all six maps
- Disconnected player handling, snapshot content
- All six maps: spawn points inside the map, finish/checkpoint/pad positions on solid ground
- Difficulty scaling of obstacle speed, ramp and time limit

## 3. Automated multiplayer test

Command:

```
node tools/test-multiplayer.js
```

Result on the last run: **103 passed, 0 failed** (takes about 1.5–2 minutes).

The test starts the real server on port 3344 with `CHAOS_TEST_TIMELIMIT=7`
(round time limits shortened to 7 seconds; this setting is for tests only) and
connects real WebSocket clients.

What it checks:

- **HTTP:** `GET /` serves the game page, security headers (CSP, nosniff, no-referrer), path traversal rejected, `/health`, `/api/info`, 404 for missing files.
- **Lobby:** open lobby, join, join errors (no lobby, name taken, bad name, lobby full, lobby exists, already in), 8 players fit, 9th player refused.
- **Settings:** host-only enforcement for config, rounds range, difficulty, collisions, power-ups, random and manual challenge selection, manual mode order.
- **Customize and ready:** colour and accessory change, names, ready flags, Start waits for unready players and reports their names.
- **Match, 3 rounds (manual: Gauntlet, Last One Standing, Don't Look Down):**
  - `round_start` includes the map once, settings and players
  - Snapshot rate is about 30 per second; every player receives the same snapshots
  - Player input moves the character on the server; jump raises the character
  - Grab and throw work between two players; power-up pad pickup and use work
  - Round results contain places, base points and bonuses; totals add up
  - Host can skip the gap with Continue
  - Reconnect with token mid-round restores the player and the current round/map
  - A second connection with the same token takes over the session
  - Late joiners are refused during a match
  - Disconnected player loses the CONNECTED flag; the match keeps running
  - `round_end` for the last round has `last: true`; `match_end` has sorted standings, round-by-round points and totals
- **Lobby after the match:** phase `results`, `/health` reports it, non-host cannot restart, Return to Lobby resets ready flags, Restart rejected outside results
- **New match with settings:** 1 round, hard, no collisions, no power-ups, manual Spin Cycle; no power-up pad data when power-ups are off; single-round match ends after one round
- **Play Again:** new match starts without restarting the server
- **Host transfer and lobby close:** when the host leaves, the next player becomes host; when the last player leaves, the lobby closes and join returns `NO_LOBBY`
- **Full lobby of 8:** 8 players fit, 9th refused with `LOBBY_FULL`, 8-player match on Rolling Disaster, all 8 players in snapshots, power-up pads synced, snapshot stays small, every client receives snapshots, a player leaving mid-match is dropped from snapshots, round and standings show the remaining 7
- **Protocol hardening:** junk frames, unknown message types, ping still works afterwards

### Test fixes made during development

Five checks failed on the first full run. All five were problems in the test
script, not in the game server or rules:

1. The 8-player lobby count showed 7: the test read the host's last lobby
   update before the host received the update for the 8th player. The test now
   waits for the 8-player lobby update.
2. The 8-player match did not start on Rolling Disaster: the config message
   did not set `selection: 'manual'`. It now does.
3. `others[7]` was undefined (only 7 other players exist). It now uses `others[6]`.
4. The disconnect check and the power-ups-off check read snapshots that were
   already in transit before the change. The test now clears old snapshots first.
5. The "player left mid-match" check had the same stale-snapshot problem. It now
   waits for a snapshot with 7 players.

A server timing bug found by the same test was fixed earlier: the simulation
loop added a fixed 0.008 s per timer tick, but Windows timers fire every
~15.6 ms, so the game ran at half speed. The loop now uses real elapsed time.

## 4. Fresh-clone check (the files on GitHub)

The public repo `https://github.com/zraafay/chaos-course` was cloned into a
temp folder and checked:

- `node tools/test-rules.js` in the clone: **157 passed, 0 failed**
- Server started from the clone and served every file the page needs:
  `/` , `/css/style.css`, `/js/main.js`, `/js/net.js`, `/js/input.js`,
  `/js/audio.js`, `/js/scene.js`, `/shared/constants.js`,
  `/shared/obstacles.js`, `/shared/physics.js`,
  `/vendor/three.module.min.js` — all HTTP 200
- `/health` and `/api/info` answered with JSON

This shows that the repo contains all files needed to run the game. The temp
clone was deleted after the check.

## 5. Not tested here (unverified)

These items could **not** be checked in this environment and are **not**
verified:

- **The browser client of CHAOS COURSE** (menus, host/join screens, lobby 3D
  preview, the 3D game view, HUD, touch controls, results screens, reconnect
  overlay, page reload resume). The client files are served correctly and pass
  a syntax check, but the screens were not opened in a real browser here.
- Real Android and iPhone devices (touch input, Safari, phone screen sizes)
- A second Windows PC on the same network
- A truly internet-free router or hotspot
- The Windows firewall prompt and `AllowFirewall.bat`
- Long sessions (for example a 5-round match with 8 players)

## 6. Manual checklist (do this on the host PC and one phone)

1. Double-click `StartGame.bat`. The browser opens `http://localhost:3000`.
2. Menu → **Host Game** → enter a name, pick a character → **Create Lobby**.
   Check that the lobby shows your player and the 3D preview animates.
3. On the phone, open the Share address → **Join Game** → enter a name → **Connect**. Check that both players appear in the lobby.
4. Change colour and accessory. Check that the preview updates for both players.
5. Open **Settings** and **How to Play** on the phone. Sliders and layout switch work.
6. Set Rounds to 1, Challenges to Manual, pick **The Gauntlet**. Tap Ready on the phone, then Start Match on the PC.
7. In the 3D view: check that characters, the course, obstacles, shadows and power-up pads are visible, and that the camera follows you. Move with WASD, jump, dive, grab, use a power-up, emote, pause.
8. Finish or wait for the timer. Check the round results and then the final standings.
9. Click **Play Again**. Check that the new match starts.
10. Repeat step 6–8 for the other five challenges.
11. Reload the phone page during a match. Check that it rejoins the same player.
