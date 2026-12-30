// firebase emulators:exec --only firestore --project demo-tca "node --import tsx --test tests/package-payments.test.ts"
import assert from 'node:assert/strict';
import test from 'node:test';
import type Stripe from 'stripe';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  bankTransferOptions, createPackageSession, handlesDelayedPayments, packageCustomer,
  packageEvents, packageMethods,
} from '../src/lib/package-checkout';
import { applyPackagePayment } from '../src/lib/package-payment';
import { matchesPackagePrice, packageItems } from '../src/lib/package-pricing';

const email = 'parent@example.test';
const [completed, succeeded, failed] = packageEvents;
const order = {
  type: 'package', status: 'pending', currency: 'GBP', newPackages: ['24K'], totalLessonsToAdd: 24,
  items: [{ name: 'Konuşma', priceFinal: 571.2, quantity: 1 }],
};

test('all three events must reach the same enabled live TCA endpoint', () => {
  const endpoint: Parameters<typeof handlesDelayedPayments>[0] = {
    url: 'https://turkcocukakademisi.com/api/webhook', livemode: true, status: 'enabled',
    enabled_events: [...packageEvents],
  };
  assert.ok(handlesDelayedPayments(endpoint));
  assert.ok(handlesDelayedPayments({ ...endpoint, enabled_events: ['*'] }));
  for (const event of packageEvents) {
    assert.ok(!handlesDelayedPayments({ ...endpoint, enabled_events: packageEvents.filter(e => e !== event) }));
  }
  assert.ok(!handlesDelayedPayments({ ...endpoint, status: 'disabled' }));
  assert.ok(!handlesDelayedPayments({ ...endpoint, livemode: false }));
  assert.ok(!handlesDelayedPayments({ ...endpoint, url: 'https://example.test/api/webhook' }));
});

test('only immediate options before setup, dynamic eligible methods after setup', () => {
  assert.deepEqual(packageMethods('gbp', false, email).payment_method_types, ['card', 'pay_by_bank']);
  for (const currency of ['usd', 'eur', 'cad']) {
    assert.deepEqual(packageMethods(currency, false, email).payment_method_types, ['card']);
  }
  for (const [currency, type] of [['gbp', 'gb_bank_transfer'], ['eur', 'eu_bank_transfer'], ['usd', 'us_bank_transfer']]) {
    const params = packageMethods(currency, true, email, 'cus_test');
    assert.equal(params.payment_method_types, undefined);
    assert.equal(params.customer, 'cus_test');
    assert.equal(params.customer_email, undefined);
    assert.equal(params.payment_method_options?.customer_balance?.bank_transfer?.type, type);
  }
  assert.equal(bankTransferOptions('cad'), undefined);
  assert.deepEqual(packageMethods('cad', true, email), { customer_email: email });
  assert.deepEqual(packageMethods('usd', true, email), { customer_email: email });
});

test('an unavailable transfer option can fall back, network timeouts cannot create a second session', async () => {
  const calls: Stripe.Checkout.SessionCreateParams[] = [];
  let type = 'StripeInvalidRequestError';
  const stripe = { checkout: { sessions: {
    async create(params: Stripe.Checkout.SessionCreateParams) {
      calls.push(params);
      if (params.customer) throw { type, param: 'payment_method_options[customer_balance]' };
      return { id: 'cs_test_mock' };
    },
  } } } as unknown as Stripe;
  const open = () => createPackageSession(stripe, { mode: 'payment' }, 'order', 'usd', true, email, 'cus_test');
  assert.equal((await open()).id, 'cs_test_mock');
  assert.deepEqual(calls[1], { mode: 'payment', customer_email: email });
  type = 'StripeConnectionError';
  await assert.rejects(open);
  assert.equal(calls.length, 3);
});

