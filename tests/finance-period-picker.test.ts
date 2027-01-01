import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FinancePeriodPicker } from '../src/components/admin/finance-period-picker';
import { financeInterval, type FinancePeriod } from '../src/lib/finance-periods';

// Only inspect the controls. The caption can show a valid date even if the selectors are blank.
function displayedValues(month: Date, period: FinancePeriod = 'monthly') {
  const html = renderToStaticMarkup(createElement(FinancePeriodPicker, {
    period, month, currentMonth: new Date(2027, 0), label: financeInterval(period, month).label,
    onPeriodChange: () => {}, onMonthChange: () => {},
  }));
  return Array.from(html.matchAll(/<button[^>]*role="combobox"[^>]*>(.*?)<\/button>/g),
    match => match[1].replace(/<[^>]*>/g, '').trim());
}

test('finance controls show December and January before the dropdowns mount', () => {
  assert.deepEqual(displayedValues(new Date(2026, 11)), ['Aralık', '2026']);
  assert.deepEqual(displayedValues(new Date(2027, 0)), ['Ocak', '2027']);
  assert.deepEqual(displayedValues(new Date(2031, 0)), ['Ocak', '2031']);
});

test('all period types display their selected values on initial render', () => {
  const month = new Date(2028, 8);
  assert.deepEqual(displayedValues(month, 'quarterly'), ['3. çeyrek', '2028']);
  assert.deepEqual(displayedValues(month, 'half_yearly'), ['Son 6 ay', '2028']);
  assert.deepEqual(displayedValues(month, 'yearly'), ['2028']);
  assert.deepEqual(displayedValues(month, 'cumulative'), ['2028']);
});
