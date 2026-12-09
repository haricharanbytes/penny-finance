import type {
  Budget,
  BudgetEvaluation,
  Category,
  DashboardMetrics,
  FinancialInsight,
  RecurrenceFrequency,
  Subscription,
  TimeframeFilter,
  Transaction,
  TransactionType,
  WorkspaceData,
} from '../types/finance';

export const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Deterministic Indian numbering formatter (1,00,000 instead of 100,000).
 * Works identically across all JS engines regardless of ICU locale availability.
 */
export function formatIndianNumber(value: number, fractionDigits = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const isNeg = safe < 0;
  const abs = Math.abs(safe);
  const fixed = abs.toFixed(fractionDigits);
  const [intPart, decPart] = fixed.split('.');

  let grouped = intPart;
  if (intPart.length > 3) {
    const lastThree = intPart.slice(-3);
    const rest = intPart.slice(0, -3);
    const restGrouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${restGrouped},${lastThree}`;
  }

  const formatted = fractionDigits > 0 ? `${grouped}.${decPart}` : grouped;
  return isNeg ? `-${formatted}` : formatted;
}

export function formatCurrency(
  amount: number,
  _currency: string = 'INR',
  hideBalances = false,
  compact = false
): string {
  if (hideBalances) {
    return '₹••••';
  }
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);

  if (compact) {
    const formatCompactUnit = (val: number, unit: string) => {
      const rounded = Math.round((val + Number.EPSILON) * 10) / 10;
      const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
      return `${sign}₹${text}${unit}`;
    };
    if (abs >= 1_00_00_000) {
      return formatCompactUnit(abs / 1_00_00_000, 'Cr');
    }
    if (abs >= 1_00_000) {
      return formatCompactUnit(abs / 1_00_000, 'L');
    }
    if (abs >= 1_000) {
      return formatCompactUnit(abs / 1_000, 'K');
    }
    return `${sign}₹${Math.round(abs)}`;
  }

  return `${sign}₹${formatIndianNumber(abs, 2)}`;
}

/**
 * Formats INR safely for PDF documents using ASCII 'Rs.' prefix with Indian grouping.
 */
export function formatCurrencyAscii(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}Rs. ${formatIndianNumber(Math.abs(safe), 2)}`;
}

/**
 * Returns today's date as YYYY-MM-DD in Asia/Kolkata (IST) timezone.
 */
export function getTodayIstIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? String(now.getFullYear());
  const month = parts.find((p) => p.type === 'month')?.value ?? String(now.getMonth() + 1).padStart(2, '0');
  const day = parts.find((p) => p.type === 'day')?.value ?? String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getIstReferenceDate(now: Date = new Date()): Date {
  return parseIsoDate(getTodayIstIso(now));
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/**
 * Formats YYYY-MM-DD into Indian DD/MM/YYYY format.
 */
export function formatIndianDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

export function formatShortDate(dateStr: string): string {
  return formatIndianDate(dateStr);
}

export function formatMonthYearIst(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y || 2026, (m || 1) - 1, 1);
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7); // YYYY-MM
}

export interface IndianFinancialYear {
  startYear: number;
  endYear: number;
  label: string; // e.g., FY 2026–27
  startIso: string; // YYYY-04-01
  endIso: string; // (YYYY+1)-03-31
}

export function getIndianFinancialYear(dateOrIso: Date | string): IndianFinancialYear {
  const d = typeof dateOrIso === 'string' ? parseIsoDate(dateOrIso) : dateOrIso;
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  return {
    startYear,
    endYear,
    label: `FY ${startYear}–${String(endYear).slice(-2)}`,
    startIso: `${startYear}-04-01`,
    endIso: `${endYear}-03-31`,
  };
}

