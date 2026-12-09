import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatCurrency, formatIndianDate, getIstReferenceDate, getTodayIstIso } from '../utils/finance';
import { computeLoanMetrics } from '../utils/loans';

interface CalendarViewProps {
  onAddTransactionForDate: (dateIso: string) => void;
}

export function CalendarView({ onAddTransactionForDate }: CalendarViewProps) {
  const { workspace } = useFinance();
  const today = useMemo(() => getIstReferenceDate(), []);
  const todayIso = useMemo(() => getTodayIstIso(), []);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);

  const monthLabel = useMemo(() => {
    return new Date(viewYear, viewMonth, 1).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });
  }, [viewYear, viewMonth]);

  const startMonday = workspace?.settings.startOfWeek === 'monday';
  const weekdayLabels = startMonday
    ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    let leadingBlanks = firstOfMonth.getDay();
    if (startMonday) {
      leadingBlanks = leadingBlanks === 0 ? 6 : leadingBlanks - 1;
    }

    const cells: { iso: string | null; day: number | null }[] = [];
    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ iso: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, day: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ iso: null, day: null });
    }
    return cells;
  }, [viewYear, viewMonth, startMonday]);

  const eventsByDate = useMemo(() => {
    const map = new Map<
      string,
      {
        income: number;
        expense: number;
        txCount: number;
        billCount: number;
        loanDueCount: number;
        journalCount: number;
      }
    >();
    if (!workspace) return map;

    const ensure = (iso: string) => {
      if (!map.has(iso)) {
        map.set(iso, {
          income: 0,
          expense: 0,
          txCount: 0,
          billCount: 0,
          loanDueCount: 0,
          journalCount: 0,
        });
      }
      return map.get(iso)!;
    };

    for (const tx of workspace.transactions) {
      const bucket = ensure(tx.date);
      bucket.txCount += 1;
      if (tx.type === 'income') bucket.income += tx.amount;
      else bucket.expense += tx.amount;
    }
    for (const sub of workspace.subscriptions) {
      if (sub.status === 'active') {
        ensure(sub.nextDueDate).billCount += 1;
      }
    }
    for (const loan of workspace.loans ?? []) {
      if (loan.dueDate) {
        const m = computeLoanMetrics(loan, todayIso);
        if (m.status !== 'settled') {
          ensure(loan.dueDate).loanDueCount += 1;
        }
      }
    }
    for (const jr of workspace.journal) {
      ensure(jr.date).journalCount += 1;
    }
    return map;
  }, [workspace, todayIso]);

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const selectedTx = workspace.transactions.filter((t) => t.date === selectedDate);
  const selectedBills = workspace.subscriptions.filter(
    (s) => s.status === 'active' && s.nextDueDate === selectedDate
  );
  const selectedLoansDue = (workspace.loans ?? [])
    .filter((l) => l.dueDate === selectedDate)
    .map((l) => ({ loan: l, metrics: computeLoanMetrics(l, todayIso) }))
    .filter((item) => item.metrics.status !== 'settled');
  const selectedJournal = workspace.journal.filter((j) => j.date === selectedDate);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const jumpToday = () => {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDate(todayIso);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Calendar
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Inspect daily transactions, upcoming bill due dates, and activity journal notes by date.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={jumpToday}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
          >
            Today
          </button>
          <div className="flex items-center rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] overflow-hidden">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Previous month"
              className="p-2 text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs font-semibold text-[#1C1917] dark:text-[#F5F5F0] min-w-[126px] text-center whitespace-nowrap">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Next month"
              className="p-2 text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Month Grid */}
        <section className="xl:col-span-2 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] p-4 sm:p-5">
          <div className="grid grid-cols-7 mb-2">
            {weekdayLabels.map((day) => (
              <div
                key={day}
                className="py-2 text-center text-xs font-medium text-[#78716C] dark:text-[#A8A29E]"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
              if (!cell.iso || cell.day === null) {
                return <div key={`blank-${idx}`} className="min-h-[76px] sm:min-h-[88px]" />;
              }
              const summary = eventsByDate.get(cell.iso);
              const isSelected = cell.iso === selectedDate;
              const isToday = cell.iso === todayIso;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso!)}
                  aria-label={`Select ${formatIndianDate(cell.iso)}`}
                  aria-pressed={isSelected}
                  className={`min-h-[76px] sm:min-h-[88px] p-2 rounded-lg border text-left flex flex-col justify-between transition-colors ${
                    isSelected
                      ? 'border-[#1C1917] dark:border-[#F5F5F0] bg-[#F5F5F4] dark:bg-[#262623]'
                      : 'border-[#ECEAE4] dark:border-[#262623] hover:bg-[#FAF9F6] dark:hover:bg-[#1F1F1C]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`font-mono text-xs tabular-nums font-medium ${
                        isToday
                          ? 'text-[#15803D] dark:text-[#4ADE80] font-bold'
                          : 'text-[#1C1917] dark:text-[#F5F5F0]'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {summary && summary.journalCount > 0 && (
                      <span className="text-[10px] text-[#78716C] dark:text-[#A8A29E]">
                        {summary.journalCount} note
                      </span>
                    )}
                  </div>

                  {summary && (
                    <div className="space-y-0.5 w-full overflow-hidden">
                      {summary.income > 0 && (
                        <p className="font-mono text-[10px] tabular-nums text-[#15803D] dark:text-[#4ADE80] truncate">
                          +{formatCurrency(summary.income, currency, hideBalances, true)}
                        </p>
                      )}
                      {summary.expense > 0 && (
                        <p className="font-mono text-[10px] tabular-nums text-[#44403C] dark:text-[#D6D3D1] truncate">
                          -{formatCurrency(summary.expense, currency, hideBalances, true)}
                        </p>
                      )}
                      {summary.billCount > 0 && (
                        <p className="text-[10px] font-medium text-[#B45309] dark:text-[#FBBF24] truncate">
                          {summary.billCount} bill due
                        </p>
                      )}
                      {summary.loanDueCount > 0 && (
                        <p className="text-[10px] font-medium text-[#B91C1C] dark:text-[#FCA5A5] truncate">
                          {summary.loanDueCount} loan due
                        </p>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Selected Day Agenda Panel */}
        <aside className="rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] p-5 flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E7E5E0] dark:border-[#2A2A27]">
              <div>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Selected Day</p>
                <h3 className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0] font-mono tabular-nums">
                  {formatIndianDate(selectedDate)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onAddTransactionForDate(selectedDate)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Entry</span>
              </button>
            </div>

            {selectedTx.length === 0 &&
            selectedBills.length === 0 &&
            selectedLoansDue.length === 0 &&
            selectedJournal.length === 0 ? (
              <p className="text-sm text-[#78716C] dark:text-[#A8A29E] py-8 text-center">
                No transactions, due bills, loan repayments, or journal notes on this date.
              </p>
            ) : (
              <div className="space-y-5">
                {selectedTx.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#78716C] dark:text-[#A8A29E]">
                      Transactions ({selectedTx.length})
                    </h4>
                    <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                      {selectedTx.map((tx) => (
                        <div key={tx.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                              {tx.title}
                            </p>
                            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                              {workspace.categories.find((c) => c.id === tx.categoryId)?.name ?? 'General'}
                            </p>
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
                    </div>
                  </div>
                )}

                {selectedBills.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#B45309] dark:text-[#FBBF24]">
                      Bills Due ({selectedBills.length})
                    </h4>
                    <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                      {selectedBills.map((bill) => (
                        <div key={bill.id} className="py-2 flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                            {bill.name}
                          </p>
                          <span className="font-mono text-xs font-medium tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                            {formatCurrency(bill.amount, currency, hideBalances)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedLoansDue.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                      Loan Repayments Due ({selectedLoansDue.length})
                    </h4>
                    <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                      {selectedLoansDue.map(({ loan, metrics }) => (
                        <div key={loan.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0] truncate">
                              {loan.counterparty}
                            </p>
                            <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                              {loan.direction === 'borrowed' ? 'Repay debt' : 'Collect receivable'} · {loan.category}
                            </p>
                          </div>
                          <span
                            className={`font-mono text-xs font-medium tabular-nums shrink-0 ${
                              loan.direction === 'borrowed'
                                ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                                : 'text-[#15803D] dark:text-[#4ADE80]'
                            }`}
                          >
                            {formatCurrency(metrics.outstandingBalance, currency, hideBalances)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedJournal.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#78716C] dark:text-[#A8A29E]">
                      Journal Notes ({selectedJournal.length})
                    </h4>
                    <div className="divide-y divide-[#ECEAE4] dark:divide-[#262623]">
                      {selectedJournal.map((jr) => (
                        <div key={jr.id} className="py-2.5 first:pt-0 last:pb-0">
                          <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                            {jr.title}
                          </p>
                          <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1 leading-relaxed line-clamp-3">
                            {jr.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
