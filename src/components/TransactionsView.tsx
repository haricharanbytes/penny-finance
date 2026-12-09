import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, ArrowUpDown } from 'lucide-react';
import type { Transaction, TransactionType } from '../types/finance';
import { INDIAN_PAYMENT_METHODS } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { formatCurrency, formatIndianDate } from '../utils/finance';
import { getLoanFlowLabel } from '../utils/loans';

interface TransactionsViewProps {
  onAddTransaction: (defaultType?: TransactionType) => void;
  onEditTransaction: (tx: Transaction) => void;
  onManageLoans?: () => void;
}

type SortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'title-asc';

export function TransactionsView({
  onAddTransaction,
  onEditTransaction,
  onManageLoans,
}: TransactionsViewProps) {
  const { workspace, deleteTransaction } = useFinance();
  const [typeTab, setTypeTab] = useState<'all' | 'expense' | 'income'>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortKey>('date-desc');

  const allTags = useMemo(() => {
    if (!workspace) return [];
    const set = new Set<string>();
    workspace.transactions.forEach((tx) => tx.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [workspace]);

  const filtered = useMemo(() => {
    if (!workspace) return [];
    const q = search.trim().toLowerCase();
    return workspace.transactions
      .filter((tx) => {
        if (typeTab !== 'all' && tx.type !== typeTab) return false;
        if (categoryFilter !== 'all' && tx.categoryId !== categoryFilter) return false;
        if (paymentFilter !== 'all' && tx.paymentMethod !== paymentFilter) return false;
        if (tagFilter !== 'all' && !tx.tags.includes(tagFilter)) return false;
        if (q) {
          const catName =
            workspace.categories.find((c) => c.id === tx.categoryId)?.name.toLowerCase() ?? '';
          const hit =
            tx.title.toLowerCase().includes(q) ||
            tx.notes.toLowerCase().includes(q) ||
            tx.paymentMethod.toLowerCase().includes(q) ||
            catName.includes(q) ||
            tx.tags.some((t) => t.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'date-asc':
            return a.date.localeCompare(b.date);
          case 'amount-desc':
            return b.amount - a.amount;
          case 'amount-asc':
            return a.amount - b.amount;
          case 'title-asc':
            return a.title.localeCompare(b.title);
          case 'date-desc':
          default:
            return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
        }
      });
  }, [workspace, typeTab, search, categoryFilter, paymentFilter, tagFilter, sortBy]);

  if (!workspace) return null;
  const { currency, hideBalances } = workspace.settings;

  const filteredIncome = filtered
    .filter((t) => !t.loanFlow && t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const filteredExpenses = filtered
    .filter((t) => !t.loanFlow && t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);
  const filteredWalletNetFlow = filtered.reduce(
    (sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
            Transactions & Ledger
          </h2>
          <p className="text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
            Track UPI, Cash, Bank Transfer, Card, and Net Banking transactions in INR.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onAddTransaction('income')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420] transition-colors whitespace-nowrap"
          >
            Log Income
          </button>
          <button
            type="button"
            onClick={() => onAddTransaction('expense')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Log Expense</span>
          </button>
        </div>
      </div>

      {/* Filtered Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="px-5 py-4 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Operating Income</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]">
            {formatCurrency(filteredIncome, currency, hideBalances)}
          </p>
        </div>
        <div className="px-5 py-4 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Operating Expenses</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(filteredExpenses, currency, hideBalances)}
          </p>
        </div>
        <div className="px-5 py-4 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27]">
          <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">Net Wallet Flow ({filtered.length} entries)</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1C1917] dark:text-[#F5F5F0]">
            {formatCurrency(filteredWalletNetFlow, currency, hideBalances)}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="p-4 rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] flex flex-col xl:flex-row xl:items-center gap-3">
        {/* Segmented Type Filter */}
        <div
          role="tablist"
          aria-label="Filter transactions by type"
          className="inline-flex p-1 rounded-lg bg-[#ECEAE4] dark:bg-[#242420] self-start shrink-0"
        >
          {(['all', 'expense', 'income'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={typeTab === tab}
              onClick={() => setTypeTab(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                typeTab === tab
                  ? 'bg-white dark:bg-[#1A1A18] text-[#1C1917] dark:text-[#F5F5F0] shadow-xs'
                  : 'text-[#57534E] dark:text-[#A8A29E]'
              }`}
            >
              {tab === 'all' ? 'All' : tab === 'expense' ? 'Expenses' : 'Income'}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative flex-1 min-w-[180px]">
          <Search
            className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search transactions"
            placeholder="Search description, UPI, category, or tag..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#1C1917] dark:focus:ring-[#F5F5F0]"
          />
        </div>

        {/* Category Filter */}
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
        >
          <option value="all">All Categories</option>
          {workspace.categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>

        {/* Payment Mode Filter */}
        <select
          aria-label="Filter by payment mode"
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
        >
          <option value="all">All Payment Modes</option>
          {INDIAN_PAYMENT_METHODS.map((pm) => (
            <option key={pm} value={pm}>
              {pm}
            </option>
          ))}
        </select>

        {/* Tag Filter */}
        <select
          aria-label="Filter by tag"
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
        >
          <option value="all">All Tags</option>
          {allTags.map((tag) => (
            <option key={tag} value={tag}>
              #{tag}
            </option>
          ))}
        </select>

        {/* Sort */}
        <div className="flex items-center gap-1.5">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#78716C] shrink-0" aria-hidden="true" />
          <select
            aria-label="Sort transactions"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="px-3 py-2 text-xs rounded-lg bg-[#FAF9F6] dark:bg-[#141413] border border-[#E7E5E0] dark:border-[#2A2A27] text-[#1C1917] dark:text-[#F5F5F0]"
          >
            <option value="date-desc">Newest first</option>
            <option value="date-asc">Oldest first</option>
            <option value="amount-desc">Highest amount</option>
            <option value="amount-asc">Lowest amount</option>
            <option value="title-asc">Description A–Z</option>
          </select>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="rounded-xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] overflow-hidden">
        {filtered.length === 0 ? (
          workspace.transactions.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F0]">
                No transactions yet
              </p>
              <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                Start by adding your first expense or income entry.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onAddTransaction('expense')}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110]"
                >
                  Log First Expense
                </button>
                <button
                  type="button"
                  onClick={() => onAddTransaction('income')}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
                >
                  Log Income
                </button>
              </div>
            </div>
          ) : (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm text-[#78716C] dark:text-[#A8A29E]">
                No transactions match your current filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('all');
                  setPaymentFilter('all');
                  setTagFilter('all');
                  setTypeTab('all');
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D6D3D1] dark:border-[#333330] text-[#1C1917] dark:text-[#F5F5F0]"
              >
                Reset Filters
              </button>
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E7E5E0] dark:border-[#2A2A27] text-xs font-medium text-[#78716C] dark:text-[#A8A29E]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 hidden md:table-cell">Mode</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEAE4] dark:divide-[#262623] text-sm">
                {filtered.map((tx) => {
                  const cat = workspace.categories.find((c) => c.id === tx.categoryId);
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-[#FAF9F6] dark:hover:bg-[#1F1F1C] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#57534E] dark:text-[#A8A29E] whitespace-nowrap">
                        {formatIndianDate(tx.date)}
                      </td>
                      <td className="py-3 px-4 min-w-[200px]">
                        <p className="font-medium text-[#1C1917] dark:text-[#F5F5F0]">{tx.title}</p>
                        {(tx.loanFlow || tx.tags.length > 0 || tx.recurrence !== 'none' || tx.notes) && (
                          <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5 truncate max-w-md">
                            {[
                              tx.loanFlow ? getLoanFlowLabel(tx.loanFlow) : '',
                              tx.recurrence !== 'none' ? `Recurring ${tx.recurrence}` : '',
                              tx.tags.length > 0 ? tx.tags.map((t) => `#${t}`).join(' ') : '',
                              tx.notes,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#57534E] dark:text-[#D6D3D1] whitespace-nowrap">
                        {cat?.name ?? 'General'}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#78716C] dark:text-[#A8A29E] hidden md:table-cell whitespace-nowrap">
                        {tx.paymentMethod}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono text-sm font-medium tabular-nums whitespace-nowrap ${
                          tx.type === 'income'
                            ? 'text-[#15803D] dark:text-[#4ADE80]'
                            : 'text-[#1C1917] dark:text-[#F5F5F0]'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatCurrency(tx.amount, currency, hideBalances)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {tx.loanId ? (
                          <button
                            type="button"
                            onClick={() => onManageLoans?.()}
                            className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] underline underline-offset-4"
                          >
                            Manage in Loans
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`Edit '${tx.title}'`}
                              className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#ECEAE4] dark:hover:bg-[#2A2A27] transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteTransaction(tx.id)}
                              aria-label={`Delete '${tx.title}'`}
                              className="p-2 rounded-lg text-[#78716C] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1717] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
