# iHerd™ — Software Requirements Document (SRD)

## 1. Purpose & Scope
`iHerd™` is a browser-based 3D miniature-diorama sheep herding game built with **Three.js**, **TypeScript**, and **Vite**, deployed via GitHub Pages (`https://talmalek.github.io/iHerd/`).

## 2. Gameplay & Progression Requirements

| ID | Requirement | Implementation |
| :--- | :--- | :--- |
| **REQ-01** | **5 Progressive Levels**: 12, 18, 24, 30, and 36 sheep with unique fence layouts, 1–2 enclosures, and tractor paths. | `LEVELS` in [levels.ts](../src/levels.ts) |
| **REQ-02** | **Linear Level Progression (Production)**: Players progress sequentially one level at a time. Production builds disable level jumping. | `isDebugLevelSwitcherEnabled()` in [config.ts](../src/config.ts), [main.ts](../src/main.ts) |
| **REQ-03** | **Locked Dog Selection Per Run**: Players choose a shepherd dog once when starting a new game. `Next Level`, `↻ Replay`, and `Try Again` keep the locked dog (`dogLockedForRun = true`). Switching dogs requires starting a new game (`✕` Exit, `Main Menu`, or `Play From Level 1`). | `dogLockedForRun`, `startLevelPlay()` in [main.ts](../src/main.ts) |
| **REQ-04** | **Level Progress Screen**: Displays active dog avatar & name, total earned stars (`★ X / 15`), bright green tiles for passed levels (`stars > 0`), and grayed-out locked tiles for unpassed levels. No dog-selection UI and no level switching in production. | `showLevelProgressDialog()` in [main.ts](../src/main.ts), [style.css](../src/style.css) |
| **REQ-05** | **Persistent Best Stars**: Best star rating (`1–3`) per level persists in `localStorage` under `iherd_level_stars_v1`. | `loadLevelStars()`, `saveLevelStar()` in [main.ts](../src/main.ts) |
| **REQ-06** | **Per-Level Leaderboard**: Cut-the-Rope styled Top 5 table per level (Name up to 10 chars, Time, Score), up to 20 scores stored per level in IndexedDB with `localStorage` fallback. | `ScoreboardDB` in [scoreboard.ts](../src/scoreboard.ts) |

## 3. Physics, Entities & Boundaries

| ID | Requirement | Values / Implementation |
| :--- | :--- | :--- |
| **REQ-07** | **Unified Field Boundaries**: Dog, sheep, and autopilot grids share the exact same visible screen range so neither leaves the viewport and both clear the east pond corridor. | `PLAY_BOUND_X = 21.5`, `PLAY_BOUND_Z = 14.0`, sheep `edgeMargin = 0.75` ([terrain.ts](../src/terrain.ts), [entities.ts](../src/entities.ts), [autopilot.ts](../src/autopilot.ts)) |
| **REQ-08** | **Uniform Sheep Flee Physics**: Sheep react identically to all dogs based strictly on distance within `barkRange`. | `SHEEP_BARK_FLEE_FORCE = 24`, `maxSheepSpeed = 6.8` ([entities.ts](../src/entities.ts)) |
| **REQ-09** | **Dog Breed Differentiation**: Only dog-side stats vary across breeds. | Hive (`12.2` / `12.8` / `0.60s` / `1.00×` pitch), Mumu (`15.0` / `10.5` / `0.70s` / `1.18×` pitch), Goldie (`10.2` / `16.5` / `0.50s` / `0.82×` pitch) in [levels.ts](../src/levels.ts) |
| **REQ-10** | **Obstacles & Hazards**: Dogs jump field fences and are blocked by enclosure walls, pond, rocks, trees, and kennel. Sheep are blocked by all walls/fences. Moving tractor triggers dog hit & Game Over (`hitRadius = 1.35`). | [entities.ts](../src/entities.ts), [props.ts](../src/props.ts) |

## 4. UI / UX & Visual System

