import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDueDate,
  autoCategorizeTransaction,
  computeDashboardMetrics,
  evaluateBudgets,
  formatCurrency,
  formatIndianDate,
  formatIndianNumber,
  generateFinancialInsights,
  getIndianFinancialYear,
  transactionsToCsv,
  validateTransactionInput,
} from './finance';
import { DEFAULT_CATEGORIES, createEmptyWorkspace } from '../data/seedData';
import { computeLoanDashboardSummary } from './loans';
import type { Budget, Transaction } from '../types/finance';

test('formatCurrency uses INR and Indian numbering system (lakhs & crores)', () => {
  assert.equal(formatIndianNumber(100000, 0), '1,00,000');
  assert.equal(formatIndianNumber(1234567.5, 2), '12,34,567.50');
  assert.equal(formatCurrency(100000), '₹1,00,000.00');
  assert.equal(formatCurrency(145000, 'INR', false, true), '₹1.5L');
  assert.equal(formatCurrency(15000000, 'INR', false, true), '₹1.5Cr');
  assert.equal(formatCurrency(100000, 'INR', true), '₹••••');
});

test('formatIndianDate outputs DD/MM/YYYY and getIndianFinancialYear uses April-March', () => {
  assert.equal(formatIndianDate('2026-12-09'), '09/12/2026');
  assert.equal(formatIndianDate('2026-04-01'), '01/04/2026');

  const decFy = getIndianFinancialYear('2026-12-09');
  assert.equal(decFy.label, 'FY 2026–27');
  assert.equal(decFy.startIso, '2026-04-01');
  assert.equal(decFy.endIso, '2027-03-31');

  const febFy = getIndianFinancialYear('2027-02-15');
  assert.equal(febFy.label, 'FY 2026–27');
  assert.equal(febFy.startIso, '2026-04-01');
  assert.equal(febFy.endIso, '2027-03-31');
});

test('autoCategorizeTransaction identifies Indian merchant keywords accurately', () => {
  const swiggy = autoCategorizeTransaction('Swiggy Instamart Groceries', DEFAULT_CATEGORIES);
  assert.equal(swiggy?.categoryId, 'cat-food');
  assert.equal(swiggy?.type, 'expense');

  const jio = autoCategorizeTransaction('JioFiber Broadband Recharge', DEFAULT_CATEGORIES);
  assert.equal(jio?.categoryId, 'cat-mobile');

  const salary = autoCategorizeTransaction('Monthly Salary Credited', DEFAULT_CATEGORIES);
  assert.equal(salary?.categoryId, 'cat-salary');
  assert.equal(salary?.type, 'income');

  const netflix = autoCategorizeTransaction('Netflix Premium Plan', DEFAULT_CATEGORIES);
  assert.equal(netflix?.categoryId, 'cat-movies');
});

