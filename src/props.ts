import * as THREE from 'three';
import { getTerrainHeight, getTerrainNormal, getPondFactor, distanceToPath, POND_CENTER, POND_RADIUS, PATH_CURVE } from './terrain';
import type { EnclosureConfig } from './levels';
import { cloneAnimatedModel, type LoadedModelAsset } from './models';

export const KENNEL_POS = new THREE.Vector2(-9.0, -3.4);

export interface WallSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface CircleObstacle {
  x: number;
  z: number;
  r: number;
}

export interface StaticProps {
  windmills: THREE.Group[];
  staticWalls: WallSegment[];
  obstacles: CircleObstacle[];
  tractorPos: THREE.Vector2 | null;
  tractorStopped: boolean;
  applyTreeModel: (asset: LoadedModelAsset) => void;
  update: (dt: number) => void;
}

function createFoliageTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#4c8633';
  ctx.fillRect(0, 0, size, size);

  const colors = ['#3a6e28', '#4f8c35', '#68a642', '#7cb84d', '#2f5c22'];
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = colors[i % colors.length];
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 4 + Math.random() * 9;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const sharedFoliageTex = createFoliageTexture();

function createTree(x: number, z: number, scale = 1): THREE.Group {
  const group = new THREE.Group();
  const y = getTerrainHeight(x, z);
  group.position.set(x, y - 0.12, z);

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#543b26', roughness: 0.96 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * scale, 0.24 * scale, 1.35 * scale, 10), trunkMat);
  trunk.position.y = 0.65 * scale;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  // Layered painterly oak crown: darker underside, sunlit olive-green top
  const darkLeafMat = new THREE.MeshStandardMaterial({ color: '#356624', map: sharedFoliageTex, roughness: 0.92 });
  const midLeafMat = new THREE.MeshStandardMaterial({ color: '#4d822d', map: sharedFoliageTex, roughness: 0.9 });
  const topLeafMat = new THREE.MeshStandardMaterial({ color: '#6ca03a', map: sharedFoliageTex, roughness: 0.88 });

  const puffs: Array<[number, number, number, number, THREE.Material]> = [
    [0, 1.55, 0, 0.95, darkLeafMat],
    [-0.68, 1.48, 0.35, 0.72, darkLeafMat],
    [0.65, 1.5, -0.32, 0.75, darkLeafMat],
    [-0.35, 1.52, -0.6, 0.68, darkLeafMat],
    [0.42, 1.48, 0.55, 0.65, darkLeafMat],
    [-0.55, 1.88, 0.15, 0.76, midLeafMat],
    [0.52, 1.92, 0.22, 0.74, midLeafMat],
    [0.05, 1.95, -0.48, 0.72, midLeafMat],
    [0, 2.22, 0.05, 0.78, topLeafMat],
    [-0.32, 2.15, 0.32, 0.58, topLeafMat],
    [0.34, 2.18, -0.18, 0.56, topLeafMat],
  ];

  for (const [cx, cy, cz, r, mat] of puffs) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r * scale, 12, 10), mat);
    puff.position.set(cx * scale, cy * scale, cz * scale);
    puff.scale.set(1.08, 0.82, 1.04);
    puff.castShadow = true;
    puff.receiveShadow = true;
    group.add(puff);
  }

  return group;
}

