import type { OrderResponse, RefundUcResponse } from '@halo-dev/api-client';
import { getServerTimestamp } from '@/helpers/order-receipt';

const REFUND_STATUS_KEYS: Record<NonNullable<RefundUcResponse['status']>, string> = {
  REQUESTED: 'refund.status.requested',
  APPROVED: 'refund.status.approved',
  REJECTED: 'refund.status.rejected',
  PROCESSING: 'refund.status.processing',
  COMPLETED: 'refund.status.completed',
  FAILED: 'refund.status.failed',
};

export type RefundStatusTone = 'warning' | 'info' | 'success' | 'danger' | 'neutral';

const REFUND_STATUS_TONES: Record<NonNullable<RefundUcResponse['status']>, RefundStatusTone> = {
  REQUESTED: 'warning',
  APPROVED: 'info',
  REJECTED: 'danger',
  PROCESSING: 'info',
  COMPLETED: 'success',
  FAILED: 'danger',
};

const REFUND_TONE_BADGE_CLASSES: Record<RefundStatusTone, { bg: string; text: string }> = {
  warning: { bg: 'bg-amber-100', text: 'text-amber-700' },
  info: { bg: 'bg-blue-100', text: 'text-blue-700' },
  success: { bg: 'bg-emerald-100', text: 'text-emerald-700' },
  danger: { bg: 'bg-red-100', text: 'text-brand' },
  neutral: { bg: 'bg-slate-100', text: 'text-slate-500' },
};

export function getRefundStatusKey(status?: string | null): string {
  return REFUND_STATUS_KEYS[status as keyof typeof REFUND_STATUS_KEYS] ?? 'refund.status.unknown';
}

export function getRefundStatusTone(status?: string | null): RefundStatusTone {
  return REFUND_STATUS_TONES[status as keyof typeof REFUND_STATUS_TONES] ?? 'neutral';
}

export function getRefundBadgeClasses(status?: string | null): { bg: string; text: string } {
  return REFUND_TONE_BADGE_CLASSES[getRefundStatusTone(status)];
}

/**
 * The server resolves eligibility; do not duplicate refund rules in the client.
 */
export function canRequestOrderRefund(order: OrderResponse | null | undefined): boolean {
  return order?.canRequestRefund === true;
}

export function getRefundDeadline(order: OrderResponse | null | undefined): string | undefined {
  return getServerTimestamp(order?.refundDeadlineAt);
}

/**
 * Newest request first; records without a valid timestamp keep their original order at the end.
 */
export function sortRefundsNewestFirst(
  refunds: RefundUcResponse[] | null | undefined,
): RefundUcResponse[] {
  return (refunds ?? [])
    .map((refund, index) => ({
      refund,
      index,
      time: Number.isNaN(Date.parse(refund.requestedAt ?? ''))
        ? Number.NEGATIVE_INFINITY
        : Date.parse(refund.requestedAt ?? ''),
    }))
    .sort((left, right) =>
      left.time === right.time ? left.index - right.index : right.time - left.time,
    )
    .map(({ refund }) => refund);
}
