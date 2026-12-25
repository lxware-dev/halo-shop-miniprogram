import type { OrderItemResponse, OrderReorderResponse } from '@halo-dev/api-client';

const REORDER_SKIP_REASON_KEYS: Record<string, string> = {
  PRODUCT_UNAVAILABLE: 'order.reorder.reason.productUnavailable',
  VARIANT_UNAVAILABLE: 'order.reorder.reason.variantUnavailable',
  EXTERNAL_PRODUCT: 'order.reorder.reason.externalProduct',
  PRICING_NOT_FIXED: 'order.reorder.reason.pricingNotFixed',
  SUBSCRIPTION_NOT_SUPPORTED: 'order.reorder.reason.subscriptionNotSupported',
  INSUFFICIENT_STOCK: 'order.reorder.reason.insufficientStock',
  QUANTITY_LIMIT: 'order.reorder.reason.quantityLimit',
};

export interface ReorderSkippedNotice {
  productVariantId?: number;
  title?: string;
  reasonKey: string;
}

export interface ReorderResultView {
  addedCount: number;
  skipped: ReorderSkippedNotice[];
}

export function getReorderSkipReasonKey(reason?: string | null): string {
  return REORDER_SKIP_REASON_KEYS[reason ?? ''] ?? 'order.reorder.reason.unknown';
}

export function getReorderResultView(
  result: OrderReorderResponse | null | undefined,
  orderItems?: OrderItemResponse[] | null,
): ReorderResultView {
  const titles = new Map<number, string>();
  for (const item of orderItems ?? []) {
    if (item.productVariantId != null && item.itemTitle && !titles.has(item.productVariantId)) {
      titles.set(item.productVariantId, item.itemTitle);
    }
  }

  return {
    addedCount: result?.added?.length ?? 0,
    skipped: (result?.skipped ?? []).map((item) => ({
      productVariantId: item.productVariantId,
      title: item.productVariantId != null ? titles.get(item.productVariantId) : undefined,
      reasonKey: getReorderSkipReasonKey(item.reason),
    })),
  };
}
