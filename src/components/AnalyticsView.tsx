import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  computeCategoryBreakdown,
  computeFinancialYearSeries,
  computeMonthlySeries,
  formatCurrency,
  generateFinancialInsights,
  getIndianFinancialYear,
  getIstReferenceDate,
  getTodayIstIso,
} from '../utils/finance';

type AnalyticsWindow = '6m' | 'fy' | '12m';

export function AnalyticsView() {
  const { workspace } = useFinance();
  const [windowMode, setWindowMode] = useState<AnalyticsWindow>('6m');

  const today = useMemo(() => getIstReferenceDate(), []);
  const currentFy = useMemo(() => getIndianFinancialYear(getTodayIstIso()), []);

  const monthlySeries = useMemo(() => {
    if (!workspace) return [];
    if (windowMode === 'fy') {
      return computeFinancialYearSeries(workspace.transactions, currentFy.startYear);
    }
    return computeMonthlySeries(workspace.transactions, windowMode === '12m' ? 12 : 6, today);
  }, [workspace, windowMode, today, currentFy.startYear]);

  const expenseBreakdown = useMemo(() => {
    if (!workspace) return [];
    const cutoffKeys = new Set(monthlySeries.map((m) => m.monthKey));
    const inWindow = workspace.transactions.filter((tx) => cutoffKeys.has(tx.date.slice(0, 7)));
    return computeCategoryBreakdown(inWindow, workspace.categories, 'expense');
  }, [workspace, monthlySeries]);

  const incomeBreakdown = useMemo(() => {
    if (!workspace) return [];
    const cutoffKeys = new Set(monthlySeries.map((m) => m.monthKey));
    const inWindow = workspace.transactions.filter((tx) => cutoffKeys.has(tx.date.slice(0, 7)));
    return computeCategoryBreakdown(inWindow, workspace.categories, 'income');
  }, [workspace, monthlySeries]);

  const insights = useMemo(() => {
    if (!workspace) return [];
    return generateFinancialInsights(workspace, today);
  }, [workspace, today]);

  if (!workspace) return null;

  const { currency, hideBalances, theme } = workspace.settings;
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#2A2A27' : '#ECEAE4';
  const axisColor = isDark ? '#A8A29E' : '#78716C';

  const totalIncome = monthlySeries.reduce((s, m) => s + m.income, 0);
  const totalExpenses = monthlySeries.reduce((s, m) => s + m.expenses, 0);
  const activeMonths = monthlySeries.filter((m) => m.income > 0 || m.expenses > 0).length || 1;
  const avgMonthlySpend = totalExpenses / activeMonths;
  const avgSavingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 100) : 0;

  const windowLabel =
    windowMode === 'fy'
      ? currentFy.label
      : windowMode === '12m'
      ? '12-Month'
      : '6-Month';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Analytics & Spending Habits
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Compare monthly income against spending across rolling periods or Indian Financial Year (Apr–Mar).
          </p>
        </div>

        <div
          role="group"
          aria-label="Analytics range"
          className="inline-flex p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#1F1F1C] self-start sm:self-auto"
        >
          {([
            { id: '6m', label: 'Last 6 Months' },
            { id: 'fy', label: currentFy.label },
            { id: '12m', label: 'Last 12 Months' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setWindowMode(opt.id)}
              aria-pressed={windowMode === opt.id}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                windowMode === opt.id
                  ? 'bg-white dark:bg-[#2E2E2A] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">{windowLabel} Income</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]">
            {formatCurrency(totalIncome, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">{windowLabel} Expenses</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(totalExpenses, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Avg. Monthly Spend</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(avgMonthlySpend, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Avg. Savings Rate</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {avgSavingsRate}%
          </p>
        </div>
      </div>

      {/* Income vs Expenses Monthly Bar Comparison */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
          <div>
            <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
              Income vs Expenses Comparison
            </h3>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
              {windowMode === 'fy'
                ? `April to March monthly totals · ${currentFy.label}`
                : `Monthly totals · ${windowLabel}`}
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

        {totalIncome === 0 && totalExpenses === 0 ? (
          <div className="h-[290px] flex flex-col items-center justify-center text-center px-4 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-dashed border-[#E7E5E0] dark:border-[#2A2A27]">
            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
              No transactions yet
            </p>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1 max-w-sm">
              Start by adding your first expense or income to compare monthly cash flow.
            </p>
          </div>
        ) : (
          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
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
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}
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
                <Bar dataKey="income" name="Income" fill="#15803D" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar
                  dataKey="expenses"
                  name="Expenses"
                  fill={isDark ? '#A8A29E' : '#44403C'}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Spending Distribution Donut + Income Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Expense Breakdown
          </h3>
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5 mb-4">
            Share of total spending by category
          </p>

          {expenseBreakdown.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#78716C] dark:text-[#A8A29E]">
              No expenses recorded in this window.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseBreakdown}
                      dataKey="amount"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={86}
                      paddingAngle={2}
                    >
                      {expenseBreakdown.map((entry) => (
                        <Cell key={entry.categoryId} fill={entry.color} stroke="none" />
                      ))}
                    </Pie>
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
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2.5">
                {expenseBreakdown.slice(0, 6).map((row) => (
                  <div key={row.categoryId} className="flex items-center justify-between text-xs gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: row.color }}
                        aria-hidden="true"
                      />
                      <span className="text-[#1C1917] dark:text-[#F5F5F0] truncate">{row.name}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#57534E] dark:text-[#D6D3D1] shrink-0">
                      {formatCurrency(row.amount, currency, hideBalances)} (
                      {row.share === 0 && row.amount > 0 ? '<1' : row.share}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Income Mix & Smart Recommendations */}
        <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col justify-between space-y-6">
          <div>
            <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
              Income Sources
            </h3>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5 mb-4">
              Earnings mix across salary, freelance, and investments
            </p>

            {incomeBreakdown.length === 0 ? (
              <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
                No income entries in this window.
              </p>
            ) : (
              <div className="space-y-3">
                {incomeBreakdown.map((item) => (
                  <div key={item.categoryId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                        {item.name}
                      </span>
                      <span className="font-mono tabular-nums text-[#57534E] dark:text-[#D6D3D1]">
                        {formatCurrency(item.amount, currency, hideBalances)} ·{' '}
                        {item.share === 0 && item.amount > 0 ? '<1' : item.share}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(4, item.share)}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#E7E5E0] dark:border-[#2A2A27]">
            <h4 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0] mb-3">
              Spending Recommendations
            </h4>
            {insights.length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                Add transactions and budgets to generate personalized INR spending recommendations.
              </p>
            ) : (
              <div className="space-y-3">
                {insights.map((ins) => (
                  <div key={ins.id} className="flex items-start gap-2.5 text-xs">
                    {ins.severity === 'positive' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#15803D] dark:text-[#4ADE80] shrink-0 mt-0.5" aria-hidden="true" />
                    ) : ins.severity === 'alert' || ins.severity === 'warning' ? (
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          ins.severity === 'alert'
                            ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                            : 'text-[#B45309] dark:text-[#FBBF24]'
                        }`}
                        aria-hidden="true"
                      />
                    ) : (
                      <Info className="w-4 h-4 text-[#78716C] shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div>
                      <p className="font-medium text-[#1C1917] dark:text-[#F5F5F0]">{ins.title}</p>
                      <p className="text-[#78716C] dark:text-[#A8A29E] mt-0.5">{ins.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
