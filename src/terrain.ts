import * as THREE from 'three';

export const WORLD_SIZE = 150;
export const PLAY_BOUND_X = 21.5;
export const PLAY_BOUND_Z = 14.0;

export const POND_CENTER = new THREE.Vector2(12, 5.5);
export const POND_RADIUS = 4.6;

// Winding dirt path extending cleanly past both screen edges (updated per level)
export let PATH_CURVE = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-48, 0, 12),
  new THREE.Vector3(-32, 0, 6),
  new THREE.Vector3(-18, 0, -2),
  new THREE.Vector3(-4, 0, 1.5),
  new THREE.Vector3(7, 0, -5),
  new THREE.Vector3(16, 0, -13),
  new THREE.Vector3(32, 0, -19),
  new THREE.Vector3(48, 0, -25),
]);

let PATH_SAMPLES = PATH_CURVE.getPoints(130);

export function distanceToPath(x: number, z: number): number {
  let minD2 = Infinity;
  for (let i = 0; i < PATH_SAMPLES.length; i++) {
    const p = PATH_SAMPLES[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

export function getPondFactor(x: number, z: number): number {
  const dx = (x - POND_CENTER.x) / 1.18;
  const dz = (z - POND_CENTER.y) / 0.92;
  const angle = Math.atan2(dz, dx);
  const wobble = 1 + 0.14 * Math.sin(angle * 2 + 0.8) + 0.08 * Math.cos(angle * 3 - 0.5);
  return Math.sqrt(dx * dx + dz * dz) / (POND_RADIUS * wobble);
}

function getBaseHillHeight(x: number, z: number): number {
  // Gentle, shallow multi-octave rolling hills with natural crests and valleys across the pasture
  return (
    Math.sin(x * 0.11 + 0.5) * Math.cos(z * 0.12 - 0.4) * 2.45 +
    Math.sin(x * 0.055 - z * 0.065 + 1.1) * 1.65 +
    Math.cos(x * 0.21 + z * 0.18) * 0.48
  );
}

export const POND_SURFACE_Y = getBaseHillHeight(POND_CENTER.x, POND_CENTER.y) - 0.12;

export function getTerrainHeight(x: number, z: number): number {
  let h = getBaseHillHeight(x, z);

  // Carve pond basin relative to the local hill height so water fills 100% of the pond
  const pondDist = getPondFactor(x, z);
  if (pondDist < 1.35) {
    const t = Math.max(0, 1 - pondDist / 1.35);
    const smooth = t * t * (3 - 2 * t);
    const rimY = POND_SURFACE_Y + 0.14;
    const basinTarget =
      pondDist < 1.0
        ? THREE.MathUtils.lerp(POND_SURFACE_Y - 0.72, POND_SURFACE_Y - 0.04, pondDist * pondDist)
        : rimY;
    h = THREE.MathUtils.lerp(h, basinTarget, smooth);
  }

  return h;
}

export function getTerrainNormal(x: number, z: number): THREE.Vector3 {
  const eps = 0.25;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
}

function createPainterlyGrassTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;

  // Color variation + fine grass blade strokes
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;
  cCtx.fillStyle = '#e8eee0';
  cCtx.fillRect(0, 0, size, size);

  // Soft organic mottling
  for (let i = 0; i < 180; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 16 + Math.random() * 44;
    const g = cCtx.createRadialGradient(x, y, 0, x, y, r);
    const light = Math.random() > 0.5;
    g.addColorStop(0, light ? 'rgba(255,255,235,0.14)' : 'rgba(130,155,115,0.14)');
    g.addColorStop(1, 'rgba(232,238,224,0)');
    cCtx.fillStyle = g;
    cCtx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Fine directional grass strokes
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 3 + Math.random() * 6;
    const v = 205 + Math.floor(Math.random() * 45);
    cCtx.strokeStyle = `rgba(${v - 12},${v},${v - 20},0.32)`;
    cCtx.lineWidth = 1;
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + (Math.random() - 0.5) * 2.5, y - len);
    cCtx.stroke();
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 14);
  map.colorSpace = THREE.SRGBColorSpace;

  // Bump map for soft turf micro-relief
  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 95 + Math.floor(Math.random() * 70);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, 2, 3);
  }

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(14, 14);

  return { map, bump };
}

export interface TerrainObjects {
  mesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  setPath: (points: Array<[number, number]>) => void;
  updateWater: (time: number) => void;
}

