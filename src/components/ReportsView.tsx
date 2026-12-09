import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, CheckCircle2 } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  computeCategoryBreakdown,
  formatCurrency,
  formatShortDate,
  toIsoDate,
  transactionsToCsv,
} from '../utils/finance';
import { downloadFinancialPdfReport } from '../utils/pdfExport';

export function ReportsView() {
  const { workspace } = useFinance();
  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const [periodMode, setPeriodMode] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedMonth, setSelectedMonth] = useState(todayIso.slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(todayIso.slice(0, 4));
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const availableYears = useMemo(() => {
    const years = new Set<string>([todayIso.slice(0, 4)]);
    workspace?.transactions.forEach((tx) => years.add(tx.date.slice(0, 4)));
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [workspace, todayIso]);

  const reportTx = useMemo(() => {
    if (!workspace) return [];
    return workspace.transactions
      .filter((tx) =>
        periodMode === 'monthly'
          ? tx.date.startsWith(selectedMonth)
          : tx.date.startsWith(selectedYear)
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [workspace, periodMode, selectedMonth, selectedYear]);

  const expenseBreakdown = useMemo(() => {
    if (!workspace) return [];
    return computeCategoryBreakdown(reportTx, workspace.categories, 'expense');
  }, [workspace, reportTx]);

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const periodLabel =
    periodMode === 'monthly'
      ? new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString('en-US', {
          month: 'long',
          year: 'numeric',
        })
      : `Full Year ${selectedYear}`;

  const totalIncome = reportTx
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + t.amount, 0);
  const totalExpenses = reportTx
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + t.amount, 0);
  const netSavings = totalIncome - totalExpenses;
  const savingsRate = totalIncome > 0 ? Math.round((netSavings / totalIncome) * 100) : 0;

  const handleExportCsv = () => {
    const csv = transactionsToCsv(reportTx, workspace.categories);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `alder-statement-${safeName}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportNotice(`Exported CSV statement for ${periodLabel} (${reportTx.length} transactions).`);
  };

  const handleExportPdf = () => {
    downloadFinancialPdfReport({
      title: periodMode === 'monthly' ? 'Monthly Financial Report' : 'Annual Financial Report',
      periodLabel,
      userName: workspace.profile.name,
      currency,
      transactions: reportTx,
      categories: workspace.categories,
      goals: workspace.goals,
    });
    setExportNotice(`Exported PDF statement for ${periodLabel}.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Financial Reports
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Generate structured monthly or yearly statements and download them in CSV or PDF format.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {exportNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-[#F0FDF4] dark:bg-[#13261A] border border-[#BBF7D0] dark:border-[#214D30] text-xs text-[#15803D] dark:text-[#4ADE80] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{exportNotice}</span>
        </div>
      )}

      {/* Period Picker */}
      <div className="p-4 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            role="tablist"
            aria-label="Report period mode"
            className="inline-flex p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={periodMode === 'monthly'}
              onClick={() => setPeriodMode('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                periodMode === 'monthly'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={periodMode === 'yearly'}
              onClick={() => setPeriodMode('yearly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                periodMode === 'yearly'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Yearly
            </button>
          </div>

          {periodMode === 'monthly' ? (
            <input
              type="month"
              aria-label="Report month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          ) : (
            <select
              aria-label="Report year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          )}
        </div>

        <p className="text-xs text-[#78716C] dark:text-[#A8A29E] flex items-center gap-1.5">
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Statement preview · {periodLabel}</span>
        </p>
      </div>

      {/* Statement Preview Document */}
      <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-6 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <div>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Alder Financial Statement</p>
            <h3 className="text-xl font-semibold text-[#1C1917] dark:text-[#F5F5F0] mt-0.5">
              {periodLabel}
            </h3>
          </div>
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
            Account holder: {workspace.profile.name} · Currency: {currency}
          </p>
        </div>

        {/* Summary Numbers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Total Income</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]">
              {formatCurrency(totalIncome, currency, hideBalances)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Total Expenses</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
              {formatCurrency(totalExpenses, currency, hideBalances)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Net Savings</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
              {formatCurrency(netSavings, currency, hideBalances)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Savings Rate</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
              {savingsRate}%
            </p>
          </div>
        </div>

        {/* Category Breakdown Table */}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Expense Breakdown
          </h4>
          {expenseBreakdown.length === 0 ? (
            <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
              No expenses recorded during {periodLabel}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E7E5E0] dark:border-[#2A2A27] text-xs text-[#78716C] dark:text-[#A8A29E]">
                    <th className="py-2.5 pr-4 font-medium">Category</th>
                    <th className="py-2.5 px-4 font-medium text-right">Entries</th>
                    <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                    <th className="py-2.5 pl-4 font-medium text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                  {expenseBreakdown.map((row) => (
                    <tr key={row.categoryId}>
                      <td className="py-2.5 pr-4 font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                        {row.name}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-[#78716C] dark:text-[#A8A29E]">
                        {row.count}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                        {formatCurrency(row.amount, currency, hideBalances)}
                      </td>
                      <td className="py-2.5 pl-4 text-right font-mono text-xs tabular-nums text-[#57534E] dark:text-[#D6D3D1]">
                        {row.share}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Ledger Excerpt */}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Included Transactions ({reportTx.length})
          </h4>
          {reportTx.length === 0 ? (
            <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
              No transactions recorded for this period.
            </p>
          ) : (
            <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
              {reportTx.slice(0, 12).map((tx) => (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                      {tx.title}
                    </span>
                    <span className="ml-2 text-xs text-[#78716C] dark:text-[#A8A29E]">
                      {formatShortDate(tx.date)} ·{' '}
                      {workspace.categories.find((c) => c.id === tx.categoryId)?.name ?? 'General'}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-xs font-medium tabular-nums shrink-0 ${
                      tx.type === 'income'
                        ? 'text-[#15803D] dark:text-[#4ADE80]'
                        : 'text-[#1C1917] dark:text-[#F5F5F0]'
                    }`}
                  >
                    {tx.type === 'income' ? '+' : '-'}
                    {formatCurrency(tx.amount, currency, hideBalances)}
                  </span>
                </div>
              ))}
              {reportTx.length > 12 && (
                <p className="pt-3 text-xs text-[#78716C] dark:text-[#A8A29E]">
                  Showing 12 of {reportTx.length} transactions. Export CSV or PDF for the complete ledger.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
