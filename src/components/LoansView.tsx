import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { LoanCategory, LoanDirection, LoanRecord, LoanStatus } from '../types/finance';
import { LOAN_CATEGORIES } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeDashboardMetrics, formatCurrency, formatIndianDate, getTodayIstIso } from '../utils/finance';
import {
  buildLoanTimeline,
  computeLoanDashboardSummary,
  computeLoanMetrics,
  formatAuditActionLabel,
} from '../utils/loans';
import {
  AdjustLoanModal,
  FundsCorrectionModal,
  LoanFormModal,
  RecordPaymentModal,
} from './LoanModals';

type ViewTab = 'all' | 'borrowed' | 'lent' | 'timeline';

export function LoansView() {
  const { workspace, deleteLoan, deleteLoanPayment } = useFinance();

  const [activeTab, setActiveTab] = useState<ViewTab>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | LoanStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LoanCategory>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [expandedLoanId, setExpandedLoanId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<LoanRecord | null>(null);
  const [defaultDirection, setDefaultDirection] = useState<LoanDirection>('borrowed');
  const [paymentLoan, setPaymentLoan] = useState<LoanRecord | null>(null);
  const [adjustLoan, setAdjustLoan] = useState<LoanRecord | null>(null);
  const [fundsCorrOpen, setFundsCorrOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const todayIso = useMemo(() => getTodayIstIso(), []);
  const loans = workspace?.loans ?? [];

  const summary = useMemo(
    () => computeLoanDashboardSummary(loans, todayIso),
    [loans, todayIso]
  );

  const availableFunds = useMemo(() => {
    if (!workspace) return 0;
    return computeDashboardMetrics(workspace.transactions, 'monthly').totalBalance;
  }, [workspace]);

  const filteredLoans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loans
      .map((loan) => ({ loan, metrics: computeLoanMetrics(loan, todayIso) }))
      .filter(({ loan, metrics }) => {
        if (activeTab === 'borrowed' && loan.direction !== 'borrowed') return false;
        if (activeTab === 'lent' && loan.direction !== 'lent') return false;
        if (statusFilter !== 'all' && metrics.status !== statusFilter) return false;
        if (categoryFilter !== 'all' && loan.category !== categoryFilter) return false;
        if (dateFrom && loan.startDate < dateFrom) return false;
        if (dateTo && loan.startDate > dateTo) return false;
        if (q) {
          const hit =
            loan.counterparty.toLowerCase().includes(q) ||
            loan.description.toLowerCase().includes(q) ||
            loan.category.toLowerCase().includes(q) ||
            loan.paymentMethod.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const order: Record<LoanStatus, number> = { overdue: 0, active: 1, settled: 2 };
        if (order[a.metrics.status] !== order[b.metrics.status]) {
          return order[a.metrics.status] - order[b.metrics.status];
        }
        return b.loan.updatedAt.localeCompare(a.loan.updatedAt);
      });
  }, [loans, todayIso, activeTab, statusFilter, categoryFilter, dateFrom, dateTo, search]);

  const timelineItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return buildLoanTimeline(loans).filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (dateFrom && item.date < dateFrom) return false;
      if (dateTo && item.date > dateTo) return false;
      if (q) {
        const hit =
          item.counterparty.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.detail.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [loans, categoryFilter, dateFrom, dateTo, search]);

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const showToast = (msg: string) => {
    setErrorBanner(null);
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4500);
  };

  const openAddLoan = (dir: LoanDirection = 'borrowed') => {
    setEditingLoan(null);
    setDefaultDirection(dir);
    setLoanModalOpen(true);
  };

  const openEditLoan = (loan: LoanRecord) => {
    setEditingLoan(loan);
    setDefaultDirection(loan.direction);
    setLoanModalOpen(true);
  };

  const handleDeleteLoan = async (loan: LoanRecord) => {
    const res = await deleteLoan(loan.id, false);
    setConfirmDeleteId(null);
    if (!res.ok) {
      setErrorBanner(res.error ?? 'Could not delete loan.');
      return;
    }
    if (expandedLoanId === loan.id) setExpandedLoanId(null);
    showToast(`Deleted loan for ${loan.counterparty} and reversed linked wallet entries.`);
  };

  const handleReversePayment = async (loan: LoanRecord, paymentId: string) => {
    const res = await deleteLoanPayment(loan.id, paymentId);
    if (!res.ok) {
      setErrorBanner(res.error ?? 'Could not reverse payment.');
      return;
    }
    showToast(`Reversed payment and updated remaining balance for ${loan.counterparty}.`);
  };

  const dueAlerts = summary.upcomingDue.filter((d) => d.isOverdue || d.isDueSoon);
  const hasFilters =
    Boolean(search.trim()) ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Loans & Borrowings
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Manage money borrowed and lent in INR with automatic balance tracking and live available funds sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setFundsCorrOpen(true)}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Scale className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Funds Correction</span>
          </button>
          <button
            type="button"
            onClick={() => openAddLoan('borrowed')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Loan</span>
          </button>
        </div>
      </div>

      {/* Notices */}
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

      {/* Due-Date & Overdue Alerts */}
      {dueAlerts.length > 0 && (
        <div className="px-4 py-3 rounded-xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#FDE68A] dark:border-[#57421B] flex items-center gap-2.5 text-sm text-[#92400E] dark:text-[#FCD34D]">
          <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Repayment reminder:</strong>{' '}
            {dueAlerts
              .slice(0, 3)
              .map(
                (item) =>
                  `${item.counterparty} (${item.direction === 'borrowed' ? 'Pay' : 'Collect'} ${formatCurrency(item.outstandingBalance, currency, hideBalances)}, ${
                    item.isOverdue
                      ? `overdue by ${Math.abs(item.daysUntilDue)}d`
                      : item.daysUntilDue === 0
                      ? 'due today'
                      : `due ${formatIndianDate(item.dueDate)}`
                  })`
              )
              .join(' · ')}
          </span>
        </div>
      )}

      {/* Loan Dashboard Summary Cards (All 6 Core Balances + Live Synced Available Funds) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" data-testid="loan-summary-cards">
        {/* Debt Summary Card */}
        <section className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Total Outstanding Debt
            </p>
            <span className="text-xs text-[#9A3412] dark:text-[#FDBA74] font-medium flex items-center gap-1">
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              {summary.activeDebtCount} active
            </span>
          </div>
          <p
            data-testid="loan-outstanding-debt"
            className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(summary.totalOutstandingDebt, currency, hideBalances)}
          </p>
          <div className="pt-3 border-t border-[#ECEAE4] dark:border-[#262623] grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Total Borrowed</p>
              <p
                data-testid="loan-total-borrowed"
                className="mt-0.5 font-mono font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]"
              >
                {formatCurrency(summary.totalBorrowed, currency, hideBalances)}
              </p>
            </div>
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Total Repaid</p>
              <p
                data-testid="loan-total-repaid"
                className="mt-0.5 font-mono font-medium tabular-nums text-[#15803D] dark:text-[#4ADE80]"
              >
                {formatCurrency(summary.totalRepaid, currency, hideBalances)}
              </p>
            </div>
          </div>
        </section>

        {/* Receivables Summary Card */}
        <section className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Total Receivables Pending
            </p>
            <span className="text-xs text-[#15803D] dark:text-[#4ADE80] font-medium flex items-center gap-1">
              <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
              {summary.activeReceivableCount} pending
            </span>
          </div>
          <p
            data-testid="loan-receivables-pending"
            className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#15803D] dark:text-[#4ADE80]"
          >
            {formatCurrency(summary.totalReceivablesPending, currency, hideBalances)}
          </p>
          <div className="pt-3 border-t border-[#ECEAE4] dark:border-[#262623] grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Total Money Lent</p>
              <p
                data-testid="loan-total-lent"
                className="mt-0.5 font-mono font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]"
              >
                {formatCurrency(summary.totalLent, currency, hideBalances)}
              </p>
            </div>
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Received Back</p>
              <p
                data-testid="loan-total-received"
                className="mt-0.5 font-mono font-medium tabular-nums text-[#15803D] dark:text-[#4ADE80]"
              >
                {formatCurrency(summary.totalReceivedBack, currency, hideBalances)}
              </p>
            </div>
          </div>
        </section>

        {/* Available Funds Sync + Upcoming Dates Card */}
        <section className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
              Synced Available Funds
            </p>
            <span className="text-xs text-[#78716C] dark:text-[#A8A29E]">
              Live wallet
            </span>
          </div>
          <p
            data-testid="loan-synced-funds"
            className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-[#1C1917] dark:text-[#F5F5F0]"
          >
            {formatCurrency(availableFunds, currency, hideBalances)}
          </p>
          <div className="pt-3 border-t border-[#ECEAE4] dark:border-[#262623] grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Net Loan Position</p>
              <p
                className={`mt-0.5 font-mono font-medium tabular-nums ${
                  summary.netLoanPosition >= 0
                    ? 'text-[#15803D] dark:text-[#4ADE80]'
                    : 'text-[#9A3412] dark:text-[#FDBA74]'
                }`}
              >
                {summary.netLoanPosition >= 0 ? '+' : ''}
                {formatCurrency(summary.netLoanPosition, currency, hideBalances)}
              </p>
            </div>
            <div>
              <p className="text-[#78716C] dark:text-[#A8A29E]">Upcoming Due</p>
              <p className="mt-0.5 font-mono font-medium tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
                {summary.upcomingDue.length} scheduled
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Main Split: Filter + Loan List / Timeline on Left (2 cols), Upcoming Repayments on Right (1 col) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-4">
          {/* Tabs & Filter Toolbar */}
          <div className="p-4 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Loans view mode"
                className="inline-flex p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420] overflow-x-auto"
              >
                {(
                  [
                    { id: 'all', label: `All (${loans.length})` },
                    { id: 'borrowed', label: 'Borrowed (I Owe)' },
                    { id: 'lent', label: 'Lent (Receivables)' },
                    { id: 'timeline', label: 'Activity Timeline' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === tab.id
                        ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                        : 'text-[#57534E] dark:text-[#A8A29E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                    setCategoryFilter('all');
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4"
                >
                  Reset filters
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="relative lg:col-span-2">
                <Search
                  className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Filter loans by person or note"
                  placeholder="Search person, bank, or note..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              </div>

              <select
                aria-label="Filter by loan category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | LoanCategory)}
                className="px-2.5 py-2 text-xs rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
              >
                <option value="all">All Categories</option>
                {LOAN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {activeTab !== 'timeline' ? (
                <select
                  aria-label="Filter by loan status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | LoanStatus)}
                  className="px-2.5 py-2 text-xs rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="overdue">Overdue</option>
                  <option value="settled">Settled</option>
                </select>
              ) : (
                <input
                  type="date"
                  aria-label="Filter from date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
                />
              )}

              <input
                type="date"
                aria-label={activeTab === 'timeline' ? 'Filter to date' : 'Filter by start date from'}
                value={activeTab === 'timeline' ? dateTo : dateFrom}
                onChange={(e) =>
                  activeTab === 'timeline' ? setDateTo(e.target.value) : setDateFrom(e.target.value)
                }
                title={activeTab === 'timeline' ? 'To date' : 'Loans from date'}
                className="px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
              />
            </div>
          </div>

          {/* Loans List OR Activity Timeline */}
          {activeTab === 'timeline' ? (
            <section className="rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                  Complete Loan Activity & Audit Timeline ({timelineItems.length})
                </h3>
              </div>
              {timelineItems.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#78716C] dark:text-[#A8A29E]">
                  {loans.length === 0
                    ? 'No loan activity yet. Add a loan or borrowing to start tracking repayments.'
                    : 'No loan activity matches your current filters.'}
                </div>
              ) : (
                <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                  {timelineItems.map((item) => (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                          {formatIndianDate(item.date)} · {item.counterparty} · {item.category}
                          {item.paymentMethod ? ` · ${item.paymentMethod}` : ''}
                        </p>
                        {item.detail && (
                          <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">{item.detail}</p>
                        )}
                      </div>
                      <div className="text-left sm:text-right shrink-0 font-mono tabular-nums">
                        {item.amount !== undefined && (
                          <p
                            className={`text-sm font-medium ${
                              item.kind === 'payment' && item.direction === 'lent'
                                ? 'text-[#15803D] dark:text-[#4ADE80]'
                                : 'text-[#1C1917] dark:text-[#F5F5F0]'
                            }`}
                          >
                            {formatCurrency(Math.abs(item.amount), currency, hideBalances)}
                          </p>
                        )}
                        {item.balanceAfter !== undefined && (
                          <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E]">
                            Bal: {formatCurrency(item.balanceAfter, currency, hideBalances)}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : filteredLoans.length === 0 ? (
            <div className="p-12 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] text-center space-y-3">
              <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
                {loans.length === 0
                  ? 'No loans or borrowings tracked yet. Add a loan you owe or money lent to someone.'
                  : 'No loans match your current filter selection.'}
              </p>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openAddLoan('borrowed')}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Add Borrowing
                </button>
                <button
                  type="button"
                  onClick={() => openAddLoan('lent')}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                >
                  Record Money Lent
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredLoans.map(({ loan, metrics }) => {
                const isBorrowed = loan.direction === 'borrowed';
                const isExpanded = expandedLoanId === loan.id;
                const barColor =
                  metrics.status === 'settled'
                    ? '#15803D'
                    : metrics.status === 'overdue'
                    ? '#B91C1C'
                    : isBorrowed
                    ? '#44403C'
                    : '#0F766E';

                return (
                  <article
                    key={loan.id}
                    data-testid={`loan-card-${loan.id}`}
                    className="rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] overflow-hidden"
                  >
                    <div className="p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                              {loan.counterparty}
                            </h3>
                            <span className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                              · {isBorrowed ? 'Borrowed (I Owe)' : 'Lent (Receivable)'} · {loan.category}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-[#78716C] dark:text-[#A8A29E]">
                            <span>Started {formatIndianDate(loan.startDate)}</span>
                            {loan.dueDate && (
                              <span
                                className={
                                  metrics.isOverdue
                                    ? 'text-[#B91C1C] dark:text-[#FCA5A5] font-medium'
                                    : metrics.isDueSoon
                                    ? 'text-[#B45309] dark:text-[#FBBF24] font-medium'
                                    : ''
                                }
                              >
                                · Due {formatIndianDate(loan.dueDate)}
                                {metrics.status !== 'settled' && metrics.daysUntilDue !== null
                                  ? metrics.daysUntilDue < 0
                                    ? ` (${Math.abs(metrics.daysUntilDue)}d overdue)`
                                    : metrics.daysUntilDue === 0
                                    ? ' (today)'
                                    : ` (in ${metrics.daysUntilDue}d)`
                                  : ''}
                              </span>
                            )}
                            {metrics.status === 'settled' && (
                              <span className="text-[#15803D] dark:text-[#4ADE80] font-sans font-medium">
                                · Settled
                              </span>
                            )}
                            {loan.interestRate ? <span>· {loan.interestRate}% p.a.</span> : null}
                            {loan.interestAmount ? (
                              <span>· Interest {formatCurrency(loan.interestAmount, currency, hideBalances)}</span>
                            ) : null}
                          </div>

                          {loan.description && (
                            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] pt-0.5">
                              {loan.description}
                            </p>
                          )}
                        </div>

                        <div className="sm:text-right shrink-0">
                          <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E]">
                            {isBorrowed ? 'Remaining Debt' : 'Pending Receivable'}
                          </p>
                          <p
                            className={`font-mono text-xl font-semibold tabular-nums ${
                              metrics.status === 'settled'
                                ? 'text-[#15803D] dark:text-[#4ADE80]'
                                : isBorrowed
                                ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                                : 'text-[#0F766E] dark:text-[#5EEAD4]'
                            }`}
                          >
                            {formatCurrency(metrics.outstandingBalance, currency, hideBalances)}
                          </p>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                          <span>
                            {isBorrowed ? 'Repaid' : 'Received'}{' '}
                            <strong className="text-[#1C1917] dark:text-[#F5F5F0] font-medium">
                              {formatCurrency(metrics.totalPaid, currency, hideBalances)}
                            </strong>{' '}
                            of {formatCurrency(metrics.totalPayable, currency, hideBalances)}
                          </span>
                          <span>{metrics.progressPct}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#ECEAE4] dark:bg-[#2A2A27] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.max(metrics.totalPaid > 0 ? 4 : 0, metrics.progressPct)}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                      </div>

                      {/* Action Footer */}
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPaymentLoan(loan)}
                            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors whitespace-nowrap"
                          >
                            {isBorrowed ? 'Record Repayment' : 'Record Receipt'}
                          </button>

                          <button
                            type="button"
                            onClick={() => setAdjustLoan(loan)}
                            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors flex items-center gap-1 whitespace-nowrap"
                          >
                            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                            <span>Adjust</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setExpandedLoanId(isExpanded ? null : loan.id)}
                            aria-expanded={isExpanded}
                            className="px-3 py-1.5 text-xs font-medium rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] flex items-center gap-1 whitespace-nowrap"
                          >
                            <span>
                              History ({loan.payments.length} pay · {loan.auditLog.length} log)
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditLoan(loan)}
                            aria-label={`Edit loan for ${loan.counterparty}`}
                            className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          {confirmDeleteId === loan.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeleteLoan(loan)}
                                className="px-2.5 py-1 text-xs font-medium rounded-md bg-[#B91C1C] text-white"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-xs text-[#78716C]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(loan.id)}
                              aria-label={`Delete loan for ${loan.counterparty}`}
                              className="p-2 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Expanded Payment History & Audit Log */}
                    {isExpanded && (
                      <div className="px-5 py-4 bg-[#FAF9F6] dark:bg-[#141413] border-t border-[#E7E5E0] dark:border-[#2A2A27] space-y-5">
                        {/* Payment History */}
                        <div className="space-y-2">
                          <h4 className="text-xs font-semibold text-[#57534E] dark:text-[#A8A29E]">
                            Payment History ({loan.payments.length})
                          </h4>
                          {loan.payments.length === 0 ? (
                            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                              No repayments recorded yet.
                            </p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="border-b border-[#E7E5E0] dark:border-[#2A2A27] text-[#78716C] dark:text-[#A8A29E]">
                                    <th className="py-2 pr-3 font-medium">Date</th>
                                    <th className="py-2 px-3 font-medium">Mode</th>
                                    <th className="py-2 px-3 font-medium">Notes</th>
                                    <th className="py-2 px-3 font-medium text-right">Paid</th>
                                    <th className="py-2 px-3 font-medium text-right">Remaining</th>
                                    <th className="py-2 pl-3 font-medium text-right">Reverse</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                                  {loan.payments.map((pay) => (
                                    <tr key={pay.id}>
                                      <td className="py-2 pr-3 font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E] whitespace-nowrap">
                                        {formatIndianDate(pay.date)}
                                      </td>
                                      <td className="py-2 px-3 text-[#57534E] dark:text-[#D6D3D1] whitespace-nowrap">
                                        {pay.paymentMethod}
                                      </td>
                                      <td className="py-2 px-3 text-[#57534E] dark:text-[#A8A29E] max-w-[200px] truncate">
                                        {pay.notes || '—'}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono font-medium tabular-nums text-[#15803D] dark:text-[#4ADE80] whitespace-nowrap">
                                        {formatCurrency(pay.amount, currency, hideBalances)}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[#1C1917] dark:text-[#F5F5F0] whitespace-nowrap">
                                        {formatCurrency(pay.balanceAfter, currency, hideBalances)}
                                      </td>
                                      <td className="py-2 pl-3 text-right">
                                        <button
                                          type="button"
                                          onClick={() => void handleReversePayment(loan, pay.id)}
                                          aria-label={`Reverse payment of ${pay.amount}`}
                                          title="Reverse payment and linked wallet entry"
                                          className="p-1 rounded text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5]"
                                        >
                                          <RotateCcw className="w-3.5 h-3.5" />
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>

                        {/* Audit Trail */}
                        <div className="space-y-2 pt-3 border-t border-[#E7E5E0] dark:border-[#2A2A27]">
                          <h4 className="text-xs font-semibold text-[#57534E] dark:text-[#A8A29E]">
                            Audit History ({loan.auditLog.length})
                          </h4>
                          <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                            {loan.auditLog.map((aud) => (
                              <div key={aud.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                                <div className="min-w-0">
                                  <p className="text-[#1C1917] dark:text-[#F5F5F0] font-medium">
                                    {formatAuditActionLabel(aud.action)} · {aud.summary}
                                  </p>
                                  {aud.reason && (
                                    <p className="text-[#78716C] dark:text-[#A8A29E] mt-0.5">
                                      {aud.reason}
                                    </p>
                                  )}
                                </div>
                                <span className="font-mono text-[11px] tabular-nums text-[#78716C] dark:text-[#A8A29E] shrink-0">
                                  {formatIndianDate(aud.timestamp.slice(0, 10))}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Sidebar: Upcoming Repayment Dates & Quick Actions */}
        <aside className="space-y-4">
          <section className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F0]">
                Upcoming Repayment Dates
              </h3>
              <Clock className="w-4 h-4 text-[#78716C]" aria-hidden="true" />
            </div>

            {summary.upcomingDue.length === 0 ? (
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                No upcoming loan due dates scheduled.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                {summary.upcomingDue.map((item) => {
                  const targetLoan = loans.find((l) => l.id === item.loanId);
                  return (
                    <div key={item.loanId} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                            {item.counterparty}
                          </p>
                          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                            {formatIndianDate(item.dueDate)} ·{' '}
                            <span
                              className={
                                item.isOverdue
                                  ? 'text-[#B91C1C] dark:text-[#FCA5A5] font-medium'
                                  : item.isDueSoon
                                  ? 'text-[#B45309] dark:text-[#FBBF24] font-medium'
                                  : ''
                              }
                            >
                              {item.isOverdue
                                ? `${Math.abs(item.daysUntilDue)}d overdue`
                                : item.daysUntilDue === 0
                                ? 'Due today'
                                : `In ${item.daysUntilDue}d`}
                            </span>
                          </p>
                        </div>
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                            item.direction === 'borrowed'
                              ? 'text-[#1C1917] dark:text-[#F5F5F0]'
                              : 'text-[#15803D] dark:text-[#4ADE80]'
                          }`}
                        >
                          {formatCurrency(item.outstandingBalance, currency, hideBalances)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#78716C] dark:text-[#A8A29E]">
                          {item.direction === 'borrowed' ? 'To pay' : 'To receive'} · {item.category}
                        </span>
                        {targetLoan && (
                          <button
                            type="button"
                            onClick={() => setPaymentLoan(targetLoan)}
                            className="font-medium text-[#1C1917] dark:text-[#F5F5F0] hover:underline"
                          >
                            {item.direction === 'borrowed' ? 'Pay now' : 'Mark received'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="p-5 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] space-y-2.5 text-xs text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
            <div className="flex items-center gap-2 text-[#1C1917] dark:text-[#F5F5F0] font-semibold">
              <AlertTriangle className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Automatic Funds Sync Active</span>
            </div>
            <p>
              Borrowings and received repayments automatically increase your Available Funds; loans lent and debt repayments automatically decrease Available Funds.
            </p>
            <p>
              Every update creates a linked transaction in your ledger while staying excluded from monthly operating income and expenses so repayments are never double-counted.
            </p>
          </section>
        </aside>
      </div>

      {/* Modals */}
      <LoanFormModal
        open={loanModalOpen}
        editingLoan={editingLoan}
        defaultDirection={defaultDirection}
        onClose={() => setLoanModalOpen(false)}
        onSuccess={showToast}
      />

      <RecordPaymentModal
        loan={paymentLoan}
        onClose={() => setPaymentLoan(null)}
        onSuccess={showToast}
      />

      <AdjustLoanModal
        loan={adjustLoan}
        onClose={() => setAdjustLoan(null)}
        onSuccess={showToast}
      />

      <FundsCorrectionModal
        open={fundsCorrOpen}
        currentAvailableFunds={availableFunds}
        onClose={() => setFundsCorrOpen(false)}
        onSuccess={showToast}
      />
    </div>
  );
}
