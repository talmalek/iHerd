import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createTerrain, getPondFactor } from './terrain';
import { createStaticEnvironment, buildEnclosures, KENNEL_POS, type WallSegment } from './props';
import { Sheepdog, Sheep, updateFlock } from './entities';
import { LEVELS, DOG_BREEDS, type LevelConfig } from './levels';
import { SoundManager } from './audio';
import { loadGameModels } from './models';
import { ScoreboardDB, calculateLevelScore, MAX_NAME_LENGTH, type ScoreEntry } from './scoreboard';
import { positionOriginAwareMenu } from './ui-effects';
import { IS_DEV_BUILD, isDebugLevelSwitcherEnabled, isProdMode, toggleProdPreview } from './config';
import { HerdingAutopilot } from './autopilot';

// DOM Elements
const container = document.getElementById('canvas-container')!;
const btnDogToggle = document.getElementById('btn-dog-toggle') as HTMLButtonElement;
const hudDogImg = document.getElementById('hud-dog-img') as HTMLImageElement;
const hudDogName = document.getElementById('hud-dog-name')!;
const btnLevelPicker = document.getElementById('btn-level-picker') as HTMLButtonElement;
const levelCaret = btnLevelPicker.querySelector('.hud-caret') as HTMLElement;
const levelMenu = document.getElementById('level-menu') as HTMLDivElement;
const hudLevel = document.getElementById('hud-level')!;
const hudHerded = document.getElementById('hud-herded')!;
const hudTime = document.getElementById('hud-time')!;
const btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
const btnAutopilot = document.getElementById('btn-autopilot') as HTMLButtonElement;
const soundMenu = document.getElementById('sound-menu') as HTMLDivElement;
const optMusic = document.getElementById('opt-music') as HTMLButtonElement;
const optBark = document.getElementById('opt-bark') as HTMLButtonElement;
const optMuteAll = document.getElementById('opt-mute-all') as HTMLButtonElement;
const btnReset = document.getElementById('btn-reset') as HTMLButtonElement;
const btnScoreboard = document.getElementById('btn-scoreboard') as HTMLButtonElement;
const btnFullscreen = document.getElementById('btn-fullscreen') as HTMLButtonElement;
const btnExit = document.getElementById('btn-exit') as HTMLButtonElement;

const splashScreen = document.getElementById('splash-screen') as HTMLElement;
const dialog = document.getElementById('game-dialog') as HTMLDialogElement;
const dialogCard = dialog.querySelector('.dialog-card') as HTMLElement;
const dialogBadge = document.getElementById('dialog-badge')!;
const victoryHero = document.getElementById('victory-hero')!;
const victoryStars = document.getElementById('victory-stars')!;
const victoryDogImg = document.getElementById('victory-dog-img') as HTMLImageElement;
const victoryRibbonText = document.getElementById('victory-ribbon-text')!;
const dialogTitle = document.getElementById('dialog-title')!;
const dialogBody = document.getElementById('dialog-body')!;
const dogPicker = document.getElementById('dog-picker')!;
const levelProgressPanel = document.getElementById('level-progress-panel')!;
const progressDogImg = document.getElementById('progress-dog-img') as HTMLImageElement;
const progressDogName = document.getElementById('progress-dog-name')!;
const progressStarTotal = document.getElementById('progress-star-total')!;
const levelProgressGrid = document.getElementById('level-progress-grid')!;
const dialogStats = document.getElementById('dialog-stats')!;
const statScore = document.getElementById('stat-score')!;
const statTime = document.getElementById('stat-time')!;
const statStars = document.getElementById('stat-stars')!;
const scoreSubmitForm = document.getElementById('score-submit-form') as HTMLFormElement;
const playerNameInput = document.getElementById('player-name-input') as HTMLInputElement;
const scoreSavedMsg = document.getElementById('score-saved-msg')!;
const victoryScoreboard = document.getElementById('victory-scoreboard')!;
const victoryBoardTitle = document.getElementById('victory-board-title')!;
const victoryScoreboardBody = document.getElementById('victory-scoreboard-body')!;
const dialogPrimary = document.getElementById('dialog-primary') as HTMLButtonElement;
const dialogSecondary = document.getElementById('dialog-secondary') as HTMLButtonElement;
const dialogTertiary = document.getElementById('dialog-tertiary') as HTMLButtonElement;

const scoreboardDialog = document.getElementById('scoreboard-dialog') as HTMLDialogElement;
const scoreboardLevelTabs = document.getElementById('scoreboard-level-tabs')!;
const scoreboardLevelHeading = document.getElementById('scoreboard-level-heading')!;
const scoreboardTableBody = document.getElementById('scoreboard-table-body')!;
const btnCloseScoreboard = document.getElementById('btn-close-scoreboard') as HTMLButtonElement;

// Scene & Renderer
const scene = new THREE.Scene();
scene.background = new THREE.Color('#f6f2ea');
scene.fog = new THREE.Fog('#f6f2ea', 95, 220);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
container.appendChild(renderer.domElement);

// Diorama Camera — locks to 90deg/270deg landscape ONLY during active mobile gameplay
const portraitMobileMQ = window.matchMedia('(orientation: portrait) and (max-width: 900px)');
let preferredLandscapeAngle: 90 | 270 = 90;

