'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { format, isSameMonth } from 'date-fns';
import { tr } from 'date-fns/locale';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  FINANCE_PERIODS, FIRST_FINANCE_YEAR, currentFinanceMonth, financeInterval,
  financeYears, shiftFinancePeriod, type FinancePeriod,
} from '@/lib/finance-periods';
import { cn } from '@/lib/utils';

type Props = {
  period: FinancePeriod;
  month: Date;
  currentMonth: Date;
  label: string;
  onPeriodChange: (period: FinancePeriod) => void;
  onMonthChange: (month: Date) => void;
};

export function useFinancePeriod() {
  const [periodType, setPeriodType] = useState<FinancePeriod>('monthly');
  const [currentMonth, setCurrentMonth] = useState(() => currentFinanceMonth(new Date()));
  // Follow the calendar while the report is on the current month. Keep manual selections in place.
  const [pinnedMonth, setPinnedMonth] = useState<Date | null>(null);
  const selectedMonth = pinnedMonth ?? currentMonth;
  const reportYear = selectedMonth.getFullYear();
  const cumulative = periodType === 'cumulative';
  const timelineYears = cumulative && reportYear > FIRST_FINANCE_YEAR
    ? `${FIRST_FINANCE_YEAR}–${reportYear}` : String(reportYear);
  const activeInterval = useMemo(() => financeInterval(periodType, selectedMonth), [periodType, selectedMonth]);

  useEffect(() => {
    const syncCalendar = () => {
      const now = currentFinanceMonth(new Date());
      setCurrentMonth(previous => isSameMonth(previous, now) ? previous : now);
      setPinnedMonth(previous => previous && isSameMonth(previous, now) ? null : previous);
    };
    const timer = window.setInterval(syncCalendar, 60_000);
    window.addEventListener('focus', syncCalendar);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncCalendar);
    };
  }, []);

  const pickerProps: Props = {
    period: periodType,
    month: selectedMonth,
    currentMonth,
    label: activeInterval.label,
    onPeriodChange: setPeriodType,
    onMonthChange: month => setPinnedMonth(isSameMonth(month, currentMonth) ? null : month),
  };
  return { currentMonth, reportYear, cumulative, timelineYears, activeInterval, pickerProps };
}

export function FinancePeriodPicker({ period, month, currentMonth, label, onPeriodChange, onMonthChange }: Props) {
  const year = month.getFullYear();
  const years = financeYears(currentMonth.getFullYear(), year);
  const span = FINANCE_PERIODS[period].months;
  const previous = shiftFinancePeriod(month, period, -1);
  const selectedIndex = Math.floor(month.getMonth() / span);
  const options = span === 1
    ? Array.from({ length: 12 }, (_, i) => format(new Date(year, i, 1), 'MMMM', { locale: tr }))
    : span === 3 ? ['1. çeyrek', '2. çeyrek', '3. çeyrek', '4. çeyrek'] : ['İlk 6 ay', 'Son 6 ay'];

  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div role="group" aria-label="Rapor türü" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:flex sm:self-start">
          {(Object.keys(FINANCE_PERIODS) as FinancePeriod[]).map(key => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant="ghost"
              aria-pressed={period === key}
              onClick={() => onPeriodChange(key)}
              className={cn(
                'h-9 rounded-lg px-1 text-xs font-bold sm:px-3',
                key === 'cumulative' && 'col-span-2',
                period === key ? 'bg-slate-900 text-white shadow-sm hover:bg-slate-800 hover:text-white' : 'text-slate-600 hover:bg-white',
              )}
            >
              {FINANCE_PERIODS[key].label}
            </Button>
          ))}
        </div>

        <div role="group" aria-label="Rapor dönemi" className="flex min-w-0 items-center gap-1 min-[380px]:gap-1.5 sm:gap-2">
          <Button type="button" variant="outline" size="icon" className="w-9 shrink-0 rounded-xl min-[380px]:w-10"
            aria-label="Önceki dönem" disabled={isSameMonth(previous, month)}
            onClick={() => onMonthChange(previous)}>
            <ChevronLeft />
          </Button>
          {span < 12 && (
            <Select key={period} value={String(selectedIndex)}
              onValueChange={value => onMonthChange(new Date(year, Number(value) * span, 1))}>
              <SelectTrigger aria-label={span === 1 ? 'Ay' : span === 3 ? 'Çeyrek' : 'Yarıyıl'}
                className="min-w-0 flex-1 rounded-xl px-1.5 text-xs font-bold min-[380px]:px-2 min-[380px]:text-sm sm:w-36 sm:flex-none sm:px-3">
                <SelectValue>{options[selectedIndex]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {options.map((name, i) => <SelectItem key={i} value={String(i)}>{name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Select value={String(year)} onValueChange={value => {
            const nextYear = Number(value);
            onMonthChange(new Date(nextYear, nextYear > currentMonth.getFullYear() ? 0 : month.getMonth(), 1));
          }}>
            <SelectTrigger aria-label={period === 'cumulative' ? 'Bitiş yılı' : 'Rapor yılı'}
              className={cn('rounded-xl px-1.5 text-xs font-bold tabular-nums min-[380px]:px-2 min-[380px]:text-sm sm:px-3', span < 12 ? 'w-[4.25rem] shrink-0 min-[380px]:w-[5.25rem] sm:w-24' : 'flex-1 sm:w-36 sm:flex-none')}>
              <SelectValue>{year}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {years.map(option => <SelectItem key={option} value={String(option)}>{option}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" size="icon" className="w-9 shrink-0 rounded-xl min-[380px]:w-10"
            aria-label="Sonraki dönem" onClick={() => onMonthChange(shiftFinancePeriod(month, period, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div className="mt-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3 border-t border-slate-100 pt-3">
        <span aria-live="polite" className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <CalendarDays className="size-4 shrink-0 text-teal-600" />
          {label}
        </span>
        {(period !== 'monthly' || !isSameMonth(month, currentMonth)) && (
          <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs font-bold text-teal-700 hover:bg-teal-50 hover:text-teal-800"
            onClick={() => { onPeriodChange('monthly'); onMonthChange(currentMonth); }}>
            Bu aya dön
          </Button>
        )}
      </div>
    </div>
  );
}