function createWindmill(x: number, z: number, rotY: number): { root: THREE.Group; blades: THREE.Group } {
  const root = new THREE.Group();
  const y = getTerrainHeight(x, z);
  root.position.set(x, y - 0.15, z);
  root.rotation.y = rotY;

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#d7cab7', roughness: 0.92 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6e492c', roughness: 0.86 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#875534', roughness: 0.86 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#f3ebdc', roughness: 0.82, side: THREE.DoubleSide });

  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.96, 2.55, 16), stoneMat);
  tower.position.y = 1.25;
  tower.castShadow = true;
  tower.receiveShadow = true;
  root.add(tower);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.84, 0.95, 16), roofMat);
  roof.position.y = 2.98;
  roof.castShadow = true;
  root.add(roof);

  const door = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.64, 0.12), woodMat);
  door.position.set(0, 0.34, 0.88);
  root.add(door);

  const blades = new THREE.Group();
  // Position blades clearly in front of the tapered tower base (radius 0.96) so they never clip
  blades.position.set(0, 2.38, 1.08);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.52, 10), woodMat);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.set(0, 0, -0.22);
  blades.add(shaft);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.16, 12), woodMat);
  hub.rotation.x = Math.PI / 2;
  blades.add(hub);

  for (let i = 0; i < 4; i++) {
    const armGroup = new THREE.Group();
    armGroup.rotation.z = (i * Math.PI) / 2;

    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.75, 0.05), woodMat);
    spar.position.y = 0.88;
    spar.castShadow = true;
    armGroup.add(spar);

    // Wooden lattice frame slats (matching baothiento.com windmills)
    const outerRail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 1.32, 0.03), woodMat);
    outerRail.position.set(0.32, 1.05, 0.01);
    armGroup.add(outerRail);

    for (let r = 0; r < 5; r++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.03), woodMat);
      rung.position.set(0.16, 0.48 + r * 0.28, 0.01);
      armGroup.add(rung);
    }

    const sail = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 1.28), sailMat);
    sail.position.set(0.17, 1.05, -0.01);
    sail.castShadow = true;
    armGroup.add(sail);

    blades.add(armGroup);
  }

  root.add(blades);
  root.scale.setScalar(2.0);
  return { root, blades };
}

function buildDryStoneWallVisual(
  parent: THREE.Group,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  stoneMats: THREE.Material[],
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.25) return;

  const angle = Math.atan2(dx, dz);
  const steps = Math.max(2, Math.ceil(len / 0.52));
  const stoneGeo = new THREE.SphereGeometry(0.28, 8, 6);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const py = getTerrainHeight(px, pz);

    // Two stacked courses of rounded rustic stones
    for (let row = 0; row < 2; row++) {
      const mat = stoneMats[(i * 3 + row) % stoneMats.length];
      const stone = new THREE.Mesh(stoneGeo, mat);
      const jitterX = (Math.sin(i * 7.3 + row * 2.1) * 0.06);
      const jitterZ = (Math.cos(i * 5.7 + row * 3.4) * 0.06);
      stone.position.set(px + jitterX, py + 0.18 + row * 0.28, pz + jitterZ);
      stone.rotation.y = angle + (Math.sin(i * 4.1) * 0.2);
      stone.scale.set(0.85 + (i % 3) * 0.1, 0.65, 1.15);
      stone.castShadow = true;
      stone.receiveShadow = true;
      parent.add(stone);
    }
  }
}

function createDogKennel(x: number, z: number, rotY: number): THREE.Group {
  const group = new THREE.Group();
  const y = getTerrainHeight(x, z);
  group.position.set(x, y - 0.08, z);
  group.rotation.y = rotY;

  const woodMat = new THREE.MeshStandardMaterial({ color: '#9c6e44', roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.88 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#261d17', roughness: 0.95 });

  // Main wooden cabin body
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.82, 1.35), woodMat);
  body.position.y = 0.41;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Pitched gabled roof (two angled slabs)
  for (const side of [-1, 1]) {
    const slope = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.09, 1.56), roofMat);
    slope.position.set(side * 0.34, 0.98, 0);
    slope.rotation.z = side * -0.62;
    slope.castShadow = true;
    slope.receiveShadow = true;
    group.add(slope);
  }

  // Dark arched doorway on front (+Z)
  const doorBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.06), darkMat);
  doorBase.position.set(0, 0.21, 0.67);
  group.add(doorBase);

  const doorArch = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.06, 12), darkMat);
  doorArch.rotation.x = Math.PI / 2;
  doorArch.position.set(0, 0.42, 0.67);
  group.add(doorArch);

  return group;
}