export function getFinancialYearFromStartYear(startYear: number): IndianFinancialYear {
  const endYear = startYear + 1;
  return {
    startYear,
    endYear,
    label: `FY ${startYear}–${String(endYear).slice(-2)}`,
    startIso: `${startYear}-04-01`,
    endIso: `${endYear}-03-31`,
  };
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  const msPerDay = 86400000;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

export function advanceDueDate(
  dateStr: string,
  frequency: Exclude<RecurrenceFrequency, 'none'>
): string {
  const date = parseIsoDate(dateStr);
  switch (frequency) {
    case 'weekly':
      date.setDate(date.getDate() + 7);
      break;
    case 'biweekly':
      date.setDate(date.getDate() + 14);
      break;
    case 'monthly': {
      const targetDay = date.getDate();
      date.setDate(1);
      date.setMonth(date.getMonth() + 1);
      const daysInTargetMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      date.setDate(Math.min(targetDay, daysInTargetMonth));
      break;
    }
    case 'yearly':
      date.setFullYear(date.getFullYear() + 1);
      break;
  }
  return toIsoDate(date);
}

interface KeywordRule {
  categoryId: string;
  type: TransactionType;
  keywords: string[];
}

const AUTO_CATEGORY_RULES: KeywordRule[] = [
  {
    categoryId: 'cat-salary',
    type: 'income',
    keywords: ['salary', 'payroll', 'paycheck', 'stipend', 'neft salary', 'credited'],
  },
  {
    categoryId: 'cat-bonus',
    type: 'income',
    keywords: ['bonus', 'incentive', 'appraisal', 'variable pay', 'referral bonus'],
  },
  {
    categoryId: 'cat-freelance',
    type: 'income',
    keywords: ['freelance', 'client', 'invoice', 'consulting', 'retainer', 'contract', 'upwork', 'razorpay'],
  },
  {
    categoryId: 'cat-investments',
    type: 'income',
    keywords: ['dividend', 'interest', 'fd maturity', 'zerodha', 'groww', 'kuvera', 'mutual fund', 'ppf', 'nifty'],
  },
  {
    categoryId: 'cat-rent',
    type: 'expense',
    keywords: ['rent', 'maintenance', 'society', 'nobroker', 'pg', 'hostel', 'house rent', 'flat', 'brokerage'],
  },
  {
    categoryId: 'cat-emi',
    type: 'expense',
    keywords: ['emi', 'installment', 'home loan', 'car loan', 'bajaj finserv', 'nach', 'ecs'],
  },
  {
    categoryId: 'cat-food',
    type: 'expense',
    keywords: [
      'swiggy', 'zomato', 'chai', 'coffee', 'third wave', 'blue tokai', 'starbucks',
      'restaurant', 'dinner', 'lunch', 'breakfast', 'biryani', 'cafe', 'bakery', 'darshini', 'dining', 'food',
    ],
  },
  {
    categoryId: 'cat-groceries',
    type: 'expense',
    keywords: [
      'zepto', 'blinkit', 'bigbasket', 'instamart', 'dmart', 'reliance fresh', 'grocery', 'groceries',
      'supermarket', 'kirana', 'amazon', 'flipkart', 'myntra', 'nykaa', 'ajio', 'meesho', 'croma',
      'decathlon', 'ikea', 'zara', 'uniqlo', 'westside', 'tata cliq', 'shopping', 'clothing', 'electronics',
    ],
  },
  {
    categoryId: 'cat-fuel',
    type: 'expense',
    keywords: [
      'uber', 'ola', 'rapido', 'namma yatri', 'metro', 'bmrc', 'dmrc', 'irctc', 'petrol', 'diesel',
      'fuel', 'hpcl', 'iocl', 'bpcl', 'fastag', 'toll', 'parking', 'auto', 'cab', 'indigo', 'redbus', 'train',
    ],
  },
  {
    categoryId: 'cat-utilities',
    type: 'expense',
    keywords: [
      'bescom', 'tata power', 'adani electricity', 'mahavitaran', 'indane', 'hp gas', 'bharat gas',
      'water bill', 'electricity', 'gas bill', 'power bill', 'cylinder',
    ],
  },
  {
    categoryId: 'cat-mobile',
    type: 'expense',
    keywords: [
      'jiofiber', 'jio', 'airtel', 'act fibernet', 'vi', 'bsnl', 'broadband', 'recharge',
      'dth', 'internet', 'mobile bill', 'wifi', 'prepaid', 'postpaid',
    ],
  },
  {
    categoryId: 'cat-movies',
    type: 'expense',
    keywords: [
      'netflix', 'spotify', 'hotstar', 'jiohotstar', 'prime', 'youtube', 'pvr', 'inox', 'bookmyshow',
      'movie', 'movies', 'cinema', 'concert', 'sony liv', 'zee5', 'entertainment', 'gaming', 'playstation',
    ],
  },
  {
    categoryId: 'cat-health',
    type: 'expense',
    keywords: [
      'apollo', '1mg', 'pharmeasy', 'netmeds', 'cult', 'cult.fit', 'gym', 'doctor', 'hospital',
      'clinic', 'dentist', 'pharmacy', 'diagnostic', 'thyrocare', 'lal pathlabs', 'health', 'medical', 'yoga',
    ],
  },
];

function matchesKeyword(text: string, keyword: string): boolean {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

export function autoCategorizeTransaction(
  description: string,
  categories: Category[]
): { categoryId: string; type: TransactionType; matchedKeyword: string } | null {
  const normalized = description.trim();
  if (normalized.length < 2) return null;

  for (const rule of AUTO_CATEGORY_RULES) {
    const matched = rule.keywords.find((kw) => matchesKeyword(normalized, kw));
    if (matched) {
      const exists = categories.find((c) => c.id === rule.categoryId);
      if (exists) {
        return { categoryId: exists.id, type: exists.type, matchedKeyword: matched };
      }
    }
  }

  for (const cat of categories) {
    if (cat.name.length >= 3 && matchesKeyword(normalized, cat.name)) {
      return { categoryId: cat.id, type: cat.type, matchedKeyword: cat.name };
    }
  }

  return null;
}

export interface TransactionValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateTransactionInput(input: {
  title: string;
  amount: string | number;
  date: string;
  categoryId: string;
}): TransactionValidationResult {
  const errors: Record<string, string> = {};
  if (!input.title || input.title.trim().length < 2) {
    errors.title = 'Enter a description of at least 2 characters.';
  } else if (input.title.trim().length > 120) {
    errors.title = 'Description must be 120 characters or fewer.';
  }

  const numericAmount = typeof input.amount === 'number' ? input.amount : Number(input.amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    errors.amount = 'Enter a valid amount greater than 0.';
  } else if (numericAmount > 1_000_000_000) {
    errors.amount = 'Amount exceeds supported limit.';
  }

  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    errors.date = 'Select a valid date.';
  }

  if (!input.categoryId) {
    errors.categoryId = 'Select a category.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function getTimeframeBounds(
  timeframe: TimeframeFilter,
  referenceDate: Date = getIstReferenceDate()
): { start: string; end: string; prevStart: string; prevEnd: string } {
  const ref = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());

  if (timeframe === 'daily') {
    const today = toIsoDate(ref);
    const yesterday = new Date(ref);
    yesterday.setDate(yesterday.getDate() - 1);
    const yStr = toIsoDate(yesterday);
    return { start: today, end: today, prevStart: yStr, prevEnd: yStr };
  }

  if (timeframe === 'weekly') {
    const start = new Date(ref);
    start.setDate(ref.getDate() - 6);
    const prevEnd = new Date(start);
    prevEnd.setDate(prevEnd.getDate() - 1);
    const prevStart = new Date(prevEnd);
    prevStart.setDate(prevEnd.getDate() - 6);
    return {
      start: toIsoDate(start),
      end: toIsoDate(ref),
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
    };
  }

  if (timeframe === 'monthly') {
    const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const end = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
    const prevStart = new Date(ref.getFullYear(), ref.getMonth() - 1, 1);
    const prevEnd = new Date(ref.getFullYear(), ref.getMonth(), 0);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
    };
  }

  // Indian Financial Year (April 1 – March 31)
  const fy = getIndianFinancialYear(ref);
  const prevFy = getFinancialYearFromStartYear(fy.startYear - 1);
  return {
    start: fy.startIso,
    end: fy.endIso,
    prevStart: prevFy.startIso,
    prevEnd: prevFy.endIso,
  };
}

