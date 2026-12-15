import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AppSettings,
  AuthStatusResponse,
  Budget,
  Category,
  JournalEntry,
  LoanCategory,
  LoanDirection,
  LoanRecord,
  SalaryConfig,
  SalaryRecord,
  SalaryStatus,
  SavingsGoal,
  Subscription,
  Transaction,
  UserProfile,
  WorkspaceData,
} from '../types/finance';
import { advanceDueDate, getTodayIstIso } from '../utils/finance';
import {
  loadPendingMutationsLocal,
  mergeWorkspaces,
  readLocalLedger,
  reconcileLocalAndServerState,
  requestBrowserPersistentStorage,
  saveLocalLedger,
  savePendingMutationsLocal,
  subscribeLocalTabSync,
} from '../utils/localPersistence';
import {
  applyGoalContributionSync,
  applyTransactionDeleteSync,
  applyTransactionUpdateSync,
} from '../utils/sync';

export interface LoanActionResult {
  ok: boolean;
  error?: string;
  loan?: LoanRecord;
}

export interface CreateLoanInput {
  requestId?: string;
  direction: LoanDirection;
  counterparty: string;
  category: LoanCategory;
  principalAmount: number;
  interestRate?: number;
  interestAmount?: number;
  startDate: string;
  dueDate?: string;
  reminderDays?: number;
  description?: string;
  paymentMethod?: string;
  syncToFunds?: boolean;
  allowNegativeBalance?: boolean;
}

export interface UpdateLoanInput {
  counterparty?: string;
  category?: LoanCategory;
  principalAmount?: number;
  interestRate?: number | null;
  interestAmount?: number | null;
  startDate?: string;
  dueDate?: string | null;
  reminderDays?: number;
  description?: string;
  paymentMethod?: string;
  allowNegativeBalance?: boolean;
  reason?: string;
}

export interface RecordLoanPaymentInput {
  requestId?: string;
  amount: number;
  date: string;
  paymentMethod?: string;
  notes?: string;
  syncToFunds?: boolean;
  allowOverpayment?: boolean;
}

export interface AdjustLoanBalanceInput {
  requestId?: string;
  mode: 'delta' | 'set_balance';
  amount: number;
  reason: string;
  date?: string;
  paymentMethod?: string;
  syncToFunds?: boolean;
  allowNegativeBalance?: boolean;
}

export interface ManualFundsCorrectionInput {
  requestId?: string;
  direction: 'increase' | 'decrease';
  amount: number;
  date?: string;
  paymentMethod?: string;
  reason: string;
}

export interface SalaryActionResult {
  ok: boolean;
  error?: string;
  record?: SalaryRecord;
  salaryConfig?: SalaryConfig;
}

export interface SaveSalaryConfigInput {
  fixedAmount: number;
  payDay: number;
  source?: string;
  paymentMethod?: string;
  notes?: string;
}

export interface UpsertSalaryRecordInput {
  id?: string;
  monthKey: string;
  amount: number;
  source: string;
  paymentDate?: string;
  paymentMethod?: string;
  status: SalaryStatus;
  notes?: string;
}

export interface MarkSalaryReceivedInput {
  paymentDate?: string;
  amount?: number;
  paymentMethod?: string;
  notes?: string;
}

type MutationOp =
  | 'add_transaction'
  | 'update_transaction'
  | 'delete_transaction'
  | 'upsert_budget'
  | 'delete_budget'
  | 'upsert_subscription'
  | 'delete_subscription'
  | 'mark_subscription_paid'
  | 'upsert_goal'
  | 'delete_goal'
  | 'contribute_goal'
  | 'upsert_journal'
  | 'delete_journal'
  | 'add_category'
  | 'update_category'
  | 'delete_category'
  | 'update_profile'
  | 'update_settings';

interface QueuedMutation {
  mutationId: string;
  op: MutationOp;
  payload: Record<string, unknown>;
  applyOptimistic: (prev: WorkspaceData) => WorkspaceData;
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type StorageMode = 'remote_kv' | 'local_disk' | 'ephemeral_tmp';

interface WorkspaceApiPayload {
  workspace: WorkspaceData;
  revision?: number;
  updatedAt?: string;
  duplicate?: boolean;
  confirmed?: boolean;
  storageMode?: StorageMode;
}

interface FinanceContextValue {
  authStatus: AuthStatusResponse | null;
  workspace: WorkspaceData | null;
  isLoading: boolean;
  sessionBootstrapError: string | null;
  retrySessionCheck: () => Promise<void>;
  saveStatus: SaveStatus;
  pendingSaveCount: number;
  storageMode: StorageMode | null;
  syncError: string | null;
  lastSyncedAt: string | null;
  isPersistentStorageGranted: boolean;
  syncNow: () => Promise<boolean>;

