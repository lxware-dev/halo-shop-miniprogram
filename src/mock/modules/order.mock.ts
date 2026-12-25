import { defineMock } from '@alova/mock';
import { faker } from '@faker-js/faker/locale/zh_CN';
import type {
  OrderResponse,
  OrderItemResponse,
  OrderShippingAddress,
  CustomerResponse,
  ProductVariantSnapshot,
  PaymentMethodPublicResponse,
  FulfillmentUcResponse,
  RefundCreateRequest,
  RefundUcResponse,
} from '@halo-dev/api-client';
import {
  FulfillmentUcResponseStatusEnum,
  FulfillmentUcResponseTypeEnum,
} from '@halo-dev/api-client';
import type { PageResponse } from '@/types/api';
import { createdOrdersMap } from './checkout.mock';
import { MOCK_VIRTUAL_VARIANT_ID } from '@/mock/data/virtual-product';

function generateShippingAddress(): OrderShippingAddress {
  return {
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    contactPhone: `1${faker.string.numeric(10)}`,
    province: faker.helpers.arrayElement(['广东省', '北京市', '上海市', '浙江省', '江苏省']),
    provinceCode: faker.string.numeric(6),
    city: faker.helpers.arrayElement(['广州市', '深圳市', '杭州市', '南京市', '苏州市']),
    cityCode: faker.string.numeric(6),
    district: faker.helpers.arrayElement(['天河区', '福田区', '西湖区', '玄武区', '姑苏区']),
    districtCode: faker.string.numeric(6),
    streetAddress: `${faker.location.street()}${faker.number.int({ min: 1, max: 999 })}号`,
  };
}

function generateOrderItem(productId: number, shippingRequired: boolean): OrderItemResponse {
  const price = Number(faker.commerce.price({ min: 29.9, max: 599 }));
  const quantity = faker.number.int({ min: 1, max: 3 });
  const variantSnapshot: ProductVariantSnapshot = {
    productVariantId: productId * 10 + 1,
    skuCode: `SKU-${productId}-1`,
    imageUrl: faker.image.urlPicsumPhotos({ width: 200, height: 200 }),
    shippingRequired,
    specValues: [
      {
        specId: 'color',
        name: '颜色',
        value: faker.helpers.arrayElement(['黑色', '白色', '米白色', '卡其色']),
      },
      {
        specId: 'size',
        name: '尺码',
        value: faker.helpers.arrayElement(['S', 'M', 'L', 'XL']),
      },
    ],
    weightG: faker.number.int({ min: 100, max: 2000 }),
  };

  return {
    productId,
    productVariantId: productId * 10 + 1,
    itemTitle: faker.helpers.arrayElement([
      '2024新款法式复古碎花连衣裙中长款收腰显瘦气质长裙',
      '日系简约纯棉透气防晒外套男女同款休闲夹克',
      '高腰显瘦牛仔裤女直筒宽松小个子九分裤',
      '复古港风格子西装外套女小个子英伦风',
      '软糯奶fufu针织毛衣女秋冬宽松慵懒风',
    ]),
    itemImageUrl: faker.image.urlPicsumPhotos({ width: 200, height: 200 }),
    unitPrice: price,
    quantity,
    productVariantSnapshot: variantSnapshot,
    fulfilledQuantity: 0,
    refundedQuantity: 0,
  };
}

const PAYMENT_STATUSES = ['PENDING', 'PAID', 'REFUNDED', 'FAILED', 'CANCELLED'] as const;
const FULFILLMENT_STATUSES = ['PENDING', 'PROCESSING', 'FULFILLED'] as const;
const ORDER_STATUSES = ['OPEN', 'ARCHIVED', 'CANCELLED'] as const;