function getForcedRotation(): 0 | 90 | 270 {
  if (!portraitMobileMQ.matches) return 0;
  if (document.body.classList.contains('force-landscape')) return 90;
  if (document.body.classList.contains('force-landscape-270')) return 270;
  return 0;
}

function getViewportSize(): { width: number; height: number; rotation: 0 | 90 | 270 } {
  const rotation = getForcedRotation();
  const width = Math.max(container.clientWidth || (rotation ? window.innerHeight : window.innerWidth), 1);
  const height = Math.max(container.clientHeight || (rotation ? window.innerWidth : window.innerHeight), 1);
  return { width, height, rotation };
}

const camera = new THREE.PerspectiveCamera(31, window.innerWidth / Math.max(window.innerHeight, 1), 0.5, 260);
const baseCamPos = new THREE.Vector3(0, 48, 36);

function fitCameraToViewport(): void {
  const { width, height } = getViewportSize();
  const aspect = width / Math.max(height, 1);
  camera.aspect = aspect;
  // Ensure full playable width (±23) & height (±16) stay inside viewport on any aspect ratio
  const scale = Math.max(1, 1.48 / Math.max(aspect, 0.42));
  baseCamPos.set(0, 48 * scale, 36 * scale);
  camera.position.copy(baseCamPos);
  camera.lookAt(0, 0, -1);
  camera.updateProjectionMatrix();
}
fitCameraToViewport();

