import { defineMock } from '@alova/mock';
import { claimMockCoupon, mockClaimableCoupons, mockMyCoupons } from '@/mock/data/coupon';

export default defineMock({
  /**
   * Customer coupon wallet
   * GET /apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/-/mine
   */
  '[GET]/apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/-/mine': () => mockMyCoupons,

  /**
   * Claimable coupons
   * GET /apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/-/claimable
   */
  '[GET]/apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/-/claimable': () => mockClaimableCoupons,

  /**
   * Claim a coupon
   * POST /apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/{id}/claim
   */
  '[POST]/apis/uc.api.ecommerce.halo.run/v1alpha1/coupons/{id}/claim': ({ params }) => {
    const customerCouponId = claimMockCoupon(Number(params.id));
    if (customerCouponId == null) {
      return {
        status: 400,
        statusText: 'Bad Request',
        body: {
          type: 'problemDetail.ecommerce.coupon.notAvailable',
          title: 'Bad Request',
          detail: 'Coupon is not available.',
          status: 400,
        },
      };
    }
    return customerCouponId;
  },
});