function generateOrder(index: number): OrderResponse {
  const orderRequiresShipping = faker.datatype.boolean();
  const items = Array.from({ length: faker.number.int({ min: 1, max: 3 }) }, (_, i) =>
    generateOrderItem(i + 1, orderRequiresShipping),
  );
  const saleTotalAmount = items.reduce(
    (sum, item) => sum + (item.unitPrice ?? 0) * (item.quantity ?? 1),
    0,
  );
  const shippingFee = orderRequiresShipping && saleTotalAmount < 99 ? 10 : 0;
  const totalAmount = Number((saleTotalAmount + shippingFee).toFixed(2));
  const paymentStatus = faker.helpers.arrayElement(PAYMENT_STATUSES);
  const fulfillmentStatus =
    paymentStatus === 'PAID' && orderRequiresShipping
      ? faker.helpers.arrayElement(FULFILLMENT_STATUSES)
      : 'PENDING';
  const customer: CustomerResponse = {
    id: 1,
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    phone: `1${faker.string.numeric(10)}`,
    email: faker.internet.email(),
    status: 'ACTIVE',
    type: 'USER',
    ordersCount: faker.number.int({ min: 1, max: 50 }),
    totalSpent: faker.number.float({ min: 100, max: 50000, fractionDigits: 2 }),
  };

  return {
    orderCode: `ORD${Date.now()}${String(index).padStart(4, '0')}`,
    status: faker.helpers.arrayElement(ORDER_STATUSES),
    paymentStatus,
    fulfillmentStatus,
    refundStatus: 'NONE',
    subtotalAmount: Number(saleTotalAmount.toFixed(2)),
    shippingAmount: shippingFee,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: Number(totalAmount.toFixed(2)),
    items,
    shippingAddress: orderRequiresShipping ? generateShippingAddress() : undefined,
    customer,
    customerNotes: faker.datatype.boolean() ? faker.lorem.sentence() : undefined,
    createdAt: faker.date.recent({ days: 90 }).toISOString(),
    updatedAt: faker.date.recent({ days: 30 }).toISOString(),
    paidAt: paymentStatus === 'PAID' ? faker.date.recent({ days: 60 }).toISOString() : undefined,
  };
}

function requiresShipping(order: OrderResponse): boolean {
  const items = order.items ?? [];
  if (!items.length) {
    return false;
  }
  return items.some((item) => item.productVariantSnapshot?.shippingRequired !== false);
}

/**
 * Pre-generated historical orders (fixed list)
 */
const HISTORICAL_ORDERS = Array.from({ length: 15 }, (_, i) => generateOrder(i + 1));
const cancelledOrderTimes = new Map<string, string>();
const paidOrderTimes = new Map<string, string>();
const CANCELLATION_ORDERS: OrderResponse[] = [
  {
    ...generateOrder(101),
    orderCode: 'MOCK-PENDING-PAYMENT',
    status: 'OPEN',
    paymentStatus: 'PENDING',
    fulfillmentStatus: 'PENDING',
    paidAt: undefined,
  },
  {
    ...generateOrder(102),
    orderCode: 'MOCK-AUTHORIZING-PAYMENT',
    status: 'OPEN',
    paymentStatus: 'AUTHORIZING',
    fulfillmentStatus: 'PENDING',
    paidAt: undefined,
  },
  {
    ...generateOrder(103),
    orderCode: 'MOCK-PAID',
    status: 'OPEN',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'PENDING',
    paidAt: new Date().toISOString(),
  },
];

const REFUNDABLE_ITEM: OrderItemResponse = {
  productId: 911,
  productVariantId: 9111,
  itemTitle: '示例退款商品',
  unitPrice: 99,
  quantity: 1,
  fulfilledQuantity: 0,
  refundedQuantity: 0,
  productVariantSnapshot: { productVariantId: 9111, shippingRequired: true },
};

const REFUND_ORDERS: OrderResponse[] = [
  {
    orderCode: 'MOCK-REFUND-REQUESTED',
    status: 'OPEN',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'PENDING',
    refundStatus: 'REQUESTED',
    subtotalAmount: 99,
    shippingAmount: 0,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 99,
    items: [REFUNDABLE_ITEM],
    shippingAddress: generateShippingAddress(),
    createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    paidAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  },
  {
    orderCode: 'MOCK-REFUNDED',
    status: 'OPEN',
    paymentStatus: 'REFUNDED',
    fulfillmentStatus: 'PENDING',
    refundStatus: 'FULL',
    subtotalAmount: 99,
    shippingAmount: 0,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 99,
    items: [{ ...REFUNDABLE_ITEM, refundedQuantity: 1 }],
    shippingAddress: generateShippingAddress(),
    createdAt: new Date(Date.now() - 3 * 24 * 3600_000).toISOString(),
    paidAt: new Date(Date.now() - 3 * 24 * 3600_000).toISOString(),
  },
];

