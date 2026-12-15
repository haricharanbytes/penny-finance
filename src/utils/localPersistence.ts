import type {
  Budget,
  Category,
  JournalEntry,
  LoanRecord,
  SalaryRecord,
  SavingsGoal,
  Subscription,
  Transaction,
  WorkspaceData,
} from '../types/finance';
import { validateWorkspaceImport } from './finance';

export interface PersistedLocalLedger {
  schemaVersion: 1;
  ownerKey: string;
  revision: number;
  updatedAt: string;
  savedLocallyAt: string;
  workspace: WorkspaceData;
  pendingMutationCount: number;
}

export interface PendingLocalMutationRecord {
  mutationId: string;
  op: string;
  payload: Record<string, unknown>;
}

export type ReconcileAction =
  | { kind: 'use_server'; workspace: WorkspaceData; revision: number; updatedAt: string }
  | { kind: 'restore_server_from_local'; workspace: WorkspaceData; revision: number; updatedAt: string }
  | { kind: 'merge_and_push'; workspace: WorkspaceData; revision: number; updatedAt: string };

const IDB_DB_NAME = 'alder_local_finance_db';
const IDB_STORE_NAME = 'ledgers';
const IDB_VERSION = 1;
const LS_LEDGER_PREFIX = 'alder_local_ledger_v1:';
const LS_QUEUE_PREFIX = 'alder_local_queue_v1:';
const BROADCAST_CHANNEL_NAME = 'alder_local_sync_v1';

function normalizeOwnerKey(username?: string): string {
  const clean = (username ?? 'owner').trim().toLowerCase().replace(/[^a-z0-9._@-]/g, '');
  return clean || 'owner';
}

/**
 * Returns true if the workspace contains any user-entered financial data
 * (transactions, loans, salary records/config, budgets, bills, goals, journal, or custom categories).
 */
export function hasFinancialData(workspace: WorkspaceData | null | undefined): boolean {
  if (!workspace) return false;
  if (workspace.transactions.length > 0) return true;
  if (workspace.budgets.length > 0) return true;
  if (workspace.subscriptions.length > 0) return true;
  if (workspace.goals.length > 0) return true;
  if (workspace.journal.length > 0) return true;
  if ((workspace.loans?.length ?? 0) > 0) return true;
  if ((workspace.salaryHistory?.length ?? 0) > 0) return true;
  if ((workspace.salaryConfig?.fixedAmount ?? 0) > 0) return true;
  if (workspace.categories.some((c) => c.isCustom)) return true;
  return false;
}

function mergeById<T extends { id: string }>(
  base: T[],
  incoming: T[],
  pickPreferred: (a: T, b: T) => T = (_a, b) => b
): T[] {
  const map = new Map<string, T>();
  for (const item of base) {
    map.set(item.id, item);
  }
  for (const item of incoming) {
    const existing = map.get(item.id);
    map.set(item.id, existing ? pickPreferred(existing, item) : item);
  }
  return Array.from(map.values());
}

/**
 * Deterministically merges two WorkspaceData snapshots (e.g., from two different devices)
 * without duplicating records or losing entries from either device.
 */
