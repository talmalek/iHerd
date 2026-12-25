import * as THREE from 'three';
import { getTerrainHeight, getTerrainNormal, getPondFactor, PLAY_BOUND_X, PLAY_BOUND_Z, POND_CENTER } from './terrain';
import type { EnclosureConfig, DogBreedConfig } from './levels';
import { DOG_BREEDS } from './levels';
import type { WallSegment, CircleObstacle } from './props';
import { KENNEL_POS } from './props';
import { cloneAnimatedModel, type LoadedModelAsset } from './models';

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(18, 38, 16, 0.42)');
  g.addColorStop(0.55, 'rgba(18, 38, 16, 0.18)');
  g.addColorStop(1, 'rgba(18, 38, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

const contactShadowTex = createContactShadowTexture();

function createContactShadowMesh(radius: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.03;
  return mesh;
}

function resolveWallCollisions(pos: THREE.Vector2, vel: THREE.Vector2, radius: number, walls: WallSegment[]): void {
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const abx = w.bx - w.ax;
    const abz = w.bz - w.az;
    const abLen2 = abx * abx + abz * abz;
    if (abLen2 < 1e-6) continue;

    const apx = pos.x - w.ax;
    const apz = pos.y - w.az;
    const t = THREE.MathUtils.clamp((apx * abx + apz * abz) / abLen2, 0, 1);
    const cx = w.ax + abx * t;
    const cz = w.az + abz * t;

    const dx = pos.x - cx;
    const dz = pos.y - cz;
    const dist = Math.hypot(dx, dz);
    if (dist < radius && dist > 1e-5) {
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = radius - dist;
      pos.x += nx * overlap;
      pos.y += nz * overlap;

      const vn = vel.x * nx + vel.y * nz;
      if (vn < 0) {
        vel.x -= nx * vn * 1.2;
        vel.y -= nz * vn * 1.2;
      }
    }
  }
}

function resolveCircleObstacles(
  pos: THREE.Vector2,
  vel: THREE.Vector2,
  radius: number,
  obstacles: CircleObstacle[],
): void {
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    const dx = pos.x - o.x;
    const dz = pos.y - o.z;
    const minDist = radius + o.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < minDist * minDist && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      pos.x = o.x + nx * minDist;
      pos.y = o.z + nz * minDist;
      const vn = vel.x * nx + vel.y * nz;
      if (vn < 0) {
        vel.x -= nx * vn * 1.15;
        vel.y -= nz * vn * 1.15;
      }
    }
  }
}

function resolvePondCollision(pos: THREE.Vector2, vel: THREE.Vector2): void {
  const factor = getPondFactor(pos.x, pos.y);
  if (factor < 1.08) {
    const dx = pos.x - POND_CENTER.x;
    const dz = pos.y - POND_CENTER.y;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    const push = (1.08 - factor) * 3.5;
    pos.x += nx * push;
    pos.y += nz * push;
    const vn = vel.x * nx + vel.y * nz;
    if (vn < 0) {
      vel.x -= nx * vn;
      vel.y -= nz * vn;
    }
  }
}

export class Sheepdog {
  public readonly group = new THREE.Group();
  public readonly pos = new THREE.Vector2();
  public readonly vel = new THREE.Vector2();
  public heading = 0;
  public barkTimer = 0;
  public barkCooldown = 0;
  public breed: DogBreedConfig = DOG_BREEDS[0];
  public kennelState: 'active' | 'going_to_kennel' | 'sleeping' = 'active';
  public isSitting = false;
  public isHit = false;
  public hitTimer = 0;

  private readonly angelGroup = new THREE.Group();
  private readonly angelLeftWing: THREE.Mesh;
  private readonly angelRightWing: THREE.Mesh;

  private readonly legs: THREE.Mesh[] = [];
  private readonly tail: THREE.Mesh | null = null;
  private readonly visualRoot = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private idleAction: THREE.AnimationAction | null = null;
  private runAction: THREE.AnimationAction | null = null;
  private activeAction: THREE.AnimationAction | null = null;
  private readonly barkRing: THREE.Mesh;
  private readonly cursorRing: THREE.Mesh;
  private readonly barkOrigin = new THREE.Vector2();
  private barkHeading = 0;
  private jumpHeight = 0;
  private stridePhase = 0;

