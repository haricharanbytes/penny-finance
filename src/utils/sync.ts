import type {
  BudgetEvaluation,
  DashboardMetrics,
  LoanDirection,
  SavingsGoal,
  TimeframeFilter,
  Transaction,
  WorkspaceData,
} from '../types/finance';
import {
  computeCategoryBreakdown,
  computeDashboardMetrics,
  computeMonthlySeries,
  daysBetween,
  evaluateBudgets,
  filterTransactionsByTimeframe,
  getIndianFinancialYear,
  getIstReferenceDate,
  getMonthKey,
  getTodayIstIso,
} from './finance.ts';
import { computeLoanDashboardSummary, roundInr } from './loans.ts';
import {
  computeMonthlyOverview,
  isRecurringRecordedForMonth,
  type MonthlyOverviewMetrics,
} from './monthly.ts';

/**
 * Identifies cash transfers allocated to a Savings Goal.
 * These deduct from Available Balance and Remaining Monthly Funds
 * without inflating operating Total Expenses (preventing double-counting).
 */
export function isSavingsTransferTransaction(tx: Transaction): boolean {
  if (tx.type !== 'expense') return false;
  if (tx.goalId) return true;
  return Array.isArray(tx.tags) && tx.tags.includes('savings') && tx.tags.includes('goal');
}

/**
 * Operating transactions exclude loan principal/adjustment flows and savings transfers
 * so income and spending figures never double-count loans or savings allocations.
 */
export function isOperatingTransaction(tx: Transaction): boolean {
  return !tx.loanFlow && !isSavingsTransferTransaction(tx);
}

/**
 * Synchronizes linked SalaryRecord and SavingsGoal records when a transaction is edited.
 */
export function applyTransactionUpdateSync(
  workspace: WorkspaceData,
  id: string,
  patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>
): WorkspaceData {
  const existing = workspace.transactions.find((t) => t.id === id);
  if (!existing) return workspace;

  const updatedTx: Transaction = {
    ...existing,
    ...patch,
    amount: patch.amount !== undefined ? roundInr(patch.amount) : existing.amount,
  };

  const nextTransactions = workspace.transactions.map((t) => (t.id === id ? updatedTx : t));

  // 1. Sync linked SalaryRecord if this transaction is a salary credit
  let nextSalaryHistory = workspace.salaryHistory;
  if (Array.isArray(workspace.salaryHistory)) {
    const linkedSalaryIdx = workspace.salaryHistory.findIndex(
      (r) => r.linkedTransactionId === id || (existing.salaryRecordId && r.id === existing.salaryRecordId)
    );
    if (linkedSalaryIdx !== -1) {
      const target = workspace.salaryHistory[linkedSalaryIdx];
      const nextMonthKey = getMonthKey(updatedTx.date) || target.monthKey;
      const nowIso = new Date().toISOString();
      nextSalaryHistory = workspace.salaryHistory.map((r, idx) =>
        idx === linkedSalaryIdx
          ? {
              ...r,
              amount: updatedTx.amount,
              paymentDate: updatedTx.date,
              monthKey: nextMonthKey,
              paymentMethod: updatedTx.paymentMethod,
              notes: updatedTx.notes,
              updatedAt: nowIso,
            }
          : r
      );
      // Keep salaryMonthKey aligned on the transaction as well
      const txIdx = nextTransactions.findIndex((t) => t.id === id);
      if (txIdx !== -1) {
        nextTransactions[txIdx] = {
          ...nextTransactions[txIdx],
          salaryMonthKey: nextMonthKey,
        };
      }
    }
  }

  // 2. Sync linked SavingsGoal if this transaction is a savings contribution
  let nextGoals = workspace.goals;
  if (existing.goalId && updatedTx.amount !== existing.amount) {
    const delta = roundInr(updatedTx.amount - existing.amount);
    nextGoals = workspace.goals.map((g) =>
      g.id === existing.goalId
        ? { ...g, currentAmount: Math.max(0, roundInr(g.currentAmount + delta)) }
        : g
    );
  }

  return {
    ...workspace,
    transactions: nextTransactions,
    salaryHistory: nextSalaryHistory,
    goals: nextGoals,
  };
}

/**
 * Synchronizes linked SalaryRecord, Subscription paidMonths, and SavingsGoal records
 * whenever a transaction is deleted, ensuring zero stale statuses or drift.
 */
