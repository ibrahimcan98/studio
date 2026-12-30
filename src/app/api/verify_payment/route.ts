import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { auth, db } from '@/lib/firebase-admin';

export async function POST(req: Request) {
  try {
    const { session_id } = await req.json();
    if (typeof session_id !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(session_id)) {
      return NextResponse.json({ error: 'Missing session_id' }, { status: 400 });
    }
    const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    const user = token && await auth.verifyIdToken(token).catch(() => null);
    if (!user) return NextResponse.json({ error: 'Giriş gerekli.' }, { status: 401 });

    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error("STRIPE_SECRET_KEY is missing from environment variables.");
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const session = await stripe.checkout.sessions.retrieve(session_id);

    // Only the signed webhook grants lessons. The return URL is read-only.
    const transactionId = session.metadata?.transactionId;
    const order = transactionId && !transactionId.includes('/')
      ? (await db.collection('transactions').doc(transactionId).get()).data()
      : undefined;
    const ownsSession = transactionId
      ? order?.userId === user.uid && (!order?.stripeSessionId || order.stripeSessionId === session.id)
      : !!user.email && session.customer_email === user.email;
    if (!ownsSession || (session.client_reference_id && session.client_reference_id !== user.uid)) {
      return NextResponse.json({ error: 'Sipariş bulunamadı.' }, { status: 404 });
    }
    const paid = session.payment_status === 'paid';
    const processing = session.status === 'complete' && order?.stripePaymentStatus !== 'failed';
    return NextResponse.json({
      success: paid, status: paid ? 'paid' : processing ? 'processing' : 'failed',
      fulfilled: paid && order?.status === 'completed',
    });
  } catch {
    return NextResponse.json({ error: 'Ödeme durumu doğrulanamadı.' }, { status: 500 });
  }
}
