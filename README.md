# FishGame

**Little fish, big sea**: you're a tiny fish finding your way home through giant seagrass. It's a 3D game that runs in the browser.

## Play

You need [Node.js](https://nodejs.org). There is nothing else to install.

```
npm start
```

Then open http://localhost:8080. (Opening `game/index.html` directly won't work, because browsers don't load JavaScript modules from files.)

## Modes

- **Dive in**: race home, collecting coins, golden shells and power-ups.
- **School run**: guide six little fish from school to their own front doors, and fetch the ones who wander off.

## Controls

| Key | What it does |
| --- | --- |
| Mouse | look and steer |
| W A S D | swim |
| Space / C | up / down |
| Shift or click | dash |
| V | third or first person |
| G | fisheye lens |
| F | FPS counter |
| P or Esc | pause |

On a phone, drag to steer, or turn on tilt steering.

## Code

| File | What's in it |
| --- | --- |
| `game/game.js` | game loop, controls, physics, camera |
| `game/world.js` | the sea: trail, plants, coral, houses, fish models |
| `game/shaders.js` | water, light, shadows and screen effects |
| `game/herd.js` | School run |
| `game/pose.js` | waves, salute, thumbs up and wink |
| `game/tilt.js`, `game/audio.js` | tilt steering, sound |
| `game/vendor/` | [three.js](https://threejs.org) r188 (MIT licence) |

## Tests

```
npm install
npx playwright install chromium
mkdir shots
node test.js shots bot
```

`bot` plays the whole race. Swap it for any other name in `tests/`, such as `herd` for the School run. Some save pictures in `shots`.
