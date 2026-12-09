import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDueDate,
  autoCategorizeTransaction,
  computeDashboardMetrics,
  evaluateBudgets,
  generateFinancialInsights,
  transactionsToCsv,
  validateTransactionInput,
} from './finance';
import { DEFAULT_CATEGORIES, createSeedWorkspace } from '../data/seedData';
import type { Budget, Transaction } from '../types/finance';

test('autoCategorizeTransaction identifies merchant keywords accurately', () => {
  const grocery = autoCategorizeTransaction('Whole Foods Market', DEFAULT_CATEGORIES);
  assert.equal(grocery?.categoryId, 'cat-food');
  assert.equal(grocery?.type, 'expense');

  const salary = autoCategorizeTransaction('Monthly Payroll Direct Deposit', DEFAULT_CATEGORIES);
  assert.equal(salary?.categoryId, 'cat-salary');
  assert.equal(salary?.type, 'income');

  const sub = autoCategorizeTransaction('Netflix Premium Plan', DEFAULT_CATEGORIES);
  assert.equal(sub?.categoryId, 'cat-subscriptions');
  assert.equal(sub?.type, 'expense');

  const none = autoCategorizeTransaction('X', DEFAULT_CATEGORIES);
  assert.equal(none, null);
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
    title: 'Blue Bottle Coffee',
    amount: '6.75',
    date: '2026-12-08',
    categoryId: 'cat-food',
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.errors, {});
});

test('computeDashboardMetrics calculates balances and timeframe filters accurately', () => {
  const ref = new Date(2026, 11, 8); // Dec 8, 2026
  const txs: Transaction[] = [
    {
      id: '1',
      title: 'Salary',
      amount: 5000,
      type: 'income',
      categoryId: 'cat-salary',
      date: '2026-12-01',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: '2',
      title: 'Rent',
      amount: 2000,
      type: 'expense',
      categoryId: 'cat-housing',
      date: '2026-12-02',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-12-02T00:00:00Z',
    },
    {
      id: '3',
      title: 'Coffee',
      amount: 10,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-12-08',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'Credit Card',
      createdAt: '2026-12-08T00:00:00Z',
    },
    {
      id: '4',
      title: 'Prior Month Salary',
      amount: 4000,
      type: 'income',
      categoryId: 'cat-salary',
      date: '2026-11-01',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-11-01T00:00:00Z',
    },
  ];

  const monthly = computeDashboardMetrics(txs, 'monthly', ref);
  assert.equal(monthly.totalBalance, 6990);
  assert.equal(monthly.periodIncome, 5000);
  assert.equal(monthly.periodExpenses, 2010);
  assert.equal(monthly.periodSavings, 2990);
  assert.equal(monthly.savingsRate, 60);
  assert.equal(monthly.incomeDeltaPct, 25);

  const daily = computeDashboardMetrics(txs, 'daily', ref);
  assert.equal(daily.periodExpenses, 10);
  assert.equal(daily.periodIncome, 0);
});

test('evaluateBudgets flags ok, warning, and exceeded thresholds', () => {
  const budgets: Budget[] = [
    { id: 'b1', categoryId: 'cat-food', monthlyLimit: 500, alertThreshold: 80 },
    { id: 'b2', categoryId: 'cat-shopping', monthlyLimit: 200, alertThreshold: 80 },
    { id: 'b3', categoryId: 'cat-transport', monthlyLimit: 300, alertThreshold: 80 },
  ];
  const txs: Transaction[] = [
    {
      id: 't1',
      title: 'Groceries',
      amount: 420,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-12-03',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'Card',
      createdAt: '2026-12-03T00:00:00Z',
    },
    {
      id: 't2',
      title: 'Jacket',
      amount: 240,
      type: 'expense',
      categoryId: 'cat-shopping',
      date: '2026-12-04',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'Card',
      createdAt: '2026-12-04T00:00:00Z',
    },
    {
      id: 't3',
      title: 'Metro',
      amount: 60,
      type: 'expense',
      categoryId: 'cat-transport',
      date: '2026-12-05',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'Card',
      createdAt: '2026-12-05T00:00:00Z',
    },
  ];

  const evals = evaluateBudgets(budgets, txs, DEFAULT_CATEGORIES, '2026-12');
  assert.equal(evals[0].budget.id, 'b2');
  assert.equal(evals[0].status, 'exceeded');
  assert.equal(evals[1].budget.id, 'b1');
  assert.equal(evals[1].status, 'warning');
  assert.equal(evals[2].budget.id, 'b3');
  assert.equal(evals[2].status, 'ok');
});

test('advanceDueDate handles month end clamping and cycles properly', () => {
  assert.equal(advanceDueDate('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(advanceDueDate('2026-12-08', 'weekly'), '2026-12-15');
  assert.equal(advanceDueDate('2026-12-08', 'biweekly'), '2026-12-22');
  assert.equal(advanceDueDate('2026-12-08', 'yearly'), '2027-12-08');
});

test('transactionsToCsv escapes commas and quotes per RFC-4180', () => {
  const csv = transactionsToCsv(
    [
      {
        id: 't1',
        title: 'Cafe, "Roastery"',
        amount: 14.5,
        type: 'expense',
        categoryId: 'cat-food',
        date: '2026-12-08',
        notes: 'Morning espresso, oat milk',
        tags: ['coffee', 'work'],
        recurrence: 'none',
        paymentMethod: 'Credit Card',
        createdAt: '2026-12-08T00:00:00Z',
      },
    ],
    DEFAULT_CATEGORIES
  );
  assert.ok(csv.includes('"Cafe, ""Roastery"""'));
  assert.ok(csv.includes('"Morning espresso, oat milk"'));
  assert.ok(csv.includes('-14.5'));
});

test('generateFinancialInsights returns actionable items from seeded workspace', () => {
  const ref = new Date(2026, 11, 8);
  const seed = createSeedWorkspace('Alex Rivera', 'alex@alder.finance', ref);
  const insights = generateFinancialInsights(seed, ref);
  assert.ok(insights.length >= 2);
});
