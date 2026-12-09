import type {
  BudgetEvaluation,
  Category,
  SalaryConfig,
  SalaryRecord,
  Subscription,
  Transaction,
  WorkspaceData,
} from '../types/finance';
import {
  evaluateBudgets,
  formatMonthYearIst,
  getIndianFinancialYear,
  getIstReferenceDate,
  getMonthKey,
  getTimeframeBounds,
  getTodayIstIso,
  isSavingsTransferTx,
  parseIsoDate,
} from './finance.ts';
import { roundInr } from './loans.ts';

export interface MonthlyCategoryItem {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  amount: number;
  share: number;
  count: number;
}

export interface MonthlyComparisonPoint {
  monthKey: string;
  label: string;
  salary: number;
  additionalIncome: number;
  income: number;
  expenses: number;
  savings: number;
}

export interface RecurringMonthItem {
  subscription: Subscription;
  categoryName: string;
  categoryIcon: string;
  recordedInMonth: boolean;
  recordedTransactionId?: string;
}

export interface MonthlyOverviewMetrics {
  monthKey: string;
  monthLabel: string;
  fyLabel: string;
  carryForwardBalance: number;
  salaryConfig: SalaryConfig;
  salaryRecord: SalaryRecord | null;
  salaryReceived: number;
  salaryPending: number;
  additionalIncome: number;
  totalMonthlyIncome: number;
  totalExpenses: number;
  loanNetFlowInMonth: number;
  remainingMonthlyFunds: number;
  totalAvailableBalance: number;
  savingsAmount: number;
  salarySpentPct: number;
  salarySavedPct: number;
  dailySpend: number;
  weeklySpend: number;
  monthlySpend: number;
  categoryBreakdown: MonthlyCategoryItem[];
  biggestCategory: MonthlyCategoryItem | null;
  budgetAlerts: BudgetEvaluation[];
  previousMonth: {
    monthKey: string;
    label: string;
    income: number;
    expenses: number;
    savings: number;
    expenseDelta: number;
    expenseDeltaPct: number | null;
  };
  comparisonSeries: MonthlyComparisonPoint[];
  monthExpenses: Transaction[];
  monthIncome: Transaction[];
  recurringItems: RecurringMonthItem[];
}