const refundRecords = new Map<string, RefundUcResponse[]>([
  [
    'MOCK-REFUND-REQUESTED',
    [
      {
        refundCode: 'REF-MOCK-REQUESTED',
        orderCode: 'MOCK-REFUND-REQUESTED',
        status: 'REQUESTED',
        totalAmount: 99,
        reason: '不想要了',
        requestedAt: new Date(Date.now() - 3600_000).toISOString(),
      },
    ],
  ],
  [
    'MOCK-REFUNDED',
    [
      {
        refundCode: 'REF-MOCK-COMPLETED',
        orderCode: 'MOCK-REFUNDED',
        status: 'COMPLETED',
        totalAmount: 99,
        reason: '商品缺货',
        requestedAt: new Date(Date.now() - 2 * 24 * 3600_000).toISOString(),
        completedAt: new Date(Date.now() - 24 * 3600_000).toISOString(),
        adminNotes: '已原路退回',
      },
    ],
  ],
]);
const refundStatusOverrides = new Map<string, NonNullable<OrderResponse['refundStatus']>>();

const VIRTUAL_ITEM: OrderItemResponse = {
  productId: 901,
  productVariantId: 9011,
  itemTitle: '数字设计素材包',
  itemImageUrl: faker.image.urlPicsumPhotos({ width: 200, height: 200 }),
  unitPrice: 59,
  quantity: 2,
  fulfilledQuantity: 2,
  refundedQuantity: 0,
  productVariantSnapshot: {
    productVariantId: 9011,
    shippingRequired: false,
    specValues: [],
  },
};

const SHIPPING_ITEM: OrderItemResponse = {
  productId: 902,
  productVariantId: 9021,
  itemTitle: '示例实物商品',
  unitPrice: 120,
  quantity: 2,
  fulfilledQuantity: 2,
  refundedQuantity: 0,
  productVariantSnapshot: { productVariantId: 9021, shippingRequired: true },
};

const VIRTUAL_ORDERS: OrderResponse[] = [
  {
    orderCode: 'MOCK-VIRTUAL-COMPLETE',
    status: 'OPEN',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'FULFILLED',
    refundStatus: 'NONE',
    subtotalAmount: 118,
    shippingAmount: 0,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 118,
    items: [VIRTUAL_ITEM],
    createdAt: new Date().toISOString(),
    paidAt: new Date().toISOString(),
  },
  {
    orderCode: 'MOCK-VIRTUAL-PROCESSING',
    status: 'OPEN',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'PROCESSING',
    refundStatus: 'NONE',
    subtotalAmount: 59,
    shippingAmount: 0,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 59,
    items: [{ ...VIRTUAL_ITEM, quantity: 1, fulfilledQuantity: 0 }],
    createdAt: new Date().toISOString(),
    paidAt: new Date().toISOString(),
  },
  {
    orderCode: 'MOCK-VIRTUAL-UNPAID',
    status: 'OPEN',
    paymentStatus: 'PENDING',
    fulfillmentStatus: 'PENDING',
    refundStatus: 'NONE',
    subtotalAmount: 59,
    shippingAmount: 0,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 59,
    items: [{ ...VIRTUAL_ITEM, quantity: 1, fulfilledQuantity: 0 }],
    createdAt: new Date().toISOString(),
  },
  {
    orderCode: 'MOCK-SPLIT-SHIPPING',
    status: 'OPEN',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'FULFILLED',
    refundStatus: 'NONE',
    subtotalAmount: 240,
    shippingAmount: 0,
    discountAmount: 0,
    couponDiscountAmount: 0,
    totalAmount: 240,
    items: [SHIPPING_ITEM],
    shippingAddress: generateShippingAddress(),
    createdAt: new Date().toISOString(),
    paidAt: new Date().toISOString(),
  },
];