// Tilt-Shift Miniature World Post-Processing
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    varying vec2 vUv;

    void main() {
      // Subtle tilt-shift blur only at the very top & bottom edges (crisp pasture)
      float distFromCenter = abs(vUv.y - 0.52);
      float blur = smoothstep(0.36, 0.54, distFromCenter) * 1.15;

      vec2 texel = blur / uResolution;
      vec4 col = texture2D(tDiffuse, vUv) * 0.28;
      col += texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)) * 0.12;
      col += texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)) * 0.12;
      col += texture2D(tDiffuse, vUv + vec2(0.0, texel.y)) * 0.12;
      col += texture2D(tDiffuse, vUv - vec2(0.0, texel.y)) * 0.12;
      col += texture2D(tDiffuse, vUv + vec2(texel.x, texel.y)) * 0.06;
      col += texture2D(tDiffuse, vUv + vec2(-texel.x, texel.y)) * 0.06;
      col += texture2D(tDiffuse, vUv + vec2(texel.x, -texel.y)) * 0.06;
      col += texture2D(tDiffuse, vUv + vec2(-texel.x, -texel.y)) * 0.06;

      gl_FragColor = col;
    }
  `,
};

const tiltShiftPass = new ShaderPass(TiltShiftShader);
composer.addPass(tiltShiftPass);
composer.addPass(new OutputPass());

// Soft, airy afternoon lighting so valleys stay lush green without harsh dark shadows
const hemiLight = new THREE.HemisphereLight('#fffdf5', '#6ca346', 1.15);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fff5d6', 1.55);
sunLight.position.set(28, 34, -14);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 5;
sunLight.shadow.camera.far = 110;
const shadowBounds = 34;
sunLight.shadow.camera.left = -shadowBounds;
sunLight.shadow.camera.right = shadowBounds;
sunLight.shadow.camera.top = shadowBounds;
sunLight.shadow.camera.bottom = -shadowBounds;
sunLight.shadow.bias = -0.0004;
sunLight.shadow.normalBias = 0.04;
scene.add(sunLight);

// World Setup
const terrain = createTerrain(scene);
const staticEnv = createStaticEnvironment(scene);
const dog = new Sheepdog(scene);
const sound = new SoundManager();
const scoreboardDB = new ScoreboardDB();
let lastCompletedScore = 0;
let lastCompletedTimeSec = 0;

// Load sculpted CC0 GLB models asynchronously
void loadGameModels().then((models) => {
  if (models.tree) staticEnv.applyTreeModel(models.tree);
});

// Game State
let currentLevelIdx = 0;
let currentLevel: LevelConfig = LEVELS[0];
let enclosureGroup: THREE.Group | null = null;
let enclosureWalls: WallSegment[] = [];
let levelJumpableFences: WallSegment[] = [];
let activeWalls: WallSegment[] = [];
let flock: Sheep[] = [];
let flockGroup: THREE.Group | null = null;

let isPlaying = false;
let isDyingAnim = false;
let dogLockedForRun = false;
let autopilotEnabled = false;
const autopilot = new HerdingAutopilot();
let dogFollowsMouse = true;
let elapsedSec = 0;
let nextBaaTime = 4.5;
let nextWhistleTime = 0;

function setAutopilot(active: boolean): void {
  const next = active && isDebugLevelSwitcherEnabled();
  autopilotEnabled = next;
  autopilot.reset();
  btnAutopilot.setAttribute('aria-pressed', String(next));
  btnAutopilot.classList.toggle('is-active', next);
  if (next) {
    if (isPlaying && dog.kennelState !== 'active') {
      dog.wakeUp();
    }
    dog.setPaused(false);
    btnDogToggle.classList.remove('is-paused');
    container.style.cursor = 'default';
    hudDogName.textContent = `${dog.breed.name} (Auto)`;
    sound.playWhistle('start');
    nextWhistleTime = clock.elapsedTime + 4.5 + Math.random() * 4.5;
  } else {
    setDogTracking(dogFollowsMouse);
  }
}

function startLevelPlay(levelIdx: number): void {
  if (dialog.open) dialog.close();
  loadLevel(levelIdx);
  setDogTracking(true);
  isPlaying = true;
  setGameplayOrientation(true);
  sound.startMusic();
}

function setDogTracking(active: boolean): void {
  dogFollowsMouse = active;
  dog.setPaused(!active);
  btnDogToggle.classList.toggle('is-paused', !active);
  container.style.cursor = active ? 'none' : 'default';
  hudDogName.textContent = active ? dog.breed.name : `${dog.breed.name} (Paused)`;
}

// Mouse Raycasting
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2(0, 0);
const mouseTarget = new THREE.Vector2(0, 4);

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function loadLevel(index: number): void {
  currentLevelIdx = index % LEVELS.length;
  currentLevel = LEVELS[currentLevelIdx];

  // Clear previous level objects
  if (enclosureGroup) scene.remove(enclosureGroup);
  if (flockGroup) scene.remove(flockGroup);

  terrain.setPath(currentLevel.pathPoints);
  const built = buildEnclosures(scene, currentLevel.enclosures, currentLevel.fieldFences);
  enclosureGroup = built.group;
  enclosureWalls = built.walls;
  levelJumpableFences = built.jumpableFences;
  activeWalls = [...staticEnv.staticWalls, ...built.jumpableFences, ...built.walls];
  autopilot.rebuildForLevel(currentLevel.enclosures, activeWalls, enclosureWalls, staticEnv.obstacles);
  sunLight.color.set(currentLevel.sunTint);

  flockGroup = new THREE.Group();
  flock = [];

  for (const cluster of currentLevel.sheepClusters) {
    for (let i = 0; i < cluster.count; i++) {
      let sx = cluster.x;
      let sz = cluster.z;
      for (let attempt = 0; attempt < 15; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const r = Math.random() * cluster.spread;
        sx = cluster.x + Math.cos(angle) * r;
        sz = cluster.z + Math.sin(angle) * r;
        if (getPondFactor(sx, sz) > 1.25) break;
      }
      const sheep = new Sheep(sx, sz);
      flock.push(sheep);
      flockGroup.add(sheep.group);
    }
  }
  scene.add(flockGroup);

  dog.reset(currentLevel.dogStart[0], currentLevel.dogStart[1]);
  mouseTarget.set(currentLevel.dogStart[0], currentLevel.dogStart[1]);
  staticEnv.tractorStopped = false;
  isDyingAnim = false;

  elapsedSec = 0;
  hudLevel.textContent = `${currentLevel.level}`;
  hudHerded.textContent = `0 / ${flock.length}`;
  hudTime.textContent = '0:00';
}

let selectedBreedIdx = 0;

function renderDogPicker(): void {
  dogPicker.innerHTML = '';
  DOG_BREEDS.forEach((breed, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dog-card';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(idx === selectedBreedIdx));
    btn.innerHTML = `
      <img class="dog-portrait" src="${breed.imageUrl}" alt="${breed.name}" />
      <span class="dog-name">${breed.name}</span>
      <span class="dog-sub">${breed.subtitle}</span>
      <span class="dog-stat"><span>Speed</span><span>${'●'.repeat(breed.speedRating)}${'○'.repeat(5 - breed.speedRating)}</span></span>
      <span class="dog-stat"><span>Bark</span><span>${'●'.repeat(breed.barkRating)}${'○'.repeat(5 - breed.barkRating)}</span></span>
    `;
    btn.onclick = () => {
      selectedBreedIdx = idx;
      dog.applyBreed(breed);
      hudDogImg.src = breed.imageUrl.replace('.jpg', '-cutout.png');
      hudDogName.textContent = breed.name;
      renderDogPicker();
    };
    dogPicker.appendChild(btn);
  });
}

function renderScoreRows(tbody: HTMLElement, entries: ScoreEntry[], highlightId?: number): void {
  tbody.innerHTML = '';
  if (entries.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3;
    td.className = 'ctr-table__empty';
    td.textContent = 'No scores yet for this level.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  entries.forEach((entry, idx) => {
    const tr = document.createElement('tr');
    if (highlightId !== undefined && entry.id === highlightId) {
      tr.className = 'is-new-score';
    }

    const nameTd = document.createElement('td');
    const rankSpan = document.createElement('span');
    rankSpan.className = `ctr-rank-pill${idx < 3 ? ` ctr-rank-pill--${idx + 1}` : ''}`;
    rankSpan.textContent = String(idx + 1);
    nameTd.appendChild(rankSpan);
    nameTd.appendChild(document.createTextNode(entry.name));

    const timeTd = document.createElement('td');
    timeTd.className = 'ctr-table__time-cell';
    timeTd.textContent = entry.timeSec !== undefined ? formatTime(entry.timeSec) : '—';

    const scoreTd = document.createElement('td');
    scoreTd.textContent = entry.score.toLocaleString();

    tr.appendChild(nameTd);
    tr.appendChild(timeTd);
    tr.appendChild(scoreTd);
    tbody.appendChild(tr);
  });
}

async function refreshVictoryScoreboard(level: number, highlightId?: number): Promise<void> {
  victoryBoardTitle.textContent = `Level ${level} Top Scores`;
  const entries = await scoreboardDB.getScoresForLevel(level);
  renderScoreRows(victoryScoreboardBody, entries, highlightId);
}

async function renderStandaloneScoreboard(level: number): Promise<void> {
  const lvlCfg = LEVELS.find((l) => l.level === level);
  scoreboardLevelHeading.textContent = lvlCfg ? `Level ${lvlCfg.level}: ${lvlCfg.title}` : `Level ${level}`;

  scoreboardLevelTabs.innerHTML = '';
  for (const lvl of LEVELS) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'level-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(lvl.level === level));
    tab.textContent = `Lvl ${lvl.level}`;
    tab.onclick = () => {
      void renderStandaloneScoreboard(lvl.level);
    };
    scoreboardLevelTabs.appendChild(tab);
  }

  const entries = await scoreboardDB.getScoresForLevel(level);
  renderScoreRows(scoreboardTableBody, entries);
}

function setGameplayOrientation(active: boolean): void {
  const ori = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
    unlock?: () => void;
  };
  if (active) {
    if (portraitMobileMQ.matches && ori?.lock) {
      void ori.lock('landscape').catch(() => {});
    }
  } else {
    try {
      ori?.unlock?.();
    } catch {
      // Ignore unsupported unlock
    }
  }
  scheduleResizeSync();
}

const STORAGE_STARS_KEY = 'iherd_level_stars_v1';

function loadLevelStars(): Record<number, number> {
  try {
    const raw = window.localStorage.getItem(STORAGE_STARS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const lvl = Number(k);
      const stars = Number(v);
      if (Number.isFinite(lvl) && Number.isFinite(stars)) {
        out[lvl] = Math.max(0, Math.min(3, Math.round(stars)));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveLevelStar(level: number, stars: number): void {
  try {
    const current = loadLevelStars();
    const clamped = Math.max(0, Math.min(3, Math.round(stars)));
    if ((current[level] ?? 0) >= clamped) return;
    current[level] = clamped;
    window.localStorage.setItem(STORAGE_STARS_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function renderVictoryStars(earned: number): void {
  victoryStars.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const isEarned = i < earned;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('ctr-star');
    if (i === 1) svg.classList.add('ctr-star--center');
    if (isEarned) {
      svg.classList.add('is-earned');
      svg.style.setProperty('--star-delay', `${i * 110}ms`);
    }
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M32 4 L40.5 21.5 L59.8 24.2 L45.8 37.8 L49.2 57 L32 47.9 L14.8 57 L18.2 37.8 L4.2 24.2 L23.5 21.5 Z',
    );
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    victoryStars.appendChild(svg);
  }
}

let levelProgressReturnToVictory = false;

function showLevelProgressDialog(returnToVictory: boolean): void {
  levelProgressReturnToVictory = returnToVictory;
  isPlaying = false;
  setGameplayOrientation(false);
  dialogCard.classList.remove('dialog-card--victory');
  dialogCard.classList.add('dialog-card--progress');
  dialogBadge.hidden = true;
  victoryHero.hidden = true;
  dogPicker.hidden = true;
  dialogStats.hidden = true;
  scoreSubmitForm.hidden = true;
  scoreSavedMsg.hidden = true;
  victoryScoreboard.hidden = true;
  levelProgressPanel.hidden = false;

  dialogTitle.textContent = 'Level Progress';
  dialogBody.textContent = 'Your journey across the pastures. Pass each level to unlock the next!';

  progressDogImg.src = dog.breed.imageUrl.replace('.jpg', '-cutout.png');
  progressDogImg.alt = dog.breed.name;
  progressDogName.textContent = dog.breed.name;

  const starsMap = loadLevelStars();
  let totalEarned = 0;
  for (const lvl of LEVELS) {
    totalEarned += starsMap[lvl.level] ?? 0;
  }
  progressStarTotal.textContent = `★ ${totalEarned} / ${LEVELS.length * 3}`;

  const canSwitchLevels = isDebugLevelSwitcherEnabled();
  levelProgressGrid.innerHTML = '';
  LEVELS.forEach((lvl, idx) => {
    const earned = starsMap[lvl.level] ?? 0;
    const isPassed = earned > 0;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'ctr-level-tile';

    if (!isPassed) {
      tile.classList.add('ctr-level-tile--locked');
      tile.disabled = true;
      tile.setAttribute('aria-label', `Level ${lvl.level}: ${lvl.title}, locked`);
    } else {
      if (earned === 3) tile.classList.add('ctr-level-tile--mastered');
      if (!canSwitchLevels) {
        tile.classList.add('ctr-level-tile--readonly');
        tile.disabled = true;
      }
      tile.setAttribute('aria-label', `Level ${lvl.level}: ${lvl.title}, ${earned} of 3 stars`);
    }

    const num = document.createElement('span');
    num.className = 'ctr-level-tile__num';
    num.textContent = String(lvl.level);
    tile.appendChild(num);

    const starsRow = document.createElement('span');
    starsRow.className = 'ctr-level-tile__stars';
    starsRow.setAttribute('aria-hidden', 'true');
    for (let s = 0; s < 3; s++) {
      const st = document.createElement('span');
      st.className = `ctr-mini-star${s < earned ? ' is-earned' : ''}`;
      st.textContent = '★';
      starsRow.appendChild(st);
    }
    tile.appendChild(starsRow);

    if (isPassed && canSwitchLevels) {
      tile.addEventListener('click', () => {
        startLevelPlay(idx);
      });
    }

    levelProgressGrid.appendChild(tile);
  });

  dialogPrimary.textContent = returnToVictory ? 'Back' : 'Close';
  dialogPrimary.onclick = () => {
    if (returnToVictory) {
      showVictoryDialog();
    } else {
      dialog.close();
      showIntroDialog();
    }
  };
  dialogSecondary.hidden = true;
  dialogTertiary.hidden = true;

  if (!dialog.open) dialog.showModal();
}

function showIntroDialog(): void {
  isPlaying = false;
  setAutopilot(false);
  setGameplayOrientation(false);
  sound.stopAll();
  dialogCard.classList.remove('dialog-card--victory', 'dialog-card--progress');
  dialogBadge.hidden = true;
  victoryHero.hidden = true;
  levelProgressPanel.hidden = true;
  dialogTitle.textContent = `Level ${currentLevel.level}: ${currentLevel.title}`;
  if (!dogLockedForRun) {
    dialogBody.textContent =
      'Choose your sheepdog below, then guide it with the mouse to herd every sheep into the enclosed pen.';
    dogPicker.hidden = false;
    renderDogPicker();
  } else {
    dialogBody.textContent =
      'Guide your sheepdog with the mouse to herd every sheep into the enclosed pen.';
    dogPicker.hidden = true;
  }
  dialogStats.hidden = true;
  scoreSubmitForm.hidden = true;
  scoreSavedMsg.hidden = true;
  victoryScoreboard.hidden = true;
  dialogPrimary.textContent = 'Start Herding';
  dialogPrimary.onclick = () => {
    sound.unlock();
    if (!dogLockedForRun) {
      const chosen = DOG_BREEDS[selectedBreedIdx];
      dog.applyBreed(chosen);
      hudDogImg.src = chosen.imageUrl.replace('.jpg', '-cutout.png');
      hudDogName.textContent = chosen.name;
      dogLockedForRun = true;
    }
    dialog.close();
    setDogTracking(true);
    isPlaying = true;
    setGameplayOrientation(true);
    sound.startMusic();
  };
  dialogSecondary.hidden = false;
  dialogSecondary.textContent = '🏆 Scoreboard';
  dialogSecondary.onclick = () => {
    void renderStandaloneScoreboard(currentLevel.level);
    if (!scoreboardDialog.open) scoreboardDialog.showModal();
  };
  dialogTertiary.hidden = true;
  if (!dialog.open) dialog.showModal();
}

function showGameOverDialog(): void {
  isPlaying = false;
  setAutopilot(false);
  setGameplayOrientation(false);
  sound.stopAll();
  setDogTracking(false);
  dialogCard.classList.remove('dialog-card--victory', 'dialog-card--progress');
  victoryHero.hidden = true;
  levelProgressPanel.hidden = true;
  dogPicker.hidden = true;
  dialogStats.hidden = true;
  scoreSubmitForm.hidden = true;
  scoreSavedMsg.hidden = true;
  victoryScoreboard.hidden = true;
  dialogTertiary.hidden = true;

  dialogBadge.hidden = false;
  dialogBadge.textContent = 'Game Over';
  dialogTitle.textContent = 'Watch Out for the Tractor!';
  dialogBody.textContent = `${dog.breed.name} got caught in the tractor's path on the dirt road. Stay clear when it drives by!`;

  dialogPrimary.textContent = 'Try Again';
  dialogPrimary.onclick = () => {
    startLevelPlay(currentLevelIdx);
  };

  dialogSecondary.hidden = false;
  dialogSecondary.textContent = 'Main Menu';
  dialogSecondary.onclick = () => {
    dogLockedForRun = false;
    dialog.close();
    loadLevel(0);
    showIntroDialog();
  };

  if (!dialog.open) dialog.showModal();
}