  constructor(scene: THREE.Scene) {
    this.group.add(this.visualRoot);
    const primaryMat = new THREE.MeshStandardMaterial({ color: '#5c3520', roughness: 0.85 });
    primaryMat.userData.coatRole = 'primary';
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f7f4ed', roughness: 0.88 });
    whiteMat.userData.coatRole = 'secondary';
    const noseMat = new THREE.MeshStandardMaterial({ color: '#1b1614', roughness: 0.45 });

    // Athletic Border Collie torso (rich primary coat)
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.56, 10, 14), primaryMat);
    torso.rotation.x = Math.PI / 2;
    torso.position.set(0, 0.48, -0.04);
    torso.scale.set(1.0, 1.0, 0.96);
    torso.castShadow = true;
    this.visualRoot.add(torso);

    // Fluffy layered white Border Collie chest ruff / mane
    const ruffPuffs: Array<[number, number, number, number]> = [
      [0, 0.46, 0.28, 0.26],
      [-0.12, 0.44, 0.24, 0.19],
      [0.12, 0.44, 0.24, 0.19],
      [0, 0.36, 0.32, 0.2],
    ];
    for (const [rx, ry, rz, r] of ruffPuffs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), whiteMat);
      puff.position.set(rx, ry, rz);
      puff.castShadow = true;
      this.visualRoot.add(puff);
    }

    // Rounded Collie head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), primaryMat);
    head.position.set(0, 0.68, 0.46);
    head.scale.set(0.96, 0.92, 1.05);
    head.castShadow = true;
    this.visualRoot.add(head);

    // Signature white forehead blaze
    const blaze = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.14, 6, 8), whiteMat);
    blaze.position.set(0, 0.72, 0.62);
    blaze.rotation.x = 0.45;
    this.visualRoot.add(blaze);

    // Broad friendly Collie muzzle + dark nose
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), whiteMat);
    snout.position.set(0, 0.61, 0.66);
    snout.scale.set(0.95, 0.78, 1.18);
    snout.castShadow = true;
    this.visualRoot.add(snout);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), noseMat);
    nose.position.set(0, 0.63, 0.78);
    this.visualRoot.add(nose);

    // Semi-floppy tipped Border Collie ears (NOT pointy fox ears)
    for (const side of [-1, 1]) {
      const earBase = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), primaryMat);
      earBase.position.set(side * 0.18, 0.78, 0.43);
      earBase.scale.set(0.85, 0.65, 0.85);
      earBase.rotation.z = side * -0.55;
      earBase.castShadow = true;
      this.visualRoot.add(earBase);

      const earTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), primaryMat);
      earTip.position.set(side * 0.24, 0.71, 0.46);
      earTip.scale.set(0.6, 0.95, 0.7);
      earTip.rotation.z = side * 0.25;
      this.visualRoot.add(earTip);
    }

    // 4 White-stockinged legs
    const legOffsets: Array<[number, number]> = [
      [-0.14, 0.28],
      [0.14, 0.28],
      [-0.14, -0.3],
      [0.14, -0.3],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.26, 8, 10), whiteMat);
      leg.position.set(lx, 0.19, lz);
      leg.castShadow = true;
      this.visualRoot.add(leg);
      this.legs.push(leg);
    }

    // Fluffy feathered Collie tail with white tip
    this.tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.36, 8, 10), primaryMat);
    this.tail.position.set(0, 0.5, -0.56);
    this.tail.rotation.x = 1.2;
    this.tail.castShadow = true;
    const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.072, 8, 8), whiteMat);
    tailTip.position.set(0, -0.2, 0);
    this.tail.add(tailTip);
    this.visualRoot.add(this.tail);

    // Soft AO contact shadow underneath the dog
    this.group.add(createContactShadowMesh(0.76));

    // Cute glowing Dog Angel spirit (rises upward with golden halo & flapping wings if hit by tractor)
    const spiritMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78 });
    const haloMat = new THREE.MeshBasicMaterial({ color: '#ffd84d', transparent: true, opacity: 0.92 });
    const sBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.34, 6, 8), spiritMat);
    sBody.rotation.x = Math.PI / 2;
    this.angelGroup.add(sBody);
    const sHead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), spiritMat);
    sHead.position.set(0, 0.16, 0.24);
    this.angelGroup.add(sHead);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 6, 16), haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, 0.42, 0.24);
    this.angelGroup.add(halo);
    const wGeo = new THREE.BoxGeometry(0.42, 0.04, 0.22);
    this.angelLeftWing = new THREE.Mesh(wGeo, spiritMat);
    this.angelLeftWing.position.set(-0.26, 0.12, 0);
    this.angelGroup.add(this.angelLeftWing);
    this.angelRightWing = new THREE.Mesh(wGeo, spiritMat);
    this.angelRightWing.position.set(0.26, 0.12, 0);
    this.angelGroup.add(this.angelRightWing);
    this.angelGroup.visible = false;
    scene.add(this.angelGroup);

    this.group.scale.setScalar(0.92);
    scene.add(this.group);

    // Directional forward-facing bark sound-wave arc (120° cone in front of dog's head)
    const ringGeo = new THREE.RingGeometry(0.55, 0.82, 24, 1, -Math.PI / 3, (2 * Math.PI) / 3);
    ringGeo.rotateX(-Math.PI / 2);
    // rotateY(-PI/2) maps +X to +Z (the dog's forward head direction)
    ringGeo.rotateY(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#fff6d6',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.barkRing = new THREE.Mesh(ringGeo, ringMat);
    scene.add(this.barkRing);

    // Subtle ground cursor ring aligned to terrain slope (always below the dog, never clipped)
    const cGeo = new THREE.RingGeometry(0.32, 0.42, 32);
    cGeo.rotateX(-Math.PI / 2);
    const cMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: true,
    });
    this.cursorRing = new THREE.Mesh(cGeo, cMat);
    scene.add(this.cursorRing);
  }

  public applyBreed(breed: DogBreedConfig): void {
    this.breed = breed;
    this.group.scale.setScalar(breed.modelScale);
    this.visualRoot.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (!std || !std.color) continue;
          const role = std.userData.coatRole as string | undefined;
          if (role === 'primary') {
            std.color.set(breed.primaryColor);
          } else if (role === 'secondary') {
            std.color.set(breed.secondaryColor);
          }
        }
      }
    });
  }

  public applyGLBModel(asset: LoadedModelAsset): void {
    this.visualRoot.clear();
    const { root, mixer, actions } = cloneAnimatedModel(asset, 1.35);

    // Clone materials and tag their original coat role once so switching breeds always works
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clonedMats = rawMats.map((m) => {
          const c = m.clone() as THREE.MeshStandardMaterial;
          const matName = (c.name || '').toLowerCase();
          if (c.color && !matName.includes('eye') && !matName.includes('nose') && !matName.includes('tongue')) {
            const hsl = { h: 0, s: 0, l: 0 };
            c.color.getHSL(hsl);
            c.userData.coatRole = hsl.l >= 0.58 ? 'secondary' : 'primary';
          }
          return c;
        });
        mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
      }
    });

    this.visualRoot.add(root);
    this.applyBreed(this.breed);
    this.mixer = mixer;

    // Pick best matching idle & gallop/run/walk clips
    for (const [name, action] of actions) {
      if (!this.runAction && (name.includes('gallop') || name.includes('run') || name.includes('walk'))) {
        this.runAction = action;
      }
      if (!this.idleAction && name.includes('idle')) {
        this.idleAction = action;
      }
    }
    if (!this.idleAction && actions.size > 0) {
      this.idleAction = actions.values().next().value ?? null;
    }
    if (!this.runAction) this.runAction = this.idleAction;
    if (this.idleAction) {
      this.idleAction.play();
      this.activeAction = this.idleAction;
    }
  }

  public setPaused(paused: boolean): void {
    this.isSitting = paused;
    this.cursorRing.visible = !paused;
  }

  public sendToKennel(): void {
    this.kennelState = 'going_to_kennel';
  }

  public wakeUp(): void {
    if (this.kennelState !== 'active') {
      this.kennelState = 'active';
      this.visualRoot.visible = true;
    }
  }

  public triggerHitByTractor(): void {
    this.isHit = true;
    this.hitTimer = 0;
    this.vel.set(0, 0);
    this.cursorRing.visible = false;
    const y = getTerrainHeight(this.pos.x, this.pos.y);
    this.angelGroup.position.set(this.pos.x, y + 0.65, this.pos.y);
    this.angelGroup.rotation.y = this.heading;
    this.angelGroup.visible = true;
  }

  public updateHitAnimation(dt: number): void {
    if (!this.isHit) return;
    this.hitTimer += dt;
    // Dog topples gently onto its side
    this.visualRoot.rotation.z = THREE.MathUtils.lerp(this.visualRoot.rotation.z, Math.PI / 2, Math.min(1, dt * 8));
    this.visualRoot.position.y = THREE.MathUtils.lerp(this.visualRoot.position.y, -0.18, Math.min(1, dt * 8));

    // Dog Angel floats up into the sky flapping its wings
    this.angelGroup.position.y += dt * 2.8;
    this.angelGroup.position.x = this.pos.x + Math.sin(this.hitTimer * 3.5) * 0.25;
    const flap = Math.sin(this.hitTimer * 14) * 0.65;
    this.angelLeftWing.rotation.z = flap;
    this.angelRightWing.rotation.z = -flap;
  }

  public reset(x: number, z: number): void {
    this.pos.set(x, z);
    this.vel.set(0, 0);
    this.barkTimer = 0;
    this.barkCooldown = 0;
    this.kennelState = 'active';
    this.isHit = false;
    this.hitTimer = 0;
    this.visualRoot.visible = true;
    this.visualRoot.rotation.z = 0;
    this.visualRoot.position.y = 0;
    this.angelGroup.visible = false;
    this.syncTransform(0);
  }

  public triggerBark(): boolean {
    if (this.barkCooldown > 0) return false;
    this.barkTimer = 0.38;
    this.barkCooldown = this.breed.barkCooldown;
    this.barkOrigin.copy(this.pos);
    this.barkHeading = this.heading;
    return true;
  }

  public update(
    dt: number,
    target: THREE.Vector2,
    enclosureWalls: WallSegment[],
    jumpableWalls: WallSegment[],
    obstacles: CircleObstacle[],
  ): void {
    this.barkCooldown = Math.max(0, this.barkCooldown - dt);
    this.barkTimer = Math.max(0, this.barkTimer - dt);

    const ty = getTerrainHeight(target.x, target.y);
    const normal = getTerrainNormal(target.x, target.y);
    this.cursorRing.position.set(target.x + normal.x * 0.08, ty + normal.y * 0.08, target.y + normal.z * 0.08);
    this.cursorRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);

    if (this.kennelState === 'sleeping') {
      this.vel.set(0, 0);
      this.visualRoot.visible = false;
      this.syncTransform(dt);
      return;
    }

    const activeTarget = this.kennelState === 'going_to_kennel' ? KENNEL_POS : target;
    const dx = activeTarget.x - this.pos.x;
    const dz = activeTarget.y - this.pos.y;
    const dist = Math.hypot(dx, dz);

    if (this.kennelState === 'going_to_kennel' && dist < 0.75) {
      this.kennelState = 'sleeping';
      this.vel.set(0, 0);
      this.visualRoot.visible = false;
      this.syncTransform(dt);
      return;
    }

    const maxSpeed = this.barkTimer > 0 ? this.breed.maxSpeed * 1.35 : this.breed.maxSpeed;
    if (dist > 0.25) {
      const desiredSpeed = Math.min(maxSpeed, dist * 4.2);
      const desiredVx = (dx / dist) * desiredSpeed;
      const desiredVz = (dz / dist) * desiredSpeed;
      const accel = Math.min(1, dt * 11);
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, desiredVx, accel);
      this.vel.y = THREE.MathUtils.lerp(this.vel.y, desiredVz, accel);
    } else {
      this.vel.multiplyScalar(Math.max(0, 1 - dt * 10));
    }

    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;

    // Keep dog strictly inside visible playable boundaries across all screen aspect ratios
    const dogBoundX = PLAY_BOUND_X + 2.0;
    const dogBoundZ = PLAY_BOUND_Z + 1.5;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -dogBoundX, dogBoundX);
    this.pos.y = THREE.MathUtils.clamp(this.pos.y, -dogBoundZ, dogBoundZ);
    // Dog is blocked by enclosure walls and solid obstacles, but leaps smoothly over jumpable field fences
    resolveWallCollisions(this.pos, this.vel, 0.55, enclosureWalls);
    if (this.kennelState === 'active') {
      resolveCircleObstacles(this.pos, this.vel, 0.55, obstacles);
    }
    resolvePondCollision(this.pos, this.vel);

    // Compute jump arc when crossing a jumpable field fence
    let targetJump = 0;
    for (let i = 0; i < jumpableWalls.length; i++) {
      const w = jumpableWalls[i];
      const abx = w.bx - w.ax;
      const abz = w.bz - w.az;
      const abLen2 = abx * abx + abz * abz;
      if (abLen2 < 1e-6) continue;
      const t = THREE.MathUtils.clamp(((this.pos.x - w.ax) * abx + (this.pos.y - w.az) * abz) / abLen2, 0, 1);
      const d = Math.hypot(this.pos.x - (w.ax + abx * t), this.pos.y - (w.az + abz * t));
      if (d < 1.35) {
        const arc = Math.cos((d / 1.35) * (Math.PI / 2));
        targetJump = Math.max(targetJump, arc * 1.15);
      }
    }
    this.jumpHeight = THREE.MathUtils.lerp(this.jumpHeight, targetJump, Math.min(1, dt * 18));

    if (dist > 0.15) {
      const targetAngle = Math.atan2(dx, dz);
      let diff = targetAngle - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 16);
    }

    this.syncTransform(dt);
  }

  private syncTransform(dt: number): void {
    const speed = this.vel.length();

    this.stridePhase += dt * (3 + speed * 1.9);
    const y = getTerrainHeight(this.pos.x, this.pos.y);
    const bounce = this.mixer || this.isSitting ? 0 : speed > 0.4 ? Math.abs(Math.sin(this.stridePhase)) * 0.08 : 0;

    // Smooth sit-and-wait posture when paused (Esc)
    const targetSitRot = this.isSitting ? -0.34 : 0;
    const targetSitY = this.isSitting ? -0.08 : 0;
    this.visualRoot.rotation.x = THREE.MathUtils.lerp(this.visualRoot.rotation.x, targetSitRot, Math.min(1, dt * 10));
    this.visualRoot.position.y = THREE.MathUtils.lerp(this.visualRoot.position.y, targetSitY, Math.min(1, dt * 10));

    this.group.position.set(this.pos.x, y + bounce + this.jumpHeight, this.pos.y);
    this.group.rotation.y = this.heading;

    if (this.mixer) {
      const desired = speed > 0.6 ? this.runAction : this.idleAction;
      if (desired && desired !== this.activeAction) {
        this.activeAction?.fadeOut(0.15);
        desired.reset().fadeIn(0.15).play();
        this.activeAction = desired;
      }
      this.mixer.update(dt * (speed > 0.6 ? Math.max(0.8, speed * 0.16) : 1.0));
    } else {
      const swing = Math.min(0.7, speed * 0.08) * Math.sin(this.stridePhase);
      this.legs[0].rotation.x = swing;
      this.legs[1].rotation.x = -swing;
      this.legs[2].rotation.x = -swing;
      this.legs[3].rotation.x = swing;
      if (this.tail) this.tail.rotation.y = Math.sin(this.stridePhase * 1.6) * 0.45;
    }

    const ringMat = this.barkRing.material as THREE.MeshBasicMaterial;
    if (this.barkTimer > 0) {
      const progress = 1 - this.barkTimer / 0.38;
      const rangeFactor = this.breed.barkRange / 12.5;
      const scale = 1 + progress * 9.0 * rangeFactor;
      const fwdX = Math.sin(this.barkHeading);
      const fwdZ = Math.cos(this.barkHeading);
      const headOffset = 0.7 + progress * 1.6;
      const bx = this.barkOrigin.x + fwdX * headOffset;
      const bz = this.barkOrigin.y + fwdZ * headOffset;
      const by = getTerrainHeight(bx, bz);
      this.barkRing.scale.set(scale, scale, scale);
      this.barkRing.position.set(bx, by + 0.18, bz);
      this.barkRing.rotation.y = this.barkHeading;
      ringMat.opacity = (1 - progress) * 0.85;
    } else {
      ringMat.opacity = 0;
    }
  }
}