export function mergeWorkspaces(base: WorkspaceData, incoming: WorkspaceData): WorkspaceData {
  // Categories: preserve defaults + merge custom categories without duplicating name+type
  const mergedCategories: Category[] = [...base.categories];
  const catIds = new Set(mergedCategories.map((c) => c.id));
  const catKeys = new Set(mergedCategories.map((c) => `${c.type}:${c.name.trim().toLowerCase()}`));
  for (const cat of incoming.categories) {
    const key = `${cat.type}:${cat.name.trim().toLowerCase()}`;
    if (!catIds.has(cat.id) && !catKeys.has(key)) {
      mergedCategories.push(cat);
      catIds.add(cat.id);
      catKeys.add(key);
    }
  }

  // Transactions: union by ID (sorted newest first)
  const mergedTransactions: Transaction[] = mergeById(
    base.transactions,
    incoming.transactions,
    (a, b) => (b.createdAt >= a.createdAt ? b : a)
  ).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  // Budgets: deduplicate by categoryId (incoming overrides limit if same category)
  const budgetByCat = new Map<string, Budget>();
  for (const b of base.budgets) budgetByCat.set(b.categoryId, b);
  for (const b of incoming.budgets) budgetByCat.set(b.categoryId, b);
  const mergedBudgets = Array.from(budgetByCat.values());

  // Subscriptions: merge by ID and union paidMonths so no recurring bill is double-charged
  const mergedSubscriptions: Subscription[] = mergeById(
    base.subscriptions,
    incoming.subscriptions,
    (a, b) => ({
      ...b,
      paidMonths: Array.from(new Set([...(a.paidMonths ?? []), ...(b.paidMonths ?? [])])).sort(),
    })
  );

  // Goals: merge by ID, keeping higher saved progress when same goal exists on both devices
  const mergedGoals: SavingsGoal[] = mergeById(base.goals, incoming.goals, (a, b) => ({
    ...b,
    currentAmount: Math.max(a.currentAmount, b.currentAmount),
  }));

  // Journal: union by ID (sorted newest first)
  const mergedJournal: JournalEntry[] = mergeById(
    base.journal,
    incoming.journal,
    (a, b) => (b.createdAt >= a.createdAt ? b : a)
  ).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  // Loans: merge by ID, union payments & auditLog, prefer newer updatedAt metadata
  const mergedLoans: LoanRecord[] = mergeById(
    base.loans ?? [],
    incoming.loans ?? [],
    (a, b) => {
      const newer = b.updatedAt >= a.updatedAt ? b : a;
      const payments = mergeById(a.payments ?? [], b.payments ?? [], (p1, p2) =>
        p2.createdAt >= p1.createdAt ? p2 : p1
      ).sort((p1, p2) => p1.date.localeCompare(p2.date) || p1.createdAt.localeCompare(p2.createdAt));
      const auditLog = mergeById(a.auditLog ?? [], b.auditLog ?? [], (e1, e2) =>
        e2.timestamp >= e1.timestamp ? e2 : e1
      ).sort((e1, e2) => e1.timestamp.localeCompare(e2.timestamp));
      return {
        ...newer,
        payments,
        auditLog,
      };
    }
  );

  // Salary history: merge by ID and deduplicate same monthKey preferring received / newer updatedAt
  const byIdSalary = mergeById(
    base.salaryHistory ?? [],
    incoming.salaryHistory ?? [],
    (a, b) => {
      if (a.status === 'received' && b.status !== 'received') return a;
      if (b.status === 'received' && a.status !== 'received') return b;
      return b.updatedAt >= a.updatedAt ? b : a;
    }
  );
  const salaryByMonth = new Map<string, SalaryRecord>();
  for (const rec of byIdSalary) {
    const existing = salaryByMonth.get(rec.monthKey);
    if (!existing) {
      salaryByMonth.set(rec.monthKey, rec);
    } else if (existing.status !== 'received' && rec.status === 'received') {
      salaryByMonth.set(rec.monthKey, rec);
    } else if (existing.status === rec.status && rec.updatedAt > existing.updatedAt) {
      salaryByMonth.set(rec.monthKey, rec);
    }
  }
  const mergedSalaryHistory = Array.from(salaryByMonth.values()).sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );

  const mergedSalaryConfig =
    (incoming.salaryConfig?.fixedAmount ?? 0) > 0
      ? incoming.salaryConfig
      : base.salaryConfig ?? incoming.salaryConfig;

  return {
    profile: {
      name: incoming.profile.name || base.profile.name,
      email: incoming.profile.email || base.profile.email,
      monthlyIncomeTarget:
        incoming.profile.monthlyIncomeTarget > 0
          ? incoming.profile.monthlyIncomeTarget
          : base.profile.monthlyIncomeTarget,
    },
    settings: {
      ...base.settings,
      ...incoming.settings,
      currency: 'INR',
    },
    categories: mergedCategories,
    transactions: mergedTransactions,
    budgets: mergedBudgets,
    subscriptions: mergedSubscriptions,
    goals: mergedGoals,
    journal: mergedJournal,
    loans: mergedLoans,
    salaryConfig: mergedSalaryConfig,
    salaryHistory: mergedSalaryHistory,
  };
}

/**
 * Pure reconciliation policy comparing a device's locally stored ledger against
 * the server's current state:
 * - Protects against ephemeral server restarts wiping user data back to rev 0.
 * - Honors intentional "Clear All Data" resets (which increment server revision > 0).
 * - Merges cleanly if a device accumulated offline edits while another device updated the server.
 */
