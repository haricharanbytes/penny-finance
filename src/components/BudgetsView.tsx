import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Budget } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { evaluateBudgets, formatCurrency, formatMonthYearIst, getTodayIstIso } from '../utils/finance';

export function BudgetsView() {
  const { workspace, upsertBudget, deleteBudget } = useFinance();
  const [selectedMonth, setSelectedMonth] = useState(() => getTodayIstIso().slice(0, 7));
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [monthlyLimit, setMonthlyLimit] = useState('');
  const [alertThreshold, setAlertThreshold] = useState('80');
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => (workspace?.categories ?? []).filter((c) => c.type === 'expense'),
    [workspace]
  );

  const evaluations = useMemo(() => {
    if (!workspace) return [];
    return evaluateBudgets(
      workspace.budgets,
      workspace.transactions,
      workspace.categories,
      selectedMonth
    );
  }, [workspace, selectedMonth]);

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const totalBudgeted = evaluations.reduce((s, e) => s + e.budget.monthlyLimit, 0);
  const totalSpent = evaluations.reduce((s, e) => s + e.spent, 0);
  const alertCount = evaluations.filter((e) => e.status !== 'ok').length;

  const openNew = () => {
    setEditing(null);
    const usedIds = new Set(workspace.budgets.map((b) => b.categoryId));
    const available = expenseCategories.find((c) => !usedIds.has(c.id)) ?? expenseCategories[0];
    setCategoryId(available?.id ?? '');
    setMonthlyLimit('');
    setAlertThreshold('80');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (b: Budget) => {
    setEditing(b);
    setCategoryId(b.categoryId);
    setMonthlyLimit(String(b.monthlyLimit));
    setAlertThreshold(String(b.alertThreshold));
    setError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const limitNum = Number(monthlyLimit);
    const thresholdNum = Number(alertThreshold);
    if (!categoryId) {
      setError('Select an expense category.');
      return;
    }
    if (!Number.isFinite(limitNum) || limitNum <= 0) {
      setError('Enter a monthly limit greater than 0.');
      return;
    }
    if (!Number.isFinite(thresholdNum) || thresholdNum < 10 || thresholdNum > 100) {
      setError('Alert threshold must be between 10% and 100%.');
      return;
    }
    upsertBudget({
      id: editing?.id,
      categoryId,
      monthlyLimit: Math.round(limitNum * 100) / 100,
      alertThreshold: Math.round(thresholdNum),
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Monthly Budgets
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Set category spending caps in INR and receive alerts before exceeding your monthly plan.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <input
            type="month"
            aria-label="Select budget month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 text-xs font-mono tabular-nums rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
          />
          <button
            type="button"
            onClick={openNew}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Set Budget</span>
          </button>
        </div>
      </div>

      {/* Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Total Planned</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(totalBudgeted, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
            Spent in {formatMonthYearIst(selectedMonth)}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(totalSpent, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Spending Alerts</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {alertCount} active
          </p>
        </div>
      </div>

      {/* Category Budgets Grid */}
      {evaluations.length === 0 ? (
        <div className="p-12 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] text-center space-y-3">
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
            No category budgets configured yet. Set monthly caps to track spending pace.
          </p>
          <button
            type="button"
            onClick={openNew}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
          >
            Create First Budget
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {evaluations.map((item) => {
            const barColor =
              item.status === 'exceeded'
                ? '#B91C1C'
                : item.status === 'warning'
                ? '#B45309'
                : '#15803D';

            return (
              <div
                key={item.budget.id}
                className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                      {item.categoryName}
                    </h3>
                    <div className="mt-1 flex items-center gap-1.5 text-xs">
                      {item.status === 'ok' ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80]" aria-hidden="true" />
                          <span className="text-[#15803D] dark:text-[#4ADE80] font-medium">On track</span>
                        </>
                      ) : item.status === 'warning' ? (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
                          <span className="text-[#B45309] dark:text-[#FBBF24] font-medium">Near limit</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 text-[#B91C1C] dark:text-[#FCA5A5]" aria-hidden="true" />
                          <span className="text-[#B91C1C] dark:text-[#FCA5A5] font-medium">Over budget</span>
                        </>
                      )}
                      <span className="text-[#78716C] dark:text-[#A8A29E]">
                        · Alert at {item.budget.alertThreshold}%
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(item.budget)}
                      aria-label={`Edit '${item.categoryName}' budget`}
                      className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteBudget(item.budget.id)}
                      aria-label={`Delete '${item.categoryName}' budget`}
                      className="p-2 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-baseline justify-between font-mono text-sm tabular-nums">
                    <span className="font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                      {formatCurrency(item.spent, currency, hideBalances)}{' '}
                      <span className="text-xs font-normal text-[#78716C] dark:text-[#A8A29E]">
                        of {formatCurrency(item.budget.monthlyLimit, currency, hideBalances)}
                      </span>
                    </span>
                    <span className="text-xs font-medium text-[#57534E] dark:text-[#D6D3D1]">
                      {item.percentUsed}%
                    </span>
                  </div>

                  <div className="h-2 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(2, item.percentUsed))}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>

                  <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                    {item.remaining >= 0
                      ? `${formatCurrency(item.remaining, currency, hideBalances)} remaining`
                      : `${formatCurrency(Math.abs(item.remaining), currency, hideBalances)} over limit`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Budget Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="budget-modal-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
              <h3 id="budget-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                {editing ? 'Edit Category Budget' : 'Set Category Budget'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close budget modal"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label htmlFor="bud-cat" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Expense Category
                </label>
                <select
                  id="bud-cat"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                >
                  {expenseCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="bud-limit" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Monthly Limit (₹ INR)
                </label>
                <input
                  id="bud-limit"
                  type="number"
                  step="1"
                  min="1"
                  value={monthlyLimit}
                  onChange={(e) => setMonthlyLimit(e.target.value)}
                  placeholder="15000"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>
              <div>
                <label htmlFor="bud-alert" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Alert Threshold (%)
                </label>
                <input
                  id="bud-alert"
                  type="number"
                  min="10"
                  max="100"
                  value={alertThreshold}
                  onChange={(e) => setAlertThreshold(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>
              {error && <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Save Budget
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