function getAllOrders(): OrderResponse[] {
  const newOrders: OrderResponse[] = Array.from(createdOrdersMap.values(), (mock) => {
    const customer: CustomerResponse = {
      id: 1,
      firstName: '前',
      lastName: '当',
      phone: '13800000000',
      status: 'ACTIVE',
      type: 'USER',
    };
    const items: OrderItemResponse[] = mock.items.map((item) => ({
      productId: item.product?.id,
      productVariantId: item.productVariant?.id,
      itemTitle: item.product?.title ?? '商品',
      itemImageUrl: item.productVariant?.imageUrl ?? item.product?.coverImageUrl,
      unitPrice: item.price,
      quantity: item.quantity,
      productVariantSnapshot: {
        productVariantId: item.productVariant?.id,
        imageUrl: item.productVariant?.imageUrl,
        specValues: item.productVariant?.specValues ?? [],
        shippingRequired: item.productVariant?.shippingRequired ?? true,
      },
      fulfilledQuantity:
        mock.paidAt && item.productVariant?.shippingRequired === false ? item.quantity : 0,
      refundedQuantity: 0,
    }));

    return {
      orderCode: mock.orderCode,
      status: 'OPEN',
      paymentStatus: mock.paidAt ? 'PAID' : 'PENDING',
      fulfillmentStatus: mock.paidAt
        ? items.some((item) => item.productVariantSnapshot?.shippingRequired)
          ? 'PROCESSING'
          : 'FULFILLED'
        : 'PENDING',
      refundStatus: 'NONE',
      subtotalAmount: mock.subtotalAmount,
      shippingAmount: mock.shippingAmount,
      discountAmount: 0,
      couponDiscountAmount: 0,
      totalAmount: mock.payableAmount,
      items,
      shippingAddress: items.some((item) => item.productVariantSnapshot?.shippingRequired)
        ? generateShippingAddress()
        : undefined,
      customer,
      createdAt: mock.createdAt,
      updatedAt: mock.paidAt ?? mock.createdAt,
      paidAt: mock.paidAt,
    };
  });

  // Latest orders appear first
  return [
    ...newOrders.reverse(),
    ...VIRTUAL_ORDERS,
    ...REFUND_ORDERS,
    ...CANCELLATION_ORDERS,
    ...HISTORICAL_ORDERS,
  ].map((order) => {
    const code = order.orderCode ?? '';
    const cancelledAt = cancelledOrderTimes.get(code);
    let next = order;
    if (cancelledAt) {
      next = { ...next, status: 'CANCELLED', paymentStatus: 'CANCELLED', updatedAt: cancelledAt };
    } else {
      const paidAt = paidOrderTimes.get(code);
      if (paidAt) {
        next = { ...next, paymentStatus: 'PAID', paidAt, updatedAt: paidAt };
      }
    }

    const refundStatus = refundStatusOverrides.get(code) ?? next.refundStatus ?? 'NONE';
    const paidTime = next.paidAt ? Date.parse(next.paidAt) : Number.NaN;
    const refundDeadlineAt = Number.isFinite(paidTime)
      ? new Date(paidTime + 7 * 24 * 3600_000).toISOString()
      : undefined;
    const canRequestRefund =
      refundStatus === 'NONE' &&
      next.status === 'OPEN' &&
      next.paymentStatus === 'PAID' &&
      next.fulfillmentStatus === 'PENDING' &&
      (!refundDeadlineAt || Date.parse(refundDeadlineAt) > Date.now());
    return { ...next, refundStatus, refundDeadlineAt, canRequestRefund };
  });
}

/**
 * Payment session status store
 * sessionCode -> status (the first query returns PENDING, and the second returns the final result)
 */
const sessionStatusMap = new Map<
  string,
  { orderCode: string; status: string; queryCount: number; finalStatus: 'SUCCESS' | 'FAILED' }
>();

