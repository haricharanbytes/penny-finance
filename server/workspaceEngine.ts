import type {
  AppSettings,
  Budget,
  Category,
  JournalEntry,
  RecurrenceFrequency,
  SavingsGoal,
  Subscription,
  Transaction,
  TransactionType,
  UserProfile,
  WorkspaceData,
} from '../src/types/finance.ts';
import { advanceDueDate, getTodayIstIso } from '../src/utils/finance.ts';
import { roundInr } from '../src/utils/loans.ts';
import {
  applyGoalContributionSync,
  applyTransactionDeleteSync,
  applyTransactionUpdateSync,
} from '../src/utils/sync.ts';
import type { DatabaseState } from './store.ts';

export class WorkspaceMutationError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type WorkspaceMutationOp =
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

export interface WorkspaceMutationRequest {
  op: WorkspaceMutationOp;
  mutationId?: string;
  clientId?: string;
  payload: Record<string, unknown>;
}

const VALID_TX_TYPES = new Set<TransactionType>(['income', 'expense']);
const VALID_RECURRENCE = new Set<RecurrenceFrequency>(['none', 'weekly', 'monthly', 'yearly']);
const VALID_SUB_FREQ = new Set<'weekly' | 'monthly' | 'yearly'>(['weekly', 'monthly', 'yearly']);
const VALID_SUB_STATUS = new Set<'active' | 'paused'>(['active', 'paused']);
const VALID_JOURNAL_CATS = new Set<JournalEntry['category']>([
  'purchase',
  'milestone',
  'reflection',
  'activity',
]);
const VALID_JOURNAL_MOODS = new Set<JournalEntry['mood']>(['positive', 'neutral', 'mindful']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function makeServerId(prefix: string): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${Date.now()}-${hex}`;
}

function asNonEmptyString(value: unknown, field: string, maxLen = 200): string {
  if (typeof value !== 'string') {
    throw new WorkspaceMutationError(400, `${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new WorkspaceMutationError(400, `${field} is required.`);
  }
  return trimmed.slice(0, maxLen);
}

function asOptionalString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function asPositiveAmount(value: unknown, field = 'Amount'): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0 || num > 1_000_000_000_000) {
    throw new WorkspaceMutationError(400, `${field} must be a valid positive INR amount.`);
  }
  return roundInr(num);
}

function asNonNegativeAmount(value: unknown, field = 'Amount'): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 1_000_000_000_000) {
    throw new WorkspaceMutationError(400, `${field} must be a valid non-negative INR amount.`);
  }
  return roundInr(num);
}

function asIsoDate(value: unknown, fallback?: string): string {
  if (typeof value === 'string' && ISO_DATE_RE.test(value.trim())) {
    return value.trim();
  }
  if (fallback) return fallback;
  throw new WorkspaceMutationError(400, 'Date must be in YYYY-MM-DD format.');
}

function asTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim().slice(0, 40))
        .filter(Boolean)
    )
  ).slice(0, 20);
}

function asColor(value: unknown, fallback = '#44403C'): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

/**
 * Applies a single atomic workspace mutation against the latest committed
 * server workspace state so concurrent edits from multiple devices merge
 * cleanly without overwriting each other.
 */
