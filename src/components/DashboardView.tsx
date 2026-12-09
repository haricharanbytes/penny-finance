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

interface DashboardViewProps {
  onNavigate: (view: NavigationView) => void;
  onAddTransaction: () => void;
}

export function DashboardView({ onNavigate, onAddTransaction }: DashboardViewProps) {
  const { workspace } = useFinance();
  const [timeframe, setTimeframe] = useState<TimeframeFilter>('monthly');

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

  if (!workspace || !metrics) return null;

  const { currency, hideBalances, theme } = workspace.settings;
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#2A2A27' : '#ECEAE4';
  const axisColor = isDark ? '#A8A29E' : '#78716C';
  const activeTimeframeLabel = timeframes.find((t) => t.value === timeframe)?.label ?? 'Monthly';

  const recentTx = [...workspace.transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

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

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" data-testid="kpi-strip">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">Total Balance</p>
          <p
            data-testid="kpi-balance"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(metrics.totalBalance, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E]">
            All-time net ledger position
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            {activeTimeframeLabel} Income
          </p>
          <p
            data-testid="kpi-income"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#15803D] dark:text-[#4ADE80]"
          >
            {formatCurrency(metrics.periodIncome, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] flex items-center gap-1">
            {metrics.incomeDeltaPct !== null ? (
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
            {activeTimeframeLabel} Expenses
          </p>
          <p
            data-testid="kpi-expenses"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(metrics.periodExpenses, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] flex items-center gap-1">
            {metrics.expenseDeltaPct !== null ? (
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
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">Net Savings</p>
          <p
            data-testid="kpi-savings"
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight ${
              metrics.periodSavings >= 0
                ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                : 'text-[#B91C1C] dark:text-[#FCA5A5]'
            }`}
          >
            {formatCurrency(metrics.periodSavings, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] tabular-nums">
            {metrics.periodIncome > 0 ? `${metrics.savingsRate}% savings rate` : 'Add income to track rate'}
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
                {categoryBreakdown.map((item) => (
                  <div key={item.categoryId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate pr-2">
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
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 mt-6 border-t border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between text-xs text-[#78716C] dark:text-[#A8A29E]">
            <span>Active savings goals</span>
            <button
              type="button"
              onClick={() => onNavigate('goals')}
              className="font-medium text-[#1C1917] dark:text-[#F5F5F0] hover:underline flex items-center gap-1"
            >
              <span>{workspace.goals.length} goals tracked</span>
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
              <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
                Your transaction ledger is empty. Add your first expense or income entry to get started.
              </p>
              <button
                type="button"
                onClick={onAddTransaction}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
              >
                Add First Transaction
              </button>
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
                        {catName} · {formatIndianDate(tx.date)} · {tx.paymentMethod}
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

          <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Upcoming Bills
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('subscriptions')}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                Manage
              </button>
            </div>
            {upcomingBills.length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                No bills due in the next 30 days.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                {upcomingBills.map((sub) => (
                  <div key={sub.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        {sub.name}
                      </p>
                      <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                        {sub.daysUntil < 0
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
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
