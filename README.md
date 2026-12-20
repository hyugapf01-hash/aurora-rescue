# Aurora Rescue

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/hyugapf01-hash/aurora-rescue/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/hyugapf01-hash/aurora-rescue/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

A night-flight rescue game under the aurora borealis. Eight hot-air balloon crews are
stranded along a snowy fjord. You pilot a ski-plane in chase view over the water and
pine slopes: fly through each glowing beacon ring in order to mark a crew's position,
then bring the plane down on the flare-lit ice runway at the end of the fjord — slow,
centred, and before the fuel runs out.

![Title screen](screenshots/1-start.jpg)
![Chasing the next beacon](screenshots/2-play.jpg)
![Lining up a rescue ring](screenshots/3-ring.jpg)
![Final approach to the ice runway](screenshots/4-land.jpg)

## How to play

- **A / D** or **Left / Right** — bank (the mouse steers too: move it to bank and climb/dive)
- **W / S** or **Up / Down** — climb and dive (arcade style: Up climbs)
- **Shift / Ctrl** or **mouse wheel** — throttle up / down
- **Space** — flare (air brake) for the landing
- **P** pause · **R** restart · **M** mute · **Enter / click** start

Watch the instruments: speed and altitude tapes, compass strip, fuel and throttle
gauges, a fjord course map, and a guidance arrow to the next beacon. Fly too slowly
and you stall; clip a fjord wall, run dry, overshoot the strip, or touch down too
fast and the flight ends in the snow. Centre hits on a ring score more, and a gentle,
centred landing with fuel to spare pays a bonus.

Sound is synthesized live with WebAudio — engine, wind, beacon chimes — no audio files.

## Run it

The game is plain static files with no build step and no network requests:

```sh
node serve.ts          # then open http://localhost:8080
```

or serve `game/` with any static HTTP server and open `game/index.html` in a desktop
browser. `node main.ts` packages `game/` and `screenshots/` into `/output` (or
`$MAKEFUN_OUTPUT_DIR`) with a `dossier.json` summary for make.fun.

## Tech

Vanilla JavaScript on a 2D canvas (`game/src/main.js`): a pseudo-3D projected fjord
with heightfield terrain, aurora ribbons, balloons, particles and a full instrument
HUD, all drawn in code. No libraries, no assets, works offline. MIT licensed.
