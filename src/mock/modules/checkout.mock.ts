import { defineMock } from '@alova/mock';
import { faker } from '@faker-js/faker/locale/zh_CN';
import type {
  CalculateResult,
  CheckoutContextResponse,
  CheckoutItemResponse,
  CouponDetail,
  CouponRejection,
  CustomerCouponResponse,
  MpCheckoutSubmitRequest,
  OrderCreateResponse,
  PaymentMethodPublicResponse,
  PrepareCheckoutRequest,
  UserAddressUpsertRequest,
} from '@halo-dev/api-client';
import type { HaloProblemDetail } from '@/types/api';
import {
  MOCK_VIRTUAL_VARIANT_ID,
  mockVirtualProduct,
  mockVirtualVariant,
} from '@/mock/data/virtual-product';
import { MOCK_COUPON_RULES, MOCK_DISCOUNTS, mockMyCoupons } from '@/mock/data/coupon';
import { getMockCartItemById } from './cart.mock';

/**
 * New orders created after checkout submission are stored in this map and read by order.mock.ts
 */
type CheckoutItemWithCartId = CheckoutItemResponse & {
  cartItemId?: number;
};

export interface MockCreatedOrder {
  orderCode: string;
  contextId?: string;
  subtotalAmount: number;
  shippingAmount: number;
  totalAmount: number;
  payableAmount: number;
  discountAmount?: number;
  couponDiscountAmount?: number;
  discountCode?: string;
  discountName?: string;
  appliedCoupons?: CouponDetail[];
  items: CheckoutItemResponse[];
  selectedAddressId?: number;
  customerNotes?: string;
  createdAt: string;
  paidAt?: string;
}

export const createdOrdersMap = new Map<string, MockCreatedOrder>();

interface MockSelection {
  customerCouponIds?: number[];
  discountCode?: string;
}

interface NormalizedMockSelection {
  customerCouponIds: number[];
  discountCode?: string;
}

interface MockDiscountResult {
  discountId?: number;
  discountName?: string;
  discountCode?: string;
  discountAmount: number;
}

interface MockCouponsResult {
  appliedCoupons: CouponDetail[];
  rejectedCoupons: CouponRejection[];
  couponDiscountAmount: number;
}

class MockCheckoutProblem extends Error {
  constructor(
    readonly type: string,
    readonly detail: string,
  ) {
    super(detail);
  }

  toResponse() {
    const body: HaloProblemDetail = {
      type: this.type,
      title: 'Bad Request',
      detail: this.detail,
      status: 400,
    };
    return { status: 400, statusText: 'Bad Request', body };
  }
}

function roundAmount(value: number): number {
  return Number(value.toFixed(2));
}

function normalizeMockSelection(selection?: MockSelection | null): NormalizedMockSelection {
  const ids: number[] = [];
  for (const id of selection?.customerCouponIds ?? []) {
    if (Number.isInteger(id) && id > 0 && !ids.includes(id)) {
      ids.push(id);
    }
  }
  const discountCode = selection?.discountCode?.trim();
  return {
    customerCouponIds: ids,
    ...(discountCode ? { discountCode } : {}),
  };
}

function getSelectionKey(selection?: MockSelection | null): string {
  const normalized = normalizeMockSelection(selection);
  return `${normalized.discountCode?.toUpperCase() ?? ''}|${normalized.customerCouponIds.join(',')}`;
}

