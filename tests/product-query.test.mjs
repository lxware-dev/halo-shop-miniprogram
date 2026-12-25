import assert from 'node:assert/strict';
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import {
  buildProductListQueryString,
  getSelectedCategoryId,
  getSelectedTags,
} from '../src/helpers/product-query.ts';

test('maps Halo 2.28 category filter keys to categoryId', () => {
  assert.equal(getSelectedCategoryId({ category: '12' }), 12);
  assert.equal(getSelectedCategoryId({ subCategory: '7' }), 7);
  assert.equal(getSelectedCategoryId({ categoryId: 9 }), 9);
  assert.equal(getSelectedCategoryId({ subCategory: '7', category: '12' }), 7);
  assert.equal(getSelectedCategoryId({ category: 'invalid' }), undefined);
  assert.equal(getSelectedCategoryId({ category: '0' }), undefined);
  assert.equal(getSelectedCategoryId({}), undefined);
  assert.equal(getSelectedCategoryId(null), undefined);
});

test('normalizes multiple tag values without duplicates', () => {
  assert.deepEqual(getSelectedTags({ tag: ['new-arrival', 'best-seller'] }), [
    'new-arrival',
    'best-seller',
  ]);
  assert.deepEqual(getSelectedTags({ tag: ['sale', 'sale', ' ', ''] }), ['sale']);
  assert.deepEqual(getSelectedTags({ tag: 'limited' }), ['limited']);
  assert.deepEqual(getSelectedTags({}), []);
  assert.deepEqual(getSelectedTags(undefined), []);
});

test('serializes repeated tag params and encodes query values', () => {
  const search = buildProductListQueryString({
    page: 2,
    size: 10,
    categoryId: 5,
    keyword: '连衣裙 & 长裙',
    sort: ['minPrice,asc'],
    tag: ['new-arrival', 'best-seller'],
    minPrice: 0,
    maxPrice: 99,
  });
  assert.equal(
    search,
    'page=2&size=10&categoryId=5&keyword=%E8%BF%9E%E8%A1%A3%E8%A3%99%20%26%20%E9%95%BF%E8%A3%99&sort=minPrice%2Casc&tag=new-arrival&tag=best-seller&minPrice=0&maxPrice=99',
  );
  assert.equal(buildProductListQueryString(undefined), '');
  assert.equal(buildProductListQueryString({ page: 1, tag: [] }), 'page=1');
});
