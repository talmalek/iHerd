export type GateSide = 'north' | 'south' | 'east' | 'west';

export interface DogBreedConfig {
  id: string;
  name: string;
  subtitle: string;
  imageUrl: string;
  primaryColor: string;
  secondaryColor: string;
  maxSpeed: number;
  barkPower: number;
  barkRange: number;
  barkCooldown: number;
  barkPitch: number;
  barkVolume: number;
  speedRating: number; // 1-5
  barkRating: number; // 1-5
  modelScale: number;
}

export const DOG_BREEDS: DogBreedConfig[] = [
  {
    id: 'chocolate-collie',
    name: 'Hive',
    subtitle: 'Balanced Herder',
    imageUrl: './dogs/chocolate-collie-cutout.png',
    primaryColor: '#5c3520',
    secondaryColor: '#f7f4ed',
    maxSpeed: 12.2,
    barkPower: 24,
    barkRange: 12.8,
    barkCooldown: 0.6,
    barkPitch: 1.0,
    barkVolume: 0.92,
    speedRating: 3,
    barkRating: 3,
    modelScale: 0.92,
  },
  {
    id: 'classic-collie',
    name: 'Mumu',
    subtitle: 'Fast Sprinter',
    imageUrl: './dogs/classic-collie-cutout.png',
    primaryColor: '#1e2226',
    secondaryColor: '#f7f4ed',
    maxSpeed: 15.0,
    barkPower: 24,
    barkRange: 10.5,
    barkCooldown: 0.7,
    barkPitch: 1.18,
    barkVolume: 0.85,
    speedRating: 5,
    barkRating: 3,
    modelScale: 1.08,
  },
  {
    id: 'golden-shepherd',
    name: 'Goldie',
    subtitle: 'Thunder Bark',
    imageUrl: './dogs/golden-shepherd-cutout.png',
    primaryColor: '#b57b3b',
    secondaryColor: '#f9f1de',
    maxSpeed: 10.2,
    barkPower: 24,
    barkRange: 16.5,
    barkCooldown: 0.5,
    barkPitch: 0.82,
    barkVolume: 1.0,
    speedRating: 3,
    barkRating: 5,
    modelScale: 0.78,
  },
];

export interface EnclosureConfig {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  gateSide: GateSide;
  gateWidth: number;
}

