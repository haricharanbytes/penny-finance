import fs from 'fs';
import path from 'path';
import type { WorkspaceData } from '../src/types/finance.ts';
import { createEmptyWorkspace } from '../src/data/seedData.ts';
import { validateWorkspaceImport } from '../src/utils/finance.ts';

export interface StoredOwnerCredential {
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSession {
  tokenHash: string;
  username: string;
  expiresAt: number;
}

export interface DatabaseState {
  owner: StoredOwnerCredential | null;
  sessions: StoredSession[];
  workspace: WorkspaceData;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.resolve(DATA_DIR, 'alder-ledger.json');

function ensureConfinement(targetPath: string): void {
  if (!targetPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
}

function createInitialDb(): DatabaseState {
  return {
    owner: null,
    sessions: [],
    workspace: createEmptyWorkspace('Personal Ledger', ''),
  };
}

let cachedDb: DatabaseState | null = null;

export function readDb(): DatabaseState {
  if (cachedDb) return cachedDb;
  ensureConfinement(DB_FILE);

  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      const validWs = validateWorkspaceImport(parsed.workspace);
      if (validWs) {
        cachedDb = {
          owner: parsed.owner ?? null,
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          workspace: validWs,
        };
        return cachedDb;
      }
    }
  } catch {
    // Fall through to initialize a clean database file
  }

  cachedDb = createInitialDb();
  writeDb(cachedDb);
  return cachedDb;
}

export function writeDb(state: DatabaseState): void {
  ensureConfinement(DB_FILE);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpPath = path.resolve(DATA_DIR, `alder-ledger.${process.pid}.${Date.now()}.tmp`);
  ensureConfinement(tmpPath);
  const serialized = JSON.stringify(state, null, 2);
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, DB_FILE);
  cachedDb = state;
}

export function pruneExpiredSessions(state: DatabaseState): void {
  const now = Date.now();
  const active = state.sessions.filter((s) => s.expiresAt > now);
  if (active.length !== state.sessions.length) {
    state.sessions = active;
    writeDb(state);
  }
}

/**
 * Executes a multi-step financial mutation atomically against a deep copy of the
 * database. If any validation or consistency check throws, the live state and
 * on-disk ledger remain completely unchanged.
 */
export function runDbTransaction<T>(mutator: (draft: DatabaseState) => T): T {
  const current = readDb();
  const draft = structuredClone(current);
  const result = mutator(draft);
  writeDb(draft);
  return result;
}

