import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { NavigationView, SalaryRecord, SalaryStatus, Transaction, TransactionType } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  formatCurrency,
  formatIndianDate,
  formatMonthYearIst,
  getIstReferenceDate,
  getTodayIstIso,
} from '../utils/finance';
import { computeMonthlyOverview, getDefaultPaymentDateForMonth, shiftMonthKey } from '../utils/monthly';
import {
  CategoryManagerModal,
  SalaryConfigModal,
  SalaryRecordModal,
} from './MonthlySalaryModals';

interface MonthlySalaryViewProps {
  onAddTransaction: (defaultType: TransactionType, dateIso?: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onNavigate: (view: NavigationView) => void;
}

export function MonthlySalaryView({
  onAddTransaction,
  onEditTransaction,
  onNavigate,
}: MonthlySalaryViewProps) {
  const {
    workspace,
    markSalaryReceived,
    deleteSalaryRecord,
    deleteTransaction,
    recordRecurringForMonth,
    upsertSubscription,
  } = useFinance();

  const today = useMemo(() => getIstReferenceDate(), []);
  const todayIso = useMemo(() => getTodayIstIso(), []);
  const currentMonthKey = todayIso.slice(0, 7);

  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [salaryModalOpen, setSalaryModalOpen] = useState(false);
  const [salaryModalDefaultStatus, setSalaryModalDefaultStatus] = useState<SalaryStatus>('pending');
  const [editingSalary, setEditingSalary] = useState<SalaryRecord | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [recurringModalOpen, setRecurringModalOpen] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Quick add recurring monthly expense modal state
  const [recName, setRecName] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recCatId, setRecCatId] = useState('cat-rent');
  const [recDueDay, setRecDueDay] = useState('5');
  const [recAutoPay, setRecAutoPay] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const overview = useMemo(() => {
    if (!workspace) return null;
    return computeMonthlyOverview(workspace, selectedMonth, today);
  }, [workspace, selectedMonth, today]);

  if (!workspace || !overview) return null;

  const { currency, hideBalances, theme } = workspace.settings;
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#2A2A27' : '#ECEAE4';
  const axisColor = isDark ? '#A8A29E' : '#78716C';

  const expenseCategories = workspace.categories.filter(
    (c) => c.type === 'expense' && c.id !== 'cat-loan-out'
  );
  const salaryHistory = workspace.salaryHistory ?? [];
  const hasComparisonData = overview.comparisonSeries.some((m) => m.income > 0 || m.expenses > 0);

  const defaultDateForSelectedMonth =
    selectedMonth === currentMonthKey
      ? todayIso
      : getDefaultPaymentDateForMonth(selectedMonth, 1);