function resolveMockDiscount(
  discountCode: string | undefined,
  saleSubtotal: number,
): MockDiscountResult {
  const normalizedCode = discountCode?.trim().toUpperCase();
  if (!normalizedCode) {
    return { discountAmount: 0 };
  }
  if (normalizedCode === 'EXPIRED') {
    throw new MockCheckoutProblem(
      'problemDetail.ecommerce.discount.expired',
      'Discount has expired.',
    );
  }
  if (normalizedCode === 'FUTURE') {
    throw new MockCheckoutProblem(
      'problemDetail.ecommerce.discount.notYetValid',
      'Discount is not yet valid.',
    );
  }
  if (normalizedCode === 'LIMITED') {
    throw new MockCheckoutProblem(
      'problemDetail.ecommerce.discount.usageLimitReached',
      'Discount usage limit has been reached.',
    );
  }

  const discount = MOCK_DISCOUNTS.find((item) => item.code === normalizedCode);
  if (!discount) {
    throw new MockCheckoutProblem(
      'problemDetail.ecommerce.discount.codeNotFound',
      'Discount code was not found.',
    );
  }
  if (saleSubtotal < discount.minOrderAmount) {
    throw new MockCheckoutProblem(
      'problemDetail.ecommerce.discount.minOrderAmountNotMet',
      'Minimum order amount is not met.',
    );
  }

  let discountAmount =
    discount.calculationType === 'PERCENTAGE'
      ? (saleSubtotal * discount.discountValue) / 100
      : discount.discountValue;
  if (
    discount.calculationType === 'PERCENTAGE' &&
    discount.maxDiscountAmount &&
    discount.maxDiscountAmount > 0
  ) {
    discountAmount = Math.min(discountAmount, discount.maxDiscountAmount);
  }
  discountAmount = roundAmount(Math.min(discountAmount, saleSubtotal));
  if (discountAmount <= 0) {
    return { discountAmount: 0 };
  }

  return {
    discountId: discount.id,
    discountCode: discount.code,
    discountName: discount.name,
    discountAmount,
  };
}

function calculateMockCouponAmount(
  coupon: CustomerCouponResponse,
  saleSubtotal: number,
  itemDetails: NonNullable<CalculateResult['itemDetails']>,
): number {
  const rule = MOCK_COUPON_RULES.find((item) => item.couponId === coupon.couponId);
  const qualifyingItems = itemDetails.filter(
    (item) => !(rule?.excludeSaleItems && (item.originalPrice ?? 0) > (item.salePrice ?? 0)),
  );
  const scopeSubtotal = roundAmount(
    qualifyingItems.reduce((sum, item) => sum + (item.saleSubtotal ?? 0), 0),
  );
  if (scopeSubtotal <= 0 || saleSubtotal <= 0) {
    return 0;
  }

  if (coupon.calculationType === 'PERCENTAGE') {
    const computed = (scopeSubtotal * (coupon.discountValue ?? 0)) / 100;
    const capped =
      coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0
        ? Math.min(computed, coupon.maxDiscountAmount)
        : computed;
    return roundAmount(Math.min(capped, scopeSubtotal));
  }
  return roundAmount(Math.min(coupon.discountValue ?? 0, scopeSubtotal));
}

function resolveMockCoupons(
  selection: MockSelection | undefined,
  saleSubtotal: number,
  discountAmount: number,
  itemDetails: NonNullable<CalculateResult['itemDetails']>,
): MockCouponsResult {
  const ids = normalizeMockSelection(selection).customerCouponIds;
  if (!ids.length) {
    return { appliedCoupons: [], rejectedCoupons: [], couponDiscountAmount: 0 };
  }

  const rejected: CouponRejection[] = [];
  const valid: CustomerCouponResponse[] = [];
  for (const id of ids) {
    const coupon = mockMyCoupons.find((item) => item.id === id);
    if (!coupon) {
      rejected.push({
        customerCouponId: id,
        reasonCode: 'notFound',
        reasonMessage: 'Coupon not found.',
      });
      continue;
    }
    if (coupon.status !== 'AVAILABLE') {
      rejected.push({
        customerCouponId: id,
        couponName: coupon.couponName,
        reasonCode: 'notAvailable',
        reasonMessage: 'Coupon is not available.',
      });
      continue;
    }
    const expiresAt = coupon.expiresAt ? Date.parse(coupon.expiresAt) : Number.NaN;
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      rejected.push({
        customerCouponId: id,
        couponName: coupon.couponName,
        reasonCode: 'couponExpired',
        reasonMessage: 'Coupon has expired.',
      });
      continue;
    }
    if ((coupon.minOrderAmount ?? 0) > saleSubtotal) {
      rejected.push({
        customerCouponId: id,
        couponName: coupon.couponName,
        reasonCode: 'minOrderAmountNotMet',
        reasonMessage: 'Minimum order amount is not met.',
      });
      continue;
    }
    if (discountAmount > 0 && coupon.combineWithOrderDiscount !== true) {
      rejected.push({
        customerCouponId: id,
        couponName: coupon.couponName,
        reasonCode: 'incompatibleWithDiscount',
        reasonMessage: 'Coupon cannot be combined with the current discount.',
      });
      continue;
    }
    valid.push(coupon);
  }

  let eligible = valid;
  if (valid.length > 1) {
    const nonCombinableIndex = valid.findIndex((coupon) => coupon.combineWithCoupons !== true);
    if (nonCombinableIndex >= 0) {
      const kept = valid[nonCombinableIndex]!;
      for (let index = 0; index < valid.length; index += 1) {
        if (index === nonCombinableIndex) {
          continue;
        }
        const coupon = valid[index]!;
        rejected.push({
          customerCouponId: coupon.id,
          couponName: coupon.couponName,
          reasonCode: 'incompatibleWithOtherCoupons',
          reasonMessage: 'Coupon cannot be combined with other coupons.',
        });
      }
      eligible = [kept];
    }
  }

  const appliedCoupons: CouponDetail[] = [];
  let remaining = Math.max(0, roundAmount(saleSubtotal - discountAmount));
  for (const coupon of eligible) {
    const amount = roundAmount(
      Math.min(calculateMockCouponAmount(coupon, saleSubtotal, itemDetails), remaining),
    );
    if (amount <= 0) {
      rejected.push({
        customerCouponId: coupon.id,
        couponName: coupon.couponName,
        reasonCode: 'noDiscount',
        reasonMessage: 'Coupon provides no discount for this order.',
      });
      continue;
    }
    appliedCoupons.push({
      customerCouponId: coupon.id,
      couponName: coupon.couponName,
      discountAmount: amount,
    });
    remaining = roundAmount(remaining - amount);
  }

  return {
    appliedCoupons,
    rejectedCoupons: rejected,
    couponDiscountAmount: roundAmount(
      appliedCoupons.reduce((sum, coupon) => sum + (coupon.discountAmount ?? 0), 0),
    ),
  };
}