function showVictoryDialog(): void {
  isPlaying = false;
  setAutopilot(false);
  setGameplayOrientation(false);
  sound.stopMusic();
  dogPicker.hidden = true;
  levelProgressPanel.hidden = true;
  sound.playVictory();

  const starCount = elapsedSec <= currentLevel.parTimeSec ? 3 : elapsedSec <= currentLevel.parTimeSec * 1.45 ? 2 : 1;
  const stars = starCount === 3 ? '★★★' : starCount === 2 ? '★★☆' : '★☆☆';
  saveLevelStar(currentLevel.level, starCount);

  const hasNext = currentLevelIdx < LEVELS.length - 1;
  lastCompletedScore = calculateLevelScore(elapsedSec, currentLevel.parTimeSec, flock.length);
  lastCompletedTimeSec = elapsedSec;

  dialogCard.classList.remove('dialog-card--progress');
  dialogCard.classList.add('dialog-card--victory');
  dialogBadge.hidden = true;
  victoryHero.hidden = false;
  victoryDogImg.src = dog.breed.imageUrl.replace('.jpg', '-cutout.png');
  victoryDogImg.alt = dog.breed.name;
  victoryRibbonText.textContent =
    starCount === 3 ? 'Excellent!' : starCount === 2 ? 'Great Job!' : 'Level Completed!';
  renderVictoryStars(starCount);

  dialogTitle.textContent = `${currentLevel.title}`;
  dialogBody.textContent = hasNext
    ? 'Every sheep is safely inside the enclosure. Ready for the next pasture?'
    : 'Master sheepdog! You herded every flock across all pastures.';

  statScore.textContent = lastCompletedScore.toLocaleString();
  statTime.textContent = formatTime(elapsedSec);
  statStars.textContent = stars;
  dialogStats.hidden = false;

  playerNameInput.value = '';
  playerNameInput.maxLength = MAX_NAME_LENGTH;
  scoreSubmitForm.hidden = false;
  scoreSavedMsg.hidden = true;
  victoryScoreboard.hidden = false;
  void refreshVictoryScoreboard(currentLevel.level);

  dialogPrimary.textContent = hasNext ? 'Next Level' : 'Play From Level 1';
  dialogPrimary.onclick = () => {
    if (hasNext) {
      startLevelPlay(currentLevelIdx + 1);
    } else {
      dogLockedForRun = false;
      dialog.close();
      loadLevel(0);
      showIntroDialog();
    }
  };

  dialogSecondary.hidden = false;
  dialogSecondary.textContent = '↻ Replay';
  dialogSecondary.onclick = () => {
    startLevelPlay(currentLevelIdx);
  };

  dialogTertiary.hidden = false;
  dialogTertiary.textContent = '▦ Levels';
  dialogTertiary.onclick = () => {
    showLevelProgressDialog(true);
  };

  if (!dialog.open) dialog.showModal();
}

