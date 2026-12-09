import type {
  LoanAuditEntry,
  LoanCategory,
  LoanDirection,
  LoanFlowType,
  LoanPayment,
  LoanRecord,
  LoanStatus,
} from '../types/finance';
import { daysBetween, getTodayIstIso } from './finance.ts';

export function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface LoanDerivedMetrics {
  totalPayable: number;
  totalPaid: number;
  outstandingBalance: number;
  progressPct: number;
  status: LoanStatus;
  daysUntilDue: number | null;
  isDueSoon: boolean;
  isOverdue: boolean;
}

export interface UpcomingLoanDue {
  loanId: string;
  counterparty: string;
  direction: LoanDirection;
  category: LoanCategory;
  dueDate: string;
  daysUntilDue: number;
  outstandingBalance: number;
  isOverdue: boolean;
  isDueSoon: boolean;
}

export interface LoanDashboardSummary {
  totalBorrowed: number;
  totalRepaid: number;
  totalOutstandingDebt: number;
  totalLent: number;
  totalReceivedBack: number;
  totalReceivablesPending: number;
  netLoanPosition: number;
  activeDebtCount: number;
  activeReceivableCount: number;
  overdueCount: number;
  settledCount: number;
  upcomingDue: UpcomingLoanDue[];
}

export interface LoanTimelineItem {
  id: string;
  loanId: string;
  counterparty: string;
  direction: LoanDirection;
  category: LoanCategory;
  date: string;
  timestamp: string;
  kind: 'payment' | 'audit';
  title: string;
  detail: string;
  amount?: number;
  balanceAfter?: number;
  paymentMethod?: string;
}

export function computeLoanMetrics(
  loan: LoanRecord,
  todayIso: string = getTodayIstIso()
): LoanDerivedMetrics {
  const totalPayable = roundInr(loan.principalAmount + (loan.interestAmount ?? 0));
  const totalPaid = roundInr(loan.payments.reduce((sum, p) => sum + p.amount, 0));
  const rawOutstanding = roundInr(totalPayable - totalPaid);
  const outstandingBalance =
    Math.abs(rawOutstanding) < 0.01 ? 0 : rawOutstanding;

  const isSettled = outstandingBalance <= 0 && !loan.allowNegativeBalance
    ? true
    : outstandingBalance === 0;

  let daysUntilDue: number | null = null;
  if (loan.dueDate) {
    daysUntilDue = daysBetween(todayIso, loan.dueDate);
  }

  const isOverdue = !isSettled && daysUntilDue !== null && daysUntilDue < 0;
  const isDueSoon =
    !isSettled && daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= loan.reminderDays;

  const status: LoanStatus = isSettled
    ? 'settled'
    : isOverdue
    ? 'overdue'
    : 'active';

  const progressPct =
    totalPayable > 0
      ? Math.min(100, Math.max(0, Math.round((totalPaid / totalPayable) * 100)))
      : isSettled
      ? 100
      : 0;

  return {
    totalPayable,
    totalPaid,
    outstandingBalance,
    progressPct,
    status,
    daysUntilDue,
    isDueSoon,
    isOverdue,
  };
}

export function recomputePaymentRunningBalances(loan: LoanRecord): LoanPayment[] {
  const totalPayable = roundInr(loan.principalAmount + (loan.interestAmount ?? 0));
  const chronological = [...loan.payments].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)
  );
  let running = totalPayable;
  const updated = chronological.map((payment) => {
    running = roundInr(running - payment.amount);
    if (Math.abs(running) < 0.01) running = 0;
    return { ...payment, balanceAfter: running };
  });
  return updated.reverse();
}

export function computeLoanDashboardSummary(
  loans: LoanRecord[],
  todayIso: string = getTodayIstIso()
): LoanDashboardSummary {
  let totalBorrowed = 0;
  let totalRepaid = 0;
  let totalOutstandingDebt = 0;
  let totalLent = 0;
  let totalReceivedBack = 0;
  let totalReceivablesPending = 0;
  let activeDebtCount = 0;
  let activeReceivableCount = 0;
  let overdueCount = 0;
  let settledCount = 0;
  const upcomingDue: UpcomingLoanDue[] = [];

  for (const loan of loans) {
    const m = computeLoanMetrics(loan, todayIso);
    if (loan.direction === 'borrowed') {
      totalBorrowed += m.totalPayable;
      totalRepaid += m.totalPaid;
      totalOutstandingDebt += Math.max(0, m.outstandingBalance);
      if (m.status !== 'settled') activeDebtCount += 1;
    } else {
      totalLent += m.totalPayable;
      totalReceivedBack += m.totalPaid;
      totalReceivablesPending += Math.max(0, m.outstandingBalance);
      if (m.status !== 'settled') activeReceivableCount += 1;
    }

    if (m.status === 'settled') settledCount += 1;
    if (m.isOverdue) overdueCount += 1;

    if (m.status !== 'settled' && loan.dueDate && m.daysUntilDue !== null) {
      upcomingDue.push({
        loanId: loan.id,
        counterparty: loan.counterparty,
        direction: loan.direction,
        category: loan.category,
        dueDate: loan.dueDate,
        daysUntilDue: m.daysUntilDue,
        outstandingBalance: m.outstandingBalance,
        isOverdue: m.isOverdue,
        isDueSoon: m.isDueSoon,
      });
    }
  }

  upcomingDue.sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  return {
    totalBorrowed: roundInr(totalBorrowed),
    totalRepaid: roundInr(totalRepaid),
    totalOutstandingDebt: roundInr(totalOutstandingDebt),
    totalLent: roundInr(totalLent),
    totalReceivedBack: roundInr(totalReceivedBack),
    totalReceivablesPending: roundInr(totalReceivablesPending),
    netLoanPosition: roundInr(totalReceivablesPending - totalOutstandingDebt),
    activeDebtCount,
    activeReceivableCount,
    overdueCount,
    settledCount,
    upcomingDue,
  };
}