  const showNotice = (msg: string) => {
    setErrorBanner(null);
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4500);
  };

  const showError = (msg: string) => {
    setNotice(null);
    setErrorBanner(msg);
    window.setTimeout(() => setErrorBanner(null), 5000);
  };

  const openScheduleSalary = (status: SalaryStatus) => {
    setEditingSalary(null);
    setSalaryModalDefaultStatus(status);
    setSalaryModalOpen(true);
  };

  const openEditSalary = (rec: SalaryRecord) => {
    setEditingSalary(rec);
    setSalaryModalDefaultStatus(rec.status);
    setSalaryModalOpen(true);
  };

  const handleMarkReceived = async (record: SalaryRecord) => {
    setBusyActionId(record.id);
    const res = await markSalaryReceived(record.id);
    setBusyActionId(null);
    if (!res.ok) {
      showError(res.error ?? 'Could not mark salary as received.');
      return;
    }
    showNotice(
      `Marked ${formatMonthYearIst(record.monthKey)} salary (${formatCurrency(record.amount)}) as received and added to Available Funds.`
    );
  };

  const handleDeleteSalary = async (record: SalaryRecord) => {
    setBusyActionId(record.id);
    const res = await deleteSalaryRecord(record.id);
    setBusyActionId(null);
    if (!res.ok) {
      showError(res.error ?? 'Could not delete salary record.');
      return;
    }
    showNotice(`Removed salary entry for ${formatMonthYearIst(record.monthKey)}.`);
  };

  const handleRecordRecurring = async (subId: string, name: string, amount: number) => {
    setBusyActionId(subId);
    const res = await recordRecurringForMonth(subId, selectedMonth);
    setBusyActionId(null);
    if (!res.ok) {
      showError(res.error ?? 'Could not record recurring expense.');
      return;
    }
    showNotice(
      `Recorded "${name}" (${formatCurrency(amount)}) for ${overview.monthLabel} and deducted from Available Funds.`
    );
  };

  const openAddRecurringModal = () => {
    setRecName('');
    setRecAmount('');
    setRecCatId(expenseCategories[0]?.id ?? 'cat-rent');
    setRecDueDay('5');
    setRecAutoPay(false);
    setRecError(null);
    setRecurringModalOpen(true);
  };

  const handleCreateRecurring = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = recName.trim();
    const amt = Number(recAmount);
    const day = Math.max(1, Math.min(31, Math.round(Number(recDueDay) || 1)));
    if (cleanName.length < 2) {
      setRecError('Enter a name for the recurring expense (e.g., Apartment Rent, JioFiber).');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setRecError('Enter a valid monthly amount greater than ₹0.');
      return;
    }
    upsertSubscription({
      name: cleanName,
      amount: Math.round(amt * 100) / 100,
      categoryId: recCatId,
      frequency: 'monthly',
      nextDueDate: getDefaultPaymentDateForMonth(selectedMonth, day),
      reminderDays: 3,
      autoPay: recAutoPay,
      status: 'active',
      notes: 'Monthly recurring expense',
      paidMonths: [],
    });
    setRecurringModalOpen(false);
    showNotice(`Added monthly recurring expense "${cleanName}".`);
  };

  return (
    <div className="space-y-7">
      {/* Header + Month Selector + Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Monthly Salary & Expenses
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1 font-mono tabular-nums">
            {overview.monthLabel} · {overview.fyLabel} · Carry-forward & live funds sync
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Month Switcher */}
          <div className="inline-flex items-center rounded-lg bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] p-0.5">
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
              aria-label="Previous month"
              className="p-2 rounded-md text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span
              data-testid="selected-month-label"
              className="px-3 text-xs font-medium text-[#1C1917] dark:text-[#F5F5F0] min-w-[120px] text-center whitespace-nowrap"
            >
              {overview.monthLabel}
            </span>
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
              aria-label="Next month"
              className="p-2 rounded-md text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {selectedMonth !== currentMonthKey && (
            <button
              type="button"
              onClick={() => setSelectedMonth(currentMonthKey)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
            >
              This Month
            </button>
          )}

          <button
            type="button"
            onClick={() => setCategoryModalOpen(true)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1.5 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Categories</span>
          </button>

          <button
            type="button"
            onClick={() => onAddTransaction('income', defaultDateForSelectedMonth)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] whitespace-nowrap"
          >
            Add Additional Income
          </button>

          <button
            type="button"
            onClick={() => onAddTransaction('expense', defaultDateForSelectedMonth)}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Expense</span>
          </button>
        </div>
      </div>

      {/* Notices & Budget Alerts */}
      {notice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-[#F0FDF4] dark:bg-[#13261A] border border-[#BBF7D0] dark:border-[#214D30] text-xs text-[#15803D] dark:text-[#4ADE80] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          {errorBanner}
        </div>
      )}

      {overview.budgetAlerts.length > 0 && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#FDE68A] dark:border-[#57421B]"
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm text-[#92400E] dark:text-[#FCD34D]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Budget Alert ({overview.monthLabel}):</strong>{' '}
              {overview.budgetAlerts
                .map((b) => `${b.categoryName} at ${b.percentUsed}% (${formatCurrency(b.spent, currency, hideBalances)} / ${formatCurrency(b.budget.monthlyLimit, currency, hideBalances)})`)
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('budgets')}
            className="text-xs font-medium text-[#92400E] dark:text-[#FCD34D] underline underline-offset-4 whitespace-nowrap self-start sm:self-auto"
          >
            Manage Budgets
          </button>
        </div>
      )}

      {/* 4-Card Monthly Financial Overview Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" data-testid="monthly-overview-strip">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            Monthly Salary Received
          </p>
          <p
            data-testid="monthly-salary-received"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#15803D] dark:text-[#4ADE80]"
          >
            {formatCurrency(overview.salaryReceived, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
            {overview.salaryPending > 0
              ? `Pending: ${formatCurrency(overview.salaryPending, currency, hideBalances)} (not in funds)`
              : overview.salaryConfig.fixedAmount > 0
              ? `Fixed target: ${formatCurrency(overview.salaryConfig.fixedAmount, currency, hideBalances)}`
              : 'Configure or record salary below'}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            Additional Income
          </p>
          <p
            data-testid="monthly-additional-income"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(overview.additionalIncome, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
            Total income: {formatCurrency(overview.totalMonthlyIncome, currency, hideBalances)}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            Total Expenses
          </p>
          <p
            data-testid="monthly-total-expenses"
            className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(overview.totalExpenses, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
            {overview.salaryReceived > 0
              ? `${overview.salarySpentPct}% of salary spent`
              : `${overview.monthExpenses.length} expense entr${overview.monthExpenses.length === 1 ? 'y' : 'ies'}`}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
            Remaining Monthly Funds
          </p>
          <p
            data-testid="monthly-remaining-funds"
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight ${
              overview.remainingMonthlyFunds >= 0
                ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                : 'text-[#B91C1C] dark:text-[#FCA5A5]'
            }`}
          >
            {formatCurrency(overview.remainingMonthlyFunds, currency, hideBalances)}
          </p>
          <p className="mt-2 text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
            Savings: {formatCurrency(overview.savingsAmount, currency, hideBalances)}
            {overview.salaryReceived > 0 ? ` · ${overview.salarySavedPct}% saved` : ''}
          </p>
        </div>
      </div>

      {/* Carry-Forward, Available Funds & Daily/Weekly/Monthly Spend Strip */}
      <div className="p-4 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
        <div>
          <p className="text-[#78716C] dark:text-[#A8A29E]">Carried Forward</p>
          <p
            data-testid="monthly-carry-forward"
            className="mt-1 font-mono font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(overview.carryForwardBalance, currency, hideBalances)}
          </p>
        </div>
        <div>
          <p className="text-[#78716C] dark:text-[#A8A29E]">Live Available Funds</p>
          <p
            data-testid="monthly-live-balance"
            className="mt-1 font-mono font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]"
          >
            {formatCurrency(overview.totalAvailableBalance, currency, hideBalances)}
          </p>
        </div>
        <div>
          <p className="text-[#78716C] dark:text-[#A8A29E]">Spent Today (IST)</p>
          <p className="mt-1 font-mono font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(overview.dailySpend, currency, hideBalances)}
          </p>
        </div>
        <div>
          <p className="text-[#78716C] dark:text-[#A8A29E]">Last 7 Days Spend</p>
          <p className="mt-1 font-mono font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(overview.weeklySpend, currency, hideBalances)}
          </p>
        </div>
        <div>
          <p className="text-[#78716C] dark:text-[#A8A29E]">Loan / Wallet Sync ({overview.monthLabel.split(' ')[0]})</p>
          <p className="mt-1 font-mono font-semibold tabular-nums text-[#57534E] dark:text-[#D6D3D1]">
            {overview.loanNetFlowInMonth >= 0 ? '+' : ''}
            {formatCurrency(overview.loanNetFlowInMonth, currency, hideBalances)}
          </p>
        </div>
      </div>

      {/* Salary Management Panel */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#ECEAE4] dark:border-[#262623]">
          <div>
            <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
              Monthly Salary Management
            </h3>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
              {overview.salaryConfig.fixedAmount > 0 ? (
                <>
                  Fixed Salary:{' '}
                  <strong className="font-mono text-[#1C1917] dark:text-[#F5F5F0]">
                    {formatCurrency(overview.salaryConfig.fixedAmount, currency, hideBalances)}
                  </strong>{' '}
                  · Day {overview.salaryConfig.payDay}
                  {overview.salaryConfig.source ? ` · ${overview.salaryConfig.source}` : ''} ·{' '}
                  {overview.salaryConfig.paymentMethod}
                </>
              ) : (
                'Set your fixed monthly salary or log salary payments manually. Funds update only when marked received.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setConfigModalOpen(true)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1.5"
            >
              <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{overview.salaryConfig.fixedAmount > 0 ? 'Edit Fixed Salary' : 'Set Fixed Salary'}</span>
            </button>

            {!overview.salaryRecord && (
              <>
                <button
                  type="button"
                  onClick={() => openScheduleSalary('pending')}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                >
                  Schedule Pending
                </button>
                <button
                  type="button"
                  onClick={() => openScheduleSalary('received')}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#15803D] text-white hover:bg-[#166534] flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Record Received Salary</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Selected Month Salary Status Card */}
        {overview.salaryRecord ? (
          <div
            data-testid="selected-month-salary-card"
            className="p-4 rounded-xl bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  {overview.monthLabel} Salary — {overview.salaryRecord.source}
                </span>
                <span
                  className={`text-xs font-medium ${
                    overview.salaryRecord.status === 'received'
                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                      : 'text-[#B45309] dark:text-[#FBBF24]'
                  }`}
                >
                  · {overview.salaryRecord.status === 'received' ? 'Received' : 'Pending'}
                </span>
              </div>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                {formatCurrency(overview.salaryRecord.amount, currency, hideBalances)} · Date:{' '}
                {formatIndianDate(overview.salaryRecord.paymentDate)} · {overview.salaryRecord.paymentMethod}
                {overview.salaryRecord.notes ? ` · ${overview.salaryRecord.notes}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {overview.salaryRecord.status === 'pending' ? (
                <button
                  type="button"
                  disabled={busyActionId === overview.salaryRecord.id}
                  onClick={() => void handleMarkReceived(overview.salaryRecord!)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#15803D] text-white hover:bg-[#166534] disabled:opacity-60 flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Mark as Received</span>
                </button>
              ) : (
                <span className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#F0FDF4] dark:bg-[#13261A] text-[#15803D] dark:text-[#4ADE80] border border-[#BBF7D0] dark:border-[#214D30] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Credited to Funds</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => openEditSalary(overview.salaryRecord!)}
                aria-label={`Edit salary for ${overview.monthLabel}`}
                className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#ECEAE4] dark:hover:bg-[#242420]"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={busyActionId === overview.salaryRecord.id}
                onClick={() => void handleDeleteSalary(overview.salaryRecord!)}
                aria-label={`Delete salary for ${overview.monthLabel}`}
                className="p-2 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-[#FAF9F6] dark:bg-[#141413] border border-dashed border-[#D6D3D1] dark:border-[#333330] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
              No salary recorded yet for <strong className="text-[#1C1917] dark:text-[#F5F5F0]">{overview.monthLabel}</strong>.
              {overview.salaryConfig.fixedAmount > 0
                ? ` Your configured fixed salary (${formatCurrency(overview.salaryConfig.fixedAmount, currency, hideBalances)}) will not enter Available Funds until you mark it received.`
                : ' Add your monthly salary as Pending or Received whenever you are ready.'}
            </p>
            <button
              type="button"
              onClick={() => openScheduleSalary('pending')}
              className="text-xs font-medium text-[#1C1917] dark:text-[#F5F5F0] underline underline-offset-4 whitespace-nowrap self-start sm:self-auto"
            >
              Add {overview.monthLabel.split(' ')[0]} salary
            </button>
          </div>
        )}

        {/* Salary & Additional Income History */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E] mb-3">
              Salary History ({salaryHistory.length})
            </h4>
            {salaryHistory.length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] py-4">
                No monthly salary entries recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                {salaryHistory.slice(0, 6).map((rec) => (
                  <div key={rec.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        {formatMonthYearIst(rec.monthKey)} · {rec.source}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-[#78716C] dark:text-[#A8A29E]">
                        {formatIndianDate(rec.paymentDate)} · {rec.paymentMethod} ·{' '}
                        <span
                          className={
                            rec.status === 'received'
                              ? 'text-[#15803D] dark:text-[#4ADE80]'
                              : 'text-[#B45309] dark:text-[#FBBF24]'
                          }
                        >
                          {rec.status === 'received' ? 'Received' : 'Pending'}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-sm font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                        {formatCurrency(rec.amount, currency, hideBalances)}
                      </span>
                      {rec.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleMarkReceived(rec)}
                          className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#15803D] text-white hover:bg-[#166534]"
                        >
                          Receive
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E]">
                Additional Income in {overview.monthLabel.split(' ')[0]}
              </h4>
              <button
                type="button"
                onClick={() => onAddTransaction('income', defaultDateForSelectedMonth)}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                + Add
              </button>
            </div>
            {overview.monthIncome.filter((tx) => !tx.salaryRecordId && tx.categoryId !== 'cat-salary')
              .length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] py-4">
                No bonuses, freelance payments, or other earnings recorded in {overview.monthLabel}.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                {overview.monthIncome
                  .filter((tx) => !tx.salaryRecordId && tx.categoryId !== 'cat-salary')
                  .map((tx) => {
                    const cat = workspace.categories.find((c) => c.id === tx.categoryId);
                    return (
                      <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                            {tx.title}
                          </p>
                          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                            {cat?.icon ? `${cat.icon} ` : ''}
                            {cat?.name ?? 'Other Income'} · {formatIndianDate(tx.date)} · {tx.paymentMethod}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-sm font-medium tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                            +{formatCurrency(tx.amount, currency, hideBalances)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onEditTransaction(tx)}
                            aria-label={`Edit '${tx.title}'`}
                            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteTransaction(tx.id)}
                            aria-label={`Delete '${tx.title}'`}
                            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Month-over-Month Chart + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Monthly Income vs Expenses Comparison
              </h3>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5 font-mono tabular-nums">
                {overview.previousMonth.expenses > 0
                  ? `vs ${overview.previousMonth.label}: ${
                      overview.previousMonth.expenseDelta >= 0 ? '+' : ''
                    }${formatCurrency(overview.previousMonth.expenseDelta, currency, hideBalances)} (${
                      (overview.previousMonth.expenseDeltaPct ?? 0) >= 0 ? '+' : ''
                    }${overview.previousMonth.expenseDeltaPct ?? 0}%)`
                  : `6-month window ending ${overview.monthLabel}`}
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

          {!hasComparisonData ? (
            <div className="h-[250px] flex flex-col items-center justify-center text-center px-4 rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-dashed border-[#E7E5E0] dark:border-[#2A2A27]">
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                No monthly comparison data yet
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1 max-w-sm">
                Mark your salary received or record your first expense to compare spending across months.
              </p>
            </div>
          ) : (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview.comparisonSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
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
                  <Bar dataKey="income" name="Total Income" fill="#15803D" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar
                    dataKey="expenses"
                    name="Expenses"
                    fill={isDark ? '#A8A29E' : '#44403C'}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Category-wise Spending Breakdown */}
        <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Category Spending
                </h3>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                  {overview.biggestCategory
                    ? `Top: ${overview.biggestCategory.icon} ${overview.biggestCategory.name} (${overview.biggestCategory.share}%)`
                    : `Breakdown for ${overview.monthLabel}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCategoryModalOpen(true)}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                Edit
              </button>
            </div>

            {overview.categoryBreakdown.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
                  No expenses logged in {overview.monthLabel}.
                </p>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                  10 default categories ready — plus custom categories anytime.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {overview.categoryBreakdown.slice(0, 7).map((item) => (
                  <div key={item.categoryId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                        <span className="mr-1.5" aria-hidden="true">
                          {item.icon}
                        </span>
                        {item.name}
                      </span>
                      <span className="font-mono tabular-nums text-[#57534E] dark:text-[#D6D3D1] shrink-0">
                        {formatCurrency(item.amount, currency, hideBalances)} · {item.share}%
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

          <div className="pt-4 mt-5 border-t border-[#ECEAE4] dark:border-[#262623] flex items-center justify-between text-xs text-[#78716C] dark:text-[#A8A29E]">
            <span>{expenseCategories.length} expense categories</span>
            <button
              type="button"
              onClick={() => onNavigate('budgets')}
              className="font-medium text-[#1C1917] dark:text-[#F5F5F0] hover:underline"
            >
              Set category budgets
            </button>
          </div>
        </section>
      </div>

      {/* Bottom Split: Monthly Expenses Table + Recurring Monthly Expenses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Expenses in {overview.monthLabel} ({overview.monthExpenses.length})
              </h3>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                Every recorded expense deducts from Available Funds immediately.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onAddTransaction('expense', defaultDateForSelectedMonth)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
            >
              + Add Expense
            </button>
          </div>

          {overview.monthExpenses.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                No expenses recorded for {overview.monthLabel}
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                Start by adding your first expense — rent, fuel, dining, utilities, or EMIs.
              </p>
              <button
                type="button"
                onClick={() => onAddTransaction('expense', defaultDateForSelectedMonth)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
              >
                Add First Expense
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
              {overview.monthExpenses.map((tx) => {
                const cat = workspace.categories.find((c) => c.id === tx.categoryId);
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
                        {cat?.icon ? `${cat.icon} ` : ''}
                        {cat?.name ?? 'Personal & Miscellaneous'} · {formatIndianDate(tx.date)} ·{' '}
                        {tx.paymentMethod}
                        {tx.recurrence !== 'none' ? ` · ${tx.recurrence}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-sm font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                        -{formatCurrency(tx.amount, currency, hideBalances)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onEditTransaction(tx)}
                        aria-label={`Edit '${tx.title}'`}
                        className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTransaction(tx.id)}
                        aria-label={`Delete '${tx.title}'`}
                        className="p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recurring Monthly Expenses (Duplicate-Safe) */}
        <section className="p-6 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Recurring Monthly
              </h3>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                Rent, bills & EMIs · Duplicate-safe
              </p>
            </div>
            <button
              type="button"
              onClick={openAddRecurringModal}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
            >
              + Add
            </button>
          </div>

          {overview.recurringItems.length === 0 ? (
            <div className="py-8 text-center space-y-2.5">
              <CalendarClock className="w-5 h-5 mx-auto text-[#A8A29E]" aria-hidden="true" />
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                No recurring monthly expenses configured yet. Add rent, broadband, or EMIs to record them in one click each month.
              </p>
              <button
                type="button"
                onClick={openAddRecurringModal}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
              >
                Add Recurring Expense
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
              {overview.recurringItems.map((item) => {
                const { subscription: sub, recordedInMonth } = item;
                return (
                  <div key={sub.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                          {item.categoryIcon} {sub.name}
                        </p>
                        <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                          {item.categoryName} · Due {formatIndianDate(sub.nextDueDate)}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0] shrink-0">
                        {formatCurrency(sub.amount, currency, hideBalances)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      {recordedInMonth ? (
                        <span className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80] flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Recorded for {overview.monthLabel.split(' ')[0]}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyActionId === sub.id}
                          onClick={() => void handleRecordRecurring(sub.id, sub.name, sub.amount)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] disabled:opacity-60"
                        >
                          Record for {overview.monthLabel.split(' ')[0]}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Modals */}
      <SalaryConfigModal
        open={configModalOpen}
        initialConfig={overview.salaryConfig}
        onClose={() => setConfigModalOpen(false)}
        onSuccess={showNotice}
      />

      <SalaryRecordModal
        open={salaryModalOpen}
        monthKey={selectedMonth}
        salaryConfig={overview.salaryConfig}
        editingRecord={editingSalary}
        defaultStatus={salaryModalDefaultStatus}
        onClose={() => setSalaryModalOpen(false)}
        onSuccess={showNotice}
      />

      <CategoryManagerModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        onSuccess={showNotice}
      />

      {recurringModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-rec-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
              <h3 id="quick-rec-title" className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Add Recurring Monthly Expense
              </h3>
              <button
                type="button"
                onClick={() => setRecurringModalOpen(false)}
                aria-label="Close recurring expense modal"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRecurring} className="p-6 space-y-4">
              <div>
                <label htmlFor="qrec-name" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Expense Name
                </label>
                <input
                  id="qrec-name"
                  type="text"
                  required
                  value={recName}
                  onChange={(e) => setRecName(e.target.value)}
                  placeholder="e.g., Apartment Rent, JioFiber Broadband"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="qrec-amount" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Monthly Amount (₹)
                  </label>
                  <input
                    id="qrec-amount"
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={recAmount}
                    onChange={(e) => setRecAmount(e.target.value)}
                    placeholder="1179"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
                <div>
                  <label htmlFor="qrec-day" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                    Due Day (1–31)
                  </label>
                  <input
                    id="qrec-day"
                    type="number"
                    min="1"
                    max="31"
                    value={recDueDay}
                    onChange={(e) => setRecDueDay(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="qrec-cat" className="block text-sm font-medium text-[#44403C] dark:text-[#D6D3D1] mb-1">
                  Category
                </label>
                <select
                  id="qrec-cat"
                  value={recCatId}
                  onChange={(e) => setRecCatId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#141413] border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                >
                  {expenseCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon ? `${c.icon} ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={recAutoPay}
                  onChange={(e) => setRecAutoPay(e.target.checked)}
                  className="rounded border-[#D6D3D1]"
                />
                <span>Auto-pay enabled via bank mandate / NACH</span>
              </label>

              {recError && <p role="alert" className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{recError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRecurringModalOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg text-[#57534E] dark:text-[#A8A29E]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Save Recurring Expense
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
