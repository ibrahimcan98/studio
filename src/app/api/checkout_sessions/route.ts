import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { auth, db } from '@/lib/firebase-admin';
import { matchesPackagePrice, minorUnits, packageItems } from '@/lib/package-pricing';
import {
  bankTransferOptions, createPackageSession, delayedPaymentsReady, packageCustomer,
} from '@/lib/package-checkout';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { transactionId } = body;

    if (!process.env.STRIPE_SECRET_KEY) {
        throw new Error("STRIPE_SECRET_KEY is missing from environment variables.");
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const live = process.env.STRIPE_SECRET_KEY.includes('_live_');
    const params: Stripe.Checkout.SessionCreateParams = {
      mode: 'payment',
      success_url: `${req.headers.get('origin')}/ebeveyn-portali/paketlerim?success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${req.headers.get('origin')}/sepet?canceled=true`,
      metadata: {
        transactionId: transactionId || '',
        testEventCode: body.testEventCode || ''
      }
    };

    // The legacy premium checkout shares this route, but has no lesson order.
    if (!transactionId) {
      if (body.items?.length !== 1 || body.items[0].id !== 'premium-monthly') {
        return NextResponse.json({ error: 'Sipariş bulunamadı.' }, { status: 400 });
      }
      const item = body.items[0];
      const currency = (body.currency || 'gbp').toLowerCase();
      const session = await stripe.checkout.sessions.create({
        ...params, payment_method_types: ['card'], customer_email: body.customerEmail,
        line_items: [{
          price_data: {
            currency, unit_amount: minorUnits(item.price, currency),
            product_data: { name: item.name, description: item.description },
          },
          quantity: item.quantity,
        }],
      });
      return NextResponse.json({ url: session.url });
    }

    const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    const user = token && await auth.verifyIdToken(token).catch(() => null);
    if (!user || !user.email || !user.email_verified) {
      return NextResponse.json({ error: 'Lütfen tekrar giriş yapın ve e-postanızı doğrulayın.' }, { status: 401 });
    }
    if (typeof transactionId !== 'string' || transactionId.includes('/')) {
      return NextResponse.json({ error: 'Geçersiz sipariş.' }, { status: 400 });
    }
    const orderRef = db.collection('transactions').doc(transactionId);
    const order = (await orderRef.get()).data();
    if (!order || order.userId !== user.uid || order.type !== 'package' || order.status !== 'pending' || order.stripeSessionId) {
      return NextResponse.json({ error: 'Sipariş bulunamadı veya ödeme zaten başlatıldı.' }, { status: 409 });
    }
    const checkout = packageItems(order);
    const { currency, items } = checkout;
    const { couponCode, referralCode } = body;
    if ((couponCode && (typeof couponCode !== 'string' || couponCode.includes('/'))) ||
        (order.referrerId && (typeof order.referrerId !== 'string' || order.referrerId.includes('/') ||
            order.referrerId === user.uid || !referralCode))) {
      return NextResponse.json({ error: 'İndirim kodunuzu kontrol edin.' }, { status: 400 });
    }
    const [campaigns, coupon, referrer, rate] = await Promise.all([
      db.collection('coupons').where('isPublicDisplay', '==', true).where('isActive', '==', true).get(),
      couponCode ? db.collection('coupons').doc(couponCode).get() : undefined,
      order.referrerId ? db.collection('users').doc(order.referrerId).get() : undefined,
      currency === 'gbp' ? 1 : import('@/ai/flows/exchange-rate-flow')
        .then(async ({ getExchangeRates }) => (await getExchangeRates()).rates[currency.toUpperCase()]),
    ]);
    if ((coupon && !coupon.get('isActive')) || (referrer && referrer.get('referralCode') !== referralCode) ||
        !matchesPackagePrice(checkout, order.amountGbp, rate, campaigns.docs.map(d => d.data()), coupon?.data(), !!referrer)) {
      return NextResponse.json({ error: 'Fiyat, indirim veya kur değişti. Sepeti yenileyip tutarı kontrol edin.' }, { status: 409 });
    }
    const ready = await delayedPaymentsReady(stripe, live);
    let customer: string | undefined;
    if (ready && bankTransferOptions(currency)) {
      customer = await packageCustomer(stripe, db, live, user.uid, user.email).catch(() => {
        console.warn('[Checkout] Bank transfer customer unavailable, using other methods.');
        return undefined;
      });
    }
    const session = await createPackageSession(stripe, {
      ...params, client_reference_id: user.uid, line_items: items,
    }, transactionId, currency, ready, user.email, customer);

    await orderRef.update({ stripeSessionId: session.id });

    return NextResponse.json({ url: session.url });
  } catch (err: any) {
    console.error("Stripe error:", err.message);
    return NextResponse.json({ error: 'Ödeme ekranı açılamadı. Lütfen tekrar deneyin.' }, { status: 500 });
  }
}
