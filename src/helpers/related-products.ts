import type { ProductResponse, ShopSetting } from '@halo-dev/api-client';

export const MAX_RELATED_PRODUCTS = 8;
export const RELATED_FALLBACK_LIMIT = 4;
export const RELATED_FALLBACK_FETCH_SIZE = 12;
export const RELATED_PRODUCT_FETCH_CONCURRENCY = 3;

export interface RelatedProductLoaders {
  fetchProduct?: (id: number) => Promise<ProductResponse | null | undefined>;
  fetchProductsByCategory?: (
    categoryId: number,
    size: number,
  ) => Promise<Array<ProductResponse | null | undefined> | null | undefined>;
  fetchShopSetting?: () => Promise<
    Pick<ShopSetting, 'relatedProductsFallbackEnabled'> | null | undefined
  >;
  concurrency?: number;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function parseProductId(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return isPositiveInteger(value) ? value : undefined;
  }
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }
  const parsed = Number(value);
  return isPositiveInteger(parsed) ? parsed : undefined;
}

/**
 * Keep positive, unique, non-current IDs in their configured order.
 * Mirrors Halo `ProductUcServiceImpl.getRelatedProducts` which caps explicit IDs at 8.
 */
export function normalizeRelatedProductIds(
  ids?: Array<number | string | null | undefined> | null,
  currentProductId?: number,
): number[] {
  const result: number[] = [];
  for (const rawId of ids ?? []) {
    const id = parseProductId(rawId);
    if (id == null) {
      continue;
    }
    if (currentProductId != null && id === currentProductId) {
      continue;
    }
    if (result.includes(id)) {
      continue;
    }
    result.push(id);
    if (result.length >= MAX_RELATED_PRODUCTS) {
      break;
    }
  }
  return result;
}

/**
 * Halo defaults `relatedProductsFallbackEnabled` to true; only explicit `false` disables fallback.
 * Loading failures fall through to this default (true).
 */
export function shouldFallbackToRelatedProducts(
  setting?: Pick<ShopSetting, 'relatedProductsFallbackEnabled'> | null,
): boolean {
  return setting?.relatedProductsFallbackEnabled !== false;
}

/**
 * Keep only PUBLISHED products, exclude the current product, and preserve the explicit ID order.
 */
export function orderPublishedRelatedProducts(
  products?: Array<ProductResponse | null | undefined> | null,
  orderedIds?: Array<number | string | null | undefined> | null,
  currentProductId?: number,
): ProductResponse[] {
  const byId = new Map<number, ProductResponse>();
  for (const product of products ?? []) {
    if (!product || !isPositiveInteger(product.id) || product.status !== 'PUBLISHED') {
      continue;
    }
    if (currentProductId != null && product.id === currentProductId) {
      continue;
    }
    if (!byId.has(product.id)) {
      byId.set(product.id, product);
    }
  }

  const result: ProductResponse[] = [];
  const seen = new Set<number>();
  for (const rawId of orderedIds ?? []) {
    const id = parseProductId(rawId);
    if (id == null || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const product = byId.get(id);
    if (!product) {
      continue;
    }
    result.push(product);
    if (result.length >= MAX_RELATED_PRODUCTS) {
      break;
    }
  }
  return result;
}

/**
 * Same-category fallback: PUBLISHED only, exclude current product, sort by ID descending, cap at 4.
 */
export function selectFallbackRelatedProducts(
  products?: Array<ProductResponse | null | undefined> | null,
  currentProductId?: number,
  limit = RELATED_FALLBACK_LIMIT,
): ProductResponse[] {
  const unique = new Map<number, ProductResponse>();
  for (const product of products ?? []) {
    if (!product || !isPositiveInteger(product.id) || product.status !== 'PUBLISHED') {
      continue;
    }
    if (currentProductId != null && product.id === currentProductId) {
      continue;
    }
    if (!unique.has(product.id)) {
      unique.set(product.id, product);
    }
  }
  const list = [...unique.values()];
  list.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
  return list.slice(0, Math.max(limit, 0));
}

async function fetchExplicitProducts(
  ids: number[],
  fetchProduct: NonNullable<RelatedProductLoaders['fetchProduct']>,
  concurrency: number,
): Promise<Array<ProductResponse | null>> {
  const results: Array<ProductResponse | null> = [];
  let cursor = 0;
  const workerCount = Math.min(Math.max(concurrency, 1), ids.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < ids.length) {
      const index = cursor;
      cursor += 1;
      const id = ids[index];
      if (id == null) {
        continue;
      }
      try {
        results[index] = (await fetchProduct(id)) ?? null;
      } catch {
        results[index] = null;
      }
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Port of Halo 2.28 `ProductUcServiceImpl.getRelatedProducts`:
 * 1. Intersect explicit `relatedProductIds` with PUBLISHED products, keeping configured order, max 8.
 * 2. If that yields nothing and fallback is enabled, load the same category, sort by ID desc, max 4.
 * 3. Failures never bubble up to the product detail page; they degrade to an empty list or fallback.
 */
export async function loadRelatedProductsForProduct(
  product: Pick<ProductResponse, 'id' | 'categoryId' | 'relatedProductIds'> | null | undefined,
  loaders: RelatedProductLoaders = {},
): Promise<ProductResponse[]> {
  if (!product || !isPositiveInteger(product.id)) {
    return [];
  }

  const currentProductId = product.id;
  const explicitIds = normalizeRelatedProductIds(product.relatedProductIds, currentProductId);
  if (explicitIds.length > 0 && loaders.fetchProduct) {
    const fetched = await fetchExplicitProducts(
      explicitIds,
      loaders.fetchProduct,
      loaders.concurrency ?? RELATED_PRODUCT_FETCH_CONCURRENCY,
    );
    const ordered = orderPublishedRelatedProducts(fetched, explicitIds, currentProductId);
    if (ordered.length > 0) {
      return ordered;
    }
  }

  const categoryId = parseProductId(product.categoryId);
  if (categoryId == null || !loaders.fetchProductsByCategory) {
    return [];
  }

  if (loaders.fetchShopSetting) {
    let setting: Pick<ShopSetting, 'relatedProductsFallbackEnabled'> | null | undefined;
    try {
      setting = await loaders.fetchShopSetting();
    } catch {
      setting = undefined;
    }
    if (!shouldFallbackToRelatedProducts(setting)) {
      return [];
    }
  }

  try {
    const candidates = await loaders.fetchProductsByCategory(
      categoryId,
      RELATED_FALLBACK_FETCH_SIZE,
    );
    return selectFallbackRelatedProducts(candidates, currentProductId);
  } catch {
    return [];
  }
}