// Input Listeners (maps pointer coordinates for 0deg, 90deg, and 270deg gameplay orientations)
function updatePointerFromEvent(e: PointerEvent): void {
  const { width, height, rotation } = getViewportSize();
  let localX = e.clientX;
  let localY = e.clientY;
  if (rotation === 90) {
    localX = e.clientY;
    localY = window.innerWidth - e.clientX;
  } else if (rotation === 270) {
    localX = window.innerHeight - e.clientY;
    localY = e.clientX;
  }
  pointerNDC.x = (localX / Math.max(width, 1)) * 2 - 1;
  pointerNDC.y = -(localY / Math.max(height, 1)) * 2 + 1;

  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObject(terrain.mesh);
  if (hits.length > 0) {
    mouseTarget.set(hits[0].point.x, hits[0].point.z);
  }
}

window.addEventListener('pointermove', updatePointerFromEvent);

function handleBark(): void {
  sound.unlock();
  if (!isPlaying) return;
  if (dog.triggerBark()) {
    sound.playBark(dog.breed.barkPitch, dog.breed.barkVolume);
  }
}

window.addEventListener('dblclick', (e) => {
  if (!isPlaying || (e.target as HTMLElement).closest('button, dialog')) return;
  if (mouseTarget.distanceTo(KENNEL_POS) < 2.2) {
    dog.sendToKennel();
  }
});