  setupOwner: (params: {
    username: string;
    password: string;
    displayName: string;
  }) => Promise<{ ok: boolean; error?: string; recoveryCode?: string }>;
  registerAccount: (params: {
    username: string;
    password: string;
    displayName?: string;
    recoveryQuestion?: string;
    recoveryAnswer?: string;
  }) => Promise<{ ok: boolean; error?: string; recoveryCode?: string }>;
  signIn: (
    username: string,
    password: string,
    options?: { deferUnlock?: boolean }
  ) => Promise<{ ok: boolean; error?: string; username?: string; displayName?: string }>;
  completeDeferredSignIn: () => void;
  signOut: () => Promise<void>;
  fetchRecoveryOptions: (username: string) => Promise<{
    ok: boolean;
    found?: boolean;
    hasSecurityQuestion?: boolean;
    recoveryQuestion?: string;
    hasRecoveryCode?: boolean;
    error?: string;
  }>;
  resetPassword: (params: {
    username: string;
    method: 'question' | 'code';
    recoveryAnswer?: string;
    recoveryCode?: string;
    newPassword: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateRecoverySettings: (params: {
    currentPassword: string;
    recoveryQuestion?: string;
    recoveryAnswer?: string;
    regenerateRecoveryCode?: boolean;
  }) => Promise<{ ok: boolean; error?: string; recoveryCode?: string; recoveryQuestion?: string }>;
  pendingRecoveryCode: string | null;
  dismissRecoveryCode: () => void;

  // CRUD actions (local-first IndexedDB + atomic server sync across devices)
  addTransaction: (tx: Omit<Transaction, 'id' | 'createdAt'>) => void;
  updateTransaction: (id: string, patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>) => void;
  deleteTransaction: (id: string) => void;

  upsertBudget: (budget: Omit<Budget, 'id'> & { id?: string }) => void;
  deleteBudget: (id: string) => void;

  upsertSubscription: (sub: Omit<Subscription, 'id'> & { id?: string }) => void;
  deleteSubscription: (id: string) => void;
  markSubscriptionPaid: (id: string) => void;

  upsertGoal: (goal: Omit<SavingsGoal, 'id'> & { id?: string }) => void;
  deleteGoal: (id: string) => void;
  contributeToGoal: (id: string, amount: number, logTransaction: boolean) => void;

  upsertJournalEntry: (entry: Omit<JournalEntry, 'id' | 'createdAt'> & { id?: string }) => void;
  deleteJournalEntry: (id: string) => void;

  addCategory: (cat: Omit<Category, 'id' | 'isCustom'>) => void;
  updateCategory: (id: string, patch: Partial<Omit<Category, 'id' | 'type'>>) => void;
  deleteCategory: (id: string) => void;

  updateProfile: (patch: Partial<UserProfile>) => void;
  updateSettings: (patch: Partial<Omit<AppSettings, 'currency'>>) => void;
  importWorkspace: (data: WorkspaceData, mode?: 'replace' | 'merge') => Promise<boolean>;
  clearAllWorkspaceData: () => Promise<void>;

  // Transactional Monthly Salary & Recurring Expenses (atomic server DB + local mirror)
  saveSalaryConfig: (input: SaveSalaryConfigInput) => Promise<SalaryActionResult>;
  upsertSalaryRecord: (input: UpsertSalaryRecordInput) => Promise<SalaryActionResult>;
  markSalaryReceived: (
    recordId: string,
    input?: MarkSalaryReceivedInput
  ) => Promise<SalaryActionResult>;
  deleteSalaryRecord: (recordId: string) => Promise<SalaryActionResult>;
  recordRecurringForMonth: (
    subscriptionId: string,
    monthKey: string,
    date?: string
  ) => Promise<SalaryActionResult>;

  // Transactional Loan & Debt Management (atomic server DB + local mirror)
  createLoan: (input: CreateLoanInput) => Promise<LoanActionResult>;
  updateLoan: (loanId: string, input: UpdateLoanInput) => Promise<LoanActionResult>;
  deleteLoan: (loanId: string, keepTransactions?: boolean) => Promise<LoanActionResult>;
  recordLoanPayment: (
    loanId: string,
    input: RecordLoanPaymentInput
  ) => Promise<LoanActionResult>;
  deleteLoanPayment: (loanId: string, paymentId: string) => Promise<LoanActionResult>;
  adjustLoanBalance: (
    loanId: string,
    input: AdjustLoanBalanceInput
  ) => Promise<LoanActionResult>;
  manualFundsCorrection: (input: ManualFundsCorrectionInput) => Promise<LoanActionResult>;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionBootstrapError, setSessionBootstrapError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [pendingSaveCount, setPendingSaveCount] = useState(0);
  const [storageMode, setStorageMode] = useState<StorageMode | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isPersistentStorageGranted, setIsPersistentStorageGranted] = useState(false);
  const [pendingRecoveryCode, setPendingRecoveryCode] = useState<string | null>(null);

  const dismissRecoveryCode = useCallback(() => {
    setPendingRecoveryCode(null);
  }, []);

  // Kept strictly in React JS memory (never localStorage / sessionStorage)
  const tokenRef = useRef<string | null>(null);
  const ownerUsernameRef = useRef<string | undefined>(undefined);
  const workspaceRef = useRef<WorkspaceData | null>(null);
  const pendingAuthStatusRef = useRef<AuthStatusResponse | null>(null);
  const clientIdRef = useRef<string>(makeId('dev'));
  const revisionRef = useRef<number>(-1);
  const pendingQueueRef = useRef<QueuedMutation[]>([]);
  const inFlightDirectSavesRef = useRef<number>(0);
  const flushingPromiseRef = useRef<Promise<void> | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const fetchInFlightRef = useRef<Promise<boolean> | null>(null);

  const updatePendingCounter = useCallback(() => {
    setPendingSaveCount(pendingQueueRef.current.length + inFlightDirectSavesRef.current);
  }, []);

  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  const apiFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers ?? {});
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (init.method && init.method.toUpperCase() !== 'GET') {
      headers.set('X-Requested-With', 'AlderApp');
    }
    headers.set('X-Alder-Client-Id', clientIdRef.current);
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    return fetch(url, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  }, []);

  const persistPendingQueueToDevice = useCallback(() => {
    savePendingMutationsLocal(
      ownerUsernameRef.current,
      pendingQueueRef.current.map((item) => ({
        mutationId: item.mutationId,
        op: item.op,
        payload: item.payload,
      }))
    );
  }, []);

  const persistLocalSnapshot = useCallback(
    (ws: WorkspaceData, revision: number, updatedAt: string) => {
      void saveLocalLedger({
        username: ownerUsernameRef.current,
        workspace: ws,
        revision: Math.max(0, revision),
        updatedAt,
        pendingMutationCount: pendingQueueRef.current.length,
        broadcastClientId: clientIdRef.current,
      });
    },
    []
  );

  const handleUnauthorized = useCallback(() => {
    tokenRef.current = null;
    pendingQueueRef.current = [];
    inFlightDirectSavesRef.current = 0;
    revisionRef.current = -1;
    setWorkspace(null);
    setLastSyncedAt(null);
    setSaveStatus('idle');
    setPendingSaveCount(0);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
  }, []);

  const applyServerSnapshot = useCallback(
    (payload: WorkspaceApiPayload, forceApply = false) => {
      if (payload.storageMode) {
        setStorageMode(payload.storageMode);
      }
      const incomingRev =
        typeof payload.revision === 'number' && Number.isInteger(payload.revision)
          ? payload.revision
          : Math.max(0, revisionRef.current);

      if (!forceApply && incomingRev < revisionRef.current) {
        return;
      }

      if (typeof payload.revision === 'number' && Number.isInteger(payload.revision)) {
        revisionRef.current = payload.revision;
      }

      // Re-apply any still-pending local mutations on top of the latest canonical server state
      const merged = pendingQueueRef.current.reduce(
        (acc, item) => item.applyOptimistic(acc),
        payload.workspace
      );
      const updatedAt = payload.updatedAt ?? new Date().toISOString();
      workspaceRef.current = merged;
      setWorkspace(merged);
      setLastSyncedAt(updatedAt);
      persistLocalSnapshot(merged, Math.max(0, revisionRef.current), updatedAt);
    },
    [persistLocalSnapshot]
  );

  const pushRecoveredWorkspaceToServer = useCallback(
    async (ws: WorkspaceData): Promise<WorkspaceApiPayload | null> => {
      try {
        const res = await apiFetch('/api/workspace', {
          method: 'PUT',
          body: JSON.stringify({
            workspace: {
              ...ws,
              settings: { ...ws.settings, currency: 'INR' },
            },
            force: true,
          }),
        });
        if (!res.ok) return null;
        return (await res.json()) as WorkspaceApiPayload;
      } catch {
        return null;
      }
    },
    [apiFetch]
  );

