import { TEST_ACCOUNTS } from './feature-flags';
import { getEmailSuppressionId } from './email-unsubscribe';
import { buildCompletedTeacherSessions } from './teacher-earnings';
import type { CampaignData, Channel, ContactState, Recipient } from './campaign';

type Parent = {
  id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phoneNumber?: string;
  tags?: string[];
  hiddenTags?: string[];
  emailPreferences?: { marketingEmails?: boolean };
  whatsappConsent?: boolean;
};
type Sale = { userId: string; type?: string; amountGbp: number; status: string; at: number };
type Delivery = { id: string; channel: Channel; contactKey: string; sentAt: number };
type Data = {
  parents: Parent[];
  childOwners: string[];
  trialSlots: { id: string; bookedBy: string; packageCode: string }[];
  sales: Sale[];
  suppressions: Set<string>;
  deliveries: Delivery[];
};

const clean = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export function normalizePhone(value?: string) {
  const digits = clean(value).replace(/[\s().-]/g, '').replace(/^(\+|00)/, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
}

export function contactKey(person: Recipient, channel: Channel) {
  return channel + '-' + getEmailSuppressionId(channel === 'whatsapp' ? person.phone : person.email);
}

function preference(value: unknown): ContactState {
  return value === true ? 'allowed' : value === false ? 'blocked' : 'unknown';
}

function taggedSiblings(parent: Parent) {
  const normalize = (tag: string) => clean(tag).toLocaleLowerCase('tr').replaceAll('ş', 's');
  const hidden = Array.isArray(parent.hiddenTags) ? parent.hiddenTags.map(normalize) : [];
  return Array.isArray(parent.tags) && parent.tags.map(normalize).some(tag =>
    ['kardes', 'kardes indirimi'].includes(tag) && !hidden.includes(tag));
}

export function buildCampaignAudience(input: Data, now = new Date()): Omit<CampaignData, 'enabled'> {
  const children = new Map<string, number>();
  for (const id of input.childOwners) children.set(id, (children.get(id) || 0) + 1);

  const latestPurchase = new Map<string, number>();
  for (const sale of input.sales) {
    // Older package orders have no type. Transfers, gifts and pending checkouts are not purchases.
    if (!sale.userId || sale.status !== 'completed' || !(sale.amountGbp > 0) ||
        (sale.type && sale.type !== 'package')) continue;
    latestPurchase.set(sale.userId, Math.max(latestPurchase.get(sale.userId) || 0, sale.at || 0));
  }
  const slots = input.trialSlots.filter(slot => slot.packageCode === 'FREE_TRIAL');
  const owners = new Map(slots.map(slot => [slot.id, slot.bookedBy]));
  const trialParents = new Set(buildCompletedTeacherSessions(slots, now).map(s => owners.get(s.id)));

  const results = { email: 0, whatsapp: 0, purchased: 0, pending: 0 };
  const reached = new Map<string, ContactState>();
  for (const delivery of input.deliveries) {
    const state = delivery.sentAt ? 'sent' : 'pending';
    reached.set(delivery.id, state);
    reached.set(delivery.contactKey, state);
    if (!delivery.sentAt) results.pending++;
    else {
      results[delivery.channel]++;
      if ((latestPurchase.get(delivery.id) ?? 0) > delivery.sentAt) results.purchased++;
    }
  }

  const recipients: Recipient[] = [];
  for (const p of input.parents) {
    const email = clean(p.email).toLowerCase();
    if (TEST_ACCOUNTS.includes(email)) continue;
    const phone = normalizePhone(p.phoneNumber);
    const count = children.get(p.id) || 0;
    const firstName = clean(p.firstName);
    const emailBlocked = input.suppressions.has(getEmailSuppressionId(email));
    recipients.push({
      id: p.id, firstName, name: [firstName, clean(p.lastName)].filter(Boolean).join(' ') || 'Değerli Velimiz',
      email, phone, children: count, offer: count >= 2 || taggedSiblings(p) ? 'siblings' : 'general',
      hasPurchase: latestPurchase.has(p.id), hasTrial: trialParents.has(p.id),
      contact: {
        email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? 'missing'
          : emailBlocked ? 'blocked' : preference(p.emailPreferences?.marketingEmails),
        whatsapp: !phone ? 'missing' : preference(p.whatsappConsent),
      },
    });
  }

  // Deduplicate before filtering so switching offer or audience cannot re-introduce a contact.
  for (const channel of ['email', 'whatsapp'] as const) {
    const groups = new Map<string, Recipient[]>();
    for (const person of recipients) {
      if (person.contact[channel] === 'missing') continue;
      const key = contactKey(person, channel);
      const group = groups.get(key) || [];
      group.push(person);
      groups.set(key, group);
    }
    for (const [key, group] of groups) {
      const blocked = group.some(p => p.contact[channel] === 'blocked');
      const status = reached.get(key) || group.map(p => reached.get(p.id)).find(Boolean);
      group.sort((a, b) => Number(b.offer === 'siblings') - Number(a.offer === 'siblings') ||
        Number(b.contact[channel] === 'allowed') - Number(a.contact[channel] === 'allowed') || a.id.localeCompare(b.id));
      group.forEach((p, index) => {
        p.contact[channel] = status || (blocked ? 'blocked' : index ? 'duplicate' : p.contact[channel]);
      });
    }
  }
  return { recipients: recipients.sort((a, b) => a.name.localeCompare(b.name, 'tr')), results };
}
