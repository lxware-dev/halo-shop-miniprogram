import type {
  CalculateResult,
  CouponRejection,
  CustomerCouponResponse,
} from '@halo-dev/api-client';
import type { HaloProblemDetail } from '@/types/api';

const COUPON_REJECTION_REASON_KEYS: Record<string, string> = {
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

const CHECKOUT_PROBLEM_KEYS: Record<string, string> = {
  'problemDetail.ecommerce.coupon.notEnabled': 'checkout.couponError.notEnabled',
  'problemDetail.ecommerce.coupon.notYetValid': 'checkout.couponError.notYetValid',
  'problemDetail.ecommerce.coupon.expired': 'checkout.couponError.expired',
  'problemDetail.ecommerce.coupon.allIssued': 'checkout.couponError.allIssued',
  'problemDetail.ecommerce.coupon.customerLimitReached':
    'checkout.couponError.customerLimitReached',
  'problemDetail.ecommerce.coupon.customerRequired': 'checkout.couponError.loginRequired',
  'problemDetail.ecommerce.authenticationRequired': 'checkout.couponError.loginRequired',
  'problemDetail.ecommerce.coupon.notAvailable': 'checkout.couponRejection.notAvailable',
  'problemDetail.ecommerce.coupon.couponExpired': 'checkout.couponRejection.expired',
  'problemDetail.ecommerce.coupon.incompatibleWithDiscount':
    'checkout.couponRejection.incompatibleWithDiscount',
  'problemDetail.ecommerce.coupon.incompatibleWithOtherCoupons':
    'checkout.couponRejection.incompatibleWithOtherCoupons',
  'problemDetail.ecommerce.discount.codeNotFound': 'checkout.discountError.codeNotFound',
  'problemDetail.ecommerce.discount.notEnabled': 'checkout.discountError.notEnabled',
  'problemDetail.ecommerce.discount.notYetValid': 'checkout.discountError.notYetValid',
  'problemDetail.ecommerce.discount.expired': 'checkout.discountError.expired',
  'problemDetail.ecommerce.discount.usageLimitReached': 'checkout.discountError.usageLimitReached',
  'problemDetail.ecommerce.discount.minOrderAmountNotMet':
    'checkout.discountError.minOrderAmountNotMet',
  'problemDetail.ecommerce.discount.customerUsageLimitReached':
    'checkout.discountError.customerUsageLimitReached',
};

export interface CouponRejectionView {
  key: string;
  customerCouponId?: number;
  couponName?: string;
  reasonKey: string;
}

export interface CouponSelection {
  customerCouponIds: number[];
  discountCode?: string;
}

export function isCouponAvailable(coupon: CustomerCouponResponse, now = Date.now()): boolean {
  if (coupon.status !== 'AVAILABLE') {
    return false;
  }
  const expiresAt = coupon.expiresAt ? Date.parse(coupon.expiresAt) : Number.NaN;
  return !Number.isFinite(expiresAt) || expiresAt > now;
}

export function getAvailableCoupons(
  coupons?: CustomerCouponResponse[] | null,
  now = Date.now(),
): CustomerCouponResponse[] {
  return (coupons ?? []).filter((coupon) => isCouponAvailable(coupon, now));
}

export function getCouponRejectionReasonKey(reasonCode?: string | null): string {
  return COUPON_REJECTION_REASON_KEYS[reasonCode ?? ''] ?? 'checkout.couponRejection.unknown';
}

export function getRejectedCouponViews(
  rejections?: CouponRejection[] | null,
): CouponRejectionView[] {
  return (rejections ?? []).map((rejection, index) => ({
    key: `${rejection.customerCouponId ?? 'coupon'}-${index}`,
    customerCouponId: rejection.customerCouponId,
    couponName: rejection.couponName?.trim() || undefined,
    reasonKey: getCouponRejectionReasonKey(rejection.reasonCode),
  }));
}

export function getCheckoutProblemKey(problemType?: string | null): string | null {
  return CHECKOUT_PROBLEM_KEYS[problemType ?? ''] ?? null;
}

export function getCheckoutProblemMessageKey(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('type' in error)) {
    return null;
  }
  const type = (error as HaloProblemDetail).type;
  return typeof type === 'string' ? getCheckoutProblemKey(type) : null;
}

export function normalizeCouponIds(ids?: Array<number | null | undefined> | null): number[] {
  const normalized: number[] = [];
  for (const id of ids ?? []) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
      continue;
    }
    if (!normalized.includes(id)) {
      normalized.push(id);
    }
  }
  return normalized;
}

export function buildCouponSelection(
  couponIds?: Array<number | null | undefined> | null,
  discountCode?: string | null,
): CouponSelection {
  const normalizedCode = discountCode?.trim();
  return {
    customerCouponIds: normalizeCouponIds(couponIds),
    ...(normalizedCode ? { discountCode: normalizedCode } : {}),
  };
}

export function getAppliedCouponIds(result?: CalculateResult | null): number[] {
  return normalizeCouponIds(
    (result?.appliedCoupons ?? []).map((coupon) => coupon.customerCouponId),
  );
}
