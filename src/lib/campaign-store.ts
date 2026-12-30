import type { Firestore } from 'firebase-admin/firestore';
import { CAMPAIGN_ID, type CampaignData } from './campaign';
import { buildCampaignAudience } from './campaign-audience';

export function deliveryEnabled() {
  // The local editor and all deployments default to preview. A browser cannot unlock delivery.
  return process.env.NODE_ENV === 'production' && process.env.TCA_CAMPAIGN_SEND === CAMPAIGN_ID &&
    Date.now() < Date.parse('2027-01-01T00:00:00Z');
}

export async function readCampaign(db: Firestore): Promise<CampaignData> {
  const [parents, children, trials, sales, suppressions, deliveries] = await Promise.all([
    db.collection('users').where('role', '==', 'parent')
      .select('firstName', 'lastName', 'email', 'phoneNumber', 'tags', 'hiddenTags',
        'emailPreferences.marketingEmails', 'whatsappConsent').get(),
    db.collectionGroup('children').select().get(),
    db.collection('lesson-slots').where('packageCode', '==', 'FREE_TRIAL')
      .select('childId', 'teacherId', 'bookedBy', 'bookingId', 'bookedAt', 'status', 'startTime', 'endTime').get(),
    db.collection('transactions').where('status', '==', 'completed')
      .select('userId', 'type', 'amountGbp', 'fulfilledAt', 'createdAt').get(),
    db.collection('email-suppressions').select().get(),
    db.collection('campaigns').doc(CAMPAIGN_ID).collection('deliveries')
      .select('channel', 'contactKey', 'sentAt').get(),
  ]);

  const data = buildCampaignAudience({
    parents: parents.docs.map(p => ({ ...p.data(), id: p.id })),
    childOwners: children.docs.flatMap(c => c.ref.parent.parent?.parent.id === 'users' ? [c.ref.parent.parent.id] : []),
    trialSlots: trials.docs.map(s => ({ ...s.data(), id: s.id, bookedBy: s.get('bookedBy'), packageCode: 'FREE_TRIAL' })),
    sales: sales.docs.map(s => ({
      userId: s.get('userId'), type: s.get('type'), amountGbp: Number(s.get('amountGbp')), status: 'completed',
      at: (s.get('fulfilledAt') || s.get('createdAt'))?.toMillis?.() || 0,
    })),
    suppressions: new Set(suppressions.docs.map(s => s.id)),
    deliveries: deliveries.docs.map(d => ({
      id: d.id, channel: d.get('channel'), contactKey: d.get('contactKey'), sentAt: d.get('sentAt')?.toMillis?.() || 0,
    })),
  });
  return { ...data, enabled: deliveryEnabled() };
}
