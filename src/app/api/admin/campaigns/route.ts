import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { auth, db } from '@/lib/firebase-admin';
import { createUnsubscribeToken } from '@/lib/email-unsubscribe';
import { getBaseTemplate } from '@/lib/email-templates';
import { FROM_EMAIL, resend } from '@/lib/resend';
import {
  CAMPAIGN_ID, draftError, formattedParts, isCampaignAdmin, personalize, type Draft, type Recipient,
} from '@/lib/campaign';
import { contactKey } from '@/lib/campaign-audience';
import { deliveryEnabled, readCampaign } from '@/lib/campaign-store';

const reply = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

async function authorize(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  const actor = token && await auth.verifyIdToken(token, true).catch(() => null);
  if (!actor) return reply({ error: 'Yönetici oturumunuzu yenileyin.' }, 401);
  const admin = (await db.collection('users').doc(actor.uid).get()).data();
  if (!isCampaignAdmin(admin)) {
    return reply({ error: 'Yönetici yetkisi gerekiyor.' }, 403);
  }
  return actor.uid;
}

export async function GET(req: Request) {
  try {
    const actor = await authorize(req);
    if (typeof actor !== 'string') return actor;
    return reply(await readCampaign(db));
  } catch {
    return reply({ error: 'Veli listesi alınamadı. Lütfen tekrar deneyin.' }, 503);
  }
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');

function emailMessage(person: Recipient, draft: Draft) {
  const parts = formattedParts(personalize(draft.body, person.firstName));
  const html = parts.map(part => {
    const value = escape(part.text);
    if (part.kind === 'bold') return `<strong>${value}</strong>`;
    if (part.kind === 'link') return `<a href="${value}">${value}</a>`;
    return value.replaceAll('\n', '<br>');
  }).join('');
  const token = createUnsubscribeToken(person.id);
  const url = `https://turkcocukakademisi.com/api/email/unsubscribe?userId=${encodeURIComponent(person.id)}&token=${encodeURIComponent(token)}`;
  const unsubscribe = 'Kampanya e-postalarından çık';
  return {
    from: `Türk Çocuk Akademisi <${FROM_EMAIL}>`, replyTo: FROM_EMAIL, to: [person.email],
    subject: personalize(draft.subject, person.firstName),
    html: getBaseTemplate(`<div style="line-height:1.55">${html}</div><p style="font-size:12px"><a href="${escape(url)}">${unsubscribe}</a></p>`),
    text: `${parts.map(p => p.text).join('')}\n\n${unsubscribe}: ${url}`,
    headers: { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

const requestSchema = z.object({
  action: z.enum(['sendEmails', 'confirmWhatsappSent']),
  recipientIds: z.array(z.string().min(1).max(128)).min(1).max(500),
  offer: z.enum(['general', 'siblings']),
  draft: z.object({ subject: z.string().max(140), body: z.string().max(2000) }),
  confirm: z.literal(true),
}).strict();

export async function POST(req: Request) {
  if (!deliveryEnabled()) return reply({ error: 'Gönderim kapalı. Yalnızca önizleme yapılabilir.' }, 403);
  try {
    const actor = await authorize(req);
    if (typeof actor !== 'string') return actor;
    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'Geçersiz kampanya isteği.' }, 400);
    const { recipientIds, draft, offer, action } = parsed.data;
    const channel = action === 'sendEmails' ? 'email' : 'whatsapp';
    const error = draftError(draft, channel, offer);
    if (error || (channel === 'whatsapp' && recipientIds.length !== 1)) {
      return reply({ error: error || 'WhatsApp için tek bir veli seçin.' }, 400);
    }
    const ids = new Set(recipientIds);
    const { recipients } = await readCampaign(db);
    const targets = recipients.filter(p => ids.has(p.id) && p.offer === offer && p.contact[channel] === 'allowed');
    if (targets.length !== recipientIds.length) {
      return reply({ error: 'Alıcılar veya izinleri değişti. Listeyi yenileyin.' }, 409);
    }

    const campaign = db.collection('campaigns').doc(CAMPAIGN_ID);
    const deliveries = campaign.collection('deliveries');
    for (let i = 0; i < targets.length; i += 100) {
      if (!deliveryEnabled()) return reply({ error: 'Kampanya sona erdi.' }, 403);
      const group = targets.slice(i, i + 100);
      const messages = channel === 'email' ? group.map(p => emailMessage(p, draft)) : [];
      // Atomically reserve the parent and destination before contacting the provider.
      // An uncertain response stays pending for manual review instead of risking a resend.
      const claim = db.batch();
      for (const p of group) {
        const key = contactKey(p, channel);
        claim.create(campaign.collection('contacts').doc(key), { parentId: p.id });
        claim.create(deliveries.doc(p.id), {
          channel, offer, contactKey: key, actor, createdAt: FieldValue.serverTimestamp(),
          sentAt: channel === 'whatsapp' ? FieldValue.serverTimestamp() : null,
        });
      }
      await claim.commit();
      if (channel === 'whatsapp') continue; // Staff confirm a manual message. Never send via WhatsApp here.
      const result = await resend.batch.send(messages);
      if (result.error || result.data?.data.length !== group.length) {
        return reply({ error: 'E-posta sonucu doğrulanamadı. Gönderim raporunu kontrol edin.' }, 502);
      }
      const sent = db.batch();
      group.forEach((p, index) => sent.update(deliveries.doc(p.id), {
        sentAt: FieldValue.serverTimestamp(), messageId: result.data.data[index].id,
      }));
      await sent.commit();
    }
    return reply({ count: targets.length });
  } catch {
    return reply({ error: 'İşlem tamamlanamadı. Tekrar denemeden önce raporu kontrol edin.' }, 500);
  }
}
