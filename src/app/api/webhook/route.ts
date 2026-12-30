import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { db } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { sendUserPaymentReceipt, sendAdminEmail } from '@/lib/notify';
import { applyPackagePayment } from '@/lib/package-payment';
import { packageEvents } from '@/lib/package-checkout';
import { getAdminPurchaseTemplate } from '@/lib/email-templates';
import { sendMetaEvent } from '@/lib/meta-pixel';
import { SUBSCRIPTION_TIERS } from '@/constants/subscriptions';
import { subscriptionPeriodEnd } from '@/lib/subscription-period';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

export async function POST(req: Request) {
  const body = await req.text();
  const signature = req.headers.get('stripe-signature')!;

  let event: Stripe.Event;

  try {
    if (!webhookSecret) {
      throw new Error('STRIPE_WEBHOOK_SECRET is missing');
    }
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (err: any) {
    console.error(`[Webhook] Signature verification failed: ${err.message}`);
    return NextResponse.json({ error: `Webhook Error: ${err.message}` }, { status: 400 });
  }

  // Handle the event
  if (packageEvents.some(type => type === event.type)) {
    const session = event.data.object as Stripe.Checkout.Session;

    try {
        // 1. Check Database connection
        if (!db) {
            throw new Error('Database (db) initialization failed.');
        }

        // --- ABONELİK İŞLEMLERİ (Subscription Mode) ---
        if (session.mode === 'subscription') {
            if (event.type !== 'checkout.session.completed') return NextResponse.json({ received: true });
            const userId = session.metadata?.userId;
            const tierId = session.metadata?.tierId;
            const selectedPeriod = session.metadata?.selectedPeriod || 'monthly';
            const childCount = session.metadata?.childCount ? parseInt(session.metadata.childCount, 10) : 1;

            if (userId && tierId) {
                let current_period_end: number | null = null;
                if (session.subscription) {
                    try {
                        const sub = await stripe.subscriptions.retrieve(session.subscription as string);
                        current_period_end = subscriptionPeriodEnd(sub);
                    } catch (err: any) {
                        console.error('[Webhook] Failed to fetch subscription:', err.message);
                    }
                }

                const updatePayload: any = {
                    subscriptionTier: tierId,
                    subscriptionPeriod: selectedPeriod,
                    stripeSubscriptionId: session.subscription,
                    stripeCustomerId: session.customer,
                    subscriptionChildLimit: childCount,
                    subscriptionUpdatedAt: FieldValue.serverTimestamp()
                };

                if (current_period_end) {
                    updatePayload.subscriptionPeriodEnd = new Date(current_period_end * 1000);
                }

                await db.collection('users').doc(userId).update(updatePayload);
                console.log(`[Webhook] Subscription activated: ${userId} -> ${tierId} (${selectedPeriod}) for ${childCount} children`);
                return NextResponse.json({ received: true });
            }
        }

        if (session.mode !== 'payment') return NextResponse.json({ received: true });
        const result = await applyPackagePayment(db, session, event.type);
        if (result.state !== 'granted') return NextResponse.json({ received: true, state: result.state });

        const { userName, newPackages, totalLessonsToAdd, customerEmail, amountFormatted, currency, value } = result;
        // The committed Firestore order is authoritative even if metadata or notifications fail.
        try {
            await stripe.checkout.sessions.update(session.id, { metadata: { fulfilled: 'true' } });
        } catch {
            console.warn('[Webhook] Could not update fulfillment metadata');
        }

        try {
            await sendAdminEmail(
                '💰 Yeni Satın Alım!',
                getAdminPurchaseTemplate({
                    customerName: userName,
                    email: customerEmail,
                    packageName: newPackages.join(', '),
                    amount: value.toFixed(2),
                    currency,
                })
            );
            if (customerEmail) {
                await sendUserPaymentReceipt(customerEmail, {
                    name: userName, amount: amountFormatted, packageInfo: `${totalLessonsToAdd} Derslik Paket`,
                });
            }
        } catch (notifyErr: any) {
            console.error('[Webhook] Notification failed but DB was updated:', notifyErr.message);
        }

        try {
            await sendMetaEvent({
                eventName: 'Purchase',
                eventSourceUrl: 'https://turkcocukakademisi.com/ebeveyn-portali/paketlerim',
                userData: { email: customerEmail },
                customData: { value, currency, content_ids: newPackages, content_type: 'product' },
                eventId: session.id,
                testEventCode: session.metadata?.testEventCode || '',
            });
        } catch (capiErr: any) {
            console.error('[Webhook] Meta CAPI tracking failed:', capiErr.message);
        }
    } catch (fulfillErr: any) {
        console.error(`[Webhook] ERROR: ${fulfillErr.message}`);
        return NextResponse.json({ error: `Webhook Logic Error: ${fulfillErr.message}` }, { status: 500 });
    }
  } else if (event.type === 'invoice.paid') {
    const invoice = event.data.object as Stripe.Invoice;
    const invoiceReference = invoice as unknown as {
      subscription?: string | { id: string };
      parent?: { subscription_details?: { subscription?: string | { id: string } } };
    };
    const reference = invoiceReference.parent?.subscription_details?.subscription || invoiceReference.subscription;
    const subscriptionId = typeof reference === 'string' ? reference : reference?.id;
    const periodEnd = subscriptionId
      ? subscriptionPeriodEnd(await stripe.subscriptions.retrieve(subscriptionId))
      : null;

    if (subscriptionId && periodEnd) {
      // Önce bu aboneliğe sahip kullanıcıyı bul
      const usersRef = db.collection('users');
      const snapshot = await usersRef.where('stripeSubscriptionId', '==', subscriptionId).limit(1).get();
      
      if (!snapshot.empty) {
        const userDoc = snapshot.docs[0];
        await userDoc.ref.update({
          subscriptionPeriodEnd: new Date(periodEnd * 1000),
          lastInvoiceStatus: 'paid',
          updatedAt: FieldValue.serverTimestamp()
        });
        console.log(`[Webhook] Subscription renewed for user: ${userDoc.id}`);
      }
    }
  } else if (event.type === 'customer.subscription.updated') {
    const subscription = event.data.object as Stripe.Subscription;
    const stripeCustomerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
    let userId = subscription.metadata?.userId;

    // Eğer metadata.userId yoksa (örn. portal üzerinden yapıldıysa) stripeCustomerId'den bulalım
    if (!userId && stripeCustomerId) {
        const usersSnapshot = await db.collection('users').where('stripeCustomerId', '==', stripeCustomerId).limit(1).get();
        if (!usersSnapshot.empty) {
            userId = usersSnapshot.docs[0].id;
        }
    }

    if (userId) {
      const currentSubscription = await stripe.subscriptions.retrieve(subscription.id);
      const end = subscriptionPeriodEnd(currentSubscription);
      const updatePayload: any = {
          subscriptionUpdatedAt: FieldValue.serverTimestamp()
      };
      if (end) updatePayload.subscriptionPeriodEnd = new Date(end * 1000);

      // Fiyat (Price ID) değişmiş olabilir. Güncel Price ID'yi SUBSCRIPTION_TIERS'dan eşleştirip paket özelliklerini çekelim
      if (subscription.items?.data?.length > 0) {
          const currentPriceId = subscription.items.data[0].price.id;
          
          let foundTierId = null;
          let foundChildCount = 1;
          let foundPeriod = 'monthly';

          for (const tier of Object.values(SUBSCRIPTION_TIERS)) {
              if (tier.id === 'free' || !tier.prices) continue;
              for (const [childLimitStr, periods] of Object.entries(tier.prices)) {
                  for (const [period, priceData] of Object.entries(periods)) {
                      if ((priceData as any).stripePriceId === currentPriceId) {
                          foundTierId = tier.id;
                          foundChildCount = parseInt(childLimitStr);
                          foundPeriod = period;
                      }
                  }
              }
          }

          if (foundTierId) {
              updatePayload.subscriptionTier = foundTierId;
              updatePayload.subscriptionChildLimit = foundChildCount;
              updatePayload.subscriptionPeriod = foundPeriod;
              updatePayload.isPremium = true;
          }
      }

      if (subscription.cancel_at_period_end) {
        updatePayload.subscriptionCancelledAtPeriodEnd = true;
        updatePayload.subscriptionCancelledAt = FieldValue.serverTimestamp();
        console.log(`[Webhook] Subscription set to cancel at period end: ${userId}`);
      } else {
        updatePayload.subscriptionCancelledAtPeriodEnd = FieldValue.delete();
      }
      await db.collection('users').doc(userId).update(updatePayload);
      console.log(`[Webhook] Subscription updated successfully for: ${userId}`);
    }
  } else if (event.type === 'customer.subscription.deleted') {
    const subscription = event.data.object as Stripe.Subscription;
    const userId = subscription.metadata?.userId;

    if (userId) {
      await db.collection('users').doc(userId).update({
        subscriptionTier: 'free',
        stripeSubscriptionId: null,
        subscriptionCancelledAt: FieldValue.serverTimestamp()
      });
      console.log(`[Webhook] Subscription cancelled: ${userId}`);
    }
  }

  return NextResponse.json({ received: true });
}