  const fetchWorkspace = useCallback(
    async (forceApply = false, allowLocalRecovery = false): Promise<boolean> => {
      if (fetchInFlightRef.current) {
        return fetchInFlightRef.current;
      }

      const promise = (async () => {
        const ownerKey = ownerUsernameRef.current;
        const localLedger = allowLocalRecovery ? await readLocalLedger(ownerKey) : null;

        // Instant local-first hydration while waiting for server confirmation
        if (allowLocalRecovery && localLedger && !workspaceRef.current) {
          workspaceRef.current = localLedger.workspace;
          revisionRef.current = localLedger.revision;
          setWorkspace(localLedger.workspace);
          setLastSyncedAt(localLedger.updatedAt);
        }

        // Rehydrate any offline mutations saved prior to reload
        if (allowLocalRecovery && pendingQueueRef.current.length === 0) {
          const savedQueue = loadPendingMutationsLocal(ownerKey);
          if (savedQueue.length > 0) {
            pendingQueueRef.current = savedQueue.map((item) => ({
              mutationId: item.mutationId,
              op: item.op as MutationOp,
              payload: item.payload,
              applyOptimistic: (prev) => prev,
            }));
          }
        }

        try {
          const res = await apiFetch('/api/workspace', { cache: 'no-store' });
          if (res.status === 401) {
            // Never abruptly redirect an already-logged-in user to the login page on a background poll or transient 401
            if (localLedger || workspaceRef.current) {
              setSyncError(
                'Server sync paused — your changes remain saved locally. Click Retry to reconnect.'
              );
              return true;
            }
            return false;
          }
          if (!res.ok) {
            throw new Error('Failed to load workspace data.');
          }
          const data = (await res.json()) as WorkspaceApiPayload;
          const serverRev =
            typeof data.revision === 'number' && Number.isInteger(data.revision)
              ? data.revision
              : 0;
          const serverUpdatedAt = data.updatedAt ?? new Date().toISOString();

          if (allowLocalRecovery && localLedger) {
            const decision = reconcileLocalAndServerState({
              local: localLedger,
              serverWorkspace: data.workspace,
              serverRevision: serverRev,
              serverUpdatedAt,
              hasPendingLocalMutations: pendingQueueRef.current.length > 0,
            });

            if (
              decision.kind === 'restore_server_from_local' ||
              decision.kind === 'merge_and_push'
            ) {
              // Preserve local device data and immediately push it back to the server so all devices converge
              const pushed = await pushRecoveredWorkspaceToServer(decision.workspace);
              if (pushed) {
                pendingQueueRef.current = [];
                persistPendingQueueToDevice();
                applyServerSnapshot(pushed, true);
              } else {
                revisionRef.current = decision.revision;
                workspaceRef.current = decision.workspace;
                setWorkspace(decision.workspace);
                setLastSyncedAt(decision.updatedAt);
                persistLocalSnapshot(decision.workspace, decision.revision, decision.updatedAt);
              }
              setSyncError(null);
              return true;
            }
          }

          applyServerSnapshot(data, forceApply);
          if (pendingQueueRef.current.length === 0) {
            setSyncError(null);
          }
          return true;
        } catch {
          // Offline fallback: stay operational on the device's local IndexedDB/localStorage ledger
          if (localLedger || workspaceRef.current) {
            setSyncError('Working from local device storage — changes will sync automatically when reconnected.');
            return true;
          }
          return false;
        } finally {
          fetchInFlightRef.current = null;
        }
      })();

      fetchInFlightRef.current = promise;
      return promise;
    },
    [
      apiFetch,
      applyServerSnapshot,
      handleUnauthorized,
      persistLocalSnapshot,
      persistPendingQueueToDevice,
      pushRecoveredWorkspaceToServer,
    ]
  );

  const flushMutationQueue = useCallback(async (): Promise<void> => {
    if (flushingPromiseRef.current) {
      return flushingPromiseRef.current;
    }

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    const runner = (async () => {
      while (pendingQueueRef.current.length > 0) {
        const nextItem = pendingQueueRef.current[0];
        setSaveStatus('saving');
        updatePendingCounter();
        try {
          const res = await apiFetch('/api/workspace/mutate', {
            method: 'POST',
            body: JSON.stringify({
              op: nextItem.op,
              mutationId: nextItem.mutationId,
              clientId: clientIdRef.current,
              payload: nextItem.payload,
            }),
          });

          if (res.status === 401) {
            // Keep user signed in and preserve queued mutations locally rather than forcing an unexpected logout redirect
            persistPendingQueueToDevice();
            updatePendingCounter();
            setSaveStatus('error');
            setSyncError(
              'Unable to verify session with the server right now — your changes are saved locally. Click Retry to sync.'
            );
            return;
          }

          if (res.status >= 400 && res.status < 500) {
            pendingQueueRef.current.shift();
            persistPendingQueueToDevice();
            updatePendingCounter();
            let errMsg = 'Could not save your latest change to the database.';
            try {
              const errData = (await res.json()) as { error?: string };
              if (errData.error) errMsg = errData.error;
            } catch {
              // Ignore parse failure
            }
            setSaveStatus('error');
            setSyncError(errMsg);
            await fetchWorkspace(true, false).catch(() => undefined);
            continue;
          }

          if (!res.ok) {
            let errMsg = 'Database did not confirm the save. Retrying automatically.';
            try {
              const errData = (await res.json()) as { error?: string };
              if (errData.error) errMsg = errData.error;
            } catch {
              // Ignore parse failure
            }
            throw new Error(errMsg);
          }

          const data = (await res.json()) as WorkspaceApiPayload;
          if (data.confirmed === false) {
            throw new Error('Database did not confirm the save.');
          }

          pendingQueueRef.current.shift();
          persistPendingQueueToDevice();
          updatePendingCounter();

          if (
            !data.duplicate &&
            revisionRef.current > 0 &&
            typeof data.revision === 'number' &&
            data.revision <= revisionRef.current &&
            workspaceRef.current
          ) {
            const recovered = mergeWorkspaces(data.workspace, workspaceRef.current);
            const pushed = await pushRecoveredWorkspaceToServer(recovered);
            if (pushed && pushed.confirmed !== false) {
              applyServerSnapshot(pushed, true);
            } else {
              throw new Error('Unable to confirm synchronized merge with database.');
            }
          } else {
            applyServerSnapshot(data);
          }

          if (pendingQueueRef.current.length === 0 && inFlightDirectSavesRef.current === 0) {
            setSyncError(null);
            setSaveStatus('saved');
          }
        } catch (err) {
          persistPendingQueueToDevice();
          updatePendingCounter();
          setSaveStatus('error');
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'Unable to confirm save with the database. Will retry automatically.';
          setSyncError(msg);
          retryTimerRef.current = window.setTimeout(() => {
            void flushMutationQueue();
          }, 3000);
          return;
        }
      }
    })();

    flushingPromiseRef.current = runner.finally(() => {
      flushingPromiseRef.current = null;
    });

    return flushingPromiseRef.current;
  }, [
    apiFetch,
    applyServerSnapshot,
    fetchWorkspace,
    handleUnauthorized,
    persistPendingQueueToDevice,
    pushRecoveredWorkspaceToServer,
    updatePendingCounter,
  ]);

  const enqueueMutation = useCallback(
    (
      op: MutationOp,
      payload: Record<string, unknown>,
      applyOptimistic: (prev: WorkspaceData) => WorkspaceData
    ) => {
      const item: QueuedMutation = {
        mutationId: makeId('mut'),
        op,
        payload,
        applyOptimistic,
      };
      pendingQueueRef.current.push(item);
      persistPendingQueueToDevice();
      setSaveStatus('saving');
      updatePendingCounter();

      setWorkspace((prev) => {
        if (!prev) return prev;
        const next = applyOptimistic(prev);
        workspaceRef.current = next;
        const nowIso = new Date().toISOString();
        persistLocalSnapshot(next, Math.max(0, revisionRef.current), nowIso);
        return next;
      });
      void flushMutationQueue();
    },
    [flushMutationQueue, persistLocalSnapshot, persistPendingQueueToDevice, updatePendingCounter]
  );

  const syncNow = useCallback(async (): Promise<boolean> => {
    try {
      setSaveStatus('saving');
      await flushMutationQueue();
      if (pendingQueueRef.current.length > 0) {
        setSaveStatus('error');
        return false;
      }
      const ok = await fetchWorkspace(true, true);
      if (ok && pendingQueueRef.current.length === 0) {
        setSaveStatus('saved');
        setSyncError(null);
      } else if (!ok) {
        setSaveStatus('error');
      }
      return ok;
    } catch {
      setSaveStatus('error');
      setSyncError('Unable to confirm sync with the database. Please retry.');
      return false;
    }
  }, [fetchWorkspace, flushMutationQueue]);

