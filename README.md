# iHerd

A 3D miniature-diorama sheep herding game built with **Three.js**, **TypeScript**, and **Vite**.

**Play live:** [https://talmalek.github.io/iHerd/](https://talmalek.github.io/iHerd/)

## Screenshots

| Dog Selection | 3D Pasture Gameplay | Per-Level Scoreboard |
| :---: | :---: | :---: |
| ![iHerd Dog Selection](docs/screenshots/start.png) | ![iHerd 3D Gameplay](docs/screenshots/gameplay.png) | ![iHerd Scoreboard](docs/screenshots/scoreboard.png) |

## Features
- **3 Playable Sheepdogs** with distinct stats, sizes, coats, and custom avatars:
  - **Hive** — Balanced Herder (Speed 3/5, Bark 3/5)
  - **Mumu** — Fast Sprinter (Speed 5/5, Bark 3/5)
  - **Goldie** — Thunder Bark (Speed 3/5, Bark 5/5)
- **5 Progressive Levels** (12 to 36 sheep) with unique fence layouts, enclosures, and tractor routes.
- **Per-Level IndexedDB Scoreboard**: Cut-the-Rope themed leaderboard displaying the **Top 5** herders per level (Name, Time, and Score; up to 10-character player names; up to 20 scores stored per level in IndexedDB with `localStorage` fallback). Accessible from the start screen, HUD 🏆 button, and after completing each level.
- **Living 3D Diorama**: Rolling hills, koi pond, rotating windmills, rustic dog kennel (double-click to send your dog to sleep!), vintage farmer tractor with hay trailer and exhaust smoke, and sporadic flying birds.
- **Seamless Looping Soundtrack & Real Audio**: Custom gapless Web Audio looping soundtrack (`iherd-music.mp3`) that plays only during active gameplay, real dog bark, ambient sheep bleating, and granular mute controls.
- **Responsive Desktop & Mobile Support**:
  - Splash screen, menus, and scoreboard adapt freely to vertical or horizontal orientation.
  - Active gameplay automatically locks to horizontal (`90°` / `270°` gyro-aware) on mobile devices, with responsive camera framing and expanded pasture terrain for ultra-wide displays.

## Controls
- **Mouse**: Guide your sheepdog across the pasture.
- **Click / `Space`**: Directional Bark & Dash (pushes sheep ahead of the dog's head).
- **`Esc`**: Pause tracking (dog sits and waits; click the top-left dog avatar to resume).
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
