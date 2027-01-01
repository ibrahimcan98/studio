import { addMonths, eachMonthOfInterval, endOfMonth, format, startOfMonth } from 'date-fns';
import { tr } from 'date-fns/locale';

// The first year with records stays fixed. All report end dates follow the selection.
export const FIRST_FINANCE_YEAR = 2026;

export const FINANCE_PERIODS = {
  monthly: { label: 'Aylık', months: 1 },
  quarterly: { label: 'Çeyreklik', months: 3 },
  half_yearly: { label: '6 Aylık', months: 6 },
  yearly: { label: 'Yıllık', months: 12 },
  cumulative: { label: 'Genel toplam', months: 12 },
} as const;

export type FinancePeriod = keyof typeof FINANCE_PERIODS;

export function currentFinanceMonth(now: Date) {
  return now.getFullYear() < FIRST_FINANCE_YEAR
    ? new Date(FIRST_FINANCE_YEAR, 0, 1)
    : startOfMonth(now);
}

export function financeYears(currentYear: number, selectedYear: number) {
  // Allow a preview of the next year, including before the first sale is made.
  const lastYear = Math.max(currentYear + 1, selectedYear, FIRST_FINANCE_YEAR);
  return Array.from({ length: lastYear - FIRST_FINANCE_YEAR + 1 }, (_, i) => FIRST_FINANCE_YEAR + i);
}

export function financeInterval(period: FinancePeriod, month: Date) {
  const year = month.getFullYear();
  const span = FINANCE_PERIODS[period].months;
  const firstMonth = Math.floor(month.getMonth() / span) * span;
  const start = new Date(period === 'cumulative' ? FIRST_FINANCE_YEAR : year, firstMonth, 1);
  const end = endOfMonth(new Date(year, firstMonth + span - 1, 1));
  const monthName = (date: Date) => format(date, 'MMMM', { locale: tr });
  const label = {
    monthly: `${monthName(start)} ${year}`,
    quarterly: `${firstMonth / 3 + 1}. çeyrek · ${monthName(start)} – ${monthName(end)} ${year}`,
    half_yearly: `${monthName(start)} – ${monthName(end)} ${year}`,
    yearly: `${year} yılı toplamı`,
    cumulative: `Ocak ${FIRST_FINANCE_YEAR} – Aralık ${year}`,
  }[period];
  return { start, end, label };
}

export function shiftFinancePeriod(month: Date, period: FinancePeriod, direction: -1 | 1) {
  const next = addMonths(month, FINANCE_PERIODS[period].months * direction);
  return next.getFullYear() < FIRST_FINANCE_YEAR ? month : next;
}

export function financeTimelineMonths(year: number, cumulative: boolean) {
  return eachMonthOfInterval({
    start: new Date(cumulative ? FIRST_FINANCE_YEAR : year, 0, 1),
    end: new Date(year, 11, 1),
  });
}

export function financeMonthRow(
  monthDate: Date, revenue: number, teacherPayout: number, generalExpenses: number, empty: boolean,
) {
  const totalExpenses = teacherPayout + generalExpenses;
  const netProfit = revenue - totalExpenses;
  return {
    monthDate,
    monthName: format(monthDate, 'MMMM yyyy', { locale: tr }),
    empty,
    revenue,
    teacherPayout,
    generalExpenses,
    totalExpenses,
    netProfit,
    margin: revenue > 0 ? (netProfit / revenue) * 100 : 0,
  };
}
