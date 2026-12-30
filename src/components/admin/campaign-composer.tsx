'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bold, Check, ChevronDown, CircleCheck, Eye, Gift, LockKeyhole, MessageCircle, PencilLine,
  RotateCcw, Save, Send, SlidersHorizontal, UserRoundPlus, Users, UsersRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import {
  type Audience, type CampaignData, type Channel, type Draft, type Drafts, type Offer, type Template,
  CAMPAIGN_ID, NAME_TOKEN, audiences, blankDrafts, canPreview, draftError, initialDrafts, matchesAudience, offers, whatsappDraft,
} from '@/lib/campaign';
import { cn } from '@/lib/utils';
import { CampaignPreview } from './campaign-preview';
import { CampaignRecipients } from './campaign-recipients';

export type DeliveryRequest = {
  action: 'sendEmails' | 'confirmWhatsappSent';
  recipientIds: string[];
  offer: Offer;
  draft: Draft;
  confirm: true;
};

type Props = {
  data: CampaignData;
  editorId: string;
  onDeliver?: (request: DeliveryRequest) => Promise<void>;
};

const panel = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';
const defaults = { newYear: initialDrafts, custom: blankDrafts };

export function CampaignComposer({ data, editorId, onDeliver }: Props) {
  const { toast } = useToast();
  const storageKey = `tca:${editorId}:${CAMPAIGN_ID}:drafts`;
  const [drafts, setDrafts] = useState<Record<Template, Drafts>>(defaults);
  const [template, setTemplate] = useState<Template>('newYear');
  const custom = template === 'custom';
  const offerLabel = (key: Offer) => custom ? (key === 'general' ? 'Genel grup' : 'Kardeş grubu')
    : (key === 'general' ? 'Genel kampanya' : 'Kardeş indirimi');
  const [offer, setOffer] = useState<Offer>('general');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [audience, setAudience] = useState<Audience>('all');
  const [excluded, setExcluded] = useState(new Set<string>());
  const [previewId, setPreviewId] = useState('');
  const [dialog, setDialog] = useState<'people' | 'review' | 'reset' | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState('');
  const editor = useRef<HTMLTextAreaElement>(null);
  const draft = drafts[template][offer];
  const locked = !data.enabled || !onDeliver || custom;
  const error = draftError(draft, channel, offer);

  useEffect(() => {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (value) {
        const valid = (row: Record<string, Draft>) => Object.keys(offers).every(key =>
          typeof row?.[key]?.subject === 'string' && typeof row?.[key]?.body === 'string');
        setDrafts({
          newYear: valid(value.newYear) ? value.newYear : valid(value) ? value : initialDrafts,
          custom: valid(value.custom) ? value.custom : blankDrafts,
        });
        if (value.template === 'custom') setTemplate('custom');
        if (value.offer === 'siblings') setOffer('siblings');
        if (value.channel === 'email') setChannel('email');
      }
    } catch { /* The editor also works without browser storage. */ }
  }, [storageKey]);

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...drafts, template, offer, channel }));
      toast({ title: 'Taslaklar bu tarayıcıya kaydedildi', description: 'Metinler ve e-posta konuları saklandı. Veli listesi kaydedilmedi.' });
    } catch {
      toast({ title: 'Taslak kaydedilemedi', variant: 'destructive' });
    }
  }

  const matching = data.recipients.filter(p => matchesAudience(p, audience));
  const rows = matching.filter(p => p.offer === offer);
  const available = rows.filter(p => canPreview(p.contact[channel]));
  const selection = available.filter(p => !excluded.has(p.id));
  const current = selection.find(p => p.id === previewId) || selection[0];
  const allowed = selection.filter(p => p.contact[channel] === 'allowed');
  const whatsappUrl = !locked && channel === 'whatsapp' && current && !error ? whatsappDraft(current, draft.body) : null;

  function edit(value: Partial<Draft>) {
    setDrafts(previous => ({ ...previous, [template]: {
      ...previous[template], [offer]: { ...previous[template][offer], ...value },
    } }));
    setOpened('');
  }

  function insertText(kind: 'name' | 'bold') {
    const node = editor.current;
    if (!node) return;
    const start = node.selectionStart;
    const selected = draft.body.slice(start, node.selectionEnd);
    const text = kind === 'name' ? NAME_TOKEN : '*' + (selected || 'kalın yazı') + '*';
    const next = draft.body.slice(0, start) + text + draft.body.slice(node.selectionEnd);
    if (next.length > 2000) return;
    edit({ body: next });
    node.focus();
    const end = start + text.length;
    requestAnimationFrame(() => node.setSelectionRange(kind === 'bold' ? start + 1 : end, kind === 'bold' ? end - 1 : end));
  }

  async function deliver() {
    if (!onDeliver || locked || busy || error) return;
    const isEmail = channel === 'email';
    if (!isEmail && (!whatsappUrl || opened !== current?.id)) return;
    const ids = isEmail ? allowed.map(p => p.id) : [current.id];
    if (!ids.length) return;
    setBusy(true);
    try {
      await onDeliver({ action: isEmail ? 'sendEmails' : 'confirmWhatsappSent', recipientIds: ids, draft, offer, confirm: true });
      toast({ title: isEmail ? `${ids.length} e-posta gönderime alındı` : 'WhatsApp gönderimi kaydedildi' });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'İşlem tamamlanamadı.', variant: 'destructive' });
    } finally {
      setBusy(false);
      setOpened('');
      setDialog(null);
    }
  }

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 pb-8 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-2">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Kampanya Gönder</h1>
          <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-600 sm:text-sm">
            {custom ? 'Kendi metninizi yazın ve veliye göre önizleyin.' : <><Gift className="size-4 text-teal-600" /> Yeni yıl kampanyası <span className="text-slate-400">·</span> 31 Aralık 2026</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {locked && <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
            <LockKeyhole className="size-3.5" /> Gönderim kapalı
          </span>}
          <Button onClick={save} variant="outline" className="rounded-xl bg-white px-3 text-xs font-semibold shadow-sm"><Save /> Taslağı kaydet</Button>
        </div>
      </div>

      <div className="grid min-w-0 items-start gap-5 min-[840px]:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] xl:gap-6">
        <div className="min-w-0 space-y-5">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1" role="group" aria-label="Mesaj şablonu">
            {(['newYear', 'custom'] as const).map(key => (
              <button type="button" key={key} aria-pressed={template === key}
                onClick={() => { setTemplate(key); setOpened(''); }}
                className={cn('inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-1 text-[13px] font-semibold transition-colors',
                  template === key ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
                {key === 'newYear' ? <><Gift className="size-4" /> Yeni yıl</> : <><PencilLine className="size-4" /> Kendi mesajım</>}
              </button>
            ))}
          </div>
          <section className={panel}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 font-bold tracking-tight"><Users className="size-5 text-teal-600" /> Hedef kitle</h2>
              <span className="text-xs font-semibold text-teal-700">{selection.length} veli seçili</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Kampanya türü">
              {(['general', 'siblings'] as const).map(key => {
                const active = offer === key;
                const siblings = key === 'siblings';
                const count = matching.filter(p => p.offer === key).length;
                return (
                  <button type="button" key={key} aria-pressed={active} onClick={() => setOffer(key)}
                    className={cn('relative rounded-xl border p-3 text-left transition-colors sm:p-4',
                      active ? 'border-teal-600 bg-teal-50/60 ring-1 ring-teal-600' : 'border-slate-200 hover:bg-slate-50')}>
                    <span className="flex items-center justify-between gap-1">
                      <span className={cn('rounded-lg px-2 py-1 text-[11px] font-bold', siblings ? 'bg-violet-100 text-violet-800' : 'bg-teal-100 text-teal-800')}>
                        {custom ? (siblings ? <UsersRound className="size-4" /> : <Users className="size-4" />) : siblings ? '%40 indirim' : '%30 indirim'}
                      </span>
                      {active ? <CircleCheck className="size-5 fill-teal-600 text-white" /> : <span className="size-4 rounded-full border border-slate-300" />}
                    </span>
                    <span className="mt-2 block text-[13px] font-bold sm:text-sm">{offerLabel(key)}</span>
                    <span className="mt-1 block text-xs text-slate-500">{count} veli</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <div className="relative min-w-[170px] flex-1">
                <SlidersHorizontal className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
                <select value={audience} onChange={e => setAudience(e.target.value as Audience)} aria-label="Veli grubu"
                  className="h-10 w-full appearance-none truncate rounded-xl border bg-white pl-9 pr-8 text-[13px] font-medium outline-primary">
                  {Object.entries(audiences).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-3 size-4 text-slate-500" />
              </div>
              <Button variant="outline" onClick={() => setDialog('people')} className="rounded-xl text-[13px] font-semibold">
                <UsersRound /> Velileri seç
              </Button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              {offer === 'siblings' ? 'En az iki çocuğu veya kardeş etiketi olan veliler bu grupta listelenir.'
                : 'En az iki çocuğu veya kardeş etiketi olan veliler kardeş grubunda listelenir.'}
            </p>
            {rows.length !== available.length && (
              <button type="button" className="mt-1 text-left text-xs font-medium text-teal-700 underline underline-offset-2" onClick={() => setDialog('people')}>
                {rows.length - available.length} veli bu kanalda seçim dışında
              </button>
            )}
          </section>

          <section className={panel}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-bold tracking-tight"><PencilLine className="size-5 text-teal-600" /> Mesaj içeriği</h2>
              <button type="button" onClick={() => setDialog('reset')} className="flex min-h-8 items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-teal-700">
                <RotateCcw className="size-3.5" /> {custom ? 'Metni temizle' : 'Şablona dön'}
              </button>
            </div>
            {channel === 'email' && (
              <label className="mb-3 block text-xs font-medium text-slate-600">
                E-posta konusu
                <Input value={draft.subject} placeholder="E-posta konusunu yazın…" onChange={e => edit({ subject: e.target.value })} maxLength={140} className="mt-1.5 rounded-xl text-sm" />
              </label>
            )}
            <div className="overflow-hidden rounded-xl border border-slate-200 focus-within:ring-2 focus-within:ring-teal-500/60">
              <Textarea ref={editor} value={draft.body} onChange={e => edit({ body: e.target.value })} aria-label="Kampanya mesajı"
                placeholder="Mesajınızı buraya yazın. İstediğiniz yere veli adını ekleyebilir veya seçtiğiniz metni kalın yapabilirsiniz." maxLength={2000}
                className="min-h-[236px] rounded-none border-none px-3.5 py-3 text-[14px] leading-relaxed shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 sm:min-h-[316px]" />
              <div className="flex flex-wrap items-center gap-2 border-t bg-slate-50 px-3 py-2">
                <button type="button" onClick={() => insertText('name')} className="flex min-h-8 items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-2.5 text-xs font-semibold text-teal-700 hover:bg-teal-50">
                  <UserRoundPlus className="size-4" /> Veli adı ekle
                </button>
                <button type="button" onClick={() => insertText('bold')} title="Kalın yazı" aria-label="Kalın yazı"
                  className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"><Bold className="size-4" /></button>
                <span className="ml-auto text-xs tabular-nums text-slate-500">{draft.body.length} / 2000</span>
              </div>
            </div>
            {error && draft.body && <p role="alert" className="mt-3 text-xs font-medium text-red-700">{error}</p>}
            <a href="#mesaj-onizleme" className="mt-3 flex min-h-10 items-center justify-center gap-2 rounded-xl bg-teal-50 text-sm font-semibold text-teal-800 min-[840px]:hidden">
              <Eye className="size-4" /> Önizlemeye git
            </a>
          </section>
        </div>

        <div id="mesaj-onizleme" className="min-w-0 scroll-mt-24 space-y-3">
          <CampaignPreview key={template + offer} draft={draft} channel={channel} onChannel={setChannel} people={selection} current={current} onPerson={setPreviewId} />
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm">
            <div className="text-xs text-slate-500">
              <p className="mb-1 text-sm font-bold text-slate-900">{allowed.length} izinli · {selection.length - allowed.length} izin kaydı yok</p>
              {locked ? 'Önizlemede kimseye mesaj gitmez.' : 'Yalnızca izinli velilere gönderilir.'}
            </div>
            <Button className="flex-1 rounded-xl bg-teal-700 font-semibold hover:bg-teal-800 sm:flex-none" onClick={() => setDialog('review')} disabled={!!error}>
              <Eye /> Gönderimi incele
            </Button>
          </div>
        </div>
      </div>

      <details className={panel}>
        <summary className="cursor-pointer text-sm font-semibold">Yeni yıl kampanyası raporu · {data.results.email + data.results.whatsapp} gönderim</summary>
        <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-500 sm:grid-cols-4">
          {[['E-posta', data.results.email], ['WhatsApp', data.results.whatsapp], ['Kontrol bekleyen', data.results.pending],
            ['Gönderimden sonra paket alan veli', data.results.purchased]].map(([label, count]) => (
            <div key={label} className="rounded-xl bg-slate-50 p-3">
              <p className="mb-1 text-xl font-bold text-slate-900">{count}</p>{label}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">Gönderime alınan e-postalar ve ekip tarafından gönderildiği doğrulanan WhatsApp mesajları sayılır. Önizlemeler rapora girmez.</p>
      </details>

      <Dialog open={dialog !== null} onOpenChange={open => { if (!open && !busy) setDialog(null); }}>
        {dialog === 'people' && <CampaignRecipients rows={rows} channel={channel} excluded={excluded} onChange={setExcluded}
          onPreview={setPreviewId} onClose={() => setDialog(null)} />}
        {dialog === 'reset' && (
          <DialogContent className="w-[calc(100%-1rem)] rounded-2xl">
            <DialogHeader>
              <DialogTitle>{custom ? 'Metin temizlensin mi?' : 'İlk metne dönülsün mü?'}</DialogTitle>
              <DialogDescription>Bu gruptaki mesaj ve e-posta konusuna yaptığınız düzenlemeler geri alınır.</DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDialog(null)}>Vazgeç</Button>
              <Button onClick={() => { edit(defaults[template][offer]); setDialog(null); }}>{custom ? 'Temizle' : 'Şablona dön'}</Button>
            </div>
          </DialogContent>
        )}
        {dialog === 'review' && (
          <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-2xl">
            <DialogHeader className="text-left">
              <DialogTitle>Gönderim özeti</DialogTitle>
              <DialogDescription>{offerLabel(offer)} · {channel === 'email' ? 'E-posta' : 'WhatsApp'} · {audiences[audience]}</DialogDescription>
            </DialogHeader>
            <dl className="space-y-2.5 rounded-xl bg-slate-50 p-4 text-sm">
              {[['Filtreye uyan veliler', rows.length],
                ['Eksik veya hatalı iletişim bilgisi', rows.filter(p => p.contact[channel] === 'missing').length],
                ['Tekrarlanan iletişim bilgisi', rows.filter(p => p.contact[channel] === 'duplicate').length],
                ['İzin vermeyenler', rows.filter(p => p.contact[channel] === 'blocked').length],
                ['Gönderilen veya kontrol bekleyen', rows.filter(p => ['sent', 'pending'].includes(p.contact[channel])).length],
                ['Seçimden çıkarılanlar', available.length - selection.length], ['İzin kaydı olmayanlar', selection.length - allowed.length],
                ['Gönderime uygun', allowed.length]].map(([label, count]) => (
                <div key={label} className="flex justify-between gap-3 last:border-t last:pt-3 last:font-bold"><dt>{label}</dt><dd>{count}</dd></div>
              ))}
            </dl>
            {allowed.length > 0 && (
              <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-slate-600">
                {allowed.map(person => <li className="break-words" key={person.id}>{person.name} · {channel === 'email' ? person.email : '+' + person.phone}</li>)}
              </ul>
            )}
            {locked ? (
              <>
                <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><LockKeyhole className="mt-0.5 size-4 shrink-0" />
                  Gönderim kapalı. Bu önizleme e-posta, WhatsApp mesajı veya panel bildirimi göndermez.</p>
                <Button variant="outline" onClick={() => setDialog(null)}>Düzenlemeye dön</Button>
              </>
            ) : channel === 'email' ? (
              <Button disabled={busy || !allowed.length} onClick={deliver}><Send /> {allowed.length} veliye e-posta gönder</Button>
            ) : whatsappUrl ? (
              <>
                <p className="text-sm">WhatsApp’ta yalnızca {current.name} için taslak açılır. Mesajı kendiniz gönderdikten sonra aşağıdan doğrulayın.</p>
                <Button asChild><a href={whatsappUrl} rel="noreferrer" target="_blank" onClick={() => setOpened(current.id)}><MessageCircle /> WhatsApp’ta aç</a></Button>
                <Button variant="outline" disabled={busy || opened !== current.id} onClick={deliver}><Check /> Gönderdim</Button>
              </>
            ) : <p className="text-sm">Önizlemeden WhatsApp izni olan bir veli seçin.</p>}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
