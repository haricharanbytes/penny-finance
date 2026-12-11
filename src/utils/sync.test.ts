import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyWorkspace } from '../data/seedData';
import {
  applyGoalContributionSync,
  applyTransactionDeleteSync,
  applyTransactionUpdateSync,
  computeUnifiedDashboard,
} from './sync';
import {
  markSalaryReceivedTx,
  recordRecurringForMonthTx,
  upsertSalaryRecordTx,
} from '../../server/salaryEngine';
import {
  createLoanTx,
  manualFundsCorrectionTx,
  recordLoanPaymentTx,
} from '../../server/loanEngine';
import type { DatabaseState } from '../../server/store';

function makeDb(): DatabaseState {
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

test('unified dashboard starts cleanly at ₹0 across all 8 KPIs and 7 sections with zero dummy data', () => {
  const ws = createEmptyWorkspace('Personal Ledger', '');
  const dash = computeUnifiedDashboard(ws, 'monthly', new Date(2026, 11, 9));

  assert.equal(dash.kpis.availableBalance, 0);
  assert.equal(dash.kpis.monthlySalary, 0);
  assert.equal(dash.kpis.additionalIncome, 0);
  assert.equal(dash.kpis.totalExpenses, 0);
  assert.equal(dash.kpis.remainingMonthlyFunds, 0);
  assert.equal(dash.kpis.totalSavings, 0);
  assert.equal(dash.kpis.outstandingLoans, 0);
  assert.equal(dash.kpis.moneyToReceive, 0);
  assert.equal(dash.categoryBreakdown.length, 0);
  assert.equal(dash.recentTransactions.length, 0);
  assert.equal(dash.upcomingObligations.length, 0);
  assert.equal(dash.budgetProgress.evaluations.length, 0);
  assert.equal(dash.savingsProgress.items.length, 0);
});

test('all modules synchronize in real time with zero double-counting across salary, expenses, savings, and loans', () => {
  const db = makeDb();
  const ref = new Date(2026, 11, 9);

  // 1. Opening balance / manual funds adjustment: +₹10,000
  manualFundsCorrectionTx(db, {
    direction: 'increase',
    amount: 10000,
    date: '2026-12-01',
    reason: 'Opening Bank Balance',
  });

  // 2. Monthly salary scheduled pending -> received: +₹90,000
  const sal = upsertSalaryRecordTx(db, {
    monthKey: '2026-12',
    amount: 90000,
    source: 'Acme India',
    paymentDate: '2026-12-01',
    status: 'pending',
  });
  // Still pending -> available balance is strictly ₹10,000
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.availableBalance, 10000);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.monthlySalary, 0);

  markSalaryReceivedTx(db, sal.id, { paymentDate: '2026-12-01' });

  // 3. Additional income (Bonus): +₹10,000
  db.workspace.transactions.unshift({
    id: 'tx-bonus',
    title: 'Performance Bonus',
    amount: 10000,
    type: 'income',
    categoryId: 'cat-bonus',
    date: '2026-12-03',
    notes: '',
    tags: ['bonus'],
    recurrence: 'none',
    paymentMethod: 'Bank Transfer',
    createdAt: '2026-12-03T09:00:00Z',
  });

  // 4. Expenses: ₹25,000 Rent + ₹5,000 Food = ₹30,000
  db.workspace.transactions.unshift(
    {
      id: 'tx-rent',
      title: 'House Rent',
      amount: 25000,
      type: 'expense',
      categoryId: 'cat-rent',
      date: '2026-12-04',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'UPI',
      createdAt: '2026-12-04T09:00:00Z',
    },
    {
      id: 'tx-food',
      title: 'Swiggy Dining',
      amount: 5000,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-12-05',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'UPI',
      createdAt: '2026-12-05T09:00:00Z',
    }
  );

  // 5. Budget on Rent: ₹20,000 -> should be Exceeded (125%)
  db.workspace.budgets.push({
    id: 'bud-rent',
    categoryId: 'cat-rent',
    monthlyLimit: 20000,
    alertThreshold: 80,
  });

  // 6. Savings Goal: Emergency Fund target ₹50,000, allocate ₹15,000 from funds
  db.workspace.goals.push({
    id: 'goal-1',
    name: 'Emergency Fund',
    targetAmount: 50000,
    currentAmount: 0,
    deadline: '2027-06-01',
    category: 'Emergency',
    notes: '',
  });
  db.workspace = applyGoalContributionSync(
    db.workspace,
    'goal-1',
    15000,
    true,
    '2026-12-06',
    'tx-goal-1'
  );

  // 7. Loans:
  //    Borrow ₹20,000 (+funds, +debt), repay ₹5,000 (-funds, -debt => debt ₹15,000)
  //    Lend ₹12,000 (-funds, +receivable), receive ₹2,000 (+funds, -receivable => receivable ₹10,000)
  const borrowed = createLoanTx(db, {
    direction: 'borrowed',
    counterparty: 'Vikram',
    category: 'Friend',
    principalAmount: 20000,
    startDate: '2026-12-06',
    dueDate: '2026-12-20',
    paymentMethod: 'UPI',
    syncToFunds: true,
  });
  recordLoanPaymentTx(db, borrowed.id, {
    amount: 5000,
    date: '2026-12-07',
    paymentMethod: 'UPI',
  });

  const lent = createLoanTx(db, {
    direction: 'lent',
    counterparty: 'Rohan',
    category: 'Friend',
    principalAmount: 12000,
    startDate: '2026-12-07',
    dueDate: '2026-12-22',
    paymentMethod: 'UPI',
    syncToFunds: true,
  });
  recordLoanPaymentTx(db, lent.id, {
    amount: 2000,
    date: '2026-12-08',
    paymentMethod: 'UPI',
  });

  const dash = computeUnifiedDashboard(db.workspace, 'monthly', ref);

  // Exact verification of all 8 KPIs:
  // Balance = +10,000 (opening) +90,000 (sal) +10,000 (bonus) -25,000 (rent) -5,000 (food) -15,000 (savings) +20,000 (borrow) -5,000 (repay) -12,000 (lend) +2,000 (receive) = 70,000
  assert.equal(dash.kpis.availableBalance, 70000);
  assert.equal(dash.kpis.monthlySalary, 90000);
  assert.equal(dash.kpis.additionalIncome, 10000);
  // Total expenses strictly excludes savings transfer (₹15,000) & loan outflows (₹5,000 + ₹12,000)
  assert.equal(dash.kpis.totalExpenses, 30000);
  assert.equal(dash.kpis.remainingMonthlyFunds, 70000);
  assert.equal(dash.kpis.totalSavings, 15000);
  assert.equal(dash.kpis.savingsProgressPct, 30);
  assert.equal(dash.kpis.outstandingLoans, 15000);
  assert.equal(dash.kpis.moneyToReceive, 10000);

  // Budget progress & upcoming obligations check
  assert.equal(dash.budgetProgress.evaluations[0].status, 'exceeded');
  assert.equal(dash.budgetProgress.evaluations[0].percentUsed, 125);
  assert.equal(dash.upcomingObligations.length, 2); // Both loans have due dates in Dec
  assert.equal(dash.monthlySummary.savingsAllocatedInMonth, 15000);
  assert.equal(dash.monthlySummary.remainingMonthlyFunds, 70000);
});

