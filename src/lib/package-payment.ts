import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type Stripe from 'stripe';
import { courseNames, parseLessonPackage } from './lesson-balance';
import { packageEvents } from './package-checkout';
import { minorUnits, packageItems } from './package-pricing';

type PaymentSession = Pick<Stripe.Checkout.Session,
  'id' | 'metadata' | 'mode' | 'currency' | 'amount_total' | 'payment_status' | 'client_reference_id'
> & Partial<Pick<Stripe.Checkout.Session, 'customer_email' | 'customer_details'>>;

// Keep unconfirmed payments out of the existing sales reports. Only a paid
// session changes the order from pending to completed.
export async function applyPackagePayment(db: Firestore, session: PaymentSession, event: string) {
  const id = session.metadata?.transactionId;
  if (!id || id.includes('/') || session.mode !== 'payment' || !packageEvents.some(type => type === event)) {
    throw Error('Invalid lesson order');
  }
  const ref = db.collection('transactions').doc(id);
  return db.runTransaction(async tx => {
    const data = (await tx.get(ref)).data();
    if (!data) throw Error('Lesson order not found');
    if (data.status === 'completed') return { state: 'duplicate' } as const;
    if (data.status !== 'pending' || data.type !== 'package' ||
        (data.stripeSessionId && data.stripeSessionId !== session.id) ||
        (session.client_reference_id && session.client_reference_id !== data.userId)) {
      throw Error('Checkout does not match order');
    }

    const { currency, total, packages } = packageItems(data);
    if (session.currency !== currency || session.amount_total !== total) {
      throw Error('Unexpected checkout currency or amount');
    }
    const payment = { stripeSessionId: session.id, paymentUpdatedAt: FieldValue.serverTimestamp() };
    if (event === 'checkout.session.async_payment_failed' || session.payment_status !== 'paid') {
      if (event === 'checkout.session.async_payment_succeeded') throw Error('Unconfirmed payment');
      const state = event === 'checkout.session.async_payment_failed' || data.stripePaymentStatus === 'failed'
        ? 'failed' : 'processing';
      if (data.stripePaymentStatus !== state) tx.update(ref, { ...payment, stripePaymentStatus: state });
      return { state } as const;
    }

    const userId: string = data.userId;
    const userName: string = data.userName || 'Değerli Velimiz';
    const newPackages: string[] = data.newPackages;
    const totalLessonsToAdd: number = data.totalLessonsToAdd;
    const parent = db.collection('users').doc(userId);
    const [family, children] = await Promise.all([tx.get(parent), tx.get(parent.collection('children').limit(2))]);
    if (!family.exists) throw Error('Parent not found');
    const child = children.size === 1 ? children.docs[0] : undefined;
    const current = child && parseLessonPackage(child.get('assignedPackage'));
    const active = child && child.get('remainingLessons') > 0 ? current?.course : undefined;
    const target = active || packages.find(p => p.course !== 'GRUP')?.course;
    const pool: string[] = [];
    let childCount = 0;
    let poolCount = 0;
    for (const pkg of packages) {
      if (child && pkg.course === target && pkg.course !== 'GRUP') {
        childCount += pkg.count;
      } else {
        pool.push(pkg.code);
        if (pkg.course !== 'GRUP') poolCount += pkg.count;
      }
    }
    if (child && target && childCount) {
      tx.update(child.ref, {
        remainingLessons: FieldValue.increment(childCount),
        assignedPackage: packages.find(p => p.course === target)!.code,
        assignedPackageName: courseNames[target],
        finishedPackage: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    const purchaseLog = {
      status: 'Paket Alındı', color: 'bg-emerald-50 text-emerald-600 border-emerald-200',
      icon: 'ShoppingBag', note: `[Sistem] ${totalLessonsToAdd} Derslik Paket Satın Alındı (${newPackages.join(', ')})`,
      createdAt: FieldValue.serverTimestamp(), adminId: 'system_stripe', adminEmail: 'stripe@webhook.com',
    };
    tx.update(parent, {
      ...(pool.length && {
        enrolledPackages: [...(family.get('enrolledPackages') || []), ...pool],
        remainingLessons: FieldValue.increment(poolCount),
      }),
      lastCallStatus: purchaseLog,
    });
    tx.set(parent.collection('call-logs').doc(), purchaseLog);
    const customerEmail = session.customer_details?.email || session.customer_email || '';
    const value = total / minorUnits(1, currency);
    const amountFormatted = new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(value);
    tx.set(db.collection('activity-log').doc(), {
      icon: '💰', event: 'Yeni Paket Satışı',
      details: { 'Veli': userName, 'Paket': newPackages.join(', '), 'Tutar': amountFormatted, 'E-posta': customerEmail },
      createdAt: FieldValue.serverTimestamp(),
    });
    if (data.referrerId) {
      tx.update(db.collection('users').doc(data.referrerId), { academyPoints: FieldValue.increment(500) });
    }
    tx.update(ref, {
      ...payment, stripePaymentStatus: 'paid', status: 'completed', fulfilledAt: FieldValue.serverTimestamp(),
    });
    return {
      state: 'granted', userName, newPackages, totalLessonsToAdd, customerEmail, amountFormatted,
      currency: currency.toUpperCase(), value,
    } as const;
  });
}