export function buildLoanTimeline(loans: LoanRecord[]): LoanTimelineItem[] {
  const items: LoanTimelineItem[] = [];

  for (const loan of loans) {
    for (const payment of loan.payments) {
      items.push({
        id: `tl-pay-${payment.id}`,
        loanId: loan.id,
        counterparty: loan.counterparty,
        direction: loan.direction,
        category: loan.category,
        date: payment.date,
        timestamp: payment.createdAt,
        kind: 'payment',
        title:
          loan.direction === 'borrowed'
            ? `Repaid ${loan.counterparty}`
            : `Received from ${loan.counterparty}`,
        detail: payment.notes || `${payment.paymentMethod} settlement`,
        amount: payment.amount,
        balanceAfter: payment.balanceAfter,
        paymentMethod: payment.paymentMethod,
      });
    }

    for (const audit of loan.auditLog) {
      // Avoid duplicating payment_recorded in the combined timeline since the payment entry itself is shown
      if (audit.action === 'payment_recorded') continue;
      items.push({
        id: `tl-aud-${audit.id}`,
        loanId: loan.id,
        counterparty: loan.counterparty,
        direction: loan.direction,
        category: loan.category,
        date: audit.timestamp.slice(0, 10),
        timestamp: audit.timestamp,
        kind: 'audit',
        title: audit.summary,
        detail: audit.reason ?? '',
        amount: audit.deltaAmount,
        balanceAfter: audit.newBalance,
      });
    }
  }

  return items.sort(
    (a, b) => b.timestamp.localeCompare(a.timestamp) || b.date.localeCompare(a.date)
  );
}

export function getLoanFlowLabel(flow: LoanFlowType): string {
  switch (flow) {
    case 'borrow_in':
      return 'Loan Borrowed (Funds In)';
    case 'repay_out':
      return 'Loan Repayment (Funds Out)';
    case 'lend_out':
      return 'Money Lent (Funds Out)';
    case 'receive_in':
      return 'Repayment Received (Funds In)';
    case 'adjustment':
      return 'Balance Adjustment';
  }
}

export function validateLoanInput(input: {
  counterparty: string;
  principalAmount: number;
  interestRate?: number;
  interestAmount?: number;
  startDate: string;
  dueDate?: string;
}): { valid: boolean; error?: string } {
  if (!input.counterparty || input.counterparty.trim().length < 2) {
    return { valid: false, error: 'Enter lender or borrower name (at least 2 characters).' };
  }
  if (input.counterparty.trim().length > 80) {
    return { valid: false, error: 'Name must be 80 characters or fewer.' };
  }
  if (!Number.isFinite(input.principalAmount) || input.principalAmount <= 0) {
    return { valid: false, error: 'Enter a principal amount greater than ₹0.' };
  }
  if (input.principalAmount > 1_000_000_000) {
    return { valid: false, error: 'Principal amount exceeds supported limit.' };
  }
  if (
    input.interestRate !== undefined &&
    (!Number.isFinite(input.interestRate) || input.interestRate < 0 || input.interestRate > 100)
  ) {
    return { valid: false, error: 'Interest rate must be between 0% and 100%.' };
  }
  if (
    input.interestAmount !== undefined &&
    (!Number.isFinite(input.interestAmount) || input.interestAmount < 0)
  ) {
    return { valid: false, error: 'Interest amount cannot be negative.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) {
    return { valid: false, error: 'Select a valid loan date.' };
  }
  if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
    return { valid: false, error: 'Select a valid due date.' };
  }
  return { valid: true };
}

export function validateLoanPaymentInput(
  loan: LoanRecord,
  amount: number,
  date: string,
  allowOverpayment = false
): { valid: boolean; error?: string } {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'Enter a payment amount greater than ₹0.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { valid: false, error: 'Select a valid payment date.' };
  }
  const metrics = computeLoanMetrics(loan);
  if (!allowOverpayment && !loan.allowNegativeBalance && amount > metrics.outstandingBalance + 0.01) {
    return {
      valid: false,
      error: `Payment exceeds remaining balance (₹${metrics.outstandingBalance.toLocaleString('en-IN')}). Enable "Allow negative/overpayment" to override.`,
    };
  }
  return { valid: true };
}

export function formatAuditActionLabel(action: LoanAuditEntry['action']): string {
  switch (action) {
    case 'created':
      return 'Created';
    case 'edited':
      return 'Edited';
    case 'payment_recorded':
      return 'Payment';
    case 'payment_deleted':
      return 'Payment Reversed';
    case 'manual_adjustment':
      return 'Manual Adjustment';
    case 'settled':
      return 'Settled';
    case 'reopened':
      return 'Reopened';
  }
}
