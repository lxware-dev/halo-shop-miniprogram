import assert from 'node:assert/strict';
// This suite uses the built-in Node runner without adding a test framework dependency.
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import {
  MAX_RELATED_PRODUCTS,
  RELATED_FALLBACK_FETCH_SIZE,
  RELATED_FALLBACK_LIMIT,
  loadRelatedProductsForProduct,
  normalizeRelatedProductIds,
  orderPublishedRelatedProducts,
  selectFallbackRelatedProducts,
  shouldFallbackToRelatedProducts,
} from '../src/helpers/related-products.ts';

function product(id, overrides = {}) {
  return {
    id,
    title: `Product ${id}`,
    status: 'PUBLISHED',
    categoryId: 1,
    ...overrides,
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('normalizes explicit related product ids: positive, unique, non-current, capped at 8', () => {
  assert.deepEqual(
    normalizeRelatedProductIds([10, '2', 10, 3, 0, -1, 1.5, 'abc', '', null, undefined, 4], 3),
    [10, 2, 4],
  );

  const many = Array.from({ length: 12 }, (_, index) => index + 1);
  assert.deepEqual(normalizeRelatedProductIds(many, 99), many.slice(0, MAX_RELATED_PRODUCTS));
  assert.deepEqual(normalizeRelatedProductIds(undefined, 1), []);
  assert.deepEqual(normalizeRelatedProductIds(null, 1), []);
});

test('related products fallback defaults to enabled and only explicit false disables it', () => {
  assert.equal(shouldFallbackToRelatedProducts(undefined), true);
  assert.equal(shouldFallbackToRelatedProducts(null), true);
  assert.equal(shouldFallbackToRelatedProducts({}), true);
  assert.equal(shouldFallbackToRelatedProducts({ relatedProductsFallbackEnabled: true }), true);
  assert.equal(shouldFallbackToRelatedProducts({ relatedProductsFallbackEnabled: false }), false);
});

test('orders explicit related products by configured order and filters unpublished/current', () => {
  const fetched = [
    product(2, { status: 'DRAFT' }),
    product(10),
    product(3),
    product(10),
    product(7, { status: 'ARCHIVED' }),
    product(4),
  ];
  const ordered = orderPublishedRelatedProducts(fetched, [3, 10, 2, 7, 3, 4], 4);

  assert.deepEqual(
    ordered.map((item) => item.id),
    [3, 10],
  );
});

test('explicit related products are capped at 8', () => {
  const fetched = Array.from({ length: 12 }, (_, index) => product(index + 1));
  const ordered = orderPublishedRelatedProducts(
    fetched,
    fetched.map((item) => item.id),
    99,
  );
  assert.equal(ordered.length, MAX_RELATED_PRODUCTS);
});

test('same-category fallback keeps published products sorted by id descending, max 4', () => {
  const fetched = [
    product(5),
    product(9, { status: 'DRAFT' }),
    product(7),
    product(2),
    product(8),
    product(6, { status: 'ARCHIVED' }),
    product(2),
    product(1),
  ];
  const fallback = selectFallbackRelatedProducts(fetched, 7);

  assert.equal(fallback.length, RELATED_FALLBACK_LIMIT);
  assert.deepEqual(
    fallback.map((item) => item.id),
    [8, 5, 2, 1],
  );
});

test('loads explicit related products in order with bounded concurrency and no fallback', async () => {
  let inFlight = 0;
  let peak = 0;
  let settingCalls = 0;
  let categoryCalls = 0;
  const ids = ['10', '2', '3', '4', '5', '6'];
  const fetchedIds = [];

  const result = await loadRelatedProductsForProduct(
    { id: 1, categoryId: 1, relatedProductIds: ids.map(Number) },
    {
      concurrency: 2,
      fetchProduct: async (id) => {
        fetchedIds.push(id);
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await delay(5);
        inFlight -= 1;
        return product(id);
      },
      fetchProductsByCategory: async () => {
        categoryCalls += 1;
        return [];
      },
      fetchShopSetting: async () => {
        settingCalls += 1;
        return { relatedProductsFallbackEnabled: true };
      },
    },
  );

  assert.deepEqual(
    result.map((item) => item.id),
    [10, 2, 3, 4, 5, 6],
  );
  assert.equal(peak, 2);
  assert.deepEqual(
    fetchedIds.sort((a, b) => a - b),
    [2, 3, 4, 5, 6, 10],
  );
  assert.equal(categoryCalls, 0);
  assert.equal(settingCalls, 0);
});

test('keeps available explicit products when some lookups fail or are unpublished', async () => {
  const result = await loadRelatedProductsForProduct(
    { id: 1, categoryId: 1, relatedProductIds: [2, 3, 4] },
    {
      fetchProduct: async (id) => {
        if (id === 2) {
          throw new Error('gone');
        }
        if (id === 3) {
          return product(3, { status: 'ARCHIVED' });
        }
        return product(id);
      },
      fetchProductsByCategory: async () => {
        throw new Error('should not fall back');
      },
    },
  );

  assert.deepEqual(
    result.map((item) => item.id),
    [4],
  );
});

test('falls back to the same category when explicit products resolve to nothing', async () => {
  const fallbackRequests = [];
  const result = await loadRelatedProductsForProduct(
    { id: 1, categoryId: 2, relatedProductIds: [3] },
    {
      fetchProduct: async () => product(3, { status: 'DRAFT' }),
      fetchShopSetting: async () => ({ relatedProductsFallbackEnabled: true }),
      fetchProductsByCategory: async (categoryId, size) => {
        fallbackRequests.push({ categoryId, size });
        return [product(1), product(5), product(4), product(3), product(2), product(6)];
      },
    },
  );

  assert.deepEqual(fallbackRequests, [{ categoryId: 2, size: RELATED_FALLBACK_FETCH_SIZE }]);
  assert.deepEqual(
    result.map((item) => item.id),
    [6, 5, 4, 3],
  );
});

test('runs fallback from products without explicit ids and tolerates settings failures', async () => {
  const result = await loadRelatedProductsForProduct(
    { id: 1, categoryId: 2, relatedProductIds: [] },
    {
      fetchShopSetting: async () => {
        throw new Error('settings unavailable');
      },
      fetchProductsByCategory: async () => [product(2), product(3), product(4)],
    },
  );

  assert.deepEqual(
    result.map((item) => item.id),
    [4, 3, 2],
  );
});

test('skips fallback when the shop disables it or the product has no category', async () => {
  let categoryCalls = 0;
  const disabled = await loadRelatedProductsForProduct(
    { id: 1, categoryId: 2, relatedProductIds: [] },
    {
      fetchShopSetting: async () => ({ relatedProductsFallbackEnabled: false }),
      fetchProductsByCategory: async () => {
        categoryCalls += 1;
        return [product(2)];
      },
    },
  );
  assert.deepEqual(disabled, []);
  assert.equal(categoryCalls, 0);

  const noCategory = await loadRelatedProductsForProduct(
    { id: 1, relatedProductIds: [] },
    {
      fetchShopSetting: async () => ({ relatedProductsFallbackEnabled: true }),
      fetchProductsByCategory: async () => {
        categoryCalls += 1;
        return [product(2)];
      },
    },
  );
  assert.deepEqual(noCategory, []);
  assert.equal(categoryCalls, 0);
});

test('returns an empty list when the fallback request fails or product is invalid', async () => {
  const failed = await loadRelatedProductsForProduct(
    { id: 1, categoryId: 2, relatedProductIds: [] },
    {
      fetchProductsByCategory: async () => {
        throw new Error('network error');
      },
    },
  );
  assert.deepEqual(failed, []);

  assert.deepEqual(await loadRelatedProductsForProduct(null), []);
  assert.deepEqual(await loadRelatedProductsForProduct({}), []);
});
