import React, { useMemo, useState } from 'react';
import { Bell, Check, Pause, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import type { RecurrenceFrequency, Subscription } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  computeMonthlySubscriptionCost,
  daysBetween,
  formatCurrency,
  formatIndianDate,
  getTodayIstIso,
} from '../utils/finance';

export function SubscriptionsView() {
  const { workspace, upsertSubscription, deleteSubscription, markSubscriptionPaid } = useFinance();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Subscription | null>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('cat-mobile');
  const [frequency, setFrequency] = useState<Exclude<RecurrenceFrequency, 'none'>>('monthly');
  const [nextDueDate, setNextDueDate] = useState(() => getTodayIstIso());
  const [reminderDays, setReminderDays] = useState('3');
  const [autoPay, setAutoPay] = useState(true);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const todayIso = useMemo(() => getTodayIstIso(), []);

  const expenseCategories = useMemo(
    () =>
      (workspace?.categories ?? []).filter(
        (c) => c.type === 'expense' && c.id !== 'cat-loan-out'
      ),
    [workspace]
  );

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const monthlyCost = computeMonthlySubscriptionCost(workspace.subscriptions);
  const annualizedCost = monthlyCost * 12;
  const activeSubs = workspace.subscriptions.filter((s) => s.status === 'active');

  const sortedSubs = [...workspace.subscriptions].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return a.nextDueDate.localeCompare(b.nextDueDate);
  });

  const dueSoon = activeSubs.filter((s) => {
    const diff = daysBetween(todayIso, s.nextDueDate);
    return diff <= s.reminderDays;
  });

  const openNew = () => {
    setEditing(null);
    setName('');
    setAmount('');
    setCategoryId(expenseCategories[0]?.id ?? 'cat-mobile');
    setFrequency('monthly');
    setNextDueDate(todayIso);
    setReminderDays('3');
    setAutoPay(true);
    setNotes('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (sub: Subscription) => {
    setEditing(sub);
    setName(sub.name);
    setAmount(String(sub.amount));
    setCategoryId(sub.categoryId);
    setFrequency(sub.frequency);
    setNextDueDate(sub.nextDueDate);
    setReminderDays(String(sub.reminderDays));
    setAutoPay(sub.autoPay);
    setNotes(sub.notes);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = Number(amount);
    if (name.trim().length < 2) {
      setError('Enter a subscription or bill name.');
      return;
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setError('Enter an amount greater than 0.');
      return;
    }
    if (!nextDueDate) {
      setError('Select the next due date.');
      return;
    }

    upsertSubscription({
      id: editing?.id,
      name: name.trim(),
      amount: Math.round(numAmt * 100) / 100,
      categoryId,
      frequency,
      nextDueDate,
      reminderDays: Math.max(0, Math.min(30, Number(reminderDays) || 3)),
      autoPay,
      status: editing?.status ?? 'active',
      notes: notes.trim(),
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Bills & Recurring Payments
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Track rent, EMIs, electricity, broadband, and recurring utility bills in INR.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add Bill</span>
        </button>
      </div>

      {/* Due Soon Reminder Strip */}
      {dueSoon.length > 0 && (
        <div className="px-4 py-3 rounded-xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#FDE68A] dark:border-[#57421B] flex items-center gap-2.5 text-sm text-[#92400E] dark:text-[#FCD34D]">
          <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Upcoming reminder:</strong>{' '}
            {dueSoon
              .map((s) => `${s.name} (${formatCurrency(s.amount, currency, hideBalances)}, due ${formatIndianDate(s.nextDueDate)})`)
              .join(' · ')}
          </span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Monthly Recurring Cost</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(monthlyCost, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Annualized Commitment</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(annualizedCost, currency, hideBalances)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Active Commitments</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {activeSubs.length} of {workspace.subscriptions.length}
          </p>
        </div>
      </div>

      {/* Subscriptions Table */}
      <div className="rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] overflow-hidden">
        {sortedSubs.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
              No recurring bills or subscriptions tracked yet.
            </p>
            <button
              type="button"
              onClick={openNew}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
            >
              Add First Bill
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
            {sortedSubs.map((sub) => {
              const catName =
                workspace.categories.find((c) => c.id === sub.categoryId)?.name ?? 'General';
              const daysUntil = daysBetween(todayIso, sub.nextDueDate);
              const isPaused = sub.status === 'paused';
              const dueText = isPaused
                ? 'Paused'
                : daysUntil < 0
                ? `Overdue by ${Math.abs(daysUntil)} days`
                : daysUntil === 0
                ? 'Due today'
                : `Due in ${daysUntil} days`;

              return (
                <div
                  key={sub.id}
                  className={`p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                    isPaused ? 'opacity-60' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        {sub.name}
                      </h3>
                    </div>
                    <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                      {catName} · {sub.frequency} · Next due {formatIndianDate(sub.nextDueDate)} ·{' '}
                      <span
                        className={
                          !isPaused && daysUntil <= sub.reminderDays
                            ? 'text-[#B45309] dark:text-[#FBBF24] font-medium'
                            : ''
                        }
                      >
                        {dueText}
                      </span>{' '}
                      · {sub.autoPay ? 'Auto-pay' : 'Manual'}
                    </p>
                    {sub.notes && (
                      <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">{sub.notes}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
                    <span className="font-mono text-base font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                      {formatCurrency(sub.amount, currency, hideBalances)}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {!isPaused && (
                        <button
                          type="button"
                          onClick={() => markSubscriptionPaid(sub.id)}
                          aria-label={`Mark '${sub.name}' paid`}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors flex items-center gap-1 whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80]" aria-hidden="true" />
                          <span>Mark Paid</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          upsertSubscription({
                            ...sub,
                            status: isPaused ? 'active' : 'paused',
                          })
                        }
                        aria-label={isPaused ? `Resume '${sub.name}'` : `Pause '${sub.name}'`}
                        className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                      >
                        {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(sub)}
                        aria-label={`Edit '${sub.name}'`}
                        className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSubscription(sub.id)}
                        aria-label={`Delete '${sub.name}'`}
                        className="p-2 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add/Edit Subscription Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sub-modal-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
              <h3 id="sub-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                {editing ? 'Edit Recurring Bill' : 'Add Recurring Bill'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close bill modal"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label htmlFor="sub-name" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Bill / EMI Name
                </label>
                <input
                  id="sub-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., BESCOM Electricity, JioFiber, Rent, HDFC EMI"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sub-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Amount (₹ INR)
                  </label>
                  <input
                    id="sub-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="1179"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label htmlFor="sub-freq" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Cycle
                  </label>
                  <select
                    id="sub-freq"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as Exclude<RecurrenceFrequency, 'none'>)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  >
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Bi-weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sub-due" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Next Due Date
                  </label>
                  <input
                    id="sub-due"
                    type="date"
                    value={nextDueDate}
                    onChange={(e) => setNextDueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label htmlFor="sub-cat" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Category
                  </label>
                  <select
                    id="sub-cat"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  >
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label htmlFor="sub-rem" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Remind (days before)
                  </label>
                  <input
                    id="sub-rem"
                    type="number"
                    min="0"
                    max="30"
                    value={reminderDays}
                    onChange={(e) => setReminderDays(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <label className="flex items-center gap-2 pt-5 text-sm text-[#44403C] dark:text-[#D6D3D1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoPay}
                    onChange={(e) => setAutoPay(e.target.checked)}
                    className="rounded border-[#D6D3D1]"
                  />
                  <span>Auto-pay enabled</span>
                </label>
              </div>

              <div>
                <label htmlFor="sub-notes" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Notes
                </label>
                <input
                  id="sub-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional account or plan note"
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
                  Save Bill
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
