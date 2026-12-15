import fs from 'fs';
import os from 'os';
import path from 'path';
import type { WorkspaceData } from '../src/types/finance.ts';
import { createEmptyWorkspace } from '../src/data/seedData.ts';
import { validateWorkspaceImport } from '../src/utils/finance.ts';
import {
  fetchRemoteStateRaw,
  isRemoteKvConfigured,
  RemoteStoreError,
  writeRemoteStateRaw,
} from './remoteStore.ts';

export { RemoteStoreError };
export type StorageBackendMode = 'remote_kv' | 'local_disk' | 'ephemeral_tmp';

export interface StoredOwnerCredential {
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  rotatedByOwner?: boolean;
}

export interface StoredUserAccount {
  id: string;
  username: string;
  displayName: string;
  salt: string;
  passwordHash: string;
  recoveryQuestion?: string;
  recoveryAnswerSalt?: string;
  recoveryAnswerHash?: string;
  recoveryCodeSalt?: string;
  recoveryCodeHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSession {
  tokenHash: string;
  username: string;
  expiresAt: number;
}

export interface UserWorkspaceSlot {
  workspace: WorkspaceData;
  revision: number;
  updatedAt: string;
  appliedMutationIds: string[];
}

export interface RevokedSessionEntry {
  tokenHash: string;
  expiresAt: number;
}

export interface DatabaseState {
  owner: StoredOwnerCredential | null;
  users: StoredUserAccount[];
  sessions: StoredSession[];
  revokedSessions?: RevokedSessionEntry[];
  sessionSigningKey?: string;
  // Primary/default workspace (used for legacy 'charan' account & unit tests)
  workspace: WorkspaceData;
  revision: number;
  updatedAt: string;
  appliedMutationIds: string[];
  // Per-user isolated workspaces keyed by lowercase username
  userWorkspaces: Record<string, UserWorkspaceSlot>;
}

export interface WorkspaceUpdateEvent {
  revision: number;
  updatedAt: string;
  clientId?: string;
  username?: string;
}

type WorkspaceUpdateListener = (event: WorkspaceUpdateEvent) => void;

const MAX_MUTATION_HISTORY = 250;
const PRIMARY_OWNER_KEY = 'charan';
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
    const resolvedConfigured = path.resolve(configured);
    if (isDirWritable(resolvedConfigured)) {
      return resolvedConfigured;
    }
  }
  if (!process.env.VERCEL) {
    const preferred = path.resolve(process.cwd(), 'data');
    if (isDirWritable(preferred)) {
      return preferred;
    }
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

function normalizeUserKey(username?: string): string {
  const clean = (username ?? '').trim().toLowerCase();
  return clean || PRIMARY_OWNER_KEY;
}

function usesPrimaryWorkspaceSlot(username?: string): boolean {
  return normalizeUserKey(username) === PRIMARY_OWNER_KEY;
}

function createInitialDb(): DatabaseState {
  return {
    owner: null,
    users: [],
    sessions: [],
    revokedSessions: [],
    workspace: createEmptyWorkspace('Personal Ledger', ''),
    revision: 0,
    updatedAt: new Date().toISOString(),
    appliedMutationIds: [],
    userWorkspaces: {},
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

function sanitizeUserWorkspaces(
  raw: unknown
): Record<string, UserWorkspaceSlot> {
  const out: Record<string, UserWorkspaceSlot> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const slot = value as Partial<UserWorkspaceSlot>;
    const validWs = validateWorkspaceImport(slot.workspace);
    if (!validWs) continue;
    out[key.toLowerCase()] = {
      workspace: validWs,
      revision:
        typeof slot.revision === 'number' && Number.isInteger(slot.revision) && slot.revision >= 0
          ? slot.revision
          : 0,
      updatedAt:
        typeof slot.updatedAt === 'string' && slot.updatedAt.length > 0
          ? slot.updatedAt
          : new Date().toISOString(),
      appliedMutationIds: Array.isArray(slot.appliedMutationIds)
        ? slot.appliedMutationIds
            .filter((id): id is string => typeof id === 'string')
            .slice(-MAX_MUTATION_HISTORY)
        : [],
    };
  }
  return out;
}

function sanitizeUsers(raw: unknown): StoredUserAccount[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is StoredUserAccount => {
    if (!item || typeof item !== 'object') return false;
    const u = item as Partial<StoredUserAccount>;
    return (
      typeof u.id === 'string' &&
      typeof u.username === 'string' &&
      u.username.trim().length > 0 &&
      typeof u.salt === 'string' &&
      typeof u.passwordHash === 'string'
    );
  });
}

function parseDatabaseStateFromRaw(raw: string): DatabaseState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    const validWs = validateWorkspaceImport(parsed.workspace);
    if (!validWs) return null;
    const revision =
      typeof parsed.revision === 'number' && Number.isInteger(parsed.revision) && parsed.revision >= 0
        ? parsed.revision
        : 0;
    const updatedAt =
      typeof parsed.updatedAt === 'string' && parsed.updatedAt.length > 0
        ? parsed.updatedAt
        : new Date().toISOString();
    const appliedMutationIds = Array.isArray(parsed.appliedMutationIds)
      ? parsed.appliedMutationIds
          .filter((id): id is string => typeof id === 'string')
          .slice(-MAX_MUTATION_HISTORY)
      : [];
    const revokedSessions = Array.isArray(parsed.revokedSessions)
      ? parsed.revokedSessions.filter(
          (item): item is RevokedSessionEntry =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as RevokedSessionEntry).tokenHash === 'string' &&
            typeof (item as RevokedSessionEntry).expiresAt === 'number' &&
            Number.isFinite((item as RevokedSessionEntry).expiresAt)
        )
      : [];
    const sessionSigningKey =
      typeof parsed.sessionSigningKey === 'string' && /^[a-f0-9]{64}$/i.test(parsed.sessionSigningKey)
        ? parsed.sessionSigningKey
        : undefined;
    return {
      owner: parsed.owner ?? null,
      users: sanitizeUsers(parsed.users),
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      revokedSessions,
      sessionSigningKey,
      workspace: validWs,
      revision,
      updatedAt,
      appliedMutationIds,
      userWorkspaces: sanitizeUserWorkspaces(parsed.userWorkspaces),
    };
  } catch {
    return null;
  }
}

