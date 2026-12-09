import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { NavigationView, TimeframeFilter, Transaction } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  formatCurrency,
  formatIndianDate,
  formatMonthYearIst,
  getIndianFinancialYear,
  getIstReferenceDate,
  getTodayIstIso,
} from '../utils/finance';
import { getLoanFlowLabel } from '../utils/loans';
import { computeUnifiedDashboard, isSavingsTransferTransaction } from '../utils/sync';
import { FundsCorrectionModal } from './LoanModals';

interface DashboardViewProps {
  onNavigate: (view: NavigationView) => void;
  onAddTransaction: () => void;
  onAddIncome?: () => void;
  onEditTransaction?: (tx: Transaction) => void;
}

export function DashboardView({
  onNavigate,
  onAddTransaction,
  onAddIncome,
  onEditTransaction,
}: DashboardViewProps) {
  const { workspace, deleteTransaction } = useFinance();
  const [timeframe, setTimeframe] = useState<TimeframeFilter>('monthly');
  const [fundsModalOpen, setFundsModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const today = useMemo(() => getIstReferenceDate(), []);
  const todayIso = useMemo(() => getTodayIstIso(), []);
  const currentFy = useMemo(() => getIndianFinancialYear(todayIso), [todayIso]);

  const timeframes: { value: TimeframeFilter; label: string }[] = useMemo(
    () => [
      { value: 'daily', label: 'Daily' },
      { value: 'weekly', label: 'Weekly' },
      { value: 'monthly', label: 'Monthly' },
      { value: 'fy', label: currentFy.label },
    ],
    [currentFy.label]
  );

  const dashboard = useMemo(() => {
    if (!workspace) return null;
    return computeUnifiedDashboard(workspace, timeframe, today);
  }, [workspace, timeframe, today]);

  if (!workspace || !dashboard) return null;

  const { currency, hideBalances, theme } = workspace.settings;
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#2A2A27' : '#ECEAE4';
  const axisColor = isDark ? '#A8A29E' : '#78716C';
  const activeTimeframeLabel = timeframes.find((t) => t.value === timeframe)?.label ?? 'Monthly';
  const currentMonthLabel = formatMonthYearIst(dashboard.monthKey);

  const {
    kpis,
    timeframeMetrics,
    monthlySeries,
    categoryBreakdown,
    recentTransactions,
    upcomingObligations,
    budgetProgress,
    savingsProgress,
    monthlySummary,
  } = dashboard;

  const hasChartData = monthlySeries.some((m) => m.income > 0 || m.expenses > 0);
  const isFreshAccount = workspace.transactions.length === 0;
  const budgetAlerts = budgetProgress.evaluations.filter((b) => b.status !== 'ok');

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const handleDeleteRecent = (tx: Transaction) => {
    deleteTransaction(tx.id);
    showNotice(`Deleted "${tx.title}" and recalculated all balances.`);
  };

  return (
    <div className="space-y-8">
      {/* Header & Timeframe Segmented Control */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Financial Control Panel
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1 font-mono tabular-nums">
            {workspace.profile.name} · {formatIndianDate(todayIso)} (IST) · {currentFy.label}
          </p>
        </div>

        <div
          role="group"
          aria-label="Dashboard timeframe filter"
          className="inline-flex items-center p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#1F1F1C] self-start sm:self-auto"
        >
          {timeframes.map((tf) => (
            <button
              key={tf.value}
              type="button"
              onClick={() => setTimeframe(tf.value)}
              aria-pressed={timeframe === tf.value}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                timeframe === tf.value
                  ? 'bg-white dark:bg-[#2E2E2A] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Budget Alert Strip (only shown when thresholds crossed) */}
      {budgetAlerts.length > 0 && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#FDE68A] dark:border-[#57421B]"
        >
          <div className="flex items-center gap-2.5 text-sm text-[#92400E] dark:text-[#FCD34D]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>
                {budgetAlerts.length} budget alert{budgetAlerts.length > 1 ? 's' : ''}:
              </strong>{' '}
              {budgetAlerts.map((b) => `${b.categoryName} (${b.percentUsed}%)`).join(' · ')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('budgets')}
            className="text-xs font-medium text-[#92400E] dark:text-[#FCD34D] underline underline-offset-4 hover:opacity-80 self-start sm:self-auto whitespace-nowrap"
          >
            Review Budgets
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-[#F0FDF4] dark:bg-[#13261A] border border-[#BBF7D0] dark:border-[#214D30] text-xs text-[#15803D] dark:text-[#4ADE80] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* 8-Metric Real-Time Financial KPI Grid (2 rows × 4 columns) */}
      <div
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        data-testid="kpi-strip"
      >
        {/* 1. Available Balance */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Available Balance
            </p>
            <button
              type="button"
              onClick={() => setFundsModalOpen(true)}
              className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
            >
              {isFreshAccount ? 'Set opening balance' : 'Adjust funds'}
            </button>
          </div>
          <p
            data-testid="kpi-balance"
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight ${
              kpis.availableBalance >= 0
                ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                : 'text-[#B91C1C] dark:text-[#FCA5A5]'
            }`}
          >
            {formatCurrency(kpis.availableBalance, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] truncate">
            {isFreshAccount ? 'Actual money across all funds' : 'Live ledger + loans + savings sync'}
          </p>
        </div>

        {/* 2. Monthly Salary */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Monthly Salary
            </p>
            <button
              type="button"
              onClick={() => onNavigate('monthly')}
              className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
            >
              Manage
            </button>
          </div>
          <p
            data-testid="kpi-salary"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#15803D] dark:text-[#4ADE80]"
          >
            {formatCurrency(kpis.monthlySalary, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] truncate">
            {kpis.salaryPending > 0 ? (
              <span className="text-[#92400E] dark:text-[#FCD34D]">
                {formatCurrency(kpis.salaryPending, currency, hideBalances)} pending credit
              </span>
            ) : kpis.monthlySalary > 0 ? (
              `Received in ${currentMonthLabel}`
            ) : (
              'No salary received this month'
            )}
          </p>
        </div>

        {/* 3. Additional Income */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Additional Income
            </p>
            {onAddIncome && (
              <button
                type="button"
                onClick={onAddIncome}
                className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
              >
                Add income
              </button>
            )}
          </div>
          <p
            data-testid="kpi-additional-income"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#15803D] dark:text-[#4ADE80]"
          >
            {formatCurrency(kpis.additionalIncome, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] tabular-nums truncate">
            {kpis.additionalIncome > 0
              ? `Total month income: ${formatCurrency(monthlySummary.totalIncome, currency, hideBalances)}`
              : 'Bonuses, freelance & other earnings'}
          </p>
        </div>

        {/* 4. Total Expenses */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              {timeframe === 'monthly' ? 'Total Expenses' : `${activeTimeframeLabel} Expenses`}
            </p>
            <button
              type="button"
              onClick={onAddTransaction}
              className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
            >
              Add expense
            </button>
          </div>
          <p
            data-testid="kpi-expenses"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(
              timeframe === 'monthly' ? kpis.totalExpenses : timeframeMetrics.periodExpenses,
              currency,
              hideBalances
            )}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] tabular-nums truncate">
            {timeframe === 'monthly' && kpis.monthlySalary > 0
              ? `${monthlySummary.salarySpentPct}% of monthly salary spent`
              : `${timeframeMetrics.transactionCount} operating entries`}
          </p>
        </div>

        {/* 5. Remaining Monthly Funds */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            Remaining Monthly Funds
          </p>
          <p
            data-testid="kpi-remaining-funds"
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight ${
              kpis.remainingMonthlyFunds >= 0
                ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                : 'text-[#B91C1C] dark:text-[#FCA5A5]'
            }`}
          >
            {formatCurrency(kpis.remainingMonthlyFunds, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] tabular-nums truncate">
            {monthlySummary.carryForwardBalance !== 0
              ? `Includes ${formatCurrency(monthlySummary.carryForwardBalance, currency, hideBalances)} carried forward`
              : 'Income & opening funds minus outflows'}
          </p>
        </div>

        {/* 6. Total Savings */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Total Savings
            </p>
            <button
              type="button"
              onClick={() => onNavigate('goals')}
              className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
            >
              Goals
            </button>
          </div>
          <p
            data-testid="kpi-total-savings"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(kpis.totalSavings, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] tabular-nums truncate">
            {savingsProgress.items.length > 0
              ? `${savingsProgress.items.length} goal${savingsProgress.items.length > 1 ? 's' : ''} · ${kpis.savingsProgressPct}% of target`
              : 'Allocated across savings goals'}
          </p>
        </div>

        {/* 7. Outstanding Loans */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Outstanding Loans
            </p>
            <button
              type="button"
              onClick={() => onNavigate('loans')}
              className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
            >
              Manage
            </button>
          </div>
          <p
            data-testid="kpi-outstanding-loans"
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight ${
              kpis.outstandingLoans > 0
                ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                : 'text-[#1C1917] dark:text-[#F5F5F0]'
            }`}
          >
            {formatCurrency(kpis.outstandingLoans, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] truncate">
            {kpis.activeDebtCount > 0
              ? `${kpis.activeDebtCount} active loan${kpis.activeDebtCount > 1 ? 's' : ''} owed`
              : 'No outstanding debt'}
          </p>
        </div>

        {/* 8. Money to Receive */}
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Money to Receive
            </p>
            <button
              type="button"
              onClick={() => onNavigate('loans')}
              className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
            >
              Track
            </button>
          </div>
          <p
            data-testid="kpi-money-to-receive"
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight ${
              kpis.moneyToReceive > 0
                ? 'text-[#15803D] dark:text-[#4ADE80]'
                : 'text-[#1C1917] dark:text-[#F5F5F0]'
            }`}
          >
            {formatCurrency(kpis.moneyToReceive, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] truncate">
            {kpis.activeReceivableCount > 0
              ? `${kpis.activeReceivableCount} pending receivable${kpis.activeReceivableCount > 1 ? 's' : ''}`
              : 'No pending receivables'}
          </p>
        </div>
      </div>

      {/* Row 2: Monthly Income vs Expenses Chart + Category-Wise Spending Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section
          data-testid="dashboard-income-expense-chart"
          className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div>
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Monthly Income vs Expenses
              </h3>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                Six-month operating cash flow · Excludes loan principal & savings transfers
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#57534E] dark:text-[#A8A29E]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#15803D]" aria-hidden="true" />
                Income
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#44403C] dark:bg-[#A8A29E]" aria-hidden="true" />
                Expenses
              </span>
            </div>
          </div>

          {!hasChartData ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-center px-4 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-dashed border-[#E7E5E0] dark:border-[#2A2A27]">
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                No monthly cash flow data yet
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1 max-w-sm">
                Record your salary or log your first expense to compare monthly income and spending in INR.
              </p>
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: axisColor, fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatCurrency(Number(v), currency, hideBalances, true)}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(28,25,23,0.04)' }}
                    contentStyle={{
                      backgroundColor: isDark ? '#1A1A18' : '#FFFFFF',
                      borderColor: isDark ? '#2A2A27' : '#E7E5E0',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: isDark ? '#F5F5F0' : '#1C1917',
                    }}
                    formatter={(value: unknown) =>
                      formatCurrency(Number(value ?? 0), currency, hideBalances)
                    }
                  />
                  <Bar
                    dataKey="income"
                    name="Income"
                    fill="#15803D"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={30}
                  />
                  <Bar
                    dataKey="expenses"
                    name="Expenses"
                    fill={isDark ? '#A8A29E' : '#44403C'}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={30}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Category-Wise Spending Breakdown */}
        <section
          data-testid="dashboard-category-breakdown"
          className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Category-Wise Spending
                </h3>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                  {activeTimeframeLabel} expense breakdown
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] transition-colors whitespace-nowrap"
              >
                Full analytics
              </button>
            </div>

            {categoryBreakdown.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
                  No expenses logged for this period.
                </p>
                <button
                  type="button"
                  onClick={onAddTransaction}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Log Expense
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  data-testid="dashboard-biggest-category"
                  className="pb-3 border-b border-[#ECEAE4] dark:border-[#262623] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#78716C] dark:text-[#A8A29E]">
                      Biggest Spending Category
                    </p>
                    <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0] truncate mt-0.5">
                      {categoryBreakdown[0].icon ? `${categoryBreakdown[0].icon} ` : ''}
                      {categoryBreakdown[0].name}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-sm font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                      {formatCurrency(categoryBreakdown[0].amount, currency, hideBalances)}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#78716C] dark:text-[#A8A29E]">
                      {categoryBreakdown[0].share}% of spend
                    </p>
                  </div>
                </div>

                {categoryBreakdown.slice(0, 5).map((item) => (
                  <div key={item.categoryId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate pr-2">
                        {item.icon ? `${item.icon} ` : ''}
                        {item.name}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[#57534E] dark:text-[#D6D3D1] shrink-0">
                        {formatCurrency(item.amount, currency, hideBalances)} · {item.share}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(4, item.share)}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 mt-6 border-t border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between text-xs text-[#78716C] dark:text-[#A8A29E]">
            <span>Monthly Salary & Categories</span>
            <button
              type="button"
              onClick={() => onNavigate('monthly')}
              className="font-medium text-[#1C1917] dark:text-[#F5F5F0] hover:underline flex items-center gap-1"
            >
              <span>Open Monthly View</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      {/* Row 3: Monthly Budget Progress + Savings Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Monthly Budget Progress */}
        <section
          data-testid="dashboard-budget-progress"
          className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-5">
              <div>
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Monthly Budget Progress
                </h3>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                  {currentMonthLabel} category spending limits
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('budgets')}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center gap-1 whitespace-nowrap"
              >
                <span>Manage budgets</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {budgetProgress.evaluations.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                  No monthly budgets configured yet
                </p>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] max-w-sm mx-auto">
                  Set monthly limits for Rent, Food, Groceries, or Utilities to monitor live utilization here.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('budgets')}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                >
                  Set Monthly Budgets
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="pb-3 border-b border-[#ECEAE4] dark:border-[#262623]">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-[#57534E] dark:text-[#A8A29E]">
                      Overall Budget Used ({budgetProgress.overallPct}%)
                    </span>
                    <span className="font-mono tabular-nums font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                      {formatCurrency(budgetProgress.totalSpent, currency, hideBalances)} /{' '}
                      {formatCurrency(budgetProgress.totalLimit, currency, hideBalances)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        budgetProgress.overallPct >= 100
                          ? 'bg-[#B91C1C]'
                          : budgetProgress.overallPct >= 80
                          ? 'bg-[#B45309]'
                          : 'bg-[#15803D]'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(2, budgetProgress.overallPct))}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-3.5">
                  {budgetProgress.evaluations.slice(0, 4).map((item) => {
                    const catIcon = workspace.categories.find(
                      (c) => c.id === item.budget.categoryId
                    )?.icon;
                    return (
                      <div key={item.budget.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                            {catIcon ? `${catIcon} ` : ''}
                            {item.categoryName}
                          </span>
                          <span className="font-mono tabular-nums text-[#57534E] dark:text-[#D6D3D1] shrink-0">
                            {formatCurrency(item.spent, currency, hideBalances)} /{' '}
                            {formatCurrency(item.budget.monthlyLimit, currency, hideBalances)} ·{' '}
                            <span
                              className={
                                item.status === 'exceeded'
                                  ? 'text-[#B91C1C] dark:text-[#FCA5A5] font-semibold'
                                  : item.status === 'warning'
                                  ? 'text-[#B45309] dark:text-[#FBBF24] font-semibold'
                                  : 'text-[#15803D] dark:text-[#4ADE80]'
                              }
                            >
                              {item.percentUsed}%{' '}
                              {item.status === 'exceeded'
                                ? 'Exceeded'
                                : item.status === 'warning'
                                ? 'Near limit'
                                : 'On track'}
                            </span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              item.status === 'exceeded'
                                ? 'bg-[#B91C1C]'
                                : item.status === 'warning'
                                ? 'bg-[#B45309]'
                                : 'bg-[#15803D]'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(2, item.percentUsed))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Savings Progress */}
        <section
          data-testid="dashboard-savings-progress"
          className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-5">
              <div>
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Savings Progress
                </h3>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                  Allocated funds across personal savings goals
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('goals')}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center gap-1 whitespace-nowrap"
              >
                <span>Manage goals</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {savingsProgress.items.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                  No savings goals created yet
                </p>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] max-w-sm mx-auto">
                  Create goals for an Emergency Fund, Travel, or Investments to track live savings allocations.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('goals')}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                >
                  Create Savings Goal
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="pb-3 border-b border-[#ECEAE4] dark:border-[#262623]">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-[#57534E] dark:text-[#A8A29E]">
                      Combined Progress ({savingsProgress.overallPct}%)
                    </span>
                    <span className="font-mono tabular-nums font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                      {formatCurrency(savingsProgress.totalSaved, currency, hideBalances)} /{' '}
                      {formatCurrency(savingsProgress.totalTarget, currency, hideBalances)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(2, savingsProgress.overallPct))}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-3.5">
                  {savingsProgress.items.slice(0, 4).map(({ goal, percent }) => (
                    <div key={goal.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                          {goal.name}
                        </span>
                        <span className="font-mono tabular-nums text-[#57534E] dark:text-[#D6D3D1] shrink-0">
                          {formatCurrency(goal.currentAmount, currency, hideBalances)} /{' '}
                          {formatCurrency(goal.targetAmount, currency, hideBalances)} · {percent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.max(2, percent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Row 4: Recent Transactions + Monthly Financial Summary & Upcoming Bills/Loans */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Transactions (with live Edit/Delete recalculation) */}
        <section
          data-testid="dashboard-recent-transactions"
          className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Recent Transactions
              </h3>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                Every addition, edit, or deletion recalculates all balances automatically
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center gap-1 whitespace-nowrap"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                No transactions yet
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] max-w-md mx-auto">
                Start by recording your monthly salary, adding your first expense, or setting your opening balance.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onAddTransaction}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Add First Expense
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('monthly')}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                >
                  Record Salary
                </button>
                <button
                  type="button"
                  onClick={() => setFundsModalOpen(true)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                >
                  Set Opening Balance
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
              {recentTransactions.map((tx) => {
                const cat = workspace.categories.find((c) => c.id === tx.categoryId);
                const isSavings = isSavingsTransferTransaction(tx);
                const label = tx.loanFlow
                  ? getLoanFlowLabel(tx.loanFlow)
                  : isSavings
                  ? 'Savings Allocation'
                  : cat
                  ? `${cat.icon ? `${cat.icon} ` : ''}${cat.name}`
                  : 'General';
                const isLoanLinked = Boolean(tx.loanId);

                return (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] dark:hover:bg-[#1F1F1C] -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        {tx.title}
                      </p>
                      <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5 truncate">
                        {label} · {formatIndianDate(tx.date)} · {tx.paymentMethod}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-mono text-sm font-medium tabular-nums ${
                          tx.type === 'income'
                            ? 'text-[#15803D] dark:text-[#4ADE80]'
                            : 'text-[#1C1917] dark:text-[#F5F5F0]'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatCurrency(tx.amount, currency, hideBalances)}
                      </span>

                      {isLoanLinked ? (
                        <button
                          type="button"
                          onClick={() => onNavigate('loans')}
                          className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-2 whitespace-nowrap ml-1"
                        >
                          Loans
                        </button>
                      ) : (
                        <div className="flex items-center gap-0.5 ml-1">
                          {onEditTransaction && (
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`Edit transaction ${tx.title}`}
                              className="p-1.5 rounded-md text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#ECEAE4] dark:hover:bg-[#2A2A27]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteRecent(tx)}
                            aria-label={`Delete transaction ${tx.title}`}
                            className="p-1.5 rounded-md text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Monthly Financial Summary + Upcoming Bills & Loan Repayments */}
        <div className="space-y-6">
          {/* Monthly Financial Summary */}
          <section
            data-testid="dashboard-monthly-summary"
            className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Monthly Financial Summary
                </h3>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                  {currentMonthLabel} balance reconciliation
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] whitespace-nowrap"
              >
                Reports
              </button>
            </div>

            <dl className="divide-y divide-[#ECEAE4] dark:divide-[#262623] text-xs">
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#57534E] dark:text-[#A8A29E]">Opening / Carried Forward</dt>
                <dd className="font-mono tabular-nums font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                  {formatCurrency(monthlySummary.carryForwardBalance, currency, hideBalances)}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#57534E] dark:text-[#A8A29E]">+ Monthly Salary Received</dt>
                <dd className="font-mono tabular-nums font-medium text-[#15803D] dark:text-[#4ADE80]">
                  +{formatCurrency(monthlySummary.salaryReceived, currency, hideBalances)}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#57534E] dark:text-[#A8A29E]">+ Additional Income</dt>
                <dd className="font-mono tabular-nums font-medium text-[#15803D] dark:text-[#4ADE80]">
                  +{formatCurrency(monthlySummary.additionalIncome, currency, hideBalances)}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#57534E] dark:text-[#A8A29E]">− Total Expenses</dt>
                <dd className="font-mono tabular-nums font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                  -{formatCurrency(monthlySummary.totalExpenses, currency, hideBalances)}
                </dd>
              </div>
              {monthlySummary.savingsAllocatedInMonth > 0 && (
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[#57534E] dark:text-[#A8A29E]">− Savings Transfers</dt>
                  <dd className="font-mono tabular-nums font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                    -{formatCurrency(monthlySummary.savingsAllocatedInMonth, currency, hideBalances)}
                  </dd>
                </div>
              )}
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#57534E] dark:text-[#A8A29E]">± Loans & Fund Adjustments</dt>
                <dd
                  className={`font-mono tabular-nums font-medium ${
                    monthlySummary.loanNetFlowInMonth > 0
                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                      : monthlySummary.loanNetFlowInMonth < 0
                      ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                      : 'text-[#57534E] dark:text-[#A8A29E]'
                  }`}
                >
                  {monthlySummary.loanNetFlowInMonth >= 0 ? '+' : ''}
                  {formatCurrency(monthlySummary.loanNetFlowInMonth, currency, hideBalances)}
                </dd>
              </div>
              <div className="pt-3 pb-1 flex items-center justify-between gap-2 text-sm">
                <dt className="font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Remaining Monthly Funds
                </dt>
                <dd
                  className={`font-mono tabular-nums font-semibold ${
                    monthlySummary.remainingMonthlyFunds >= 0
                      ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                      : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                  }`}
                >
                  {formatCurrency(monthlySummary.remainingMonthlyFunds, currency, hideBalances)}
                </dd>
              </div>
            </dl>

            <div className="pt-2 border-t border-[#ECEAE4] dark:border-[#262623] flex items-center justify-between text-[11px] text-[#78716C] dark:text-[#A8A29E] tabular-nums">
              <span>
                Net Monthly Surplus:{' '}
                <strong className="font-mono text-[#1C1917] dark:text-[#F5F5F0]">
                  {formatCurrency(monthlySummary.netMonthlySavings, currency, hideBalances)}
                </strong>
              </span>
              <span>
                {monthlySummary.salaryReceived > 0
                  ? `${monthlySummary.salarySavedPct}% salary saved`
                  : '0% salary saved'}
              </span>
            </div>
          </section>

          {/* Upcoming Bills & Loan Repayments */}
          <section
            data-testid="dashboard-upcoming-obligations"
            className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]"
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Upcoming Bills & Loans
              </h3>
              <div className="flex items-center gap-3 text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">
                <button
                  type="button"
                  onClick={() => onNavigate('subscriptions')}
                  className="hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                >
                  Bills
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('loans')}
                  className="hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                >
                  Loans
                </button>
              </div>
            </div>

            {upcomingObligations.length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                No upcoming bills or loan repayments due in the next 30 days.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                {upcomingObligations.map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        {item.icon ? `${item.icon} ` : ''}
                        {item.title}
                      </p>
                      <p className="text-xs text-[#78716C] dark:text-[#A8A29E] truncate">
                        {item.isRecordedThisMonth ? (
                          <span className="text-[#15803D] dark:text-[#4ADE80]">
                            Recorded this month
                          </span>
                        ) : item.isOverdue ? (
                          <span className="text-[#B91C1C] dark:text-[#FCA5A5] font-medium">
                            Overdue by {Math.abs(item.daysUntil)}d
                          </span>
                        ) : item.daysUntil === 0 ? (
                          'Due today'
                        ) : (
                          `Due ${formatIndianDate(item.dueDate)} (${item.daysUntil}d)`
                        )}{' '}
                        · {item.subtitle}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-sm font-medium tabular-nums shrink-0 ${
                        item.kind === 'loan' && item.loanDirection === 'lent'
                          ? 'text-[#15803D] dark:text-[#4ADE80]'
                          : 'text-[#1C1917] dark:text-[#F5F5F0]'
                      }`}
                    >
                      {item.kind === 'loan' && item.loanDirection === 'lent' ? '+' : ''}
                      {formatCurrency(item.amount, currency, hideBalances)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <FundsCorrectionModal
        open={fundsModalOpen}
        currentAvailableFunds={kpis.availableBalance}
        onClose={() => setFundsModalOpen(false)}
        onSuccess={showNotice}
        title={isFreshAccount ? 'Set Opening Balance' : 'Adjust Available Funds'}
        defaultReason={isFreshAccount ? 'Opening Balance' : ''}
        submitLabel={isFreshAccount ? 'Save Opening Balance' : 'Apply Adjustment'}
      />
    </div>
  );
}