export function reconcileLocalAndServerState(params: {
  local: PersistedLocalLedger | null;
  serverWorkspace: WorkspaceData;
  serverRevision: number;
  serverUpdatedAt: string;
  hasPendingLocalMutations?: boolean;
}): ReconcileAction {
  const { local, serverWorkspace, serverRevision, serverUpdatedAt, hasPendingLocalMutations } = params;

  if (!local) {
    return {
      kind: 'use_server',
      workspace: serverWorkspace,
      revision: serverRevision,
      updatedAt: serverUpdatedAt,
    };
  }

  const localHasData = hasFinancialData(local.workspace);
  const serverHasData = hasFinancialData(serverWorkspace);

  // Case 1: Ephemeral server reset (rev 0 & completely empty) while this device holds real saved data
  if (serverRevision === 0 && !serverHasData && localHasData) {
    return {
      kind: 'restore_server_from_local',
      workspace: local.workspace,
      revision: local.revision,
      updatedAt: local.updatedAt,
    };
  }

  // Case 2: Both server and local have diverged (e.g., offline local edits + remote device updates)
  if (hasPendingLocalMutations && localHasData && serverHasData && serverRevision > local.revision) {
    return {
      kind: 'merge_and_push',
      workspace: mergeWorkspaces(serverWorkspace, local.workspace),
      revision: serverRevision,
      updatedAt: new Date().toISOString(),
    };
  }

  // Case 3: Local device is ahead of server (e.g. saved locally while server was unreachable)
  if (local.revision > serverRevision && localHasData && !serverHasData) {
    return {
      kind: 'restore_server_from_local',
      workspace: local.workspace,
      revision: local.revision,
      updatedAt: local.updatedAt,
    };
  }

  // Default: Server is authoritative (including intentional Clear All Data where serverRevision > local.revision)
  return {
    kind: 'use_server',
    workspace: serverWorkspace,
    revision: serverRevision,
    updatedAt: serverUpdatedAt,
  };
}

// ── Browser IndexedDB + localStorage Persistence Adapter ────────────────────

function openLedgerDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const idb = window.indexedDB;
      if (!idb) {
        resolve(null);
        return;
      }
      const req = idb.open(IDB_DB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME, { keyPath: 'ownerKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function parsePersistedLedger(raw: unknown, ownerKey: string): PersistedLocalLedger | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PersistedLocalLedger>;
  const validWs = validateWorkspaceImport(obj.workspace);
  if (!validWs) return null;
  return {
    schemaVersion: 1,
    ownerKey,
    revision:
      typeof obj.revision === 'number' && Number.isInteger(obj.revision) && obj.revision >= 0
        ? obj.revision
        : 0,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    savedLocallyAt:
      typeof obj.savedLocallyAt === 'string' ? obj.savedLocallyAt : new Date().toISOString(),
    workspace: {
      ...validWs,
      settings: {
        ...validWs.settings,
        currency: 'INR',
      },
    },
    pendingMutationCount:
      typeof obj.pendingMutationCount === 'number' && obj.pendingMutationCount >= 0
        ? obj.pendingMutationCount
        : 0,
  };
}

export function readLocalLedgerSync(username?: string): PersistedLocalLedger | null {
  if (typeof window === 'undefined') return null;
  const ownerKey = normalizeOwnerKey(username);
  try {
    const rawStr = window.localStorage.getItem(`${LS_LEDGER_PREFIX}${ownerKey}`);
    if (!rawStr) return null;
    return parsePersistedLedger(JSON.parse(rawStr), ownerKey);
  } catch {
    return null;
  }
}

export async function readLocalLedger(username?: string): Promise<PersistedLocalLedger | null> {
  const ownerKey = normalizeOwnerKey(username);
  const fromLs = readLocalLedgerSync(ownerKey);

  const db = await openLedgerDb();
  if (!db) return fromLs;

  const fromIdb = await new Promise<PersistedLocalLedger | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const getReq = store.get(ownerKey);
      getReq.onsuccess = () => resolve(parsePersistedLedger(getReq.result, ownerKey));
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  db.close();

  if (fromIdb && fromLs) {
    if (fromIdb.revision !== fromLs.revision) {
      return fromIdb.revision > fromLs.revision ? fromIdb : fromLs;
    }
    return fromIdb.savedLocallyAt >= fromLs.savedLocallyAt ? fromIdb : fromLs;
  }
  return fromIdb ?? fromLs;
}

export async function saveLocalLedger(params: {
  username?: string;
  workspace: WorkspaceData;
  revision: number;
  updatedAt: string;
  pendingMutationCount?: number;
  broadcastClientId?: string;
}): Promise<PersistedLocalLedger> {
  const ownerKey = normalizeOwnerKey(params.username);
  const record: PersistedLocalLedger = {
    schemaVersion: 1,
    ownerKey,
    revision: Math.max(0, Math.floor(params.revision)),
    updatedAt: params.updatedAt || new Date().toISOString(),
    savedLocallyAt: new Date().toISOString(),
    workspace: {
      ...params.workspace,
      settings: {
        ...params.workspace.settings,
        currency: 'INR',
      },
    },
    pendingMutationCount: params.pendingMutationCount ?? 0,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${LS_LEDGER_PREFIX}${ownerKey}`, JSON.stringify(record));
    } catch {
      // Ignore quota exceeded on localStorage mirror; IndexedDB below holds full payload
    }

    const db = await openLedgerDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
          tx.objectStore(IDB_STORE_NAME).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      db.close();
    }

    // Notify other open tabs on this same device immediately
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        ch.postMessage({
          type: 'local_ledger_updated',
          ownerKey,
          revision: record.revision,
          savedLocallyAt: record.savedLocallyAt,
          clientId: params.broadcastClientId,
        });
        ch.close();
      } catch {
        // Ignore BroadcastChannel errors in restricted contexts
      }
    }
  }

  return record;
}

export function savePendingMutationsLocal(
  username: string | undefined,
  items: PendingLocalMutationRecord[]
): void {
  if (typeof window === 'undefined') return;
  const ownerKey = normalizeOwnerKey(username);
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(`${LS_QUEUE_PREFIX}${ownerKey}`);
    } else {
      window.localStorage.setItem(`${LS_QUEUE_PREFIX}${ownerKey}`, JSON.stringify(items.slice(0, 200)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPendingMutationsLocal(username?: string): PendingLocalMutationRecord[] {
  if (typeof window === 'undefined') return [];
  const ownerKey = normalizeOwnerKey(username);
  try {
    const raw = window.localStorage.getItem(`${LS_QUEUE_PREFIX}${ownerKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingLocalMutationRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.mutationId === 'string' &&
        typeof item.op === 'string' &&
        Boolean(item.payload) &&
        typeof item.payload === 'object'
    );
  } catch {
    return [];
  }
}

export async function clearLocalLedger(username?: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const ownerKey = normalizeOwnerKey(username);
  try {
    window.localStorage.removeItem(`${LS_LEDGER_PREFIX}${ownerKey}`);
    window.localStorage.removeItem(`${LS_QUEUE_PREFIX}${ownerKey}`);
  } catch {
    // Ignore storage access errors
  }
  const db = await openLedgerDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        tx.objectStore(IDB_STORE_NAME).delete(ownerKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
}

export function subscribeLocalTabSync(
  username: string | undefined,
  currentClientId: string,
  onUpdate: () => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const ownerKey = normalizeOwnerKey(username);
  const storageKey = `${LS_LEDGER_PREFIX}${ownerKey}`;

  const onStorage = (e: StorageEvent) => {
    if (e.key === storageKey) {
      onUpdate();
    }
  };
  window.addEventListener('storage', onStorage);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = (event) => {
        const data = event.data as { ownerKey?: string; clientId?: string } | null;
        if (!data || data.ownerKey !== ownerKey) return;
        if (data.clientId && data.clientId === currentClientId) return;
        onUpdate();
      };
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    try {
      channel?.close();
    } catch {
      // Ignore close failure
    }
  };
}

/**
 * Requests browser persistent storage so mobile Safari/Chrome retains
 * IndexedDB financial records durably without background eviction.
 */
export async function requestBrowserPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return false;
    }
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/**
 * Encodes a WorkspaceData snapshot into a compact portable transfer string
 * that can be copied between devices without any cloud account.
 */
export function encodeTransferSnapshot(workspace: WorkspaceData): string {
  const payload = JSON.stringify({
    app: 'alder',
    version: 1,
    exportedAt: new Date().toISOString(),
    workspace,
  });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `ALDER1:${btoa(binary)}`;
}

/**
 * Decodes either a compact ALDER1 transfer string or raw JSON backup text
 * into a validated WorkspaceData object.
 */
export function decodeTransferSnapshot(input: string): WorkspaceData | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    let jsonText = trimmed;
    if (trimmed.startsWith('ALDER1:')) {
      const b64 = trimmed.slice(7).trim();
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      jsonText = new TextDecoder().decode(bytes);
    }
    const parsed = JSON.parse(jsonText) as { workspace?: unknown } | unknown;
    const candidate =
      parsed && typeof parsed === 'object' && 'workspace' in (parsed as Record<string, unknown>)
        ? (parsed as { workspace: unknown }).workspace
        : parsed;
    return validateWorkspaceImport(candidate);
  } catch {
    return null;
  }
}
