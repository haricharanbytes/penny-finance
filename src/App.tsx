import React, { useState } from 'react';
import {
  LayoutDashboard,
  ArrowLeftRight,
  PieChart,
  BarChart3,
  Repeat,
  Target,
  BookOpen,
  Calendar,
  FileText,
  Settings,
  Plus,
  Menu,
  X,
  Eye,
  EyeOff,
  Sun,
  Moon,
  LogOut,
  HandCoins,
  Wallet,
  Copy,
  Check,
  KeyRound,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { NavigationView, Transaction, TransactionType } from './types/finance';
import { FinanceProvider, useFinance } from './context/FinanceContext';
import { AuthView } from './components/AuthView';
import { DashboardView } from './components/DashboardView';
import { TransactionsView } from './components/TransactionsView';
import { BudgetsView } from './components/BudgetsView';
import { AnalyticsView } from './components/AnalyticsView';
import { SubscriptionsView } from './components/SubscriptionsView';
import { GoalsView } from './components/GoalsView';
import { JournalView } from './components/JournalView';
import { CalendarView } from './components/CalendarView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { LoansView } from './components/LoansView';
import { MonthlySalaryView } from './components/MonthlySalaryView';
import { TransactionModal } from './components/TransactionModal';

const NAV_ITEMS: { id: NavigationView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'monthly', label: 'Monthly Salary', icon: Wallet },
  { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  { id: 'budgets', label: 'Budgets', icon: PieChart },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'subscriptions', label: 'Bills & Recurring', icon: Repeat },
  { id: 'loans', label: 'Loans & Borrowings', icon: HandCoins },
  { id: 'goals', label: 'Goals & Savings', icon: Target },
  { id: 'journal', label: 'Activity Journal', icon: BookOpen },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const VALID_NAV_IDS = new Set<NavigationView>(NAV_ITEMS.map((item) => item.id));

function readViewFromHash(): NavigationView {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase() as NavigationView;
  return VALID_NAV_IDS.has(raw) ? raw : 'dashboard';
}

function WorkspaceShell() {
  const {
    authStatus,
    workspace,
    isLoading,
    sessionBootstrapError,
    retrySessionCheck,
    saveStatus,
    pendingSaveCount,
    syncError,
    lastSyncedAt,
    syncNow,
    updateSettings,
    signOut,
    pendingRecoveryCode,
    dismissRecoveryCode,
  } = useFinance();
  const [activeView, setActiveView] = useState<NavigationView>(() => readViewFromHash());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedRecoveryCode, setCopiedRecoveryCode] = useState(false);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txDefaultDate, setTxDefaultDate] = useState<string | undefined>(undefined);
  const [txDefaultType, setTxDefaultType] = useState<TransactionType>('expense');

  React.useEffect(() => {
    const syncViewFromHash = () => {
      setActiveView(readViewFromHash());
    };
    window.addEventListener('hashchange', syncViewFromHash);
    window.addEventListener('popstate', syncViewFromHash);
    return () => {
      window.removeEventListener('hashchange', syncViewFromHash);
      window.removeEventListener('popstate', syncViewFromHash);
    };
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F8F8F6] dark:bg-[#111110] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#78716C] dark:text-[#A8A29E]">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          <span>Verifying session…</span>
        </div>
      </div>
    );
  }

  // Never redirect to the login page because of a temporary network interruption
  if (sessionBootstrapError && !workspace) {
    return (
      <div className="min-h-screen bg-[#F8F8F6] dark:bg-[#111110] flex items-center justify-center p-6">
        <div
          data-testid="session-reconnect-panel"
          role="status"
          aria-live="polite"
          className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-[#1A1A18] border border-[#E7E5E0] dark:border-[#2A2A27] shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2.5 text-[#1C1917] dark:text-[#F5F5F0]">
            <RefreshCw className="w-5 h-5 animate-spin text-[#57534E] dark:text-[#A8A29E]" aria-hidden="true" />
            <h2 className="text-base font-semibold">Reconnecting to your session</h2>
          </div>
          <p className="text-sm text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
            {sessionBootstrapError}
          </p>
          <button
            type="button"
            onClick={() => void retrySessionCheck()}
            className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus?.authenticated) {
    return <AuthView />;
  }

  if (!workspace) {
    return (
      <div className="min-h-screen bg-[#F8F8F6] dark:bg-[#111110] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#78716C] dark:text-[#A8A29E]">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          <span>Restoring your ledger…</span>
        </div>
      </div>
    );
  }

  const openAddTransaction = (defaultType: TransactionType = 'expense', dateIso?: string) => {
    setEditingTx(null);
    setTxDefaultType(defaultType);
    setTxDefaultDate(dateIso);
    setTxModalOpen(true);
  };

  const openEditTransaction = (tx: Transaction) => {
    setEditingTx(tx);
    setTxDefaultType(tx.type);
    setTxDefaultDate(tx.date);
    setTxModalOpen(true);
  };

  const handleNavClick = (id: NavigationView) => {
    setActiveView(id);
    setMobileMenuOpen(false);
    const nextHash = `#${id}`;
    if (window.location.hash !== nextHash) {
      try {
        window.history.pushState(null, '', nextHash);
      } catch {
        window.location.hash = nextHash;
      }
    }
  };

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeView)?.label ?? 'Dashboard';

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-6 h-16 flex items-center justify-between border-b border-[#E7E5E0] dark:border-[#2A2A27]">
        <span className="font-display text-lg font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F0]">
          Alder
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#ECEAE4] dark:bg-[#262623] text-[#1C1917] dark:text-[#F5F5F0]'
                  : 'text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F5F4] dark:hover:bg-[#1F1F1C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Sidebar Account Footer */}
      <div className="p-4 border-t border-[#E7E5E0] dark:border-[#2A2A27] space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F5F5F0] truncate">
              {workspace.profile.name}
            </p>
            <p className="text-[11px] font-mono text-[#78716C] dark:text-[#A8A29E] truncate">
              @{authStatus.username ?? 'owner'} · INR (₹)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Sign out"
            title="Sign out"
            className="p-2 rounded-lg text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#242420]"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              updateSettings({ theme: workspace.settings.theme === 'dark' ? 'light' : 'dark' })
            }
            aria-label="Toggle color theme"
            className="flex-1 py-1.5 px-2.5 text-xs font-medium rounded-lg border border-[#E7E5E0] dark:border-[#2A2A27] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center justify-center gap-1.5"
          >
            {workspace.settings.theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Dark</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => updateSettings({ hideBalances: !workspace.settings.hideBalances })}
            aria-label={workspace.settings.hideBalances ? 'Show balances' : 'Hide balances'}
            aria-pressed={workspace.settings.hideBalances}
            className="flex-1 py-1.5 px-2.5 text-xs font-medium rounded-lg border border-[#E7E5E0] dark:border-[#2A2A27] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F5F0] flex items-center justify-center gap-1.5"
          >
            {workspace.settings.hideBalances ? (
              <>
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hidden</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Visible</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8F8F6] dark:bg-[#111110] text-[#1C1917] dark:text-[#F5F5F0] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 bg-white dark:bg-[#161614] border-r border-[#E7E5E0] dark:border-[#2A2A27] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] bg-white dark:bg-[#161614] border-r border-[#E7E5E0] dark:border-[#2A2A27] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Header Bar */}
        <header className="sticky top-0 z-20 h-14 sm:h-16 px-4 sm:px-8 bg-[#F8F8F6]/90 dark:bg-[#111110]/90 backdrop-blur-md border-b border-[#E7E5E0] dark:border-[#2A2A27] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:bg-[#ECEAE4] dark:hover:bg-[#242420]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0] truncate">
              {activeNavLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div
              role="status"
              aria-live="polite"
              data-testid="save-status-indicator"
              data-save-status={saveStatus}
              className="flex items-center"
            >
              {saveStatus === 'saving' && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E] dark:text-[#A8A29E] whitespace-nowrap">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>{pendingSaveCount > 1 ? `Saving (${pendingSaveCount})…` : 'Saving…'}</span>
                </span>
              )}
              {saveStatus === 'saved' && (
                <span
                  title={
                    lastSyncedAt
                      ? `Confirmed in database at ${new Date(lastSyncedAt).toLocaleTimeString()}`
                      : 'Confirmed in database'
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-[#4ADE80] whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Saved</span>
                </span>
              )}
              {saveStatus === 'error' && (
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEE2E2] dark:hover:bg-[#3A1E1E] transition-colors whitespace-nowrap"
                >
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save failed · Retry</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => openAddTransaction('expense')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Transaction</span>
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
          {syncError && (
            <div
              role="alert"
              className="mb-6 px-4 py-3 rounded-xl bg-[#FEF2F2] dark:bg-[#2B1717] border border-[#FECACA] dark:border-[#5C2626] text-xs text-[#B91C1C] dark:text-[#FCA5A5] flex items-center justify-between gap-3"
            >
              <span>{syncError}</span>
              <button
                type="button"
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white dark:bg-[#1A1A18] border border-[#FECACA] dark:border-[#5C2626] text-[#B91C1C] dark:text-[#FCA5A5] font-medium hover:bg-[#FEF2F2] shrink-0"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          )}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeView === 'dashboard' && (
                <DashboardView
                  onNavigate={handleNavClick}
                  onAddTransaction={() => openAddTransaction('expense')}
                  onAddIncome={() => openAddTransaction('income')}
                  onEditTransaction={openEditTransaction}
                />
              )}
              {activeView === 'monthly' && (
                <MonthlySalaryView
                  onAddTransaction={openAddTransaction}
                  onEditTransaction={openEditTransaction}
                  onNavigate={handleNavClick}
                />
              )}
              {activeView === 'transactions' && (
                <TransactionsView
                  onAddTransaction={(t) => openAddTransaction(t ?? 'expense')}
                  onEditTransaction={openEditTransaction}
                  onManageLoans={() => handleNavClick('loans')}
                />
              )}
              {activeView === 'budgets' && <BudgetsView />}
              {activeView === 'analytics' && <AnalyticsView />}
              {activeView === 'subscriptions' && <SubscriptionsView />}
              {activeView === 'loans' && <LoansView />}
              {activeView === 'goals' && <GoalsView />}
              {activeView === 'journal' && <JournalView />}
              {activeView === 'calendar' && (
                <CalendarView
                  onAddTransactionForDate={(dateIso) => openAddTransaction('expense', dateIso)}
                />
              )}
              {activeView === 'reports' && <ReportsView />}
              {activeView === 'settings' && <SettingsView />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        editingTransaction={editingTx}
        defaultDate={txDefaultDate}
        defaultType={txDefaultType}
      />

      {pendingRecoveryCode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recovery-code-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#181816] border border-[#E7E5E0] dark:border-[#2A2A27] p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#F0FDF4] dark:bg-[#122619] border border-[#BBF7D0] dark:border-[#1E4D2B] flex items-center justify-center text-[#15803D] dark:text-[#4ADE80]">
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="recovery-code-title"
                  className="text-base font-semibold text-[#1C1917] dark:text-[#F5F5F0]"
                >
                  Save Your Recovery Code
                </h2>
                <p className="text-xs text-[#78716C] dark:text-[#A8A29E]">
                  Shown once · Use this if you ever forget your password
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[#57534E] dark:text-[#A8A29E]">
              Your account is ready! Store this backup code somewhere safe. Together with your
              security question, it lets you reset your password anytime.
            </p>

            <div className="flex items-center justify-between gap-2 px-3.5 py-3 rounded-lg bg-[#F8F8F6] dark:bg-[#121210] border border-[#E2DFD7] dark:border-[#2C2C28]">
              <code
                data-testid="one-time-recovery-code"
                className="font-mono text-sm font-semibold tracking-wider text-[#1C1917] dark:text-[#F5F5F0] select-all"
              >
                {pendingRecoveryCode}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(pendingRecoveryCode);
                  setCopiedRecoveryCode(true);
                  window.setTimeout(() => setCopiedRecoveryCode(false), 2000);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-white dark:bg-[#22221F] border border-[#D6D3D1] dark:border-[#353530] text-[#1C1917] dark:text-[#F5F5F0] hover:bg-[#F5F5F4] dark:hover:bg-[#2A2A26]"
              >
                {copiedRecoveryCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              data-testid="dismiss-recovery-code"
              onClick={() => {
                setCopiedRecoveryCode(false);
                dismissRecoveryCode();
              }}
              className="w-full py-2.5 px-4 rounded-lg bg-[#1C1917] dark:bg-[#F5F5F0] text-white dark:text-[#111110] text-sm font-medium hover:bg-[#292524] dark:hover:bg-[#E7E5E0] transition-colors"
            >
              I&apos;ve saved my recovery code
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <FinanceProvider>
      <WorkspaceShell />
    </FinanceProvider>
  );
}