export function createTerrain(scene: THREE.Scene): TerrainObjects {
  const segments = 180;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  // Subtle, lush sunlit greens (no dark valleys)
  const cValley = new THREE.Color('#4e963d');
  const cMid = new THREE.Color('#6fb341');
  const cHill = new THREE.Color('#9ecc4e');
  const cPath = new THREE.Color('#d2c29d');
  const cBank = new THREE.Color('#5a8744');
  const tmp = new THREE.Color();

  const paintTerrainColors = () => {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = pos.getY(i);

      const hNorm = THREE.MathUtils.clamp((y + 2.2) / 5.2, 0, 1);
      if (hNorm < 0.5) {
        tmp.lerpColors(cValley, cMid, hNorm * 2);
      } else {
        tmp.lerpColors(cMid, cHill, (hNorm - 0.5) * 2);
      }

      const cloudShadow = Math.sin(x * 0.065 + z * 0.055 - 0.8) * 0.025;
      const patch =
        Math.sin(x * 0.19 + 0.5) * Math.cos(z * 0.17 - 0.4) * 0.022 +
        cloudShadow;
      tmp.offsetHSL(patch * 0.25, 0.01, patch);

      const dPath = distanceToPath(x, z);
      if (dPath < 0.88) {
        const pt = 1 - THREE.MathUtils.smoothstep(dPath, 0.32, 0.88);
        tmp.lerp(cPath, pt * 0.92);
      }

      const pondDist = getPondFactor(x, z);
      if (pondDist < 1.06) {
        const bt = 1 - THREE.MathUtils.smoothstep(pondDist, 0.94, 1.06);
        tmp.lerp(cBank, bt * 0.38);
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    const attr = geo.attributes.color as THREE.BufferAttribute | undefined;
    if (attr) {
      attr.needsUpdate = true;
    } else {
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
  };

  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, getTerrainHeight(pos.getX(i), pos.getZ(i)));
  }
  paintTerrainColors();
  geo.computeVertexNormals();

  const { map, bump } = createPainterlyGrassTextures();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map,
    bumpMap: bump,
    bumpScale: 0.14,
    roughness: 0.94,
    metalness: 0.0,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  scene.add(mesh);

  // Custom GLSL realistic lake water with depth gradient, ripples, sun glints & soft shore
  const waterGeo = new THREE.PlaneGeometry(POND_RADIUS * 2.75, POND_RADIUS * 2.25, 48, 48);
  waterGeo.rotateX(-Math.PI / 2);

  const waterUniforms = {
    uTime: { value: 0 },
    uDeepColor: { value: new THREE.Color('#4ca2b8') },
    uShallowColor: { value: new THREE.Color('#95dce0') },
    uFoamColor: { value: new THREE.Color('#effaf8') },
    uSunColor: { value: new THREE.Color('#fff9e6') },
  };

  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vLocalPos = position.xz;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFoamColor;
      uniform vec3 uSunColor;
      varying vec2 vLocalPos;
      varying vec3 vWorldPos;

      float pondFactor(vec2 p) {
        vec2 d = vec2(p.x / 1.18, p.y / 0.92);
        float ang = atan(d.y, d.x);
        float wobble = 1.0 + 0.14 * sin(ang * 2.0 + 0.8) + 0.08 * cos(ang * 3.0 - 0.5);
        return length(d) / (${POND_RADIUS.toFixed(2)} * wobble);
      }

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float f = pondFactor(vLocalPos);
        if (f > 1.04) discard;

        // Smooth organic wind ripples (no grid dots)
        float n1 = noise(vLocalPos * 0.75 + vec2(uTime * 0.18, uTime * 0.12));
        float n2 = noise(vLocalPos * 1.45 - vec2(uTime * 0.14, -uTime * 0.2));
        float ripple = n1 * 0.65 + n2 * 0.35;

        // Depth-based color gradient
        float depth = clamp(1.0 - f, 0.0, 1.0);
        vec3 col = mix(uShallowColor, uDeepColor, smoothstep(0.05, 0.72, depth));

        // Soft organic sky reflection & gentle sheen across the pond
        float sheen = smoothstep(0.45, 0.85, ripple) * 0.14;
        float skyGrad = smoothstep(-3.0, 3.5, vLocalPos.x * 0.5 - vLocalPos.y * 0.6) * 0.12;
        col = mix(col, uSunColor, (sheen + skyGrad) * smoothstep(0.1, 0.6, depth));

        // Gentle shoreline foam & soft alpha feather (translucent so koi fish are visible)
        float foam = smoothstep(0.90, 0.98, f) * (1.0 - smoothstep(0.98, 1.03, f));
        col = mix(col, uFoamColor, foam * 0.35);
        float alpha = (1.0 - smoothstep(0.94, 1.04, f)) * mix(0.42, 0.68, smoothstep(0.0, 0.55, depth));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const WATER_Y = POND_SURFACE_Y;
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(POND_CENTER.x, WATER_Y, POND_CENTER.y);
  waterMesh.renderOrder = 2;
  scene.add(waterMesh);

  // Swimming Koi Fish beneath the clear pond surface
  interface KoiFish {
    group: THREE.Group;
    tail: THREE.Mesh;
    angle: number;
    radiusX: number;
    radiusZ: number;
    speed: number;
    phase: number;
  }
  const koiList: KoiFish[] = [];
  const koiColors = ['#f26419', '#ff9f1c', '#f7f4ed', '#e63946', '#ff7b00', '#ffd166'];

  for (let i = 0; i < 6; i++) {
    const koiGroup = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: koiColors[i % koiColors.length], roughness: 0.4 });
    const spotMat = new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? '#ffffff' : '#d62828', roughness: 0.45 });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), bodyMat);
    body.scale.set(0.62, 0.55, 2.2);
    koiGroup.add(body);

    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), spotMat);
    spot.position.set(0, 0.04, 0.06);
    spot.scale.set(0.75, 0.4, 1.1);
    koiGroup.add(spot);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 4), bodyMat);
    tail.rotation.x = Math.PI / 2;
    tail.position.set(0, 0, -0.34);
    koiGroup.add(tail);

    scene.add(koiGroup);
    koiList.push({
      group: koiGroup,
      tail,
      angle: (i / 6) * Math.PI * 2,
      radiusX: 1.2 + (i % 3) * 0.85,
      radiusZ: 0.9 + ((i + 1) % 3) * 0.65,
      speed: (i % 2 === 0 ? 1 : -1) * (0.35 + (i % 3) * 0.12),
      phase: i * 1.4,
    });
  }

  // Lily pads & shoreline reeds
  const lilyMat = new THREE.MeshStandardMaterial({ color: '#4d8d3b', roughness: 0.65 });
  const lilyOffsets = [
    [1.4, 1.0, 0.35],
    [2.1, 0.6, 0.28],
    [1.8, 1.5, 0.24],
    [-1.6, -1.1, 0.32],
    [-2.2, -0.6, 0.22],
  ];
  for (const [ox, oz, r] of lilyOffsets) {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.04, 16, 1, false, 0, Math.PI * 1.82), lilyMat);
    pad.position.set(POND_CENTER.x + ox, WATER_Y + 0.02, POND_CENTER.y + oz);
    pad.rotation.y = Math.random() * Math.PI * 2;
    scene.add(pad);
  }

  // Shoreline reeds (swaying gently in the wind)
  const reedMat = new THREE.MeshStandardMaterial({ color: '#4e7a34', roughness: 0.85 });
  const reedGeo = new THREE.ConeGeometry(0.04, 0.9, 5);
  const reeds: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number }> = [];
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2 + Math.random() * 0.2;
    if (Math.sin(angle * 2) < -0.3) continue;
    const r = POND_RADIUS * (0.98 + Math.random() * 0.12);
    const rx = POND_CENTER.x + Math.cos(angle) * r * 1.12;
    const rz = POND_CENTER.y + Math.sin(angle) * r * 0.88;
    const reed = new THREE.Mesh(reedGeo, reedMat);
    reed.position.set(rx, getTerrainHeight(rx, rz) + 0.38, rz);
    const bx = (Math.random() - 0.5) * 0.22;
    const bz = (Math.random() - 0.5) * 0.22;
    reed.rotation.set(bx, 0, bz);
    scene.add(reed);
    reeds.push({ mesh: reed, baseX: bx, baseZ: bz, phase: i * 0.7 });
  }

  return {
    mesh,
    waterMesh,
    setPath: (points: Array<[number, number]>) => {
      PATH_CURVE = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
      PATH_SAMPLES = PATH_CURVE.getPoints(130);
      paintTerrainColors();
    },
    updateWater: (time: number) => {
      waterUniforms.uTime.value = time;

      // Gentle reed sway around the pond
      for (const r of reeds) {
        r.mesh.rotation.z = r.baseZ + Math.sin(time * 2.0 + r.phase) * 0.08;
      }

      for (const koi of koiList) {
        const a = koi.angle + time * koi.speed;
        const kx = POND_CENTER.x + Math.cos(a) * koi.radiusX;
        const kz = POND_CENTER.y + Math.sin(a) * koi.radiusZ;
        const nextA = a + koi.speed * 0.05;
        const nx = POND_CENTER.x + Math.cos(nextA) * koi.radiusX;
        const nz = POND_CENTER.y + Math.sin(nextA) * koi.radiusZ;
        koi.group.position.set(kx, WATER_Y - 0.14, kz);
        koi.group.rotation.y = Math.atan2(nx - kx, nz - kz);
        koi.tail.rotation.y = Math.sin(time * 9 + koi.phase) * 0.45;
      }
    },
  };
}