test('validateTransactionInput rejects empty or invalid values', () => {
  const invalid = validateTransactionInput({
    title: ' ',
    amount: '-50',
    date: 'invalid',
    categoryId: '',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.amount);
  assert.ok(invalid.errors.date);
  assert.ok(invalid.errors.categoryId);

  const valid = validateTransactionInput({
    title: 'Third Wave Coffee',
    amount: '380',
    date: '2026-12-09',
    categoryId: 'cat-food',
  });
  assert.equal(valid.valid, true);
});

test('computeDashboardMetrics supports Indian Financial Year (April-March) filter', () => {
  const ref = new Date(2026, 11, 9); // 09/12/2026 -> FY 2026-27
  const txs: Transaction[] = [
    {
      id: '1',
      title: 'March Salary (Prior FY 2025-26)',
      amount: 100000,
      type: 'income',
      categoryId: 'cat-salary',
      date: '2026-03-31',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-03-31T00:00:00Z',
    },
    {
      id: '2',
      title: 'April Salary (FY 2026-27)',
      amount: 120000,
      type: 'income',
      categoryId: 'cat-salary',
      date: '2026-04-01',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-04-01T00:00:00Z',
    },
    {
      id: '3',
      title: 'House Rent',
      amount: 32000,
      type: 'expense',
      categoryId: 'cat-rent',
      date: '2026-12-01',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'UPI',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  const fy = computeDashboardMetrics(txs, 'fy', ref);
  assert.equal(fy.fyLabel, 'FY 2026–27');
  assert.equal(fy.periodIncome, 120000);
  assert.equal(fy.periodExpenses, 32000);
  assert.equal(fy.incomeDeltaPct, 20);
  assert.equal(fy.totalBalance, 188000);
});

test('evaluateBudgets flags ok, warning, and exceeded thresholds', () => {
  const budgets: Budget[] = [
    { id: 'b1', categoryId: 'cat-food', monthlyLimit: 15000, alertThreshold: 80 },
    { id: 'b2', categoryId: 'cat-groceries', monthlyLimit: 8000, alertThreshold: 80 },
    { id: 'b3', categoryId: 'cat-fuel', monthlyLimit: 5000, alertThreshold: 80 },
  ];
  const txs: Transaction[] = [
    {
      id: 't1',
      title: 'Zomato Dining',
      amount: 12500,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-12-03',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'UPI',
      createdAt: '2026-12-03T00:00:00Z',
    },
    {
      id: 't2',
      title: 'Myntra Apparel',
      amount: 9200,
      type: 'expense',
      categoryId: 'cat-groceries',
      date: '2026-12-04',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'Credit Card',
      createdAt: '2026-12-04T00:00:00Z',
    },
    {
      id: 't3',
      title: 'Metro Card',
      amount: 1500,
      type: 'expense',
      categoryId: 'cat-fuel',
      date: '2026-12-05',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'UPI',
      createdAt: '2026-12-05T00:00:00Z',
    },
  ];

  const evals = evaluateBudgets(budgets, txs, DEFAULT_CATEGORIES, '2026-12');
  assert.equal(evals[0].status, 'exceeded');
  assert.equal(evals[1].status, 'warning');
  assert.equal(evals[2].status, 'ok');
});

test('advanceDueDate handles month end clamping cleanly', () => {
  assert.equal(advanceDueDate('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(advanceDueDate('2026-12-09', 'yearly'), '2027-12-09');
});

test('transactionsToCsv outputs DD/MM/YYYY dates and escapes commas/quotes', () => {
  const csv = transactionsToCsv(
    [
      {
        id: 't1',
        title: 'Third Wave, "Indiranagar"',
        amount: 420,
        type: 'expense',
        categoryId: 'cat-food',
        date: '2026-12-09',
        notes: 'Filter coffee, croissant',
        tags: ['coffee'],
        recurrence: 'none',
        paymentMethod: 'UPI',
        createdAt: '2026-12-09T00:00:00Z',
      },
    ],
    DEFAULT_CATEGORIES
  );
  assert.ok(csv.includes('09/12/2026'));
  assert.ok(csv.includes('"Third Wave, ""Indiranagar"""'));
  assert.ok(csv.includes('UPI'));
});

test('createEmptyWorkspace starts completely clean at ₹0 with zero records', () => {
  const ref = new Date(2026, 11, 9);
  const empty = createEmptyWorkspace('Personal Ledger', '');

  assert.equal(empty.profile.monthlyIncomeTarget, 0);
  assert.equal(empty.settings.currency, 'INR');
  assert.equal(empty.transactions.length, 0);
  assert.equal(empty.budgets.length, 0);
  assert.equal(empty.subscriptions.length, 0);
  assert.equal(empty.goals.length, 0);
  assert.equal(empty.journal.length, 0);
  assert.equal(empty.loans.length, 0);

  const metrics = computeDashboardMetrics(empty.transactions, 'monthly', ref);
  assert.equal(metrics.totalBalance, 0);
  assert.equal(metrics.periodIncome, 0);
  assert.equal(metrics.periodExpenses, 0);
  assert.equal(metrics.periodSavings, 0);
  assert.equal(metrics.savingsRate, 0);

  const loanSummary = computeLoanDashboardSummary(empty.loans, '2026-12-09');
  assert.equal(loanSummary.totalBorrowed, 0);
  assert.equal(loanSummary.totalOutstandingDebt, 0);
  assert.equal(loanSummary.totalLent, 0);
  assert.equal(loanSummary.totalReceivablesPending, 0);

  assert.equal(generateFinancialInsights(empty, ref).length, 0);
});

test('generateFinancialInsights returns actionable INR insights from user-entered records', () => {
  const ref = new Date(2026, 11, 9);
  const ws = createEmptyWorkspace('Personal Ledger', '');
  ws.transactions = [
    {
      id: 'tx-1',
      title: 'Monthly Salary',
      amount: 100000,
      type: 'income',
      categoryId: 'cat-salary',
      date: '2026-12-01',
      notes: '',
      tags: ['salary'],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-12-01T09:00:00Z',
    },
    {
      id: 'tx-2',
      title: 'Groceries & Dining',
      amount: 18000,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-12-05',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'UPI',
      createdAt: '2026-12-05T10:00:00Z',
    },
  ];
  ws.budgets = [{ id: 'b-1', categoryId: 'cat-food', monthlyLimit: 15000, alertThreshold: 80 }];

  const insights = generateFinancialInsights(ws, ref);
  assert.ok(insights.length >= 2);
  assert.ok(insights.some((i) => i.detail.includes('₹') || i.title.includes('₹')));
});
