import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, ArrowUpRight, ArrowDownRight, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { NavigationView, TimeframeFilter } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  computeCategoryBreakdown,
  computeDashboardMetrics,
  computeMonthlySeries,
  daysBetween,
  evaluateBudgets,
  filterTransactionsByTimeframe,
  formatCurrency,
  formatIndianDate,
  generateFinancialInsights,
  getIndianFinancialYear,
  getIstReferenceDate,
  getTodayIstIso,
} from '../utils/finance';
import { computeLoanDashboardSummary, getLoanFlowLabel } from '../utils/loans';
import { computeMonthlyOverview, isRecurringRecordedForMonth } from '../utils/monthly';
import { FundsCorrectionModal } from './LoanModals';

interface DashboardViewProps {
  onNavigate: (view: NavigationView) => void;
  onAddTransaction: () => void;
  onAddIncome?: () => void;
}

export function DashboardView({
  onNavigate,
  onAddTransaction,
  onAddIncome,
}: DashboardViewProps) {
  const { workspace } = useFinance();
  const [timeframe, setTimeframe] = useState<TimeframeFilter>('monthly');
  const [fundsModalOpen, setFundsModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const today = useMemo(() => getIstReferenceDate(), []);
  const todayIso = useMemo(() => getTodayIstIso(), []);
  const monthKey = todayIso.slice(0, 7);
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

  const metrics = useMemo(() => {
    if (!workspace) return null;
    return computeDashboardMetrics(workspace.transactions, timeframe, today);
  }, [workspace, timeframe, today]);

  const monthlySeries = useMemo(() => {
    if (!workspace) return [];
    return computeMonthlySeries(workspace.transactions, 6, today);
  }, [workspace, today]);

  const periodTx = useMemo(() => {
    if (!workspace) return [];
    return filterTransactionsByTimeframe(workspace.transactions, timeframe, today).sort((a, b) =>
      b.date.localeCompare(a.date)
    );
  }, [workspace, timeframe, today]);

  const categoryBreakdown = useMemo(() => {
    if (!workspace) return [];
    return computeCategoryBreakdown(periodTx, workspace.categories, 'expense').slice(0, 5);
  }, [workspace, periodTx]);

  const budgetAlerts = useMemo(() => {
    if (!workspace) return [];
    return evaluateBudgets(workspace.budgets, workspace.transactions, workspace.categories, monthKey).filter(
      (b) => b.status !== 'ok'
    );
  }, [workspace, monthKey]);

  const insights = useMemo(() => {
    if (!workspace) return [];
    return generateFinancialInsights(workspace, today);
  }, [workspace, today]);

  const upcomingBills = useMemo(() => {
    if (!workspace) return [];
    return workspace.subscriptions
      .filter((s) => s.status === 'active')
      .map((s) => ({ ...s, daysUntil: daysBetween(todayIso, s.nextDueDate) }))
      .filter((s) => s.daysUntil >= -3 && s.daysUntil <= 30)
      .sort((a, b) => a.daysUntil - b.daysUntil)
      .slice(0, 4);
  }, [workspace, todayIso]);

  const loanSummary = useMemo(() => {
    if (!workspace) return null;
    return computeLoanDashboardSummary(workspace.loans ?? [], todayIso);
  }, [workspace, todayIso]);

  const monthlyOverview = useMemo(() => {
    if (!workspace) return null;
    return computeMonthlyOverview(workspace, monthKey, today);
  }, [workspace, monthKey, today]);

  if (!workspace || !metrics || !monthlyOverview) return null;

  const { currency, hideBalances, theme } = workspace.settings;
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#2A2A27' : '#ECEAE4';
  const axisColor = isDark ? '#A8A29E' : '#78716C';
  const activeTimeframeLabel = timeframes.find((t) => t.value === timeframe)?.label ?? 'Monthly';

  const recentTx = [...workspace.transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);
  const hasCashFlowData = monthlySeries.some((m) => m.income > 0 || m.expenses > 0);
  const isFreshAccount = workspace.transactions.length === 0;

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  };

  return (
    <div className="space-y-8">
      {/* Greeting & Timeframe Segmented Control */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Financial Overview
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

      {/* Budget Alert Strip (only if thresholds crossed) */}
      {budgetAlerts.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#FDE68A] dark:border-[#57421B]">
          <div className="flex items-center gap-2.5 text-sm text-[#92400E] dark:text-[#FCD34D]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>{budgetAlerts.length} budget alert{budgetAlerts.length > 1 ? 's' : ''}:</strong>{' '}
              {budgetAlerts
                .map((b) => `${b.categoryName} (${b.percentUsed}%)`)
                .join(' · ')}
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

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" data-testid="kpi-strip">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Total Available Balance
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
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(metrics.totalBalance, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E]">
            {isFreshAccount ? 'Enter opening balance or salary' : 'Synced ledger + loan cashflows'}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              {timeframe === 'monthly' ? 'Salary Received This Month' : `${activeTimeframeLabel} Income`}
            </p>
            {timeframe === 'monthly' && (
              <button
                type="button"
                onClick={() => onNavigate('monthly')}
                className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap"
              >
                Manage
              </button>
            )}
          </div>
          <p
            data-testid="kpi-income"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#15803D] dark:text-[#4ADE80]"
          >
            {formatCurrency(
              timeframe === 'monthly' ? monthlyOverview.salaryReceived : metrics.periodIncome,
              currency,
              hideBalances
            )}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] flex items-center gap-1 truncate">
            {timeframe === 'monthly' ? (
              monthlyOverview.salaryPending > 0 ? (
                <span className="text-[#92400E] dark:text-[#FCD34D]">
                  {formatCurrency(monthlyOverview.salaryPending, currency, hideBalances)} pending credit
                </span>
              ) : monthlyOverview.additionalIncome > 0 ? (
                <span>
                  + {formatCurrency(monthlyOverview.additionalIncome, currency, hideBalances)} additional income
                </span>
              ) : monthlyOverview.salaryReceived > 0 ? (
                <span>Credited to available funds</span>
              ) : (
                <span>Set monthly salary in Monthly Salary</span>
              )
            ) : metrics.incomeDeltaPct !== null ? (
              <>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80]" aria-hidden="true" />
                <span>
                  {metrics.incomeDeltaPct >= 0 ? '+' : ''}
                  {metrics.incomeDeltaPct}% vs previous period
                </span>
              </>
            ) : (
              <span>No prior period baseline</span>
            )}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            {timeframe === 'monthly' ? 'Total Spent This Month' : `${activeTimeframeLabel} Expenses`}
          </p>
          <p
            data-testid="kpi-expenses"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(metrics.periodExpenses, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] flex items-center gap-1">
            {timeframe === 'monthly' && monthlyOverview.salaryReceived > 0 ? (
              <span className="tabular-nums">
                {monthlyOverview.salarySpentPct}% of salary spent
              </span>
            ) : metrics.expenseDeltaPct !== null ? (
              <>
                <ArrowDownRight className="w-3.5 h-3.5 text-[#78716C]" aria-hidden="true" />
                <span>
                  {metrics.expenseDeltaPct >= 0 ? '+' : ''}
                  {metrics.expenseDeltaPct}% vs previous period
                </span>
              </>
            ) : (
              <span>{metrics.transactionCount} recorded entries</span>
            )}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            {timeframe === 'monthly' ? 'Remaining Monthly Funds' : 'Net Savings'}
          </p>
          <p
            data-testid="kpi-savings"
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight ${
              (timeframe === 'monthly' ? monthlyOverview.remainingMonthlyFunds : metrics.periodSavings) >= 0
                ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                : 'text-[#B91C1C] dark:text-[#FCA5A5]'
            }`}
          >
            {formatCurrency(
              timeframe === 'monthly' ? monthlyOverview.remainingMonthlyFunds : metrics.periodSavings,
              currency,
              hideBalances
            )}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] tabular-nums truncate">
            {timeframe === 'monthly'
              ? monthlyOverview.totalMonthlyIncome > 0
                ? `Savings: ${formatCurrency(monthlyOverview.savingsAmount, currency, hideBalances)} · ${monthlyOverview.salarySavedPct}% saved`
                : monthlyOverview.carryForwardBalance !== 0
                ? `Includes ${formatCurrency(monthlyOverview.carryForwardBalance, currency, hideBalances)} carry-forward`
                : 'Carries forward into next month'
              : metrics.periodIncome > 0
              ? `${metrics.savingsRate}% savings rate`
              : 'Add income to track rate'}
          </p>
        </div>
      </div>

      {/* Main Chart + Top Categories Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Six-Month Cash Flow
              </h3>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                Income vs expenses trend · Monthly totals
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#57534E] dark:text-[#A8A29E]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#15803D]" aria-hidden="true" />
                Income
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#78716C]" aria-hidden="true" />
                Expenses
              </span>
            </div>
          </div>

          {!hasCashFlowData ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-center px-4 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-dashed border-[#E7E5E0] dark:border-[#2A2A27]">
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                No cash flow data yet
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1 max-w-sm">
                Start by adding your first expense or income to see your six-month trend in INR.
              </p>
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlySeries} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#15803D" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#15803D" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#78716C" stopOpacity={0.15} />
                      <stop offset="95%" stopColor="#78716C" stopOpacity={0} />
                    </linearGradient>
                  </defs>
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
                  <Area
                    type="monotone"
                    dataKey="income"
                    name="Income"
                    stroke="#15803D"
                    strokeWidth={2}
                    fill="url(#incomeGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="expenses"
                    name="Expenses"
                    stroke={isDark ? '#A8A29E' : '#57534E'}
                    strokeWidth={2}
                    fill="url(#expenseGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Top Categories */}
        <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Top Categories
                </h3>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                  {activeTimeframeLabel} expense share
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] transition-colors"
              >
                Full analytics
              </button>
            </div>

            {categoryBreakdown.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
                  No expenses logged for this timeframe.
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
                {/* Biggest Spending Category highlight */}
                <div
                  data-testid="dashboard-biggest-category"
                  className="p-3 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#ECEAE4] dark:border-[#262623] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#78716C] dark:text-[#A8A29E]">
                      Biggest Spending Category
                    </p>
                    <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0] truncate mt-0.5">
                      {workspace.categories.find((c) => c.id === categoryBreakdown[0].categoryId)?.icon
                        ? `${workspace.categories.find((c) => c.id === categoryBreakdown[0].categoryId)?.icon} `
                        : ''}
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

                {categoryBreakdown.map((item) => {
                  const catIcon = workspace.categories.find((c) => c.id === item.categoryId)?.icon;
                  return (
                    <div key={item.categoryId} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate pr-2">
                          {catIcon ? `${catIcon} ` : ''}
                          {item.name}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-[#57534E] dark:text-[#D6D3D1] shrink-0">
                          {formatCurrency(item.amount, currency, hideBalances)} · {item.share}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${Math.max(4, item.share)}%`, backgroundColor: item.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 mt-6 border-t border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between text-xs text-[#78716C] dark:text-[#A8A29E]">
            <span>Monthly Salary & Budget</span>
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

      {/* Bottom Row: Insights & Recent Transactions + Upcoming Bills */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Transactions */}
        <section className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
              Recent Transactions
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center gap-1"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {recentTx.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                No transactions yet
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] max-w-md mx-auto">
                Start by adding your first expense, recording income, or setting your opening balance.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onAddTransaction}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Add First Expense
                </button>
                {onAddIncome && (
                  <button
                    type="button"
                    onClick={onAddIncome}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                  >
                    Log Income
                  </button>
                )}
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
              {recentTx.map((tx) => {
                const catName =
                  workspace.categories.find((c) => c.id === tx.categoryId)?.name ?? 'General';
                return (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-4 hover:bg-[#FAF9F6] dark:hover:bg-[#1F1F1C] -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        {tx.title}
                      </p>
                      <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5 truncate">
                        {tx.loanFlow ? getLoanFlowLabel(tx.loanFlow) : catName} · {formatIndianDate(tx.date)} · {tx.paymentMethod}
                        {tx.recurrence !== 'none' ? ` · ${tx.recurrence}` : ''}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-sm font-medium tabular-nums shrink-0 ${
                        tx.type === 'income'
                          ? 'text-[#15803D] dark:text-[#4ADE80]'
                          : 'text-[#1C1917] dark:text-[#F5F5F0]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatCurrency(tx.amount, currency, hideBalances)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Financial Insights & Upcoming Bills */}
        <div className="space-y-6">
          <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
            <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0] mb-4">
              Financial Insights
            </h3>
            {insights.length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                Add transactions and budgets to unlock personalized spending recommendations.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                {insights.slice(0, 3).map((item) => (
                  <div key={item.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      {item.severity === 'positive' && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80]" aria-hidden="true" />
                      )}
                      {(item.severity === 'warning' || item.severity === 'alert') && (
                        <AlertTriangle
                          className={`w-3.5 h-3.5 ${
                            item.severity === 'alert'
                              ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                              : 'text-[#B45309] dark:text-[#FBBF24]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      {item.severity === 'neutral' && (
                        <Info className="w-3.5 h-3.5 text-[#57534E] dark:text-[#A8A29E]" aria-hidden="true" />
                      )}
                      <span className="text-[#57534E] dark:text-[#A8A29E]">{item.label}</span>
                    </div>
                    <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                      {item.title}
                    </p>
                    <p className="text-xs text-[#78716C] dark:text-[#A8A29E] leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {loanSummary && (
            <section
              data-testid="dashboard-loans-card"
              className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Loans & Borrowings
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('loans')}
                  className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center gap-1"
                >
                  <span>Manage</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#ECEAE4] dark:border-[#262623]">
                  <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E]">Outstanding Debt</p>
                  <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#B91C1C] dark:text-[#FCA5A5]">
                    {formatCurrency(loanSummary.totalOutstandingDebt, currency, hideBalances)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#ECEAE4] dark:border-[#262623]">
                  <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E]">Receivables</p>
                  <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                    {formatCurrency(loanSummary.totalReceivablesPending, currency, hideBalances)}
                  </p>
                </div>
              </div>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                {(workspace.loans ?? []).length === 0
                  ? 'No loans or borrowings recorded yet.'
                  : loanSummary.overdueCount > 0
                  ? `${loanSummary.overdueCount} overdue · ${loanSummary.upcomingDue.length} upcoming repayments`
                  : loanSummary.upcomingDue.length > 0
                  ? `${loanSummary.upcomingDue.length} upcoming due date${loanSummary.upcomingDue.length > 1 ? 's' : ''} tracked`
                  : `${loanSummary.activeDebtCount + loanSummary.activeReceivableCount} active loans · no due dates soon`}
              </p>
            </section>
          )}

          <section
            data-testid="dashboard-recurring-card"
            className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Upcoming Recurring Payments
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('monthly')}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                Manage
              </button>
            </div>
            {upcomingBills.length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                No recurring payments due in the next 30 days.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                {upcomingBills.map((sub) => {
                  const cat = workspace.categories.find((c) => c.id === sub.categoryId);
                  const recordedThisMonth = Boolean(
                    isRecurringRecordedForMonth(sub, workspace.transactions, monthKey)
                  );
                  return (
                    <div key={sub.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                          {cat?.icon ? `${cat.icon} ` : ''}
                          {sub.name}
                        </p>
                        <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                          {recordedThisMonth
                            ? 'Recorded this month'
                            : sub.daysUntil < 0
                            ? `Overdue by ${Math.abs(sub.daysUntil)}d`
                            : sub.daysUntil === 0
                            ? 'Due today'
                            : `Due in ${sub.daysUntil}d`}{' '}
                          · {sub.autoPay ? 'Auto-pay' : 'Manual'}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0] shrink-0">
                        {formatCurrency(sub.amount, currency, hideBalances)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
      <FundsCorrectionModal
        open={fundsModalOpen}
        currentAvailableFunds={metrics.totalBalance}
        onClose={() => setFundsModalOpen(false)}
        onSuccess={showNotice}
        title={isFreshAccount ? 'Set Opening Balance' : 'Adjust Available Funds'}
        defaultReason={isFreshAccount ? 'Opening Balance' : ''}
        submitLabel={isFreshAccount ? 'Save Opening Balance' : 'Apply Adjustment'}
      />
    </div>
  );
}
