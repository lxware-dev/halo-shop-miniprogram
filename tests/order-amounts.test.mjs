import assert from 'node:assert/strict';
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import { getOrderAmountSummary } from '../src/helpers/order-amounts.ts';
import { getShippingMethodText } from '../src/helpers/checkout.ts';

test('uses server-provided breakdown when present instead of inferring shipping from total', () => {
  const order = {
    items: [
      { unitPrice: 100, quantity: 2 },
      { unitPrice: 50, quantity: 1 },
    ],
    subtotalAmount: 250,
    shippingAmount: 12,
    discountAmount: 20,
    couponDiscountAmount: 15,
    totalAmount: 227,
  };
  assert.deepEqual(getOrderAmountSummary(order), {
    subtotalAmount: 250,
    shippingAmount: 12,
    discountAmount: 20,
    couponDiscountAmount: 15,
    totalAmount: 227,
  });
});

test('falls back to legacy item subtotal and total-based shipping when breakdown is absent', () => {
  const order = {
    items: [{ unitPrice: 59, quantity: 2 }],
    totalAmount: 128,
  };
  assert.deepEqual(getOrderAmountSummary(order), {
    subtotalAmount: 118,
    shippingAmount: 10,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 128,
  });
  assert.deepEqual(
    getOrderAmountSummary({ items: [{ unitPrice: 10, quantity: 1 }], totalAmount: 5 }),
    {
      subtotalAmount: 10,
      shippingAmount: 0,
      discountAmount: 0,
      couponDiscountAmount: 0,
      totalAmount: 5,
    },
  );
  assert.deepEqual(getOrderAmountSummary(null), {
    subtotalAmount: 0,
    shippingAmount: 0,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 0,
  });
});

test('prefers the server total and keeps discount values non-negative', () => {
  const order = {
    subtotalAmount: 100,
    shippingAmount: 0,
    discountAmount: -1,
    couponDiscountAmount: 5,
    totalAmount: 95,
    payableAmount: 90,
  };
  const summary = getOrderAmountSummary(order);
  assert.equal(summary.totalAmount, 95);
  assert.equal(summary.discountAmount, 0);
  assert.equal(summary.couponDiscountAmount, 5);
});

test('formats Halo 2.28 shipping profile and zone names', () => {
  assert.equal(
    getShippingMethodText([
      { shippingProfileName: '标准快递', shippingZoneName: '广东省' },
      { shippingProfileName: '标准快递', shippingZoneName: '广东省' },
      { shippingProfileName: '冷链配送', shippingZoneName: '全国' },
    ]),
    '标准快递 · 广东省；冷链配送 · 全国',
  );
  assert.equal(getShippingMethodText([{ shippingProfileName: '标准快递' }]), '标准快递');
  assert.equal(getShippingMethodText([{}]), '');
  assert.equal(getShippingMethodText(undefined), '');
});