function generateInlineUserAddress(): UserAddressUpsertRequest {
  return {
    firstName: faker.person.lastName(),
    lastName: faker.person.firstName(),
    contactPhone: `1${faker.string.numeric(10)}`,
    provinceCode: '440000',
    cityCode: '440100',
    districtCode: '440106',
    streetAddress: `${faker.location.street()}${faker.number.int({ min: 1, max: 999 })}号`,
  };
}

function generateCheckoutContext(
  contextId: string,
  source?: PrepareCheckoutRequest['source'],
  sourceItems?: PrepareCheckoutRequest['items'],
  selectedAddressId?: number,
  selection?: MockSelection,
): CheckoutContextResponse {
  const itemCount = Math.max(sourceItems?.length ?? 0, 1);
  const items: CheckoutItemWithCartId[] = Array.from({ length: itemCount }, (_, i) => {
    const sourceItem = sourceItems?.[i];
    const cartItem = source === 'CART' ? getMockCartItemById(sourceItem?.cartItemId) : undefined;
    if (
      sourceItem?.productVariantId === MOCK_VIRTUAL_VARIANT_ID ||
      cartItem?.productVariantId === MOCK_VIRTUAL_VARIANT_ID
    ) {
      return {
        cartItemId: sourceItem?.cartItemId,
        quantity: sourceItem?.quantity ?? cartItem?.quantity ?? 1,
        price: mockVirtualVariant.price,
        product: mockVirtualProduct,
        productVariant: mockVirtualVariant,
      };
    }
    const price = Number(faker.commerce.price({ min: 29.9, max: 599 }));
    const item: CheckoutItemWithCartId = {
      quantity: faker.number.int({ min: 1, max: 3 }),
      price,
      product: {
        id: i + 1,
        title: faker.helpers.arrayElement([
          '2024新款法式复古碎花连衣裙中长款收腰显瘦气质长裙',
          '日系简约纯棉透气防晒外套男女同款休闲夹克',
          '高腰显瘦牛仔裤女直筒宽松小个子九分裤',
          '复古港风格子西装外套女小个子英伦风',
          '软糯奶fufu针织毛衣女秋冬宽松慵懒风',
        ]),
        coverImageUrl: faker.image.urlPicsumPhotos({ width: 300, height: 300 }),
        status: 'PUBLISHED',
        productType: 'PHYSICAL',
        minPrice: price,
        maxPrice: price,
      },
      productVariant: {
        id: (i + 1) * 10 + 1,
        productId: i + 1,
        price,
        stock: faker.number.int({ min: 10, max: 200 }),
        status: 'PUBLISHED',
        specValues: [
          {
            specId: 'color',
            name: '颜色',
            value: faker.helpers.arrayElement(['米白色', '象牙白', '浅粉色', '天蓝色', '卡其色']),
          },
          {
            specId: 'size',
            name: '尺码',
            value: faker.helpers.arrayElement(['S', 'M', 'L', 'XL']),
          },
        ],
        imageUrl: faker.image.urlPicsumPhotos({ width: 200, height: 200 }),
      },
    };
    if (source === 'CART') {
      item.cartItemId = sourceItems?.[i]?.cartItemId;
      item.quantity = sourceItems?.[i]?.quantity ?? item.quantity;
    } else if (source === 'BUY_NOW') {
      item.quantity = sourceItems?.[i]?.quantity ?? item.quantity;
    }
    return item;
  });

  const itemDetails: NonNullable<CalculateResult['itemDetails']> = items.map((item) => {
    const originalPrice = roundAmount((item.price ?? 0) * 1.25);
    const salePrice = item.price ?? 0;
    const quantity = item.quantity ?? 1;
    return {
      productId: item.product?.id,
      productVariantId: item.productVariant?.id,
      quantity,
      originalPrice,
      salePrice,
      originalSubtotal: roundAmount(originalPrice * quantity),
      saleSubtotal: roundAmount(salePrice * quantity),
      discountAmount: roundAmount((originalPrice - salePrice) * quantity),
    };
  });
  const originalTotalAmount = roundAmount(
    itemDetails.reduce((sum, item) => sum + (item.originalSubtotal ?? 0), 0),
  );
  const saleTotalAmount = roundAmount(
    itemDetails.reduce((sum, item) => sum + (item.saleSubtotal ?? 0), 0),
  );
  // Free shipping for orders over 99 yuan
  const isShippingRequired = items.some((item) => item.productVariant?.shippingRequired !== false);
  const shippingFee = !isShippingRequired || saleTotalAmount >= 99 ? 0 : 10;
  const totalDiscountAmount = roundAmount(originalTotalAmount - saleTotalAmount);
  const discountResult = resolveMockDiscount(selection?.discountCode, saleTotalAmount);
  const couponResult = resolveMockCoupons(
    selection,
    saleTotalAmount,
    discountResult.discountAmount,
    itemDetails,
  );
  const payableAmount = roundAmount(
    Math.max(
      0,
      saleTotalAmount +
        shippingFee -
        discountResult.discountAmount -
        couponResult.couponDiscountAmount,
    ),
  );
  const userAddress =
    isShippingRequired && !selectedAddressId ? generateInlineUserAddress() : undefined;
  const shippingPending = isShippingRequired && !selectedAddressId && !userAddress;

  const calculateResult: CalculateResult = {
    originalTotalAmount,
    saleTotalAmount,
    shippingFeeAmount: shippingFee,
    shippingPending,
    totalDiscountAmount,
    discountAmount: discountResult.discountAmount,
    ...(discountResult.discountId != null ? { discountId: discountResult.discountId } : {}),
    ...(discountResult.discountName ? { discountName: discountResult.discountName } : {}),
    ...(discountResult.discountCode ? { discountCode: discountResult.discountCode } : {}),
    couponDiscountAmount: couponResult.couponDiscountAmount,
    appliedCoupons: couponResult.appliedCoupons,
    rejectedCoupons: couponResult.rejectedCoupons,
    payableAmount,
    itemDetails,
    shippingDetails:
      shippingFee > 0
        ? [
            {
              shippingProfileId: 1,
              shippingProfileName: '标准快递',
              shippingZoneId: 1,
              shippingZoneName: '全国',
              shippingFee,
            },
          ]
        : [],
  };

  const paymentMethods: PaymentMethodPublicResponse[] = [
    {
      id: 1,
      name: '微信支付',
      provider: 'WECHAT_PAY',
      enabled: true,
    },
    {
      id: 2,
      name: '支付宝',
      provider: 'ALIPAY',
      enabled: true,
    },
    {
      id: 3,
      name: '银联支付',
      provider: 'BANK_TRANSFER',
      enabled: true,
    },
  ];

  return {
    id: contextId,
    isShippingRequired,
    items,
    calculateResult,
    availablePaymentMethods: paymentMethods,
    selectedAddressId,
    userAddress,
    source: source ?? (contextId.startsWith('buynow_') ? 'BUY_NOW' : 'CART'),
  };
}

