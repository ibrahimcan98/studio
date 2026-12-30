import type Stripe from 'stripe';
import type { Firestore } from 'firebase-admin/firestore';

type Checkout = Stripe.Checkout.SessionCreateParams;
type Endpoint = Pick<Stripe.WebhookEndpoint, 'livemode' | 'url' | 'status' | 'enabled_events'>;

export const packageEvents = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
] as const;

export function handlesDelayedPayments(endpoint: Endpoint) {
  const url = new URL(endpoint.url);
  return endpoint.livemode && endpoint.status === 'enabled' &&
    ['https://turkcocukakademisi.com', 'https://www.turkcocukakademisi.com'].includes(url.origin) &&
    url.pathname.replace(/\/$/, '') === '/api/webhook' &&
    (endpoint.enabled_events.includes('*') || packageEvents.every(e => endpoint.enabled_events.includes(e)));
}

// Keep immediate payments available while the live endpoint is being configured.
// Test keys can use local Stripe CLI forwarding without a registered endpoint.
let readiness: { expires: number; ready: boolean } | undefined;
export async function delayedPaymentsReady(stripe: Stripe, live: boolean) {
  if (!live) return true;
  if (readiness && readiness.expires > Date.now()) return readiness.ready;
  let ready = false;
  try {
    const endpoints = await stripe.webhookEndpoints.list({ limit: 100 }, { timeout: 3500, maxNetworkRetries: 0 });
    ready = endpoints.data.some(handlesDelayedPayments);
  } catch {
    console.warn('[Checkout] Could not verify payment event subscriptions, using immediate methods.');
  }
  readiness = { ready, expires: Date.now() + 60_000 };
  return ready;
}

export function bankTransferOptions(currency: string): Checkout['payment_method_options'] {
  if (currency !== 'gbp' && currency !== 'eur' && currency !== 'usd') return undefined;
  const type = ({ gbp: 'gb_bank_transfer', eur: 'eu_bank_transfer', usd: 'us_bank_transfer' } as const)[currency];
  return {
    customer_balance: {
      funding_type: 'bank_transfer',
      bank_transfer: type === 'eu_bank_transfer' ? { type, eu_bank_transfer: { country: 'DE' } } : { type },
    },
  };
}

// Use a server-only mapping, never a customer identifier supplied by the browser.
// Bank transfer instructions are issued per Stripe Customer.
export async function packageCustomer(
  stripe: Stripe, db: Firestore, live: boolean, uid: string, email: string,
) {
  const mapping = db.collection('stripe-checkout-customers').doc((live ? 'live-' : 'test-') + uid);
  const existing = await mapping.get();
  if (existing.exists) return existing.get('customerId') as string;
  const customer = await stripe.customers.create(
    { email, metadata: { userId: uid } },
    { idempotencyKey: 'package-customer-' + mapping.id },
  );
  await mapping.set({ customerId: customer.id });
  return customer.id;
}

export function packageMethods(currency: string, ready: boolean, email: string, customer?: string): Partial<Checkout> {
  const options: Checkout['payment_method_options'] = {};
  if (currency === 'gbp') options.pay_by_bank = { statement_descriptor: 'TCA Ders Paketi' };
  if (!ready) {
    return {
      customer_email: email,
      payment_method_types: currency === 'gbp' ? ['card', 'pay_by_bank'] : ['card'],
      ...(options.pay_by_bank && { payment_method_options: options }),
    };
  }
  // Omitting payment_method_types lets Stripe filter the dashboard selection
  // by currency, customer location, device and account eligibility.
  const transfer = customer && bankTransferOptions(currency);
  if (transfer) return { customer, payment_method_options: { ...options, ...transfer } };
  return { customer_email: email, ...(options.pay_by_bank && { payment_method_options: options }) };
}

// Never retry a timeout with a different key. Only fall back after Stripe
// has explicitly rejected an optional bank method for this account/currency.
export async function createPackageSession(
  stripe: Stripe, params: Checkout, id: string, currency: string, ready: boolean, email: string, customer?: string,
) {
  const idempotencyKey = 'package-' + id;
  try {
    return await stripe.checkout.sessions.create({
      ...params, ...packageMethods(currency, ready, email, customer),
    }, { idempotencyKey });
  } catch (error) {
    const err = error as Stripe.errors.StripeError;
    if (err.type !== 'StripeInvalidRequestError' ||
        !/customer_balance|bank_transfer|pay_by_bank|pay by bank|bank transfer/i.test([err.param, err.message].join(' '))) {
      throw error;
    }
    return stripe.checkout.sessions.create({
      ...params, customer_email: email, ...(ready ? {} : { payment_method_types: ['card'] }),
    }, { idempotencyKey: idempotencyKey + '-standard' });
  }
}
