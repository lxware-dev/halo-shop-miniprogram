import type { CouponResponse, CustomerCouponResponse } from '@halo-dev/api-client';

const DAY_MS = 24 * 3600_000;
const now = Date.now();
const isoFromNow = (days: number) => new Date(now + days * DAY_MS).toISOString();

export interface MockCouponRule {
  couponId: number;
  excludeSaleItems?: boolean;
}

export const MOCK_COUPON_RULES: MockCouponRule[] = [
  { couponId: 1 },
  { couponId: 2 },
  { couponId: 3 },
  { couponId: 4, excludeSaleItems: true },
  { couponId: 6 },
];

export const MOCK_DISCOUNTS = [
  {
    id: 1,
    code: 'HALO10',
    name: '全场 9 折',
    calculationType: 'PERCENTAGE' as const,
    discountValue: 10,
    maxDiscountAmount: 30,
    minOrderAmount: 50,
  },
  {
    id: 2,
    code: 'SAVE20',
    name: '满 100 减 20',
    calculationType: 'AMOUNT' as const,
    discountValue: 20,
    maxDiscountAmount: undefined,
    minOrderAmount: 100,
  },
];

export const mockMyCoupons: CustomerCouponResponse[] = [
  {
    id: 101,
    couponId: 1,
    couponName: '满 99 减 10',
    calculationType: 'AMOUNT',
    discountValue: 10,
    minOrderAmount: 99,
    description: '全场商品可用，可与订单优惠叠加',
    scope: 'ALL',
    combineWithOrderDiscount: true,
    combineWithCoupons: true,
    status: 'AVAILABLE',
    issuedAt: isoFromNow(-2),
    expiresAt: isoFromNow(30),
  },
  {
    id: 102,
    couponId: 2,
    couponName: '满 199 减 30',
    calculationType: 'AMOUNT',
    discountValue: 30,
    minOrderAmount: 199,
    description: '不可与其他优惠券叠加',
    scope: 'ALL',
    combineWithOrderDiscount: true,
    combineWithCoupons: false,
    status: 'AVAILABLE',
    issuedAt: isoFromNow(-3),
    expiresAt: isoFromNow(15),
  },
  {
    id: 103,
    couponId: 3,
    couponName: '满 50 打 9 折',
    calculationType: 'PERCENTAGE',
    discountValue: 10,
    maxDiscountAmount: 30,
    minOrderAmount: 50,
    description: '最高可减 30 元',
    scope: 'ALL',
    combineWithOrderDiscount: true,
    combineWithCoupons: true,
    status: 'AVAILABLE',
    issuedAt: isoFromNow(-1),
    expiresAt: isoFromNow(7),
  },
  {
    id: 104,
    couponId: 4,
    couponName: '特价商品不可用券',
    calculationType: 'AMOUNT',
    discountValue: 5,
    description: '特价商品不参与优惠',
    scope: 'ALL',
    combineWithOrderDiscount: true,
    combineWithCoupons: true,
    status: 'AVAILABLE',
    issuedAt: isoFromNow(-1),
    expiresAt: isoFromNow(10),
  },
  {
    id: 105,
    couponId: 5,
    couponName: '已过期的优惠券',
    calculationType: 'AMOUNT',
    discountValue: 15,
    status: 'EXPIRED',
    issuedAt: isoFromNow(-60),
    expiresAt: isoFromNow(-30),
  },
  {
    id: 106,
    couponId: 6,
    couponName: '不可与订单优惠同享',
    calculationType: 'AMOUNT',
    discountValue: 8,
    scope: 'ALL',
    combineWithOrderDiscount: false,
    combineWithCoupons: true,
    status: 'AVAILABLE',
    issuedAt: isoFromNow(-1),
    expiresAt: isoFromNow(20),
  },
];

export const mockClaimableCoupons: CouponResponse[] = [
  {
    id: 7,
    name: '新人立减 5 元',
    description: '无门槛使用',
    calculationType: 'AMOUNT',
    discountValue: 5,
    scope: 'ALL',
    combineWithOrderDiscount: true,
    combineWithCoupons: true,
    validDays: 30,
    perCustomerLimit: 1,
    totalCount: 100,
    issuedCount: 20,
    isEnabled: true,
    startsAt: isoFromNow(-5),
    endsAt: isoFromNow(30),
  },
  {
    id: 8,
    name: '满 300 减 60',
    description: '大额订单专享',
    calculationType: 'AMOUNT',
    discountValue: 60,
    minOrderAmount: 300,
    scope: 'ALL',
    combineWithOrderDiscount: true,
    combineWithCoupons: false,
    validDays: 15,
    perCustomerLimit: 1,
    totalCount: 50,
    issuedCount: 49,
    isEnabled: true,
    startsAt: isoFromNow(-5),
    endsAt: isoFromNow(15),
  },
];

export function claimMockCoupon(couponId: number): number | null {
  const index = mockClaimableCoupons.findIndex((coupon) => coupon.id === couponId);
  if (index < 0) {
    return null;
  }
  const template = mockClaimableCoupons[index]!;
  const nextId = Math.max(1000, ...mockMyCoupons.map((coupon) => coupon.id ?? 0)) + 1;
  const validDays = template.validDays ?? 30;
  mockMyCoupons.unshift({
    id: nextId,
    couponId: template.id,
    couponName: template.name,
    calculationType: template.calculationType,
    discountValue: template.discountValue,
    maxDiscountAmount: template.maxDiscountAmount,
    minOrderAmount: template.minOrderAmount,
    description: template.description,
    scope: template.scope,
    combineWithOrderDiscount: template.combineWithOrderDiscount,
    combineWithCoupons: template.combineWithCoupons,
    status: 'AVAILABLE',
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + validDays * DAY_MS).toISOString(),
  });
  const limit = template.perCustomerLimit ?? 1;
  const ownedCount = mockMyCoupons.filter((coupon) => coupon.couponId === couponId).length;
  if (ownedCount >= limit) {
    mockClaimableCoupons.splice(index, 1);
  }
  return nextId;
}
