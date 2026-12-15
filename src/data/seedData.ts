import type { Category, SalaryConfig, WorkspaceData } from '../types/finance.ts';

export const DEFAULT_SALARY_CONFIG: SalaryConfig = {
  fixedAmount: 0,
  payDay: 1,
  source: '',
  paymentMethod: 'Bank Transfer',
  notes: '',
};

export const DEFAULT_CATEGORIES: Category[] = [
  // 10 Requested Expense Categories
  { id: 'cat-rent', name: 'Rent', type: 'expense', color: '#44403C', icon: '🏠' },
  { id: 'cat-fuel', name: 'Fuel & Transportation', type: 'expense', color: '#334155', icon: '⛽' },
  { id: 'cat-movies', name: 'Movies & Entertainment', type: 'expense', color: '#6D28D9', icon: '🎬' },
  { id: 'cat-food', name: 'Food & Dining', type: 'expense', color: '#15803D', icon: '🍔' },
  { id: 'cat-groceries', name: 'Groceries & Shopping', type: 'expense', color: '#B45309', icon: '🛒' },
  { id: 'cat-utilities', name: 'Electricity & Utilities', type: 'expense', color: '#0369A1', icon: '💡' },
  { id: 'cat-mobile', name: 'Mobile & Internet', type: 'expense', color: '#0284C7', icon: '📱' },
  { id: 'cat-health', name: 'Medical & Healthcare', type: 'expense', color: '#0F766E', icon: '🏥' },
  { id: 'cat-emi', name: 'EMIs & Installments', type: 'expense', color: '#9A3412', icon: '💳' },
  { id: 'cat-personal', name: 'Personal & Miscellaneous', type: 'expense', color: '#78716C', icon: '🤝' },

  // Income Categories
  { id: 'cat-salary', name: 'Monthly Salary', type: 'income', color: '#15803D', icon: '💼' },
  { id: 'cat-bonus', name: 'Bonus & Incentives', type: 'income', color: '#166534', icon: '🎯' },
  { id: 'cat-freelance', name: 'Freelance & Consulting', type: 'income', color: '#0F766E', icon: '💻' },
  { id: 'cat-investments', name: 'Dividends & Interest', type: 'income', color: '#334155', icon: '📈' },
  { id: 'cat-other-inc', name: 'Other Income', type: 'income', color: '#57534E', icon: '✨' },

  // System Loan Cashflow Categories
  { id: 'cat-loan-in', name: 'Loan & Repayment Inflow', type: 'income', color: '#0F766E' },
  { id: 'cat-loan-out', name: 'Loan & Repayment Outflow', type: 'expense', color: '#9A3412' },
];

export function createEmptyWorkspace(name = 'Personal Account', email = ''): WorkspaceData {
  return {
    profile: {
      name,
      email,
      monthlyIncomeTarget: 0,
    },
    settings: {
      currency: 'INR',
      theme: 'light',
      hideBalances: false,
      startOfWeek: 'monday',
    },
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    transactions: [],
    budgets: [],
    subscriptions: [],
    goals: [],
    journal: [],
    loans: [],
    salaryConfig: { ...DEFAULT_SALARY_CONFIG },
    salaryHistory: [],
  };
}