test('editing or deleting linked salary, recurring, and savings transactions recalculates every affected module', () => {
  const db = makeDb();
  const ref = new Date(2026, 11, 9);

  // Salary credit
  const sal = upsertSalaryRecordTx(db, {
    monthKey: '2026-12',
    amount: 80000,
    source: 'Acme India',
    paymentDate: '2026-12-01',
    status: 'received',
  });
  const salTxId = sal.linkedTransactionId!;

  // Edit salary transaction amount to ₹85,000 -> syncs back to salaryHistory!
  db.workspace = applyTransactionUpdateSync(db.workspace, salTxId, { amount: 85000 });
  assert.equal(db.workspace.salaryHistory?.[0].amount, 85000);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.monthlySalary, 85000);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.availableBalance, 85000);

  // Savings goal contribution + edit + delete
  db.workspace.goals.push({
    id: 'goal-ev',
    name: 'Travel Fund',
    targetAmount: 40000,
    currentAmount: 0,
    deadline: '2027-03-01',
    category: 'Travel',
    notes: '',
  });
  db.workspace = applyGoalContributionSync(
    db.workspace,
    'goal-ev',
    10000,
    true,
    '2026-12-05',
    'tx-sav-1'
  );
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.totalSavings, 10000);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.availableBalance, 75000);

  // Edit savings transfer from ₹10,000 to ₹14,000 -> goal & balance stay synced
  db.workspace = applyTransactionUpdateSync(db.workspace, 'tx-sav-1', { amount: 14000 });
  assert.equal(db.workspace.goals[0].currentAmount, 14000);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.totalSavings, 14000);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.availableBalance, 71000);

  // Delete savings transfer -> goal returns to ₹0 & available balance returns to ₹85,000
  db.workspace = applyTransactionDeleteSync(db.workspace, 'tx-sav-1');
  assert.equal(db.workspace.goals[0].currentAmount, 0);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.totalSavings, 0);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.availableBalance, 85000);

  // Recurring bill recorded -> deleted -> clears paidMonths so user can re-record
  db.workspace.subscriptions.push({
    id: 'sub-wifi',
    name: 'JioFiber',
    amount: 1179,
    categoryId: 'cat-mobile',
    frequency: 'monthly',
    nextDueDate: '2026-12-05',
    autoPay: false,
    reminderDays: 3,
    status: 'active',
    notes: '',
    paidMonths: [],
  });
  const recTx = recordRecurringForMonthTx(db, 'sub-wifi', { monthKey: '2026-12', date: '2026-12-05' });
  assert.ok(db.workspace.subscriptions[0].paidMonths?.includes('2026-12'));

  db.workspace = applyTransactionDeleteSync(db.workspace, recTx.id);
  assert.equal(db.workspace.subscriptions[0].paidMonths?.includes('2026-12'), false);

  // Deleting salary transaction reverts salary record to pending and resets balance to ₹0
  db.workspace = applyTransactionDeleteSync(db.workspace, salTxId);
  assert.equal(db.workspace.salaryHistory?.[0].status, 'pending');
  assert.equal(db.workspace.salaryHistory?.[0].linkedTransactionId, undefined);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.availableBalance, 0);
  assert.equal(computeUnifiedDashboard(db.workspace, 'monthly', ref).kpis.monthlySalary, 0);
});
