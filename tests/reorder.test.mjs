import assert from 'node:assert/strict';
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import { getReorderResultView, getReorderSkipReasonKey } from '../src/helpers/reorder.ts';

test('maps every server reorder skip reason to a localized key', () => {
  const reasons = {
    PRODUCT_UNAVAILABLE: 'productUnavailable',
    VARIANT_UNAVAILABLE: 'variantUnavailable',
    EXTERNAL_PRODUCT: 'externalProduct',
    PRICING_NOT_FIXED: 'pricingNotFixed',
    SUBSCRIPTION_NOT_SUPPORTED: 'subscriptionNotSupported',
    INSUFFICIENT_STOCK: 'insufficientStock',
    QUANTITY_LIMIT: 'quantityLimit',
  };
  for (const [reason, suffix] of Object.entries(reasons)) {
    assert.equal(getReorderSkipReasonKey(reason), `order.reorder.reason.${suffix}`);
  }
  assert.equal(getReorderSkipReasonKey(undefined), 'order.reorder.reason.unknown');
  assert.equal(getReorderSkipReasonKey('FUTURE_REASON'), 'order.reorder.reason.unknown');
});

test('builds skipped-item notices with original order titles and server order', () => {
  const items = [
    { productVariantId: 2, itemTitle: '库存不足商品' },
    { productVariantId: 2, itemTitle: '重复标题不应覆盖' },
    { productVariantId: 3, itemTitle: '已下架商品' },
  ];
  const result = {
    added: [{ productVariantId: 1, quantity: 2 }],
    skipped: [
      { productVariantId: 2, reason: 'INSUFFICIENT_STOCK' },
      { productVariantId: 3, reason: 'PRODUCT_UNAVAILABLE' },
      { productVariantId: 4, reason: 'FUTURE_REASON' },
    ],
  };

  assert.deepEqual(getReorderResultView(result, items), {
    addedCount: 1,
    skipped: [
      {
        productVariantId: 2,
        title: '库存不足商品',
        reasonKey: 'order.reorder.reason.insufficientStock',
      },
      {
        productVariantId: 3,
        title: '已下架商品',
        reasonKey: 'order.reorder.reason.productUnavailable',
      },
      {
        productVariantId: 4,
        title: undefined,
        reasonKey: 'order.reorder.reason.unknown',
      },
    ],
  });
});

test('handles an undefined or empty reorder response without inventing success', () => {
  assert.deepEqual(getReorderResultView(undefined, []), { addedCount: 0, skipped: [] });
  assert.deepEqual(getReorderResultView({}, null), { addedCount: 0, skipped: [] });
});
