import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import ts from 'typescript';

function loadTsModule(relativePath, dependencies = {}) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (name) => {
        if (name in dependencies) {
          return dependencies[name];
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
    },
  );
  return module.exports;
}

const orderReceipt = loadTsModule('../src/helpers/order-receipt.ts');
const refund = loadTsModule('../src/helpers/refund.ts', {
  '@/helpers/order-receipt': orderReceipt,
});

test('maps every refund status to localized keys and badge tones', () => {
  const expected = {
    REQUESTED: ['refund.status.requested', 'warning'],
    APPROVED: ['refund.status.approved', 'info'],
    REJECTED: ['refund.status.rejected', 'danger'],
    PROCESSING: ['refund.status.processing', 'info'],
    COMPLETED: ['refund.status.completed', 'success'],
    FAILED: ['refund.status.failed', 'danger'],
  };
  for (const [status, [key, tone]] of Object.entries(expected)) {
    assert.equal(refund.getRefundStatusKey(status), key);
    assert.equal(refund.getRefundStatusTone(status), tone);
    assert.equal(refund.getRefundBadgeClasses(status).bg.length > 0, true);
  }
  assert.equal(refund.getRefundStatusKey(undefined), 'refund.status.unknown');
  assert.equal(refund.getRefundStatusKey('FUTURE_STATUS'), 'refund.status.unknown');
  assert.equal(refund.getRefundStatusTone('FUTURE_STATUS'), 'neutral');
});

test('trusts the server refund eligibility flag', () => {
  assert.equal(refund.canRequestOrderRefund({ canRequestRefund: true }), true);
  assert.equal(refund.canRequestOrderRefund({ canRequestRefund: false }), false);
  assert.equal(refund.canRequestOrderRefund({}), false);
  assert.equal(refund.canRequestOrderRefund(null), false);
  assert.equal(refund.canRequestOrderRefund(undefined), false);
});

test('accepts only valid server timestamps for the refund deadline', () => {
  assert.equal(
    refund.getRefundDeadline({ refundDeadlineAt: '2026-12-31T23:59:59+08:00' }),
    '2026-12-31T23:59:59+08:00',
  );
  for (const value of [undefined, '', ' ', 'invalid', '2026-12-31']) {
    assert.equal(refund.getRefundDeadline({ refundDeadlineAt: value }), undefined);
  }
  assert.equal(refund.getRefundDeadline(null), undefined);
});

test('sorts refunds newest first and preserves unknown timestamps at the end', () => {
  const input = [
    { refundCode: 'no-time', requestedAt: undefined },
    { refundCode: 'old', requestedAt: '2026-12-01T00:00:00Z' },
    { refundCode: 'new', requestedAt: '2026-12-10T00:00:00Z' },
    { refundCode: 'invalid', requestedAt: 'not-a-date' },
    { refundCode: 'tie', requestedAt: '2026-12-10T00:00:00Z' },
  ];
  const sorted = refund.sortRefundsNewestFirst(input);
  assert.deepEqual(
    sorted.map((item) => item.refundCode),
    ['new', 'tie', 'old', 'no-time', 'invalid'],
  );
  assert.equal(input[0].refundCode, 'no-time');
  assert.equal(refund.sortRefundsNewestFirst(null).length, 0);
});

test('shows the requested refund status preset instead of the paid status', () => {
  const orderHelper = loadTsModule('../src/helpers/order.ts', {
    '@/locales': { translate: (key) => key },
    '@/helpers/order-receipt': orderReceipt,
  });
  const info = orderHelper.getOrderStatusInfo({
    status: 'OPEN',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'PENDING',
    refundStatus: 'REQUESTED',
  });
  assert.equal(info.label, 'order.status.refundRequested');
  assert.equal(info.subtitle, 'order.status.refundRequestedSubtitle');
  assert.equal(info.bgClass, 'bg-amber-100');

  const refunded = orderHelper.getOrderStatusInfo({
    status: 'OPEN',
    paymentStatus: 'PAID',
    refundStatus: 'FULL',
  });
  assert.equal(refunded.label, 'order.status.refunded');
});
