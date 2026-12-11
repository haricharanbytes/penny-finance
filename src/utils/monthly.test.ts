import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATEGORIES, createEmptyWorkspace } from '../data/seedData';
import { computeMonthlyOverview, shiftMonthKey } from './monthly';
import {
  SalaryTransactionError,
  deleteSalaryRecordTx,
  markSalaryReceivedTx,
  recordRecurringForMonthTx,
  saveSalaryConfigTx,
  upsertSalaryRecordTx,
} from '../../server/salaryEngine';
import { createLoanTx, recordLoanPaymentTx } from '../../server/loanEngine';
import type { DatabaseState } from '../../server/store';

function makeFreshDb(): DatabaseState {
  return {
    owner: null,
    users: [],
    sessions: [],
    workspace: createEmptyWorkspace('Personal Ledger', ''),
    revision: 0,
    updatedAt: '',
    appliedMutationIds: [],
    userWorkspaces: {},
  };
}

test('default expense categories match the 10 requested Indian categories and start clean at ₹0', () => {
  const expenseCategories = DEFAULT_CATEGORIES.filter(
    (c) => c.type === 'expense' && c.id !== 'cat-loan-out'
  );
  assert.equal(expenseCategories.length, 10);
  const expectedNames = [
    'Rent',
    'Fuel & Transportation',
    'Movies & Entertainment',
    'Food & Dining',
    'Groceries & Shopping',
    'Electricity & Utilities',
    'Mobile & Internet',
    'Medical & Healthcare',
    'EMIs & Installments',
    'Personal & Miscellaneous',
  ];
  assert.deepEqual(
    expenseCategories.map((c) => c.name),
    expectedNames
  );
  assert.ok(expenseCategories.every((c) => Boolean(c.icon)));

  const empty = createEmptyWorkspace();
  assert.equal(empty.salaryConfig?.fixedAmount, 0);
  assert.equal(empty.salaryHistory?.length, 0);

  const overview = computeMonthlyOverview(empty, '2026-12', new Date(2026, 11, 9));
  assert.equal(overview.salaryReceived, 0);
  assert.equal(overview.salaryPending, 0);
  assert.equal(overview.additionalIncome, 0);
  assert.equal(overview.totalExpenses, 0);
  assert.equal(overview.remainingMonthlyFunds, 0);
  assert.equal(overview.totalAvailableBalance, 0);
});

test('pending salary does NOT increase Available Funds; markSalaryReceived credits once and blocks duplicates', () => {
  const db = makeFreshDb();

  saveSalaryConfigTx(db, {
    fixedAmount: 85000,
    payDay: 1,
    source: 'Acme Tech India',
    paymentMethod: 'Bank Transfer',
  });
  assert.equal(db.workspace.salaryConfig?.fixedAmount, 85000);

  // Schedule as pending
  const pending = upsertSalaryRecordTx(db, {
    monthKey: '2026-12',
    amount: 85000,
    source: 'Acme Tech India',
    paymentDate: '2026-12-01',
    paymentMethod: 'Bank Transfer',
    status: 'pending',
  });
  assert.equal(pending.status, 'pending');
  assert.equal(db.workspace.transactions.length, 0);

  const beforeReceive = computeMonthlyOverview(db.workspace, '2026-12', new Date(2026, 11, 9));
  assert.equal(beforeReceive.salaryPending, 85000);
  assert.equal(beforeReceive.salaryReceived, 0);
  assert.equal(beforeReceive.totalAvailableBalance, 0);

  // Attempting to create a second salary record for the same month must fail (409)
  assert.throws(
    () =>
      upsertSalaryRecordTx(db, {
        monthKey: '2026-12',
        amount: 85000,
        source: 'Acme Tech India',
        status: 'received',
      }),
    (err: unknown) => err instanceof SalaryTransactionError && err.status === 409
  );

  // Mark pending salary as received -> increases Available Funds immediately
  const received = markSalaryReceivedTx(db, pending.id, { paymentDate: '2026-12-01' });
  assert.equal(received.status, 'received');
  assert.ok(received.linkedTransactionId);
  assert.equal(db.workspace.transactions.length, 1);

  const afterReceive = computeMonthlyOverview(db.workspace, '2026-12', new Date(2026, 11, 9));
  assert.equal(afterReceive.salaryReceived, 85000);
  assert.equal(afterReceive.salaryPending, 0);
  assert.equal(afterReceive.totalAvailableBalance, 85000);

  // Marking received a second time must throw 409 (never double-credit salary)
  assert.throws(
    () => markSalaryReceivedTx(db, pending.id),
    (err: unknown) => err instanceof SalaryTransactionError && err.status === 409
  );
  assert.equal(db.workspace.transactions.length, 1);

  // Deleting salary record reverses its ledger credit cleanly
  deleteSalaryRecordTx(db, pending.id);
  assert.equal(db.workspace.transactions.length, 0);
  assert.equal(db.workspace.salaryHistory?.length, 0);
});

