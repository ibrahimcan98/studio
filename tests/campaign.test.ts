import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPAIGN_ID, NAME_TOKEN, blankDrafts, canPreview, draftError, formattedParts, initialDrafts, isCampaignAdmin, matchesAudience,
  personalize, whatsappDraft,
} from '../src/lib/campaign';
import { buildCampaignAudience, contactKey, normalizePhone } from '../src/lib/campaign-audience';
import { deliveryEnabled } from '../src/lib/campaign-store';
import { getEmailSuppressionId } from '../src/lib/email-unsubscribe';
import { TEST_ACCOUNTS } from '../src/lib/feature-flags';

const parent = {
  id: 'one', firstName: '  Ayşe ', lastName: ' Kaya ', email: '  Ayse@example.invalid ', phoneNumber: '+44 7700 900123',
  emailPreferences: { marketingEmails: true }, whatsappConsent: true,
};
const other = { id: 'two', email: 'other@example.invalid' };
const empty = {
  parents: [parent, other], trialSlots: [], childOwners: [], deliveries: [], sales: [], suppressions: new Set<string>(),
};
const current = new Date('2026-12-30T12:06:00Z');

test('local delivery is locked even if an activation flag is accidentally configured', () => {
  const saved = process.env;
  try {
    process.env = { ...saved, NODE_ENV: 'development', TCA_CAMPAIGN_SEND: CAMPAIGN_ID };
    assert.equal(deliveryEnabled(), false);
    process.env = { ...saved, NODE_ENV: 'production', TCA_CAMPAIGN_SEND: '' };
    assert.equal(deliveryEnabled(), false);
  } finally { process.env = saved; }
});

test('all admin accounts have access regardless of their menu settings, other roles do not', () => {
  assert.ok(isCampaignAdmin({ role: 'admin' }));
  assert.ok(isCampaignAdmin({ role: 'admin', permissions: [] }));
  assert.ok(isCampaignAdmin({ role: 'admin', permissions: ['dashboard'] }));
  assert.equal(isCampaignAdmin({ role: 'teacher', permissions: ['kampanya-gonder'] }), false);
  assert.equal(isCampaignAdmin({ role: 'parent' }), false);
  assert.equal(isCampaignAdmin(), false);
});

test('custom messages need no offer text or name, and support personalized subjects', () => {
  assert.deepEqual(blankDrafts.general, { subject: '', body: '' });
  assert.deepEqual(blankDrafts.siblings, { subject: '', body: '' });
  const custom = { subject: 'Sevgili {{veli_adi}}', body: 'Yeni dönem kayıtlarımız açıldı!' };
  assert.equal(draftError(custom, 'email', 'general'), '');
  assert.equal(personalize(custom.subject, 'Zeynep'), 'Sevgili Zeynep');
  assert.equal(personalize(custom.body, 'Veli'), custom.body);
});

test('both offers personalize names, protect the sibling code and support empty names', () => {
  for (const draft of Object.values(initialDrafts)) {
    assert.match(personalize(draft.body, '  Ayşe  '), /^Merhaba Ayşe 👋/);
    assert.ok(!personalize(draft.body, '').includes(NAME_TOKEN));
    assert.match(draft.body, /18 ders/);
    assert.match(draft.body, /36 ders/);
    assert.match(draft.body, /3 aylık oyun/);
  }
  assert.equal(personalize(NAME_TOKEN + ' ' + NAME_TOKEN, '$&'), '$& $&');
  assert.equal(personalize(NAME_TOKEN, ''), 'Değerli Velimiz');
  assert.ok(draftError({ subject: '2027ÖZEL', body: 'Merhaba' }, 'email', 'general'));
  assert.ok(draftError({ subject: '', body: '{{veli_ad}}' }, 'whatsapp', 'general'));
  assert.equal(draftError(initialDrafts.general, 'email', 'general'), '');
  assert.deepEqual(formattedParts('*18 ders* https://example.invalid').map(p => p.kind), ['bold', 'text', 'link']);
});

test('the owner is excluded and sibling offers do not overlap with general offers', () => {
  const { recipients } = buildCampaignAudience({ ...empty,
    parents: [parent, { ...other, tags: ['Kardeş'] }, { id: 'three', tags: ['kardeş'], hiddenTags: ['KARDEŞ'] },
      { id: 'test', email: TEST_ACCOUNTS[0].toUpperCase() }],
    childOwners: ['one', 'one', 'three'],
  });
  assert.equal(recipients.length, 3);
  assert.deepEqual(recipients.filter(p => p.offer === 'siblings').map(p => p.id).sort(), ['one', 'two']);
  assert.equal(recipients.find(p => p.id === 'one')?.name, 'Ayşe Kaya');
  assert.deepEqual(recipients.filter(p => matchesAudience(p, 'noChild')).map(p => p.id), ['two']);
});