export function applyTransactionDeleteSync(
  workspace: WorkspaceData,
  id: string
): WorkspaceData {
  const target = workspace.transactions.find((t) => t.id === id);
  if (!target) return workspace;

  const nextTransactions = workspace.transactions.filter((t) => t.id !== id);

  // 1. Revert linked SalaryRecord back to pending if its ledger credit was deleted
  let nextSalaryHistory = workspace.salaryHistory;
  if (Array.isArray(workspace.salaryHistory)) {
    const hasLinkedSalary = workspace.salaryHistory.some(
      (r) => r.linkedTransactionId === id || (target.salaryRecordId && r.id === target.salaryRecordId)
    );
    if (hasLinkedSalary) {
      const nowIso = new Date().toISOString();
      nextSalaryHistory = workspace.salaryHistory.map((r) =>
        r.linkedTransactionId === id || (target.salaryRecordId && r.id === target.salaryRecordId)
          ? {
              ...r,
              status: 'pending' as const,
              linkedTransactionId: undefined,
              receivedAt: undefined,
              updatedAt: nowIso,
            }
          : r
      );
    }
  }

  // 2. Clear recurring subscription paidMonths entry if its monthly charge was deleted
  let nextSubscriptions = workspace.subscriptions;
  if (target.recurringTemplateId && target.recurringMonthKey) {
    const mKey = target.recurringMonthKey;
    nextSubscriptions = workspace.subscriptions.map((s) =>
      s.id === target.recurringTemplateId
        ? {
            ...s,
            paidMonths: (s.paidMonths ?? []).filter((m) => m !== mKey),
          }
        : s
    );
  }

  // 3. Reverse savings goal allocation if a goal transfer transaction was deleted
  let nextGoals = workspace.goals;
  if (target.goalId) {
    nextGoals = workspace.goals.map((g) =>
      g.id === target.goalId
        ? { ...g, currentAmount: Math.max(0, roundInr(g.currentAmount - target.amount)) }
        : g
    );
  }

  return {
    ...workspace,
    transactions: nextTransactions,
    salaryHistory: nextSalaryHistory,
    subscriptions: nextSubscriptions,
    goals: nextGoals,
  };
}

/**
 * Allocates money toward a Savings Goal and optionally deducts it from Available Funds
 * via a linked savings-transfer transaction (excluded from operating expenses).
 */
export function applyGoalContributionSync(
  workspace: WorkspaceData,
  goalId: string,
  amount: number,
  logTransaction: boolean,
  todayIso: string = getTodayIstIso(),
  txId: string = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
): WorkspaceData {
  const cleanAmount = roundInr(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) return workspace;

  const goal = workspace.goals.find((g) => g.id === goalId);
  if (!goal) return workspace;

  const nextGoals = workspace.goals.map((g) =>
    g.id === goalId ? { ...g, currentAmount: roundInr(g.currentAmount + cleanAmount) } : g
  );

  if (!logTransaction) {
    return { ...workspace, goals: nextGoals };
  }

  const tx: Transaction = {
    id: txId,
    title: `Savings Transfer — ${goal.name}`,
    amount: cleanAmount,
    type: 'expense',
    categoryId: 'cat-personal',
    date: todayIso,
    notes: `Allocated toward ${goal.name}`,
    tags: ['savings', 'goal'],
    recurrence: 'none',
    paymentMethod: 'Bank Transfer',
    createdAt: new Date().toISOString(),
    goalId: goal.id,
  };

  return {
    ...workspace,
    goals: nextGoals,
    transactions: [tx, ...workspace.transactions],
  };
}

export interface UpcomingObligationItem {
  id: string;
  kind: 'bill' | 'loan';
  title: string;
  subtitle: string;
  amount: number;
  dueDate: string;
  daysUntil: number;
  isOverdue: boolean;
  isRecordedThisMonth?: boolean;
  icon?: string;
  loanDirection?: LoanDirection;
}

export interface GoalProgressItem {
  goal: SavingsGoal;
  percent: number;
  remaining: number;
}

