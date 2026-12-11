import type { SalaryConfig, SalaryRecord, SalaryStatus, Transaction } from '../src/types/finance.ts';
import { INDIAN_PAYMENT_METHODS } from '../src/types/finance.ts';
import { advanceDueDate, formatMonthYearIst, getTodayIstIso } from '../src/utils/finance.ts';
import { roundInr } from '../src/utils/loans.ts';
import { getDefaultPaymentDateForMonth, isValidMonthKey } from '../src/utils/monthly.ts';
import type { DatabaseState } from './store.ts';

export class SalaryTransactionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function makeServerId(prefix: string): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${Date.now()}-${hex}`;
}

function sanitizePaymentMethod(raw: unknown): string {
  if (typeof raw === 'string' && (INDIAN_PAYMENT_METHODS as string[]).includes(raw)) {
    return raw;
  }
  return 'Bank Transfer';
}

function ensureSalaryCategoryExists(draft: DatabaseState): void {
  if (!draft.workspace.categories.some((c) => c.id === 'cat-salary')) {
    draft.workspace.categories.push({
      id: 'cat-salary',
      name: 'Monthly Salary',
      type: 'income',
      color: '#15803D',
      icon: '💼',
    });
  }
}

function ensureSalaryState(draft: DatabaseState): void {
  if (!draft.workspace.salaryConfig) {
    draft.workspace.salaryConfig = {
      fixedAmount: 0,
      payDay: 1,
      source: '',
      paymentMethod: 'Bank Transfer',
      notes: '',
    };
  }
  if (!Array.isArray(draft.workspace.salaryHistory)) {
    draft.workspace.salaryHistory = [];
  }
}

export interface SaveSalaryConfigPayload {
  fixedAmount: number;
  payDay: number;
  source?: string;
  paymentMethod?: string;
  notes?: string;
}

export function saveSalaryConfigTx(
  draft: DatabaseState,
  body: SaveSalaryConfigPayload
): SalaryConfig {
  ensureSalaryState(draft);

  const fixedAmount = roundInr(Number(body.fixedAmount));
  if (!Number.isFinite(fixedAmount) || fixedAmount < 0 || fixedAmount > 1_000_000_000) {
    throw new SalaryTransactionError('Enter a valid fixed monthly salary amount (₹0 or above).', 400);
  }

  const payDay = Math.round(Number(body.payDay));
  if (!Number.isFinite(payDay) || payDay < 1 || payDay > 31) {
    throw new SalaryTransactionError('Salary payment day must be between 1 and 31.', 400);
  }

  const source = typeof body.source === 'string' ? body.source.trim().slice(0, 120) : '';
  const paymentMethod = sanitizePaymentMethod(body.paymentMethod);
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

  const config: SalaryConfig = {
    fixedAmount,
    payDay,
    source,
    paymentMethod,
    notes,
  };

  draft.workspace.salaryConfig = config;
  // Keep profile.monthlyIncomeTarget aligned when user configures their fixed salary
  if (fixedAmount > 0) {
    draft.workspace.profile.monthlyIncomeTarget = fixedAmount;
  }

  return config;
}

export interface UpsertSalaryRecordPayload {
  id?: string;
  monthKey: string; // YYYY-MM
  amount: number;
  source: string;
  paymentDate?: string;
  paymentMethod?: string;
  status: SalaryStatus;
  notes?: string;
}

export function upsertSalaryRecordTx(
  draft: DatabaseState,
  body: UpsertSalaryRecordPayload
): SalaryRecord {
  ensureSalaryState(draft);
  ensureSalaryCategoryExists(draft);

  const monthKey = typeof body.monthKey === 'string' ? body.monthKey.trim() : '';
  if (!isValidMonthKey(monthKey)) {
    throw new SalaryTransactionError('Select a valid salary month (YYYY-MM).', 400);
  }

  const amount = roundInr(Number(body.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
    throw new SalaryTransactionError('Salary amount must be greater than ₹0.', 400);
  }

  const source = typeof body.source === 'string' ? body.source.trim().slice(0, 120) : '';
  if (source.length < 2) {
    throw new SalaryTransactionError('Enter a salary source or employer name (at least 2 characters).', 400);
  }

  const status: SalaryStatus = body.status === 'received' ? 'received' : 'pending';
  const payDay = draft.workspace.salaryConfig?.payDay ?? 1;
  const paymentDate =
    typeof body.paymentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.paymentDate)
      ? body.paymentDate
      : getDefaultPaymentDateForMonth(monthKey, payDay);
  const paymentMethod = sanitizePaymentMethod(body.paymentMethod);
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';
  const nowIso = new Date().toISOString();

  const history = draft.workspace.salaryHistory!;
  const existingById = body.id ? history.find((r) => r.id === body.id) : undefined;
  const existingByMonth = history.find((r) => r.monthKey === monthKey);

  // Prevent accidentally creating two separate primary salary records for the same month
  if (!existingById && existingByMonth) {
    throw new SalaryTransactionError(
      `A monthly salary entry for ${formatMonthYearIst(monthKey)} already exists. Edit it instead to avoid duplicate salary credits.`,
      409
    );
  }

  if (existingById && existingByMonth && existingByMonth.id !== existingById.id) {
    throw new SalaryTransactionError(
      `Another salary entry already exists for ${formatMonthYearIst(monthKey)}.`,
      409
    );
  }

  const recordId = existingById?.id ?? makeServerId('sal');
  let linkedTransactionId = existingById?.linkedTransactionId;
  let receivedAt = existingById?.receivedAt;

  if (status === 'received') {
    // Check for any existing transaction for this salary record or month to guarantee zero duplicates
    const existingTx = draft.workspace.transactions.find(
      (t) =>
        (linkedTransactionId && t.id === linkedTransactionId) ||
        t.salaryRecordId === recordId ||
        t.salaryMonthKey === monthKey
    );

    const txTitle = `Monthly Salary — ${source}`;
    const txNotes = notes || `Monthly salary for ${formatMonthYearIst(monthKey)}`;

    if (existingTx) {
      existingTx.title = txTitle;
      existingTx.amount = amount;
      existingTx.date = paymentDate;
      existingTx.paymentMethod = paymentMethod;
      existingTx.notes = txNotes;
      existingTx.categoryId = 'cat-salary';
      existingTx.salaryRecordId = recordId;
      existingTx.salaryMonthKey = monthKey;
      linkedTransactionId = existingTx.id;
    } else {
      const txId = makeServerId('tx');
      linkedTransactionId = txId;
      const newTx: Transaction = {
        id: txId,
        title: txTitle,
        amount,
        type: 'income',
        categoryId: 'cat-salary',
        date: paymentDate,
        notes: txNotes,
        tags: ['salary', 'monthly'],
        recurrence: 'monthly',
        paymentMethod,
        createdAt: nowIso,
        salaryRecordId: recordId,
        salaryMonthKey: monthKey,
      };
      draft.workspace.transactions.unshift(newTx);
    }

    if (!receivedAt) {
      receivedAt = nowIso;
    }
  } else {
    // Pending salary MUST NOT add to available funds — remove linked transaction if reverting from received
    if (linkedTransactionId) {
      draft.workspace.transactions = draft.workspace.transactions.filter(
        (t) => t.id !== linkedTransactionId && t.salaryRecordId !== recordId
      );
      linkedTransactionId = undefined;
    }
    receivedAt = undefined;
  }

  const saved: SalaryRecord = {
    id: recordId,
    monthKey,
    amount,
    source,
    paymentDate,
    paymentMethod,
    status,
    receivedAt,
    linkedTransactionId,
    notes,
    createdAt: existingById?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  if (existingById) {
    const idx = history.findIndex((r) => r.id === existingById.id);
    history[idx] = saved;
  } else {
    history.unshift(saved);
  }

  history.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  return saved;
}

export interface MarkSalaryReceivedPayload {
  paymentDate?: string;
  amount?: number;
  paymentMethod?: string;
  notes?: string;
}

export function markSalaryReceivedTx(
  draft: DatabaseState,
  recordId: string,
  body: MarkSalaryReceivedPayload = {}
): SalaryRecord {
  ensureSalaryState(draft);
  ensureSalaryCategoryExists(draft);

  const history = draft.workspace.salaryHistory!;
  const idx = history.findIndex((r) => r.id === recordId);
  if (idx === -1) {
    throw new SalaryTransactionError('Salary record not found.', 404);
  }

  const record = history[idx];
  if (record.status === 'received') {
    throw new SalaryTransactionError(
      `Salary for ${formatMonthYearIst(record.monthKey)} is already marked as received.`,
      409
    );
  }

  // Extra safeguard: verify no duplicate received salary transaction exists for this month
  const dupTx = draft.workspace.transactions.find(
    (t) => t.salaryMonthKey === record.monthKey || t.salaryRecordId === record.id
  );
  if (dupTx) {
    throw new SalaryTransactionError(
      `Salary credit for ${formatMonthYearIst(record.monthKey)} already exists in your ledger.`,
      409
    );
  }

  const amount =
    body.amount !== undefined && String(body.amount) !== ''
      ? roundInr(Number(body.amount))
      : record.amount;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
    throw new SalaryTransactionError('Salary amount must be greater than ₹0.', 400);
  }

  const paymentDate =
    typeof body.paymentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.paymentDate)
      ? body.paymentDate
      : record.paymentDate || getTodayIstIso();
  const paymentMethod =
    body.paymentMethod !== undefined
      ? sanitizePaymentMethod(body.paymentMethod)
      : record.paymentMethod;
  const notes =
    typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : record.notes;
  const nowIso = new Date().toISOString();

  const txId = makeServerId('tx');
  const newTx: Transaction = {
    id: txId,
    title: `Monthly Salary — ${record.source}`,
    amount,
    type: 'income',
    categoryId: 'cat-salary',
    date: paymentDate,
    notes: notes || `Monthly salary for ${formatMonthYearIst(record.monthKey)}`,
    tags: ['salary', 'monthly'],
    recurrence: 'monthly',
    paymentMethod,
    createdAt: nowIso,
    salaryRecordId: record.id,
    salaryMonthKey: record.monthKey,
  };
  draft.workspace.transactions.unshift(newTx);

  const updated: SalaryRecord = {
    ...record,
    amount,
    paymentDate,
    paymentMethod,
    notes,
    status: 'received',
    receivedAt: nowIso,
    linkedTransactionId: txId,
    updatedAt: nowIso,
  };
  history[idx] = updated;
  return updated;
}

export function deleteSalaryRecordTx(draft: DatabaseState, recordId: string): void {
  ensureSalaryState(draft);
  const history = draft.workspace.salaryHistory!;
  const idx = history.findIndex((r) => r.id === recordId);
  if (idx === -1) {
    throw new SalaryTransactionError('Salary record not found.', 404);
  }
  const removed = history[idx];
  history.splice(idx, 1);

  if (removed.linkedTransactionId) {
    draft.workspace.transactions = draft.workspace.transactions.filter(
      (t) => t.id !== removed.linkedTransactionId && t.salaryRecordId !== removed.id
    );
  } else {
    draft.workspace.transactions = draft.workspace.transactions.filter(
      (t) => t.salaryRecordId !== removed.id
    );
  }
}

export interface RecordRecurringMonthPayload {
  monthKey: string;
  date?: string;
  paymentMethod?: string;
}

export function recordRecurringForMonthTx(
  draft: DatabaseState,
  subscriptionId: string,
  body: RecordRecurringMonthPayload
): Transaction {
  const monthKey = typeof body.monthKey === 'string' ? body.monthKey.trim() : '';
  if (!isValidMonthKey(monthKey)) {
    throw new SalaryTransactionError('Invalid billing month (YYYY-MM).', 400);
  }

  const sub = draft.workspace.subscriptions.find((s) => s.id === subscriptionId);
  if (!sub) {
    throw new SalaryTransactionError('Recurring expense template not found.', 404);
  }

  // Strict per-month deduplication check
  const alreadyInPaidMonths = Array.isArray(sub.paidMonths) && sub.paidMonths.includes(monthKey);
  const alreadyInLedger = draft.workspace.transactions.some(
    (t) => t.recurringTemplateId === sub.id && t.recurringMonthKey === monthKey
  );
  if (alreadyInPaidMonths || alreadyInLedger) {
    throw new SalaryTransactionError(
      `"${sub.name}" has already been recorded for ${formatMonthYearIst(monthKey)}.`,
      409
    );
  }

  const todayIso = getTodayIstIso();
  const txDate =
    typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : todayIso.slice(0, 7) === monthKey
      ? todayIso
      : getDefaultPaymentDateForMonth(monthKey, Number(sub.nextDueDate.slice(8, 10)) || 1);

  const paymentMethod = sanitizePaymentMethod(
    body.paymentMethod ?? (sub.autoPay ? 'Bank Transfer' : 'UPI')
  );
  const nowIso = new Date().toISOString();

  const tx: Transaction = {
    id: makeServerId('tx'),
    title: sub.name,
    amount: roundInr(sub.amount),
    type: 'expense',
    categoryId: sub.categoryId,
    date: txDate,
    notes: sub.notes || `Recurring ${sub.frequency} expense (${formatMonthYearIst(monthKey)})`,
    tags: ['recurring', 'monthly-bill'],
    recurrence: sub.frequency,
    paymentMethod,
    createdAt: nowIso,
    recurringTemplateId: sub.id,
    recurringMonthKey: monthKey,
  };

  draft.workspace.transactions.unshift(tx);
  sub.paidMonths = Array.from(new Set([...(sub.paidMonths ?? []), monthKey]));

  if (sub.nextDueDate.slice(0, 7) <= monthKey) {
    sub.nextDueDate = advanceDueDate(sub.nextDueDate, sub.frequency);
  }

  return tx;
}
