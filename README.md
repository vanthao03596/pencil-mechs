# Pencil Mechs

A 3D walking-robot combat game drawn as a colored-pencil illustration on squared notebook paper.
TypeScript, Three.js and WebGL 2. Every model, texture, letter and sound is made in code, so the game needs no asset files and no network.

**Play: https://vanthao03596.github.io/pencil-mechs/**

![Three mechs built from a pencil sharpener, a stapler and a typewriter](public/share.jpg)

## Run

```bash
npm install
npm run dev      # play at the address Vite prints
npm run build    # type check and production build into dist/
npm run preview  # serve the production build
```

The build is one self-contained file, `dist/index.html`. Open it directly from disk or put it on any web server. The icons and `share.jpg` next to it are only for browser tabs and link previews.

Every push to `main` builds the game and publishes it to GitHub Pages (`.github/workflows/deploy.yml`).
A desktop browser with WebGL 2, a mouse and a keyboard are required.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Walk where you look |
| Mouse | Aim and turn the torso |
| Left button | Fire the selected weapon |
| Right button | Missiles: homing with a lock, straight to the crosshair without |
| 1 2 3 4 / wheel | Choose a weapon; the last number fires all guns |
| Space | Jump jets (hold) |
| E | Punch |
| Shift | Zoom (hold) |
| X | Next target |
| V | Cockpit / outside view |
| C | Look around (hold) |
| Tab | Map (hold) |
| M | Sound on / off |
| H | Hide instruments |
| Esc / P | Pause |
| Enter | Start mission |

Settings hold sound volume, mouse sensitivity, inverted mouse, lead marker, walking mode and picture quality.
Scores, stars and settings are kept in the browser's local storage.

## Source

| Folder | Contents |
| --- | --- |
| `src/core` | Math, input, saved data |
| `src/gfx` | Pencil renderer and shaders, geometry builder, textures, effects, instancing |
| `src/world` | Terrain, destructible buildings, props, weather, path finding, the four maps |
| `src/mech` | Mech data, models, foot planting and leg IK, damage, heat, weapons |
| `src/units` | Tanks, trucks, helicopters, towers, searchlights and other targets |
| `src/ai` | Enemy pilots |
| `src/game` | Battle, missions, player session, camera, cockpit, menu scene |
| `src/ui` | Hand-drawn font, sketch tools, HUD, map, menus and pages |
| `src/audio` | Sound synthesis and playback |
| `src/dev` | Test pilot and headless mission runner, not part of the build |

The simulation runs at a fixed 60 Hz and is independent of the picture, which is interpolated between steps. Rendering resolution adapts to the frame rate.

### Test bench

`npm run dev`, then open `/?dev` and use the console:

```js
simulate(3, 'stapler', 1)   // plays mission 3 on Normal without a picture and returns the result
```