export class Sheep {
  public readonly group = new THREE.Group();
  public readonly pos = new THREE.Vector2();
  public readonly vel = new THREE.Vector2();
  public heading = Math.random() * Math.PI * 2;
  public inPen = false;
  public assignedPen: EnclosureConfig | null = null;
  public dropY = 0;
  private dropVelY = 0;

  private hopPhase = Math.random() * Math.PI * 2;
  private wanderAngle = Math.random() * Math.PI * 2;
  private wanderTimer = 1 + Math.random() * 2;
  private readonly woolMeshes: THREE.Mesh[] = [];

  constructor(x: number, z: number, dropFromHeight = 0) {
    this.pos.set(x, z);
    this.dropY = dropFromHeight;
    this.dropVelY = 0;

    const woolMat = new THREE.MeshStandardMaterial({ color: '#faf6ee', roughness: 0.94 });
    const faceMat = new THREE.MeshStandardMaterial({ color: '#2b2826', roughness: 0.85 });

    // Smooth fluffy wool puffs
    const puffs: Array<[number, number, number, number]> = [
      [0, 0.42, 0, 0.36],
      [0, 0.45, 0.2, 0.28],
      [0, 0.44, -0.22, 0.29],
      [0.18, 0.42, 0.02, 0.24],
      [-0.18, 0.42, 0.02, 0.24],
    ];
    for (const [px, py, pz, r] of puffs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), woolMat);
      puff.position.set(px, py, pz);
      puff.castShadow = true;
      puff.receiveShadow = true;
      this.group.add(puff);
      this.woolMeshes.push(puff);
    }

    // Smooth dark head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), faceMat);
    head.position.set(0, 0.51, 0.43);
    head.scale.set(0.9, 0.88, 1.15);
    head.castShadow = true;
    this.group.add(head);

    // 4 short legs
    for (const [lx, lz] of [
      [-0.12, 0.16],
      [0.12, 0.16],
      [-0.12, -0.16],
      [0.12, -0.16],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.26, 8), faceMat);
      leg.position.set(lx, 0.13, lz);
      this.group.add(leg);
    }

    // Soft AO contact shadow underneath each sheep
    this.group.add(createContactShadowMesh(0.62));

    this.group.scale.setScalar(0.74);
    this.syncVisual(0);
  }

  public markInPen(enc: EnclosureConfig): void {
    this.inPen = true;
    this.assignedPen = enc;
    for (const m of this.woolMeshes) {
      (m.material as THREE.MeshStandardMaterial).color.set('#fff5d6');
    }
  }

  public syncVisual(dt: number): void {
    const speed = this.vel.length();
    if (speed > 0.15) {
      const targetAngle = Math.atan2(this.vel.x, this.vel.y);
      let diff = targetAngle - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 8);
    }

    if (this.dropY > 0) {
      this.dropVelY -= 28 * dt;
      this.dropY += this.dropVelY * dt;
      if (this.dropY <= 0) {
        this.dropY = 0;
        this.dropVelY = 0;
      }
    }

    this.hopPhase += dt * (2.0 + speed * 1.7);
    const y = getTerrainHeight(this.pos.x, this.pos.y);
    const hop = this.dropY > 0 ? 0 : speed > 0.35 ? Math.abs(Math.sin(this.hopPhase)) * 0.045 : 0;

    this.group.position.set(this.pos.x, y + hop + this.dropY, this.pos.y);
    this.group.rotation.y = this.heading;
  }

  public updateWander(dt: number): THREE.Vector2 {
    this.wanderTimer -= dt;
    if (this.wanderTimer <= 0) {
      this.wanderTimer = 1.5 + Math.random() * 2.5;
      this.wanderAngle += (Math.random() - 0.5) * 1.8;
    }
    return new THREE.Vector2(Math.cos(this.wanderAngle), Math.sin(this.wanderAngle));
  }
}

