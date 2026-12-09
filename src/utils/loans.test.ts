import test from 'node:test';
import assert from 'node:assert/strict';
import type { LoanRecord, Transaction } from '../types/finance';
import {
  buildLoanTimeline,
  computeLoanDashboardSummary,
  computeLoanMetrics,
  recomputePaymentRunningBalances,
  validateLoanPaymentInput,
} from './loans';
import { computeDashboardMetrics } from './finance';

function makeLoan(overrides: Partial<LoanRecord> = {}): LoanRecord {
  return {
    id: 'loan-1',
    direction: 'borrowed',
    counterparty: 'Vikram Nair',
    category: 'Friend',
    principalAmount: 50000,
    interestRate: 0,
    interestAmount: 0,
    startDate: '2026-11-01',
    dueDate: '2026-12-20',
    reminderDays: 5,
    description: 'Short-term apartment deposit support',
    paymentMethod: 'UPI',
    syncToFunds: true,
    payments: [],
    auditLog: [
      {
        id: 'aud-1',
        loanId: 'loan-1',
        timestamp: '2026-11-01T10:00:00+05:30',
        action: 'created',
        summary: 'Borrowed ₹50,000.00 from Vikram Nair',
        newBalance: 50000,
      },
    ],
    createdAt: '2026-11-01T10:00:00+05:30',
    updatedAt: '2026-11-01T10:00:00+05:30',
    ...overrides,
  };
}

test('computeLoanMetrics handles partial, full, overdue, and settled balances accurately', () => {
  const partialLoan = makeLoan({
    payments: [
      {
        id: 'pay-1',
        loanId: 'loan-1',
        amount: 15000,
        date: '2026-11-15',
        paymentMethod: 'UPI',
        notes: 'First installment',
        balanceAfter: 35000,
        createdAt: '2026-11-15T11:00:00+05:30',
      },
    ],
  });

  const m1 = computeLoanMetrics(partialLoan, '2026-12-09');
  assert.equal(m1.totalPayable, 50000);
  assert.equal(m1.totalPaid, 15000);
  assert.equal(m1.outstandingBalance, 35000);
  assert.equal(m1.progressPct, 30);
  assert.equal(m1.status, 'active');

  const overdueMetrics = computeLoanMetrics(partialLoan, '2026-12-25');
  assert.equal(overdueMetrics.status, 'overdue');
  assert.equal(overdueMetrics.isOverdue, true);

  const settledLoan = makeLoan({
    payments: [
      ...partialLoan.payments,
      {
        id: 'pay-2',
        loanId: 'loan-1',
        amount: 35000,
        date: '2026-12-08',
        paymentMethod: 'Bank Transfer',
        notes: 'Final settlement',
        balanceAfter: 0,
        createdAt: '2026-12-08T12:00:00+05:30',
      },
    ],
  });
  const m2 = computeLoanMetrics(settledLoan, '2026-12-09');
  assert.equal(m2.outstandingBalance, 0);
  assert.equal(m2.status, 'settled');
  assert.equal(m2.progressPct, 100);
});

test('validateLoanPaymentInput prevents overpayment unless explicitly allowed', () => {
  const loan = makeLoan({ principalAmount: 20000 });
  const blocked = validateLoanPaymentInput(loan, 25000, '2026-12-09', false);
  assert.equal(blocked.valid, false);

  const allowed = validateLoanPaymentInput(loan, 25000, '2026-12-09', true);
  assert.equal(allowed.valid, true);
});

test('computeLoanDashboardSummary aggregates debt and receivables independently', () => {
  const debt = makeLoan({
    id: 'loan-debt',
    direction: 'borrowed',
    principalAmount: 100000,
    interestAmount: 5000,
    dueDate: '2026-12-12',
    payments: [
      {
        id: 'p1',
        loanId: 'loan-debt',
        amount: 40000,
        date: '2026-11-20',
        paymentMethod: 'Bank Transfer',
        notes: '',
        balanceAfter: 65000,
        createdAt: '2026-11-20T10:00:00+05:30',
      },
    ],
  });

  const receivable = makeLoan({
    id: 'loan-rec',
    direction: 'lent',
    counterparty: 'Rohan Mehta',
    principalAmount: 30000,
    dueDate: '2026-12-05', // overdue
    payments: [
      {
        id: 'p2',
        loanId: 'loan-rec',
        amount: 10000,
        date: '2026-11-25',
        paymentMethod: 'UPI',
        notes: '',
        balanceAfter: 20000,
        createdAt: '2026-11-25T10:00:00+05:30',
      },
    ],
  });

  const summary = computeLoanDashboardSummary([debt, receivable], '2026-12-09');
  assert.equal(summary.totalBorrowed, 105000);
  assert.equal(summary.totalRepaid, 40000);
  assert.equal(summary.totalOutstandingDebt, 65000);
  assert.equal(summary.totalLent, 30000);
  assert.equal(summary.totalReceivedBack, 10000);
  assert.equal(summary.totalReceivablesPending, 20000);
  assert.equal(summary.netLoanPosition, -45000);
  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.upcomingDue.length, 2);
  assert.equal(summary.upcomingDue[0].loanId, 'loan-rec');
});