window.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('button, dialog')) return;
  updatePointerFromEvent(e);
  if (dog.kennelState !== 'active' && mouseTarget.distanceTo(KENNEL_POS) >= 2.2) {
    dog.wakeUp();
  }
  handleBark();
});

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement | null)?.closest('input, textarea')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    handleBark();
  } else if (e.code === 'Escape') {
    if (levelMenu.dataset.open === 'true') {
      e.preventDefault();
      closeLevelMenu();
      btnLevelPicker.focus();
    } else if (isPlaying) {
      setDogTracking(false);
    }
  }
});

scoreSubmitForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const cleanName = playerNameInput.value.trim().slice(0, MAX_NAME_LENGTH);
  if (!cleanName) {
    playerNameInput.focus();
    return;
  }
  void scoreboardDB.addScore(currentLevel.level, cleanName, lastCompletedScore, lastCompletedTimeSec).then((saved) => {
    scoreSubmitForm.hidden = true;
    scoreSavedMsg.hidden = false;
    void refreshVictoryScoreboard(currentLevel.level, saved.id);
  });
});

btnScoreboard.addEventListener('click', () => {
  if (isPlaying) setDogTracking(false);
  void renderStandaloneScoreboard(currentLevel.level);
  if (!scoreboardDialog.open) scoreboardDialog.showModal();
});

btnCloseScoreboard.addEventListener('click', () => {
  scoreboardDialog.close();
  if (isPlaying) setDogTracking(true);
});

scoreboardDialog.addEventListener('close', () => {
  if (isPlaying && !dialog.open) {
    setDogTracking(true);
  }
});

btnDogToggle.addEventListener('click', () => {
  if (!isPlaying) return;
  setDogTracking(true);
});

function syncSoundUI(): void {
  optMusic.textContent = sound.musicEnabled ? '🎵 Music: On' : '🎵 Music: Muted';
  optBark.textContent = sound.sfxEnabled ? '🐕 Bark & SFX: On' : '🐕 Bark & SFX: Muted';
  const allMuted = !sound.musicEnabled && !sound.sfxEnabled;
  optMuteAll.textContent = allMuted ? '🔊 Unmute All' : '🔇 Mute Everything';
  btnSound.textContent = allMuted ? '🔇' : '🔊';
}

btnSound.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = !soundMenu.hidden;
  soundMenu.hidden = isOpen;
  closeLevelMenu();
  btnSound.setAttribute('aria-expanded', String(!isOpen));
  container.style.cursor = !isOpen || !dogFollowsMouse ? 'default' : 'none';
  syncSoundUI();
});

