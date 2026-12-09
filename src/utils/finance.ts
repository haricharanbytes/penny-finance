import type {
  Budget,
  BudgetEvaluation,
  Category,
  CurrencyCode,
  DashboardMetrics,
  FinancialInsight,
  RecurrenceFrequency,
  Subscription,
  TimeframeFilter,
  Transaction,
  TransactionType,
  WorkspaceData,
} from '../types/finance';

export const CURRENCY_META: Record<CurrencyCode, { symbol: string; locale: string; label: string }> = {
  USD: { symbol: '$', locale: 'en-US', label: 'US Dollar ($)' },
  EUR: { symbol: '€', locale: 'de-DE', label: 'Euro (€)' },
  GBP: { symbol: '£', locale: 'en-GB', label: 'British Pound (£)' },
  INR: { symbol: '₹', locale: 'en-IN', label: 'Indian Rupee (₹)' },
  JPY: { symbol: '¥', locale: 'ja-JP', label: 'Japanese Yen (¥)' },
  CAD: { symbol: 'CA$', locale: 'en-CA', label: 'Canadian Dollar (CA$)' },
  AUD: { symbol: 'A$', locale: 'en-AU', label: 'Australian Dollar (A$)' },
};

export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'USD',
  hideBalances = false,
  compact = false
): string {
  if (hideBalances) {
    return `${CURRENCY_META[currency]?.symbol ?? '$'}••••`;
  }
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.USD;
  const maxFraction = currency === 'JPY' ? 0 : compact ? 1 : 2;
  const minFraction = currency === 'JPY' || compact ? 0 : 2;
  try {
    return new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency,
      notation: compact && Math.abs(amount) >= 1000 ? 'compact' : 'standard',
      minimumFractionDigits: minFraction,
      maximumFractionDigits: maxFraction,
    }).format(amount);
  } catch {
    return `${meta.symbol}${amount.toFixed(2)}`;
  }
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