test('recomputePaymentRunningBalances recalculates balances in chronological order', () => {
  const loan = makeLoan({
    principalAmount: 30000,
    payments: [
      {
        id: 'p2',
        loanId: 'loan-1',
        amount: 5000,
        date: '2026-12-05',
        paymentMethod: 'UPI',
        notes: 'Second',
        balanceAfter: 999,
        createdAt: '2026-12-05T10:00:00+05:30',
      },
      {
        id: 'p1',
        loanId: 'loan-1',
        amount: 10000,
        date: '2026-11-20',
        paymentMethod: 'UPI',
        notes: 'First',
        balanceAfter: 999,
        createdAt: '2026-11-20T10:00:00+05:30',
      },
    ],
  });
  const recalculated = recomputePaymentRunningBalances(loan);
  assert.equal(recalculated[0].id, 'p2');
  assert.equal(recalculated[0].balanceAfter, 15000);
  assert.equal(recalculated[1].id, 'p1');
  assert.equal(recalculated[1].balanceAfter, 20000);
});

test('loan cashflows update Available Funds without double-counting operating income or expenses', () => {
  const txs: Transaction[] = [
    {
      id: 'tx-sal',
      title: 'Monthly Salary',
      amount: 100000,
      type: 'income',
      categoryId: 'cat-salary',
      date: '2026-12-01',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-12-01T09:00:00+05:30',
    },
    {
      id: 'tx-rent',
      title: 'Rent',
      amount: 30000,
      type: 'expense',
      categoryId: 'cat-rent',
      date: '2026-12-02',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'UPI',
      createdAt: '2026-12-02T09:00:00+05:30',
    },
    {
      id: 'tx-borrow',
      title: 'Loan Borrowed — Vikram',
      amount: 50000,
      type: 'income',
      categoryId: 'cat-loan-flow',
      date: '2026-12-03',
      notes: '',
      tags: ['loan'],
      recurrence: 'none',
      paymentMethod: 'UPI',
      loanId: 'loan-1',
      loanFlow: 'borrow_in',
      createdAt: '2026-12-03T10:00:00+05:30',
    },
    {
      id: 'tx-repay',
      title: 'Loan Repayment — Vikram',
      amount: 20000,
      type: 'expense',
      categoryId: 'cat-loan-flow',
      date: '2026-12-06',
      notes: '',
      tags: ['loan'],
      recurrence: 'none',
      paymentMethod: 'UPI',
      loanId: 'loan-1',
      loanFlow: 'repay_out',
      createdAt: '2026-12-06T10:00:00+05:30',
    },
    {
      id: 'tx-lend',
      title: 'Money Lent — Rohan',
      amount: 15000,
      type: 'expense',
      categoryId: 'cat-loan-flow',
      date: '2026-12-07',
      notes: '',
      tags: ['loan'],
      recurrence: 'none',
      paymentMethod: 'UPI',
      loanId: 'loan-2',
      loanFlow: 'lend_out',
      createdAt: '2026-12-07T10:00:00+05:30',
    },
    {
      id: 'tx-receive',
      title: 'Repayment Received — Rohan',
      amount: 5000,
      type: 'income',
      categoryId: 'cat-loan-flow',
      date: '2026-12-08',
      notes: '',
      tags: ['loan'],
      recurrence: 'none',
      paymentMethod: 'UPI',
      loanId: 'loan-2',
      loanFlow: 'receive_in',
      createdAt: '2026-12-08T10:00:00+05:30',
    },
  ];

  const metrics = computeDashboardMetrics(txs, 'monthly', new Date(2026, 11, 9));
  // Available funds = 100,000 - 30,000 + 50,000 - 20,000 - 15,000 + 5,000 = 90,000
  assert.equal(metrics.totalBalance, 90000);
  // Operating income/expenses exclude loan flows so no double-counting occurs
  assert.equal(metrics.periodIncome, 100000);
  assert.equal(metrics.periodExpenses, 30000);
  assert.equal(metrics.periodSavings, 70000);
});

test('buildLoanTimeline merges payments and audit trail chronologically', () => {
  const loan = makeLoan({
    payments: [
      {
        id: 'p1',
        loanId: 'loan-1',
        amount: 10000,
        date: '2026-11-15',
        paymentMethod: 'UPI',
        notes: 'Part payment',
        balanceAfter: 40000,
        createdAt: '2026-11-15T12:00:00+05:30',
      },
    ],
  });
  const timeline = buildLoanTimeline([loan]);
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].kind, 'payment');
  assert.equal(timeline[1].kind, 'audit');
});
