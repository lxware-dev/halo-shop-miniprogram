import assert from 'node:assert/strict';
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import {
  collectVirtualFulfillment,
  getPendingWebhookDeliveries,
  isWebhookVirtualOrderItem,
} from '../src/helpers/virtual-fulfillment.ts';

test('collects only pending Webhook virtual order lines and keeps their delivery message', () => {
  const items = [
    {
      productVariantId: 1,
      itemTitle: 'Webhook 商品',
      quantity: 2,
      fulfilledQuantity: 1,
      productVariantSnapshot: {
        shippingRequired: false,
        virtualDeliveryType: 'WEBHOOK',
        virtualDeliveryMessage: '  请留意邮件通知  ',
      },
    },
    {
      productVariantId: 2,
      itemTitle: '已交付',
      quantity: 1,
      fulfilledQuantity: 1,
      productVariantSnapshot: {
        shippingRequired: false,
        virtualDeliveryType: 'WEBHOOK',
      },
    },
    {
      productVariantId: 3,
      itemTitle: '订阅商品',
      quantity: 1,
      fulfilledQuantity: 0,
      subscriptionMetadata: { subscriptionPlanId: 9 },
      productVariantSnapshot: {
        shippingRequired: false,
        virtualDeliveryType: 'WEBHOOK',
      },
    },
    {
      productVariantId: 4,
      itemTitle: '卡密商品',
      quantity: 1,
      fulfilledQuantity: 0,
      productVariantSnapshot: {
        shippingRequired: false,
        virtualDeliveryType: 'CDK',
      },
    },
    {
      productVariantId: 5,
      itemTitle: '旧虚拟商品',
      quantity: 1,
      fulfilledQuantity: 0,
      productVariantSnapshot: { shippingRequired: false },
    },
  ];

  assert.equal(isWebhookVirtualOrderItem(items[0]), true);
  assert.equal(isWebhookVirtualOrderItem(items[2]), false);
  assert.equal(isWebhookVirtualOrderItem(items[3]), false);
  assert.deepEqual(getPendingWebhookDeliveries(items), [
    {
      key: '1-0',
      productVariantId: 1,
      title: 'Webhook 商品',
      quantity: 1,
      deliveryMessage: '请留意邮件通知',
    },
  ]);
  assert.deepEqual(getPendingWebhookDeliveries(null), []);
  assert.deepEqual(
    getPendingWebhookDeliveries([
      {
        productVariantId: 6,
        quantity: 0,
        fulfilledQuantity: 0,
        productVariantSnapshot: { shippingRequired: false, virtualDeliveryType: 'WEBHOOK' },
      },
    ]),
    [],
  );
});

test('keeps existing virtual fulfillment deduplication intact', () => {
  const repeatedCard = { code: 'CARD-1', secret: 'SECRET-1', status: 'SOLD' };
  const content = collectVirtualFulfillment([
    {
      type: 'VIRTUAL',
      status: 'COMPLETED',
      completedAt: '2026-12-01T00:00:00Z',
      items: [
        {
          orderItem: { productVariantId: 11, itemTitle: '数字商品' },
          quantity: 1,
          instructions: '兑换说明',
          cdks: [repeatedCard],
          digitalResources: [
            {
              publicId: 'res-1',
              resourceName: '资源一',
              resourceType: 'STATIC_URL',
              resourceUrl: 'https://example.com/resource',
            },
          ],
        },
      ],
    },
    {
      type: 'VIRTUAL',
      status: 'PROCESSING',
      items: [
        {
          orderItem: { productVariantId: 12, itemTitle: '处理中商品' },
          quantity: 1,
          cdks: [{ code: 'PENDING-CARD', status: 'SOLD' }],
        },
      ],
    },
    {
      type: 'VIRTUAL',
      status: 'COMPLETED',
      items: [
        {
          orderItem: { productVariantId: 11, itemTitle: '数字商品' },
          quantity: 1,
          cdks: [repeatedCard],
          digitalResources: [
            {
              publicId: 'res-1',
              resourceName: '资源一',
              resourceType: 'STATIC_URL',
              resourceUrl: 'https://example.com/resource',
            },
          ],
        },
      ],
    },
  ]);

  assert.equal(content.deliveries.length, 3);
  assert.equal(content.deliveries[0].items[0].instructions, '兑换说明');
  assert.equal(content.cdks.length, 1);
  assert.equal(content.cdks[0].cdk.code, 'CARD-1');
  assert.equal(content.resources.length, 1);
  assert.equal(content.resources[0].resource.publicId, 'res-1');
});