- **Splash CTA**: Magnetic dog-bone `Start Playing` button (`attachMagneticButton` in [ui-effects.ts](../src/ui-effects.ts)) using CSS `translate`, gated to `(pointer: fine)` and `(prefers-reduced-motion: no-preference)`. All other buttons use standard tactile hover/active motion.
- **Cut-the-Rope Theme**: Diagonal parchment `.dialog-card`, framed dog selection plaques (no `iHerd™` pill badge on character selection), lime-green active selection state, recessed stats tray, glossy specular button highlights, and `[hidden] { display: none !important; }` safety rule.
- **Victory Screen**: Golden sunburst background, 3 arched animated SVG stars, active dog medallion, glossy blue ribbon (`Excellent!` / `Great Job!` / `Level Completed!`), score/time/rating tray, inline score save form + leaderboard, and `Next Level`, `↻ Replay`, `▦ Levels` actions.
- **Origin-Aware Level Menu (Debug Only)**: Dynamic viewport-edge flipping (`positionOriginAwareMenu` in [ui-effects.ts](../src/ui-effects.ts)), `--menu-origin` scaling, `width: max-content` single-line rows, and `Escape` dismissal.
- **Responsive Mobile Layout**: Menus adapt to portrait or landscape; active gameplay locks mobile portrait viewports to `90°` / `270°` gyro-aware landscape.

## 5. Audio Requirements

| ID | Requirement | Implementation |
| :--- | :--- | :--- |
| **REQ-11** | **Gameplay-Only Audio**: Music and SFX play only during active gameplay. Exiting (`✕`), opening the intro menu, or Game Over immediately halts music, pauses/resets HTMLAudio clips, and suspends `AudioContext`. | `SoundManager.stopAll()` in [audio.ts](../src/audio.ts) |
| **REQ-12** | **Per-Dog Bark Voice**: Playback rate and volume scale per breed (`barkPitch`, `barkVolume`), including the Web Audio fallback oscillator. | `SoundManager.playBark(pitch, volume)` in [audio.ts](../src/audio.ts) |
| **REQ-13** | **Ambient Shepherd Whistles (Autopilot Only)**: Web Audio synthesized lip/pea whistle (`sine` + high-Q bandpass breath noise) plays on autopilot start and rotates across 3 quiet directional calls every `4.5–9.5s` while autopilot runs. | `SoundManager.playWhistle()` in [audio.ts](../src/audio.ts), scheduled in [main.ts](../src/main.ts) |

## 6. Build Modes, Debug Tooling & Zero-AI Autopilot

- **Dog Whistle Autopilot (`HerdingAutopilot` in [autopilot.ts](../src/autopilot.ts)) — All Builds**:
  - Available to all players via the HUD Dog Whistle icon (`#btn-autopilot`).
  - Zero AI/ML — pure 2D vector geometry on a `48 × 34` navigation grid.
  - Uses an 8-connected Dijkstra sheep flow field toward open enclosure gates, fence-unpinning wall-peel vectors, A* dog routing around walls/pond/obstacles, bounded perpendicular tractor dodging, anti-stall recovery, and aligned smart barking.
  - Throttled to `~6.6 Hz` (`0.15s` cached target, `stepDt` timers, `700` max A* expansions) to keep rendering smooth at 60 FPS.
  - Toggled explicitly via click on the whistle icon (no mouse-move override).
- **Production Builds (`import.meta.env.PROD`)**:
  - `src/config.ts` forces `isProdMode() === true` and `isDebugLevelSwitcherEnabled() === false`.
  - The Dev/Prod toggle (`🛠️ Debug` / `🚀 Prod Preview`) is dead-code eliminated by Vite/Rollup.
  - The HUD `Level` pill is static (no caret, no dropdown).
- **Development Builds (`import.meta.env.DEV`)**:
  - Bottom-right `🛠️ Debug` / `🚀 Prod Preview` toggle (or `?mode=prod` / `?mode=dev` query override) switches live between full debug tooling and production preview.
  - Debug mode enables the origin-aware HUD Level switcher and clickable passed tiles in Level Progress.

## 7. Verification & Deployment
- **Build Gate**: `npm run build` (`tsc && vite build`) must exit `0` with zero errors.
- **Prod Bundle Gate**: Verify `Prod Preview` is absent from `dist/assets/main-*.js`.
- **CI/CD**: `.github/workflows/deploy.yml` builds and deploys `dist/` to GitHub Pages on pushes to `main`.