test('only completed paid packages count and only finished, non-cancelled trials count', () => {
  const slot = { bookedBy: 'one', packageCode: 'FREE_TRIAL', status: 'booked', childId: 'c', teacherId: 't' };
  const trialSlots = [
    { ...slot, id: 'a', startTime: '2026-12-30T12:00:00Z' },
    { ...slot, id: 'b', startTime: '2026-12-30T12:05:00Z' },
    { ...slot, id: 'c', bookedBy: 'two', status: 'cancelled', startTime: '2026-12-28T12:00:00Z' },
  ];
  const sale = { userId: 'one', status: 'completed', amountGbp: 55, at: 100 };
  const data = { ...empty, trialSlots, sales: [
    { ...sale, status: 'pending' }, { ...sale, amountGbp: 0 }, { ...sale, type: 'premium' },
  ] };
  assert.ok(buildCampaignAudience(data, current).recipients.every(p => !p.hasTrial && !p.hasPurchase));
  const later = new Date('2026-12-30T12:12:00Z');
  const trial = buildCampaignAudience(data, later).recipients.find(p => p.id === 'one')!;
  assert.ok(matchesAudience(trial, 'trial') && matchesAudience(trial, 'noPurchase'));
  const paid = buildCampaignAudience({ ...data, sales: [sale] }, later).recipients.find(p => p.id === 'one')!;
  assert.ok(matchesAudience(paid, 'purchased') && !matchesAudience(paid, 'trial'));
  assert.ok(matchesAudience(paid, 'completedTrial'));
});

test('missing marketing consent permits preview only, suppressions override recorded permission', () => {
  const { recipients } = buildCampaignAudience({ ...empty, suppressions: new Set([getEmailSuppressionId(parent.email)]) });
  assert.equal(recipients.find(p => p.id === 'one')?.contact.email, 'blocked');
  const unconfirmed = recipients.find(p => p.id === 'two')!;
  assert.equal(unconfirmed.contact.email, 'unknown');
  assert.equal(unconfirmed.contact.whatsapp, 'missing');
  assert.ok(canPreview('unknown') && !canPreview('blocked'));
  assert.equal(whatsappDraft(unconfirmed, 'Hello'), null);
  const optedOut = buildCampaignAudience({ ...empty, parents: [{ ...parent, whatsappConsent: false }] }).recipients[0];
  assert.equal(whatsappDraft(optedOut, 'Hi'), null);
});

test('deduplication precedes group choice, shared opt-outs take priority, phones are normalized', () => {
  const duplicate = { ...parent, id: 'two', email: 'ayse@example.invalid', phoneNumber: '0044(7700)900-123' };
  const data = { ...empty, parents: [parent, duplicate], childOwners: ['two', 'two'] };
  const people = buildCampaignAudience(data).recipients;
  assert.deepEqual(people.find(p => p.id === 'one')?.contact, { email: 'duplicate', whatsapp: 'duplicate' });
  assert.equal(people.find(p => p.id === 'two')?.contact.whatsapp, 'allowed');
  assert.equal(normalizePhone(duplicate.phoneNumber), '447700900123');
  assert.equal(normalizePhone('ignore-+123456789'), '');
  const draft = new URL(whatsappDraft(people.find(p => p.id === 'two')!, '👋 {{veli_adi}} & %40')!);
  assert.equal(draft.searchParams.get('text'), '👋 Ayşe & %40');
  const optedOut = { ...duplicate, emailPreferences: { marketingEmails: false } };
  assert.ok(buildCampaignAudience({ ...data, parents: [parent, optedOut] }).recipients.every(p => p.contact.email === 'blocked'));
});

test('prior delivery prevents a second contact and the report counts only purchases after delivery', () => {
  const recipient = buildCampaignAudience(empty).recipients.find(p => p.id === 'one')!;
  const delivery = { id: parent.id, channel: 'email' as const, contactKey: contactKey(recipient, 'email'), sentAt: 200 };
  const sale = { userId: parent.id, status: 'completed', amountGbp: 100, at: 100 };
  const data = { ...empty, deliveries: [delivery], sales: [sale] };
  assert.equal(buildCampaignAudience(data).results.purchased, 0);
  const result = buildCampaignAudience({ ...data, sales: [sale, { ...sale, at: 201 }, { ...sale, at: 300 }] });
  assert.equal(result.results.purchased, 1);
  assert.deepEqual(result.recipients.find(p => p.id === parent.id)?.contact, { email: 'sent', whatsapp: 'sent' });
  const uncertain = buildCampaignAudience({ ...data, deliveries: [{ ...delivery, sentAt: 0 }] });
  assert.equal(uncertain.results.pending, 1);
  assert.equal(uncertain.results.email, 0);
  assert.equal(uncertain.recipients.find(p => p.id === parent.id)?.contact.email, 'pending');
});