function createRedFarmTruck(): { root: THREE.Group; smokePuffs: THREE.Mesh[] } {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#c95427', roughness: 0.6 });
  const blueMat = new THREE.MeshStandardMaterial({ color: '#3b6d90', roughness: 0.65 });
  const grilleMat = new THREE.MeshStandardMaterial({ color: '#9c7e4c', roughness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#222222', roughness: 0.88 });
  const lightMat = new THREE.MeshStandardMaterial({ color: '#fff4cc', emissive: '#ffdf80', emissiveIntensity: 0.4 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#8f6239', roughness: 0.9 });
  const hayMat = new THREE.MeshStandardMaterial({ color: '#e2c262', roughness: 0.95 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#f0c49b', roughness: 0.8 });
  const hatMat = new THREE.MeshStandardMaterial({ color: '#d8b468', roughness: 0.9 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: '#d9534f', roughness: 0.85 });

  // Vintage tractor steel-blue lower chassis & engine block
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 1.55), blueMat);
  chassis.position.set(0, 0.46, 0.95);
  chassis.castShadow = true;
  root.add(chassis);

  // Curved orange-red engine hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.44, 1.15), bodyMat);
  hood.position.set(0, 0.84, 1.18);
  hood.castShadow = true;
  root.add(hood);

  // Brass front grille + twin round headlights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.42, 0.08), grilleMat);
  grille.position.set(0, 0.72, 1.75);
  root.add(grille);

  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10), lightMat);
    hl.rotation.x = Math.PI / 2;
    hl.position.set(side * 0.2, 0.96, 1.76);
    root.add(hl);
  }

  // Tall vertical black exhaust stack
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.72, 8), darkMat);
  exhaust.position.set(0.18, 1.32, 1.32);
  exhaust.castShadow = true;
  root.add(exhaust);

  // Animated exhaust smoke puffs
  const smokePuffs: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const smMat = new THREE.MeshBasicMaterial({ color: '#ebeae4', transparent: true, opacity: 0.55, depthWrite: false });
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), smMat);
    puff.position.set(0.18, 1.72, 1.32);
    root.add(puff);
    smokePuffs.push(puff);
  }

  // Open cockpit seat + tilted steering column & wheel
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.36), darkMat);
  seat.position.set(0, 0.78, 0.38);
  root.add(seat);

  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.48, 6), darkMat);
  steerCol.position.set(0, 0.98, 0.66);
  steerCol.rotation.x = -0.45;
  root.add(steerCol);

  const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.03, 6, 14), darkMat);
  steerWheel.position.set(0, 1.18, 0.56);
  steerWheel.rotation.x = Math.PI / 2 - 0.45;
  root.add(steerWheel);

  // Farmer sitting in the tractor seat (overalls, red shirt, straw hat)
  const farmerTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.24, 6, 8), blueMat);
  farmerTorso.position.set(0, 1.05, 0.38);
  farmerTorso.castShadow = true;
  root.add(farmerTorso);

  const farmerShoulders = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.2), shirtMat);
  farmerShoulders.position.set(0, 1.18, 0.38);
  root.add(farmerShoulders);

  const farmerHead = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), skinMat);
  farmerHead.position.set(0, 1.38, 0.4);
  farmerHead.castShadow = true;
  root.add(farmerHead);

  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 14), hatMat);
  hatBrim.position.set(0, 1.49, 0.4);
  hatBrim.castShadow = true;
  root.add(hatBrim);

  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.14, 12), hatMat);
  hatCrown.position.set(0, 1.56, 0.4);
  root.add(hatCrown);

  // Rear curved fenders
  for (const side of [-1, 1]) {
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.72), bodyMat);
    fender.position.set(side * 0.54, 0.96, 0.36);
    fender.castShadow = true;
    root.add(fender);
  }

  // Oversized rear tractor wheels with orange-red rims
  const rearTireGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.28, 16);
  rearTireGeo.rotateZ(Math.PI / 2);
  const rearRimGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.3, 12);
  rearRimGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const tire = new THREE.Mesh(rearTireGeo, darkMat);
    tire.position.set(side * 0.56, 0.48, 0.36);
    tire.castShadow = true;
    root.add(tire);
    const rim = new THREE.Mesh(rearRimGeo, bodyMat);
    rim.position.set(side * 0.56, 0.48, 0.36);
    root.add(rim);
  }

  // Smaller front tractor wheels with orange-red rims
  const frontTireGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 14);
  frontTireGeo.rotateZ(Math.PI / 2);
  const frontRimGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.2, 10);
  frontRimGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const tire = new THREE.Mesh(frontTireGeo, darkMat);
    tire.position.set(side * 0.48, 0.28, 1.56);
    tire.castShadow = true;
    root.add(tire);
    const rim = new THREE.Mesh(frontRimGeo, bodyMat);
    rim.position.set(side * 0.48, 0.28, 1.56);
    root.add(rim);
  }

  // Trailer hitch & wooden trailer carrying stacked hay bales
  const hitch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.72), darkMat);
  hitch.position.set(0, 0.36, -0.45);
  root.add(hitch);

  const trailer = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 1.95), woodMat);
  trailer.position.set(0, 0.44, -1.72);
  trailer.castShadow = true;
  root.add(trailer);

  // Stacked hay bales in trailer
  const baleCoords: Array<[number, number, number]> = [
    [-0.26, 0.76, -1.42],
    [0.26, 0.76, -1.42],
    [0, 0.76, -2.02],
    [0, 1.08, -1.68],
  ];
  for (const [bx, by, bz] of baleCoords) {
    const bale = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.56), hayMat);
    bale.position.set(bx, by, bz);
    bale.castShadow = true;
    root.add(bale);
  }

  for (const side of [-1, 1]) {
    const tw = new THREE.Mesh(frontTireGeo, darkMat);
    tw.position.set(side * 0.62, 0.28, -1.8);
    tw.castShadow = true;
    root.add(tw);
  }

  root.scale.setScalar(0.86);
  return { root, smokePuffs };
}