export interface UnifiedDashboardState {
  monthKey: string;
  fyLabel: string;
  todayIso: string;
  kpis: {
    availableBalance: number;
    monthlySalary: number;
    salaryPending: number;
    additionalIncome: number;
    totalExpenses: number;
    remainingMonthlyFunds: number;
    totalSavings: number;
    totalSavingsTarget: number;
    savingsProgressPct: number;
    outstandingLoans: number;
    moneyToReceive: number;
    activeDebtCount: number;
    activeReceivableCount: number;
    overdueLoanCount: number;
  };
  timeframeMetrics: DashboardMetrics;
  monthlyOverview: MonthlyOverviewMetrics;
  monthlySeries: {
    monthKey: string;
    label: string;
    income: number;
    expenses: number;
    savings: number;
  }[];
  categoryBreakdown: {
    categoryId: string;
    name: string;
    icon?: string;
    color: string;
    amount: number;
    share: number;
    count: number;
  }[];
  recentTransactions: Transaction[];
  upcomingObligations: UpcomingObligationItem[];
  budgetProgress: {
    evaluations: BudgetEvaluation[];
    totalLimit: number;
    totalSpent: number;
    overallPct: number;
    alertCount: number;
  };
  savingsProgress: {
    items: GoalProgressItem[];
    totalSaved: number;
    totalTarget: number;
    overallPct: number;
  };
  monthlySummary: {
    carryForwardBalance: number;
    salaryReceived: number;
    additionalIncome: number;
    totalIncome: number;
    totalExpenses: number;
    savingsAllocatedInMonth: number;
    loanNetFlowInMonth: number;
    remainingMonthlyFunds: number;
    netMonthlySavings: number;
    salarySpentPct: number;
    salarySavedPct: number;
    expenseDeltaPct: number | null;
    previousMonthLabel: string;
    netLoanPosition: number;
  };
}

/**
 * Computes the complete, real-time Main Dashboard control panel state
 * strictly from live workspace database records with zero hardcoded figures.
 */
