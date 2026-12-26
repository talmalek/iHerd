# iHerd

A 3D miniature-diorama sheep herding game built with **Three.js**, **TypeScript**, and **Vite**.

**Play live:** [https://talmalek.github.io/iHerd/](https://talmalek.github.io/iHerd/)

**Specification:** [docs/SRD.md](docs/SRD.md)

## Screenshots

| Dog Selection | 3D Pasture Gameplay | Per-Level Scoreboard |
| :---: | :---: | :---: |
| ![iHerd Dog Selection](docs/screenshots/start.png) | ![iHerd 3D Gameplay](docs/screenshots/gameplay.png) | ![iHerd Scoreboard](docs/screenshots/scoreboard.png) |

## Features
- **3 Playable Sheepdogs** locked for the entire run once selected (start a new game to switch):
  - **Hive** — Balanced Herder (`maxSpeed: 12.2`, `barkRange: 12.8`, `cooldown: 0.60s`)
  - **Mumu** — Fast Sprinter (`maxSpeed: 15.0`, `barkRange: 10.5`, `cooldown: 0.70s`, higher bark pitch)
  - **Goldie** — Thunder Bark (`maxSpeed: 10.2`, `barkRange: 16.5`, `cooldown: 0.50s`, deeper bark pitch)
  - Sheep flee physics stay uniform across all dogs (`SHEEP_BARK_FLEE_FORCE = 24`, `maxSheepSpeed = 6.8`); only dog-side attributes change.
- **5 Progressive Levels** (12 to 36 sheep) with strict linear progression in production builds, unique fence layouts, enclosures, and tractor routes.
- **Cut-the-Rope UI, Victory & Level Progress**:
  - Magnetic dog-bone **Start Playing** button on the splash screen.
  - Sunburst **Victory** screen with 3 arched animated stars, active dog medallion, and blue ribbon banner.
  - **Level Progress** grid showing your active dog avatar, total stars earned (`localStorage`), bright green tiles for passed levels, and grayed-out locked tiles for unpassed levels.
  - **Per-Level IndexedDB Scoreboard** displaying the **Top 5** herders per level (Name, Time, and Score; up to 10-character names; `localStorage` fallback).
- **Unified Visible Field Boundaries**: Dog and sheep share identical viewport-safe pasture limits (`21.5 × 14.0`) with a clear corridor east of the pond.
- **Living 3D Diorama**: Rolling hills, koi pond, rotating windmills, rustic dog kennel (double-click to send your dog to sleep!), vintage farmer tractor with hay trailer and exhaust smoke, and sporadic flying birds.
- **Dog Whistle Autopilot** (`src/autopilot.ts`): Available to all players via the HUD whistle icon—zero-AI deterministic Dijkstra flow-field + throttled `6.6 Hz` A* with fence-unpinning wall-peel logic and faint synthesized farmer whistle calls. Click to toggle on/off (mouse moves do not override it).
- **Gameplay-Only Audio**: Seamless gapless Web Audio soundtrack (`iherd-music.mp3`), per-dog pitched/scaled bark audio, ambient sheep bleating, faint farmer whistle calls in autopilot mode, and immediate `stopAll()` shutdown when exiting to menus.
- **Debug-Only Tooling (`DEV` builds only)**:
  - Bottom-right `🛠️ Debug` / `🚀 Prod Preview` live toggle (`?mode=prod` / `?mode=dev`), stripped completely from production builds.
  - Origin-aware **Level** dropdown switcher (single-line rows, viewport-edge flipping).
- **Responsive Desktop & Mobile Support**: Menus adapt freely to portrait or landscape; active gameplay locks mobile portrait viewports to `90°` / `270°` gyro-aware landscape.

## Controls
- **Mouse**: Guide your sheepdog across the pasture.
- **Click / `Space`**: Directional Bark & Dash (pushes sheep ahead of the dog's head).
- **`Esc`**: Pause tracking (dog sits and waits; click the top-left dog avatar to resume).
- **Dog Whistle Icon**: Toggle autopilot herding on/off.
- **Double-Click Kennel**: Easter egg — sends the dog into its kennel to sleep until you click outside.

## Local Development
```bash
npm install
npm run dev
```

## Production Build
```bash
npm run build
```