test('prices round per unit and an invalid lesson count cannot start a payment', () => {
  assert.equal(packageItems(order).total, 57120);
  const twice = {
    ...order, newPackages: ['24K', '24K'], totalLessonsToAdd: 48,
    items: [{ name: 'Konuşma', priceFinal: 12.346, quantity: 2 }],
  };
  assert.equal(packageItems(twice).total, 2470);
  assert.throws(() => packageItems({ ...order, totalLessonsToAdd: 25 }));
  assert.throws(() => packageItems({ ...order, items: [] }));
  assert.throws(() => packageItems({ ...order, newPackages: ['K-24'] }));
});

const host = process.env.FIRESTORE_EMULATOR_HOST;
test('a 24-lesson pack discounted by 30% costs £571.20 and uses the selected currency rate', () => {
  const promo = [{ applicableCourseIds: ['konusma'], applicablePackages: ['24'], discountPct: 0.30 }];
  const checkout = packageItems(order);
  assert.ok(matchesPackagePrice(checkout, 571.2, 1, promo, undefined, false));
  assert.ok(!matchesPackagePrice(checkout, 571.2, 1, [], undefined, false));
  assert.ok(!matchesPackagePrice(checkout, 571.2, 1, [{ ...promo[0], applicablePackages: [12] }], undefined, false));
  const usd = packageItems({ ...order, currency: 'USD', items: [{ ...order.items[0], priceFinal: 714 }] });
  assert.ok(matchesPackagePrice(usd, 571.2, 1.25, promo, undefined, false));
  assert.ok(!matchesPackagePrice(usd, 571.2, 1.27, promo, undefined, false));
  assert.ok(!matchesPackagePrice(checkout, 571.2, 1.25, promo, undefined, false));
});

test('multiple units keep the same fixed and referral discounts as the cart', () => {
  const checkout = packageItems({
    ...order, newPackages: ['4B', '4B'], totalLessonsToAdd: 8,
    items: [{ name: 'Başlangıç', priceFinal: 87.2, quantity: 2 }],
  });
  const coupon = { discountType: 'fixed_amount', discountAmount: 10, applicableCourseId: 'baslangic' };
  assert.ok(matchesPackagePrice(checkout, 174.4, 1, [], coupon, true));
  assert.ok(!matchesPackagePrice(checkout, 174.4, 1, [], coupon, false));
  assert.ok(!matchesPackagePrice(checkout, 174.4, 1, [], undefined, true));
});