interface BirdActor {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  offsetX: number;
  offsetZ: number;
  phase: number;
}

function createBirdFlock(scene: THREE.Scene): BirdActor[] {
  const birds: BirdActor[] = [];
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#f7f4ec', roughness: 0.7 });
  const wingMat = new THREE.MeshStandardMaterial({ color: '#e6e0d2', roughness: 0.75 });

  const offsets: Array<[number, number]> = [
    [0, 0],
    [-1.4, -1.1],
    [1.3, -1.3],
    [-2.7, -2.2],
    [2.5, -2.5],
  ];

  offsets.forEach(([ox, oz], idx) => {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.28, 4, 6), bodyMat);
    body.rotation.x = Math.PI / 2;
    body.castShadow = true;
    group.add(body);

    const wingGeo = new THREE.BoxGeometry(0.45, 0.03, 0.16);
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.set(-0.22, 0.02, 0);
    leftWing.castShadow = true;
    group.add(leftWing);

    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.set(0.22, 0.02, 0);
    rightWing.castShadow = true;
    group.add(rightWing);

    scene.add(group);
    birds.push({ group, leftWing, rightWing, offsetX: ox, offsetZ: oz, phase: idx * 0.9 });
  });

  return birds;
}

export function createStaticEnvironment(scene: THREE.Scene): StaticProps {
  const windmills: THREE.Group[] = [];
  const staticWalls: WallSegment[] = [];
  const obstacles: CircleObstacle[] = [];

  // Windmills placed cleanly BESIDE the dirt path (doors facing onto the path, never blocking it)
  const wm1 = createWindmill(-21.2, -3.4, 0.15);
  const wm2 = createWindmill(18.5, -16.8, -0.35);
  scene.add(wm1.root, wm2.root);
  windmills.push(wm1.blades, wm2.blades);
  obstacles.push({ x: -21.2, z: -3.4, r: 2.1 }, { x: 18.5, z: -16.8, r: 2.1 });

  scene.add(createDogKennel(KENNEL_POS.x, KENNEL_POS.y, 0.45));
  obstacles.push({ x: KENNEL_POS.x, z: KENNEL_POS.y, r: 0.85 });

  // Organic oak trees (all clear of windmills and the dirt path)
  const treeDefs: Array<[number, number, number]> = [
    [-22.5, -13.5, 1.05],
    [-21, 11, 1.38],
    [-16, 16, 0.95],
    [23.5, -13.5, 1.05],
    [25.5, -9.5, 0.8],
    [23, 6, 1.2],
    [26, 8, 0.85],
    [-26.5, 5.5, 0.9],
  ];
  const treesGroup = new THREE.Group();
  for (const [tx, tz, sc] of treeDefs) {
    treesGroup.add(createTree(tx, tz, sc));
    obstacles.push({ x: tx, z: tz, r: 0.65 * sc });
  }
  scene.add(treesGroup);

  // Smooth weathered rocks near pond & hills
  const rockMat = new THREE.MeshStandardMaterial({ color: '#9a9387', roughness: 0.94 });
  const rockPositions: Array<[number, number, number]> = [
    [POND_CENTER.x + POND_RADIUS + 0.8, POND_CENTER.y + 0.3, 0.55],
    [POND_CENTER.x + POND_RADIUS + 1.6, POND_CENTER.y - 0.5, 0.35],
    [-19, -11, 0.45],
    [13, -13, 0.4],
  ];
  for (const [rx, rz, r] of rockPositions) {
    const rock = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), rockMat);
    rock.position.set(rx, getTerrainHeight(rx, rz) + r * 0.35, rz);
    rock.scale.set(1.25, 0.65, 1.0);
    rock.rotation.y = Math.random() * Math.PI;
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);
    obstacles.push({ x: rx, z: rz, r: r * 1.15 });
  }

  // Delicate clustered Wildflowers (no spiky cones — velvety painterly meadow)
  const dummy = new THREE.Object3D();
  const flowerCount = 1350;
  const flowerGeo = new THREE.SphereGeometry(0.055, 6, 5);
  const flowerMat = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const palette = [new THREE.Color('#f7d84a'), new THREE.Color('#fffdf6'), new THREE.Color('#d291e6')];

  let placed = 0;
  for (let i = 0; i < flowerCount * 3 && placed < flowerCount; i++) {
    const fx = (Math.random() - 0.5) * 62;
    const fz = (Math.random() - 0.5) * 48;
    if (getPondFactor(fx, fz) < 1.12 || distanceToPath(fx, fz) < 1.0) continue;
    const fy = getTerrainHeight(fx, fz);
    dummy.position.set(fx, fy + 0.04, fz);
    dummy.rotation.set(0, 0, 0);
    const s = 0.6 + Math.random() * 0.75;
    dummy.scale.set(s, s * 0.6, s);
    dummy.updateMatrix();
    flowers.setMatrixAt(placed, dummy.matrix);
    flowers.setColorAt(placed, palette[placed % palette.length]);
    placed++;
  }
  flowers.count = placed;
  flowers.instanceMatrix.needsUpdate = true;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  scene.add(flowers);

  // Living-world ambient actors: Vintage farm tractor with farmer, smoke & hay trailer + sporadic flying birds
  const { root: farmTruck, smokePuffs } = createRedFarmTruck();
  scene.add(farmTruck);
  const birds = createBirdFlock(scene);
  let ambientTime = 0;

  // Sporadic randomized bird flight state
  let birdStart = new THREE.Vector2(-34, 10);
  let birdEnd = new THREE.Vector2(34, -12);
  let birdActiveCount = 5;
  let birdFlightTimer = 0;
  let birdFlightDuration = 14;
  let birdCooldown = 3;

  const pickNextBirdFlight = () => {
    const leftToRight = Math.random() > 0.5;
    const x0 = leftToRight ? -38 : 38;
    const x1 = leftToRight ? 38 : -38;
    birdStart.set(x0, (Math.random() - 0.5) * 32);
    birdEnd.set(x1, (Math.random() - 0.5) * 32);
    birdActiveCount = Math.random() > 0.45 ? 5 : 2 + Math.floor(Math.random() * 2);
    birdFlightDuration = 11 + Math.random() * 6;
    birdFlightTimer = 0;
    birdCooldown = 4 + Math.random() * 9;
  };

  const tractorVec = new THREE.Vector2();
  let tractorTime = 0;
  const staticPropsObj: StaticProps = {
    windmills,
    staticWalls,
    obstacles,
    tractorPos: null,
    tractorStopped: false,
    applyTreeModel: (asset: LoadedModelAsset) => {
      treesGroup.clear();
      for (const [tx, tz, sc] of treeDefs) {
        const { root } = cloneAnimatedModel(asset, 3.6 * sc);
        root.position.set(tx, getTerrainHeight(tx, tz) - 0.12, tz);
        root.rotation.y = (tx * 1.7 + tz * 0.9) % (Math.PI * 2);
        treesGroup.add(root);
      }
    },
    update: (dt: number) => {
      ambientTime += dt;
      windmills[0].rotation.z -= dt * 0.85;
      windmills[1].rotation.z -= dt * 0.65;

      // Vintage farmer tractor drives slowly (~30% speed: 42s traverse) right -> left along PATH_CURVE
      if (!staticPropsObj.tractorStopped) {
        tractorTime += dt;
      }
      const truckCycle = tractorTime % 54;
      if (truckCycle < 42) {
        const t = 1 - truckCycle / 42;
        const pos = PATH_CURVE.getPointAt(THREE.MathUtils.clamp(t, 0.01, 0.99));
        const ahead = PATH_CURVE.getPointAt(THREE.MathUtils.clamp(t - 0.015, 0.0, 0.99));
        const y = getTerrainHeight(pos.x, pos.z);
        const normal = getTerrainNormal(pos.x, pos.z);
        farmTruck.visible = true;
        farmTruck.position.set(pos.x, y + 0.14, pos.z);

        // Align tractor smoothly to terrain slope & path direction (no clipping into hills)
        const forward = new THREE.Vector3(ahead.x - pos.x, getTerrainHeight(ahead.x, ahead.z) - y, ahead.z - pos.z).normalize();
        const right = new THREE.Vector3().crossVectors(normal, forward).normalize();
        const orthoFwd = new THREE.Vector3().crossVectors(right, normal).normalize();
        const rotMat = new THREE.Matrix4().makeBasis(right, normal, orthoFwd);
        farmTruck.quaternion.setFromRotationMatrix(rotMat);

        tractorVec.set(pos.x, pos.z);
        staticPropsObj.tractorPos = tractorVec;

        // Animate billowing exhaust smoke puffs rising from the stack
        smokePuffs.forEach((puff, idx) => {
          const p = (ambientTime * 1.4 + idx / smokePuffs.length) % 1;
          puff.position.set(0.18 + Math.sin(p * 4 + idx) * 0.08, 1.72 + p * 1.45, 1.32 - p * 0.65);
          const s = 0.6 + p * 2.1;
          puff.scale.set(s, s, s);
          (puff.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.55;
        });
      } else {
        farmTruck.visible = false;
        staticPropsObj.tractorPos = null;
      }

      // Sporadic randomized flying birds
      if (birdCooldown > 0) {
        birdCooldown -= dt;
        for (const b of birds) b.group.visible = false;
      } else {
        birdFlightTimer += dt;
        if (birdFlightTimer >= birdFlightDuration) {
          pickNextBirdFlight();
        } else {
          const p = birdFlightTimer / birdFlightDuration;
          const leaderX = THREE.MathUtils.lerp(birdStart.x, birdEnd.x, p);
          const leaderZ = THREE.MathUtils.lerp(birdStart.y, birdEnd.y, p);
          const heading = Math.atan2(birdEnd.x - birdStart.x, birdEnd.y - birdStart.y);
          birds.forEach((b, idx) => {
            const active = idx < birdActiveCount;
            b.group.visible = active;
            if (!active) return;
            const flap = Math.sin(ambientTime * 11 + b.phase) * 0.65;
            b.group.position.set(leaderX + b.offsetX, 7.5 + Math.sin(ambientTime * 2 + b.phase) * 0.35, leaderZ + b.offsetZ);
            b.group.rotation.y = heading;
            b.leftWing.rotation.z = flap;
            b.rightWing.rotation.z = -flap;
          });
        }
      }
    },
  };

  return staticPropsObj;
}

