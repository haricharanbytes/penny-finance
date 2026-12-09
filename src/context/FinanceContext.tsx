import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AppSettings,
  Budget,
  Category,
  JournalEntry,
  SavingsGoal,
  StoredAccount,
  Subscription,
  Transaction,
  UserProfile,
  WorkspaceData,
} from '../types/finance';
import {
  deleteAccountData,
  getActiveAccount,
  loadWorkspace,
  registerAccount,
  saveWorkspace,
  setActiveSession,
  signInAccount,
  signInDemoAccount,
} from '../utils/authStore';
import { advanceDueDate, toIsoDate } from '../utils/finance';
import { createEmptyWorkspace, createSeedWorkspace } from '../data/seedData';

interface FinanceContextValue {
  account: StoredAccount | null;
  workspace: WorkspaceData | null;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (params: {
    name: string;
    email: string;
    password: string;
    includeStarterData: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  enterDemoMode: () => Promise<void>;
  signOut: () => void;

  // CRUD actions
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
  deleteCategory: (id: string) => void;

  updateProfile: (patch: Partial<UserProfile>) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  importWorkspace: (data: WorkspaceData) => void;
  resetToDemoData: () => void;
  clearAllWorkspaceData: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [account, setAccount] = useState<StoredAccount | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const params = new URLSearchParams(window.location.search);
      const autostart = params.get('autostart') === '1';
      const existing = getActiveAccount();

      if (existing) {
        const ws = loadWorkspace(existing);
        if (active) {
          setAccount(existing);
          setWorkspace(ws);
          setIsLoading(false);
        }
        return;
      }

      if (autostart) {
        const { account: demoAcct, workspace: demoWs } = await signInDemoAccount();
        if (active) {
          setAccount(demoAcct);
          setWorkspace(demoWs);
          setIsLoading(false);
        }
        return;
      }

      if (active) {
        setIsLoading(false);
      }
    };
    init();
    return () => {
      active = false;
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

  const mutateWorkspace = useCallback(
    (updater: (prev: WorkspaceData) => WorkspaceData) => {
      setWorkspace((prev) => {
        if (!prev || !account) return prev;
        const next = updater(prev);
        saveWorkspace(account.id, next);
        return next;
      });
    },
    [account]
  );

  const signIn = useCallback(async (email: string, password: string) => {
    const res = await signInAccount(email, password);
    if (!res.ok) return { ok: false, error: res.error };
    setAccount(res.account);
    setWorkspace(res.workspace);
    return { ok: true };
  }, []);

  const register = useCallback(
    async (params: {
      name: string;
      email: string;
      password: string;
      includeStarterData: boolean;
    }) => {
      const res = await registerAccount(params);
      if (!res.ok) return { ok: false, error: res.error };
      setAccount(res.account);
      setWorkspace(res.workspace);
      return { ok: true };
    },
    []
  );

  const enterDemoMode = useCallback(async () => {
    const { account: demoAcct, workspace: demoWs } = await signInDemoAccount();
    setAccount(demoAcct);
    setWorkspace(demoWs);
  }, []);

  const signOut = useCallback(() => {
    setActiveSession(null);
    setAccount(null);
    setWorkspace(null);
    document.documentElement.classList.remove('dark');
  }, []);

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
        const nextDue = advanceDueDate(sub.nextDueDate, sub.frequency);
        const loggedTx: Transaction = {
          id: makeId('tx'),
          title: sub.name,
          amount: sub.amount,
          type: 'expense',
          categoryId: sub.categoryId,
          date: toIsoDate(new Date()),
          notes: `Recurring bill payment (${sub.frequency})`,
          tags: ['bill', 'recurring'],
          recurrence: sub.frequency,
          paymentMethod: sub.autoPay ? 'Auto-Pay' : 'Manual Payment',
          createdAt: new Date().toISOString(),
        };
        return {
          ...prev,
          transactions: [loggedTx, ...prev.transactions],
          subscriptions: prev.subscriptions.map((s) =>
            s.id === id ? { ...s, nextDueDate: nextDue } : s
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
          g.id === id ? { ...g, currentAmount: Math.round((g.currentAmount + amount) * 100) / 100 } : g
        );
        if (!logTransaction) {
          return { ...prev, goals: nextGoals };
        }
        const tx: Transaction = {
          id: makeId('tx'),
          title: `Savings Transfer — ${goal.name}`,
          amount,
          type: 'expense',
          categoryId: 'cat-other-exp',
          date: toIsoDate(new Date()),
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

  const deleteCategory = useCallback(
    (id: string) => {
      mutateWorkspace((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== id || !c.isCustom),
      }));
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
    (patch: Partial<AppSettings>) => {
      mutateWorkspace((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
    },
    [mutateWorkspace]
  );

  const importWorkspace = useCallback(
    (data: WorkspaceData) => {
      mutateWorkspace(() => data);
    },
    [mutateWorkspace]
  );

  const resetToDemoData = useCallback(() => {
    if (!account) return;
    const seeded = createSeedWorkspace(account.name, account.email);
    saveWorkspace(account.id, seeded);
    setWorkspace(seeded);
  }, [account]);

  const clearAllWorkspaceData = useCallback(() => {
    if (!account) return;
    deleteAccountData(account.id);
    const fresh = createEmptyWorkspace(account.name, account.email);
    saveWorkspace(account.id, fresh);
    setWorkspace(fresh);
  }, [account]);

  const value = useMemo<FinanceContextValue>(
    () => ({
      account,
      workspace,
      isLoading,
      signIn,
      register,
      enterDemoMode,
      signOut,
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
      deleteCategory,
      updateProfile,
      updateSettings,
      importWorkspace,
      resetToDemoData,
      clearAllWorkspaceData,
    }),
    [
      account,
      workspace,
      isLoading,
      signIn,
      register,
      enterDemoMode,
      signOut,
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
      deleteCategory,
      updateProfile,
      updateSettings,
      importWorkspace,
      resetToDemoData,
      clearAllWorkspaceData,
    ]
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider');
  return ctx;
}