export function getStorageBackendInfo(): {
  mode: StorageBackendMode;
  durableAcrossRedeploys: boolean;
} {
  if (isRemoteKvConfigured()) {
    return { mode: 'remote_kv', durableAcrossRedeploys: true };
  }
  if (process.env.VERCEL) {
    return { mode: 'ephemeral_tmp', durableAcrossRedeploys: false };
  }
  return { mode: 'local_disk', durableAcrossRedeploys: true };
}

export async function hydrateDbFromRemote(): Promise<void> {
  if (!isRemoteKvConfigured()) return;
  const raw = await fetchRemoteStateRaw();
  if (!raw) return;
  const parsed = parseDatabaseStateFromRaw(raw);
  if (!parsed) return;
  writeDb(parsed);
}

export async function flushDbToRemote(): Promise<void> {
  if (!isRemoteKvConfigured()) return;
  const state = readDb();
  await writeRemoteStateRaw(JSON.stringify(state));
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
      const parsed = parseDatabaseStateFromRaw(raw);
      if (parsed) {
        cachedDb = parsed;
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
  const activeRevoked = (state.revokedSessions ?? []).filter((r) => r.expiresAt > now);
  const changed =
    active.length !== state.sessions.length ||
    activeRevoked.length !== (state.revokedSessions ?? []).length;
  if (changed) {
    state.sessions = active;
    state.revokedSessions = activeRevoked;
    writeDb(state);
  }
}

export function getUserWorkspaceSlot(
  db: DatabaseState,
  username?: string,
  displayName?: string
): UserWorkspaceSlot {
  if (usesPrimaryWorkspaceSlot(username)) {
    return {
      workspace: db.workspace,
      revision: db.revision,
      updatedAt: db.updatedAt,
      appliedMutationIds: db.appliedMutationIds,
    };
  }
  const key = normalizeUserKey(username);
  const existing = db.userWorkspaces[key];
  if (existing) {
    return existing;
  }
  const created: UserWorkspaceSlot = {
    workspace: createEmptyWorkspace(displayName || username || 'Personal Ledger', ''),
    revision: 0,
    updatedAt: new Date().toISOString(),
    appliedMutationIds: [],
  };
  db.userWorkspaces[key] = created;
  return created;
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
  username?: string;
  deferNotify?: boolean;
}

export interface WorkspaceTransactionOutcome<T> {
  result: T;
  revision: number;
  updatedAt: string;
  workspace: WorkspaceData;
  duplicate: boolean;
}

/**
 * Executes an atomic workspace mutation scoped to the authenticated user's
 * isolated workspace with monotonic revision tracking, idempotent mutationId
 * deduplication, durable disk commit, and real-time cross-device broadcast.
 */
export function runWorkspaceTransaction<T>(
  mutator: (draft: DatabaseState) => T,
  options: WorkspaceTransactionOptions = {}
): WorkspaceTransactionOutcome<T> {
  const current = readDb();
  const userKey = normalizeUserKey(options.username);
  const isPrimary = usesPrimaryWorkspaceSlot(options.username);

  const cleanMutationId =
    typeof options.mutationId === 'string' && options.mutationId.trim().length > 0
      ? options.mutationId.trim().slice(0, 120)
      : undefined;

  const existingSlot = isPrimary
    ? {
        workspace: current.workspace,
        revision: current.revision,
        updatedAt: current.updatedAt,
        appliedMutationIds: current.appliedMutationIds,
      }
    : current.userWorkspaces[userKey];

  if (cleanMutationId && existingSlot && existingSlot.appliedMutationIds.includes(cleanMutationId)) {
    return {
      result: undefined as unknown as T,
      revision: existingSlot.revision,
      updatedAt: existingSlot.updatedAt,
      workspace: existingSlot.workspace,
      duplicate: true,
    };
  }

  const draft = structuredClone(current);
  const savedPrimarySlot = isPrimary
    ? null
    : {
        workspace: draft.workspace,
        revision: draft.revision,
        updatedAt: draft.updatedAt,
        appliedMutationIds: draft.appliedMutationIds,
      };

  // Temporarily project the authenticated user's workspace onto draft.workspace so all
  // transactional engines (workspaceEngine, loanEngine, salaryEngine) operate transparently.
  if (!isPrimary) {
    const account = draft.users.find((u) => u.username.toLowerCase() === userKey);
    const slot = getUserWorkspaceSlot(draft, userKey, account?.displayName);
    draft.workspace = slot.workspace;
    draft.revision = slot.revision;
    draft.updatedAt = slot.updatedAt;
    draft.appliedMutationIds = slot.appliedMutationIds;
  }

  const result = mutator(draft);

  const normalizedWorkspace: WorkspaceData = {
    ...draft.workspace,
    settings: {
      ...draft.workspace.settings,
      currency: 'INR',
    },
  };
  const nextRevision = (Number.isInteger(draft.revision) ? draft.revision : 0) + 1;
  const nextUpdatedAt = new Date().toISOString();
  const nextAppliedIds = cleanMutationId
    ? [...draft.appliedMutationIds, cleanMutationId].slice(-MAX_MUTATION_HISTORY)
    : draft.appliedMutationIds;

  if (isPrimary) {
    draft.workspace = normalizedWorkspace;
    draft.revision = nextRevision;
    draft.updatedAt = nextUpdatedAt;
    draft.appliedMutationIds = nextAppliedIds;
  } else if (savedPrimarySlot) {
    draft.userWorkspaces[userKey] = {
      workspace: normalizedWorkspace,
      revision: nextRevision,
      updatedAt: nextUpdatedAt,
      appliedMutationIds: nextAppliedIds,
    };
    draft.workspace = savedPrimarySlot.workspace;
    draft.revision = savedPrimarySlot.revision;
    draft.updatedAt = savedPrimarySlot.updatedAt;
    draft.appliedMutationIds = savedPrimarySlot.appliedMutationIds;
  }

  writeDb(draft);

  if (!options.deferNotify) {
    notifyWorkspaceUpdated({
      revision: nextRevision,
      updatedAt: nextUpdatedAt,
      clientId: options.clientId,
      username: userKey,
    });
  }

  return {
    result,
    revision: nextRevision,
    updatedAt: nextUpdatedAt,
    workspace: normalizedWorkspace,
    duplicate: false,
  };
}

let durableWriteQueue: Promise<unknown> = Promise.resolve();

/**
 * Executes an atomic workspace mutation and confirms durability with the
 * configured remote KV/Redis database (when present) before returning.
 * Serializes concurrent writes in-process, rolls back local state if remote
 * database confirmation fails, and only broadcasts sync events once confirmed.
 */
export async function runDurableWorkspaceTransaction<T>(
  mutator: (draft: DatabaseState) => T,
  options: WorkspaceTransactionOptions = {}
): Promise<WorkspaceTransactionOutcome<T>> {
  const run = async (): Promise<WorkspaceTransactionOutcome<T>> => {
    const remoteEnabled = isRemoteKvConfigured();
    if (remoteEnabled) {
      await hydrateDbFromRemote();
    }
    const snapshotBefore = structuredClone(readDb());
    const outcome = runWorkspaceTransaction(mutator, {
      ...options,
      deferNotify: remoteEnabled,
    });
    if (remoteEnabled && !outcome.duplicate) {
      try {
        await flushDbToRemote();
      } catch (err) {
        writeDb(snapshotBefore);
        throw err;
      }
      notifyWorkspaceUpdated({
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        clientId: options.clientId,
        username: normalizeUserKey(options.username),
      });
    }
    return outcome;
  };

  const next = durableWriteQueue.then(run, run);
  durableWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}