export function filterTransactionsByRange(
  transactions: Transaction[],
  startIso: string,
  endIso: string
): Transaction[] {
  return transactions.filter((tx) => tx.date >= startIso && tx.date <= endIso);
}

export function filterTransactionsByTimeframe(
  transactions: Transaction[],
  timeframe: TimeframeFilter,
  referenceDate: Date = getIstReferenceDate()
): Transaction[] {
  const { start, end } = getTimeframeBounds(timeframe, referenceDate);
  return filterTransactionsByRange(transactions, start, end);
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function isSavingsTransferTx(tx: Transaction): boolean {
  if (tx.type !== 'expense') return false;
  if (tx.goalId) return true;
  return Array.isArray(tx.tags) && tx.tags.includes('savings') && tx.tags.includes('goal');
}

export function computeDashboardMetrics(
  transactions: Transaction[],
  timeframe: TimeframeFilter,
  referenceDate: Date = getIstReferenceDate()
): DashboardMetrics {
  // Available funds (totalBalance) includes ALL inflows & outflows, including loan cashflows & savings transfers
  const totalBalance = transactions.reduce(
    (sum, tx) => sum + (tx.type === 'income' ? tx.amount : -tx.amount),
    0
  );

  // Operating income & expenses exclude principal loan flows (tx.loanFlow) and savings allocations so neither is double-counted
  const operatingTx = transactions.filter((tx) => !tx.loanFlow && !isSavingsTransferTx(tx));
  const { start, end, prevStart, prevEnd } = getTimeframeBounds(timeframe, referenceDate);
  const currentTx = filterTransactionsByRange(operatingTx, start, end);
  const prevTx = filterTransactionsByRange(operatingTx, prevStart, prevEnd);

  const periodIncome = currentTx
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const periodExpenses = currentTx
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const periodSavings = periodIncome - periodExpenses;
  const savingsRate = periodIncome > 0 ? Math.round((periodSavings / periodIncome) * 100) : 0;

  const prevIncome = prevTx
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const prevExpenses = prevTx
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + tx.amount, 0);

  return {
    totalBalance,
    periodIncome,
    periodExpenses,
    periodSavings,
    savingsRate,
    incomeDeltaPct: calcDeltaPct(periodIncome, prevIncome),
    expenseDeltaPct: calcDeltaPct(periodExpenses, prevExpenses),
    transactionCount: currentTx.length,
    fyLabel: getIndianFinancialYear(referenceDate).label,
  };
}

