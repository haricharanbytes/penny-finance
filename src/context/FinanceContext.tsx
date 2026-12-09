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

interface FinanceContextValue {
  authStatus: AuthStatusResponse | null;
  workspace: WorkspaceData | null;
  isLoading: boolean;
  syncError: string | null;

  setupOwner: (params: {
    username: string;
    password: string;
    displayName: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  signIn: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;

  // CRUD actions (persisted to server database)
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
  importWorkspace: (data: WorkspaceData) => void;
  clearAllWorkspaceData: () => Promise<void>;

  // Transactional Monthly Salary & Recurring Expenses (atomic server DB operations)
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

  // Transactional Loan & Debt Management (atomic server DB operations)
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
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Kept strictly in React JS memory (never localStorage / sessionStorage)
  const tokenRef = useRef<string | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());

  const apiFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers ?? {});
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (init.method && init.method.toUpperCase() !== 'GET') {
      headers.set('X-Requested-With', 'AlderApp');
    }
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    return fetch(url, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  }, []);

  const fetchWorkspace = useCallback(async () => {
    const res = await apiFetch('/api/workspace');
    if (res.status === 401) {
      tokenRef.current = null;
      setWorkspace(null);
      setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
      return false;
    }
    if (!res.ok) {
      throw new Error('Failed to load workspace data.');
    }
    const data = (await res.json()) as { workspace: WorkspaceData };
    setWorkspace(data.workspace);
    return true;
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const res = await apiFetch('/api/auth/status');
        if (!res.ok) throw new Error('Unable to reach server.');
        const status = (await res.json()) as AuthStatusResponse;
        if (!active) return;
        setAuthStatus(status);
        if (status.authenticated) {
          await fetchWorkspace();
        }
      } catch {
        if (active) {
          setSyncError('Unable to connect to the finance server.');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    bootstrap();
    return () => {
      active = false;
    };
  }, [apiFetch, fetchWorkspace]);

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

  const persistWorkspace = useCallback(
    (next: WorkspaceData) => {
      saveChainRef.current = saveChainRef.current
        .then(async () => {
          const res = await apiFetch('/api/workspace', {
            method: 'PUT',
            body: JSON.stringify({ workspace: next }),
          });
          if (res.status === 401) {
            tokenRef.current = null;
            setWorkspace(null);
            setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
            return;
          }
          if (!res.ok) {
            setSyncError('Could not save your latest changes to the database.');
          } else {
            setSyncError(null);
          }
        })
        .catch(() => {
          setSyncError('Network error while saving changes.');
        });
    },
    [apiFetch]
  );

  const mutateWorkspace = useCallback(
    (updater: (prev: WorkspaceData) => WorkspaceData) => {
      setWorkspace((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        persistWorkspace(next);
        return next;
      });
    },
    [persistWorkspace]
  );

  const setupOwner = useCallback(
    async (params: { username: string; password: string; displayName: string }) => {
      try {
        const res = await apiFetch('/api/auth/setup', {
          method: 'POST',
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          authenticated?: boolean;
          username?: string;
          token?: string;
          error?: string;
        };
        if (!res.ok || !data.authenticated) {
          return { ok: false, error: data.error ?? 'Setup failed.' };
        }
        tokenRef.current = data.token ?? null;
        setAuthStatus({
          authenticated: true,
          needsSetup: false,
          usesEnvCredentials: false,
          username: data.username,
        });
        await fetchWorkspace();
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to complete setup.' };
      }
    },
    [apiFetch, fetchWorkspace]
  );

  const signIn = useCallback(
    async (username: string, password: string) => {
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          authenticated?: boolean;
          username?: string;
          token?: string;
          error?: string;
        };
        if (!res.ok || !data.authenticated) {
          return { ok: false, error: data.error ?? 'Invalid username or password.' };
        }
        tokenRef.current = data.token ?? null;
        setAuthStatus((prev) => ({
          authenticated: true,
          needsSetup: false,
          usesEnvCredentials: prev?.usesEnvCredentials ?? false,
          username: data.username,
        }));
        await fetchWorkspace();
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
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
      setWorkspace(null);
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false, username: undefined } : prev
      );
      document.documentElement.classList.remove('dark');
    }
  }, [apiFetch]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      try {
        const res = await apiFetch('/api/auth/password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error ?? 'Could not update password.' };
        }
        if (data.token) {
          tokenRef.current = data.token;
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to update password.' };
      }
    },
    [apiFetch]
  );

  const addTransaction = useCallback(
    (tx: Omit<Transaction, 'id' | 'createdAt'>) => {
      mutateWorkspace((prev) => ({
        ...prev,
        transactions: [
          {
            ...tx,
            id: makeId('tx'),
            createdAt: new Date().toISOString(),
          },
          ...prev.transactions,
        ],
      }));
    },
    [mutateWorkspace]
  );

  const updateTransaction = useCallback(
    (id: string, patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>) => {
      mutateWorkspace((prev) => ({
        ...prev,
        transactions: prev.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      }));
    },
    [mutateWorkspace]
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => ({
        ...prev,
        transactions: prev.transactions.filter((t) => t.id !== id),
      }));
    },
    [mutateWorkspace]
  );

  const upsertBudget = useCallback(
    (budget: Omit<Budget, 'id'> & { id?: string }) => {
      mutateWorkspace((prev) => {
        if (budget.id) {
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
          budgets: [...prev.budgets, { ...budget, id: makeId('bud') }],
        };
      });
    },
    [mutateWorkspace]
  );

  const deleteBudget = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => ({
        ...prev,
        budgets: prev.budgets.filter((b) => b.id !== id),
      }));
    },
    [mutateWorkspace]
  );

  const upsertSubscription = useCallback(
    (sub: Omit<Subscription, 'id'> & { id?: string }) => {
      mutateWorkspace((prev) => {
        if (sub.id) {
          return {
            ...prev,
            subscriptions: prev.subscriptions.map((s) =>
              s.id === sub.id ? { ...s, ...sub, id: sub.id } : s
            ),
          };
        }
        return {
          ...prev,
          subscriptions: [{ ...sub, id: makeId('sub') }, ...prev.subscriptions],
        };
      });
    },
    [mutateWorkspace]
  );

  const deleteSubscription = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.filter((s) => s.id !== id),
      }));
    },
    [mutateWorkspace]
  );

  const markSubscriptionPaid = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => {
        const sub = prev.subscriptions.find((s) => s.id === id);
        if (!sub) return prev;
        const todayIso = getTodayIstIso();
        const monthKey = todayIso.slice(0, 7);
        // Prevent duplicate monthly recurring charges in the same month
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
          id: makeId('tx'),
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
    [mutateWorkspace]
  );

  const upsertGoal = useCallback(
    (goal: Omit<SavingsGoal, 'id'> & { id?: string }) => {
      mutateWorkspace((prev) => {
        if (goal.id) {
          return {
            ...prev,
            goals: prev.goals.map((g) => (g.id === goal.id ? { ...g, ...goal, id: goal.id } : g)),
          };
        }
        return {
          ...prev,
          goals: [...prev.goals, { ...goal, id: makeId('goal') }],
        };
      });
    },
    [mutateWorkspace]
  );

  const deleteGoal = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => ({
        ...prev,
        goals: prev.goals.filter((g) => g.id !== id),
      }));
    },
    [mutateWorkspace]
  );

  const contributeToGoal = useCallback(
    (id: string, amount: number, logTransaction: boolean) => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      mutateWorkspace((prev) => {
        const goal = prev.goals.find((g) => g.id === id);
        if (!goal) return prev;
        const nextGoals = prev.goals.map((g) =>
          g.id === id
            ? { ...g, currentAmount: Math.round((g.currentAmount + amount) * 100) / 100 }
            : g
        );
        if (!logTransaction) {
          return { ...prev, goals: nextGoals };
        }
        const tx: Transaction = {
          id: makeId('tx'),
          title: `Savings Transfer — ${goal.name}`,
          amount,
          type: 'expense',
          categoryId: 'cat-personal',
          date: getTodayIstIso(),
          notes: `Contribution toward ${goal.name}`,
          tags: ['savings', 'goal'],
          recurrence: 'none',
          paymentMethod: 'Bank Transfer',
          createdAt: new Date().toISOString(),
        };
        return {
          ...prev,
          goals: nextGoals,
          transactions: [tx, ...prev.transactions],
        };
      });
    },
    [mutateWorkspace]
  );

  const upsertJournalEntry = useCallback(
    (entry: Omit<JournalEntry, 'id' | 'createdAt'> & { id?: string }) => {
      mutateWorkspace((prev) => {
        if (entry.id) {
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
              id: makeId('jr'),
              createdAt: new Date().toISOString(),
            },
            ...prev.journal,
          ],
        };
      });
    },
    [mutateWorkspace]
  );

  const deleteJournalEntry = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => ({
        ...prev,
        journal: prev.journal.filter((j) => j.id !== id),
      }));
    },
    [mutateWorkspace]
  );

  const addCategory = useCallback(
    (cat: Omit<Category, 'id' | 'isCustom'>) => {
      mutateWorkspace((prev) => ({
        ...prev,
        categories: [
          ...prev.categories,
          {
            ...cat,
            id: makeId('cat-custom'),
            isCustom: true,
          },
        ],
      }));
    },
    [mutateWorkspace]
  );

  const updateCategory = useCallback(
    (id: string, patch: Partial<Omit<Category, 'id' | 'type'>>) => {
      mutateWorkspace((prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
    },
    [mutateWorkspace]
  );

  const deleteCategory = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => {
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
    [mutateWorkspace]
  );

  const updateProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      mutateWorkspace((prev) => ({
        ...prev,
        profile: { ...prev.profile, ...patch },
      }));
    },
    [mutateWorkspace]
  );

  const updateSettings = useCallback(
    (patch: Partial<Omit<AppSettings, 'currency'>>) => {
      mutateWorkspace((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch, currency: 'INR' },
      }));
    },
    [mutateWorkspace]
  );

  const importWorkspace = useCallback(
    (data: WorkspaceData) => {
      mutateWorkspace(() => ({
        ...data,
        settings: { ...data.settings, currency: 'INR' },
      }));
    },
    [mutateWorkspace]
  );

  const clearAllWorkspaceData = useCallback(async () => {
    const res = await apiFetch('/api/workspace/clear', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { workspace: WorkspaceData };
      setWorkspace(data.workspace);
    }
  }, [apiFetch]);

  const runLoanApi = useCallback(
    async (url: string, method: string, body?: unknown): Promise<LoanActionResult> => {
      try {
        // Wait for any pending workspace saves so server state stays strictly serialized
        await saveChainRef.current;
        const res = await apiFetch(url, {
          method,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (res.status === 401) {
          tokenRef.current = null;
          setWorkspace(null);
          setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
          return { ok: false, error: 'Session expired. Please sign in again.' };
        }
        const data = (await res.json()) as {
          workspace?: WorkspaceData;
          loan?: LoanRecord;
          error?: string;
        };
        if (!res.ok || !data.workspace) {
          return { ok: false, error: data.error ?? 'Operation could not be completed.' };
        }
        setWorkspace(data.workspace);
        setSyncError(null);
        return { ok: true, loan: data.loan };
      } catch {
        return { ok: false, error: 'Network error while updating loan records.' };
      }
    },
    [apiFetch]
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
      try {
        await saveChainRef.current;
        const res = await apiFetch(url, {
          method,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (res.status === 401) {
          tokenRef.current = null;
          setWorkspace(null);
          setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
          return { ok: false, error: 'Session expired. Please sign in again.' };
        }
        const data = (await res.json()) as {
          workspace?: WorkspaceData;
          record?: SalaryRecord;
          salaryConfig?: SalaryConfig;
          error?: string;
        };
        if (!res.ok || !data.workspace) {
          return { ok: false, error: data.error ?? 'Operation could not be completed.' };
        }
        setWorkspace(data.workspace);
        setSyncError(null);
        return { ok: true, record: data.record, salaryConfig: data.salaryConfig };
      } catch {
        return { ok: false, error: 'Network error while updating salary records.' };
      }
    },
    [apiFetch]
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
    (input: ManualFundsCorrectionInput) =>
      runLoanApi('/api/loans/funds-correction', 'POST', input),
    [runLoanApi]
  );

  const value = useMemo<FinanceContextValue>(
    () => ({
      authStatus,
      workspace,
      isLoading,
      syncError,
      setupOwner,
      signIn,
      signOut,
      changePassword,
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
      syncError,
      setupOwner,
      signIn,
      signOut,
      changePassword,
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
