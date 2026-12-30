import type { FilterValue, FilterValueItem } from '@/types/filter';

export interface ProductListQueryParams {
  page?: number;
  size?: number;
  categoryId?: number;
  keyword?: string;
  sort?: string | string[];
  tag?: string | string[];
  minPrice?: number;
  maxPrice?: number;
}

function toPositiveInteger(
  value: FilterValueItem | FilterValueItem[] | undefined,
): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw == null || raw === '') {
    return undefined;
  }
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Tag filter values must be sent as repeated `tag` query parameters.
 * `category`/`subCategory` are filter group keys returned by Halo 2.28; both map to `categoryId`.
 */
export function getSelectedCategoryId(
  filterValue: FilterValue | null | undefined,
): number | undefined {
  if (!filterValue) {
    return undefined;
  }
  return (
    toPositiveInteger(filterValue.subCategory) ??
    toPositiveInteger(filterValue.category) ??
    toPositiveInteger(filterValue.categoryId)
  );
}

export function getSelectedTags(filterValue: FilterValue | null | undefined): string[] {
  const raw = filterValue?.tag;
  const values = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  const tags: string[] = [];
  for (const value of values) {
    const tag = String(value ?? '').trim();
    if (tag && !tags.includes(tag)) {
      tags.push(tag);
    }
  }
  return tags;
}

export function buildProductListQueryString(query?: ProductListQueryParams): string {
  if (!query) {
    return '';
  }
  const parts: string[] = [];
  const append = (key: string, value: string | number | undefined | null) => {
    if (value === undefined || value === null || value === '') {
      return;
    }
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  };

  append('page', query.page);
  append('size', query.size);
  append('categoryId', query.categoryId);
  append('keyword', query.keyword);

  const sorts = Array.isArray(query.sort) ? query.sort : query.sort ? [query.sort] : [];
  for (const sort of sorts) {
    append('sort', sort);
  }

  const tags = Array.isArray(query.tag) ? query.tag : query.tag ? [query.tag] : [];
  for (const tag of tags) {
    append('tag', tag);
  }

  append('minPrice', query.minPrice);
  append('maxPrice', query.maxPrice);
  return parts.join('&');
}
