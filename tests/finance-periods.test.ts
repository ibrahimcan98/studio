import assert from 'node:assert/strict';
import test from 'node:test';
import { historicalPayrollFor, historicalSales } from '../src/lib/finance-history';
import {
  currentFinanceMonth, financeInterval, financeMonthRow, financeTimelineMonths, financeYears, shiftFinancePeriod,
} from '../src/lib/finance-periods';

test('calendar rollover and next-year preview require no additional year configuration', () => {
  assert.deepEqual(currentFinanceMonth(new Date(2025, 9)), new Date(2026, 0));
  assert.deepEqual(currentFinanceMonth(new Date(2026, 11, 31, 23, 59, 59)), new Date(2026, 11));
  for (const year of [2027, 2028, 2031]) {
    const january = currentFinanceMonth(new Date(year, 0, 1));
    assert.deepEqual(january, new Date(year, 0));
    assert.deepEqual(shiftFinancePeriod(new Date(year - 1, 11), 'monthly', 1), january);
    assert.deepEqual(shiftFinancePeriod(january, 'monthly', -1), new Date(year - 1, 11));
    assert.ok(financeYears(year - 1, year - 1).includes(year));
    assert.ok(financeYears(year, year + 2).includes(year + 2));
  }
});

test('all months, quarters, half-years and years include their final millisecond only', () => {
  for (const year of [2026, 2027, 2028, 2031]) {
    const months = financeTimelineMonths(year, false);
    assert.equal(months.length, 12);
    months.forEach((date, m) => {
      assert.deepEqual(date, new Date(year, m, 1));
      for (const [period, length] of [['monthly', 1], ['quarterly', 3], ['half_yearly', 6], ['yearly', 12]] as const) {
        const range = financeInterval(period, date);
        const firstMonth = m - (m % length);
        assert.deepEqual(range.start, new Date(year, firstMonth, 1));
        assert.equal(range.end.getTime() + 1, new Date(year, firstMonth + length, 1).getTime());
        assert.ok(range.label.includes(String(year)));
      }
    });
  }
  assert.equal(financeInterval('monthly', new Date(2028, 1)).end.getDate(), 29);
  assert.equal(financeInterval('monthly', new Date(2027, 1)).end.getDate(), 28);
});

test('period navigation respects the first report year and crosses December in every view', () => {
  for (const period of ['monthly', 'quarterly', 'half_yearly', 'yearly', 'cumulative'] as const) {
    const first = new Date(2026, 0);
    assert.deepEqual(shiftFinancePeriod(first, period, -1), first);
    const december = new Date(2026, 11);
    const next = shiftFinancePeriod(december, period, 1);
    assert.equal(next.getFullYear(), 2027);
    assert.deepEqual(shiftFinancePeriod(next, period, -1), december);
  }
  assert.deepEqual(shiftFinancePeriod(new Date(2026, 2), 'quarterly', -1), new Date(2026, 2));
});

test('cumulative range and monthly rows stop at the same end year', () => {
  for (const year of [2026, 2027, 2030]) {
    const months = financeTimelineMonths(year, true);
    const range = financeInterval('cumulative', new Date(year, 1));
    assert.equal(months.length, (year - 2025) * 12);
    assert.deepEqual(months[0], new Date(2026, 0));
    assert.deepEqual(months.at(-1), new Date(year, 11));
    assert.deepEqual(range.start, months[0]);
    assert.equal(range.end.getTime() + 1, new Date(year + 1, 0).getTime());
  }
});

test('historical sales and payroll stay in 2026 and do not repeat in January 2027', () => {
  const january = (year: number) => {
    const { start, end } = financeInterval('monthly', new Date(year, 0));
    return historicalSales.filter(s => s.createdAt.toDate() >= start && s.createdAt.toDate() <= end)
      .reduce((sum, s) => sum + Math.round(s.amountGbp * 100), 0);
  };
  assert.equal(january(2026), 240680);
  assert.equal(january(2027), 0);
  assert.equal(historicalPayrollFor('Dilan', new Date(2026, 0))?.amountEur, 988);
  assert.equal(historicalPayrollFor('Dilan', new Date(2027, 0)), undefined);
});

test('December and January have separate totals and are both included in cumulative reports', () => {
  const rows = [
    financeMonthRow(new Date(2026, 11), 200, 80, 20, false),
    financeMonthRow(new Date(2027, 0), 400, 180, 60, false),
    financeMonthRow(new Date(2028, 0), 300, 100, 40, false),
  ];
  const total = (year: number, period: 'yearly' | 'cumulative') => {
    const { start, end } = financeInterval(period, new Date(year, 0));
    return rows.filter(r => r.monthDate >= start && r.monthDate <= end)
      .reduce((sum, r) => sum + r.netProfit, 0);
  };
  assert.equal(rows[1].monthName, 'Ocak 2027');
  assert.equal(rows[1].margin, 40);
  assert.equal(total(2026, 'yearly'), 100);
  assert.equal(total(2027, 'yearly'), 160);
  assert.equal(total(2027, 'cumulative'), 260);
  assert.equal(total(2028, 'yearly'), 160);
});
