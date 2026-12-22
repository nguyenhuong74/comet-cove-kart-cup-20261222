# Comet Cove Kart Cup

An original top-down kart racer in a single canvas file — no assets, no
libraries, no network. Eight karts race three circuits (Comet Cove, Ember
Dunes, Aurora Pines) over a three-race cup with points.

Features: starting grid and countdown lights, AI rivals with their own racing
lines and item habits, item boxes (Starfruit Boost, Bubble Shield, Puddle
Slick, Spark Magnet, Thunder Pepper), drift mini-boosts, boost pads, spark
pickups that raise top speed, off-track slowdown, lap timing with saved best
times, live standings, minimap, podium results and synthesized WebAudio sound
(engine, effects and a little melody).

Controls: Arrows / WASD drive · Shift drift (hold through a corner, release
for a boost) · Space or right-click uses an item · hold the mouse to
accelerate and move it to steer · P pause · R restart · M mute · 1/2/3 pick a
circuit on the title screen.

Run it: `node serve.ts`, then open the printed local address and go to
`game/index.html`. Or serve `game/` with any static file server.

Entry for the make.fun bounty `best-kart-racer-game-20261222-1600`.
`main.ts` copies `game/` and `screenshots/` to `/output` and writes
`/output/dossier.json` with the vendored make.fun library.
