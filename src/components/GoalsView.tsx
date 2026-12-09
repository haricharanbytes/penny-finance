import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { SavingsGoal } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  daysBetween,
  formatCurrency,
  formatIndianDate,
  getIstReferenceDate,
  getTodayIstIso,
  toIsoDate,
} from '../utils/finance';

export function GoalsView() {
  const { workspace, upsertGoal, deleteGoal, contributeToGoal } = useFinance();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SavingsGoal | null>(null);
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('');
  const [deadline, setDeadline] = useState('');
  const [category, setCategory] = useState('Savings');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [contribGoal, setContribGoal] = useState<SavingsGoal | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [logTransferTx, setLogTransferTx] = useState(true);

  const todayIso = useMemo(() => getTodayIstIso(), []);

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const totalSaved = workspace.goals.reduce((s, g) => s + g.currentAmount, 0);
  const totalTarget = workspace.goals.reduce((s, g) => s + g.targetAmount, 0);
  const overallPct = totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;

  const openNew = () => {
    setEditing(null);
    setName('');
    setTargetAmount('');
    setCurrentAmount('0');
    const nextYear = getIstReferenceDate();
    nextYear.setMonth(nextYear.getMonth() + 6);
    setDeadline(toIsoDate(nextYear));
    setCategory('Savings');
    setNotes('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (g: SavingsGoal) => {
    setEditing(g);
    setName(g.name);
    setTargetAmount(String(g.targetAmount));
    setCurrentAmount(String(g.currentAmount));
    setDeadline(g.deadline);
    setCategory(g.category);
    setNotes(g.notes);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const tAmt = Number(targetAmount);
    const cAmt = Number(currentAmount || '0');
    if (name.trim().length < 2) {
      setError('Enter a goal name.');
      return;
    }
    if (!Number.isFinite(tAmt) || tAmt <= 0) {
      setError('Enter a target amount greater than 0.');
      return;
    }
    if (!Number.isFinite(cAmt) || cAmt < 0) {
      setError('Current saved amount cannot be negative.');
      return;
    }
    if (!deadline) {
      setError('Select a target date.');
      return;
    }

    upsertGoal({
      id: editing?.id,
      name: name.trim(),
      targetAmount: Math.round(tAmt * 100) / 100,
      currentAmount: Math.round(cAmt * 100) / 100,
      deadline,
      category: category.trim() || 'Savings',
      notes: notes.trim(),
    });
    setModalOpen(false);
  };

  const handleContribute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contribGoal) return;
    const amt = Number(contribAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    contributeToGoal(contribGoal.id, amt, logTransferTx);
    setContribGoal(null);
    setContribAmount('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Goals & Savings
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Plan emergency reserves, trips, and major milestones with live contribution tracking.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New Goal</span>
        </button>
      </div>

      {/* Overview KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Total Saved</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]">
            {formatCurrency(totalSaved, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Combined Target</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(totalTarget, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Overall Completion</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {overallPct}%
          </p>
        </div>
      </div>

      {/* Goals Grid */}
      {workspace.goals.length === 0 ? (
        <div className="p-12 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] text-center space-y-3">
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
            No savings goals created yet. Start with an emergency fund or upcoming milestone.
          </p>
          <button
            type="button"
            onClick={openNew}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
          >
            Create First Goal
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {workspace.goals.map((goal) => {
            const pct = Math.min(100, Math.round((goal.currentAmount / Math.max(1, goal.targetAmount)) * 100));
            const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);
            const daysLeft = Math.max(1, daysBetween(todayIso, goal.deadline));
            const monthsLeft = Math.max(1, daysLeft / 30);
            const monthlyNeeded = remaining / monthsLeft;

            return (
              <div
                key={goal.id}
                className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col justify-between space-y-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                        {goal.category} · Target {formatIndianDate(goal.deadline)}
                      </p>
                      <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0] mt-0.5 truncate">
                        {goal.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(goal)}
                        aria-label={`Edit '${goal.name}'`}
                        className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteGoal(goal.id)}
                        aria-label={`Delete '${goal.name}'`}
                        className="p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-lg font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                        {formatCurrency(goal.currentAmount, currency, hideBalances)}
                      </span>
                      <span className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                        of {formatCurrency(goal.targetAmount, currency, hideBalances)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                        style={{ width: `${Math.max(2, pct)}%` }}
                      />
                    </div>
                    <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                      {remaining === 0
                        ? 'Goal reached'
                        : `${formatCurrency(remaining, currency, hideBalances)} left · ~${formatCurrency(monthlyNeeded, currency, hideBalances)}/mo`}
                    </p>
                  </div>

                  {goal.notes && (
                    <p className="text-xs text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
                      {goal.notes}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setContribGoal(goal);
                    setContribAmount('');
                    setLogTransferTx(true);
                  }}
                  className="w-full py-2 px-3.5 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors flex items-center justify-center gap-1.5"
                >
                  <span>Add Contribution</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Goal CRUD Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="goal-modal-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
              <h3 id="goal-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                {editing ? 'Edit Savings Goal' : 'Create Savings Goal'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close goal modal"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label htmlFor="goal-name" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Goal Name
                </label>
                <input
                  id="goal-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Emergency Fund, PPF Corpus, Ladakh Trip"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="goal-target" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Target (₹ INR)
                  </label>
                  <input
                    id="goal-target"
                    type="number"
                    min="1"
                    step="0.01"
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    placeholder="500000"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label htmlFor="goal-current" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Already Saved
                  </label>
                  <input
                    id="goal-current"
                    type="number"
                    min="0"
                    step="0.01"
                    value={currentAmount}
                    onChange={(e) => setCurrentAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="goal-deadline" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Target Date
                  </label>
                  <input
                    id="goal-deadline"
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label htmlFor="goal-cat" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Label
                  </label>
                  <input
                    id="goal-cat"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Safety Net, Travel..."
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="goal-notes" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Notes
                </label>
                <input
                  id="goal-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Account details or milestone notes"
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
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
                  Save Goal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Contribution Modal */}
      {contribGoal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="contrib-modal-title"
        >
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
              <h3 id="contrib-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Contribute to {contribGoal.name}
              </h3>
              <button
                type="button"
                onClick={() => setContribGoal(null)}
                aria-label="Close contribution modal"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleContribute} className="p-6 space-y-4">
              <div>
                <label htmlFor="contrib-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Contribution Amount (₹ INR)
                </label>
                <input
                  id="contrib-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={contribAmount}
                  onChange={(e) => setContribAmount(e.target.value)}
                  placeholder="10000"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={logTransferTx}
                  onChange={(e) => setLogTransferTx(e.target.checked)}
                  className="mt-0.5 rounded border-[#D6D3D1]"
                />
                <span className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                  Also log this transfer in my transaction ledger
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setContribGoal(null)}
                  className="px-4 py-2 text-sm rounded-lg text-[#57534E] dark:text-[#A8A29E]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Add Funds
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