export function updateFlock(
  flock: Sheep[],
  dog: Sheepdog,
  enclosures: EnclosureConfig[],
  walls: WallSegment[],
  obstacles: CircleObstacle[],
  tractorPos: THREE.Vector2 | null,
  dt: number,
  onSheepEnteredPen: () => void,
): number {
  let herdedCount = 0;
  const force = new THREE.Vector2();
  const sep = new THREE.Vector2();
  const ali = new THREE.Vector2();
  const coh = new THREE.Vector2();

  for (let i = 0; i < flock.length; i++) {
    const s = flock[i];
    force.set(0, 0);
    sep.set(0, 0);
    ali.set(0, 0);
    coh.set(0, 0);

    if (!s.inPen) {
      for (const enc of enclosures) {
        const margin = 0.65;
        if (
          Math.abs(s.pos.x - enc.x) < enc.width / 2 - margin &&
          Math.abs(s.pos.y - enc.z) < enc.depth / 2 - margin
        ) {
          s.markInPen(enc);
          onSheepEnteredPen();
          break;
        }
      }
    }

    if (s.inPen && s.assignedPen) {
      herdedCount++;
      const enc = s.assignedPen;
      const toCenter = new THREE.Vector2(enc.x - s.pos.x, enc.z - s.pos.y);
      force.addScaledVector(toCenter, 0.55);

      for (let j = 0; j < flock.length; j++) {
        if (i === j) continue;
        const o = flock[j];
        const dx = s.pos.x - o.pos.x;
        const dz = s.pos.y - o.pos.y;
        const d2 = dx * dx + dz * dz;
        if (d2 < 1.9 && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          force.x += (dx / d) * (1.9 - d) * 2.2;
          force.y += (dz / d) * (1.9 - d) * 2.2;
        }
      }

      const wander = s.updateWander(dt);
      force.addScaledVector(wander, 0.35);

      s.vel.addScaledVector(force, dt * 2.2);
      s.vel.multiplyScalar(Math.max(0, 1 - dt * 3.5));
      if (s.vel.length() > 1.6) s.vel.setLength(1.6);

      s.pos.addScaledVector(s.vel, dt);
      const padX = enc.width / 2 - 0.75;
      const padZ = enc.depth / 2 - 0.75;
      s.pos.x = THREE.MathUtils.clamp(s.pos.x, enc.x - padX, enc.x + padX);
      s.pos.y = THREE.MathUtils.clamp(s.pos.y, enc.z - padZ, enc.z + padZ);
      s.syncVisual(dt);
      continue;
    }

    let neighbors = 0;
    for (let j = 0; j < flock.length; j++) {
      if (i === j) continue;
      const o = flock[j];
      if (o.inPen) continue;
      const dx = s.pos.x - o.pos.x;
      const dz = s.pos.y - o.pos.y;
      const d2 = dx * dx + dz * dz;
      if (d2 < 22 && d2 > 1e-5) {
        const d = Math.sqrt(d2);
        neighbors++;
        ali.add(o.vel);
        coh.add(o.pos);
        if (d < 1.65) {
          sep.x += (dx / d) * ((1.65 - d) / 1.65) * 4.5;
          sep.y += (dz / d) * ((1.65 - d) / 1.65) * 4.5;
        }
      }
    }

    if (neighbors > 0) {
      ali.divideScalar(neighbors).multiplyScalar(0.55);
      coh.divideScalar(neighbors).sub(s.pos).multiplyScalar(0.42);
      force.add(sep).add(ali).add(coh);
    }

    const ddx = s.pos.x - dog.pos.x;
    const ddz = s.pos.y - dog.pos.y;
    const dogDist = Math.hypot(ddx, ddz);
    const dogFwdX = Math.sin(dog.heading);
    const dogFwdZ = Math.cos(dog.heading);
    const inFrontDot = dogDist > 1e-4 ? (ddx * dogFwdX + ddz * dogFwdZ) / dogDist : 0;
    const isBarkHit = dog.barkTimer > 0 && inFrontDot > 0.25;
    const fleeRadius = isBarkHit ? dog.breed.barkRange : 7.5;
    if (dogDist < fleeRadius && dogDist > 1e-4) {
      const strength = Math.pow(1 - dogDist / fleeRadius, 1.35) * (isBarkHit ? dog.breed.barkPower : 13.5);
      force.x += (ddx / dogDist) * strength;
      force.y += (ddz / dogDist) * strength;
    }

    // Gently move away from approaching tractor on the dirt path
    if (tractorPos) {
      const tdx = s.pos.x - tractorPos.x;
      const tdz = s.pos.y - tractorPos.y;
      const tDist = Math.hypot(tdx, tdz);
      if (tDist < 6.5 && tDist > 1e-4) {
        const tStrength = Math.pow(1 - tDist / 6.5, 1.2) * 14.0;
        force.x += (tdx / tDist) * tStrength;
        force.y += (tdz / tDist) * tStrength;
      }
    }

    const wander = s.updateWander(dt);
    force.addScaledVector(wander, 0.45);

    // Strong visible-field boundary containment so sheep never leave the camera view
    const sheepBoundX = PLAY_BOUND_X - 0.8;
    const sheepBoundZ = PLAY_BOUND_Z - 0.8;
    const edgeMargin = 3.2;
    if (Math.abs(s.pos.x) > sheepBoundX - edgeMargin) {
      const ratio = (Math.abs(s.pos.x) - (sheepBoundX - edgeMargin)) / edgeMargin;
      force.x -= Math.sign(s.pos.x) * (10 + ratio * 18);
    }
    if (Math.abs(s.pos.y) > sheepBoundZ - edgeMargin) {
      const ratio = (Math.abs(s.pos.y) - (sheepBoundZ - edgeMargin)) / edgeMargin;
      force.y -= Math.sign(s.pos.y) * (10 + ratio * 18);
    }

    s.vel.addScaledVector(force, dt * 2.8);
    s.vel.multiplyScalar(Math.max(0, 1 - dt * 2.2));
    const maxSheepSpeed = dogDist < fleeRadius ? 6.8 : 2.6;
    if (s.vel.length() > maxSheepSpeed) {
      s.vel.setLength(maxSheepSpeed);
    }

    s.pos.addScaledVector(s.vel, dt);
    if (s.pos.x < -sheepBoundX) {
      s.pos.x = -sheepBoundX;
      if (s.vel.x < 0) s.vel.x *= -0.4;
    } else if (s.pos.x > sheepBoundX) {
      s.pos.x = sheepBoundX;
      if (s.vel.x > 0) s.vel.x *= -0.4;
    }
    if (s.pos.y < -sheepBoundZ) {
      s.pos.y = -sheepBoundZ;
      if (s.vel.y < 0) s.vel.y *= -0.4;
    } else if (s.pos.y > sheepBoundZ) {
      s.pos.y = sheepBoundZ;
      if (s.vel.y > 0) s.vel.y *= -0.4;
    }
    resolveWallCollisions(s.pos, s.vel, 0.55, walls);
    resolveCircleObstacles(s.pos, s.vel, 0.55, obstacles);
    resolvePondCollision(s.pos, s.vel);
    s.syncVisual(dt);
  }

  return herdedCount;
}
