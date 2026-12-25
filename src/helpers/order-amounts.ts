import type { OrderResponse } from '@halo-dev/api-client';

export interface OrderAmountSummary {
  subtotalAmount: number;
  shippingAmount: number;
  discountAmount: number;
  couponDiscountAmount: number;
  totalAmount: number;
}

/**
 * Prefer the server-provided amount breakdown (Halo 2.28+).
 * Legacy orders without breakdown fields fall back to item subtotals and the old total-minus-subtotal shipping rule.
 */
export function getOrderAmountSummary(order: OrderResponse | null | undefined): OrderAmountSummary {
  const itemsSubtotal = (order?.items ?? []).reduce(
    (sum, item) => sum + (item.unitPrice ?? 0) * (item.quantity ?? 1),
    0,
  );
  const subtotalAmount =
    order?.subtotalAmount != null ? order.subtotalAmount : Number(itemsSubtotal.toFixed(2));
  const discountAmount = order?.discountAmount ?? 0;
  const couponDiscountAmount = order?.couponDiscountAmount ?? 0;
  const shippingAmount =
    order?.shippingAmount != null
      ? order.shippingAmount
      : Math.max(Number(((order?.totalAmount ?? 0) - subtotalAmount).toFixed(2)), 0);
  const totalAmount = order?.totalAmount ?? order?.payableAmount ?? subtotalAmount + shippingAmount;

  return {
    subtotalAmount: Number(subtotalAmount.toFixed(2)),
    shippingAmount: Number(Math.max(shippingAmount, 0).toFixed(2)),
    discountAmount: Number(Math.max(discountAmount, 0).toFixed(2)),
    couponDiscountAmount: Number(Math.max(couponDiscountAmount, 0).toFixed(2)),
    totalAmount: Number(totalAmount.toFixed(2)),
  };
}
