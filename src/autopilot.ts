import * as THREE from 'three';
import { getPondFactor, PLAY_BOUND_X, PLAY_BOUND_Z } from './terrain';
import type { EnclosureConfig } from './levels';
import type { CircleObstacle, WallSegment } from './props';
import type { Sheep, Sheepdog } from './entities';

export interface AutopilotCommand {
  target: THREE.Vector2;
  shouldBark: boolean;
}

const GRID_W = 48;
const GRID_H = 34;
const CELL_SIZE = 1.0;
const ORIGIN_X = -23.5;
const ORIGIN_Z = -16.5;

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1.0],
  [-1, 0, 1.0],
  [0, 1, 1.0],
  [0, -1, 1.0],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = THREE.MathUtils.clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

function isInsidePenInterior(x: number, z: number, enclosures: EnclosureConfig[], margin: number): boolean {
  for (const enc of enclosures) {
    if (
      Math.abs(x - enc.x) < enc.width / 2 - margin &&
      Math.abs(z - enc.z) < enc.depth / 2 - margin
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic Dijkstra Flow-Field + A* shepherding controller (zero AI/ML).
 * Guides the dog continuously behind unherded sheep along true navigable paths
 * around fences, enclosure walls, rocks, trees, pond, and tractor until 100% herded.
 */
export class HerdingAutopilot {
  private readonly sheepBlocked = new Uint8Array(GRID_W * GRID_H);
  private readonly dogBlocked = new Uint8Array(GRID_W * GRID_H);
  private readonly sheepDist = new Float32Array(GRID_W * GRID_H);
  private readonly sheepFlowX = new Float32Array(GRID_W * GRID_H);
  private readonly sheepFlowZ = new Float32Array(GRID_W * GRID_H);
  private readonly gScore = new Float32Array(GRID_W * GRID_H);
  private readonly cameFrom = new Int32Array(GRID_W * GRID_H);
  private readonly closed = new Uint8Array(GRID_W * GRID_H);
  private sheepWalls: WallSegment[] = [];

  private focusSheep: Sheep | null = null;
  private focusBestDist = Infinity;
  private focusStallTimer = 0;
  private readonly cooldownMap = new Map<Sheep, number>();

  private lastDogPos = new THREE.Vector2(0, 0);
  private dogStuckTimer = 0;
  private stuckNudgeTimer = 0;
  private stuckSign = 1;

  private prevTractorPos: THREE.Vector2 | null = null;
  private tractorVel = new THREE.Vector2(1, 0);
  private simTime = 0;
  private planTimer = 0;
  private planDt = 0;
  private cachedTarget = new THREE.Vector2(0, 0);
  private hasCachedTarget = false;

  private gridIndex(gx: number, gz: number): number {
    return gz * GRID_W + gx;
  }

  private worldToGridX(x: number): number {
    return THREE.MathUtils.clamp(Math.round((x - ORIGIN_X) / CELL_SIZE), 0, GRID_W - 1);
  }

  private worldToGridZ(z: number): number {
    return THREE.MathUtils.clamp(Math.round((z - ORIGIN_Z) / CELL_SIZE), 0, GRID_H - 1);
  }

  private gridToWorldX(gx: number): number {
    return ORIGIN_X + gx * CELL_SIZE;
  }

  private gridToWorldZ(gz: number): number {
    return ORIGIN_Z + gz * CELL_SIZE;
  }

  public reset(): void {
    this.focusSheep = null;
    this.focusBestDist = Infinity;
    this.focusStallTimer = 0;
    this.cooldownMap.clear();
    this.dogStuckTimer = 0;
    this.stuckNudgeTimer = 0;
    this.stuckSign = 1;
    this.prevTractorPos = null;
    this.simTime = 0;
    this.planTimer = 0;
    this.planDt = 0;
    this.hasCachedTarget = false;
  }

  public rebuildForLevel(
    enclosures: EnclosureConfig[],
    sheepWalls: WallSegment[],
    dogWalls: WallSegment[],
    obstacles: CircleObstacle[],
  ): void {
    this.reset();
    this.sheepWalls = sheepWalls;
    this.sheepBlocked.fill(0);
    this.dogBlocked.fill(0);
    this.sheepDist.fill(Infinity);
    this.sheepFlowX.fill(0);
    this.sheepFlowZ.fill(0);

    const sheepBoundX = PLAY_BOUND_X - 0.35;
    const sheepBoundZ = PLAY_BOUND_Z - 0.35;
    const dogBoundX = PLAY_BOUND_X - 0.35;
    const dogBoundZ = PLAY_BOUND_Z - 0.35;

    for (let gz = 0; gz < GRID_H; gz++) {
      const wz = this.gridToWorldZ(gz);
      for (let gx = 0; gx < GRID_W; gx++) {
        const wx = this.gridToWorldX(gx);
        const idx = this.gridIndex(gx, gz);
        const insidePen = isInsidePenInterior(wx, wz, enclosures, 0.75);
        const pond = getPondFactor(wx, wz);

        // Sheep walkability (blocked by ALL walls/fences, obstacles, pond, and sheep bounds)
        if (!insidePen) {
          if (Math.abs(wx) > sheepBoundX || Math.abs(wz) > sheepBoundZ || pond < 1.15) {
            this.sheepBlocked[idx] = 1;
          } else {
            for (const o of obstacles) {
              if (Math.hypot(wx - o.x, wz - o.z) < o.r + 0.85) {
                this.sheepBlocked[idx] = 1;
                break;
              }
            }
            if (!this.sheepBlocked[idx]) {
              for (const w of sheepWalls) {
                if (distToSegment(wx, wz, w.ax, w.az, w.bx, w.bz) < 0.82) {
                  this.sheepBlocked[idx] = 1;
                  break;
                }
              }
            }
          }
        }

        // Dog walkability (dog jumps over field fences, so only blocked by enclosure walls)
        if (!insidePen) {
          if (Math.abs(wx) > dogBoundX || Math.abs(wz) > dogBoundZ || pond < 1.1) {
            this.dogBlocked[idx] = 1;
          } else {
            for (const o of obstacles) {
              if (Math.hypot(wx - o.x, wz - o.z) < o.r + 0.5) {
                this.dogBlocked[idx] = 1;
                break;
              }
            }
            if (!this.dogBlocked[idx]) {
              for (const w of dogWalls) {
                if (distToSegment(wx, wz, w.ax, w.az, w.bx, w.bz) < 0.45) {
                  this.dogBlocked[idx] = 1;
                  break;
                }
              }
            }
          }
        }
      }
    }

    // 8-connected Dijkstra from all enclosure interior cells
    const queue: number[] = [];
    for (let gz = 0; gz < GRID_H; gz++) {
      const wz = this.gridToWorldZ(gz);
      for (let gx = 0; gx < GRID_W; gx++) {
        const wx = this.gridToWorldX(gx);
        if (isInsidePenInterior(wx, wz, enclosures, 0.85)) {
          const idx = this.gridIndex(gx, gz);
          this.sheepBlocked[idx] = 0;
          this.sheepDist[idx] = 0;
          queue.push(idx);
        }
      }
    }

    // Min-heap over indices sorted by this.sheepDist
    const heap = queue.slice();
    const siftUp = (i: number): void => {
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this.sheepDist[heap[p]] <= this.sheepDist[heap[i]]) break;
        const tmp = heap[p];
        heap[p] = heap[i];
        heap[i] = tmp;
        i = p;
      }
    };
    const siftDown = (i: number): void => {
      const n = heap.length;
      while (true) {
        let best = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < n && this.sheepDist[heap[l]] < this.sheepDist[heap[best]]) best = l;
        if (r < n && this.sheepDist[heap[r]] < this.sheepDist[heap[best]]) best = r;
        if (best === i) break;
        const tmp = heap[i];
        heap[i] = heap[best];
        heap[best] = tmp;
        i = best;
      }
    };

    const visited = new Uint8Array(GRID_W * GRID_H);
    while (heap.length > 0) {
      const cur = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        siftDown(0);
      }
      if (visited[cur]) continue;
      visited[cur] = 1;

      const cx = cur % GRID_W;
      const cz = (cur / GRID_W) | 0;
      const baseD = this.sheepDist[cur];

      for (const [ox, oz, stepCost] of DIRS) {
        const nx = cx + ox;
        const nz = cz + oz;
        if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
        const nIdx = this.gridIndex(nx, nz);
        if (this.sheepBlocked[nIdx]) continue;
        // Prevent diagonal corner cutting through blocked cells
        if (ox !== 0 && oz !== 0) {
          if (this.sheepBlocked[this.gridIndex(cx + ox, cz)] || this.sheepBlocked[this.gridIndex(cx, cz + oz)]) {
            continue;
          }
        }
        const nd = baseD + stepCost;
        if (nd < this.sheepDist[nIdx]) {
          this.sheepDist[nIdx] = nd;
          heap.push(nIdx);
          siftUp(heap.length - 1);
        }
      }
    }

    // Fill blocked/edge cells from nearest finite neighbor so sheep near fences always get a valid gradient
    for (let pass = 0; pass < 3; pass++) {
      for (let gz = 0; gz < GRID_H; gz++) {
        for (let gx = 0; gx < GRID_W; gx++) {
          const idx = this.gridIndex(gx, gz);
          if (Number.isFinite(this.sheepDist[idx])) continue;
          let best = Infinity;
          for (const [ox, oz, stepCost] of DIRS) {
            const nx = gx + ox;
            const nz = gz + oz;
            if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
            const nd = this.sheepDist[this.gridIndex(nx, nz)] + stepCost;
            if (nd < best) best = nd;
          }
          if (Number.isFinite(best)) {
            this.sheepDist[idx] = best;
          }
        }
      }
    }

    // Precompute smooth downhill flow vectors (2-cell gradient lookahead)
    for (let gz = 0; gz < GRID_H; gz++) {
      for (let gx = 0; gx < GRID_W; gx++) {
        const idx = this.gridIndex(gx, gz);
        const curD = this.sheepDist[idx];
        if (!Number.isFinite(curD) || curD === 0) continue;

        let bestDx = 0;
        let bestDz = 0;
        let bestD = curD;

        for (let oz = -1; oz <= 1; oz++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oz === 0) continue;
            const nx = gx + ox;
            const nz = gz + oz;
            if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
            const nIdx = this.gridIndex(nx, nz);
            if (!this.sheepBlocked[idx] && this.sheepBlocked[nIdx]) continue;
            const nd = this.sheepDist[nIdx];
            if (nd < bestD) {
              bestD = nd;
              bestDx = ox;
              bestDz = oz;
            }
          }
        }

        // Fallback if local neighbor was blocked
        if (bestDx === 0 && bestDz === 0) {
          for (let oz = -1; oz <= 1; oz++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (ox === 0 && oz === 0) continue;
              const nx = gx + ox;
              const nz = gz + oz;
              if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
              const nd = this.sheepDist[this.gridIndex(nx, nz)];
              if (nd < bestD) {
                bestD = nd;
                bestDx = ox;
                bestDz = oz;
              }
            }
          }
        }

        const len = Math.hypot(bestDx, bestDz);
        if (len > 1e-4) {
          this.sheepFlowX[idx] = bestDx / len;
          this.sheepFlowZ[idx] = bestDz / len;
        }
      }
    }
  }

  private sampleSheepFlow(pos: THREE.Vector2): { dist: number; dir: THREE.Vector2 } {
    const gx = this.worldToGridX(pos.x);
    const gz = this.worldToGridZ(pos.y);
    const idx = this.gridIndex(gx, gz);
    const dist = this.sheepDist[idx];
    const dir = new THREE.Vector2(this.sheepFlowX[idx], this.sheepFlowZ[idx]);

    // Smooth with a small 2-step trace if possible
    if (dir.lengthSq() > 0.1) {
      const gx2 = this.worldToGridX(pos.x + dir.x * 1.4);
      const gz2 = this.worldToGridZ(pos.y + dir.y * 1.4);
      const idx2 = this.gridIndex(gx2, gz2);
      const d2x = this.sheepFlowX[idx2];
      const d2z = this.sheepFlowZ[idx2];
      if (d2x * d2x + d2z * d2z > 0.1 && this.sheepDist[idx2] < dist) {
        dir.x += d2x * 0.65;
        dir.y += d2z * 0.65;
      }
      dir.normalize();
    } else {
      dir.set(0, -1);
    }
    return { dist: Number.isFinite(dist) ? dist : 999, dir };
  }

  private isDogCellWalkable(gx: number, gz: number): boolean {
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_H) return false;
    return this.dogBlocked[this.gridIndex(gx, gz)] === 0;
  }

  private isDogPosWalkable(x: number, z: number): boolean {
    if (Math.abs(x) > PLAY_BOUND_X - 0.35 || Math.abs(z) > PLAY_BOUND_Z - 0.35) return false;
    if (getPondFactor(x, z) < 1.12) return false;
    return this.isDogCellWalkable(this.worldToGridX(x), this.worldToGridZ(z));
  }

  private isLineClearForDog(
    from: THREE.Vector2,
    to: THREE.Vector2,
    avoidCenter: THREE.Vector2,
    avoidRadius: number,
  ): boolean {
    const d = from.distanceTo(to);
    const steps = Math.max(2, Math.ceil(d / 0.65));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = THREE.MathUtils.lerp(from.x, to.x, t);
      const z = THREE.MathUtils.lerp(from.y, to.y, t);
      if (!this.isDogPosWalkable(x, z)) return false;
      if (i < steps && Math.hypot(x - avoidCenter.x, z - avoidCenter.y) < avoidRadius) {
        return false;
      }
    }
    return true;
  }

  private findNearestWalkableCell(gx: number, gz: number): [number, number] {
    if (this.isDogCellWalkable(gx, gz)) return [gx, gz];
    for (let r = 1; r <= 6; r++) {
      for (let oz = -r; oz <= r; oz++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.abs(ox) !== r && Math.abs(oz) !== r) continue;
          const nx = gx + ox;
          const nz = gz + oz;
          if (this.isDogCellWalkable(nx, nz)) return [nx, nz];
        }
      }
    }
    return [gx, gz];
  }

  private findDogWaypoint(
    from: THREE.Vector2,
    to: THREE.Vector2,
    avoidCenter: THREE.Vector2,
    avoidRadius: number,
  ): THREE.Vector2 {
    if (this.isLineClearForDog(from, to, avoidCenter, avoidRadius)) {
      return to.clone();
    }

    const [sx, sz] = this.findNearestWalkableCell(this.worldToGridX(from.x), this.worldToGridZ(from.y));
    const [tx, tz] = this.findNearestWalkableCell(this.worldToGridX(to.x), this.worldToGridZ(to.y));
    const startIdx = this.gridIndex(sx, sz);
    const goalIdx = this.gridIndex(tx, tz);
    if (startIdx === goalIdx) return to.clone();

    this.gScore.fill(Infinity);
    this.cameFrom.fill(-1);
    this.closed.fill(0);
    this.gScore[startIdx] = 0;

    const openIdx: number[] = [startIdx];
    const openF: number[] = [Math.hypot(tx - sx, tz - sz)];

    const siftUp = (i: number): void => {
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (openF[p] <= openF[i]) break;
        const ti = openIdx[p];
        const tf = openF[p];
        openIdx[p] = openIdx[i];
        openF[p] = openF[i];
        openIdx[i] = ti;
        openF[i] = tf;
        i = p;
      }
    };
    const siftDown = (i: number): void => {
      const n = openIdx.length;
      while (true) {
        let best = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < n && openF[l] < openF[best]) best = l;
        if (r < n && openF[r] < openF[best]) best = r;
        if (best === i) break;
        const ti = openIdx[i];
        const tf = openF[i];
        openIdx[i] = openIdx[best];
        openF[i] = openF[best];
        openIdx[best] = ti;
        openF[best] = tf;
        i = best;
      }
    };

    let found = false;
    let expansions = 0;
    while (openIdx.length > 0 && expansions < 700) {
      expansions++;
      const cur = openIdx[0];
      const lastI = openIdx.pop()!;
      const lastF = openF.pop()!;
      if (openIdx.length > 0) {
        openIdx[0] = lastI;
        openF[0] = lastF;
        siftDown(0);
      }
      if (cur === goalIdx) {
        found = true;
        break;
      }
      if (this.closed[cur]) continue;
      this.closed[cur] = 1;

      const cx = cur % GRID_W;
      const cz = (cur / GRID_W) | 0;
      const baseG = this.gScore[cur];

      for (const [ox, oz, stepCost] of DIRS) {
        const nx = cx + ox;
        const nz = cz + oz;
        if (!this.isDogCellWalkable(nx, nz)) continue;
        if (ox !== 0 && oz !== 0) {
          if (!this.isDogCellWalkable(cx + ox, cz) || !this.isDogCellWalkable(cx, cz + oz)) continue;
        }
        const nIdx = this.gridIndex(nx, nz);
        if (this.closed[nIdx]) continue;

        let penalty = 0;
        const wx = this.gridToWorldX(nx);
        const wz = this.gridToWorldZ(nz);
        const avoidDist = Math.hypot(wx - avoidCenter.x, wz - avoidCenter.y);
        if (nIdx !== goalIdx && avoidDist < avoidRadius) {
          penalty = (avoidRadius - avoidDist) * 4.5 + 3.0;
        }

        const tentativeG = baseG + stepCost + penalty;
        if (tentativeG < this.gScore[nIdx]) {
          this.gScore[nIdx] = tentativeG;
          this.cameFrom[nIdx] = cur;
          openIdx.push(nIdx);
          openF.push(tentativeG + Math.hypot(tx - nx, tz - nz));
          siftUp(openIdx.length - 1);
        }
      }
    }

    if (!found) return to.clone();

    const path: number[] = [];
    let cur = goalIdx;
    while (cur !== -1 && cur !== startIdx) {
      path.push(cur);
      cur = this.cameFrom[cur];
    }
    path.reverse();
    if (path.length === 0) return to.clone();

    const lookIdx = path[Math.min(1, path.length - 1)];
    return new THREE.Vector2(
      this.gridToWorldX(lookIdx % GRID_W),
      this.gridToWorldZ((lookIdx / GRID_W) | 0),
    );
  }

  public update(
    dt: number,
    flock: Sheep[],
    dog: Sheepdog,
    tractorPos: THREE.Vector2 | null,
  ): AutopilotCommand {
    this.simTime += dt;

    // Throttle expensive planning & A* to ~6.6 Hz so rendering stays silky smooth at 60 FPS
    this.planTimer -= dt;
    this.planDt += dt;
    if (this.hasCachedTarget && this.planTimer > 0) {
      return { target: this.cachedTarget, shouldBark: false };
    }
    const stepDt = this.planDt;
    this.planDt = 0;
    this.planTimer = 0.15;

    // Track tractor velocity for bounded perpendicular dodging
    if (tractorPos) {
      if (this.prevTractorPos && dt > 1e-4) {
        const vx = tractorPos.x - this.prevTractorPos.x;
        const vz = tractorPos.y - this.prevTractorPos.y;
        const len = Math.hypot(vx, vz);
        if (len > 0.005) {
          this.tractorVel.set(vx / len, vz / len);
        }
      }
      if (!this.prevTractorPos) this.prevTractorPos = tractorPos.clone();
      else this.prevTractorPos.copy(tractorPos);
    }

    const unherded = flock.filter((s) => !s.inPen);
    if (unherded.length === 0) {
      this.focusSheep = null;
      return { target: dog.pos.clone(), shouldBark: false };
    }

    // Expire sheep anti-stall cooldowns
    for (const [s, expiry] of this.cooldownMap) {
      if (s.inPen || this.simTime >= expiry) {
        this.cooldownMap.delete(s);
      }
    }

    // Maintain continuous focus on current sheep until penned or stalled
    if (this.focusSheep && this.focusSheep.inPen) {
      this.focusSheep = null;
    }

    if (this.focusSheep) {
      const fDist = this.sampleSheepFlow(this.focusSheep.pos).dist;
      if (fDist < this.focusBestDist - 0.5) {
        this.focusBestDist = fDist;
        this.focusStallTimer = 0;
      } else {
        this.focusStallTimer += stepDt;
        if (this.focusStallTimer > 4.0 && unherded.length > 1) {
          this.cooldownMap.set(this.focusSheep, this.simTime + 3.0);
          this.focusSheep = null;
        }
      }
    }

    if (!this.focusSheep) {
      let bestSheep = unherded[0];
      let bestScore = Infinity;
      for (const s of unherded) {
        const flowDist = this.sampleSheepFlow(s.pos).dist;
        const dogDist = dog.pos.distanceTo(s.pos);
        const penalty = this.cooldownMap.has(s) ? 100 : 0;
        const score = flowDist * 0.9 + dogDist * 0.35 + penalty;
        if (score < bestScore) {
          bestScore = score;
          bestSheep = s;
        }
      }
      this.focusSheep = bestSheep;
      this.focusBestDist = this.sampleSheepFlow(bestSheep.pos).dist;
      this.focusStallTimer = 0;
    }

    const focusFlow = this.sampleSheepFlow(this.focusSheep.pos);

    // Group nearby companions traveling in the same flow direction
    const group: Sheep[] = [this.focusSheep];
    for (const s of unherded) {
      if (s === this.focusSheep) continue;
      if (s.pos.distanceTo(this.focusSheep.pos) > 6.5) continue;
      const sFlow = this.sampleSheepFlow(s.pos);
      if (sFlow.dir.dot(focusFlow.dir) > 0.45) {
        group.push(s);
      }
    }

    // Drive from the tail (furthest from pen) if compact group, else focus sheep directly
    const centroid = new THREE.Vector2(0, 0);
    let tailSheep = this.focusSheep;
    let tailDist = -1;
    for (const s of group) {
      centroid.add(s.pos);
      const d = this.sampleSheepFlow(s.pos).dist;
      if (d > tailDist) {
        tailDist = d;
        tailSheep = s;
      }
    }
    centroid.divideScalar(group.length);

    const driveTarget = (group.length >= 2 && tailSheep.pos.distanceTo(centroid) < 4.5 ? tailSheep.pos : this.focusSheep.pos).clone();
    const driveFlow = this.sampleSheepFlow(driveTarget);
    const pushDir = driveFlow.dir.clone();

    // Wall-peel logic: if a sheep is pinned near a fence/wall, push diagonally off the wall
    // toward the fence's open end (along the lower-distance flow direction) instead of into the fence.
    let wallNormal: THREE.Vector2 | null = null;
    let nearestWallDist = 1.65;
    let nearestWall: WallSegment | null = null;
    let nearestWallPt = new THREE.Vector2();

    for (const w of this.sheepWalls) {
      const vx = w.bx - w.ax;
      const vz = w.bz - w.az;
      const lenSq = vx * vx + vz * vz;
      if (lenSq < 1e-6) continue;
      const t = THREE.MathUtils.clamp(((driveTarget.x - w.ax) * vx + (driveTarget.y - w.az) * vz) / lenSq, 0, 1);
      const cx = w.ax + t * vx;
      const cz = w.az + t * vz;
      const d = Math.hypot(driveTarget.x - cx, driveTarget.y - cz);
      if (d < nearestWallDist) {
        nearestWallDist = d;
        nearestWall = w;
        nearestWallPt.set(cx, cz);
      }
    }

    if (nearestWall) {
      const n = driveTarget.clone().sub(nearestWallPt);
      if (n.lengthSq() < 1e-6) {
        const wLen = Math.hypot(nearestWall.bx - nearestWall.ax, nearestWall.bz - nearestWall.az) || 1;
        n.set(-(nearestWall.bz - nearestWall.az) / wLen, (nearestWall.bx - nearestWall.ax) / wLen);
      } else {
        n.normalize();
      }
      wallNormal = n;

      // Choose tangent pointing toward the end with shorter sheepFlow distance
      const tx = nearestWall.bx - nearestWall.ax;
      const tz = nearestWall.bz - nearestWall.az;
      const tLen = Math.hypot(tx, tz) || 1;
      const tangPos = new THREE.Vector2(tx / tLen, tz / tLen);
      const tangNeg = tangPos.clone().negate();

      const dPos = this.sampleSheepFlow(driveTarget.clone().addScaledVector(tangPos, 2.2)).dist;
      const dNeg = this.sampleSheepFlow(driveTarget.clone().addScaledVector(tangNeg, 2.2)).dist;
      const chosenTang = dPos <= dNeg ? tangPos : tangNeg;

      // Peel sheep sideways along the fence and slightly away from the wall
      const peelStrength = THREE.MathUtils.clamp((1.65 - nearestWallDist) / 1.0, 0.35, 1.0);
      if (pushDir.dot(n) < 0.25) {
        const peelDir = chosenTang.clone().multiplyScalar(0.76).addScaledVector(n, 0.65).normalize();
        pushDir.lerp(peelDir, peelStrength).normalize();
      }
    }

    // Pick a walkable herding position behind the sheep along -pushDir
    const baseStandoff = nearestWall ? 2.1 : driveFlow.dist < 7.0 ? 2.6 : 3.1;
    let idealSpot = driveTarget.clone().addScaledVector(pushDir, -baseStandoff);

    // If pinned to a wall, keep the herding spot on the same side of the fence so dog pushes sideways, not through the fence
    if (wallNormal && idealSpot.clone().sub(nearestWallPt).dot(wallNormal) < 0.35) {
      idealSpot.copy(nearestWallPt).addScaledVector(wallNormal, 1.15).addScaledVector(pushDir, -1.8);
    }

    if (!this.isDogPosWalkable(idealSpot.x, idealSpot.y)) {
      const baseAngle = Math.atan2(-pushDir.y, -pushDir.x);
      const angles = [0, 0.44, -0.44, 0.87, -0.87, 1.31, -1.31];
      const standoffs = [baseStandoff, 2.2, 1.8];
      let foundSpot = false;
      for (const r of standoffs) {
        for (const aOff of angles) {
          const a = baseAngle + aOff;
          const cx = driveTarget.x + Math.cos(a) * r;
          const cz = driveTarget.y + Math.sin(a) * r;
          if (this.isDogPosWalkable(cx, cz)) {
            idealSpot.set(cx, cz);
            foundSpot = true;
            break;
          }
        }
        if (foundSpot) break;
      }
      if (!foundSpot) {
        idealSpot.x = THREE.MathUtils.clamp(idealSpot.x, -PLAY_BOUND_X + 0.35, PLAY_BOUND_X - 0.35);
        idealSpot.y = THREE.MathUtils.clamp(idealSpot.y, -PLAY_BOUND_Z + 0.35, PLAY_BOUND_Z - 0.35);
      }
    }

    // Navigate via clear straight line or A* around walls, pond, obstacles, and sheep
    const target = this.findDogWaypoint(dog.pos, idealSpot, driveTarget, 2.4);

    // Bounded perpendicular dodge if tractor is dangerously close (hit radius = 1.35)
    if (tractorPos) {
      const dogTractorDist = dog.pos.distanceTo(tractorPos);
      const targetTractorDist = target.distanceTo(tractorPos);
      if (dogTractorDist < 4.2 || targetTractorDist < 2.6) {
        const perpA = new THREE.Vector2(-this.tractorVel.y, this.tractorVel.x);
        const perpB = new THREE.Vector2(this.tractorVel.y, -this.tractorVel.x);
        const toDog = dog.pos.clone().sub(tractorPos);
        const side = toDog.dot(perpA) >= 0 ? perpA : perpB;
        const dodgeTarget = dog.pos.clone().addScaledVector(side, 3.4);
        dodgeTarget.x = THREE.MathUtils.clamp(dodgeTarget.x, -PLAY_BOUND_X + 0.35, PLAY_BOUND_X - 0.35);
        dodgeTarget.y = THREE.MathUtils.clamp(dodgeTarget.y, -PLAY_BOUND_Z + 0.35, PLAY_BOUND_Z - 0.35);
        target.copy(dodgeTarget);
      }
    }

    // Anti-stall tangential nudge if dog gets wedged against geometry (e.g. pen post or kennel)
    if (this.dogStuckTimer === 0) {
      this.lastDogPos.copy(dog.pos);
    }
    if (this.stuckNudgeTimer > 0) {
      this.stuckNudgeTimer -= stepDt;
      const toGoal = idealSpot.clone().sub(dog.pos);
      if (toGoal.lengthSq() < 1e-4) toGoal.copy(pushDir);
      else toGoal.normalize();
      const perpA = new THREE.Vector2(-toGoal.y * this.stuckSign, toGoal.x * this.stuckSign);
      const perpB = perpA.clone().negate();
      const candA = dog.pos.clone().addScaledVector(perpA, 3.0);
      const candB = dog.pos.clone().addScaledVector(perpB, 3.0);
      const chosen = this.isDogPosWalkable(candA.x, candA.y)
        ? candA
        : this.isDogPosWalkable(candB.x, candB.y)
          ? candB
          : dog.pos.clone().addScaledVector(toGoal, -2.5);
      target.copy(chosen);
      target.x = THREE.MathUtils.clamp(target.x, -PLAY_BOUND_X + 0.35, PLAY_BOUND_X - 0.35);
      target.y = THREE.MathUtils.clamp(target.y, -PLAY_BOUND_Z + 0.35, PLAY_BOUND_Z - 0.35);
    } else {
      this.dogStuckTimer += stepDt;
      if (this.dogStuckTimer >= 0.7) {
        if (dog.pos.distanceTo(this.lastDogPos) < 0.35 && dog.pos.distanceTo(idealSpot) > 1.2) {
          this.stuckSign = -this.stuckSign;
          this.stuckNudgeTimer = 0.65;
        }
        this.lastDogPos.copy(dog.pos);
        this.dogStuckTimer = 0;
      }
    }

    // Smart Barking: only when positioned behind target sheep aligned with pushDir
    let shouldBark = false;
    const distToIdeal = dog.pos.distanceTo(idealSpot);
    const distToDrive = dog.pos.distanceTo(driveTarget);
    if (
      dog.barkCooldown <= 0 &&
      distToIdeal < 2.8 &&
      distToDrive >= 1.6 &&
      distToDrive <= dog.breed.barkRange * 0.88
    ) {
      const dogFwdX = Math.sin(dog.heading);
      const dogFwdZ = Math.cos(dog.heading);
      const alignDot = dogFwdX * pushDir.x + dogFwdZ * pushDir.y;
      if (alignDot > 0.65) {
        for (const s of unherded) {
          const sdx = s.pos.x - dog.pos.x;
          const sdz = s.pos.y - dog.pos.y;
          const sd = Math.hypot(sdx, sdz);
          if (sd > 1e-4 && sd <= dog.breed.barkRange * 0.92) {
            const inFrontDot = (sdx * dogFwdX + sdz * dogFwdZ) / sd;
            if (inFrontDot > 0.35) {
              shouldBark = true;
              break;
            }
          }
        }
      }
    }

    this.cachedTarget.copy(target);
    this.hasCachedTarget = true;
    return { target: this.cachedTarget, shouldBark };
  }
}