export interface FieldFenceDef {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface LevelConfig {
  level: number;
  title: string;
  sheepCount: number;
  parTimeSec: number;
  sunTint: string;
  pathPoints: Array<[number, number]>;
  enclosures: EnclosureConfig[];
  fieldFences: FieldFenceDef[];
  dogStart: [number, number];
  sheepClusters: Array<{ x: number; z: number; count: number; spread: number }>;
}

export const LEVELS: LevelConfig[] = [
  {
    level: 1,
    title: 'Sunny Meadow',
    sheepCount: 12,
    parTimeSec: 45,
    sunTint: '#fff5d6',
    pathPoints: [
      [-48, 12],
      [-32, 6],
      [-18, -2],
      [-4, 1.5],
      [7, -5],
      [16, -13],
      [32, -19],
      [48, -25],
    ],
    dogStart: [-2, 6],
    enclosures: [
      {
        id: 'pen-1',
        x: -15,
        z: -9,
        width: 9.5,
        depth: 7.5,
        gateSide: 'east',
        gateWidth: 4.0,
      },
    ],
    fieldFences: [
      { ax: -22, az: 3.5, bx: -14.5, bz: 4.8 },
      { ax: -10.0, az: 5.5, bx: 5.8, bz: 8.0 },
    ],
    sheepClusters: [
      { x: 2, z: -2, count: 4, spread: 3.8 },
      { x: 13, z: -7, count: 4, spread: 3.8 },
      { x: -3, z: 10.5, count: 4, spread: 3.2 },
    ],
  },
  {
    level: 2,
    title: 'Windmill Ridge',
    sheepCount: 18,
    parTimeSec: 70,
    sunTint: '#ffe8b8',
    // Sweeping southern road cleanly below all fences and the pond
    pathPoints: [
      [-48, 12],
      [-24, 11],
      [-6, 13],
      [12, 13.5],
      [28, 12],
      [48, 10],
    ],
    dogStart: [0, 7],
    enclosures: [
      {
        id: 'pen-1',
        x: -14.5,
        z: -8.5,
        width: 10.0,
        depth: 7.5,
        gateSide: 'south',
        gateWidth: 3.4,
      },
    ],
    fieldFences: [
      { ax: -18, az: 2.5, bx: -4, bz: 2.5 },
      { ax: 2, az: -9, bx: 2, bz: 4 },
      { ax: -10, az: 7.5, bx: 4, bz: 7.5 },
    ],
    sheepClusters: [
      { x: 6, z: -2, count: 6, spread: 3.6 },
      { x: 14, z: -7, count: 6, spread: 3.5 },
      { x: -6, z: 9.5, count: 6, spread: 3.0 },
    ],
  },
  {
    level: 3,
    title: 'Twin Pastures',
    sheepCount: 24,
    parTimeSec: 90,
    sunTint: '#f0f7d4',
    // Central east-west slalom passing through the 6-unit gap between the central fences
    pathPoints: [
      [-48, 1],
      [-24, 0.5],
      [-8, -0.5],
      [0, 0],
      [8, -0.5],
      [24, -2],
      [48, -4],
    ],
    dogStart: [-3, 5],
    enclosures: [
      {
        id: 'pen-west',
        x: -15,
        z: -8.5,
        width: 8.5,
        depth: 7.5,
        gateSide: 'east',
        gateWidth: 3.2,
      },
      {
        id: 'pen-east',
        x: 15,
        z: -8.5,
        width: 8.5,
        depth: 7.5,
        gateSide: 'west',
        gateWidth: 3.2,
      },
    ],
    fieldFences: [
      { ax: 0, az: -12, bx: 0, bz: -3.5 },
      { ax: 0, az: 3.5, bx: 0, bz: 12 },
      { ax: -16, az: 4.5, bx: -5, bz: 4.5 },
    ],
    sheepClusters: [
      { x: -5, z: -5, count: 8, spread: 3.4 },
      { x: 6, z: 8, count: 8, spread: 3.4 },
      { x: -11, z: 9, count: 8, spread: 3.0 },
    ],
  },
  {
    level: 4,
    title: 'Highland Crossing',
    sheepCount: 30,
    parTimeSec: 110,
    sunTint: '#ffd9a8',
    // Dramatic slalom weaving cleanly between the northern pen and the stepped fences
    pathPoints: [
      [-48, -5],
      [-24, -3.5],
      [-10, -2.5],
      [0, 2.5],
      [10, -2.5],
      [24, -4.5],
      [48, -6],
    ],
    dogStart: [0, 8],
    enclosures: [
      {
        id: 'pen-north',
        x: 0,
        z: -9.5,
        width: 11.5,
        depth: 7.2,
        gateSide: 'south',
        gateWidth: 3.0,
      },
    ],
    fieldFences: [
      { ax: -19, az: 2.5, bx: -9, bz: 2.5 },
      { ax: 9, az: 2.5, bx: 19, bz: 2.5 },
      { ax: -10, az: 7.5, bx: 4, bz: 7.5 },
    ],
    sheepClusters: [
      { x: -14, z: -6, count: 8, spread: 3.0 },
      { x: 14, z: -6, count: 8, spread: 3.0 },
      { x: -10, z: 10.5, count: 7, spread: 3.0 },
      { x: 4, z: 10.5, count: 7, spread: 3.0 },
    ],
  },
  {
    level: 5,
    title: 'Grand Roundup',
    sheepCount: 36,
    parTimeSec: 135,
    sunTint: '#ffe0c2',
    // Sweeping diagonal slalom weaving cleanly between all 3 fences
    pathPoints: [
      [-48, 7],
      [-22, 6],
      [-8, 3.5],
      [2, -0.5],
      [14, -2.5],
      [28, -6],
      [48, -11],
    ],
    dogStart: [0, 6],
    enclosures: [
      {
        id: 'pen-nw',
        x: -15,
        z: -9,
        width: 8.5,
        depth: 7.0,
        gateSide: 'south',
        gateWidth: 2.8,
      },
      {
        id: 'pen-ne',
        x: 15,
        z: -9,
        width: 8.5,
        depth: 7.0,
        gateSide: 'south',
        gateWidth: 2.8,
      },
    ],
    fieldFences: [
      { ax: -19, az: -1.5, bx: -8, bz: -0.5 },
      { ax: -6, az: 7.5, bx: 6, bz: 6.5 },
      { ax: 8, az: 1.5, bx: 18, bz: 1.5 },
    ],
    sheepClusters: [
      { x: -12, z: 10.5, count: 9, spread: 3.0 },
      { x: 2, z: 10.5, count: 9, spread: 3.2 },
      { x: -3, z: -4, count: 9, spread: 3.4 },
      { x: 10, z: -4, count: 9, spread: 3.0 },
    ],
  },
];