export default defineMock({
  /**
   * Paginated order list
   * GET /apis/uc.api.ecommerce.halo.run/v1alpha1/orders
   */
  '[GET]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders': ({ query }) => {
    const page = Number(query?.page ?? 0);
    const size = Number(query?.size ?? 10);
    const paymentStatuses = query?.paymentStatuses as string[] | undefined;
    const fulfillmentStatuses = query?.fulfillmentStatuses as string[] | undefined;
    const statuses = query?.statuses as string[] | undefined;

    let filtered = getAllOrders();
    if (paymentStatuses?.length) {
      filtered = filtered.filter((o) => paymentStatuses.includes(o.paymentStatus ?? ''));
    }
    if (fulfillmentStatuses?.length) {
      filtered = filtered.filter((o) => fulfillmentStatuses.includes(o.fulfillmentStatus ?? ''));
    }
    if (statuses?.length) {
      filtered = filtered.filter((o) => statuses.includes(o.status ?? ''));
    }

    const total = filtered.length;
    const content = filtered.slice(page * size, (page + 1) * size);

    return {
      content,
      totalElements: total,
      totalPages: Math.ceil(total / size),
      number: page,
      size,
      first: page === 0,
      last: page >= Math.ceil(total / size) - 1,
      empty: content.length === 0,
      numberOfElements: content.length,
    } satisfies PageResponse<OrderResponse>;
  },

  /**
   * Order details
   * GET /apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}
   */
  '[GET]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}': ({ params }) => {
    const all = getAllOrders();
    return all.find((o) => o.orderCode === params.orderCode) ?? all[0];
  },

  /**
   * Refund records for the current user's order
   * GET /apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/refunds
   */
  '[GET]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/refunds': ({ params }) => {
    return refundRecords.get(params.orderCode) ?? [];
  },

  /**
   * Request a whole-order refund before shipment
   * POST /apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/refunds
   */
  '[POST]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/refunds': ({
    params,
    data,
  }) => {
    const order = getAllOrders().find((item) => item.orderCode === params.orderCode);
    if (!order) {
      throw Object.assign(new Error('订单不存在'), { status: 404, title: 'Not Found' });
    }
    if (!order.canRequestRefund) {
      throw Object.assign(new Error('当前订单不支持申请退款'), {
        status: 400,
        title: 'Bad Request',
      });
    }
    const reason = (data as RefundCreateRequest | undefined)?.reason?.trim();
    if (reason && reason.length > 500) {
      throw Object.assign(new Error('退款原因不能超过 500 字'), {
        status: 400,
        title: 'Bad Request',
      });
    }
    const record: RefundUcResponse = {
      refundCode: `REF${Date.now()}`,
      orderCode: order.orderCode ?? params.orderCode,
      status: 'REQUESTED',
      totalAmount: order.totalAmount ?? 0,
      reason: reason || undefined,
      requestedAt: new Date().toISOString(),
    };
    refundRecords.set(params.orderCode, [record, ...(refundRecords.get(params.orderCode) ?? [])]);
    refundStatusOverrides.set(params.orderCode, 'REQUESTED');
    return record;
  },

  '[POST]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/cancel': ({ params }) => {
    const order = getAllOrders().find((item) => item.orderCode === params.orderCode);
    if (!order) {
      throw Object.assign(new Error('订单不存在'), { status: 400, title: 'Bad Request' });
    }
    if (
      order.status !== 'OPEN' ||
      (order.paymentStatus !== 'PENDING' && order.paymentStatus !== 'AUTHORIZING')
    ) {
      throw Object.assign(new Error('仅未支付的订单可以取消'), {
        status: 400,
        title: 'Bad Request',
      });
    }
    cancelledOrderTimes.set(params.orderCode, new Date().toISOString());
    for (const session of sessionStatusMap.values()) {
      if (session.orderCode === params.orderCode && session.status === 'PENDING') {
        session.status = 'CANCELLED';
      }
    }
    return null;
  },

  /**
   * Order fulfillment info
   * GET /apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/fulfillments
   */
  '[GET]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/fulfillments': ({ params }) => {
    const created = createdOrdersMap.get(params.orderCode);
    if (
      created?.paidAt &&
      created.items.some((item) => item.productVariant?.id === MOCK_VIRTUAL_VARIANT_ID)
    ) {
      const virtualItems =
        getAllOrders()
          .find((order) => order.orderCode === params.orderCode)
          ?.items?.filter((item) => item.productVariantId === MOCK_VIRTUAL_VARIANT_ID) ?? [];
      return [
        {
          type: FulfillmentUcResponseTypeEnum.Virtual,
          status: FulfillmentUcResponseStatusEnum.Completed,
          completedAt: created.paidAt,
          items: virtualItems.map((orderItem) => ({
            orderItem,
            quantity: orderItem.quantity,
            instructions: '复制卡密后，在商品说明中的激活页面兑换。',
            cdks: Array.from({ length: orderItem.quantity ?? 1 }, (_, index) => ({
              code: `MOCK-${params.orderCode}-${index + 1}`,
              secret: 'MOCK-SECRET',
              status: 'SOLD' as const,
            })),
            digitalResources: [
              {
                publicId: `mock-resource-${params.orderCode}`,
                resourceName: '在线资源链接',
                resourceType: 'STATIC_URL' as const,
                resourceUrl: 'https://example.com/',
              },
            ],
          })),
        },
      ] satisfies FulfillmentUcResponse[];
    }
    if (params.orderCode === 'MOCK-SPLIT-SHIPPING') {
      return [
        {
          type: FulfillmentUcResponseTypeEnum.Shipping,
          status: FulfillmentUcResponseStatusEnum.Shipped,
          items: [{ orderItem: SHIPPING_ITEM, quantity: 1 }],
          labels: [{ carrier: '顺丰速运', trackingNumber: 'SF1234567890' }],
        },
        {
          type: FulfillmentUcResponseTypeEnum.Shipping,
          status: FulfillmentUcResponseStatusEnum.Shipped,
          items: [{ orderItem: SHIPPING_ITEM, quantity: 1 }],
          labels: [{ carrier: '中通快递', trackingNumber: 'ZT1234567890' }],
        },
      ] satisfies FulfillmentUcResponse[];
    }
    if (params.orderCode === 'MOCK-VIRTUAL-COMPLETE') {
      const repeatedCard = {
        code: 'HALO-DIGITAL-001',
        secret: 'DEMO-SECRET-001',
        status: 'SOLD' as const,
      };
      return [
        {
          type: FulfillmentUcResponseTypeEnum.Virtual,
          status: FulfillmentUcResponseStatusEnum.Completed,
          completedAt: new Date().toISOString(),
          items: [
            {
              orderItem: VIRTUAL_ITEM,
              quantity: 1,
              instructions: '复制卡密后，在商品说明中的激活页面兑换。',
              cdks: [repeatedCard],
            },
          ],
        },
        {
          type: FulfillmentUcResponseTypeEnum.Virtual,
          status: FulfillmentUcResponseStatusEnum.Completed,
          completedAt: new Date().toISOString(),
          items: [
            {
              orderItem: VIRTUAL_ITEM,
              quantity: 1,
              instructions: '第二份资源已交付。',
              cdks: [
                repeatedCard,
                { code: 'HALO-DIGITAL-002', secret: 'DEMO-SECRET-002', status: 'SOLD' },
              ],
              digitalResources: [
                {
                  publicId: 'mock-digital-file-001',
                  resourceName: '设计素材包.pdf',
                  resourceType: 'ATTACHMENT',
                },
                {
                  publicId: 'mock-digital-link-001',
                  resourceName: '在线资源链接',
                  resourceType: 'STATIC_URL',
                  resourceUrl: 'https://example.com/downloads/design-kit',
                },
              ],
            },
          ],
        },
      ] satisfies FulfillmentUcResponse[];
    }
    if (params.orderCode === 'MOCK-VIRTUAL-PROCESSING') {
      return [
        {
          type: FulfillmentUcResponseTypeEnum.Virtual,
          status: FulfillmentUcResponseStatusEnum.Failed,
          items: [{ orderItem: VIRTUAL_ITEM, quantity: 1 }],
        },
        {
          type: FulfillmentUcResponseTypeEnum.Virtual,
          status: FulfillmentUcResponseStatusEnum.Processing,
          items: [{ orderItem: VIRTUAL_ITEM, quantity: 1 }],
        },
      ] satisfies FulfillmentUcResponse[];
    }
    const all = getAllOrders();
    const order = all.find((o) => o.orderCode === params.orderCode);
    // Non-physical or unpaid orders have no fulfillment info
    if (
      !order ||
      order.paymentStatus !== 'PAID' ||
      order.fulfillmentStatus === 'PENDING' ||
      !requiresShipping(order)
    ) {
      return [];
    }
    return [
      {
        status: FulfillmentUcResponseStatusEnum.Shipped,
        type: FulfillmentUcResponseTypeEnum.Shipping,
        items: (order.items ?? []).map((orderItem) => ({
          orderItem,
          quantity: orderItem.quantity,
        })),
        labels: [
          {
            trackingNumber: `MOCK-${params.orderCode}`,
            status: 'SHIPPED',
            shippedAt: order.updatedAt,
            carrier: faker.helpers.arrayElement(['顺丰速运', '中通快递', '圆通速递', '韵达快递']),
          },
        ],
      } satisfies FulfillmentUcResponse,
    ];
  },

  /**
   * Available payment methods for an order
   * GET /apis/mp.api.ecommerce.halo.run/v1alpha1/payment-methods
   */
  '[GET]/apis/mp.api.ecommerce.halo.run/v1alpha1/payment-methods': () => {
    return [
      {
        enabled: true,
        icon: 'logo-wechatpay',
        id: 1,
        name: '微信支付',
        provider: 'WECHAT_PAY',
        providerDisplayName: '微信支付',
        providerIconUrl: '',
        scene: 'MINI_PROGRAM',
      },
    ] satisfies PaymentMethodPublicResponse[];
  },

  /**
   * Initiate order payment
   * In mock mode, if package.prepay_id starts with mock_, the frontend skips uni.requestPayment and enters polling directly.
   * POST /apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/initiate-payment
   */
  '[POST]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/initiate-payment': ({
    params,
  }) => {
    const order = getAllOrders().find((item) => item.orderCode === params.orderCode);
    if (
      !order ||
      order.status !== 'OPEN' ||
      (order.paymentStatus !== 'PENDING' && order.paymentStatus !== 'AUTHORIZING')
    ) {
      throw Object.assign(new Error('当前订单不可支付'), { status: 400, title: 'Bad Request' });
    }
    const sessionCode = `pay_${params.orderCode}_${faker.string.alphanumeric(16)}`;
    const created = createdOrdersMap.get(params.orderCode);
    const finalStatus = created?.items.some(
      (item) => item.productVariant?.id === MOCK_VIRTUAL_VARIANT_ID,
    )
      ? 'SUCCESS'
      : faker.helpers.arrayElement(['SUCCESS', 'FAILED'] as const);
    sessionStatusMap.set(sessionCode, {
      orderCode: params.orderCode,
      status: 'PENDING',
      queryCount: 0,
      finalStatus,
    });
    const prepayId = `mock_prepay_${faker.string.alphanumeric(20)}`;

    return {
      sessionCode,
      paymentProvider: 'WECHAT_PAY',
      paymentScene: 'MINI_PROGRAM',
      payload: {
        success: true,
        responseType: 'MINI_PROGRAM',
        payload: {
          wechatPay: {
            jsapi: {
              package: `prepay_id=${prepayId}`,
              timeStamp: String(Math.floor(Date.now() / 1000)),
              nonceStr: faker.string.alphanumeric(32),
              signType: 'RSA',
              paySign: `mock_sign_${faker.string.alphanumeric(32)}`,
            },
          },
        },
      },
    };
  },

  /**
   * Confirm receipt
   * POST /apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/mark-as-received
   */
  '[POST]/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/{orderCode}/mark-as-received': () => null,

  /**
   * Query payment session status (polling endpoint)
   * GET /apis/uc.api.ecommerce.halo.run/v1alpha1/payment-sessions/{sessionCode}/status
   *
   * Simulate real-world behavior:
   * 1) The first query returns PENDING
   * 2) Starting from the second query, return the final status (SUCCESS / FAILED, each with a 50% chance when the session is created)
   */
  '[GET]/apis/uc.api.ecommerce.halo.run/v1alpha1/payment-sessions/{sessionCode}/status': ({
    params,
  }) => {
    const session = sessionStatusMap.get(params.sessionCode);
    if (!session) {
      // Return SUCCESS for unknown sessionCode values (for example, when entering the result page directly from URL params)
      return 'SUCCESS';
    }

    if (session.status === 'CANCELLED') {
      return 'CANCELLED';
    }

    session.queryCount += 1;
    if (session.queryCount >= 2) {
      session.status = session.finalStatus;
      if (session.status === 'SUCCESS') {
        const now = new Date().toISOString();
        const created = createdOrdersMap.get(session.orderCode);
        if (created && !created.paidAt) {
          created.paidAt = now;
        }
        if (!paidOrderTimes.has(session.orderCode)) {
          paidOrderTimes.set(session.orderCode, now);
        }
      }
    }
    return session.status;
  },
});