export function isValidMonthKey(key: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y || 2026, (m || 1) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getDefaultPaymentDateForMonth(monthKey: string, payDay: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const year = y || 2026;
  const month = m || 1;
  const maxDay = new Date(year, month, 0).getDate();
  const clampedDay = Math.max(1, Math.min(maxDay, Math.round(payDay) || 1));
  return `${year}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function isSalaryTransaction(tx: Transaction): boolean {
  if (tx.type !== 'income' || tx.loanFlow) return false;
  return Boolean(tx.salaryRecordId) || tx.categoryId === 'cat-salary';
}

export function isRecurringRecordedForMonth(
  sub: Subscription,
  transactions: Transaction[],
  monthKey: string
): Transaction | undefined {
  const linked = transactions.find(
    (tx) => tx.recurringTemplateId === sub.id && tx.recurringMonthKey === monthKey
  );
  if (linked) return linked;
  if (Array.isArray(sub.paidMonths) && sub.paidMonths.includes(monthKey)) {
    return transactions.find(
      (tx) =>
        tx.type === 'expense' &&
        !tx.loanFlow &&
        getMonthKey(tx.date) === monthKey &&
        tx.title.trim().toLowerCase() === sub.name.trim().toLowerCase()
    );
  }
  return undefined;
}

export function computeMonthlyCategoryBreakdown(
  monthExpenses: Transaction[],
  categories: Category[]
): MonthlyCategoryItem[] {
  const total = monthExpenses.reduce((sum, tx) => sum + tx.amount, 0);
  const map = new Map<string, { amount: number; count: number }>();

  for (const tx of monthExpenses) {
    const prev = map.get(tx.categoryId) ?? { amount: 0, count: 0 };
    map.set(tx.categoryId, {
      amount: roundInr(prev.amount + tx.amount),
      count: prev.count + 1,
    });
  }

  return Array.from(map.entries())
    .map(([categoryId, agg]) => {
      const cat = categories.find((c) => c.id === categoryId);
      return {
        categoryId,
        name: cat?.name ?? 'Personal & Miscellaneous',
        icon: cat?.icon ?? '•',
        color: cat?.color ?? '#78716C',
        amount: agg.amount,
        share: total > 0 ? Math.round((agg.amount / total) * 100) : 0,
        count: agg.count,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

export function computeMonthlyOverview(
  workspace: WorkspaceData,
  monthKey: string = getTodayIstIso().slice(0, 7),
  referenceDate: Date = getIstReferenceDate()
): MonthlyOverviewMetrics {
  const safeMonthKey = isValidMonthKey(monthKey) ? monthKey : getTodayIstIso(referenceDate).slice(0, 7);
  const monthStartIso = `${safeMonthKey}-01`;
  const monthDate = parseIsoDate(monthStartIso);

  const salaryConfig: SalaryConfig = workspace.salaryConfig ?? {
    fixedAmount: 0,
    payDay: 1,
    source: '',
    paymentMethod: 'Bank Transfer',
    notes: '',
  };
  const salaryHistory = workspace.salaryHistory ?? [];
  const salaryRecord = salaryHistory.find((r) => r.monthKey === safeMonthKey) ?? null;

  // Carry-forward balance: actual net balance from all transactions strictly prior to this month
  const carryForwardBalance = roundInr(
    workspace.transactions
      .filter((tx) => tx.date < monthStartIso)
      .reduce((sum, tx) => sum + (tx.type === 'income' ? tx.amount : -tx.amount), 0)
  );

  // Total live available balance across entire ledger
  const totalAvailableBalance = roundInr(
    workspace.transactions.reduce(
      (sum, tx) => sum + (tx.type === 'income' ? tx.amount : -tx.amount),
      0
    )
  );

  const monthAllTx = workspace.transactions.filter((tx) => getMonthKey(tx.date) === safeMonthKey);
  const monthOperatingTx = monthAllTx.filter((tx) => !tx.loanFlow && !isSavingsTransferTx(tx));

  const monthIncome = monthOperatingTx
    .filter((tx) => tx.type === 'income')
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const monthExpenses = monthOperatingTx
    .filter((tx) => tx.type === 'expense')
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const salaryReceived = roundInr(
    monthIncome.filter((tx) => isSalaryTransaction(tx)).reduce((sum, tx) => sum + tx.amount, 0)
  );

  const salaryPending =
    salaryRecord?.status === 'pending'
      ? roundInr(salaryRecord.amount)
      : !salaryRecord && salaryReceived === 0 && salaryConfig.fixedAmount > 0
      ? roundInr(salaryConfig.fixedAmount)
      : 0;

  const additionalIncome = roundInr(
    monthIncome.filter((tx) => !isSalaryTransaction(tx)).reduce((sum, tx) => sum + tx.amount, 0)
  );

  const totalMonthlyIncome = roundInr(salaryReceived + additionalIncome);
  const totalExpenses = roundInr(monthExpenses.reduce((sum, tx) => sum + tx.amount, 0));

  const loanNetFlowInMonth = roundInr(
    monthAllTx
      .filter((tx) => Boolean(tx.loanFlow))
      .reduce((sum, tx) => sum + (tx.type === 'income' ? tx.amount : -tx.amount), 0)
  );

  const savingsTransferOutInMonth = roundInr(
    monthAllTx
      .filter((tx) => isSavingsTransferTx(tx))
      .reduce((sum, tx) => sum + tx.amount, 0)
  );

  // Exact closing remaining balance for this month (which carries forward into next month)
  const remainingMonthlyFunds = roundInr(
    carryForwardBalance +
      totalMonthlyIncome +
      loanNetFlowInMonth -
      totalExpenses -
      savingsTransferOutInMonth
  );

  const savingsAmount = roundInr(totalMonthlyIncome - totalExpenses);

  const salarySpentPct =
    salaryReceived > 0 ? Math.round((totalExpenses / salaryReceived) * 100) : 0;
  const salarySavedPct =
    salaryReceived > 0
      ? Math.round(((salaryReceived - totalExpenses) / salaryReceived) * 100)
      : 0;

  // Daily & Weekly spend (anchored to referenceDate IST)
  const dailyBounds = getTimeframeBounds('daily', referenceDate);
  const weeklyBounds = getTimeframeBounds('weekly', referenceDate);
  const dailySpend = roundInr(
    workspace.transactions
      .filter(
        (tx) =>
          tx.type === 'expense' &&
          !tx.loanFlow &&
          !isSavingsTransferTx(tx) &&
          tx.date >= dailyBounds.start &&
          tx.date <= dailyBounds.end
      )
      .reduce((sum, tx) => sum + tx.amount, 0)
  );
  const weeklySpend = roundInr(
    workspace.transactions
      .filter(
        (tx) =>
          tx.type === 'expense' &&
          !tx.loanFlow &&
          !isSavingsTransferTx(tx) &&
          tx.date >= weeklyBounds.start &&
          tx.date <= weeklyBounds.end
      )
      .reduce((sum, tx) => sum + tx.amount, 0)
  );

  const categoryBreakdown = computeMonthlyCategoryBreakdown(monthExpenses, workspace.categories);
  const biggestCategory = categoryBreakdown[0] ?? null;

  const budgetAlerts = evaluateBudgets(
    workspace.budgets,
    workspace.transactions,
    workspace.categories,
    safeMonthKey
  ).filter((b) => b.status !== 'ok');

  // Previous month comparison
  const prevMonthKey = shiftMonthKey(safeMonthKey, -1);
  const prevOpTx = workspace.transactions.filter(
    (tx) => !tx.loanFlow && !isSavingsTransferTx(tx) && getMonthKey(tx.date) === prevMonthKey
  );
  const prevIncome = roundInr(
    prevOpTx.filter((tx) => tx.type === 'income').reduce((sum, tx) => sum + tx.amount, 0)
  );
  const prevExpenses = roundInr(
    prevOpTx.filter((tx) => tx.type === 'expense').reduce((sum, tx) => sum + tx.amount, 0)
  );
  const expenseDelta = roundInr(totalExpenses - prevExpenses);
  const expenseDeltaPct =
    prevExpenses > 0 ? Math.round(((totalExpenses - prevExpenses) / prevExpenses) * 100) : null;

  // 6-month comparison series ending at selected monthKey
  const comparisonSeries: MonthlyComparisonPoint[] = [];
  for (let i = 5; i >= 0; i--) {
    const mk = shiftMonthKey(safeMonthKey, -i);
    const d = parseIsoDate(`${mk}-01`);
    const label = d.toLocaleDateString('en-IN', { month: 'short' });
    const txInM = workspace.transactions.filter(
      (tx) => !tx.loanFlow && !isSavingsTransferTx(tx) && getMonthKey(tx.date) === mk
    );
    const sal = roundInr(
      txInM.filter((tx) => isSalaryTransaction(tx)).reduce((s, tx) => s + tx.amount, 0)
    );
    const addInc = roundInr(
      txInM
        .filter((tx) => tx.type === 'income' && !isSalaryTransaction(tx))
        .reduce((s, tx) => s + tx.amount, 0)
    );
    const inc = roundInr(sal + addInc);
    const exp = roundInr(
      txInM.filter((tx) => tx.type === 'expense').reduce((s, tx) => s + tx.amount, 0)
    );
    comparisonSeries.push({
      monthKey: mk,
      label,
      salary: sal,
      additionalIncome: addInc,
      income: inc,
      expenses: exp,
      savings: roundInr(inc - exp),
    });
  }

  // Recurring monthly items for the selected month
  const recurringItems: RecurringMonthItem[] = workspace.subscriptions
    .filter((sub) => sub.status === 'active')
    .map((sub) => {
      const cat = workspace.categories.find((c) => c.id === sub.categoryId);
      const existingTx = isRecurringRecordedForMonth(sub, workspace.transactions, safeMonthKey);
      const markedPaid =
        Boolean(existingTx) ||
        (Array.isArray(sub.paidMonths) && sub.paidMonths.includes(safeMonthKey));
      return {
        subscription: sub,
        categoryName: cat?.name ?? 'Personal & Miscellaneous',
        categoryIcon: cat?.icon ?? '•',
        recordedInMonth: markedPaid,
        recordedTransactionId: existingTx?.id,
      };
    })
    .sort((a, b) => Number(a.recordedInMonth) - Number(b.recordedInMonth) || a.subscription.nextDueDate.localeCompare(b.subscription.nextDueDate));

  return {
    monthKey: safeMonthKey,
    monthLabel: formatMonthYearIst(safeMonthKey),
    fyLabel: getIndianFinancialYear(monthDate).label,
    carryForwardBalance,
    salaryConfig,
    salaryRecord,
    salaryReceived,
    salaryPending,
    additionalIncome,
    totalMonthlyIncome,
    totalExpenses,
    loanNetFlowInMonth,
    remainingMonthlyFunds,
    totalAvailableBalance,
    savingsAmount,
    salarySpentPct,
    salarySavedPct,
    dailySpend,
    weeklySpend,
    monthlySpend: totalExpenses,
    categoryBreakdown,
    biggestCategory,
    budgetAlerts,
    previousMonth: {
      monthKey: prevMonthKey,
      label: formatMonthYearIst(prevMonthKey),
      income: prevIncome,
      expenses: prevExpenses,
      savings: roundInr(prevIncome - prevExpenses),
      expenseDelta,
      expenseDeltaPct,
    },
    comparisonSeries,
    monthExpenses,
    monthIncome,
    recurringItems,
  };
}
