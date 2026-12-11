import fs from 'fs';
import os from 'os';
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
  rotatedByOwner?: boolean;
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
  revision: number;
  updatedAt: string;
  appliedMutationIds: string[];
}

export interface WorkspaceUpdateEvent {
  revision: number;
  updatedAt: string;
  clientId?: string;
}

type WorkspaceUpdateListener = (event: WorkspaceUpdateEvent) => void;

const MAX_MUTATION_HISTORY = 250;
const updateListeners = new Set<WorkspaceUpdateListener>();

let resolvedFallbackDir: string | null = null;

function isDirWritable(dir: string): boolean {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    fs.accessSync(dir, fs.constants.W_OK | fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveDataDir(): string {
  const configured = (process.env.ALDER_DATA_DIR ?? '').trim();
  if (configured) {
    return path.resolve(configured);
  }
  const preferred = path.resolve(process.cwd(), 'data');
  if (isDirWritable(preferred)) {
    return preferred;
  }
  if (!resolvedFallbackDir) {
    resolvedFallbackDir = path.resolve(os.tmpdir(), 'alder-data');
    if (!fs.existsSync(resolvedFallbackDir)) {
      fs.mkdirSync(resolvedFallbackDir, { recursive: true, mode: 0o700 });
    }
  }
  return resolvedFallbackDir;
}

function getStoragePaths(): { dataDir: string; dbFile: string } {
  const dataDir = resolveDataDir();
  const dbFile = path.resolve(dataDir, 'alder-ledger.json');
  return { dataDir, dbFile };
}

function ensureConfinement(dataDir: string, targetPath: string): void {
  const prefix = dataDir.endsWith(path.sep) ? dataDir : `${dataDir}${path.sep}`;
  if (!targetPath.startsWith(prefix)) {
    throw new Error('Invalid storage path');
  }
}

function createInitialDb(): DatabaseState {
  return {
    owner: null,
    sessions: [],
    workspace: createEmptyWorkspace('Personal Ledger', ''),
    revision: 0,
    updatedAt: new Date().toISOString(),
    appliedMutationIds: [],
  };
}

let cachedDb: DatabaseState | null = null;
let cachedFilePath: string | null = null;
let cachedStatSig: string | null = null;

function readFileStatSig(filePath: string): string | null {
  try {
    const st = fs.statSync(filePath);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
}

export function subscribeWorkspaceUpdates(listener: WorkspaceUpdateListener): () => void {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
}

export function notifyWorkspaceUpdated(event: WorkspaceUpdateEvent): void {
  for (const listener of updateListeners) {
    try {
      listener(event);
    } catch {
      // Never let one broken subscriber interrupt other devices
    }
  }
}

export function resetDbCacheForTests(): void {
  cachedDb = null;
  cachedFilePath = null;
  cachedStatSig = null;
}

export function readDb(): DatabaseState {
  const { dataDir, dbFile } = getStoragePaths();
  ensureConfinement(dataDir, dbFile);

  const diskSig = readFileStatSig(dbFile);
  if (cachedDb && cachedFilePath === dbFile && diskSig !== null && cachedStatSig === diskSig) {
    return cachedDb;
  }

  try {
    if (diskSig !== null && fs.existsSync(dbFile)) {
      const raw = fs.readFileSync(dbFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      const validWs = validateWorkspaceImport(parsed.workspace);
      if (validWs) {
        const revision =
          typeof parsed.revision === 'number' && Number.isInteger(parsed.revision) && parsed.revision >= 0
            ? parsed.revision
            : 0;
        const updatedAt =
          typeof parsed.updatedAt === 'string' && parsed.updatedAt.length > 0
            ? parsed.updatedAt
            : new Date().toISOString();
        const appliedMutationIds = Array.isArray(parsed.appliedMutationIds)
          ? parsed.appliedMutationIds.filter((id): id is string => typeof id === 'string').slice(-MAX_MUTATION_HISTORY)
          : [];

        cachedDb = {
          owner: parsed.owner ?? null,
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          workspace: validWs,
          revision,
          updatedAt,
          appliedMutationIds,
        };
        cachedFilePath = dbFile;
        cachedStatSig = diskSig;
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
  const { dataDir, dbFile } = getStoragePaths();
  ensureConfinement(dataDir, dbFile);

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }

  const tmpPath = path.resolve(
    dataDir,
    `alder-ledger.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`
  );
  ensureConfinement(dataDir, tmpPath);

  const serialized = JSON.stringify(state, null, 2);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w', 0o600);
    fs.writeFileSync(fd, serialized, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, dbFile);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close cleanup failure
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore temp cleanup failure
    }
    throw err;
  }

  cachedDb = state;
  cachedFilePath = dbFile;
  cachedStatSig = readFileStatSig(dbFile);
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

export interface WorkspaceTransactionOptions {
  clientId?: string;
  mutationId?: string;
}

export interface WorkspaceTransactionOutcome<T> {
  result: T;
  revision: number;
  updatedAt: string;
  workspace: WorkspaceData;
  duplicate: boolean;
}

/**
 * Executes an atomic workspace mutation with monotonic revision tracking,
 * idempotent mutationId deduplication, durable disk commit, and real-time
 * cross-device broadcast to all connected sessions.
 */
export function runWorkspaceTransaction<T>(
  mutator: (draft: DatabaseState) => T,
  options: WorkspaceTransactionOptions = {}
): WorkspaceTransactionOutcome<T> {
  const current = readDb();
  const cleanMutationId =
    typeof options.mutationId === 'string' && options.mutationId.trim().length > 0
      ? options.mutationId.trim().slice(0, 120)
      : undefined;

  if (cleanMutationId && current.appliedMutationIds.includes(cleanMutationId)) {
    return {
      result: undefined as unknown as T,
      revision: current.revision,
      updatedAt: current.updatedAt,
      workspace: current.workspace,
      duplicate: true,
    };
  }

  const draft = structuredClone(current);
  const result = mutator(draft);

  draft.workspace = {
    ...draft.workspace,
    settings: {
      ...draft.workspace.settings,
      currency: 'INR',
    },
  };
  draft.revision = (Number.isInteger(draft.revision) ? draft.revision : 0) + 1;
  draft.updatedAt = new Date().toISOString();

  if (cleanMutationId) {
    draft.appliedMutationIds = [...draft.appliedMutationIds, cleanMutationId].slice(-MAX_MUTATION_HISTORY);
  }

  writeDb(draft);

  notifyWorkspaceUpdated({
    revision: draft.revision,
    updatedAt: draft.updatedAt,
    clientId: options.clientId,
  });

  return {
    result,
    revision: draft.revision,
    updatedAt: draft.updatedAt,
    workspace: draft.workspace,
    duplicate: false,
  };
}
