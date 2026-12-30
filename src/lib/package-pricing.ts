import { getCourseByCode } from '../data/courses';
import type { DocumentData } from 'firebase-admin/firestore';
import { parseLessonPackage } from './lesson-balance';

const zeroDecimal = new Set(['bif','clp','djf','gnf','jpy','kmf','krw','mga','pyg','rwf','ugx','vnd','vuv','xaf','xof','xpf']);
export const minorUnits = (price: number, currency: string) => Math.round(price * (zeroDecimal.has(currency) ? 1 : 100));

type PackageLine = { priceFinal: number; name: string; description?: string; quantity: number };

export function packageItems(order: DocumentData) {
  if (!Array.isArray(order.items) || typeof order.currency !== 'string' || !Array.isArray(order.newPackages)) {
    throw Error('Invalid package order');
  }
  const currency = order.currency.toLowerCase();
  const lines: PackageLine[] = order.items;
  const items = lines.map(item => {
    const unit_amount = minorUnits(item.priceFinal, currency);
    if (!Number.isFinite(item.priceFinal) || !Number.isSafeInteger(unit_amount) || unit_amount < 0 ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 1) throw Error('Invalid package item');
    return {
      price_data: { currency, product_data: { name: item.name, description: item.description }, unit_amount },
      quantity: item.quantity,
    };
  });
  const total = items.reduce((sum, i) => sum + i.price_data.unit_amount * i.quantity, 0);
  if (!Number.isSafeInteger(total) || total <= 0) throw Error('Invalid order total');
  const packages = order.newPackages.map(code => {
    const pkg = parseLessonPackage(code);
    if (!pkg) throw Error('Invalid course package');
    return pkg;
  });
  if (packages.length !== items.reduce((sum, i) => sum + i.quantity, 0) ||
      packages.reduce((sum, p) => sum + p.count, 0) !== order.totalLessonsToAdd) {
    throw Error('Unexpected lesson count');
  }
  return { currency, items, total, packages };
}

type Coupon = {
  applicableCourseIds?: string[] | null;
  applicableCourseId?: string | null;
  applicablePackages?: (string | number)[] | null;
  applicablePackage?: string | number | null;
  discountType?: string;
  discountAmount?: number;
  discountPct?: number;
};

// Keep the cart and the server on the same discount rules.
export function courseDiscounts(
  course: string, count: number, price: number, campaigns: Coupon[], coupon?: Coupon | null,
) {
  function percent(c: Coupon) {
    const ids = c.applicableCourseIds ?? (c.applicableCourseId ? [c.applicableCourseId] : []);
    const sizes = c.applicablePackages ?? (c.applicablePackage ? [c.applicablePackage] : []);
    if ((ids.length && !ids.includes(course)) || (sizes.length && !sizes.map(Number).includes(count))) return 0;
    return c.discountType === 'fixed_amount' && c.discountAmount
      ? c.discountAmount / price : c.discountPct || 0;
  }
  return {
    publicPct: Math.max(0, ...campaigns.map(percent)),
    manualPct: coupon ? percent(coupon) : 0,
  };
}

// Validate the current catalog at session creation only. A later campaign or
// exchange rate change must never invalidate a bank payment already in flight.
export function matchesPackagePrice(
  checkout: ReturnType<typeof packageItems>, amountGbp: number, rate: number,
  campaigns: Coupon[], coupon: Coupon | undefined, referred: boolean,
) {
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(amountGbp)) return false;
  const { currency, packages, items } = checkout;
  let base = 0;
  let discount = 0;
  let offset = 0;
  const prices: number[] = [];
  for (const { quantity } of items) {
    const { course, count } = packages[offset];
    if (!packages.slice(offset, offset + quantity).every(p => p.course === course && p.count === count)) return false;
    offset += quantity;
    const catalog = getCourseByCode(course);
    const price = catalog?.pricing.packages.find(p => p.lessons === count)?.price;
    if (!catalog || !price) return false;
    prices.push(price);
    const { publicPct, manualPct } = courseDiscounts(catalog.id, count, price, campaigns, coupon);
    const subtotal = price * quantity;
    const reductions = subtotal * (1 - (1 - publicPct) * (1 - manualPct)) + (referred ? subtotal * 0.1 : 0);
    base += subtotal;
    discount += Math.min(subtotal, reductions);
  }
  return base > discount && Math.abs(base - discount - amountGbp) < 0.00001 &&
    items.every((line, i) => line.price_data.unit_amount === minorUnits(prices[i] * (1 - discount / base) * rate, currency));
}