export function buildEnclosures(
  scene: THREE.Scene,
  enclosures: EnclosureConfig[],
  fieldFences: WallSegment[] = [],
): { group: THREE.Group; walls: WallSegment[]; jumpableFences: WallSegment[] } {
  const group = new THREE.Group();
  const walls: WallSegment[] = [];
  const jumpableFences: WallSegment[] = [];

  const stoneMats = [
    new THREE.MeshStandardMaterial({ color: '#9c9589', roughness: 0.94 }),
    new THREE.MeshStandardMaterial({ color: '#878175', roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: '#aba396', roughness: 0.92 }),
  ];

  // Build level-specific jumpable stone field fences
  for (const seg of fieldFences) {
    jumpableFences.push(seg);
    buildDryStoneWallVisual(group, seg.ax, seg.az, seg.bx, seg.bz, stoneMats);
  }
  const gatePostMat = new THREE.MeshStandardMaterial({ color: '#8a5d36', roughness: 0.85 });
  const gateCapMat = new THREE.MeshStandardMaterial({ color: '#d99b26', roughness: 0.55 });

  for (const enc of enclosures) {
    const hw = enc.width / 2;
    const hd = enc.depth / 2;
    const minX = enc.x - hw;
    const maxX = enc.x + hw;
    const minZ = enc.z - hd;
    const maxZ = enc.z + hd;
    const gw = enc.gateWidth / 2;

    // Warm sunlit pen ground marker
    const padGeo = new THREE.PlaneGeometry(enc.width - 0.7, enc.depth - 0.7, 14, 14);
    padGeo.rotateX(-Math.PI / 2);
    const pPos = padGeo.attributes.position;
    for (let i = 0; i < pPos.count; i++) {
      const wx = enc.x + pPos.getX(i);
      const wz = enc.z + pPos.getZ(i);
      pPos.setY(i, getTerrainHeight(wx, wz) + 0.05);
    }
    padGeo.computeVertexNormals();
    const padMat = new THREE.MeshStandardMaterial({
      color: '#e6d6a6',
      roughness: 0.96,
      transparent: true,
      opacity: 0.45,
    });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(enc.x, 0, enc.z);
    pad.receiveShadow = true;
    group.add(pad);

    const addSide = (ax: number, az: number, bx: number, bz: number, hasGate: boolean) => {
      if (!hasGate) {
        walls.push({ ax, az, bx, bz });
        buildDryStoneWallVisual(group, ax, az, bx, bz, stoneMats);
      } else {
        const mx = (ax + bx) / 2;
        const mz = (az + bz) / 2;
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        const ux = dx / len;
        const uz = dz / len;

        const g1x = mx - ux * gw;
        const g1z = mz - uz * gw;
        const g2x = mx + ux * gw;
        const g2z = mz + uz * gw;

        walls.push({ ax, az, bx: g1x, bz: g1z });
        walls.push({ ax: g2x, az: g2z, bx, bz });
        buildDryStoneWallVisual(group, ax, az, g1x, g1z, stoneMats);
        buildDryStoneWallVisual(group, g2x, g2z, bx, bz, stoneMats);

        // Wooden gate posts with warm gold caps
        for (const [gx, gz] of [
          [g1x, g1z],
          [g2x, g2z],
        ]) {
          const gy = getTerrainHeight(gx, gz);
          const gPost = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.25, 10), gatePostMat);
          gPost.position.set(gx, gy + 0.6, gz);
          gPost.castShadow = true;
          group.add(gPost);

          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), gateCapMat);
          cap.position.set(gx, gy + 1.25, gz);
          group.add(cap);
        }
      }
    };

    addSide(minX, minZ, maxX, minZ, enc.gateSide === 'north');
    addSide(minX, maxZ, maxX, maxZ, enc.gateSide === 'south');
    addSide(minX, minZ, minX, maxZ, enc.gateSide === 'west');
    addSide(maxX, minZ, maxX, maxZ, enc.gateSide === 'east');
  }

  scene.add(group);
  return { group, walls, jumpableFences };
}