optMusic.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.musicEnabled = !sound.musicEnabled;
  if (sound.musicEnabled && isPlaying) sound.startMusic();
  else sound.stopMusic();
  syncSoundUI();
});

optBark.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.sfxEnabled = !sound.sfxEnabled;
  syncSoundUI();
});

optMuteAll.addEventListener('click', (e) => {
  e.stopPropagation();
  const allMuted = !sound.musicEnabled && !sound.sfxEnabled;
  sound.musicEnabled = allMuted;
  sound.sfxEnabled = allMuted;
  if (sound.musicEnabled && isPlaying) sound.startMusic();
  else sound.stopMusic();
  syncSoundUI();
});

// Origin-Aware Debug Level Switcher Menu
let levelMenuCloseTimer: number | null = null;

function applyBuildModeUI(): void {
  const debugEnabled = isDebugLevelSwitcherEnabled();
  btnAutopilot.hidden = !debugEnabled;
  if (!debugEnabled) {
    if (autopilotEnabled) setAutopilot(false);
    closeLevelMenu();
    btnLevelPicker.disabled = true;
    btnLevelPicker.classList.remove('hud-pill--btn');
    btnLevelPicker.removeAttribute('title');
    btnLevelPicker.setAttribute('aria-expanded', 'false');
    levelCaret.hidden = true;
  } else {
    btnLevelPicker.disabled = false;
    btnLevelPicker.classList.add('hud-pill--btn');
    btnLevelPicker.title = 'Jump to level (debug)';
    levelCaret.hidden = false;
  }
}

btnAutopilot.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!isDebugLevelSwitcherEnabled()) return;
  sound.unlock();
  setAutopilot(!autopilotEnabled);
});

function openLevelMenu(): void {
  if (!isDebugLevelSwitcherEnabled()) return;
  if (levelMenuCloseTimer !== null) {
    window.clearTimeout(levelMenuCloseTimer);
    levelMenuCloseTimer = null;
  }
  soundMenu.hidden = true;
  btnSound.setAttribute('aria-expanded', 'false');
  levelMenu.hidden = false;
  levelMenu.dataset.open = 'false';
  positionOriginAwareMenu(btnLevelPicker, levelMenu);
  btnLevelPicker.setAttribute('aria-expanded', 'true');
  container.style.cursor = 'default';
  window.requestAnimationFrame(() => {
    if (!levelMenu.hidden) {
      levelMenu.dataset.open = 'true';
    }
  });
}

function closeLevelMenu(): void {
  if (levelMenu.hidden && levelMenu.dataset.open !== 'true') return;
  levelMenu.dataset.open = 'false';
  btnLevelPicker.setAttribute('aria-expanded', 'false');
  if (dogFollowsMouse && soundMenu.hidden) {
    container.style.cursor = 'none';
  }
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) {
    levelMenu.hidden = true;
    return;
  }
  if (levelMenuCloseTimer !== null) {
    window.clearTimeout(levelMenuCloseTimer);
  }
  levelMenuCloseTimer = window.setTimeout(() => {
    levelMenuCloseTimer = null;
    if (levelMenu.dataset.open !== 'true') {
      levelMenu.hidden = true;
    }
  }, 190);
}

LEVELS.forEach((lvl, idx) => {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'sound-opt';
  item.textContent = `Level ${lvl.level}: ${lvl.title} (${lvl.sheepCount})`;
  item.addEventListener('click', (e) => {
    e.stopPropagation();
    closeLevelMenu();
    loadLevel(idx);
    setDogTracking(true);
    isPlaying = true;
    setGameplayOrientation(true);
    sound.startMusic();
  });
  levelMenu.appendChild(item);
});

btnLevelPicker.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!isDebugLevelSwitcherEnabled()) return;
  if (levelMenu.dataset.open === 'true') {
    closeLevelMenu();
  } else {
    openLevelMenu();
  }
});

applyBuildModeUI();

if (IS_DEV_BUILD) {
  const devToggle = document.createElement('button');
  devToggle.id = 'btn-dev-mode';
  devToggle.type = 'button';
  devToggle.className = 'dev-mode-toggle';
  const syncDevToggle = (): void => {
    const prod = isProdMode();
    devToggle.classList.toggle('is-prod', prod);
    devToggle.textContent = prod ? '🚀 Prod Preview' : '🛠️ Debug';
    devToggle.title = 'Toggle between Debug mode and Production-ready preview (dev builds only)';
  };
  syncDevToggle();
  devToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleProdPreview();
    syncDevToggle();
    applyBuildModeUI();
    if (dialog.open && !levelProgressPanel.hidden) {
      showLevelProgressDialog(levelProgressReturnToVictory);
    }
  });
  document.body.appendChild(devToggle);
}

window.addEventListener('click', (e) => {
  if (!soundMenu.hidden && !(e.target as HTMLElement).closest('.sound-menu-wrap')) {
    soundMenu.hidden = true;
    btnSound.setAttribute('aria-expanded', 'false');
    if (dogFollowsMouse) container.style.cursor = 'none';
  }
  if (levelMenu.dataset.open === 'true' && !(e.target as HTMLElement).closest('.sound-menu-wrap')) {
    closeLevelMenu();
  }
});

btnReset.addEventListener('click', () => {
  loadLevel(currentLevelIdx);
  setDogTracking(true);
  isPlaying = true;
  sound.startMusic();
});

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen?.();
  } else {
    void document.exitFullscreen?.();
  }
});

