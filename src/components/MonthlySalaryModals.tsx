import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Category, SalaryConfig, SalaryRecord, SalaryStatus, TransactionType } from '../types/finance';
import { INDIAN_PAYMENT_METHODS } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { formatCurrency, formatMonthYearIst } from '../utils/finance';
import { getDefaultPaymentDateForMonth } from '../utils/monthly';

const CATEGORY_COLORS = [
  '#44403C',
  '#15803D',
  '#0F766E',
  '#0369A1',
  '#4F46E5',
  '#6D28D9',
  '#B45309',
  '#9A3412',
  '#BE185D',
  '#78716C',
];

const CATEGORY_ICONS = ['🏠', '⛽', '🎬', '🍔', '🛒', '💡', '📱', '🏥', '💳', '🤝', '✈️', '📚', '🐾', '🎁', '🏋️', '💼', '🎯', '💻'];

/* ── Fixed Monthly Salary Configuration Modal ──────────────────────────────── */

interface SalaryConfigModalProps {
  open: boolean;
  initialConfig: SalaryConfig;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export function SalaryConfigModal({
  open,
  initialConfig,
  onClose,
  onSuccess,
}: SalaryConfigModalProps) {
  const { saveSalaryConfig } = useFinance();
  const [fixedAmount, setFixedAmount] = useState('');
  const [payDay, setPayDay] = useState('1');
  const [source, setSource] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFixedAmount(initialConfig.fixedAmount > 0 ? String(initialConfig.fixedAmount) : '');
    setPayDay(String(initialConfig.payDay || 1));
    setSource(initialConfig.source || '');
    setPaymentMethod(initialConfig.paymentMethod || 'Bank Transfer');
    setNotes(initialConfig.notes || '');
    setError(null);
    setSubmitting(false);
  }, [open, initialConfig]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amt = fixedAmount.trim() === '' ? 0 : Number(fixedAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      setError('Enter a valid fixed monthly salary (₹0 or above).');
      return;
    }
    setSubmitting(true);
    const res = await saveSalaryConfig({
      fixedAmount: amt,
      payDay: Number(payDay) || 1,
      source: source.trim(),
      paymentMethod,
      notes: notes.trim(),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Unable to save salary configuration.');
      return;
    }
    onSuccess(
      amt > 0
        ? `Fixed monthly salary set to ${formatCurrency(amt)} (credited on day ${Number(payDay) || 1}).`
        : 'Fixed monthly salary settings updated.'
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sal-cfg-title"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <h3 id="sal-cfg-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Fixed Monthly Salary Settings
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close salary settings modal"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sal-cfg-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Fixed Salary (₹ INR)
              </label>
              <input
                id="sal-cfg-amount"
                type="number"
                step="0.01"
                min="0"
                required
                value={fixedAmount}
                onChange={(e) => setFixedAmount(e.target.value)}
                placeholder="85000"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="sal-cfg-day" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Payment Day (1–31)
              </label>
              <input
                id="sal-cfg-day"
                type="number"
                min="1"
                max="31"
                required
                value={payDay}
                onChange={(e) => setPayDay(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sal-cfg-source" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Employer / Salary Source
            </label>
            <input
              id="sal-cfg-source"
              type="text"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="e.g., Acme Tech India Pvt Ltd"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          <div>
            <label htmlFor="sal-cfg-mode" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Credit Mode
            </label>
            <select
              id="sal-cfg-mode"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            >
              {INDIAN_PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sal-cfg-notes" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Notes (optional)
            </label>
            <input
              id="sal-cfg-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Net in-hand after PF and TDS"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] leading-relaxed">
            Setting a fixed salary does not auto-credit your balance. Funds increase only when you mark a month&apos;s salary as received.
          </p>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm rounded-lg text-[#57534E] dark:text-[#A8A29E]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Salary Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Add / Edit Monthly Salary Entry Modal ─────────────────────────────────── */

interface SalaryRecordModalProps {
  open: boolean;
  monthKey: string;
  salaryConfig: SalaryConfig;
  editingRecord: SalaryRecord | null;
  defaultStatus?: SalaryStatus;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export function SalaryRecordModal({
  open,
  monthKey,
  salaryConfig,
  editingRecord,
  defaultStatus = 'pending',
  onClose,
  onSuccess,
}: SalaryRecordModalProps) {
  const { upsertSalaryRecord } = useFinance();
  const [selectedMonth, setSelectedMonth] = useState(monthKey);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [status, setStatus] = useState<SalaryStatus>(defaultStatus);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);
    if (editingRecord) {
      setSelectedMonth(editingRecord.monthKey);
      setAmount(String(editingRecord.amount));
      setSource(editingRecord.source);
      setPaymentDate(editingRecord.paymentDate);
      setPaymentMethod(editingRecord.paymentMethod);
      setStatus(editingRecord.status);
      setNotes(editingRecord.notes);
    } else {
      setSelectedMonth(monthKey);
      setAmount(salaryConfig.fixedAmount > 0 ? String(salaryConfig.fixedAmount) : '');
      setSource(salaryConfig.source || '');
      setPaymentDate(getDefaultPaymentDateForMonth(monthKey, salaryConfig.payDay || 1));
      setPaymentMethod(salaryConfig.paymentMethod || 'Bank Transfer');
      setStatus(defaultStatus);
      setNotes(salaryConfig.notes || '');
    }
  }, [open, editingRecord, monthKey, salaryConfig, defaultStatus]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const res = await upsertSalaryRecord({
      id: editingRecord?.id,
      monthKey: selectedMonth,
      amount: Number(amount),
      source: source.trim(),
      paymentDate,
      paymentMethod,
      status,
      notes: notes.trim(),
    });

    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not save salary record.');
      return;
    }

    const amt = Number(amount) || 0;
    onSuccess(
      status === 'received'
        ? `Salary of ${formatCurrency(amt)} for ${formatMonthYearIst(selectedMonth)} marked received and added to Available Funds.`
        : `Scheduled pending salary of ${formatCurrency(amt)} for ${formatMonthYearIst(selectedMonth)} (Available Funds unchanged until received).`
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sal-rec-title"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <h3 id="sal-rec-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            {editingRecord ? 'Edit Monthly Salary' : 'Record Monthly Salary'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close salary entry modal"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420]">
            <button
              type="button"
              onClick={() => setStatus('pending')}
              aria-pressed={status === 'pending'}
              className={`py-2 text-xs font-medium rounded-md transition-colors ${
                status === 'pending'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Pending (Expected)
            </button>
            <button
              type="button"
              onClick={() => setStatus('received')}
              aria-pressed={status === 'received'}
              className={`py-2 text-xs font-medium rounded-md transition-colors ${
                status === 'received'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#15803D] dark:text-[#4ADE80] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Received (Add Funds)
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sal-rec-month" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Salary Month
              </label>
              <input
                id="sal-rec-month"
                type="month"
                required
                value={selectedMonth}
                onChange={(e) => {
                  const mk = e.target.value;
                  setSelectedMonth(mk);
                  if (/^\d{4}-\d{2}$/.test(mk)) {
                    setPaymentDate(getDefaultPaymentDateForMonth(mk, salaryConfig.payDay || 1));
                  }
                }}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="sal-rec-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Amount (₹ INR)
              </label>
              <input
                id="sal-rec-amount"
                type="number"
                step="0.01"
                min="1"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="85000"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sal-rec-source" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Source / Employer
            </label>
            <input
              id="sal-rec-source"
              type="text"
              required
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="e.g., Acme Tech India"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sal-rec-date" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Payment Date
              </label>
              <input
                id="sal-rec-date"
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="sal-rec-mode" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Credit Mode
              </label>
              <select
                id="sal-rec-mode"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              >
                {INDIAN_PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sal-rec-notes" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Notes (optional)
            </label>
            <input
              id="sal-rec-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., NEFT payroll credit, includes arrears"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] leading-relaxed">
            {status === 'received'
              ? 'Marking as received immediately adds this salary to Available Funds and logs a linked income entry.'
              : 'Pending salary is tracked in your monthly overview without adding to Available Funds until you mark it received.'}
          </p>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm rounded-lg text-[#57534E] dark:text-[#A8A29E]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : status === 'received' ? 'Save & Mark Received' : 'Save Pending Salary'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Category Manager Modal (Create, Rename, Edit, Delete) ─────────────────── */

interface CategoryManagerModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export function CategoryManagerModal({ open, onClose, onSuccess }: CategoryManagerModalProps) {
  const { workspace, addCategory, updateCategory, deleteCategory } = useFinance();
  const [tab, setTab] = useState<TransactionType>('expense');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🛒');
  const [color, setColor] = useState(CATEGORY_COLORS[0]);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEditingCat(null);
    setName('');
    setIcon(tab === 'expense' ? '🛒' : '💼');
    setColor(CATEGORY_COLORS[0]);
    setError(null);
  }, [open, tab]);

  if (!open || !workspace) return null;

  const visibleCategories = workspace.categories.filter(
    (c) => c.type === tab && c.id !== 'cat-loan-in' && c.id !== 'cat-loan-out'
  );

  const startEdit = (cat: Category) => {
    setEditingCat(cat);
    setName(cat.name);
    setIcon(cat.icon || (cat.type === 'expense' ? '🤝' : '💼'));
    setColor(cat.color);
    setError(null);
  };

  const resetForm = () => {
    setEditingCat(null);
    setName('');
    setIcon(tab === 'expense' ? '🛒' : '💼');
    setColor(CATEGORY_COLORS[0]);
    setError(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (clean.length < 2) {
      setError('Category name must be at least 2 characters.');
      return;
    }

    const dup = workspace.categories.some(
      (c) =>
        c.id !== editingCat?.id &&
        c.type === tab &&
        c.name.toLowerCase() === clean.toLowerCase()
    );
    if (dup) {
      setError('A category with this name already exists.');
      return;
    }

    if (editingCat) {
      updateCategory(editingCat.id, { name: clean, icon, color });
      onSuccess(`Updated category "${clean}".`);
      resetForm();
    } else {
      addCategory({ name: clean, type: tab, icon, color });
      onSuccess(`Created custom category "${clean}".`);
      resetForm();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cat-mgr-title"
    >
      <div className="w-full max-w-xl rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <h3 id="cat-mgr-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Manage Expense & Income Categories
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close category manager"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <div className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420]">
            <button
              type="button"
              onClick={() => setTab('expense')}
              aria-pressed={tab === 'expense'}
              className={`py-1.5 text-xs font-medium rounded-md ${
                tab === 'expense'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Expense Categories
            </button>
            <button
              type="button"
              onClick={() => setTab('income')}
              aria-pressed={tab === 'income'}
              className={`py-1.5 text-xs font-medium rounded-md ${
                tab === 'income'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Income Categories
            </button>
          </div>

          <form onSubmit={handleSave} className="p-4 rounded-xl bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                {editingCat ? `Editing "${editingCat.name}"` : `Add New ${tab === 'expense' ? 'Expense' : 'Income'} Category`}
              </p>
              {editingCat && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <input
                id="cat-mgr-name"
                type="text"
                aria-label="Category name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Pet Care, Gym, Domestic Help"
                className="flex-1 px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1A1A18] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{editingCat ? 'Save Category' : 'Add Category'}</span>
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_ICONS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setIcon(em)}
                    aria-label={`Select icon ${em}`}
                    className={`w-7 h-7 rounded-md text-sm flex items-center justify-center border ${
                      icon === em
                        ? 'border-[#1C1917] dark:border-[#F5F5F0] bg-white dark:bg-[#242420]'
                        : 'border-transparent hover:bg-[#ECEAE4] dark:hover:bg-[#242420]'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    aria-label={`Select color ${hex}`}
                    className={`w-5 h-5 rounded-md ${
                      color === hex ? 'ring-2 ring-offset-2 ring-[#1C1917] dark:ring-[#F5F5F0]' : ''
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                {error}
              </p>
            )}
          </form>

          <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
            {visibleCategories.map((cat) => (
              <div key={cat.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: cat.color }}
                    aria-hidden="true"
                  />
                  <span className="text-base leading-none" aria-hidden="true">
                    {cat.icon || '•'}
                  </span>
                  <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                    {cat.name}
                  </span>
                  {cat.isCustom && (
                    <span className="text-[11px] text-[#78716C] dark:text-[#A8A29E]">· Custom</span>
                  )}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(cat)}
                    aria-label={`Edit category '${cat.name}'`}
                    className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {cat.isCustom && (
                    <button
                      type="button"
                      onClick={() => {
                        deleteCategory(cat.id);
                        if (editingCat?.id === cat.id) resetForm();
                        onSuccess(`Deleted custom category "${cat.name}".`);
                      }}
                      aria-label={`Delete category '${cat.name}'`}
                      className="p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
