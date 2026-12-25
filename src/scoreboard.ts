export interface ScoreEntry {
  id?: number;
  level: number;
  name: string;
  score: number;
  timeSec?: number;
}

const DB_NAME = 'iHerdScoreboardDB';
const DB_VERSION = 1;
const STORE_NAME = 'scores';
const FALLBACK_KEY = 'iherd_scoreboard_v1';
export const MAX_NAME_LENGTH = 10;
export const MAX_STORED_PER_LEVEL = 20;
export const DISPLAY_TOP_COUNT = 5;

export function sanitizePlayerName(raw: string): string {
  return raw.trim().slice(0, MAX_NAME_LENGTH);
}

/**
 * Compute per-level score from sheep count, par time, and completion time.
 * Faster completion yields a higher time bonus.
 */
export function calculateLevelScore(elapsedSec: number, parTimeSec: number, sheepCount: number): number {
  const basePoints = sheepCount * 100;
  const parRatio = Math.max(0, (parTimeSec * 2 - elapsedSec) / Math.max(parTimeSec, 1));
  const speedBonus = Math.round(parRatio * 500);
  return Math.max(100, basePoints + speedBonus);
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
        store.createIndex('by_level', 'level', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function readFallback(): ScoreEntry[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ScoreEntry[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(entries: ScoreEntry[]): void {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

export class ScoreboardDB {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDB(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDB();
    }
    return this.dbPromise;
  }

  public async addScore(level: number, rawName: string, score: number, timeSec: number): Promise<ScoreEntry> {
    const name = sanitizePlayerName(rawName);
    if (!name) {
      throw new Error('Player name is required');
    }
    const cleanScore = Math.max(0, Math.round(score));
    const cleanTimeSec = Math.max(0, Math.round(timeSec));
    const entry: ScoreEntry = { level, name, score: cleanScore, timeSec: cleanTimeSec };

    try {
      const db = await this.getDB();
      const saved = await new Promise<ScoreEntry>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.add(entry);
        req.onsuccess = () => {
          resolve({ ...entry, id: Number(req.result) });
        };
        req.onerror = () => reject(req.error ?? new Error('Failed to save score'));
      });
      await this.pruneLevel(db, level);
      return saved;
    } catch {
      const all = readFallback();
      const saved: ScoreEntry = { ...entry, id: Date.now() };
      all.push(saved);
      const levelEntries = all
        .filter((e) => e.level === level)
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_STORED_PER_LEVEL);
      const others = all.filter((e) => e.level !== level);
      writeFallback([...others, ...levelEntries]);
      return saved;
    }
  }

  private async pruneLevel(db: IDBDatabase, level: number): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('by_level');
      const req = idx.getAll(IDBKeyRange.only(level));
      req.onsuccess = () => {
        const rows = ((req.result as ScoreEntry[]) ?? []).sort((a, b) => b.score - a.score);
        for (const excess of rows.slice(MAX_STORED_PER_LEVEL)) {
          if (excess.id !== undefined) store.delete(excess.id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to prune scores'));
    });
  }

  public async getScoresForLevel(level: number, limit = DISPLAY_TOP_COUNT): Promise<ScoreEntry[]> {
    try {
      const db = await this.getDB();
      const rows = await new Promise<ScoreEntry[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const idx = store.index('by_level');
        const req = idx.getAll(IDBKeyRange.only(level));
        req.onsuccess = () => resolve((req.result as ScoreEntry[]) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Failed to read scores'));
      });
      return rows.sort((a, b) => b.score - a.score).slice(0, limit);
    } catch {
      return readFallback()
        .filter((e) => e.level === level)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
    }
  }
}
