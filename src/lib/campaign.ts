export const CAMPAIGN_ID = 'yeni-yil-2027';
export const NAME_TOKEN = '{{veli_adi}}';
export type Offer = 'general' | 'siblings';
export type Channel = 'whatsapp' | 'email';
export type Draft = { subject: string; body: string };
export type Drafts = Record<Offer, Draft>;
export type Template = 'newYear' | 'custom';

export const offers = { general: 'Genel', siblings: 'Kardeş' };
export const audiences = {
  all: 'Tüm veliler',
  purchased: 'Paket alanlar',
  completedTrial: 'Deneme yapanlar',
  trial: 'Deneme yapıp paket almayanlar',
  noPurchase: 'Paket alımı olmayanlar',
  noChild: 'Çocuk eklemeyenler',
};
export type Audience = keyof typeof audiences;

export function isCampaignAdmin(account?: { role?: string; permissions?: unknown }) {
  return account?.role === 'admin';
}

export const initialDrafts: Drafts = {
  general: {
    subject: '🎁 31 Aralık son gün! %30 indirim ve 12 derse kadar hediye',
    body: `Merhaba {{veli_adi}} 👋

🎄 *Yeni yıl kampanyamızda son gün 31 Aralık!*

Çocuğunuz yeni yılda Türkçeyi daha çok konuşsun, oyunlarla pekiştirsin. ❤️

✨ *%30 indirim + yarısı kadar ders hediye*

🎁 12 ders + 6 hediye = *18 ders*
🎁 24 ders + 12 hediye = *36 ders*

🎮 Üstelik 3 aylık oyun platformu üyeliği de bizden hediye!

Sepette *2027* kodunu kullanmayı unutmayın.
👉 https://turkcocukakademisi.com/kurslar

Sorularınız için bu mesaja yanıt verebilirsiniz. Ailenizle birlikte mutlu yıllar! ✨

*Türk Çocuk Akademisi* 🇹🇷`,
  },
  siblings: {
    subject: '🎁 Kardeşlere özel %40 indirim ve 12 derse kadar hediye',
    body: `Merhaba {{veli_adi}} 👋

🎄 *Ailenize özel bir yeni yıl hediyemiz var!*

Kardeş öğrencilerimize özel indirimimizi *%30’dan %40’a çıkardık!* ❤️

🎁 12 ders + 6 hediye = *18 ders*
🎁 24 ders + 12 hediye = *36 ders*

🎮 Ayrıca 3 aylık oyun platformu üyeliği de bizden hediye!

⏳ *Son gün 31 Aralık!*

Size özel indirim kodunuzu almak için bu mesaja *KARDEŞ* yazabilirsiniz. 💬

Sevdiklerinizle birlikte mutlu yıllar! ✨

*Türk Çocuk Akademisi* 🇹🇷`,
  },
};

export const blankDrafts: Drafts = {
  general: { subject: '', body: '' },
  siblings: { subject: '', body: '' },
};

export function personalize(text: string, firstName: string) {
  const name = firstName.trim().replace(/[\r\n*]+/g, ' ').trim() || 'Değerli Velimiz';
  return text.replaceAll(NAME_TOKEN, () => name);
}

export function formattedParts(text: string) {
  return text.split(/(\*[^*\n]+\*|https:\/\/[^\s*]+)/g).filter(Boolean).map(part => {
    if (part.startsWith('*')) return { kind: 'bold', text: part.slice(1, -1) } as const;
    if (part.startsWith('https://')) return { kind: 'link', text: part } as const;
    return { kind: 'text', text: part } as const;
  });
}

export function draftError(draft: Draft, channel: Channel, offer: Offer) {
  if (!draft.body.trim() || draft.body.length > 2000) return 'Mesaj 1–2000 karakter olmalı.';
  if (channel === 'email' && (!draft.subject.trim() || draft.subject.length > 140 || /[\r\n]/.test(draft.subject))) {
    return 'E-posta konusunu kontrol edin.';
  }
  const content = draft.body + (channel === 'email' ? draft.subject : '');
  if (/{{|}}/.test(content.replaceAll(NAME_TOKEN, ''))) return 'İsim alanı için “Veli adı” düğmesini kullanın.';
  if (offer === 'general' && /2027[OÖ]ZEL/i.test(content)) return 'Kardeş indirim kodu genel gruba eklenemez.';
  return '';
}

export const contactLabels = {
  allowed: 'İzinli',
  unknown: 'İzin kaydı yok',
  blocked: 'İzin vermedi',
  duplicate: 'Tekrarlanan iletişim bilgisi',
  missing: 'İletişim bilgisi eksik veya hatalı',
  sent: 'Daha önce gönderildi',
  pending: 'Gönderim kontrol bekliyor',
};
export type ContactState = keyof typeof contactLabels;
export type Recipient = {
  id: string;
  firstName: string;
  name: string;
  email: string;
  phone: string;
  children: number;
  offer: Offer;
  hasPurchase: boolean;
  hasTrial: boolean;
  contact: Record<Channel, ContactState>;
};

export type CampaignData = {
  recipients: Recipient[];
  enabled: boolean;
  results: { email: number; whatsapp: number; purchased: number; pending: number };
};

export function matchesAudience(person: Recipient, audience: Audience) {
  switch (audience) {
    case 'purchased': return person.hasPurchase;
    case 'completedTrial': return person.hasTrial;
    case 'noPurchase': return !person.hasPurchase;
    case 'trial': return person.hasTrial && !person.hasPurchase;
    case 'noChild': return person.children === 0;
    case 'all': return true;
  }
}

// An unrecorded preference is useful for drafting, but never authorizes delivery.
export function canPreview(state: ContactState) {
  return state === 'allowed' || state === 'unknown';
}

export function whatsappDraft(person: Recipient, body: string) {
  if (person.contact.whatsapp !== 'allowed' || !person.phone) return null;
  return `https://wa.me/${person.phone}?text=${encodeURIComponent(personalize(body, person.firstName))}`;
}
