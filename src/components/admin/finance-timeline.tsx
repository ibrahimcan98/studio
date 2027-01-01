import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { financeMonthRow } from '@/lib/finance-periods';

function ProfitBadge({ empty, hasRates, positive }: { empty: boolean; hasRates: boolean; positive: boolean }) {
  return (
    <Badge className={cn(
      'shrink-0 border-none text-[10px] font-black',
      empty || !hasRates ? 'bg-slate-100 text-slate-600' : positive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800',
    )}>
      {empty ? 'Veri yok' : !hasRates ? 'Kur bekleniyor' : positive ? 'KÂR' : 'ZARAR'}
    </Badge>
  );
}

type Props = {
  monthlyTimeline: ReturnType<typeof financeMonthRow>[];
  timelineYears: string;
  activeInterval: { start: Date; end: Date; label: string };
  hasRates: boolean;
};

export function FinanceTimeline({ monthlyTimeline, timelineYears, activeInterval, hasRates }: Props) {
  const periodLabel = activeInterval.start.getFullYear() === activeInterval.end.getFullYear()
    ? `Ocak – Aralık ${timelineYears}` : activeInterval.label;
  const wholeYears = activeInterval.start.getMonth() === 0 && activeInterval.end.getMonth() === 11;
  const isSelected = (month: Date) => !wholeYears && month >= activeInterval.start && month <= activeInterval.end;

  return (
    <Card className="min-w-0 rounded-3xl border-slate-200 shadow-sm overflow-hidden bg-white">
      <CardHeader className="border-b border-slate-100 p-4 sm:p-6">
        <CardTitle className="text-xl font-bold text-slate-900">{timelineYears} Aylık Kâr &amp; Zarar Tablosu</CardTitle>
        <CardDescription>
          {periodLabel} döneminin aylık gelir, gider ve net kâr dökümü.
        </CardDescription>
      </CardHeader>
      <CardContent className="min-w-0 p-0">
        <div className="grid min-w-0 gap-3 p-3 md:grid-cols-2 2xl:hidden sm:gap-4 sm:p-4">
          {monthlyTimeline.map((item) => {
            const isPositive = item.netProfit >= 0;
            return (
              <article key={item.monthName} className={cn(
                'min-w-0 rounded-2xl border p-4',
                isSelected(item.monthDate) ? 'border-teal-300 bg-teal-50/40' : 'border-slate-200',
              )}>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="min-w-0 break-words font-bold text-slate-900">{item.monthName}</h3>
                  <ProfitBadge empty={item.empty} hasRates={hasRates} positive={isPositive} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 text-sm">
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Gelir (Ciro)</dt><dd className="mt-1 break-words font-bold tabular-nums text-blue-700">£{item.revenue.toFixed(2)}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Öğretmen Gideri (GBP)</dt><dd className="mt-1 break-words font-semibold tabular-nums text-purple-700">{hasRates ? `£${item.teacherPayout.toFixed(2)}` : '—'}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Diğer Giderler</dt><dd className="mt-1 break-words font-semibold tabular-nums text-amber-700">{Number.isFinite(item.generalExpenses) ? `£${item.generalExpenses.toFixed(2)}` : '—'}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Toplam Gider</dt><dd className="mt-1 break-words font-bold tabular-nums text-slate-700">{hasRates ? `£${item.totalExpenses.toFixed(2)}` : '—'}</dd></div>
                </dl>
                <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Net Kâr / Zarar</dt><dd className={cn('mt-1 break-words text-lg font-black tabular-nums', !hasRates || item.empty ? 'text-slate-400' : isPositive ? 'text-emerald-600' : 'text-rose-600')}>{hasRates && !item.empty ? `${isPositive ? '+' : ''}£${item.netProfit.toFixed(2)}` : '—'}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Kâr Marjı</dt><dd className="mt-1 font-bold tabular-nums text-slate-600">{hasRates && !item.empty ? `%${item.margin.toFixed(1)}` : '—'}</dd></div>
                </dl>
              </article>
            );
          })}
        </div>
        <div className="hidden overflow-x-auto 2xl:block">
        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="font-bold text-slate-700 py-4 pl-6">Ay</TableHead>
              <TableHead className="font-bold text-slate-700">Gelir (Ciro)</TableHead>
              <TableHead className="font-bold text-slate-700">Öğretmen Gideri (GBP)</TableHead>
              <TableHead className="font-bold text-slate-700">Diğer Giderler</TableHead>
              <TableHead className="font-bold text-slate-700">Toplam Gider</TableHead>
              <TableHead className="font-bold text-slate-700">Net Kâr / Zarar</TableHead>
              <TableHead className="font-bold text-slate-700">Kâr Marjı</TableHead>
              <TableHead className="font-bold text-slate-700 pr-6 text-right">Durum</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {monthlyTimeline.map((item) => {
              const isPositive = item.netProfit >= 0;
              return (
                <TableRow key={item.monthName} className={cn(
                    'hover:bg-slate-50/70 border-b border-slate-100 transition-colors',
                    isSelected(item.monthDate) && 'bg-teal-50/60',
                  )}>
                  <TableCell className="font-bold text-slate-800 py-4 pl-6">
                    {item.monthName}
                  </TableCell>
                  <TableCell className="font-bold text-blue-700">
                    £{item.revenue.toFixed(2)}
                  </TableCell>
                  <TableCell className="font-medium text-purple-700">
                    {hasRates ? `£${item.teacherPayout.toFixed(2)}` : '—'}
                  </TableCell>
                  <TableCell className="font-medium text-amber-700">
                    {Number.isFinite(item.generalExpenses) ? `£${item.generalExpenses.toFixed(2)}` : '—'}
                  </TableCell>
                  <TableCell className="font-bold text-slate-700">
                    {hasRates ? `£${item.totalExpenses.toFixed(2)}` : '—'}
                  </TableCell>
                  <TableCell className={cn("font-black text-base", isPositive ? "text-emerald-600" : "text-rose-600")}>
                    {hasRates && !item.empty ? `${isPositive ? '+' : ''}£${item.netProfit.toFixed(2)}` : '—'}
                  </TableCell>
                  <TableCell className="font-bold text-slate-600">
                    {hasRates && !item.empty ? `%${item.margin.toFixed(1)}` : '—'}
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    <ProfitBadge empty={item.empty} hasRates={hasRates} positive={isPositive} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </div>
      </CardContent>
    </Card>
  );
}