function showSplashScreen(): void {
  if (dialog.open) dialog.close();
  splashScreen.hidden = false;
  requestAnimationFrame(() => {
    splashScreen.classList.remove('is-hiding');
  });
}

btnExit.addEventListener('click', () => {
  isPlaying = false;
  isDyingAnim = false;
  dogLockedForRun = false;
  setAutopilot(false);
  setGameplayOrientation(false);
  closeLevelMenu();
  soundMenu.hidden = true;
  btnSound.setAttribute('aria-expanded', 'false');
  if (scoreboardDialog.open) scoreboardDialog.close();
  sound.stopAll();
  setDogTracking(false);
  loadLevel(0);
  showSplashScreen();
});

function handleViewportResize(): void {
  const lockGameplayPortrait = (isPlaying || isDyingAnim) && portraitMobileMQ.matches;
  document.body.classList.toggle('force-landscape', lockGameplayPortrait && preferredLandscapeAngle === 90);
  document.body.classList.toggle('force-landscape-270', lockGameplayPortrait && preferredLandscapeAngle === 270);

  const { width, height } = getViewportSize();
  fitCameraToViewport();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height, false);
  composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  composer.setSize(width, height);
  tiltShiftPass.uniforms.uResolution.value.set(width, height);
}

function scheduleResizeSync(): void {
  handleViewportResize();
  requestAnimationFrame(handleViewportResize);
  window.setTimeout(handleViewportResize, 150);
  window.setTimeout(handleViewportResize, 350);
}

// Use phone gyro (gamma tilt) to pick 90deg vs 270deg while playing on portrait mobile
window.addEventListener('deviceorientation', (e) => {
  if (!(isPlaying || isDyingAnim) || !portraitMobileMQ.matches || e.gamma === null) return;
  if (e.gamma > 25 && preferredLandscapeAngle !== 270) {
    preferredLandscapeAngle = 270;
    scheduleResizeSync();
  } else if (e.gamma < -25 && preferredLandscapeAngle !== 90) {
    preferredLandscapeAngle = 90;
    scheduleResizeSync();
  }
});

window.addEventListener('resize', scheduleResizeSync);
portraitMobileMQ.addEventListener('change', scheduleResizeSync);
window.addEventListener('orientationchange', scheduleResizeSync);
window.visualViewport?.addEventListener('resize', scheduleResizeSync);

scheduleResizeSync();

// Initialize
loadLevel(0);

export function openMainMenu(): void {
  dogLockedForRun = false;
  sound.unlock();
  showIntroDialog();
}

// Main Loop
const clock = new THREE.Clock();

function animate(): void {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const totalTime = clock.elapsedTime;

  terrain.updateWater(totalTime);
  staticEnv.update(dt);

  // Subtle diorama camera parallax
  camera.position.x = THREE.MathUtils.lerp(camera.position.x, baseCamPos.x + pointerNDC.x * 2.2, dt * 2.5);
  camera.position.z = THREE.MathUtils.lerp(camera.position.z, baseCamPos.z - pointerNDC.y * 1.6, dt * 2.5);
  camera.lookAt(0, 0, -1);

  if (isPlaying) {
    elapsedSec += dt;
    hudTime.textContent = formatTime(elapsedSec);

    if (autopilotEnabled) {
      const cmd = autopilot.update(dt, flock, dog, staticEnv.tractorPos);
      dog.update(dt, cmd.target, enclosureWalls, levelJumpableFences, staticEnv.obstacles);
      if (cmd.shouldBark) {
        handleBark();
      }
    } else {
      const dogTarget = dogFollowsMouse ? mouseTarget : dog.pos;
      dog.update(dt, dogTarget, enclosureWalls, levelJumpableFences, staticEnv.obstacles);
    }

    const herded = updateFlock(
      flock,
      dog,
      currentLevel.enclosures,
      activeWalls,
      staticEnv.obstacles,
      staticEnv.tractorPos,
      dt,
      () => {
        sound.playPenChime();
      },
    );

    // Trigger tractor hit + dog angel ascending animation if tractor hits the active dog
    if (staticEnv.tractorPos && dog.kennelState === 'active' && dog.pos.distanceTo(staticEnv.tractorPos) < 1.35) {
      isPlaying = false;
      isDyingAnim = true;
      staticEnv.tractorStopped = true;
      sound.stopMusic();
      setDogTracking(false);
      dog.triggerHitByTractor();
    }

    hudHerded.textContent = `${herded} / ${flock.length}`;

    // Natural sporadic ambient sheep sounds (randomized 6-14s interval)
    if (totalTime >= nextBaaTime) {
      nextBaaTime = totalTime + 6.5 + Math.random() * 7.5;
      sound.playBaa();
    }

    // Faint farmer whistle commands periodically while autopilot is active
    if (autopilotEnabled && totalTime >= nextWhistleTime) {
      nextWhistleTime = totalTime + 4.5 + Math.random() * 5.0;
      sound.playWhistle('command');
    }

    if (herded === flock.length && flock.length > 0) {
      showVictoryDialog();
    }
  } else if (isDyingAnim) {
    dog.updateHitAnimation(dt);
    if (dog.hitTimer >= 2.2) {
      isDyingAnim = false;
      showGameOverDialog();
    }
  }

  composer.render();
}

animate();
