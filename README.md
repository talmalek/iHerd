# iHerd

A 3D miniature-diorama sheep herding game built with **Three.js**, **TypeScript**, and **Vite**.

**Play live:** [https://talmalek.github.io/iHerd/](https://talmalek.github.io/iHerd/)

## Screenshots

| Dog Selection | 3D Pasture Gameplay |
| :---: | :---: |
| ![iHerd Dog Selection](docs/screenshots/start.png) | ![iHerd 3D Gameplay](docs/screenshots/gameplay.png) |

## Features
- **3 Playable Sheepdogs** with distinct stats, sizes, coats, and custom avatars:
  - **Hive** — Balanced Herder (Speed 3/5, Bark 3/5)
  - **Mumu** — Fast Sprinter (Speed 5/5, Bark 3/5)
  - **Goldie** — Thunder Bark (Speed 3/5, Bark 5/5)
- **5 Progressive Levels** (12 to 36 sheep) with unique fence layouts, enclosures, and tractor routes.
- **Living 3D Diorama**: Rolling hills, koi pond, rotating windmills, rustic dog kennel (double-click to send your dog to sleep!), vintage farmer tractor with hay trailer and exhaust smoke, and sporadic flying birds.
- **Procedural & Real Audio**: Real dog bark, ambient sheep flock bleating, pastoral theme music, and granular mute controls.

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
