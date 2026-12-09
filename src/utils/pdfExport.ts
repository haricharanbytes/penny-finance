import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Category, SavingsGoal, Transaction } from '../types/finance';
import {
  computeCategoryBreakdown,
  formatCurrencyAscii,
  formatIndianDate,
  getTodayIstIso,
} from './finance';

export interface PdfReportParams {
  title: string;
  periodLabel: string;
  userName: string;
  transactions: Transaction[];
  categories: Category[];
  goals: SavingsGoal[];
}

export function downloadFinancialPdfReport(params: PdfReportParams): void {
  const { title, periodLabel, userName, transactions, categories, goals } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });

  const income = transactions
    .filter((t) => !t.loanFlow && t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const expenses = transactions
    .filter((t) => !t.loanFlow && t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);
  const netSavings = income - expenses;
  const savingsRate = income > 0 ? Math.round((netSavings / income) * 100) : 0;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(28, 25, 23);
  doc.text('Alder Personal Financial Statement (INR)', 40, 52);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(120, 113, 108);
  doc.text(`${title}  |  ${periodLabel}  |  ${userName}`, 40, 70);
  doc.text(`Generated ${formatIndianDate(getTodayIstIso())} (IST)`, 40, 84);

  doc.setDrawColor(231, 229, 224);
  doc.line(40, 98, 555, 98);

  // Executive Summary Table
  autoTable(doc, {
    startY: 112,
    head: [['Total Income', 'Total Expenses', 'Net Savings', 'Savings Rate', 'Entries']],
    body: [[
      formatCurrencyAscii(income),
      formatCurrencyAscii(expenses),
      formatCurrencyAscii(netSavings),
      `${savingsRate}%`,
      String(transactions.length),
    ]],
    theme: 'grid',
    headStyles: { fillColor: [28, 25, 23], textColor: [255, 255, 255], fontSize: 9, fontStyle: 'bold' },
    bodyStyles: { fontSize: 9.5, textColor: [28, 25, 23] },
    margin: { left: 40, right: 40 },
  });

  // Category Breakdown
  const breakdown = computeCategoryBreakdown(transactions, categories, 'expense');
  const afterSummaryY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(28, 25, 23);
  doc.text('Expense Breakdown by Category', 40, afterSummaryY + 28);

  autoTable(doc, {
    startY: afterSummaryY + 38,
    head: [['Category', 'Transactions', 'Total Spent (INR)', 'Share']],
    body:
      breakdown.length > 0
        ? breakdown.map((row) => [
            row.name,
            String(row.count),
            formatCurrencyAscii(row.amount),
            `${row.share === 0 && row.amount > 0 ? '<1' : row.share}%`,
          ])
        : [['No expenses recorded for this period', '-', '-', '-']],
    theme: 'striped',
    headStyles: { fillColor: [68, 64, 60], textColor: [255, 255, 255], fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [41, 37, 36] },
    margin: { left: 40, right: 40 },
  });

  // Goals Snapshot
  const afterBreakdownY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 300;
  if (goals.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(28, 25, 23);
    doc.text('Savings Goals Snapshot', 40, afterBreakdownY + 28);

    autoTable(doc, {
      startY: afterBreakdownY + 38,
      head: [['Goal', 'Saved (INR)', 'Target (INR)', 'Progress', 'Target Date']],
      body: goals.map((g) => [
        g.name,
        formatCurrencyAscii(g.currentAmount),
        formatCurrencyAscii(g.targetAmount),
        `${Math.min(100, Math.round((g.currentAmount / Math.max(1, g.targetAmount)) * 100))}%`,
        formatIndianDate(g.deadline),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [68, 64, 60], textColor: [255, 255, 255], fontSize: 9 },
      bodyStyles: { fontSize: 9, textColor: [41, 37, 36] },
      margin: { left: 40, right: 40 },
    });
  }

  // Transaction Ledger
  const afterGoalsY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 420;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(28, 25, 23);
  doc.text('Transaction Ledger', 40, afterGoalsY + 28);

  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  autoTable(doc, {
    startY: afterGoalsY + 38,
    head: [['Date (DD/MM/YYYY)', 'Description', 'Category', 'Mode', 'Amount (INR)']],
    body:
      sorted.length > 0
        ? sorted.map((tx) => {
            const cat = categories.find((c) => c.id === tx.categoryId)?.name ?? 'Other';
            const prefix = tx.type === 'income' ? '+' : '-';
            return [
              formatIndianDate(tx.date),
              tx.title,
              cat,
              tx.paymentMethod,
              `${prefix}${formatCurrencyAscii(tx.amount)}`,
            ];
          })
        : [['-', 'No transactions in selected period', '-', '-', '-']],
    theme: 'plain',
    headStyles: {
      fillColor: [245, 245, 244],
      textColor: [28, 25, 23],
      fontSize: 8.5,
      fontStyle: 'bold',
    },
    bodyStyles: { fontSize: 8.5, textColor: [41, 37, 36] },
    margin: { left: 40, right: 40 },
  });

  const safeFile = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`alder-statement-${safeFile}.pdf`);
}