export function formatShortDate(dateStr: string): string {
  const d = parseIsoDate(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7); // YYYY-MM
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
    keywords: ['salary', 'payroll', 'paycheck', 'direct deposit', 'bonus', 'stipend'],
  },
  {
    categoryId: 'cat-freelance',
    type: 'income',
    keywords: ['freelance', 'client', 'invoice', 'consulting', 'stripe payout', 'upwork', 'contract', 'retainer'],
  },
  {
    categoryId: 'cat-investments',
    type: 'income',
    keywords: ['dividend', 'interest', 'yield', 'vanguard', 'fidelity', 'capital gain', 'etf'],
  },
  {
    categoryId: 'cat-housing',
    type: 'expense',
    keywords: ['rent', 'mortgage', 'hoa', 'apartment', 'lease', 'property tax', 'home insurance'],
  },
  {
    categoryId: 'cat-food',
    type: 'expense',
    keywords: [
      'whole foods', 'trader joe', 'grocery', 'groceries', 'market', 'starbucks', 'coffee', 'cafe',
      'restaurant', 'dinner', 'lunch', 'breakfast', 'chipotle', 'sweetgreen', 'uber eats', 'doordash',
      'bakery', 'sushi', 'pizza', 'bistro', 'kitchen', 'bar',
    ],
  },
  {
    categoryId: 'cat-transport',
    type: 'expense',
    keywords: ['uber', 'lyft', 'metro', 'subway', 'transit', 'gas', 'shell', 'chevron', 'parking', 'toll', 'train', 'amtrak', 'fuel'],
  },
  {
    categoryId: 'cat-utilities',
    type: 'expense',
    keywords: ['electric', 'water', 'internet', 'comcast', 'verizon', 'at&t', 't-mobile', 'pg&e', 'utility', 'gas bill', 'fiber', 'phone bill'],
  },
  {
    categoryId: 'cat-subscriptions',
    type: 'expense',
    keywords: ['netflix', 'spotify', 'icloud', 'apple one', 'youtube', 'notion', 'figma', 'github', 'openai', 'hulu', 'disney', 'nyt', 'subscription', 'adobe', 'aws'],
  },
  {
    categoryId: 'cat-health',
    type: 'expense',
    keywords: ['pharmacy', 'cvs', 'walgreens', 'doctor', 'dentist', 'gym', 'equinox', 'pilates', 'yoga', 'clinic', 'therapy', 'hospital', 'health', 'fitness'],
  },
  {
    categoryId: 'cat-shopping',
    type: 'expense',
    keywords: ['amazon', 'target', 'uniqlo', 'apple store', 'ikea', 'best buy', 'clothing', 'shoes', 'muji', 'sephora', 'books', 'bookstore'],
  },
  {
    categoryId: 'cat-travel',
    type: 'expense',
    keywords: ['airline', 'delta', 'united', 'airbnb', 'hotel', 'flight', 'marriott', 'hilton', 'expedia', 'luggage'],
  },
  {
    categoryId: 'cat-entertainment',
    type: 'expense',
    keywords: ['cinema', 'movie', 'concert', 'museum', 'ticketmaster', 'theater', 'bowling', 'gallery', 'vinyl'],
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

  // Fallback: match against custom or built-in category names directly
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
  } else if (numericAmount > 100_000_000) {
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
  referenceDate: Date = new Date()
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

  // yearly
  const start = new Date(ref.getFullYear(), 0, 1);
  const end = new Date(ref.getFullYear(), 11, 31);
  const prevStart = new Date(ref.getFullYear() - 1, 0, 1);
  const prevEnd = new Date(ref.getFullYear() - 1, 11, 31);
  return {
    start: toIsoDate(start),
    end: toIsoDate(end),
    prevStart: toIsoDate(prevStart),
    prevEnd: toIsoDate(prevEnd),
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
  referenceDate: Date = new Date()
): Transaction[] {
  const { start, end } = getTimeframeBounds(timeframe, referenceDate);
  return filterTransactionsByRange(transactions, start, end);
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function computeDashboardMetrics(
  transactions: Transaction[],
  timeframe: TimeframeFilter,
  referenceDate: Date = new Date()
): DashboardMetrics {
  const totalBalance = transactions.reduce(
    (sum, tx) => sum + (tx.type === 'income' ? tx.amount : -tx.amount),
    0
  );

  const { start, end, prevStart, prevEnd } = getTimeframeBounds(timeframe, referenceDate);
  const currentTx = filterTransactionsByRange(transactions, start, end);
  const prevTx = filterTransactionsByRange(transactions, prevStart, prevEnd);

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
  };
}

export function evaluateBudgets(
  budgets: Budget[],
  transactions: Transaction[],
  categories: Category[],
  monthKey: string
): BudgetEvaluation[] {
  const monthExpenses = transactions.filter(
    (tx) => tx.type === 'expense' && getMonthKey(tx.date) === monthKey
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
  referenceDate: Date = new Date()
): { monthKey: string; label: string; income: number; expenses: number; savings: number }[] {
  const series: { monthKey: string; label: string; income: number; expenses: number; savings: number }[] = [];
  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', { month: 'short' });
    const monthTx = transactions.filter((tx) => getMonthKey(tx.date) === key);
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
  const filtered = transactions.filter((tx) => tx.type === type);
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
  referenceDate: Date = new Date()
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

  // 1. Budget overruns or warnings
  const exceeded = budgetEvals.filter((b) => b.status === 'exceeded');
  const warnings = budgetEvals.filter((b) => b.status === 'warning');
  if (exceeded.length > 0) {
    const top = exceeded[0];
    insights.push({
      id: 'insight-budget-exceeded',
      severity: 'alert',
      label: 'Budget Exceeded',
      title: `${top.categoryName} is at ${top.percentUsed}% of its monthly limit`,
      detail: `You are ${formatCurrency(Math.abs(top.remaining), workspace.settings.currency)} over your planned cap. Consider pausing non-essential purchases here for the rest of the month.`,
      metric: `${top.percentUsed}%`,
    });
  } else if (warnings.length > 0) {
    const top = warnings[0];
    insights.push({
      id: 'insight-budget-warning',
      severity: 'warning',
      label: 'Approaching Limit',
      title: `${top.categoryName} reached ${top.percentUsed}% of monthly budget`,
      detail: `${formatCurrency(top.remaining, workspace.settings.currency)} remaining for the rest of the month.`,
      metric: `${top.percentUsed}%`,
    });
  }

  // 2. Savings rate assessment
  if (metrics.periodIncome > 0) {
    if (metrics.savingsRate >= 25) {
      insights.push({
        id: 'insight-savings-strong',
        severity: 'positive',
        label: 'Strong Savings Rate',
        title: `Saving ${metrics.savingsRate}% of monthly income`,
        detail: `You have retained ${formatCurrency(metrics.periodSavings, workspace.settings.currency)} this month, well above the 20% personal finance benchmark.`,
        metric: `${metrics.savingsRate}%`,
      });
    } else if (metrics.savingsRate >= 0) {
      insights.push({
        id: 'insight-savings-moderate',
        severity: 'neutral',
        label: 'Savings Opportunity',
        title: `Current savings rate is ${metrics.savingsRate}%`,
        detail: `Trimming discretionary expenses by 10% would add roughly ${formatCurrency(metrics.periodExpenses * 0.1, workspace.settings.currency)} per month to your savings goals.`,
        metric: `${metrics.savingsRate}%`,
      });
    } else {
      insights.push({
        id: 'insight-deficit',
        severity: 'alert',
        label: 'Cash Flow Deficit',
        title: 'Expenses exceed income this month',
        detail: `Monthly spending is ${formatCurrency(Math.abs(metrics.periodSavings), workspace.settings.currency)} higher than recorded income. Review top expense categories.`,
      });
    }
  }

  // 3. Recurring subscription footprint
  const monthlySubs = computeMonthlySubscriptionCost(workspace.subscriptions);
  if (monthlySubs > 0 && metrics.periodIncome > 0) {
    const subRatio = Math.round((monthlySubs / metrics.periodIncome) * 100);
    insights.push({
      id: 'insight-subscriptions',
      severity: subRatio > 15 ? 'warning' : 'neutral',
      label: 'Recurring Load',
      title: `Active bills & subscriptions total ${formatCurrency(monthlySubs, workspace.settings.currency)}/mo`,
      detail: `That represents ${subRatio}% of this month's income (${formatCurrency(monthlySubs * 12, workspace.settings.currency)} annualized).`,
      metric: `${subRatio}%`,
    });
  }

  // 4. Top spending category driver
  const monthTx = filterTransactionsByTimeframe(workspace.transactions, 'monthly', referenceDate);
  const topCats = computeCategoryBreakdown(monthTx, workspace.categories, 'expense');
  if (topCats.length > 0) {
    const leader = topCats[0];
    insights.push({
      id: 'insight-top-cat',
      severity: 'neutral',
      label: 'Top Expense Driver',
      title: `${leader.name} accounts for ${leader.share}% of monthly spend`,
      detail: `${leader.count} transaction${leader.count === 1 ? '' : 's'} totaling ${formatCurrency(leader.amount, workspace.settings.currency)} this month.`,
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
  const headers = ['Date', 'Title', 'Type', 'Category', 'Amount', 'Payment Method', 'Recurrence', 'Tags', 'Notes'];
  const rows = transactions.map((tx) => {
    const catName = categories.find((c) => c.id === tx.categoryId)?.name ?? 'Uncategorized';
    return [
      tx.date,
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
  return data as WorkspaceData;
}
