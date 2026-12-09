import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { LoanCategory, LoanDirection, LoanRecord } from '../types/finance';
import { INDIAN_PAYMENT_METHODS, LOAN_CATEGORIES } from '../types/finance';
import {
  useFinance,
  type AdjustLoanBalanceInput,
  type CreateLoanInput,
  type ManualFundsCorrectionInput,
  type RecordLoanPaymentInput,
  type UpdateLoanInput,
} from '../context/FinanceContext';
import { formatCurrency, getTodayIstIso } from '../utils/finance';
import { computeLoanMetrics, roundInr } from '../utils/loans';

function makeRequestId(): string {
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ── Add / Edit Loan Modal ─────────────────────────────────────────────────── */

interface LoanFormModalProps {
  open: boolean;
  editingLoan: LoanRecord | null;
  defaultDirection?: LoanDirection;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function LoanFormModal({
  open,
  editingLoan,
  defaultDirection = 'borrowed',
  onClose,
  onSuccess,
}: LoanFormModalProps) {
  const { createLoan, updateLoan } = useFinance();

  const [direction, setDirection] = useState<LoanDirection>(defaultDirection);
  const [counterparty, setCounterparty] = useState('');
  const [category, setCategory] = useState<LoanCategory>('Friend');
  const [principalAmount, setPrincipalAmount] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [interestAmount, setInterestAmount] = useState('');
  const [startDate, setStartDate] = useState(() => getTodayIstIso());
  const [dueDate, setDueDate] = useState('');
  const [reminderDays, setReminderDays] = useState('5');
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI');
  const [description, setDescription] = useState('');
  const [syncToFunds, setSyncToFunds] = useState(true);
  const [allowNegativeBalance, setAllowNegativeBalance] = useState(false);
  const [editReason, setEditReason] = useState('');
  const [requestId, setRequestId] = useState(() => makeRequestId());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);
    setRequestId(makeRequestId());
    if (editingLoan) {
      setDirection(editingLoan.direction);
      setCounterparty(editingLoan.counterparty);
      setCategory(editingLoan.category);
      setPrincipalAmount(String(editingLoan.principalAmount));
      setInterestRate(
        editingLoan.interestRate !== undefined ? String(editingLoan.interestRate) : ''
      );
      setInterestAmount(
        editingLoan.interestAmount ? String(editingLoan.interestAmount) : ''
      );
      setStartDate(editingLoan.startDate);
      setDueDate(editingLoan.dueDate ?? '');
      setReminderDays(String(editingLoan.reminderDays));
      setPaymentMethod(editingLoan.paymentMethod);
      setDescription(editingLoan.description);
      setSyncToFunds(editingLoan.syncToFunds);
      setAllowNegativeBalance(Boolean(editingLoan.allowNegativeBalance));
      setEditReason('');
    } else {
      setDirection(defaultDirection);
      setCounterparty('');
      setCategory('Friend');
      setPrincipalAmount('');
      setInterestRate('');
      setInterestAmount('');
      setStartDate(getTodayIstIso());
      setDueDate('');
      setReminderDays('5');
      setPaymentMethod('UPI');
      setDescription('');
      setSyncToFunds(true);
      setAllowNegativeBalance(false);
      setEditReason('');
    }
  }, [open, editingLoan, defaultDirection]);

  if (!open) return null;

  const parsedPrincipal = Number(principalAmount) || 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    if (editingLoan) {
      const payload: UpdateLoanInput = {
        counterparty: counterparty.trim(),
        category,
        principalAmount: Number(principalAmount),
        interestRate: interestRate.trim() === '' ? null : Number(interestRate),
        interestAmount: interestAmount.trim() === '' ? 0 : Number(interestAmount),
        startDate,
        dueDate: dueDate.trim() === '' ? null : dueDate,
        reminderDays: Number(reminderDays) || 5,
        paymentMethod,
        description: description.trim(),
        allowNegativeBalance,
        reason: editReason.trim() || undefined,
      };
      const res = await updateLoan(editingLoan.id, payload);
      setSubmitting(false);
      if (!res.ok) {
        setError(res.error ?? 'Could not update loan.');
        return;
      }
      onSuccess(`Updated loan record for ${counterparty.trim()}.`);
      onClose();
      return;
    }

    const payload: CreateLoanInput = {
      requestId,
      direction,
      counterparty: counterparty.trim(),
      category,
      principalAmount: Number(principalAmount),
      interestRate: interestRate.trim() === '' ? undefined : Number(interestRate),
      interestAmount: interestAmount.trim() === '' ? 0 : Number(interestAmount),
      startDate,
      dueDate: dueDate.trim() || undefined,
      reminderDays: Number(reminderDays) || 5,
      paymentMethod,
      description: description.trim(),
      syncToFunds,
      allowNegativeBalance,
    };

    const res = await createLoan(payload);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not save loan.');
      return;
    }
    onSuccess(
      direction === 'borrowed'
        ? `Recorded borrowing of ${formatCurrency(parsedPrincipal)} from ${counterparty.trim()}.`
        : `Recorded lending of ${formatCurrency(parsedPrincipal)} to ${counterparty.trim()}.`
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loan-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27] sticky top-0 bg-white dark:bg-[#1A1A18]">
          <h3 id="loan-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            {editingLoan ? 'Edit Loan Record' : 'Add Loan or Borrowing'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close loan modal"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Direction toggle */}
          {!editingLoan && (
            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420]">
              <button
                type="button"
                onClick={() => setDirection('borrowed')}
                aria-pressed={direction === 'borrowed'}
                className={`py-2 text-xs font-medium rounded-md transition-colors ${
                  direction === 'borrowed'
                    ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                    : 'text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                Money Borrowed (I Owe)
              </button>
              <button
                type="button"
                onClick={() => setDirection('lent')}
                aria-pressed={direction === 'lent'}
                className={`py-2 text-xs font-medium rounded-md transition-colors ${
                  direction === 'lent'
                    ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                    : 'text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                Money Lent (Receivable)
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="loan-counterparty" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                {direction === 'borrowed' ? 'Lender Name' : 'Borrower Name'}
              </label>
              <input
                id="loan-counterparty"
                type="text"
                required
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder={direction === 'borrowed' ? 'e.g., HDFC Bank, Vikram Nair' : 'e.g., Rohan Mehta, Priya'}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="loan-category" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Category
              </label>
              <select
                id="loan-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as LoanCategory)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              >
                {LOAN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="loan-principal" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Principal Amount (₹ INR)
              </label>
              <input
                id="loan-principal"
                type="number"
                step="0.01"
                min="1"
                required
                value={principalAmount}
                onChange={(e) => setPrincipalAmount(e.target.value)}
                placeholder="50000"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="loan-mode" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Payment Mode
              </label>
              <select
                id="loan-mode"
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="loan-start" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Loan Date
              </label>
              <input
                id="loan-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="loan-due" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Due Date (optional)
              </label>
              <input
                id="loan-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="loan-reminder" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Remind (days)
              </label>
              <input
                id="loan-reminder"
                type="number"
                min="0"
                max="60"
                value={reminderDays}
                onChange={(e) => setReminderDays(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="loan-rate" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Interest Rate % p.a. (optional)
              </label>
              <input
                id="loan-rate"
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={interestRate}
                onChange={(e) => setInterestRate(e.target.value)}
                placeholder="0"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="loan-interest-amt" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Fixed / Accrued Interest (₹)
              </label>
              <input
                id="loan-interest-amt"
                type="number"
                step="0.01"
                min="0"
                value={interestAmount}
                onChange={(e) => setInterestAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="loan-desc" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Description / Terms
            </label>
            <input
              id="loan-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Purpose, repayment schedule, or reference note"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          {editingLoan && (
            <div>
              <label htmlFor="loan-edit-reason" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Audit Note (optional)
              </label>
              <input
                id="loan-edit-reason"
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Reason for editing loan details"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          )}

          {!editingLoan && (
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] cursor-pointer">
              <input
                type="checkbox"
                checked={syncToFunds}
                onChange={(e) => setSyncToFunds(e.target.checked)}
                className="mt-0.5 rounded border-[#D6D3D1]"
              />
              <span className="text-xs text-[#44403C] dark:text-[#D6D3D1] leading-relaxed">
                <strong className="font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                  Sync with Available Funds automatically
                </strong>
                <br />
                {direction === 'borrowed'
                  ? `Increases Available Funds by ${formatCurrency(parsedPrincipal)} and logs a linked wallet entry (without inflating operating income).`
                  : `Decreases Available Funds by ${formatCurrency(parsedPrincipal)} and logs a linked wallet entry (without inflating operating expenses).`}
              </span>
            </label>
          )}

          <label className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] cursor-pointer">
            <input
              type="checkbox"
              checked={allowNegativeBalance}
              onChange={(e) => setAllowNegativeBalance(e.target.checked)}
              className="rounded border-[#D6D3D1]"
            />
            <span>Allow negative balance / overpayment on this loan</span>
          </label>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingLoan ? 'Save Changes' : 'Save Loan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Record Partial / Full Payment Modal ───────────────────────────────────── */

interface RecordPaymentModalProps {
  loan: LoanRecord | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function RecordPaymentModal({ loan, onClose, onSuccess }: RecordPaymentModalProps) {
  const { recordLoanPayment } = useFinance();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => getTodayIstIso());
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [notes, setNotes] = useState('');
  const [syncToFunds, setSyncToFunds] = useState(true);
  const [allowOverpayment, setAllowOverpayment] = useState(false);
  const [requestId, setRequestId] = useState(() => makeRequestId());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loan) return;
    setAmount('');
    setDate(getTodayIstIso());
    setPaymentMethod(loan.paymentMethod || 'UPI');
    setNotes('');
    setSyncToFunds(true);
    setAllowOverpayment(Boolean(loan.allowNegativeBalance));
    setRequestId(makeRequestId());
    setSubmitting(false);
    setError(null);
  }, [loan]);

  if (!loan) return null;

  const metrics = computeLoanMetrics(loan);
  const isBorrowed = loan.direction === 'borrowed';
  const parsedAmount = Number(amount) || 0;
  const projectedBalance = roundInr(metrics.outstandingBalance - parsedAmount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const payload: RecordLoanPaymentInput = {
      requestId,
      amount: Number(amount),
      date,
      paymentMethod,
      notes: notes.trim(),
      syncToFunds,
      allowOverpayment,
    };

    const res = await recordLoanPayment(loan.id, payload);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not record payment.');
      return;
    }
    onSuccess(
      isBorrowed
        ? `Recorded repayment of ${formatCurrency(parsedAmount)} to ${loan.counterparty}.`
        : `Recorded receipt of ${formatCurrency(parsedAmount)} from ${loan.counterparty}.`
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <h3 id="payment-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            {isBorrowed ? `Record Repayment to ${loan.counterparty}` : `Record Receipt from ${loan.counterparty}`}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="p-3.5 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between">
            <div>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Current Remaining Balance</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                {formatCurrency(metrics.outstandingBalance)}
              </p>
            </div>
            {metrics.outstandingBalance > 0 && (
              <button
                type="button"
                onClick={() => setAmount(String(metrics.outstandingBalance))}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
              >
                Full Balance
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Amount (₹ INR)
              </label>
              <input
                id="pay-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="10000"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="pay-date" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Date
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-mode" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Payment Mode
              </label>
              <select
                id="pay-mode"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              >
                {INDIAN_PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <p className="text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                After Payment
              </p>
              <p
                className={`px-3 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] ${
                  projectedBalance < 0
                    ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                    : 'text-[#15803D] dark:text-[#4ADE80]'
                }`}
              >
                {formatCurrency(projectedBalance)}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="pay-notes" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Notes / Reference
            </label>
            <input
              id="pay-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., UPI Ref #4021, Installment #3"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToFunds}
              onChange={(e) => setSyncToFunds(e.target.checked)}
              className="mt-0.5 rounded border-[#D6D3D1]"
            />
            <span className="text-xs text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
              {isBorrowed
                ? 'Deduct from Available Funds and log a linked ledger transaction (never double-counted as an operating expense).'
                : 'Add to Available Funds and log a linked ledger transaction (never double-counted as operating income).'}
            </span>
          </label>

          <label className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] cursor-pointer">
            <input
              type="checkbox"
              checked={allowOverpayment}
              onChange={(e) => setAllowOverpayment(e.target.checked)}
              className="rounded border-[#D6D3D1]"
            />
            <span>Allow overpayment / negative remaining balance</span>
          </label>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
            >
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
              {submitting ? 'Recording...' : isBorrowed ? 'Record Repayment' : 'Record Receipt'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Manual Loan Balance Adjustment Modal ──────────────────────────────────── */

interface AdjustLoanModalProps {
  loan: LoanRecord | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdjustLoanModal({ loan, onClose, onSuccess }: AdjustLoanModalProps) {
  const { adjustLoanBalance } = useFinance();
  const [mode, setMode] = useState<'delta' | 'set_balance'>('delta');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(() => getTodayIstIso());
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [syncToFunds, setSyncToFunds] = useState(false);
  const [allowNegativeBalance, setAllowNegativeBalance] = useState(false);
  const [requestId, setRequestId] = useState(() => makeRequestId());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loan) return;
    setMode('delta');
    setAmount('');
    setReason('');
    setDate(getTodayIstIso());
    setPaymentMethod(loan.paymentMethod || 'UPI');
    setSyncToFunds(false);
    setAllowNegativeBalance(Boolean(loan.allowNegativeBalance));
    setRequestId(makeRequestId());
    setSubmitting(false);
    setError(null);
  }, [loan]);

  if (!loan) return null;

  const metrics = computeLoanMetrics(loan);
  const numericVal = Number(amount);
  const previewNew = Number.isFinite(numericVal) && amount.trim() !== ''
    ? mode === 'set_balance'
      ? roundInr(numericVal)
      : roundInr(metrics.outstandingBalance + numericVal)
    : metrics.outstandingBalance;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const payload: AdjustLoanBalanceInput = {
      requestId,
      mode,
      amount: Number(amount),
      reason: reason.trim(),
      date,
      paymentMethod,
      syncToFunds,
      allowNegativeBalance,
    };

    const res = await adjustLoanBalance(loan.id, payload);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not adjust balance.');
      return;
    }
    onSuccess(`Adjusted balance for ${loan.counterparty} and recorded audit entry.`);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjust-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <h3 id="adjust-modal-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            Adjust Loan Balance — {loan.counterparty}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close adjustment modal"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420]">
            <button
              type="button"
              onClick={() => setMode('delta')}
              aria-pressed={mode === 'delta'}
              className={`py-1.5 text-xs font-medium rounded-md ${
                mode === 'delta'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Adjust by Amount (+/-)
            </button>
            <button
              type="button"
              onClick={() => setMode('set_balance')}
              aria-pressed={mode === 'set_balance'}
              className={`py-1.5 text-xs font-medium rounded-md ${
                mode === 'set_balance'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Set Exact Remaining
            </button>
          </div>

          <div className="p-3.5 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between text-xs font-mono tabular-nums">
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Current Remaining</p>
              <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0] mt-0.5">
                {formatCurrency(metrics.outstandingBalance)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[#78716C] dark:text-[#A8A29E]">New Remaining</p>
              <p className="text-sm font-semibold text-[#15803D] dark:text-[#4ADE80] mt-0.5">
                {formatCurrency(previewNew)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="adj-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                {mode === 'delta' ? 'Change Amount (₹)' : 'Target Balance (₹)'}
              </label>
              <input
                id="adj-amount"
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={mode === 'delta' ? 'e.g., 5000 or -2000' : String(metrics.outstandingBalance)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="adj-date" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Date
              </label>
              <input
                id="adj-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="adj-reason" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Reason (logged to audit history)
            </label>
            <input
              id="adj-reason"
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Added ₹5,000 top-up, Interest waived, Manual correction"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToFunds}
              onChange={(e) => setSyncToFunds(e.target.checked)}
              className="mt-0.5 rounded border-[#D6D3D1]"
            />
            <span className="text-xs text-[#57534E] dark:text-[#A8A29E]">
              Also update Available Funds by creating a linked adjustment transaction
            </span>
          </label>

          {syncToFunds && (
            <div>
              <label htmlFor="adj-mode" className="block text-xs font-medium text-[#57534E] dark:text-[#A8A29E] mb-1">
                Payment Mode
              </label>
              <select
                id="adj-mode"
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
          )}

          <label className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] cursor-pointer">
            <input
              type="checkbox"
              checked={allowNegativeBalance}
              onChange={(e) => setAllowNegativeBalance(e.target.checked)}
              className="rounded border-[#D6D3D1]"
            />
            <span>Allow negative remaining balance</span>
          </label>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
            >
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
              {submitting ? 'Applying...' : 'Apply Adjustment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Manual Available Funds Correction Modal ───────────────────────────────── */

interface FundsCorrectionModalProps {
  open: boolean;
  currentAvailableFunds: number;
  onClose: () => void;
  onSuccess: (message: string) => void;
  title?: string;
  defaultReason?: string;
  submitLabel?: string;
}

export function FundsCorrectionModal({
  open,
  currentAvailableFunds,
  onClose,
  onSuccess,
  title = 'Manual Available Funds Correction',
  defaultReason = '',
  submitLabel = 'Record Correction',
}: FundsCorrectionModalProps) {
  const { manualFundsCorrection } = useFinance();
  const [direction, setDirection] = useState<'increase' | 'decrease'>('increase');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => getTodayIstIso());
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [reason, setReason] = useState(defaultReason);
  const [requestId, setRequestId] = useState(() => makeRequestId());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDirection('increase');
    setAmount('');
    setDate(getTodayIstIso());
    setPaymentMethod('Bank Transfer');
    setReason(defaultReason);
    setRequestId(makeRequestId());
    setSubmitting(false);
    setError(null);
  }, [open, defaultReason]);

  if (!open) return null;

  const amtNum = Number(amount) || 0;
  const projected =
    direction === 'increase'
      ? roundInr(currentAvailableFunds + amtNum)
      : roundInr(currentAvailableFunds - amtNum);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const payload: ManualFundsCorrectionInput = {
      requestId,
      direction,
      amount: Number(amount),
      date,
      paymentMethod,
      reason: reason.trim(),
    };

    const res = await manualFundsCorrection(payload);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not apply funds correction.');
      return;
    }
    onSuccess(
      reason.trim().toLowerCase() === 'opening balance'
        ? `Opening balance of ${formatCurrency(amtNum)} recorded in Available Funds.`
        : `Applied funds ${direction} of ${formatCurrency(amtNum)} with a linked ledger entry.`
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="funds-corr-title"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
          <h3 id="funds-corr-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close funds correction modal"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="p-3.5 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between text-xs font-mono tabular-nums">
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Current Available Funds</p>
              <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0] mt-0.5">
                {formatCurrency(currentAvailableFunds)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[#78716C] dark:text-[#A8A29E]">Projected Funds</p>
              <p className="text-sm font-semibold text-[#15803D] dark:text-[#4ADE80] mt-0.5">
                {formatCurrency(projected)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420]">
            <button
              type="button"
              onClick={() => setDirection('increase')}
              aria-pressed={direction === 'increase'}
              className={`py-1.5 text-xs font-medium rounded-md ${
                direction === 'increase'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Add to Funds (+)
            </button>
            <button
              type="button"
              onClick={() => setDirection('decrease')}
              aria-pressed={direction === 'decrease'}
              className={`py-1.5 text-xs font-medium rounded-md ${
                direction === 'decrease'
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              Deduct from Funds (-)
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fc-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Amount (₹ INR)
              </label>
              <input
                id="fc-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="5000"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>

            <div>
              <label htmlFor="fc-date" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                Date
              </label>
              <input
                id="fc-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fc-mode" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Account / Mode
            </label>
            <select
              id="fc-mode"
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

          <div>
            <label htmlFor="fc-reason" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
              Reason
            </label>
            <input
              id="fc-reason"
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Opening bank balance reconciliation, Cash-in-hand update"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
            >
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
              {submitting ? 'Saving...' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