export function computeUnifiedDashboard(
  workspace: WorkspaceData,
  timeframe: TimeframeFilter = 'monthly',
  referenceDate: Date = getIstReferenceDate()
): UnifiedDashboardState {
  const todayIso = getTodayIstIso(referenceDate);
  const monthKey = todayIso.slice(0, 7);
  const fyLabel = getIndianFinancialYear(todayIso).label;

  const timeframeMetrics = computeDashboardMetrics(workspace.transactions, timeframe, referenceDate);
  const monthlyOverview = computeMonthlyOverview(workspace, monthKey, referenceDate);
  const loanSummary = computeLoanDashboardSummary(workspace.loans ?? [], todayIso);
  const monthlySeries = computeMonthlySeries(workspace.transactions, 6, referenceDate);

  // Category breakdown respects active timeframe filter and includes category emoji icons
  const periodTx = filterTransactionsByTimeframe(workspace.transactions, timeframe, referenceDate);
  const rawBreakdown = computeCategoryBreakdown(periodTx, workspace.categories, 'expense');
  const categoryBreakdown = rawBreakdown.map((item) => ({
    ...item,
    icon: workspace.categories.find((c) => c.id === item.categoryId)?.icon,
  }));

  // Recent transactions across ALL modules (salary, expenses, savings, loans, manual adjustments)
  const recentTransactions = [...workspace.transactions]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 7);

  // Savings goals progress
  const goalItems: GoalProgressItem[] = workspace.goals
    .map((goal) => {
      const percent =
        goal.targetAmount > 0
          ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
          : 0;
      const remaining = Math.max(0, roundInr(goal.targetAmount - goal.currentAmount));
      return { goal, percent, remaining };
    })
    .sort((a, b) => b.percent - a.percent);

  const totalSaved = roundInr(workspace.goals.reduce((s, g) => s + g.currentAmount, 0));
  const totalTarget = roundInr(workspace.goals.reduce((s, g) => s + g.targetAmount, 0));
  const savingsProgressPct =
    totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;

  // Monthly budget progress
  const evaluations = evaluateBudgets(
    workspace.budgets,
    workspace.transactions,
    workspace.categories,
    monthKey
  );
  const totalBudgetLimit = roundInr(evaluations.reduce((s, e) => s + e.budget.monthlyLimit, 0));
  const totalBudgetSpent = roundInr(evaluations.reduce((s, e) => s + e.spent, 0));
  const overallBudgetPct =
    totalBudgetLimit > 0 ? Math.round((totalBudgetSpent / totalBudgetLimit) * 100) : 0;
  const alertCount = evaluations.filter((e) => e.status !== 'ok').length;

  // Savings allocations logged as cash transfers in this month
  const savingsAllocatedInMonth = roundInr(
    workspace.transactions
      .filter((tx) => getMonthKey(tx.date) === monthKey && isSavingsTransferTransaction(tx))
      .reduce((s, tx) => s + tx.amount, 0)
  );

  // Unified Upcoming Bills & Loan Repayments list (sorted chronologically by urgency)
  const billItems: UpcomingObligationItem[] = workspace.subscriptions
    .filter((s) => s.status === 'active')
    .map((sub) => {
      const daysUntil = daysBetween(todayIso, sub.nextDueDate);
      const cat = workspace.categories.find((c) => c.id === sub.categoryId);
      const recorded = Boolean(isRecurringRecordedForMonth(sub, workspace.transactions, monthKey));
      return {
        id: `bill-${sub.id}`,
        kind: 'bill' as const,
        title: sub.name,
        subtitle: recorded
          ? `Recorded this month · ${sub.autoPay ? 'Auto-pay' : 'Manual'}`
          : `${sub.frequency} bill · ${sub.autoPay ? 'Auto-pay' : 'Manual'}`,
        amount: sub.amount,
        dueDate: sub.nextDueDate,
        daysUntil,
        isOverdue: !recorded && daysUntil < 0,
        isRecordedThisMonth: recorded,
        icon: cat?.icon,
      };
    })
    .filter((item) => item.daysUntil >= -7 && item.daysUntil <= 35);

  const loanItems: UpcomingObligationItem[] = loanSummary.upcomingDue.map((due) => ({
    id: `loan-${due.loanId}`,
    kind: 'loan' as const,
    title:
      due.direction === 'borrowed'
        ? `Repay ${due.counterparty}`
        : `Collect from ${due.counterparty}`,
    subtitle: due.direction === 'borrowed' ? 'Loan repayment due' : 'Receivable due',
    amount: due.outstandingBalance,
    dueDate: due.dueDate,
    daysUntil: due.daysUntilDue,
    isOverdue: due.isOverdue,
    loanDirection: due.direction,
  }));

  const upcomingObligations = [...billItems, ...loanItems]
    .sort((a, b) => a.daysUntil - b.daysUntil)
    .slice(0, 6);

  return {
    monthKey,
    fyLabel,
    todayIso,
    kpis: {
      availableBalance: monthlyOverview.totalAvailableBalance,
      monthlySalary: monthlyOverview.salaryReceived,
      salaryPending: monthlyOverview.salaryPending,
      additionalIncome: monthlyOverview.additionalIncome,
      totalExpenses: monthlyOverview.totalExpenses,
      remainingMonthlyFunds: monthlyOverview.remainingMonthlyFunds,
      totalSavings: totalSaved,
      totalSavingsTarget: totalTarget,
      savingsProgressPct,
      outstandingLoans: loanSummary.totalOutstandingDebt,
      moneyToReceive: loanSummary.totalReceivablesPending,
      activeDebtCount: loanSummary.activeDebtCount,
      activeReceivableCount: loanSummary.activeReceivableCount,
      overdueLoanCount: loanSummary.overdueCount,
    },
    timeframeMetrics,
    monthlyOverview,
    monthlySeries,
    categoryBreakdown,
    recentTransactions,
    upcomingObligations,
    budgetProgress: {
      evaluations,
      totalLimit: totalBudgetLimit,
      totalSpent: totalBudgetSpent,
      overallPct: overallBudgetPct,
      alertCount,
    },
    savingsProgress: {
      items: goalItems,
      totalSaved,
      totalTarget,
      overallPct: savingsProgressPct,
    },
    monthlySummary: {
      carryForwardBalance: monthlyOverview.carryForwardBalance,
      salaryReceived: monthlyOverview.salaryReceived,
      additionalIncome: monthlyOverview.additionalIncome,
      totalIncome: monthlyOverview.totalMonthlyIncome,
      totalExpenses: monthlyOverview.totalExpenses,
      savingsAllocatedInMonth,
      loanNetFlowInMonth: monthlyOverview.loanNetFlowInMonth,
      remainingMonthlyFunds: monthlyOverview.remainingMonthlyFunds,
      netMonthlySavings: monthlyOverview.savingsAmount,
      salarySpentPct: monthlyOverview.salarySpentPct,
      salarySavedPct: monthlyOverview.salarySavedPct,
      expenseDeltaPct: monthlyOverview.previousMonth.expenseDeltaPct,
      previousMonthLabel: monthlyOverview.previousMonth.label,
      netLoanPosition: loanSummary.netLoanPosition,
    },
  };
}
