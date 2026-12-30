'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useUser } from '@/firebase';
import { CampaignComposer, type DeliveryRequest } from '@/components/admin/campaign-composer';
import { Button } from '@/components/ui/button';
import type { CampaignData } from '@/lib/campaign';

export default function CampaignPage() {
  const { user } = useUser();
  const [data, setData] = useState<CampaignData>();
  const [error, setError] = useState('');

  const request = useCallback(async (body?: DeliveryRequest, signal?: AbortSignal) => {
    if (!user) throw new Error('Yönetici oturumu gerekiyor.');
    const token = await user.getIdToken();
    const response = await fetch('/api/admin/campaigns', {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      cache: 'no-store', signal, body: body && JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Kampanya bilgileri alınamadı.');
    return result;
  }, [user]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError('');
    try {
      const result = await request(undefined, signal);
      if (!signal?.aborted) setData(result);
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : 'Veli listesi alınamadı.');
    }
  }, [request]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (error) return (
    <div className="mx-auto max-w-lg space-y-4 rounded-2xl border bg-white p-6 text-center">
      <h1 className="text-xl font-bold">Kampanya Gönder</h1>
      <p role="alert" className="text-sm text-slate-600">{error}</p>
      <Button onClick={() => load()} variant="outline"><RefreshCw /> Tekrar dene</Button>
    </div>
  );
  if (!data || !user) return (
    <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500" role="status">
      <Loader2 className="size-5 animate-spin text-teal-600" /> Veli listesi hazırlanıyor…
    </div>
  );

  return (
    <CampaignComposer key={user.uid} data={data} editorId={user.uid} onDeliver={data.enabled ? async body => {
      try { await request(body); } finally { await load(); }
    } : undefined} />
  );
}
