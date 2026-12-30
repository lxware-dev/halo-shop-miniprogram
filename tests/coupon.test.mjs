import assert from 'node:assert/strict';
// This suite uses the built-in Node runner without adding a test framework dependency.
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import {
  buildCouponSelection,
  getAppliedCouponIds,
  getAvailableCoupons,
  getCheckoutProblemKey,
  getCheckoutProblemMessageKey,
  getCouponRejectionReasonKey,
  getRejectedCouponViews,
  normalizeCouponIds,
} from '../src/helpers/coupon.ts';

test('filters unavailable, expired and unusable coupons', () => {
  const now = Date.parse('2026-12-25T00:00:00.000Z');
  const coupons = [
    { id: 1, status: 'AVAILABLE', expiresAt: '2026-12-26T00:00:00.000Z' },
    { id: 2, status: 'USED', expiresAt: '2026-12-26T00:00:00.000Z' },
    { id: 3, status: 'EXPIRED', expiresAt: '2026-12-26T00:00:00.000Z' },
    { id: 4, status: 'AVAILABLE', expiresAt: '2026-12-25T00:00:00.000Z' },
    { id: 5, status: 'AVAILABLE' },
    { id: 6, status: 'AVAILABLE', expiresAt: 'not-a-date' },
  ];

  assert.deepEqual(
    getAvailableCoupons(coupons, now).map((coupon) => coupon.id),
    [1, 5, 6],
  );
});

test('maps every coupon rejection reason to a localized key', () => {
  const expected = {
    notAvailable: 'checkout.couponRejection.notAvailable',
    couponExpired: 'checkout.couponRejection.expired',
    minOrderAmountNotMet: 'checkout.couponRejection.minOrderAmountNotMet',
    incompatibleWithDiscount: 'checkout.couponRejection.incompatibleWithDiscount',
    incompatibleWithOrderDiscount: 'checkout.couponRejection.incompatibleWithDiscount',
    incompatibleWithOtherCoupons: 'checkout.couponRejection.incompatibleWithOtherCoupons',
    notFound: 'checkout.couponRejection.notFound',
    templateNotFound: 'checkout.couponRejection.templateNotFound',
    noDiscount: 'checkout.couponRejection.noDiscount',
  };

  for (const [code, key] of Object.entries(expected)) {
    assert.equal(getCouponRejectionReasonKey(code), key);
  }
  assert.equal(getCouponRejectionReasonKey('unknown-code'), 'checkout.couponRejection.unknown');
  assert.equal(getCouponRejectionReasonKey(null), 'checkout.couponRejection.unknown');
});

test('builds rejection views with stable keys and trimmed names', () => {
  const views = getRejectedCouponViews([
    { customerCouponId: 101, couponName: '  满减券  ', reasonCode: 'minOrderAmountNotMet' },
    { couponName: '   ', reasonCode: 'notFound' },
  ]);

  assert.deepEqual(views, [
    {
      key: '101-0',
      customerCouponId: 101,
      couponName: '满减券',
      reasonKey: 'checkout.couponRejection.minOrderAmountNotMet',
    },
    {
      key: 'coupon-1',
      customerCouponId: undefined,
      couponName: undefined,
      reasonKey: 'checkout.couponRejection.notFound',
    },
  ]);
});

test('normalizes coupon selections and omits blank discount codes', () => {
  assert.deepEqual(normalizeCouponIds([101, 101, 0, -1, 1.5, null, undefined, 102]), [101, 102]);
  assert.deepEqual(buildCouponSelection([101, 102], '  HALO10  '), {
    customerCouponIds: [101, 102],
    discountCode: 'HALO10',
  });
  assert.deepEqual(buildCouponSelection([], '   '), { customerCouponIds: [] });
  assert.deepEqual(buildCouponSelection(null, null), { customerCouponIds: [] });
});

test('extracts applied coupon IDs from calculate results', () => {
  assert.deepEqual(
    getAppliedCouponIds({
      appliedCoupons: [
        { customerCouponId: 103, couponName: '9 折券', discountAmount: 12 },
        { customerCouponId: 103, couponName: '重复项', discountAmount: 1 },
        { couponName: '无 ID' },
      ],
    }),
    [103],
  );
  assert.deepEqual(getAppliedCouponIds(null), []);
});

test('maps checkout problem types without exposing raw enums', () => {
  assert.equal(
    getCheckoutProblemKey('problemDetail.ecommerce.discount.codeNotFound'),
    'checkout.discountError.codeNotFound',
  );
  assert.equal(
    getCheckoutProblemKey('problemDetail.ecommerce.discount.minOrderAmountNotMet'),
    'checkout.discountError.minOrderAmountNotMet',
  );
  assert.equal(
    getCheckoutProblemKey('problemDetail.ecommerce.coupon.customerLimitReached'),
    'checkout.couponError.customerLimitReached',
  );
  assert.equal(
    getCheckoutProblemKey('problemDetail.ecommerce.authenticationRequired'),
    'checkout.couponError.loginRequired',
  );
  assert.equal(getCheckoutProblemKey('problemDetail.ecommerce.other'), null);
  assert.equal(
    getCheckoutProblemMessageKey({ type: 'problemDetail.ecommerce.discount.expired' }),
    'checkout.discountError.expired',
  );
  assert.equal(getCheckoutProblemMessageKey(new Error('network')), null);
});
