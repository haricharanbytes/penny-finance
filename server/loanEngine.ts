import type {
  LoanAuditEntry,
  LoanCategory,
  LoanDirection,
  LoanPayment,
  LoanRecord,
  Transaction,
} from '../src/types/finance.ts';
import { LOAN_CATEGORIES, INDIAN_PAYMENT_METHODS } from '../src/types/finance.ts';
import { formatCurrency, getTodayIstIso } from '../src/utils/finance.ts';
import {
  computeLoanMetrics,
  recomputePaymentRunningBalances,
  roundInr,
  validateLoanInput,
  validateLoanPaymentInput,
} from '../src/utils/loans.ts';
import type { DatabaseState } from './store.ts';

export class LoanTransactionError extends Error {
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

function sanitizeCategory(raw: unknown): LoanCategory {
  if (typeof raw === 'string' && (LOAN_CATEGORIES as string[]).includes(raw)) {
    return raw as LoanCategory;
  }
  return 'Other';
}

function sanitizePaymentMethod(raw: unknown): string {
  if (typeof raw === 'string' && (INDIAN_PAYMENT_METHODS as string[]).includes(raw)) {
    return raw;
  }
  return 'UPI';
}

function ensureLoanCategoriesExist(draft: DatabaseState): void {
  const hasIn = draft.workspace.categories.some((c) => c.id === 'cat-loan-in');
  if (!hasIn) {
    draft.workspace.categories.push({
      id: 'cat-loan-in',
      name: 'Loan & Repayment Inflow',
      type: 'income',
      color: '#0F766E',
    });
  }
  const hasOut = draft.workspace.categories.some((c) => c.id === 'cat-loan-out');
  if (!hasOut) {
    draft.workspace.categories.push({
      id: 'cat-loan-out',
      name: 'Loan & Repayment Outflow',
      type: 'expense',
      color: '#9A3412',
    });
  }
}

export interface CreateLoanPayload {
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

export function createLoanTx(draft: DatabaseState, body: CreateLoanPayload): LoanRecord {
  ensureLoanCategoriesExist(draft);
  if (!Array.isArray(draft.workspace.loans)) {
    draft.workspace.loans = [];
  }

  const direction: LoanDirection = body.direction === 'lent' ? 'lent' : 'borrowed';
  const counterparty = typeof body.counterparty === 'string' ? body.counterparty.trim() : '';
  const principalAmount = roundInr(Number(body.principalAmount));
  const interestRate =
    body.interestRate !== undefined && body.interestRate !== null && String(body.interestRate) !== ''
      ? roundInr(Number(body.interestRate))
      : undefined;
  const interestAmount =
    body.interestAmount !== undefined &&
    body.interestAmount !== null &&
    String(body.interestAmount) !== ''
      ? roundInr(Number(body.interestAmount))
      : 0;
  const startDate =
    typeof body.startDate === 'string' && body.startDate ? body.startDate : getTodayIstIso();
  const dueDate =
    typeof body.dueDate === 'string' && body.dueDate.trim() ? body.dueDate.trim() : undefined;
  const description =
    typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '';
  const category = sanitizeCategory(body.category);
  const paymentMethod = sanitizePaymentMethod(body.paymentMethod);
  const reminderDays = Math.max(0, Math.min(60, Math.round(Number(body.reminderDays ?? 5) || 5)));
  const syncToFunds = body.syncToFunds !== false;
  const allowNegativeBalance = Boolean(body.allowNegativeBalance);

  const check = validateLoanInput({
    counterparty,
    principalAmount,
    interestRate,
    interestAmount,
    startDate,
    dueDate,
  });
  if (!check.valid) {
    throw new LoanTransactionError(check.error ?? 'Invalid loan input.', 400);
  }

  // Idempotency guard to prevent duplicate loan submissions
  const reqId = typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId.trim() : '';
  const eventKey = reqId ? `loan-create:${reqId}` : '';
  if (eventKey) {
    const existingTx = draft.workspace.transactions.find((t) => t.loanEventId === eventKey);
    if (existingTx?.loanId) {
      const existingLoan = draft.workspace.loans.find((l) => l.id === existingTx.loanId);
      if (existingLoan) return existingLoan;
    }
  }

  const nowIso = new Date().toISOString();
  const loanId = makeServerId('loan');
  let linkedTransactionId: string | undefined;

  if (syncToFunds) {
    const txId = makeServerId('tx');
    linkedTransactionId = txId;
    const tx: Transaction = {
      id: txId,
      title:
        direction === 'borrowed'
          ? `Loan Borrowed — ${counterparty}`
          : `Money Lent — ${counterparty}`,
      amount: principalAmount,
      type: direction === 'borrowed' ? 'income' : 'expense',
      categoryId: direction === 'borrowed' ? 'cat-loan-in' : 'cat-loan-out',
      date: startDate,
      notes: description || `${category} ${direction === 'borrowed' ? 'borrowing' : 'lending'}`,
      tags: ['loan', direction, category.toLowerCase().replace(/\s+/g, '-')],
      recurrence: 'none',
      paymentMethod,
      createdAt: nowIso,
      loanId,
      loanEventId: eventKey || `loan-create:${loanId}`,
      loanFlow: direction === 'borrowed' ? 'borrow_in' : 'lend_out',
    };
    draft.workspace.transactions.unshift(tx);
  }

  const totalPayable = roundInr(principalAmount + (interestAmount ?? 0));
  const auditEntry: LoanAuditEntry = {
    id: makeServerId('aud'),
    loanId,
    timestamp: nowIso,
    action: 'created',
    summary:
      direction === 'borrowed'
        ? `Borrowed ${formatCurrency(principalAmount)} from ${counterparty}`
        : `Lent ${formatCurrency(principalAmount)} to ${counterparty}`,
    deltaAmount: principalAmount,
    previousBalance: 0,
    newBalance: totalPayable,
    reason: syncToFunds
      ? direction === 'borrowed'
        ? 'Added to available funds automatically'
        : 'Deducted from available funds automatically'
      : 'Recorded without changing available funds',
  };

  const loan: LoanRecord = {
    id: loanId,
    direction,
    counterparty,
    category,
    principalAmount,
    interestRate,
    interestAmount: interestAmount || 0,
    startDate,
    dueDate,
    reminderDays,
    description,
    paymentMethod,
    syncToFunds,
    allowNegativeBalance,
    linkedTransactionId,
    payments: [],
    auditLog: [auditEntry],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  draft.workspace.loans.unshift(loan);
  return loan;
}

export interface UpdateLoanPayload {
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

export function updateLoanTx(
  draft: DatabaseState,
  loanId: string,
  body: UpdateLoanPayload
): LoanRecord {
  const idx = draft.workspace.loans.findIndex((l) => l.id === loanId);
  if (idx === -1) {
    throw new LoanTransactionError('Loan record not found.', 404);
  }

  const existing = draft.workspace.loans[idx];
  const prevMetrics = computeLoanMetrics(existing);

  const counterparty =
    typeof body.counterparty === 'string' ? body.counterparty.trim() : existing.counterparty;
  const principalAmount =
    body.principalAmount !== undefined
      ? roundInr(Number(body.principalAmount))
      : existing.principalAmount;
  const interestRate =
    body.interestRate === null || body.interestRate === undefined
      ? body.interestRate === null
        ? undefined
        : existing.interestRate
      : roundInr(Number(body.interestRate));
  const interestAmount =
    body.interestAmount === null || body.interestAmount === undefined
      ? body.interestAmount === null
        ? 0
        : existing.interestAmount ?? 0
      : roundInr(Number(body.interestAmount));
  const startDate =
    typeof body.startDate === 'string' && body.startDate ? body.startDate : existing.startDate;
  const dueDate =
    body.dueDate === null
      ? undefined
      : typeof body.dueDate === 'string'
      ? body.dueDate.trim() || undefined
      : existing.dueDate;
  const category = body.category !== undefined ? sanitizeCategory(body.category) : existing.category;
  const paymentMethod =
    body.paymentMethod !== undefined
      ? sanitizePaymentMethod(body.paymentMethod)
      : existing.paymentMethod;
  const reminderDays =
    body.reminderDays !== undefined
      ? Math.max(0, Math.min(60, Math.round(Number(body.reminderDays) || 0)))
      : existing.reminderDays;
  const description =
    typeof body.description === 'string'
      ? body.description.trim().slice(0, 240)
      : existing.description;
  const allowNegativeBalance =
    body.allowNegativeBalance !== undefined
      ? Boolean(body.allowNegativeBalance)
      : existing.allowNegativeBalance;

  const check = validateLoanInput({
    counterparty,
    principalAmount,
    interestRate,
    interestAmount,
    startDate,
    dueDate,
  });
  if (!check.valid) {
    throw new LoanTransactionError(check.error ?? 'Invalid loan update.', 400);
  }

  const nextPayable = roundInr(principalAmount + (interestAmount ?? 0));
  if (!allowNegativeBalance && nextPayable < prevMetrics.totalPaid - 0.01) {
    throw new LoanTransactionError(
      `Total payable (${formatCurrency(nextPayable)}) cannot be less than already repaid amount (${formatCurrency(prevMetrics.totalPaid)}) unless negative balance is explicitly allowed.`,
      400
    );
  }

  const nowIso = new Date().toISOString();
  const updated: LoanRecord = {
    ...existing,
    counterparty,
    category,
    principalAmount,
    interestRate,
    interestAmount,
    startDate,
    dueDate,
    reminderDays,
    description,
    paymentMethod,
    allowNegativeBalance,
    updatedAt: nowIso,
  };
  updated.payments = recomputePaymentRunningBalances(updated);

  // Sync linked disbursement transaction if principal/date/counterparty changed
  if (updated.linkedTransactionId) {
    const tx = draft.workspace.transactions.find((t) => t.id === updated.linkedTransactionId);
    if (tx) {
      tx.amount = principalAmount;
      tx.date = startDate;
      tx.paymentMethod = paymentMethod;
      tx.title =
        updated.direction === 'borrowed'
          ? `Loan Borrowed — ${counterparty}`
          : `Money Lent — ${counterparty}`;
      tx.notes =
        description ||
        `${category} ${updated.direction === 'borrowed' ? 'borrowing' : 'lending'}`;
    }
  }

  const nextMetrics = computeLoanMetrics(updated);
  const delta = roundInr(nextMetrics.outstandingBalance - prevMetrics.outstandingBalance);

  updated.auditLog = [
    {
      id: makeServerId('aud'),
      loanId: updated.id,
      timestamp: nowIso,
      action: 'edited',
      summary: `Updated loan details for ${counterparty}`,
      deltaAmount: delta !== 0 ? delta : undefined,
      previousBalance: prevMetrics.outstandingBalance,
      newBalance: nextMetrics.outstandingBalance,
      reason:
        typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim().slice(0, 200)
          : delta !== 0
          ? `Remaining balance updated from ${formatCurrency(prevMetrics.outstandingBalance)} to ${formatCurrency(nextMetrics.outstandingBalance)}`
          : 'Metadata edited',
    },
    ...updated.auditLog,
  ];

  draft.workspace.loans[idx] = updated;
  return updated;
}

export function deleteLoanTx(
  draft: DatabaseState,
  loanId: string,
  removeLinkedTransactions = true
): void {
  const idx = draft.workspace.loans.findIndex((l) => l.id === loanId);
  if (idx === -1) {
    throw new LoanTransactionError('Loan record not found.', 404);
  }
  draft.workspace.loans.splice(idx, 1);

  if (removeLinkedTransactions) {
    draft.workspace.transactions = draft.workspace.transactions.filter(
      (tx) => tx.loanId !== loanId
    );
  }
}

export interface RecordLoanPaymentPayload {
  requestId?: string;
  amount: number;
  date: string;
  paymentMethod?: string;
  notes?: string;
  syncToFunds?: boolean;
  allowOverpayment?: boolean;
}

export function recordLoanPaymentTx(
  draft: DatabaseState,
  loanId: string,
  body: RecordLoanPaymentPayload
): { loan: LoanRecord; payment: LoanPayment } {
  ensureLoanCategoriesExist(draft);
  const idx = draft.workspace.loans.findIndex((l) => l.id === loanId);
  if (idx === -1) {
    throw new LoanTransactionError('Loan record not found.', 404);
  }

  const loan = draft.workspace.loans[idx];
  const amount = roundInr(Number(body.amount));
  const date = typeof body.date === 'string' && body.date ? body.date : getTodayIstIso();
  const paymentMethod = sanitizePaymentMethod(body.paymentMethod ?? loan.paymentMethod);
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';
  const syncToFunds = body.syncToFunds !== false;
  const allowOverpayment = Boolean(body.allowOverpayment);

  // Prevent duplicate submission with identical requestId
  const reqId = typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId.trim() : '';
  const eventKey = reqId ? `loan-pay:${loanId}:${reqId}` : '';
  if (eventKey) {
    const dupTx = draft.workspace.transactions.find((t) => t.loanEventId === eventKey);
    if (dupTx) {
      const existingPay = loan.payments.find((p) => p.linkedTransactionId === dupTx.id);
      if (existingPay) {
        return { loan, payment: existingPay };
      }
    }
  }

  const validation = validateLoanPaymentInput(loan, amount, date, allowOverpayment);
  if (!validation.valid) {
    throw new LoanTransactionError(validation.error ?? 'Invalid repayment.', 400);
  }

  const prevMetrics = computeLoanMetrics(loan);
  const nowIso = new Date().toISOString();
  const paymentId = makeServerId('lpay');
  let linkedTransactionId: string | undefined;

  if (syncToFunds) {
    const txId = makeServerId('tx');
    linkedTransactionId = txId;
    const isBorrowed = loan.direction === 'borrowed';
    const tx: Transaction = {
      id: txId,
      title: isBorrowed
        ? `Loan Repayment — ${loan.counterparty}`
        : `Repayment Received — ${loan.counterparty}`,
      amount,
      type: isBorrowed ? 'expense' : 'income',
      categoryId: isBorrowed ? 'cat-loan-out' : 'cat-loan-in',
      date,
      notes: notes || (isBorrowed ? 'Loan principal/due repayment' : 'Receivable repayment collected'),
      tags: ['loan', isBorrowed ? 'repayment' : 'received'],
      recurrence: 'none',
      paymentMethod,
      createdAt: nowIso,
      loanId: loan.id,
      loanEventId: eventKey || `loan-pay:${paymentId}`,
      loanFlow: isBorrowed ? 'repay_out' : 'receive_in',
    };
    draft.workspace.transactions.unshift(tx);
  }

  const newPayment: LoanPayment = {
    id: paymentId,
    loanId: loan.id,
    amount,
    date,
    paymentMethod,
    notes,
    balanceAfter: roundInr(prevMetrics.outstandingBalance - amount),
    linkedTransactionId,
    createdAt: nowIso,
  };

  if (allowOverpayment) {
    loan.allowNegativeBalance = true;
  }

  loan.payments = recomputePaymentRunningBalances({
    ...loan,
    payments: [newPayment, ...loan.payments],
  });
  loan.updatedAt = nowIso;

  const savedPayment = loan.payments.find((p) => p.id === paymentId) ?? newPayment;
  const nextMetrics = computeLoanMetrics(loan);

  const auditEntries: LoanAuditEntry[] = [
    {
      id: makeServerId('aud'),
      loanId: loan.id,
      timestamp: nowIso,
      action: 'payment_recorded',
      summary:
        loan.direction === 'borrowed'
          ? `Repaid ${formatCurrency(amount)} to ${loan.counterparty}`
          : `Received ${formatCurrency(amount)} from ${loan.counterparty}`,
      deltaAmount: -amount,
      previousBalance: prevMetrics.outstandingBalance,
      newBalance: nextMetrics.outstandingBalance,
      reason: notes || `${paymentMethod} payment`,
    },
  ];

  if (prevMetrics.status !== 'settled' && nextMetrics.status === 'settled') {
    auditEntries.unshift({
      id: makeServerId('aud'),
      loanId: loan.id,
      timestamp: nowIso,
      action: 'settled',
      summary: `Loan with ${loan.counterparty} fully settled`,
      previousBalance: prevMetrics.outstandingBalance,
      newBalance: 0,
    });
  }

  loan.auditLog = [...auditEntries, ...loan.auditLog];
  draft.workspace.loans[idx] = loan;

  return { loan, payment: savedPayment };
}

export function deleteLoanPaymentTx(
  draft: DatabaseState,
  loanId: string,
  paymentId: string
): LoanRecord {
  const idx = draft.workspace.loans.findIndex((l) => l.id === loanId);
  if (idx === -1) {
    throw new LoanTransactionError('Loan record not found.', 404);
  }

  const loan = draft.workspace.loans[idx];
  const payIdx = loan.payments.findIndex((p) => p.id === paymentId);
  if (payIdx === -1) {
    throw new LoanTransactionError('Payment record not found.', 404);
  }

  const prevMetrics = computeLoanMetrics(loan);
  const removed = loan.payments[payIdx];
  loan.payments.splice(payIdx, 1);

  if (removed.linkedTransactionId) {
    draft.workspace.transactions = draft.workspace.transactions.filter(
      (t) => t.id !== removed.linkedTransactionId
    );
  }

  loan.payments = recomputePaymentRunningBalances(loan);
  const nextMetrics = computeLoanMetrics(loan);
  const nowIso = new Date().toISOString();
  loan.updatedAt = nowIso;

  const entries: LoanAuditEntry[] = [
    {
      id: makeServerId('aud'),
      loanId: loan.id,
      timestamp: nowIso,
      action: 'payment_deleted',
      summary: `Reversed ${formatCurrency(removed.amount)} payment for ${loan.counterparty}`,
      deltaAmount: removed.amount,
      previousBalance: prevMetrics.outstandingBalance,
      newBalance: nextMetrics.outstandingBalance,
      reason: 'Payment removed and linked wallet entry reversed',
    },
  ];

  if (prevMetrics.status === 'settled' && nextMetrics.status !== 'settled') {
    entries.unshift({
      id: makeServerId('aud'),
      loanId: loan.id,
      timestamp: nowIso,
      action: 'reopened',
      summary: `Loan with ${loan.counterparty} reopened`,
      previousBalance: 0,
      newBalance: nextMetrics.outstandingBalance,
    });
  }

  loan.auditLog = [...entries, ...loan.auditLog];
  draft.workspace.loans[idx] = loan;
  return loan;
}

export interface AdjustLoanPayload {
  requestId?: string;
  mode: 'delta' | 'set_balance';
  amount: number; // delta (positive or negative) OR target remaining balance
  reason: string;
  date?: string;
  paymentMethod?: string;
  syncToFunds?: boolean;
  allowNegativeBalance?: boolean;
}

export function adjustLoanBalanceTx(
  draft: DatabaseState,
  loanId: string,
  body: AdjustLoanPayload
): LoanRecord {
  ensureLoanCategoriesExist(draft);
  const idx = draft.workspace.loans.findIndex((l) => l.id === loanId);
  if (idx === -1) {
    throw new LoanTransactionError('Loan record not found.', 404);
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (reason.length < 3) {
    throw new LoanTransactionError('Provide a short reason (at least 3 characters) for audit history.', 400);
  }

  const rawValue = roundInr(Number(body.amount));
  if (!Number.isFinite(rawValue)) {
    throw new LoanTransactionError('Enter a valid adjustment amount.', 400);
  }

  const loan = draft.workspace.loans[idx];
  const prevMetrics = computeLoanMetrics(loan);
  const delta =
    body.mode === 'set_balance'
      ? roundInr(rawValue - prevMetrics.outstandingBalance)
      : rawValue;

  if (Math.abs(delta) < 0.01) {
    throw new LoanTransactionError('Adjustment produces no change in balance.', 400);
  }

  const nextOutstanding = roundInr(prevMetrics.outstandingBalance + delta);
  const allowNeg = Boolean(body.allowNegativeBalance) || Boolean(loan.allowNegativeBalance);
  if (!allowNeg && nextOutstanding < 0) {
    throw new LoanTransactionError(
      'Adjustment would result in a negative balance. Enable "Allow negative balance" to override.',
      400
    );
  }

  const nextPrincipal = roundInr(loan.principalAmount + delta);
  if (!allowNeg && nextPrincipal < 0) {
    throw new LoanTransactionError(
      'Principal cannot be negative unless explicitly allowed.',
      400
    );
  }

  const reqId = typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId.trim() : '';
  const eventKey = reqId ? `loan-adj:${loanId}:${reqId}` : '';
  if (eventKey && draft.workspace.transactions.some((t) => t.loanEventId === eventKey)) {
    return loan;
  }

  const nowIso = new Date().toISOString();
  const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
    ? body.date
    : getTodayIstIso();
  const paymentMethod = sanitizePaymentMethod(body.paymentMethod ?? loan.paymentMethod);

  loan.principalAmount = nextPrincipal;
  if (allowNeg) loan.allowNegativeBalance = true;
  loan.payments = recomputePaymentRunningBalances(loan);
  loan.updatedAt = nowIso;

  if (body.syncToFunds) {
    // Borrowed +delta => more money received into wallet (income)
    // Borrowed -delta => reduction in debt synced as outflow (expense)
    // Lent +delta => more money lent out of wallet (expense)
    // Lent -delta => receivable reduced/returned to wallet (income)
    const isInflow =
      (loan.direction === 'borrowed' && delta > 0) ||
      (loan.direction === 'lent' && delta < 0);
    const tx: Transaction = {
      id: makeServerId('tx'),
      title: `Loan Balance Adjustment — ${loan.counterparty}`,
      amount: Math.abs(delta),
      type: isInflow ? 'income' : 'expense',
      categoryId: isInflow ? 'cat-loan-in' : 'cat-loan-out',
      date,
      notes: reason,
      tags: ['loan', 'adjustment'],
      recurrence: 'none',
      paymentMethod,
      createdAt: nowIso,
      loanId: loan.id,
      loanEventId: eventKey || `loan-adj:${loan.id}:${Date.now()}`,
      loanFlow: 'adjustment',
    };
    draft.workspace.transactions.unshift(tx);
  }

  const nextMetrics = computeLoanMetrics(loan);
  loan.auditLog = [
    {
      id: makeServerId('aud'),
      loanId: loan.id,
      timestamp: nowIso,
      action: 'manual_adjustment',
      summary: `Manual adjustment (${delta > 0 ? '+' : '-'}${formatCurrency(Math.abs(delta))}) for ${loan.counterparty}`,
      deltaAmount: delta,
      previousBalance: prevMetrics.outstandingBalance,
      newBalance: nextMetrics.outstandingBalance,
      reason,
    },
    ...loan.auditLog,
  ];

  draft.workspace.loans[idx] = loan;
  return loan;
}

export interface ManualFundsCorrectionPayload {
  requestId?: string;
  direction: 'increase' | 'decrease';
  amount: number;
  date?: string;
  paymentMethod?: string;
  reason: string;
}

export function manualFundsCorrectionTx(
  draft: DatabaseState,
  body: ManualFundsCorrectionPayload
): Transaction {
  ensureLoanCategoriesExist(draft);
  const amount = roundInr(Number(body.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new LoanTransactionError('Enter a correction amount greater than ₹0.', 400);
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (reason.length < 3) {
    throw new LoanTransactionError('Enter a brief reason for the manual balance correction.', 400);
  }

  const reqId = typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId.trim() : '';
  const eventKey = reqId ? `funds-corr:${reqId}` : '';
  if (eventKey) {
    const existing = draft.workspace.transactions.find((t) => t.loanEventId === eventKey);
    if (existing) return existing;
  }

  const isIncrease = body.direction !== 'decrease';
  const date =
    typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : getTodayIstIso();
  const paymentMethod = sanitizePaymentMethod(body.paymentMethod);
  const nowIso = new Date().toISOString();

  const tx: Transaction = {
    id: makeServerId('tx'),
    title: isIncrease
      ? 'Manual Funds Correction (Credit)'
      : 'Manual Funds Correction (Debit)',
    amount,
    type: isIncrease ? 'income' : 'expense',
    categoryId: isIncrease ? 'cat-loan-in' : 'cat-loan-out',
    date,
    notes: reason,
    tags: ['adjustment', 'funds-correction'],
    recurrence: 'none',
    paymentMethod,
    createdAt: nowIso,
    loanEventId: eventKey || `funds-corr:${Date.now()}`,
    loanFlow: 'adjustment',
  };

  draft.workspace.transactions.unshift(tx);
  return tx;
}