export function applyWorkspaceMutation(
  draft: DatabaseState,
  op: WorkspaceMutationOp,
  payload: Record<string, unknown>
): WorkspaceData {
  const ws = draft.workspace;
  const p = payload ?? {};

  switch (op) {
    case 'add_transaction': {
      const type = p.type as TransactionType;
      if (!VALID_TX_TYPES.has(type)) {
        throw new WorkspaceMutationError(400, 'Transaction type must be income or expense.');
      }
      const recurrence = VALID_RECURRENCE.has(p.recurrence as RecurrenceFrequency)
        ? (p.recurrence as RecurrenceFrequency)
        : 'none';
      const txId =
        typeof p.id === 'string' && p.id.trim().length > 0 && p.id.trim().length <= 80
          ? p.id.trim()
          : makeServerId('tx');

      // Prevent duplicate transaction ID if retried
      if (ws.transactions.some((t) => t.id === txId)) {
        return ws;
      }

      const tx: Transaction = {
        id: txId,
        title: asNonEmptyString(p.title, 'Title', 160),
        amount: asPositiveAmount(p.amount, 'Amount'),
        type,
        categoryId: asNonEmptyString(p.categoryId, 'Category', 80),
        date: asIsoDate(p.date, getTodayIstIso()),
        notes: asOptionalString(p.notes, 500),
        tags: asTags(p.tags),
        recurrence,
        paymentMethod: asOptionalString(p.paymentMethod, 60) || 'UPI',
        createdAt:
          typeof p.createdAt === 'string' && p.createdAt.length > 0
            ? p.createdAt
            : new Date().toISOString(),
      };

      draft.workspace = {
        ...ws,
        transactions: [tx, ...ws.transactions],
      };
      return draft.workspace;
    }

    case 'update_transaction': {
      const id = asNonEmptyString(p.id, 'Transaction ID', 80);
      const patchRaw = (p.patch ?? {}) as Record<string, unknown>;
      const patch: Partial<Omit<Transaction, 'id' | 'createdAt'>> = {};

      if (patchRaw.title !== undefined) patch.title = asNonEmptyString(patchRaw.title, 'Title', 160);
      if (patchRaw.amount !== undefined) patch.amount = asPositiveAmount(patchRaw.amount, 'Amount');
      if (patchRaw.type !== undefined) {
        if (!VALID_TX_TYPES.has(patchRaw.type as TransactionType)) {
          throw new WorkspaceMutationError(400, 'Invalid transaction type.');
        }
        patch.type = patchRaw.type as TransactionType;
      }
      if (patchRaw.categoryId !== undefined) {
        patch.categoryId = asNonEmptyString(patchRaw.categoryId, 'Category', 80);
      }
      if (patchRaw.date !== undefined) patch.date = asIsoDate(patchRaw.date);
      if (patchRaw.notes !== undefined) patch.notes = asOptionalString(patchRaw.notes, 500);
      if (patchRaw.tags !== undefined) patch.tags = asTags(patchRaw.tags);
      if (patchRaw.recurrence !== undefined) {
        if (!VALID_RECURRENCE.has(patchRaw.recurrence as RecurrenceFrequency)) {
          throw new WorkspaceMutationError(400, 'Invalid recurrence frequency.');
        }
        patch.recurrence = patchRaw.recurrence as RecurrenceFrequency;
      }
      if (patchRaw.paymentMethod !== undefined) {
        patch.paymentMethod = asOptionalString(patchRaw.paymentMethod, 60) || 'UPI';
      }

      draft.workspace = applyTransactionUpdateSync(ws, id, patch);
      return draft.workspace;
    }

    case 'delete_transaction': {
      const id = asNonEmptyString(p.id, 'Transaction ID', 80);
      draft.workspace = applyTransactionDeleteSync(ws, id);
      return draft.workspace;
    }

    case 'upsert_budget': {
      const categoryId = asNonEmptyString(p.categoryId, 'Category', 80);
      const monthlyLimit = asPositiveAmount(p.monthlyLimit, 'Monthly budget limit');
      const alertThresholdRaw = Number(p.alertThreshold ?? 80);
      const alertThreshold = Number.isFinite(alertThresholdRaw)
        ? Math.min(100, Math.max(10, Math.round(alertThresholdRaw)))
        : 80;
      const explicitId =
        typeof p.id === 'string' && p.id.trim().length > 0 ? p.id.trim().slice(0, 80) : undefined;

      if (explicitId && ws.budgets.some((b) => b.id === explicitId)) {
        draft.workspace = {
          ...ws,
          budgets: ws.budgets.map((b) =>
            b.id === explicitId
              ? { ...b, categoryId, monthlyLimit, alertThreshold, id: explicitId }
              : b
          ),
        };
        return draft.workspace;
      }

      const existingForCat = ws.budgets.find((b) => b.categoryId === categoryId);
      if (existingForCat) {
        draft.workspace = {
          ...ws,
          budgets: ws.budgets.map((b) =>
            b.id === existingForCat.id
              ? { ...b, categoryId, monthlyLimit, alertThreshold, id: existingForCat.id }
              : b
          ),
        };
        return draft.workspace;
      }

      const newBudget: Budget = {
        id: explicitId ?? makeServerId('bud'),
        categoryId,
        monthlyLimit,
        alertThreshold,
      };
      draft.workspace = {
        ...ws,
        budgets: [...ws.budgets, newBudget],
      };
      return draft.workspace;
    }

    case 'delete_budget': {
      const id = asNonEmptyString(p.id, 'Budget ID', 80);
      draft.workspace = {
        ...ws,
        budgets: ws.budgets.filter((b) => b.id !== id),
      };
      return draft.workspace;
    }

    case 'upsert_subscription': {
      const name = asNonEmptyString(p.name, 'Bill name', 140);
      const amount = asPositiveAmount(p.amount, 'Bill amount');
      const categoryId = asNonEmptyString(p.categoryId, 'Category', 80);
      const frequency = VALID_SUB_FREQ.has(p.frequency as 'weekly' | 'monthly' | 'yearly')
        ? (p.frequency as 'weekly' | 'monthly' | 'yearly')
        : 'monthly';
      const status = VALID_SUB_STATUS.has(p.status as 'active' | 'paused')
        ? (p.status as 'active' | 'paused')
        : 'active';
      const nextDueDate = asIsoDate(p.nextDueDate, getTodayIstIso());
      const reminderDaysRaw = Number(p.reminderDays ?? 3);
      const reminderDays = Number.isFinite(reminderDaysRaw)
        ? Math.min(30, Math.max(0, Math.round(reminderDaysRaw)))
        : 3;
      const autoPay = Boolean(p.autoPay);
      const notes = asOptionalString(p.notes, 300);
      const paidMonths = Array.isArray(p.paidMonths)
        ? p.paidMonths.filter((m): m is string => typeof m === 'string').slice(0, 60)
        : undefined;
      const explicitId =
        typeof p.id === 'string' && p.id.trim().length > 0 ? p.id.trim().slice(0, 80) : undefined;

      if (explicitId && ws.subscriptions.some((s) => s.id === explicitId)) {
        draft.workspace = {
          ...ws,
          subscriptions: ws.subscriptions.map((s) =>
            s.id === explicitId
              ? {
                  ...s,
                  id: explicitId,
                  name,
                  amount,
                  categoryId,
                  frequency,
                  nextDueDate,
                  reminderDays,
                  autoPay,
                  status,
                  notes,
                  paidMonths: paidMonths ?? s.paidMonths,
                }
              : s
          ),
        };
        return draft.workspace;
      }

      const sub: Subscription = {
        id: explicitId ?? makeServerId('sub'),
        name,
        amount,
        categoryId,
        frequency,
        nextDueDate,
        reminderDays,
        autoPay,
        status,
        notes,
        paidMonths: paidMonths ?? [],
      };
      draft.workspace = {
        ...ws,
        subscriptions: [sub, ...ws.subscriptions],
      };
      return draft.workspace;
    }

    case 'delete_subscription': {
      const id = asNonEmptyString(p.id, 'Subscription ID', 80);
      draft.workspace = {
        ...ws,
        subscriptions: ws.subscriptions.filter((s) => s.id !== id),
      };
      return draft.workspace;
    }

    case 'mark_subscription_paid': {
      const id = asNonEmptyString(p.id, 'Subscription ID', 80);
      const sub = ws.subscriptions.find((s) => s.id === id);
      if (!sub) return ws;

      const todayIso = asIsoDate(p.todayIso, getTodayIstIso());
      const monthKey = todayIso.slice(0, 7);

      if (
        sub.frequency === 'monthly' &&
        (sub.paidMonths?.includes(monthKey) ||
          ws.transactions.some(
            (t) => t.recurringTemplateId === sub.id && t.recurringMonthKey === monthKey
          ))
      ) {
        return ws;
      }

      const nextDue = advanceDueDate(sub.nextDueDate, sub.frequency);
      const txId =
        typeof p.txId === 'string' && p.txId.trim().length > 0
          ? p.txId.trim().slice(0, 80)
          : makeServerId('tx');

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

      draft.workspace = {
        ...ws,
        transactions: [loggedTx, ...ws.transactions],
        subscriptions: ws.subscriptions.map((s) =>
          s.id === id
            ? {
                ...s,
                nextDueDate: nextDue,
                paidMonths: Array.from(new Set([...(s.paidMonths ?? []), monthKey])),
              }
            : s
        ),
      };
      return draft.workspace;
    }

    case 'upsert_goal': {
      const name = asNonEmptyString(p.name, 'Goal name', 140);
      const targetAmount = asPositiveAmount(p.targetAmount, 'Target amount');
      const currentAmount = asNonNegativeAmount(p.currentAmount ?? 0, 'Saved amount');
      const deadline = asIsoDate(p.deadline, getTodayIstIso());
      const category = asOptionalString(p.category, 80) || 'Savings';
      const notes = asOptionalString(p.notes, 400);
      const explicitId =
        typeof p.id === 'string' && p.id.trim().length > 0 ? p.id.trim().slice(0, 80) : undefined;

      if (explicitId && ws.goals.some((g) => g.id === explicitId)) {
        draft.workspace = {
          ...ws,
          goals: ws.goals.map((g) =>
            g.id === explicitId
              ? { ...g, id: explicitId, name, targetAmount, currentAmount, deadline, category, notes }
              : g
          ),
        };
        return draft.workspace;
      }

      const goal: SavingsGoal = {
        id: explicitId ?? makeServerId('goal'),
        name,
        targetAmount,
        currentAmount,
        deadline,
        category,
        notes,
      };
      draft.workspace = {
        ...ws,
        goals: [...ws.goals, goal],
      };
      return draft.workspace;
    }

    case 'delete_goal': {
      const id = asNonEmptyString(p.id, 'Goal ID', 80);
      draft.workspace = {
        ...ws,
        goals: ws.goals.filter((g) => g.id !== id),
      };
      return draft.workspace;
    }

    case 'contribute_goal': {
      const id = asNonEmptyString(p.id, 'Goal ID', 80);
      const amount = asPositiveAmount(p.amount, 'Contribution amount');
      const logTransaction = Boolean(p.logTransaction);
      const todayIso = asIsoDate(p.todayIso, getTodayIstIso());
      const txId =
        typeof p.txId === 'string' && p.txId.trim().length > 0
          ? p.txId.trim().slice(0, 80)
          : makeServerId('tx');

      draft.workspace = applyGoalContributionSync(ws, id, amount, logTransaction, todayIso, txId);
      return draft.workspace;
    }

    case 'upsert_journal': {
      const title = asNonEmptyString(p.title, 'Title', 160);
      const date = asIsoDate(p.date, getTodayIstIso());
      const category = VALID_JOURNAL_CATS.has(p.category as JournalEntry['category'])
        ? (p.category as JournalEntry['category'])
        : 'activity';
      const content = asOptionalString(p.content, 4000);
      const tags = asTags(p.tags);
      const relatedAmount =
        p.relatedAmount !== undefined && p.relatedAmount !== null && p.relatedAmount !== ''
          ? asNonNegativeAmount(p.relatedAmount, 'Related amount')
          : undefined;
      const mood: JournalEntry['mood'] = VALID_JOURNAL_MOODS.has(p.mood as JournalEntry['mood'])
        ? (p.mood as JournalEntry['mood'])
        : 'neutral';
      const explicitId =
        typeof p.id === 'string' && p.id.trim().length > 0 ? p.id.trim().slice(0, 80) : undefined;

      if (explicitId && ws.journal.some((j) => j.id === explicitId)) {
        draft.workspace = {
          ...ws,
          journal: ws.journal.map((j) =>
            j.id === explicitId
              ? { ...j, id: explicitId, date, title, content, category, mood, relatedAmount, tags }
              : j
          ),
        };
        return draft.workspace;
      }

      const entry: JournalEntry = {
        id: explicitId ?? makeServerId('jr'),
        date,
        title,
        content,
        category,
        mood,
        relatedAmount,
        tags,
        createdAt:
          typeof p.createdAt === 'string' && p.createdAt.length > 0
            ? p.createdAt
            : new Date().toISOString(),
      };
      draft.workspace = {
        ...ws,
        journal: [entry, ...ws.journal],
      };
      return draft.workspace;
    }

    case 'delete_journal': {
      const id = asNonEmptyString(p.id, 'Journal entry ID', 80);
      draft.workspace = {
        ...ws,
        journal: ws.journal.filter((j) => j.id !== id),
      };
      return draft.workspace;
    }

    case 'add_category': {
      const name = asNonEmptyString(p.name, 'Category name', 80);
      const type = p.type as TransactionType;
      if (!VALID_TX_TYPES.has(type)) {
        throw new WorkspaceMutationError(400, 'Category type must be income or expense.');
      }
      if (ws.categories.some((c) => c.name.toLowerCase() === name.toLowerCase() && c.type === type)) {
        return ws;
      }
      const explicitId =
        typeof p.id === 'string' && p.id.trim().length > 0 ? p.id.trim().slice(0, 80) : undefined;
      const cat: Category = {
        id: explicitId ?? makeServerId('cat-custom'),
        name,
        type,
        color: asColor(p.color, '#44403C'),
        icon: typeof p.icon === 'string' && p.icon.trim() ? p.icon.trim().slice(0, 12) : undefined,
        isCustom: true,
      };
      draft.workspace = {
        ...ws,
        categories: [...ws.categories, cat],
      };
      return draft.workspace;
    }

    case 'update_category': {
      const id = asNonEmptyString(p.id, 'Category ID', 80);
      const patchRaw = (p.patch ?? {}) as Record<string, unknown>;
      draft.workspace = {
        ...ws,
        categories: ws.categories.map((c) => {
          if (c.id !== id) return c;
          return {
            ...c,
            name: patchRaw.name !== undefined ? asNonEmptyString(patchRaw.name, 'Category name', 80) : c.name,
            color: patchRaw.color !== undefined ? asColor(patchRaw.color, c.color) : c.color,
            icon:
              patchRaw.icon !== undefined
                ? typeof patchRaw.icon === 'string' && patchRaw.icon.trim()
                  ? patchRaw.icon.trim().slice(0, 12)
                  : undefined
                : c.icon,
          };
        }),
      };
      return draft.workspace;
    }

    case 'delete_category': {
      const id = asNonEmptyString(p.id, 'Category ID', 80);
      const target = ws.categories.find((c) => c.id === id);
      if (!target || !target.isCustom) return ws;
      const fallbackId = target.type === 'income' ? 'cat-other-inc' : 'cat-personal';
      draft.workspace = {
        ...ws,
        categories: ws.categories.filter((c) => c.id !== id),
        transactions: ws.transactions.map((tx) =>
          tx.categoryId === id ? { ...tx, categoryId: fallbackId } : tx
        ),
        budgets: ws.budgets.filter((b) => b.categoryId !== id),
        subscriptions: ws.subscriptions.map((s) =>
          s.categoryId === id ? { ...s, categoryId: fallbackId } : s
        ),
      };
      return draft.workspace;
    }

    case 'update_profile': {
      const patchRaw = (p.patch ?? p) as Record<string, unknown>;
      const nextProfile: UserProfile = {
        name:
          patchRaw.name !== undefined
            ? asNonEmptyString(patchRaw.name, 'Display name', 80)
            : ws.profile.name,
        email:
          patchRaw.email !== undefined
            ? asOptionalString(patchRaw.email, 160)
            : ws.profile.email,
        monthlyIncomeTarget:
          patchRaw.monthlyIncomeTarget !== undefined
            ? asNonNegativeAmount(patchRaw.monthlyIncomeTarget, 'Monthly income target')
            : ws.profile.monthlyIncomeTarget,
      };
      draft.workspace = {
        ...ws,
        profile: nextProfile,
      };
      return draft.workspace;
    }

    case 'update_settings': {
      const patchRaw = (p.patch ?? p) as Record<string, unknown>;
      const nextSettings: AppSettings = {
        currency: 'INR',
        theme:
          patchRaw.theme === 'dark' || patchRaw.theme === 'light'
            ? patchRaw.theme
            : ws.settings.theme,
        hideBalances:
          typeof patchRaw.hideBalances === 'boolean'
            ? patchRaw.hideBalances
            : ws.settings.hideBalances,
        startOfWeek:
          patchRaw.startOfWeek === 'sunday' || patchRaw.startOfWeek === 'monday'
            ? patchRaw.startOfWeek
            : ws.settings.startOfWeek,
      };
      draft.workspace = {
        ...ws,
        settings: nextSettings,
      };
      return draft.workspace;
    }

    default:
      throw new WorkspaceMutationError(400, `Unsupported workspace mutation operation.`);
  }
}
