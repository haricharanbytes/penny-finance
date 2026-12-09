export type TransactionType = 'expense' | 'income';

export type RecurrenceFrequency = 'none' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';

export type TimeframeFilter = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'INR' | 'JPY' | 'CAD' | 'AUD';

export type NavigationView =
  | 'dashboard'
  | 'transactions'
  | 'budgets'
  | 'analytics'
  | 'subscriptions'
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
  isCustom?: boolean;
}

export interface Transaction {
  id: string;
  title: string;
  amount: number;
  type: TransactionType;
  categoryId: string;
  date: string; // YYYY-MM-DD
  notes: string;
  tags: string[];
  recurrence: RecurrenceFrequency;
  paymentMethod: string;
  createdAt: string;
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
  nextDueDate: string; // YYYY-MM-DD
  reminderDays: number;
  autoPay: boolean;
  status: 'active' | 'paused';
  notes: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string; // YYYY-MM-DD
  category: string;
  notes: string;
}

export interface JournalEntry {
  id: string;
  date: string; // YYYY-MM-DD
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
  currency: CurrencyCode;
  theme: 'light' | 'dark';
  hideBalances: boolean;
  autoLockMinutes: number;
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
}

export interface StoredAccount {
  id: string;
  email: string;
  name: string;
  salt: string;
  passwordHash: string;
  isDemo?: boolean;
  createdAt: string;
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
}