test('package payments on isolated Firestore data', { skip: !host }, async t => {
  assert.match(host!, /^(127\.0\.0\.1|localhost):\d+$/);
  const app = initializeApp({ projectId: 'demo-tca' }, 'demo-package-payments');
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  async function fixture() {
    const parent = db.collection('users').doc();
    const child = parent.collection('children').doc();
    const referrer = db.collection('users').doc();
    const ref = db.collection('transactions').doc();
    const session = {
      id: 'cs_test_' + ref.id, metadata: { transactionId: ref.id }, mode: 'payment',
      amount_total: 57120, currency: 'gbp', payment_status: 'unpaid', client_reference_id: parent.id,
    } as const;
    await Promise.all([
      parent.set({ remainingLessons: 0, enrolledPackages: [] }),
      child.set({ remainingLessons: 4, assignedPackage: 'K4' }),
      referrer.set({ academyPoints: 100 }),
      ref.set({ ...order, userId: parent.id, referrerId: referrer.id, stripeSessionId: session.id }),
    ]);
    const paid = { ...session, payment_status: 'paid' } as const;
    return { parent, child, referrer, ref, session, paid };
  }

  await t.test('bank transfer customer is reused for this family and mode only', async () => {
    let count = 0;
    const stripe = { customers: { create: async () => ({ id: 'cus_' + ++count }) } } as unknown as Stripe;
    const uid = db.collection('users').doc().id;
    assert.equal(await packageCustomer(stripe, db, false, uid, email), 'cus_1');
    assert.equal(await packageCustomer(stripe, db, false, uid, email), 'cus_1');
    assert.equal(await packageCustomer(stripe, db, true, uid, email), 'cus_2');
    assert.equal(await packageCustomer(stripe, db, false, uid + '2', email), 'cus_3');
  });

  await t.test('unpaid checkout, failure and a late completed event never grant credits or referral rewards', async () => {
    const { parent, child, referrer, ref, session } = await fixture();
    assert.equal((await applyPackagePayment(db, session, completed)).state, 'processing');
    assert.equal((await ref.get()).get('stripePaymentStatus'), 'processing');
    assert.equal((await applyPackagePayment(db, session, failed)).state, 'failed');
    assert.equal((await applyPackagePayment(db, session, completed)).state, 'failed');
    assert.equal((await ref.get()).get('stripePaymentStatus'), 'failed');
    assert.equal((await ref.get()).get('status'), 'pending');
    assert.equal((await child.get()).get('remainingLessons'), 4);
    assert.equal((await referrer.get()).get('academyPoints'), 100);
    assert.equal((await parent.collection('call-logs').get()).size, 0);
  });

  await t.test('concurrent success events grant one package, one referral and one sale', async () => {
    const { parent, child, referrer, ref, session, paid } = await fixture();
    await applyPackagePayment(db, session, completed);
    const results = await Promise.all([applyPackagePayment(db, paid, succeeded), applyPackagePayment(db, paid, succeeded)]);
    assert.deepEqual(results.map(r => r.state).sort(), ['duplicate', 'granted']);
    assert.equal((await applyPackagePayment(db, session, failed)).state, 'duplicate');
    assert.equal((await ref.get()).get('status'), 'completed');
    assert.equal((await ref.get()).get('stripePaymentStatus'), 'paid');
    assert.equal((await child.get()).get('remainingLessons'), 28);
    assert.equal((await referrer.get()).get('academyPoints'), 600);
    assert.equal((await parent.collection('call-logs').get()).size, 1);
  });

  await t.test('early success before completed, with two children, goes to the pool once', async () => {
    const { parent, child, paid, session } = await fixture();
    await parent.collection('children').add({ remainingLessons: 0 });
    assert.equal((await applyPackagePayment(db, paid, succeeded)).state, 'granted');
    assert.equal((await applyPackagePayment(db, session, completed)).state, 'duplicate');
    assert.equal((await child.get()).get('remainingLessons'), 4);
    assert.deepEqual((await parent.get()).get('enrolledPackages'), ['24K']);
    assert.equal((await parent.get()).get('remainingLessons'), 24);
  });

  await t.test('instant card checkout separates group lessons and different courses', async () => {
    const { parent, child, ref, paid } = await fixture();
    await ref.update({
      items: [...order.items, { name: 'Grup', priceFinal: 80, quantity: 1 }, { name: 'Akademik', priceFinal: 252, quantity: 1 }],
      newPackages: ['24K', '4GRUP', 'A4'], totalLessonsToAdd: 32,
    });
    assert.equal((await applyPackagePayment(db, { ...paid, amount_total: 90320 }, completed)).state, 'granted');
    assert.equal((await child.get()).get('remainingLessons'), 28);
    assert.equal((await parent.get()).get('remainingLessons'), 4);
    assert.deepEqual((await parent.get()).get('enrolledPackages'), ['4GRUP', 'A4']);
  });

  await t.test('reject inconsistent events without changing a balance', async () => {
    const { child, session, paid } = await fixture();
    for (const change of [{ id: 'other' }, { amount_total: 100 }, { currency: 'usd' }, { client_reference_id: 'other' }]) {
      await assert.rejects(applyPackagePayment(db, { ...paid, ...change }, completed));
    }
    await assert.rejects(applyPackagePayment(db, session, succeeded));
    assert.equal((await child.get()).get('remainingLessons'), 4);
  });
});
