import type { CouponResponse, CustomerCouponResponse } from '@halo-dev/api-client';
import { alovaInst } from '@/utils/request';

const api = alovaInst;

export const couponApi = {
  /**
   * List customer coupons in the current user's wallet
   */
  getMyCoupons: () =>
    api.Get<CustomerCouponResponse[]>('/apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/-/mine'),

  /**
   * List coupons that the current customer can claim
   */
  getClaimableCoupons: () =>
    api.Get<CouponResponse[]>('/apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/-/claimable'),

  /**
   * Claim a coupon and return the created customer coupon ID
   */
  claimCoupon: (id: number) =>
    api.Post<number>(
      `/apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/${encodeURIComponent(String(id))}/claim`,
      {},
    ),
};
