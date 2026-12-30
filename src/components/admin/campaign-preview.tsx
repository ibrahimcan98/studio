import { useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, GraduationCap, Mail, MessageCircle, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type Channel, type Draft, type Recipient, contactLabels, formattedParts, personalize } from '@/lib/campaign';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

function MessageText({ text }: { text: string }) {
  return (
    <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {formattedParts(text).map(({ kind, text }, i) => {
        if (kind === 'bold') return <strong key={i}>{text}</strong>;
        if (kind === 'link') return <span key={i} className="text-sky-800 underline">{text}</span>;
        return text;
      })}
    </div>
  );
}

function ChatBackground() {
  return (
    <svg aria-hidden className="absolute inset-0 h-full w-full text-emerald-950/[0.065]">
      <defs>
        <pattern id="chat-pattern" width="104" height="96" patternUnits="userSpaceOnUse" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
          <path d="m18 10 2.4 6 6.6.6-5 4.2 1.6 6.4-5.6-3.4-5.6 3.4L14 21l-5-4.4 6.6-.6zM70 66q10-10 18 2t-10 13l-6 4 1-6q-8-4-3-13z" />
          <circle cx="69" cy="21" r="8" /><path d="M66 23q3 4 6 0m-6-4h1m4 0h1m-56 46 7 3-4 8-7-3zM39 44l9-4 8 4-8 4zM43 46v4q5 3 10 0v-4" />
          <path d="M37 78v6m-3-3h6m48-40v6m-3-3h6" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#chat-pattern)" />
    </svg>
  );
}

type Props = {
  draft: Draft;
  channel: Channel;
  onChannel: (value: Channel) => void;
  people: Recipient[];
  current?: Recipient;
  onPerson: (id: string) => void;
};

export function CampaignPreview({ draft, channel, onChannel, people, current, onPerson }: Props) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const index = people.findIndex(p => p.id === current?.id);
  const body = personalize(draft.body, current?.firstName ?? '');
  const email = channel === 'email';

  async function copy() {
    try {
      await navigator.clipboard.writeText(email ? formattedParts(body).map(p => p.text).join('') : body);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast({ variant: 'destructive', title: 'Metin kopyalanamadı', description: 'Önizlemeden seçerek kopyalayabilirsiniz.' });
    }
  }

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
        <h2 className="font-bold tracking-tight">Önizleme</h2>
        <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Kanal">
          {(['whatsapp', 'email'] as const).map(value => (
            <button type="button" key={value} aria-pressed={channel === value} onClick={() => onChannel(value)}
              className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors',
                channel === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
              {value === 'email' ? <Mail className="size-4 text-indigo-600" /> : <MessageCircle className="size-4 text-emerald-600" />}
              {value === 'email' ? 'E-posta' : 'WhatsApp'}
            </button>
          ))}
        </div>
      </div>
      <div className="mx-4 mb-4 flex min-w-0 items-center gap-1.5 sm:mx-5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <UserRound className="pointer-events-none absolute left-3 size-4 text-slate-400" />
          <select aria-label="Önizleme için veli seç" className="h-10 w-full min-w-0 appearance-none truncate rounded-xl border bg-white pl-9 pr-8 text-sm font-medium outline-primary"
            disabled={!current} value={current?.id ?? ''} onChange={e => onPerson(e.target.value)}>
            {!current && <option value="">Örnek hitap</option>}
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 size-4 text-slate-400" />
        </div>
        <span className="px-1 text-xs tabular-nums text-slate-500">{index + 1} / {people.length}</span>
        <Button type="button" size="icon" variant="outline" aria-label="Önceki veli" className="w-9 rounded-xl" disabled={index <= 0}
          onClick={() => onPerson(people[index - 1].id)}><ChevronLeft /></Button>
        <Button type="button" size="icon" variant="outline" aria-label="Sonraki veli" className="w-9 rounded-xl" disabled={index < 0 || index >= people.length - 1}
          onClick={() => onPerson(people[index + 1].id)}><ChevronRight /></Button>
      </div>
      <div className="mx-4 overflow-hidden rounded-xl border border-slate-200 sm:mx-5">
        {email ? (
          <div className="bg-slate-50 text-sm">
            <div className="border-b bg-white px-4 py-3">
              <div className="mb-1 truncate text-xs text-slate-500">Kime · {current?.email || 'Örnek alıcı'}</div>
              <p className="break-words font-bold">{personalize(draft.subject, current?.firstName ?? '') || 'Konu girin'}</p>
            </div>
            <div className="max-h-[535px] overflow-y-auto p-3 sm:p-5">
              <div className="mb-3 flex items-center justify-center gap-2 font-bold"><GraduationCap className="size-5 text-teal-600" /> Türk Çocuk Akademisi</div>
              <div className="rounded-xl border bg-white p-4 font-sans text-[14px] leading-[1.55] text-slate-800">
                <MessageText text={body || 'Mesajınızı yazın…'} />
                <div className="mt-5 border-t pt-3 text-center text-xs text-slate-500 underline">Kampanya e-postalarından çık</div>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-2.5 bg-[#075e54] px-4 py-3 text-white">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-teal-800"><GraduationCap className="size-5" /></span>
              <div className="text-sm font-semibold">Türk Çocuk Akademisi</div>
            </div>
            <div className="relative bg-[#f0ede6]">
              <ChatBackground />
              <div className="relative max-h-[550px] overflow-y-auto p-3 sm:p-4">
                <div className="relative ml-auto w-fit max-w-[96%] rounded-xl rounded-tr-none bg-[#dcf8c6] px-3.5 py-3 font-[Arial,sans-serif] text-[14px] leading-[1.32] text-[#122019] shadow-sm after:absolute after:right-[-7px] after:top-0 after:border-[4px] after:border-transparent after:border-l-[#dcf8c6] after:border-t-[#dcf8c6]">
                  <MessageText text={body || 'Mesajınızı yazın…'} />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
        <span className="max-w-full truncate text-xs text-slate-500">
          {current ? `${current.name} · ${contactLabels[current.contact[channel]]}` : 'Listede seçili veli yok'}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={copy} disabled={!body.trim()} className="text-xs font-semibold text-teal-700">
          {copied ? <Check /> : <Copy />} {copied ? 'Kopyalandı' : 'Metni kopyala'}
        </Button>
      </div>
    </section>
  );
}