test('carry-forward balance, additional income, spent/saved percentages, and loan sync stay accurate across months', () => {
  const db = makeFreshDb();

  // Month 1 (November 2026): ₹1,00,000 salary + ₹20,000 bonus - ₹40,000 rent/food = ₹80,000 remaining
  upsertSalaryRecordTx(db, {
    monthKey: '2026-11',
    amount: 100000,
    source: 'Acme Tech India',
    paymentDate: '2026-11-01',
    status: 'received',
  });
  db.workspace.transactions.push(
    {
      id: 'tx-bonus',
      title: 'Diwali Bonus',
      amount: 20000,
      type: 'income',
      categoryId: 'cat-bonus',
      date: '2026-11-10',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-11-10T10:00:00Z',
    },
    {
      id: 'tx-nov-rent',
      title: 'House Rent',
      amount: 30000,
      type: 'expense',
      categoryId: 'cat-rent',
      date: '2026-11-02',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'UPI',
      createdAt: '2026-11-02T10:00:00Z',
    },
    {
      id: 'tx-nov-food',
      title: 'Food & Dining',
      amount: 10000,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-11-15',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'UPI',
      createdAt: '2026-11-15T10:00:00Z',
    }
  );

  const nov = computeMonthlyOverview(db.workspace, '2026-11', new Date(2026, 10, 20));
  assert.equal(nov.carryForwardBalance, 0);
  assert.equal(nov.salaryReceived, 100000);
  assert.equal(nov.additionalIncome, 20000);
  assert.equal(nov.totalExpenses, 40000);
  assert.equal(nov.savingsAmount, 80000);
  assert.equal(nov.remainingMonthlyFunds, 80000);
  assert.equal(nov.salarySpentPct, 40);
  assert.equal(nov.salarySavedPct, 60);
  assert.equal(nov.biggestCategory?.categoryId, 'cat-rent');

  // Month 2 (December 2026): receives ₹1,00,000 salary, spends ₹25,000, borrows ₹15,000, repays ₹5,000
  const decKey = shiftMonthKey('2026-11', 1);
  assert.equal(decKey, '2026-12');
  upsertSalaryRecordTx(db, {
    monthKey: decKey,
    amount: 100000,
    source: 'Acme Tech India',
    paymentDate: '2026-12-01',
    status: 'received',
  });
  db.workspace.transactions.push({
    id: 'tx-dec-rent',
    title: 'December Rent',
    amount: 25000,
    type: 'expense',
    categoryId: 'cat-rent',
    date: '2026-12-02',
    notes: '',
    tags: [],
    recurrence: 'monthly',
    paymentMethod: 'UPI',
    createdAt: '2026-12-02T10:00:00Z',
  });

  const loan = createLoanTx(db, {
    direction: 'borrowed',
    counterparty: 'Aarav',
    category: 'Friend',
    principalAmount: 15000,
    startDate: '2026-12-03',
    paymentMethod: 'UPI',
    syncToFunds: true,
  });
  recordLoanPaymentTx(db, loan.id, {
    amount: 5000,
    date: '2026-12-06',
    paymentMethod: 'UPI',
  });

  const dec = computeMonthlyOverview(db.workspace, '2026-12', new Date(2026, 11, 9));
  // Carry-forward from Nov is strictly ₹80,000
  assert.equal(dec.carryForwardBalance, 80000);
  // Loan borrow/repay must NOT inflate salaryReceived, additionalIncome, or totalExpenses
  assert.equal(dec.salaryReceived, 100000);
  assert.equal(dec.additionalIncome, 0);
  assert.equal(dec.totalExpenses, 25000);
  assert.equal(dec.loanNetFlowInMonth, 10000); // +15000 - 5000
  // Remaining monthly funds = 80000 + 100000 + 10000 - 25000 = 165000
  assert.equal(dec.remainingMonthlyFunds, 165000);
  assert.equal(dec.totalAvailableBalance, 165000);
});

test('recordRecurringForMonthTx records once per month and blocks duplicate entries with 409', () => {
  const db = makeFreshDb();
  db.workspace.subscriptions.push({
    id: 'sub-jio',
    name: 'JioFiber Broadband',
    amount: 1179,
    categoryId: 'cat-mobile',
    frequency: 'monthly',
    nextDueDate: '2026-12-05',
    autoPay: true,
    reminderDays: 3,
    status: 'active',
    notes: '',
    paidMonths: [],
  });

  const tx = recordRecurringForMonthTx(db, 'sub-jio', {
    monthKey: '2026-12',
    date: '2026-12-05',
    paymentMethod: 'UPI',
  });
  assert.equal(tx.amount, 1179);
  assert.equal(tx.recurringTemplateId, 'sub-jio');
  assert.equal(tx.recurringMonthKey, '2026-12');
  assert.equal(db.workspace.transactions.length, 1);

  // Duplicate attempt for the same month must throw 409
  assert.throws(
    () =>
      recordRecurringForMonthTx(db, 'sub-jio', {
        monthKey: '2026-12',
      }),
    (err: unknown) => err instanceof SalaryTransactionError && err.status === 409
  );
  assert.equal(db.workspace.transactions.length, 1);

  // Next month (2027-01) is allowed
  const nextTx = recordRecurringForMonthTx(db, 'sub-jio', {
    monthKey: '2027-01',
    date: '2027-01-05',
  });
  assert.equal(nextTx.recurringMonthKey, '2027-01');
  assert.equal(db.workspace.transactions.length, 2);
});