  const verifySessionOnLoad = useCallback(async (isInitialBoot = false): Promise<void> => {
    const retryDelaysMs = isInitialBoot ? [450, 1100] : [];
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
      try {
        const res = await apiFetch('/api/auth/status', { cache: 'no-store' });
        if (res.status === 401) {
          setSessionBootstrapError(null);
          ownerUsernameRef.current = undefined;
          setAuthStatus({
            authenticated: false,
            needsSetup: false,
            usesEnvCredentials: false,
          });
          setIsLoading(false);
          return;
        }
        if (!res.ok) {
          throw new Error(`Session check failed (HTTP ${res.status})`);
        }
        const status = (await res.json()) as AuthStatusResponse;
        ownerUsernameRef.current = status.username;
        if (status.authenticated && status.token) {
          tokenRef.current = status.token;
        }
        setAuthStatus(status);
        if (status.authenticated) {
          const wsLoaded = await fetchWorkspace(true, true);
          if (wsLoaded || workspaceRef.current) {
            setSessionBootstrapError(null);
            if (pendingQueueRef.current.length > 0) {
              void flushMutationQueue();
            }
          } else {
            setSessionBootstrapError(
              'Your session is active, but the ledger could not be loaded yet. Retrying automatically…'
            );
          }
        } else {
          setSessionBootstrapError(null);
        }
        setIsLoading(false);
        return;
      } catch {
        if (attempt < retryDelaysMs.length) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, retryDelaysMs[attempt]);
          });
          continue;
        }
        // Never force a logout on temporary network interruption — preserve cookie session and retry
        setSessionBootstrapError(
          'Unable to reach the server to verify your session. Your login is preserved—retrying automatically…'
        );
        setIsLoading(false);
        return;
      }
    }
  }, [apiFetch, fetchWorkspace, flushMutationQueue]);

  const retrySessionCheck = useCallback(async (): Promise<void> => {
    await verifySessionOnLoad(false);
  }, [verifySessionOnLoad]);

  // Initial session bootstrap & persistent storage permission request
  useEffect(() => {
    let active = true;
    void requestBrowserPersistentStorage().then((granted) => {
      if (active) setIsPersistentStorageGranted(granted);
    });
    void verifySessionOnLoad(true);
    return () => {
      active = false;
    };
  }, [verifySessionOnLoad]);

  // Auto-recover session validation when connectivity returns after a temporary network interruption
  useEffect(() => {
    if (!sessionBootstrapError) return;
    const handleReconnect = () => {
      void verifySessionOnLoad(false);
    };
    const timer = window.setInterval(handleReconnect, 4000);
    window.addEventListener('online', handleReconnect);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', handleReconnect);
    };
  }, [sessionBootstrapError, verifySessionOnLoad]);

  // Propagate explicit logout immediately across open tabs in the same browser session
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('alder-auth-channel');
      channel.onmessage = (event: MessageEvent<{ type?: string; clientId?: string }>) => {
        if (event.data?.type === 'logout' && event.data?.clientId !== clientIdRef.current) {
          handleUnauthorized();
        }
      };
    } catch {
      channel = null;
    }
    return () => {
      try {
        channel?.close();
      } catch {
        // Ignore close failure
      }
    };
  }, [handleUnauthorized]);

  // Real-time cross-device SSE listener + same-device multi-tab local sync + focus/visibility/online reconciliation
  useEffect(() => {
    if (!authStatus?.authenticated) return;

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let backoffMs = 1000;
    let currentController: AbortController | null = null;

    const unsubscribeLocalTabs = subscribeLocalTabSync(
      ownerUsernameRef.current,
      clientIdRef.current,
      () => {
        void readLocalLedger(ownerUsernameRef.current).then((local) => {
          if (cancelled || !local) return;
          if (local.revision > revisionRef.current) {
            revisionRef.current = local.revision;
            workspaceRef.current = local.workspace;
            setWorkspace(local.workspace);
            setLastSyncedAt(local.updatedAt);
          }
        });
      }
    );

    const handleRemoteSignal = (dataStr: string, eventType: string) => {
      try {
        const parsed = JSON.parse(dataStr) as {
          revision?: number;
          updatedAt?: string;
          clientId?: string;
        };
        if (typeof parsed.revision !== 'number') return;

        const isSelfEcho = parsed.clientId && parsed.clientId === clientIdRef.current;
        if (eventType === 'workspace_updated' && isSelfEcho && parsed.revision <= revisionRef.current) {
          return;
        }
        if (parsed.revision > revisionRef.current) {
          void fetchWorkspace(false, false).catch(() => undefined);
        }
      } catch {
        // Ignore malformed heartbeat/data frames
      }
    };

    const connectStream = async () => {
      if (cancelled) return;
      currentController = new AbortController();

      try {
        const res = await apiFetch('/api/sync/events', {
          method: 'GET',
          headers: { Accept: 'text/event-stream' },
          signal: currentController.signal,
          cache: 'no-store',
        });

        if (res.status === 401) {
          // Never force logout from a background sync stream — back off gracefully and retry later
          if (!cancelled) {
            const delay = Math.max(backoffMs, 15_000);
            backoffMs = Math.min(delay * 2, 60_000);
            reconnectTimer = window.setTimeout(() => {
              void connectStream();
            }, delay);
          }
          return;
        }

        if (!res.ok || !res.body) {
          throw new Error('Sync stream unavailable');
        }

        const isServerlessSync = res.headers.get('X-Sync-Mode') === 'serverless';

        backoffMs = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(':')) continue;
            let eventType = 'message';
            const dataLines: string[] = [];
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length > 0) {
              handleRemoteSignal(dataLines.join('\n'), eventType);
            }
          }
        }

        if (isServerlessSync && !cancelled) {
          // Single sequential poll (never dual parallel requests) to keep Vercel serverless sessions stable
          const pollDelayMs = document.visibilityState === 'visible' ? 15_000 : 60_000;
          reconnectTimer = window.setTimeout(() => {
            void connectStream();
          }, pollDelayMs);
          return;
        }
      } catch {
        // Stream disconnected or aborted — reconnect below if still active
      }

      if (!cancelled) {
        reconnectTimer = window.setTimeout(() => {
          void connectStream();
        }, backoffMs);
        backoffMs = Math.min(backoffMs * 2, 30_000);
      }
    };

    void connectStream();

    // Silent sliding-session keepalive every 10 minutes while active (never logs out on transient errors)
    const keepaliveTimer = window.setInterval(() => {
      if (cancelled || document.visibilityState !== 'visible') return;
      void apiFetch('/api/auth/status', { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) return;
          const status = (await res.json()) as AuthStatusResponse;
          if (status.authenticated && status.token) {
            tokenRef.current = status.token;
          }
        })
        .catch(() => undefined);
    }, 10 * 60 * 1000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void flushMutationQueue().then(() => fetchWorkspace(false, true).catch(() => undefined));
      }
    };

    const handleOnline = () => {
      void flushMutationQueue().then(() => fetchWorkspace(false, true).catch(() => undefined));
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      unsubscribeLocalTabs();
      currentController?.abort();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(keepaliveTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [apiFetch, authStatus?.authenticated, fetchWorkspace, flushMutationQueue]);

  // Clean up retry timer on unmount
  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const theme = workspace?.settings.theme ?? 'light';
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [workspace?.settings.theme]);

  const parseJsonSafe = async <T,>(res: Response): Promise<T | null> => {
    try {
      const text = await res.text();
      if (!text) return null;
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  };

  const setupOwner = useCallback(
    async (params: { username: string; password: string; displayName: string }) => {
      try {
        const res = await apiFetch('/api/auth/setup', {
          method: 'POST',
          body: JSON.stringify(params),
        });
        const data = await parseJsonSafe<{
          authenticated?: boolean;
          username?: string;
          token?: string;
          error?: string;
        }>(res);
        if (!res.ok || !data?.authenticated) {
          return {
            ok: false,
            error: data?.error ?? `Setup failed (HTTP ${res.status}). Please refresh and try again.`,
          };
        }
        tokenRef.current = data.token ?? null;
        ownerUsernameRef.current = data.username;
        revisionRef.current = -1;
        setAuthStatus({
          authenticated: true,
          needsSetup: false,
          usesEnvCredentials: false,
          username: data.username,
        });
        await fetchWorkspace(true, true);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to complete setup. Check your connection and try again.' };
      }
    },
    [apiFetch, fetchWorkspace]
  );

  const registerAccount = useCallback(
    async (params: {
      username: string;
      password: string;
      displayName?: string;
      recoveryQuestion?: string;
      recoveryAnswer?: string;
    }) => {
      try {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(params),
        });
        const data = await parseJsonSafe<{
          authenticated?: boolean;
          username?: string;
          displayName?: string;
          token?: string;
          recoveryCode?: string;
          hasRecoverySetup?: boolean;
          recoveryQuestion?: string;
          error?: string;
        }>(res);
        if (!res.ok || !data?.authenticated) {
          return {
            ok: false,
            error:
              data?.error ??
              `Account creation failed (HTTP ${res.status}). Please refresh and try again.`,
          };
        }
        tokenRef.current = data.token ?? null;
        ownerUsernameRef.current = data.username;
        revisionRef.current = -1;
        workspaceRef.current = null;
        setPendingRecoveryCode(data.recoveryCode ?? null);
        setAuthStatus({
          authenticated: true,
          needsSetup: false,
          usesEnvCredentials: false,
          username: data.username,
          displayName: data.displayName,
          hasRecoverySetup: data.hasRecoverySetup ?? true,
          recoveryQuestion: data.recoveryQuestion,
        });
        await fetchWorkspace(true, true);
        return { ok: true, recoveryCode: data.recoveryCode };
      } catch {
        return {
          ok: false,
          error: 'Unable to reach authentication server. Check your connection and try again.',
        };
      }
    },
    [apiFetch, fetchWorkspace]
  );

  const completeDeferredSignIn = useCallback(() => {
    const nextStatus = pendingAuthStatusRef.current;
    if (!nextStatus) return;
    pendingAuthStatusRef.current = null;
    setAuthStatus(nextStatus);
  }, []);

  const signIn = useCallback(
    async (username: string, password: string, options?: { deferUnlock?: boolean }) => {
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        });
        const data = await parseJsonSafe<{
          authenticated?: boolean;
          username?: string;
          displayName?: string;
          token?: string;
          hasRecoverySetup?: boolean;
          recoveryQuestion?: string;
          error?: string;
        }>(res);
        if (!res.ok || !data?.authenticated) {
          let fallbackError = 'Unable to sign in. Please refresh and try again.';
          if (res.status === 401) {
            fallbackError = 'Invalid username or password.';
          } else if (res.status === 429) {
            fallbackError = 'Too many failed sign-in attempts. Please wait a few minutes and try again.';
          } else if (res.status >= 500) {
            fallbackError = 'Authentication server encountered an error. Please try again.';
          } else if (!data) {
            fallbackError = `Authentication endpoint returned an unexpected response (HTTP ${res.status}). Please refresh the page.`;
          }
          return {
            ok: false,
            error: data?.error ?? fallbackError,
          };
        }
        tokenRef.current = data.token ?? null;
        ownerUsernameRef.current = data.username;
        revisionRef.current = -1;
        workspaceRef.current = null;
        const nextStatus: AuthStatusResponse = {
          authenticated: true,
          needsSetup: false,
          usesEnvCredentials: false,
          username: data.username,
          displayName: data.displayName,
          hasRecoverySetup: data.hasRecoverySetup,
          recoveryQuestion: data.recoveryQuestion,
        };
        if (options?.deferUnlock) {
          pendingAuthStatusRef.current = nextStatus;
        } else {
          pendingAuthStatusRef.current = null;
          setAuthStatus(nextStatus);
        }
        await fetchWorkspace(true, true);
        if (pendingQueueRef.current.length > 0) {
          void flushMutationQueue();
        }
        return {
          ok: true,
          username: data.username,
          displayName: data.displayName,
        };
      } catch {
        return {
          ok: false,
          error: 'Unable to reach authentication server. Check your connection and try again.',
        };
      }
    },
    [apiFetch, fetchWorkspace, flushMutationQueue]
  );

  const fetchRecoveryOptions = useCallback(
    async (username: string) => {
      try {
        const res = await apiFetch('/api/auth/recovery-options', {
          method: 'POST',
          body: JSON.stringify({ username }),
        });
        const data = await parseJsonSafe<{
          found?: boolean;
          hasSecurityQuestion?: boolean;
          recoveryQuestion?: string;
          hasRecoveryCode?: boolean;
          error?: string;
        }>(res);
        if (!res.ok || !data) {
          return {
            ok: false,
            error: data?.error ?? 'Unable to look up account recovery options.',
          };
        }
        return {
          ok: true,
          found: data.found,
          hasSecurityQuestion: data.hasSecurityQuestion,
          recoveryQuestion: data.recoveryQuestion,
          hasRecoveryCode: data.hasRecoveryCode,
        };
      } catch {
        return {
          ok: false,
          error: 'Unable to reach authentication server.',
        };
      }
    },
    [apiFetch]
  );

  const resetPassword = useCallback(
    async (params: {
      username: string;
      method: 'question' | 'code';
      recoveryAnswer?: string;
      recoveryCode?: string;
      newPassword: string;
    }) => {
      try {
        const res = await apiFetch('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify(params),
        });
        const data = await parseJsonSafe<{
          authenticated?: boolean;
          username?: string;
          displayName?: string;
          token?: string;
          hasRecoverySetup?: boolean;
          recoveryQuestion?: string;
          error?: string;
        }>(res);
        if (!res.ok || !data?.authenticated) {
          return {
            ok: false,
            error: data?.error ?? `Unable to reset password (HTTP ${res.status}).`,
          };
        }
        tokenRef.current = data.token ?? null;
        ownerUsernameRef.current = data.username;
        revisionRef.current = -1;
        workspaceRef.current = null;
        setAuthStatus({
          authenticated: true,
          needsSetup: false,
          usesEnvCredentials: false,
          username: data.username,
          displayName: data.displayName,
          hasRecoverySetup: data.hasRecoverySetup,
          recoveryQuestion: data.recoveryQuestion,
        });
        await fetchWorkspace(true, true);
        return { ok: true };
      } catch {
        return {
          ok: false,
          error: 'Unable to reach authentication server.',
        };
      }
    },
    [apiFetch, fetchWorkspace]
  );

  const signOut = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during sign-out cleanup
    } finally {
      tokenRef.current = null;
      pendingAuthStatusRef.current = null;
      pendingQueueRef.current = [];
      revisionRef.current = -1;
      workspaceRef.current = null;
      setWorkspace(null);
      setLastSyncedAt(null);
      setSyncError(null);
      setSessionBootstrapError(null);
      setPendingRecoveryCode(null);
      setAuthStatus((prev) =>
        prev
          ? {
              ...prev,
              authenticated: false,
              username: undefined,
              displayName: undefined,
              hasRecoverySetup: undefined,
              recoveryQuestion: undefined,
            }
          : prev
      );
      document.documentElement.classList.remove('dark');
      if (typeof BroadcastChannel !== 'undefined') {
        try {
          const ch = new BroadcastChannel('alder-auth-channel');
          ch.postMessage({ type: 'logout', clientId: clientIdRef.current });
          ch.close();
        } catch {
          // Ignore channel broadcast error
        }
      }
    }
  }, [apiFetch]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      try {
        const res = await apiFetch('/api/auth/password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await parseJsonSafe<{ ok?: boolean; token?: string; error?: string }>(res);
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error ?? 'Could not update password.' };
        }
        if (data.token) {
          tokenRef.current = data.token;
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [apiFetch]
  );

  const updateRecoverySettings = useCallback(
    async (params: {
      currentPassword: string;
      recoveryQuestion?: string;
      recoveryAnswer?: string;
      regenerateRecoveryCode?: boolean;
    }) => {
      try {
        const res = await apiFetch('/api/auth/recovery-settings', {
          method: 'POST',
          body: JSON.stringify(params),
        });
        const data = await parseJsonSafe<{
          ok?: boolean;
          recoveryCode?: string;
          recoveryQuestion?: string;
          hasRecoverySetup?: boolean;
          error?: string;
        }>(res);
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error ?? 'Could not update recovery settings.' };
        }
        setAuthStatus((prev) =>
          prev
            ? {
                ...prev,
                hasRecoverySetup: data.hasRecoverySetup ?? true,
                recoveryQuestion: data.recoveryQuestion ?? prev.recoveryQuestion,
              }
            : prev
        );
        return {
          ok: true,
          recoveryCode: data.recoveryCode,
          recoveryQuestion: data.recoveryQuestion,
        };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [apiFetch]
  );

  const addTransaction = useCallback(
    (tx: Omit<Transaction, 'id' | 'createdAt'>) => {
      const id = makeId('tx');
      const createdAt = new Date().toISOString();
      const fullTx: Transaction = { ...tx, id, createdAt };
      enqueueMutation('add_transaction', fullTx as unknown as Record<string, unknown>, (prev) => {
        if (prev.transactions.some((t) => t.id === id)) return prev;
        return {
          ...prev,
          transactions: [fullTx, ...prev.transactions],
        };
      });
    },
    [enqueueMutation]
  );

  const updateTransaction = useCallback(
    (id: string, patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>) => {
      enqueueMutation('update_transaction', { id, patch }, (prev) =>
        applyTransactionUpdateSync(prev, id, patch)
      );
    },
    [enqueueMutation]
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      enqueueMutation('delete_transaction', { id }, (prev) => applyTransactionDeleteSync(prev, id));
    },
    [enqueueMutation]
  );

  const upsertBudget = useCallback(
    (budget: Omit<Budget, 'id'> & { id?: string }) => {
      const generatedId = budget.id ?? makeId('bud');
      const payload = { ...budget, id: budget.id ?? generatedId };
      enqueueMutation('upsert_budget', payload, (prev) => {
        if (budget.id && prev.budgets.some((b) => b.id === budget.id)) {
          return {
            ...prev,
            budgets: prev.budgets.map((b) =>
              b.id === budget.id ? { ...b, ...budget, id: budget.id } : b
            ),
          };
        }
        const existingForCat = prev.budgets.find((b) => b.categoryId === budget.categoryId);
        if (existingForCat) {
          return {
            ...prev,
            budgets: prev.budgets.map((b) =>
              b.id === existingForCat.id ? { ...b, ...budget, id: existingForCat.id } : b
            ),
          };
        }
        return {
          ...prev,
          budgets: [...prev.budgets, { ...budget, id: generatedId }],
        };
      });
    },
    [enqueueMutation]
  );

  const deleteBudget = useCallback(
    (id: string) => {
      enqueueMutation('delete_budget', { id }, (prev) => ({
        ...prev,
        budgets: prev.budgets.filter((b) => b.id !== id),
      }));
    },
    [enqueueMutation]
  );

  const upsertSubscription = useCallback(
    (sub: Omit<Subscription, 'id'> & { id?: string }) => {
      const generatedId = sub.id ?? makeId('sub');
      const payload = { ...sub, id: sub.id ?? generatedId };
      enqueueMutation('upsert_subscription', payload, (prev) => {
        if (sub.id && prev.subscriptions.some((s) => s.id === sub.id)) {
          return {
            ...prev,
            subscriptions: prev.subscriptions.map((s) =>
              s.id === sub.id ? { ...s, ...sub, id: sub.id } : s
            ),
          };
        }
        return {
          ...prev,
          subscriptions: [{ ...sub, id: generatedId }, ...prev.subscriptions],
        };
      });
    },
    [enqueueMutation]
  );

  const deleteSubscription = useCallback(
    (id: string) => {
      enqueueMutation('delete_subscription', { id }, (prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.filter((s) => s.id !== id),
      }));
    },
    [enqueueMutation]
  );

  const markSubscriptionPaid = useCallback(
    (id: string) => {
      const todayIso = getTodayIstIso();
      const txId = makeId('tx');
      enqueueMutation('mark_subscription_paid', { id, todayIso, txId }, (prev) => {
        const sub = prev.subscriptions.find((s) => s.id === id);
        if (!sub) return prev;
        const monthKey = todayIso.slice(0, 7);
        if (
          sub.frequency === 'monthly' &&
          (sub.paidMonths?.includes(monthKey) ||
            prev.transactions.some(
              (t) => t.recurringTemplateId === sub.id && t.recurringMonthKey === monthKey
            ))
        ) {
          return prev;
        }
        const nextDue = advanceDueDate(sub.nextDueDate, sub.frequency);
        const loggedTx: Transaction = {
          id: txId,
          title: sub.name,
          amount: sub.amount,
          type: 'expense',
          categoryId: sub.categoryId,
          date: todayIso,
          notes: `Recurring bill payment (${sub.frequency})`,
          tags: ['bill', 'recurring'],
          recurrence: sub.frequency,
          paymentMethod: sub.autoPay ? 'Bank Transfer' : 'UPI',
          createdAt: new Date().toISOString(),
          recurringTemplateId: sub.id,
          recurringMonthKey: monthKey,
        };
        return {
          ...prev,
          transactions: [loggedTx, ...prev.transactions],
          subscriptions: prev.subscriptions.map((s) =>
            s.id === id
              ? {
                  ...s,
                  nextDueDate: nextDue,
                  paidMonths: Array.from(new Set([...(s.paidMonths ?? []), monthKey])),
                }
              : s
          ),
        };
      });
    },
    [enqueueMutation]
  );

  const upsertGoal = useCallback(
    (goal: Omit<SavingsGoal, 'id'> & { id?: string }) => {
      const generatedId = goal.id ?? makeId('goal');
      const payload = { ...goal, id: goal.id ?? generatedId };
      enqueueMutation('upsert_goal', payload, (prev) => {
        if (goal.id && prev.goals.some((g) => g.id === goal.id)) {
          return {
            ...prev,
            goals: prev.goals.map((g) => (g.id === goal.id ? { ...g, ...goal, id: goal.id } : g)),
          };
        }
        return {
          ...prev,
          goals: [...prev.goals, { ...goal, id: generatedId }],
        };
      });
    },
    [enqueueMutation]
  );

  const deleteGoal = useCallback(
    (id: string) => {
      enqueueMutation('delete_goal', { id }, (prev) => ({
        ...prev,
        goals: prev.goals.filter((g) => g.id !== id),
      }));
    },
    [enqueueMutation]
  );

  const contributeToGoal = useCallback(
    (id: string, amount: number, logTransaction: boolean) => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      const todayIso = getTodayIstIso();
      const txId = makeId('tx');
      enqueueMutation('contribute_goal', { id, amount, logTransaction, todayIso, txId }, (prev) =>
        applyGoalContributionSync(prev, id, amount, logTransaction, todayIso, txId)
      );
    },
    [enqueueMutation]
  );

  const upsertJournalEntry = useCallback(
    (entry: Omit<JournalEntry, 'id' | 'createdAt'> & { id?: string }) => {
      const generatedId = entry.id ?? makeId('jr');
      const createdAt = new Date().toISOString();
      const payload = { ...entry, id: entry.id ?? generatedId, createdAt };
      enqueueMutation('upsert_journal', payload, (prev) => {
        if (entry.id && prev.journal.some((j) => j.id === entry.id)) {
          return {
            ...prev,
            journal: prev.journal.map((j) =>
              j.id === entry.id ? { ...j, ...entry, id: entry.id } : j
            ),
          };
        }
        return {
          ...prev,
          journal: [
            {
              ...entry,
              id: generatedId,
              createdAt,
            },
            ...prev.journal,
          ],
        };
      });
    },
    [enqueueMutation]
  );

  const deleteJournalEntry = useCallback(
    (id: string) => {
      enqueueMutation('delete_journal', { id }, (prev) => ({
        ...prev,
        journal: prev.journal.filter((j) => j.id !== id),
      }));
    },
    [enqueueMutation]
  );

  const addCategory = useCallback(
    (cat: Omit<Category, 'id' | 'isCustom'>) => {
      const id = makeId('cat-custom');
      enqueueMutation('add_category', { ...cat, id }, (prev) => {
        if (
          prev.categories.some(
            (c) => c.name.toLowerCase() === cat.name.trim().toLowerCase() && c.type === cat.type
          )
        ) {
          return prev;
        }
        return {
          ...prev,
          categories: [...prev.categories, { ...cat, id, isCustom: true }],
        };
      });
    },
    [enqueueMutation]
  );

  const updateCategory = useCallback(
    (id: string, patch: Partial<Omit<Category, 'id' | 'type'>>) => {
      enqueueMutation('update_category', { id, patch }, (prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
    },
    [enqueueMutation]
  );

  const deleteCategory = useCallback(
    (id: string) => {
      enqueueMutation('delete_category', { id }, (prev) => {
        const target = prev.categories.find((c) => c.id === id);
        if (!target || !target.isCustom) return prev;
        const fallbackId = target.type === 'income' ? 'cat-other-inc' : 'cat-personal';
        return {
          ...prev,
          categories: prev.categories.filter((c) => c.id !== id),
          transactions: prev.transactions.map((tx) =>
            tx.categoryId === id ? { ...tx, categoryId: fallbackId } : tx
          ),
          budgets: prev.budgets.filter((b) => b.categoryId !== id),
          subscriptions: prev.subscriptions.map((s) =>
            s.categoryId === id ? { ...s, categoryId: fallbackId } : s
          ),
        };
      });
    },
    [enqueueMutation]
  );

  const updateProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      enqueueMutation('update_profile', { patch }, (prev) => ({
        ...prev,
        profile: { ...prev.profile, ...patch },
      }));
    },
    [enqueueMutation]
  );

  const updateSettings = useCallback(
    (patch: Partial<Omit<AppSettings, 'currency'>>) => {
      enqueueMutation('update_settings', { patch }, (prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch, currency: 'INR' },
      }));
    },
    [enqueueMutation]
  );

  const importWorkspace = useCallback(
    async (data: WorkspaceData, mode: 'replace' | 'merge' = 'replace'): Promise<boolean> => {
      inFlightDirectSavesRef.current += 1;
      setSaveStatus('saving');
      updatePendingCounter();
      try {
        await flushMutationQueue();
        const current = workspaceRef.current;
        const targetWorkspace =
          mode === 'merge' && current
            ? mergeWorkspaces(current, data)
            : {
                ...data,
                settings: { ...data.settings, currency: 'INR' as const },
              };

        const res = await apiFetch('/api/workspace', {
          method: 'PUT',
          body: JSON.stringify({
            workspace: targetWorkspace,
            force: true,
          }),
        });
        if (res.status === 401) {
          setSaveStatus('error');
          setSyncError(
            'Unable to verify session with the server right now. Click Retry to save your import.'
          );
          return false;
        }
        if (!res.ok) {
          let errMsg = 'Database could not confirm the workspace import. Please retry.';
          try {
            const errData = (await res.json()) as { error?: string };
            if (errData.error) errMsg = errData.error;
          } catch {
            // Ignore parse failure
          }
          setSaveStatus('error');
          setSyncError(errMsg);
          return false;
        }
        const saved = (await res.json()) as WorkspaceApiPayload;
        applyServerSnapshot(saved, true);
        setSyncError(null);
        return true;
      } catch {
        setSaveStatus('error');
        setSyncError('Unable to reach the database to confirm import. Please retry.');
        return false;
      } finally {
        inFlightDirectSavesRef.current = Math.max(0, inFlightDirectSavesRef.current - 1);
        updatePendingCounter();
        if (inFlightDirectSavesRef.current === 0 && pendingQueueRef.current.length === 0) {
          setSaveStatus((prev) => (prev === 'error' ? 'error' : 'saved'));
        }
      }
    },
    [apiFetch, applyServerSnapshot, flushMutationQueue, handleUnauthorized, updatePendingCounter]
  );

  const clearAllWorkspaceData = useCallback(async () => {
    inFlightDirectSavesRef.current += 1;
    setSaveStatus('saving');
    updatePendingCounter();
    try {
      pendingQueueRef.current = [];
      persistPendingQueueToDevice();
      const res = await apiFetch('/api/workspace/clear', { method: 'POST' });
      if (res.status === 401) {
        setSaveStatus('error');
        setSyncError('Unable to verify session with the server right now. Please retry.');
        return;
      }
      if (!res.ok) {
        setSaveStatus('error');
        setSyncError('Database could not confirm clearing workspace data.');
        return;
      }
      const data = (await res.json()) as WorkspaceApiPayload;
      applyServerSnapshot(data, true);
      setSyncError(null);
      setSaveStatus('saved');
    } catch {
      setSaveStatus('error');
      setSyncError('Unable to reach the database to clear workspace data.');
    } finally {
      inFlightDirectSavesRef.current = Math.max(0, inFlightDirectSavesRef.current - 1);
      updatePendingCounter();
    }
  }, [apiFetch, applyServerSnapshot, handleUnauthorized, persistPendingQueueToDevice, updatePendingCounter]);

  const runLoanApi = useCallback(
    async (url: string, method: string, body?: unknown): Promise<LoanActionResult> => {
      inFlightDirectSavesRef.current += 1;
      setSaveStatus('saving');
      updatePendingCounter();
      let succeeded = false;
      try {
        await flushMutationQueue();
        const res = await apiFetch(url, {
          method,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (res.status === 401) {
          const errMsg = 'Unable to verify session with the server right now. Please retry.';
          setSaveStatus('error');
          setSyncError(errMsg);
          return { ok: false, error: errMsg };
        }
        const data = (await res.json()) as WorkspaceApiPayload & {
          loan?: LoanRecord;
          error?: string;
        };
        if (!res.ok || data.confirmed === false) {
          const errMsg = data.error ?? 'Database could not confirm the loan update.';
          setSaveStatus('error');
          setSyncError(errMsg);
          return { ok: false, error: errMsg };
        }
        applyServerSnapshot(data);
        setSyncError(null);
        succeeded = true;
        return { ok: true, loan: data.loan };
      } catch {
        const errMsg = 'Unable to reach database for loan update. Please retry.';
        setSaveStatus('error');
        setSyncError(errMsg);
        return { ok: false, error: errMsg };
      } finally {
        inFlightDirectSavesRef.current = Math.max(0, inFlightDirectSavesRef.current - 1);
        updatePendingCounter();
        if (succeeded && inFlightDirectSavesRef.current === 0 && pendingQueueRef.current.length === 0) {
          setSaveStatus('saved');
        }
      }
    },
    [apiFetch, applyServerSnapshot, flushMutationQueue, handleUnauthorized, updatePendingCounter]
  );

  const createLoan = useCallback(
    (input: CreateLoanInput) => runLoanApi('/api/loans', 'POST', input),
    [runLoanApi]
  );

  const updateLoan = useCallback(
    (loanId: string, input: UpdateLoanInput) =>
      runLoanApi(`/api/loans/${encodeURIComponent(loanId)}`, 'PUT', input),
    [runLoanApi]
  );

  const deleteLoan = useCallback(
    (loanId: string, keepTransactions = false) =>
      runLoanApi(
        `/api/loans/${encodeURIComponent(loanId)}?keepTransactions=${keepTransactions ? 'true' : 'false'}`,
        'DELETE'
      ),
    [runLoanApi]
  );

  const recordLoanPayment = useCallback(
    (loanId: string, input: RecordLoanPaymentInput) =>
      runLoanApi(`/api/loans/${encodeURIComponent(loanId)}/payments`, 'POST', input),
    [runLoanApi]
  );

  const deleteLoanPayment = useCallback(
    (loanId: string, paymentId: string) =>
      runLoanApi(
        `/api/loans/${encodeURIComponent(loanId)}/payments/${encodeURIComponent(paymentId)}`,
        'DELETE'
      ),
    [runLoanApi]
  );

  const adjustLoanBalance = useCallback(
    (loanId: string, input: AdjustLoanBalanceInput) =>
      runLoanApi(`/api/loans/${encodeURIComponent(loanId)}/adjust`, 'POST', input),
    [runLoanApi]
  );

  const runSalaryApi = useCallback(
    async (url: string, method: string, body?: unknown): Promise<SalaryActionResult> => {
      inFlightDirectSavesRef.current += 1;
      setSaveStatus('saving');
      updatePendingCounter();
      let succeeded = false;
      try {
        await flushMutationQueue();
        const res = await apiFetch(url, {
          method,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (res.status === 401) {
          const errMsg = 'Unable to verify session with the server right now. Please retry.';
          setSaveStatus('error');
          setSyncError(errMsg);
          return { ok: false, error: errMsg };
        }
        const data = (await res.json()) as WorkspaceApiPayload & {
          record?: SalaryRecord;
          salaryConfig?: SalaryConfig;
          error?: string;
        };
        if (!res.ok || data.confirmed === false) {
          const errMsg = data.error ?? 'Database could not confirm the update.';
          setSaveStatus('error');
          setSyncError(errMsg);
          return { ok: false, error: errMsg };
        }
        applyServerSnapshot(data);
        setSyncError(null);
        succeeded = true;
        return { ok: true, record: data.record, salaryConfig: data.salaryConfig };
      } catch {
        const errMsg = 'Unable to reach database for salary or recurring expense update. Please retry.';
        setSaveStatus('error');
        setSyncError(errMsg);
        return { ok: false, error: errMsg };
      } finally {
        inFlightDirectSavesRef.current = Math.max(0, inFlightDirectSavesRef.current - 1);
        updatePendingCounter();
        if (succeeded && inFlightDirectSavesRef.current === 0 && pendingQueueRef.current.length === 0) {
          setSaveStatus('saved');
        }
      }
    },
    [apiFetch, applyServerSnapshot, flushMutationQueue, handleUnauthorized, updatePendingCounter]
  );

  const saveSalaryConfig = useCallback(
    (input: SaveSalaryConfigInput) => runSalaryApi('/api/salary/config', 'PUT', input),
    [runSalaryApi]
  );

  const upsertSalaryRecord = useCallback(
    (input: UpsertSalaryRecordInput) => runSalaryApi('/api/salary/records', 'POST', input),
    [runSalaryApi]
  );

  const markSalaryReceived = useCallback(
    (recordId: string, input?: MarkSalaryReceivedInput) =>
      runSalaryApi(
        `/api/salary/records/${encodeURIComponent(recordId)}/mark-received`,
        'POST',
        input ?? {}
      ),
    [runSalaryApi]
  );

  const deleteSalaryRecord = useCallback(
    (recordId: string) =>
      runSalaryApi(`/api/salary/records/${encodeURIComponent(recordId)}`, 'DELETE'),
    [runSalaryApi]
  );

  const recordRecurringForMonth = useCallback(
    (subscriptionId: string, monthKey: string, date?: string) =>
      runSalaryApi(
        `/api/recurring/${encodeURIComponent(subscriptionId)}/record-month`,
        'POST',
        { monthKey, date }
      ),
    [runSalaryApi]
  );

  const manualFundsCorrection = useCallback(
    (input: ManualFundsCorrectionInput) => runLoanApi('/api/loans/funds-correction', 'POST', input),
    [runLoanApi]
  );

  const value = useMemo<FinanceContextValue>(
    () => ({
      authStatus,
      workspace,
      isLoading,
      sessionBootstrapError,
      retrySessionCheck,
      saveStatus,
      pendingSaveCount,
      storageMode,
      syncError,
      lastSyncedAt,
      isPersistentStorageGranted,
      syncNow,
      setupOwner,
      registerAccount,
      signIn,
      completeDeferredSignIn,
      signOut,
      fetchRecoveryOptions,
      resetPassword,
      changePassword,
      updateRecoverySettings,
      pendingRecoveryCode,
      dismissRecoveryCode,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      upsertBudget,
      deleteBudget,
      upsertSubscription,
      deleteSubscription,
      markSubscriptionPaid,
      upsertGoal,
      deleteGoal,
      contributeToGoal,
      upsertJournalEntry,
      deleteJournalEntry,
      addCategory,
      updateCategory,
      deleteCategory,
      updateProfile,
      updateSettings,
      importWorkspace,
      clearAllWorkspaceData,
      saveSalaryConfig,
      upsertSalaryRecord,
      markSalaryReceived,
      deleteSalaryRecord,
      recordRecurringForMonth,
      createLoan,
      updateLoan,
      deleteLoan,
      recordLoanPayment,
      deleteLoanPayment,
      adjustLoanBalance,
      manualFundsCorrection,
    }),
    [
      authStatus,
      workspace,
      isLoading,
      sessionBootstrapError,
      retrySessionCheck,
      saveStatus,
      pendingSaveCount,
      storageMode,
      syncError,
      lastSyncedAt,
      isPersistentStorageGranted,
      syncNow,
      setupOwner,
      registerAccount,
      signIn,
      completeDeferredSignIn,
      signOut,
      fetchRecoveryOptions,
      resetPassword,
      changePassword,
      updateRecoverySettings,
      pendingRecoveryCode,
      dismissRecoveryCode,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      upsertBudget,
      deleteBudget,
      upsertSubscription,
      deleteSubscription,
      markSubscriptionPaid,
      upsertGoal,
      deleteGoal,
      contributeToGoal,
      upsertJournalEntry,
      deleteJournalEntry,
      addCategory,
      updateCategory,
      deleteCategory,
      updateProfile,
      updateSettings,
      importWorkspace,
      clearAllWorkspaceData,
      saveSalaryConfig,
      upsertSalaryRecord,
      markSalaryReceived,
      deleteSalaryRecord,
      recordRecurringForMonth,
      createLoan,
      updateLoan,
      deleteLoan,
      recordLoanPayment,
      deleteLoanPayment,
      adjustLoanBalance,
      manualFundsCorrection,
    ]
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider');
  return ctx;
}