export function evaluateBudgets(
  budgets: Budget[],
  transactions: Transaction[],
  categories: Category[],
  monthKey: string
): BudgetEvaluation[] {
  const monthExpenses = transactions.filter(
    (tx) =>
      tx.type === 'expense' &&
      !tx.loanFlow &&
      !isSavingsTransferTx(tx) &&
      getMonthKey(tx.date) === monthKey
  );

  return budgets
    .map((budget) => {
      const cat = categories.find((c) => c.id === budget.categoryId);
      const spent = monthExpenses
        .filter((tx) => tx.categoryId === budget.categoryId)
        .reduce((sum, tx) => sum + tx.amount, 0);
      const remaining = budget.monthlyLimit - spent;
      const percentUsed =
        budget.monthlyLimit > 0 ? Math.round((spent / budget.monthlyLimit) * 100) : 0;
      const status: BudgetEvaluation['status'] =
        percentUsed >= 100
          ? 'exceeded'
          : percentUsed >= budget.alertThreshold
          ? 'warning'
          : 'ok';

      return {
        budget,
        categoryName: cat?.name ?? 'Uncategorized',
        categoryColor: cat?.color ?? '#57534E',
        spent,
        remaining,
        percentUsed,
        status,
      };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed);
}

export function computeMonthlySeries(
  transactions: Transaction[],
  monthsCount = 6,
  referenceDate: Date = getIstReferenceDate()
): { monthKey: string; label: string; income: number; expenses: number; savings: number }[] {
  const series: { monthKey: string; label: string; income: number; expenses: number; savings: number }[] = [];
  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', { month: 'short' });
    const monthTx = transactions.filter(
      (tx) => !tx.loanFlow && !isSavingsTransferTx(tx) && getMonthKey(tx.date) === key
    );
    const income = monthTx
      .filter((tx) => tx.type === 'income')
      .reduce((sum, tx) => sum + tx.amount, 0);
    const expenses = monthTx
      .filter((tx) => tx.type === 'expense')
      .reduce((sum, tx) => sum + tx.amount, 0);
    series.push({
      monthKey: key,
      label,
      income: Math.round(income * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      savings: Math.round((income - expenses) * 100) / 100,
    });
  }
  return series;
}

export function computeFinancialYearSeries(
  transactions: Transaction[],
  fyStartYear: number
): { monthKey: string; label: string; income: number; expenses: number; savings: number }[] {
  const series: { monthKey: string; label: string; income: number; expenses: number; savings: number }[] = [];
  // April (month index 3) through March next year
  for (let offset = 0; offset < 12; offset++) {
    const d = new Date(fyStartYear, 3 + offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', { month: 'short' });
    const monthTx = transactions.filter(
      (tx) => !tx.loanFlow && !isSavingsTransferTx(tx) && getMonthKey(tx.date) === key
    );
    const income = monthTx
      .filter((tx) => tx.type === 'income')
      .reduce((sum, tx) => sum + tx.amount, 0);
    const expenses = monthTx
      .filter((tx) => tx.type === 'expense')
      .reduce((sum, tx) => sum + tx.amount, 0);
    series.push({
      monthKey: key,
      label,
      income: Math.round(income * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      savings: Math.round((income - expenses) * 100) / 100,
    });
  }
  return series;
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  type: TransactionType = 'expense'
): { categoryId: string; name: string; color: string; amount: number; share: number; count: number }[] {
  const filtered = transactions.filter(
    (tx) => tx.type === type && !tx.loanFlow && !isSavingsTransferTx(tx)
  );
  const total = filtered.reduce((sum, tx) => sum + tx.amount, 0);
  const grouped = new Map<string, { amount: number; count: number }>();

  for (const tx of filtered) {
    const prev = grouped.get(tx.categoryId) ?? { amount: 0, count: 0 };
    grouped.set(tx.categoryId, { amount: prev.amount + tx.amount, count: prev.count + 1 });
  }

  return Array.from(grouped.entries())
    .map(([categoryId, data]) => {
      const cat = categories.find((c) => c.id === categoryId);
      return {
        categoryId,
        name: cat?.name ?? 'Other',
        color: cat?.color ?? '#78716C',
        amount: Math.round(data.amount * 100) / 100,
        share: total > 0 ? Math.round((data.amount / total) * 100) : 0,
        count: data.count,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

export function computeMonthlySubscriptionCost(subscriptions: Subscription[]): number {
  return subscriptions
    .filter((s) => s.status === 'active')
    .reduce((sum, sub) => {
      switch (sub.frequency) {
        case 'weekly':
          return sum + (sub.amount * 52) / 12;
        case 'biweekly':
          return sum + (sub.amount * 26) / 12;
        case 'yearly':
          return sum + sub.amount / 12;
        case 'monthly':
        default:
          return sum + sub.amount;
      }
    }, 0);
}

export function generateFinancialInsights(
  workspace: WorkspaceData,
  referenceDate: Date = getIstReferenceDate()
): FinancialInsight[] {
  const insights: FinancialInsight[] = [];
  const monthKey = toIsoDate(referenceDate).slice(0, 7);
  const metrics = computeDashboardMetrics(workspace.transactions, 'monthly', referenceDate);
  const budgetEvals = evaluateBudgets(
    workspace.budgets,
    workspace.transactions,
    workspace.categories,
    monthKey
  );

  const exceeded = budgetEvals.filter((b) => b.status === 'exceeded');
  const warnings = budgetEvals.filter((b) => b.status === 'warning');
  if (exceeded.length > 0) {
    const top = exceeded[0];
    insights.push({
      id: 'insight-budget-exceeded',
      severity: 'alert',
      label: 'Budget Exceeded',
      title: `${top.categoryName} is at ${top.percentUsed}% of its monthly limit`,
      detail: `You are ${formatCurrency(Math.abs(top.remaining), 'INR')} over your planned cap. Consider pausing non-essential purchases here for the rest of the month.`,
      metric: `${top.percentUsed}%`,
    });
  } else if (warnings.length > 0) {
    const top = warnings[0];
    insights.push({
      id: 'insight-budget-warning',
      severity: 'warning',
      label: 'Approaching Limit',
      title: `${top.categoryName} reached ${top.percentUsed}% of monthly budget`,
      detail: `${formatCurrency(top.remaining, 'INR')} remaining for the rest of the month.`,
      metric: `${top.percentUsed}%`,
    });
  }

  if (metrics.periodIncome > 0) {
    if (metrics.savingsRate >= 25) {
      insights.push({
        id: 'insight-savings-strong',
        severity: 'positive',
        label: 'Strong Savings Rate',
        title: `Saving ${metrics.savingsRate}% of monthly income`,
        detail: `You have retained ${formatCurrency(metrics.periodSavings, 'INR')} this month, well above the 20% personal finance benchmark.`,
        metric: `${metrics.savingsRate}%`,
      });
    } else if (metrics.savingsRate >= 0) {
      insights.push({
        id: 'insight-savings-moderate',
        severity: 'neutral',
        label: 'Savings Opportunity',
        title: `Current savings rate is ${metrics.savingsRate}%`,
        detail: `Trimming discretionary expenses by 10% would add roughly ${formatCurrency(metrics.periodExpenses * 0.1, 'INR')} per month to your savings goals.`,
        metric: `${metrics.savingsRate}%`,
      });
    } else {
      insights.push({
        id: 'insight-deficit',
        severity: 'alert',
        label: 'Cash Flow Deficit',
        title: 'Expenses exceed income this month',
        detail: `Monthly spending is ${formatCurrency(Math.abs(metrics.periodSavings), 'INR')} higher than recorded income. Review top expense categories.`,
      });
    }
  }

  const monthlySubs = computeMonthlySubscriptionCost(workspace.subscriptions);
  if (monthlySubs > 0 && metrics.periodIncome > 0) {
    const subRatio = Math.round((monthlySubs / metrics.periodIncome) * 100);
    insights.push({
      id: 'insight-subscriptions',
      severity: subRatio > 25 ? 'warning' : 'neutral',
      label: 'Fixed Recurring Load',
      title: `Recurring bills & EMIs total ${formatCurrency(monthlySubs, 'INR')}/mo`,
      detail: `That represents ${subRatio}% of this month's income (${formatCurrency(monthlySubs * 12, 'INR')} annualized).`,
      metric: `${subRatio}%`,
    });
  }

  const monthTx = filterTransactionsByTimeframe(workspace.transactions, 'monthly', referenceDate);
  const topCats = computeCategoryBreakdown(monthTx, workspace.categories, 'expense');
  if (topCats.length > 0) {
    const leader = topCats[0];
    insights.push({
      id: 'insight-top-cat',
      severity: 'neutral',
      label: 'Top Expense Driver',
      title: `${leader.name} accounts for ${leader.share}% of monthly spend`,
      detail: `${leader.count} transaction${leader.count === 1 ? '' : 's'} totaling ${formatCurrency(leader.amount, 'INR')} this month.`,
      metric: `${leader.share}%`,
    });
  }

  return insights.slice(0, 4);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function transactionsToCsv(transactions: Transaction[], categories: Category[]): string {
  const headers = [
    'Date (DD/MM/YYYY)',
    'Description',
    'Type',
    'Category',
    'Amount (INR)',
    'Payment Method',
    'Recurrence',
    'Tags',
    'Notes',
  ];
  const rows = transactions.map((tx) => {
    const catName = categories.find((c) => c.id === tx.categoryId)?.name ?? 'Uncategorized';
    return [
      formatIndianDate(tx.date),
      tx.title,
      tx.type,
      catName,
      tx.type === 'expense' ? -tx.amount : tx.amount,
      tx.paymentMethod,
      tx.recurrence,
      tx.tags.join('; '),
      tx.notes,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

export function validateWorkspaceImport(raw: unknown): WorkspaceData | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<WorkspaceData>;
  if (
    !data.profile ||
    !data.settings ||
    !Array.isArray(data.categories) ||
    !Array.isArray(data.transactions) ||
    !Array.isArray(data.budgets) ||
    !Array.isArray(data.subscriptions) ||
    !Array.isArray(data.goals) ||
    !Array.isArray(data.journal)
  ) {
    return null;
  }
  return {
    ...(data as WorkspaceData),
    loans: Array.isArray(data.loans) ? data.loans : [],
    salaryConfig:
      data.salaryConfig && typeof data.salaryConfig === 'object'
        ? {
            fixedAmount: Math.max(0, Number(data.salaryConfig.fixedAmount) || 0),
            payDay: Math.max(1, Math.min(31, Math.round(Number(data.salaryConfig.payDay) || 1))),
            source: typeof data.salaryConfig.source === 'string' ? data.salaryConfig.source : '',
            paymentMethod:
              typeof data.salaryConfig.paymentMethod === 'string' && data.salaryConfig.paymentMethod
                ? data.salaryConfig.paymentMethod
                : 'Bank Transfer',
            notes: typeof data.salaryConfig.notes === 'string' ? data.salaryConfig.notes : '',
          }
        : {
            fixedAmount: 0,
            payDay: 1,
            source: '',
            paymentMethod: 'Bank Transfer',
            notes: '',
          },
    salaryHistory: Array.isArray(data.salaryHistory) ? data.salaryHistory : [],
    settings: {
      ...data.settings,
      currency: 'INR',
    },
  };
}
