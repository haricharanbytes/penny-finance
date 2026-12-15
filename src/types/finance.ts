export type TransactionType = 'expense' | 'income';

export type RecurrenceFrequency = 'none' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';

export type TimeframeFilter = 'daily' | 'weekly' | 'monthly' | 'fy';

export type CurrencyCode = 'INR';

export type PaymentMethod =
  | 'UPI'
  | 'Cash'
  | 'Bank Transfer'
  | 'Debit Card'
  | 'Credit Card'
  | 'Net Banking';

export const INDIAN_PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Cash',
  'Bank Transfer',
  'Debit Card',
  'Credit Card',
  'Net Banking',
];

export type LoanDirection = 'borrowed' | 'lent';

export type LoanCategory =
  | 'Friend'
  | 'Family'
  | 'Bank Loan'
  | 'Credit Line'
  | 'Personal Due'
  | 'Other';

export const LOAN_CATEGORIES: LoanCategory[] = [
  'Friend',
  'Family',
  'Bank Loan',
  'Credit Line',
  'Personal Due',
  'Other',
];

export type LoanStatus = 'active' | 'overdue' | 'settled';

export type LoanFlowType =
  | 'borrow_in'
  | 'repay_out'
  | 'lend_out'
  | 'receive_in'
  | 'adjustment';

export type NavigationView =
  | 'dashboard'
  | 'monthly'
  | 'transactions'
  | 'budgets'
  | 'analytics'
  | 'subscriptions'
  | 'loans'
  | 'goals'
  | 'journal'
  | 'calendar'
  | 'reports'
  | 'settings';

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  color: string;
  icon?: string;
  isCustom?: boolean;
}

export interface Transaction {
  id: string;
  title: string;
  amount: number;
  type: TransactionType;
  categoryId: string;
  date: string; // YYYY-MM-DD (IST)
  notes: string;
  tags: string[];
  recurrence: RecurrenceFrequency;
  paymentMethod: PaymentMethod | string;
  createdAt: string;
  loanId?: string;
  loanEventId?: string;
  loanFlow?: LoanFlowType;
  salaryRecordId?: string;
  salaryMonthKey?: string;
  recurringTemplateId?: string;
  recurringMonthKey?: string;
  goalId?: string;
}

export type SalaryStatus = 'pending' | 'received';

export interface SalaryConfig {
  fixedAmount: number;
  payDay: number; // 1..31
  source: string;
  paymentMethod: PaymentMethod | string;
  notes: string;
}

export interface SalaryRecord {
  id: string;
  monthKey: string; // YYYY-MM
  amount: number;
  source: string;
  paymentDate: string; // YYYY-MM-DD (IST)
  paymentMethod: PaymentMethod | string;
  status: SalaryStatus;
  receivedAt?: string;
  linkedTransactionId?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface LoanPayment {
  id: string;
  loanId: string;
  amount: number;
  date: string; // YYYY-MM-DD (IST)
  paymentMethod: PaymentMethod | string;
  notes: string;
  balanceAfter: number;
  linkedTransactionId?: string;
  createdAt: string;
}

export interface LoanAuditEntry {
  id: string;
  loanId: string;
  timestamp: string;
  action:
    | 'created'
    | 'edited'
    | 'payment_recorded'
    | 'payment_deleted'
    | 'manual_adjustment'
    | 'settled'
    | 'reopened';
  summary: string;
  deltaAmount?: number;
  previousBalance?: number;
  newBalance?: number;
  reason?: string;
}

export interface LoanRecord {
  id: string;
  direction: LoanDirection;
  counterparty: string;
  category: LoanCategory;
  principalAmount: number;
  interestRate?: number; // optional annual %
  interestAmount?: number; // optional fixed/accrued interest in INR
  startDate: string; // YYYY-MM-DD (IST)
  dueDate?: string; // YYYY-MM-DD (IST)
  reminderDays: number;
  description: string;
  paymentMethod: PaymentMethod | string;
  syncToFunds: boolean;
  allowNegativeBalance?: boolean;
  linkedTransactionId?: string;
  payments: LoanPayment[];
  auditLog: LoanAuditEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  monthlyLimit: number;
  alertThreshold: number; // percentage e.g. 80
}

export interface Subscription {
  id: string;
  name: string;
  amount: number;
  categoryId: string;
  frequency: Exclude<RecurrenceFrequency, 'none'>;
  nextDueDate: string; // YYYY-MM-DD (IST)
  reminderDays: number;
  autoPay: boolean;
  status: 'active' | 'paused';
  notes: string;
  paidMonths?: string[]; // YYYY-MM keys already recorded to prevent duplicates
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string; // YYYY-MM-DD (IST)
  category: string;
  notes: string;
}

export interface JournalEntry {
  id: string;
  date: string; // YYYY-MM-DD (IST)
  title: string;
  content: string;
  category: 'purchase' | 'milestone' | 'reflection' | 'activity';
  mood: 'positive' | 'neutral' | 'mindful';
  relatedAmount?: number;
  tags: string[];
  createdAt: string;
}

export interface UserProfile {
  name: string;
  email: string;
  monthlyIncomeTarget: number;
}

export interface AppSettings {
  currency: 'INR';
  theme: 'light' | 'dark';
  hideBalances: boolean;
  startOfWeek: 'sunday' | 'monday';
}

export interface WorkspaceData {
  profile: UserProfile;
  settings: AppSettings;
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  subscriptions: Subscription[];
  goals: SavingsGoal[];
  journal: JournalEntry[];
  loans: LoanRecord[];
  salaryConfig?: SalaryConfig;
  salaryHistory?: SalaryRecord[];
}

export interface AuthStatusResponse {
  authenticated: boolean;
  needsSetup: boolean;
  usesEnvCredentials: boolean;
  username?: string;
  displayName?: string;
  hasRecoverySetup?: boolean;
  recoveryQuestion?: string;
  token?: string;
}

export interface FinancialInsight {
  id: string;
  severity: 'positive' | 'warning' | 'alert' | 'neutral';
  label: string;
  title: string;
  detail: string;
  metric?: string;
}

export interface BudgetEvaluation {
  budget: Budget;
  categoryName: string;
  categoryColor: string;
  spent: number;
  remaining: number;
  percentUsed: number;
  status: 'ok' | 'warning' | 'exceeded';
}

export interface DashboardMetrics {
  totalBalance: number;
  periodIncome: number;
  periodExpenses: number;
  periodSavings: number;
  savingsRate: number;
  incomeDeltaPct: number | null;
  expenseDeltaPct: number | null;
  transactionCount: number;
  fyLabel: string;
}