// Generate a unique order number (timestamp + random suffix)
function generateOrderCode(): string {
  const ts = Date.now().toString().slice(-10);
  const rand = faker.string.numeric(4);
  return `ORD${ts}${rand}`;
}

const contextCache = new Map<string, CheckoutContextResponse>();
const contextSelectionKeys = new Map<string, string>();

function getSubmitItemsKey(items?: MpCheckoutSubmitRequest['items']): string {
  return (items ?? [])
    .map((item) => `${item.cartItemId ?? item.productVariantId ?? 'x'}:${item.quantity ?? 1}`)
    .sort()
    .join('|');
}

function resolveContextBySubmitPayload(payload: MpCheckoutSubmitRequest): CheckoutContextResponse {
  const submitItemsKey = getSubmitItemsKey(payload.items);
  const selection = {
    customerCouponIds: payload.customerCouponIds,
    discountCode: payload.discountCode,
  };
  const selectionKey = getSelectionKey(selection);
  let matched: CheckoutContextResponse | undefined;
  for (const ctx of contextCache.values()) {
    if ((ctx.source ?? 'CART') !== payload.source) {
      continue;
    }
    if (contextSelectionKeys.get(ctx.id ?? '') !== selectionKey) {
      continue;
    }
    const ctxItemsKey = getSubmitItemsKey(
      (ctx.items ?? []).map((item) => ({
        cartItemId: (item as CheckoutItemWithCartId).cartItemId,
        productVariantId: item.productVariant?.id,
        quantity: item.quantity ?? 1,
      })),
    );
    if (ctxItemsKey === submitItemsKey) {
      matched = ctx;
    }
  }
  return (
    matched ??
    generateCheckoutContext(
      faker.string.uuid(),
      payload.source,
      payload.items,
      payload.selectedAddressId,
      selection,
    )
  );
}

