import React, { useEffect, useState } from 'react';
import { X, Wand2 } from 'lucide-react';
import type { RecurrenceFrequency, Transaction, TransactionType } from '../types/finance';
import { INDIAN_PAYMENT_METHODS } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { autoCategorizeTransaction, getTodayIstIso, validateTransactionInput } from '../utils/finance';

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  editingTransaction?: Transaction | null;
  defaultDate?: string;
  defaultType?: TransactionType;
}

export function TransactionModal({
  open,
  onClose,
  editingTransaction,
  defaultDate,
  defaultType = 'expense',
}: TransactionModalProps) {
  const { workspace, addTransaction, updateTransaction } = useFinance();
  const categories = workspace?.categories ?? [];

  const [type, setType] = useState<TransactionType>(defaultType);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [date, setDate] = useState(defaultDate ?? getTodayIstIso());
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI');
  const [recurrence, setRecurrence] = useState<RecurrenceFrequency>('none');
  const [tagsInput, setTagsInput] = useState('');
  const [notes, setNotes] = useState('');
  const [autoMatchedLabel, setAutoMatchedLabel] = useState<string | null>(null);
  const [userPickedCategory, setUserPickedCategory] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setAutoMatchedLabel(null);
    if (editingTransaction) {
      setType(editingTransaction.type);
      setTitle(editingTransaction.title);
      setAmount(String(editingTransaction.amount));
      setCategoryId(editingTransaction.categoryId);
      setDate(editingTransaction.date);
      setPaymentMethod(editingTransaction.paymentMethod);
      setRecurrence(editingTransaction.recurrence);
      setTagsInput(editingTransaction.tags.join(', '));
      setNotes(editingTransaction.notes);
      setUserPickedCategory(true);
    } else {
      const initialType = defaultType;
      const firstCat = categories.find((c) => c.type === initialType)?.id ?? '';
      setType(initialType);
      setTitle('');
      setAmount('');
      setCategoryId(firstCat);
      setDate(defaultDate ?? getTodayIstIso());
      setPaymentMethod(initialType === 'income' ? 'Bank Transfer' : 'UPI');
      setRecurrence('none');
      setTagsInput('');
      setNotes('');
      setUserPickedCategory(false);
    }
  }, [open, editingTransaction, defaultDate, defaultType, categories]);

  const filteredCategories = categories.filter((c) => c.type === type);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!editingTransaction && !userPickedCategory) {
      const suggestion = autoCategorizeTransaction(val, categories);
      if (suggestion) {
        setType(suggestion.type);
        setCategoryId(suggestion.categoryId);
        const catName = categories.find((c) => c.id === suggestion.categoryId)?.name ?? '';
        setAutoMatchedLabel(`Auto-categorized as ${catName}`);
      } else {
        setAutoMatchedLabel(null);
      }
    }
  };

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    const matching = categories.filter((c) => c.type === nextType);
    if (!matching.some((c) => c.id === categoryId)) {
      setCategoryId(matching[0]?.id ?? '');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateTransactionInput({ title, amount, date, categoryId });
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    const parsedTags = tagsInput
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8);

    const payload = {
      title: title.trim(),
      amount: Math.round(Number(amount) * 100) / 100,
      type,
      categoryId,
      date,
      paymentMethod,
      recurrence,
      tags: parsedTags,
      notes: notes.trim(),
    };

    if (editingTransaction) {
      updateTransaction(editingTransaction.id, payload);
    } else {
      addTransaction(payload);
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <h2 id="tx-modal-title" className="text-lg font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            {editingTransaction ? 'Edit Transaction' : 'Add Transaction'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction modal"
            className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto" noValidate>
          {/* Type Switcher */}
          <div className="grid grid-cols-2 p-1 rounded-lg bg-[#F5F5F4] dark:bg-[#242420]">
            <button
              type="button"
              onClick={() => handleTypeChange('expense')}
              className={`py-2 text-sm font-medium rounded-md transition-colors ${
                type === 'expense'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Expense
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('income')}
              className={`py-2 text-sm font-medium rounded-md transition-colors ${
                type === 'income'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Income
            </button>
          </div>

          {/* Description */}
          <div>
            <label htmlFor="tx-title" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Description / Merchant
            </label>
            <input
              id="tx-title"
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="e.g., Swiggy, JioFiber, Monthly Salary, Rent"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
            />
            {autoMatchedLabel && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#15803D] dark:text-[#4ADE80]">
                <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{autoMatchedLabel}</span>
              </p>
            )}
            {errors.title && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.title}</p>}
          </div>

          {/* Amount & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Amount (₹ INR)
              </label>
              <input
                id="tx-amount"
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              />
              {errors.amount && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.amount}</p>}
            </div>

            <div>
              <label htmlFor="tx-date" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Date (IST)
              </label>
              <input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              />
              {errors.date && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.date}</p>}
            </div>
          </div>

          {/* Category & Payment Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-category" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Category
              </label>
              <select
                id="tx-category"
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setUserPickedCategory(true);
                  setAutoMatchedLabel(null);
                }}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              >
                {filteredCategories
                  .filter((c) => c.id !== 'cat-loan-in' && c.id !== 'cat-loan-out')
                  .map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.icon ? `${cat.icon} ${cat.name}` : cat.name}
                    </option>
                  ))}
              </select>
              {errors.categoryId && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.categoryId}</p>}
            </div>

            <div>
              <label htmlFor="tx-payment" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Payment Mode
              </label>
              <select
                id="tx-payment"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              >
                {INDIAN_PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Recurrence & Tags */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-recurrence" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Recurrence
              </label>
              <select
                id="tx-recurrence"
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as RecurrenceFrequency)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              >
                <option value="none">One-time</option>
                <option value="weekly">Weekly</option>
                <option value="biweekly">Bi-weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            <div>
              <label htmlFor="tx-tags" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Tags (comma separated)
              </label>
              <input
                id="tx-tags"
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="groceries, tax, shared"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="tx-notes" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Notes
            </label>
            <textarea
              id="tx-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional context or receipt note"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0] resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E7E5E0] dark:border-[#2A2A27]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors"
            >
              {editingTransaction ? 'Save Changes' : 'Save Transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
