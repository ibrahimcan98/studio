import { useState } from 'react';
import { Eye, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { canPreview, contactLabels, type Channel, type Recipient } from '@/lib/campaign';
import { cn } from '@/lib/utils';

export function CampaignRecipients({ rows, channel, excluded, onChange, onPreview, onClose }: {
  rows: Recipient[];
  channel: Channel;
  excluded: Set<string>;
  onChange: (selection: Set<string>) => void;
  onPreview: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [allowedOnly, setAllowedOnly] = useState(false);
  const filtered = rows.filter(p =>
    (!allowedOnly || p.contact[channel] === 'allowed') &&
    `${p.name} ${p.email} ${p.phone}`.toLocaleLowerCase('tr').includes(query.trim().toLocaleLowerCase('tr')));
  const available = filtered.filter(p => canPreview(p.contact[channel]));
  const checked = available.filter(p => !excluded.has(p.id)).length;
  const total = rows.filter(p => canPreview(p.contact[channel]) && !excluded.has(p.id)).length;

  function select(people: Recipient[], include: boolean) {
    const next = new Set(excluded);
    for (const p of people) {
      if (include) next.delete(p.id);
      else next.add(p.id);
    }
    onChange(next);
  }

  return (
    <DialogContent className="flex max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl flex-col gap-3 rounded-2xl p-4 sm:p-6">
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>Velileri seç</DialogTitle>
        <DialogDescription>Seçimler yalnızca bu taslak için geçerli. İzin kaydı olmayanlar gönderime dahil edilmez.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[150px] flex-1">
          <Search className="absolute left-3 top-3 size-4 text-slate-400" />
          <Input value={query} onChange={e => setQuery(e.target.value)} className="pl-9 text-sm" placeholder="İsim, telefon veya e-posta" aria-label="Veli ara" />
        </div>
        <label className="flex h-10 cursor-pointer items-center gap-2 px-2 text-xs font-medium">
          <Checkbox checked={allowedOnly} onCheckedChange={v => setAllowedOnly(v === true)} /> Sadece izinliler
        </label>
      </div>
      <div className="flex items-center justify-between border-b pb-3 text-xs">
        <label className="flex cursor-pointer items-center gap-2 font-semibold">
          <Checkbox disabled={!available.length} checked={checked ? checked === available.length || 'indeterminate' : false}
            onCheckedChange={value => select(available, value === true)} />
          Görünenleri seç ({available.length})
        </label>
        <button type="button" className="text-xs font-medium text-teal-700 underline underline-offset-2"
          disabled={!total} onClick={() => select(rows, false)}>Seçimi temizle</button>
      </div>
      <div className="min-h-24 flex-1 divide-y overflow-y-auto overscroll-contain">
        {filtered.map(p => {
          const state = p.contact[channel];
          const canSelect = canPreview(state);
          return (
            <div className="flex items-center gap-2 py-3" key={p.id}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                <Checkbox className="shrink-0" disabled={!canSelect} checked={canSelect && !excluded.has(p.id)} onCheckedChange={v => select([p], v === true)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{p.name}</span>
                  <span className="block truncate text-xs text-slate-500">{channel === 'email' ? p.email : p.phone && '+' + p.phone}</span>
                  <span className="block text-xs text-slate-500">{p.children} çocuk · {p.hasPurchase ? 'Paket aldı' : p.hasTrial ? 'Deneme yaptı' : 'Paket alımı yok'}</span>
                  <span className={cn('text-xs font-medium', state === 'allowed' ? 'text-emerald-700' : state === 'unknown' ? 'text-amber-700' : 'text-slate-500')}>{contactLabels[state]}</span>
                </span>
              </label>
              <Button size="sm" variant="outline" aria-label={p.name + ' için önizle'} disabled={!canSelect || excluded.has(p.id)}
                onClick={() => { onPreview(p.id); onClose(); }}>
                <Eye /><span className="hidden sm:inline">Önizle</span>
              </Button>
            </div>
          );
        })}
        {!filtered.length && <p className="py-8 text-center text-sm text-slate-500">Koşullara uyan veli bulunamadı.</p>}
      </div>
      <div className="flex items-center justify-between border-t pt-3">
        <span className="text-sm font-semibold">{total} veli seçili</span>
        <Button onClick={onClose} className="bg-teal-700 px-6 hover:bg-teal-800">Tamam</Button>
      </div>
    </DialogContent>
  );
}