export default defineMock({
  /**
   * Prepare the checkout context
   * POST /apis/mp.api.ecommerce.halo.run/v1alpha1/checkout/-/prepare
   *
   * Cart source: body.source='CART', body.items=[{ cartItemId, quantity }]
   * Buy now: body.source='BUY_NOW', body.items=[{ productVariantId, quantity }]
   */
  '[POST]/apis/mp.api.ecommerce.halo.run/v1alpha1/checkout/-/prepare': ({ data }) => {
    const body = data as PrepareCheckoutRequest;
    const contextId = faker.string.uuid();
    const selection = {
      customerCouponIds: body.customerCouponIds,
      discountCode: body.discountCode,
    };
    try {
      const context = generateCheckoutContext(
        contextId,
        body.source,
        body.items,
        body.selectedAddressId,
        selection,
      );
      contextCache.set(contextId, context);
      contextSelectionKeys.set(contextId, getSelectionKey(selection));
      return context;
    } catch (error) {
      if (error instanceof MockCheckoutProblem) {
        return error.toResponse();
      }
      throw error;
    }
  },

  /**
   * Submit checkout from Mini Program (client submits the full checkout payload) -> create order
   * POST /apis/mp.api.ecommerce.halo.run/v1alpha1/checkout/-/submit
   */
  '[POST]/apis/mp.api.ecommerce.halo.run/v1alpha1/checkout/-/submit': ({ data }) => {
    const body = data as MpCheckoutSubmitRequest;
    try {
      const context = resolveContextBySubmitPayload(body);
      const orderCode = generateOrderCode();
      const calculated = context.calculateResult;

      // Store the new order in the shared map (read by order.mock.ts)
      createdOrdersMap.set(orderCode, {
        orderCode,
        contextId: context.id,
        subtotalAmount: calculated?.saleTotalAmount ?? 0,
        shippingAmount: calculated?.shippingFeeAmount ?? 0,
        totalAmount: calculated?.payableAmount ?? 0,
        payableAmount: calculated?.payableAmount ?? 0,
        discountAmount: calculated?.discountAmount ?? 0,
        couponDiscountAmount: calculated?.couponDiscountAmount ?? 0,
        discountCode: calculated?.discountCode,
        discountName: calculated?.discountName,
        appliedCoupons: calculated?.appliedCoupons ?? [],
        items: context.items ?? [],
        selectedAddressId: body.selectedAddressId,
        customerNotes: body.customerNotes,
        createdAt: new Date().toISOString(),
      });

      // Return a standard checkout response
      return {
        order: {
          orderCode,
        },
      } satisfies OrderCreateResponse;
    } catch (error) {
      if (error instanceof MockCheckoutProblem) {
        return error.toResponse();
      }
      throw error;
    }
  },
});
