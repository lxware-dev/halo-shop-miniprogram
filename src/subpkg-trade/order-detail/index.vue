<script setup lang="ts">
import { ref, computed } from 'vue';
import { onHide, onLoad, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import AppLoadError from '@/components/common/AppLoadError.vue';
import VirtualFulfillmentSection from '@/components/business/VirtualFulfillmentSection.vue';
import { orderApi } from '@/api/modules/order';
import { useOrderReorder } from '@/composables/useOrderReorder';
import { guardCurrentPageAccess } from '@/helpers/auth';
import { ICON_COLOR } from '@/helpers/icon';
import { useOrderCancellation } from '@/composables/useOrderCancellation';
import { sendRequest } from '@/hooks/useRequest';
import { useOrderDetailPage } from '@/hooks/useOrderDetailPage';
import { useUserStore } from '@/store';
import { formatCurrency, maskPhone, joinName, formatDate } from '@/utils/format';
import {
  getOrderStatusInfo,
  canPayNow,
  canCancelOrder,
  canViewLogistics,
  canConfirmReceive,
  canBuyAgain,
  getSpecText,
  requiresShipping,
} from '@/helpers/order';
import type {
  OrderItemResponse,
  FulfillmentUcResponse,
  RefundUcResponse,
  CustomerDigitalResourceUcResponse,
} from '@halo-dev/api-client';
import { formatImageUrlWithThumbnail } from '@/helpers/image';
import { openPurchasedDigitalResource } from '@/helpers/digital-resource';
import { findShippingLabel } from '@/helpers/fulfillment';
import { getOrderReceiptTimes } from '@/helpers/order-receipt';
import { getOrderAmountSummary } from '@/helpers/order-amounts';
import { getPendingWebhookDeliveries } from '@/helpers/virtual-fulfillment';
import {
  canRequestOrderRefund,
  getRefundBadgeClasses,
  getRefundDeadline,
  getRefundStatusKey,
  sortRefundsNewestFirst,
} from '@/helpers/refund';

const { t } = useI18n();
const userStore = useUserStore();
const {
  orderCode,
  data: detailData,
  loading,
  error: loadErrorRaw,
  confirming,
  setOrderCode,
  show,
  hide,
  load: retryLoadData,
  confirmReceive: onConfirmReceive,
  dispose,
} = useOrderDetailPage({
  getAccountKey: () => (userStore.isLoggedIn ? (userStore.profile?.metadata.name ?? null) : null),
  guardAccess: guardCurrentPageAccess,
  request: async (code) => {
    const [orderData, fulfillResult, refundResult] = await Promise.all([
      sendRequest(orderApi.getOrder(code)),
      sendRequest(orderApi.getOrderFulfillments(code))
        .then((data) => ({ ok: true as const, data: data as FulfillmentUcResponse[] }))
        .catch(() => ({ ok: false as const, data: [] as FulfillmentUcResponse[] })),
      sendRequest(orderApi.getOrderRefunds(code))
        .then((data) => ({ ok: true as const, data: (data ?? []) as RefundUcResponse[] }))
        .catch(() => ({ ok: false as const, data: [] as RefundUcResponse[] })),
    ]);
    return {
      orderData,
      fulfillData: fulfillResult.data,
      fulfillError: !fulfillResult.ok,
      refundData: refundResult.data,
      refundError: !refundResult.ok,
    };
  },
  canConfirm: canConfirmReceive,
  confirm: () =>
    new Promise((resolve) => {
      uni.showModal({
        title: t('order.confirmReceiveTitle'),
        content: t('order.confirmReceiveContent'),
        success: (result) => resolve(!!result.confirm),
        fail: () => resolve(false),
      });
    }),
  markAsReceived: (code) => sendRequest(orderApi.markAsReceived(code)),
  onConfirmed: () => uni.showToast({ title: t('order.confirmReceiveSuccess'), icon: 'success' }),
  onConfirmFailed: () => uni.showToast({ title: t('order.actionFailed'), icon: 'none' }),
});
const order = computed(() => detailData.value?.orderData ?? null);
const fulfillments = computed(() => detailData.value?.fulfillData ?? []);
const loadError = computed(() => !!loadErrorRaw.value);
const fulfillmentsLoading = computed(() => loading.value);
const fulfillmentError = computed(() => Boolean(detailData.value?.fulfillError));
const refunds = computed(() => sortRefundsNewestFirst(detailData.value?.refundData));
const refundError = computed(() => Boolean(detailData.value?.refundError));
const latestRefund = computed(() => refunds.value[0]);
const pendingWebhookDeliveries = computed(() => getPendingWebhookDeliveries(order.value?.items));
const appliedCoupons = computed(() => order.value?.appliedCoupons ?? []);
const orderDiscountLabel = computed(() => {
  const discountName = order.value?.discountName?.trim();
  return discountName ? t('order.orderDiscountNamed', { name: discountName }) : t('order.discount');
});

onLoad((options) => {
  setOrderCode(options?.orderCode ?? '');
});
onShow(show);
onHide(hide);
onUnload(dispose);
onPullDownRefresh(async () => {
  try {
    await retryLoadData();
  } finally {
    uni.stopPullDownRefresh();
  }
});

function retryFulfillments() {
  void retryLoadData();
}

const statusInfo = computed(() => {
  const orderRaw = order.value;
  if (!orderRaw) {
    return { label: '', subtitle: '', textClass: '', bgClass: '', heroBgClass: 'bg-brand' };
  }
  const baseStatus = getOrderStatusInfo(orderRaw);
  if (
    orderRaw.paymentStatus !== 'PAID' ||
    orderRaw.status !== 'OPEN' ||
    (orderRaw.refundStatus && orderRaw.refundStatus !== 'NONE') ||
    requiresShipping(orderRaw)
  ) {
    return baseStatus;
  }

  const virtualFulfillments = fulfillments.value.filter((item) => item.type === 'VIRTUAL');
  if (!virtualFulfillments.length && !pendingWebhookDeliveries.value.length) {
    return baseStatus;
  }

  const completed = virtualFulfillments.filter((item) => item.status === 'COMPLETED').length;
  if (!pendingWebhookDeliveries.value.length && completed === virtualFulfillments.length) {
    return {
      ...baseStatus,
      label: t('order.virtual.hero.completed'),
      subtitle: t('order.virtual.hero.completedSubtitle'),
    };
  }
  if (completed > 0) {
    return {
      ...baseStatus,
      label: t('order.virtual.hero.partial'),
      subtitle: t('order.virtual.hero.partialSubtitle'),
    };
  }
  if (
    pendingWebhookDeliveries.value.length ||
    virtualFulfillments.some(
      (item) =>
        item.status === 'PENDING' || item.status === 'PROCESSING' || item.status === 'READY',
    )
  ) {
    return {
      ...baseStatus,
      label: t('order.virtual.hero.processing'),
      subtitle: t('order.virtual.hero.processingSubtitle'),
    };
  }
  return {
    ...baseStatus,
    label: t('order.virtual.hero.failed'),
    subtitle: t('order.virtual.hero.failedSubtitle'),
  };
});

const orderRequiresShipping = computed(() => !!order.value && requiresShipping(order.value));
const showVirtualFulfillment = computed(
  () =>
    !!order.value?.items?.some((item) => item.productVariantSnapshot?.shippingRequired === false) ||
    fulfillments.value.some((fulfillment) => fulfillment.type === 'VIRTUAL'),
);
const virtualOnlyOrder = computed(
  () => showVirtualFulfillment.value && !orderRequiresShipping.value,
);

const virtualHeroState = computed(() => {
  if (order.value?.paymentStatus !== 'PAID') {
    return 'is-pending';
  }
  const virtual = fulfillments.value.filter((item) => item.type === 'VIRTUAL');
  if (virtual.some((item) => item.status === 'FAILED' || item.status === 'CANCELLED')) {
    return 'is-error';
  }
  if (pendingWebhookDeliveries.value.length) {
    return 'is-progress';
  }
  if (virtual.length && virtual.every((item) => item.status === 'COMPLETED')) {
    return 'is-complete';
  }
  return 'is-progress';
});

const virtualHeroIconColor = computed(() => {
  if (virtualHeroState.value === 'is-complete') {
    return '#399976';
  }
  if (virtualHeroState.value === 'is-error') {
    return '#dc6660';
  }
  return '#b78a52';
});

const receiptTimes = computed(() => getOrderReceiptTimes(order.value, orderRequiresShipping.value));

/**
 * Shipping label summary
 */
const shippingSummary = computed(() => {
  if (!orderRequiresShipping.value || !fulfillments.value.length) {
    return null;
  }
  const label = findShippingLabel(fulfillments.value);
  if (!label) {
    return null;
  }
  return {
    carrier: label.carrier?.trim() || t('order.status.express'),
    trackingNumber: label.trackingNumber ?? '',
    shippedAt: label.shippedAt,
  };
});

/**
 * Shipping address
 */
const shippingAddr = computed(() => {
  if (!orderRequiresShipping.value) {
    return null;
  }
  const addr = order.value?.shippingAddress;
  if (!addr) {
    return null;
  }
  const name = joinName(addr.lastName, addr.firstName);
  const phone = maskPhone(addr.contactPhone ?? '');
  const fullAddr = [addr.province, addr.city, addr.district, addr.streetAddress]
    .filter(Boolean)
    .join('');
  return { name, phone, fullAddr };
});

/**
 * Prefer the server amount breakdown; only legacy orders fall back to local calculation.
 */
const amountSummary = computed(() => getOrderAmountSummary(order.value));

function getItemSpecText(item: OrderItemResponse): string {
  return getSpecText(item.productVariantSnapshot?.specValues);
}

const showPayNow = computed(() => !!order.value && canPayNow(order.value));
const showConfirmReceive = computed(() => !!order.value && canConfirmReceive(order.value));
const showViewLogistics = computed(() => !!order.value && canViewLogistics(order.value));
const showCancelOrder = computed(() => !!order.value && canCancelOrder(order.value));
const showBuyAgain = computed(() => !!order.value && canBuyAgain(order.value));
const showRefundAction = computed(() => canRequestOrderRefund(order.value));
const refundDeadline = computed(() => getRefundDeadline(order.value));
const showRefundCard = computed(() => showRefundAction.value || refunds.value.length > 0);
const hasBottomActions = computed(
  () =>
    showPayNow.value ||
    showCancelOrder.value ||
    showViewLogistics.value ||
    showConfirmReceive.value ||
    showBuyAgain.value ||
    showRefundAction.value,
);

const {
  submitting: cancelling,
  busy: cancellationBusy,
  cancel,
} = useOrderCancellation({
  onCancelled(code) {
    if (detailData.value?.orderData.orderCode === code) {
      detailData.value = {
        ...detailData.value,
        orderData: {
          ...detailData.value.orderData,
          status: 'CANCELLED',
          paymentStatus: 'CANCELLED',
        },
      };
    }
  },
  refresh: () => retryLoadData(),
});

function onPayNow() {
  if (cancellationBusy.value || !order.value || !canPayNow(order.value)) {
    return;
  }
  uni.navigateTo({ url: `/subpkg-trade/payment/index?orderCode=${orderCode.value}` });
}

function onViewLogistics() {
  uni.navigateTo({ url: `/subpkg-trade/logistics/index?orderCode=${orderCode.value}` });
}

function onOpenAfterSale() {
  if (!orderCode.value) {
    return;
  }
  uni.navigateTo({
    url: `/subpkg-mine/after-sale/index?orderCode=${encodeURIComponent(orderCode.value)}`,
  });
}

function onCancelOrder() {
  if (order.value) {
    void cancel(order.value);
  }
}

const { busy: buyingAgain, reorder } = useOrderReorder();

async function onBuyAgain() {
  if (!order.value || buyingAgain.value) {
    return;
  }
  await reorder(order.value);
}

function onCopyOrderCode() {
  uni.setClipboardData({
    data: orderCode.value,
    success: () => uni.showToast({ title: t('order.copied'), icon: 'success' }),
  });
}

function onCopyDeliveryContent(value: string) {
  uni.setClipboardData({
    data: value,
    success: () => uni.showToast({ title: t('order.copied'), icon: 'success' }),
  });
}

const openingResource = ref(false);

async function onOpenDigitalResource(resource: CustomerDigitalResourceUcResponse) {
  if (import.meta.env.VITE_MOCK_ENABLED === 'true' && resource.resourceType !== 'STATIC_URL') {
    uni.showToast({ title: t('order.virtual.mockDownloadUnavailable'), icon: 'none' });
    return;
  }
  if (openingResource.value) {
    return;
  }
  openingResource.value = true;
  try {
    await openPurchasedDigitalResource(resource);
  } catch {
    uni.showToast({ title: t('order.virtual.downloadFailed'), icon: 'none' });
  } finally {
    openingResource.value = false;
  }
}
</script>

<template>
  <view v-if="loading" class="flex items-center justify-center min-h-screen bg-bg-page">
    <text class="text-xs text-slate-400">{{ $t('common.loading') }}</text>
  </view>

  <view
    v-else-if="order"
    class="flex min-h-screen flex-col bg-bg-page"
    :class="
      hasBottomActions
        ? 'pb-[calc(120rpx+env(safe-area-inset-bottom))]'
        : 'pb-[calc(32rpx+env(safe-area-inset-bottom))]'
    "
  >
    <view
      class="mx-3 mt-3 relative h-32 overflow-hidden rounded-2 shadow-card"
      :class="
        virtualOnlyOrder
          ? virtualHeroState === 'is-complete'
            ? 'bg-[#ebf8f1]'
            : virtualHeroState === 'is-error'
              ? 'bg-[#fff1ef]'
              : 'bg-[#fff9f1]'
          : statusInfo.heroBgClass
      "
    >
      <view
        v-if="!virtualOnlyOrder"
        class="absolute inset-0 bg-gradient-to-r from-transparent to-black/10"
      />
      <view
        class="absolute right-6 top-8.5"
        :class="virtualOnlyOrder ? 'opacity-25' : 'opacity-20'"
      >
        <TIcon
          v-if="order.fulfillmentStatus === 'PROCESSING' || order.fulfillmentStatus === 'FULFILLED'"
          name="secured"
          v-bind="{ size: '160rpx', color: virtualOnlyOrder ? virtualHeroIconColor : '#ffffff' }"
        />
        <TIcon
          v-else-if="order.paymentStatus === 'PENDING'"
          name="wallet"
          v-bind="{ size: '160rpx', color: virtualOnlyOrder ? virtualHeroIconColor : '#ffffff' }"
        />
        <TIcon
          v-else
          name="secured"
          v-bind="{ size: '160rpx', color: virtualOnlyOrder ? virtualHeroIconColor : '#ffffff' }"
        />
      </view>
      <view class="absolute left-6 top-6 flex flex-col gap-1">
        <text v-if="virtualOnlyOrder" class="mb-0.5 text-xs font-semibold text-brand">{{
          $t('order.virtual.title')
        }}</text>
        <text
          class="font-bold text-2xl"
          :class="virtualOnlyOrder ? 'text-slate-950' : 'text-white'"
        >
          {{ statusInfo.label }}
        </text>
        <text
          v-if="statusInfo.subtitle"
          class="text-sm"
          :class="virtualOnlyOrder ? 'text-slate-600' : 'text-white/80'"
        >
          {{ statusInfo.subtitle }}
        </text>
      </view>
    </view>

    <view v-if="shippingSummary" class="mx-3 mt-3 rounded-2 bg-white p-4 shadow-card">
      <view
        class="flex gap-4 items-start"
        :class="shippingAddr ? 'pb-4' : ''"
        @tap="onViewLogistics"
      >
        <view class="shrink-0 flex items-center justify-center rounded-1.5 w-10 h-10 bg-brand/10">
          <TIcon name="secured" v-bind="{ size: '32rpx', color: ICON_COLOR.brand }" />
        </view>
        <view class="flex-1 min-w-0 flex flex-col gap-1">
          <text class="text-sm text-slate-950 font-medium leading-snug">
            {{
              $t('order.shippingProgress', {
                carrier: shippingSummary.carrier,
                trackingNumber: shippingSummary.trackingNumber,
              })
            }}
          </text>
          <text v-if="shippingSummary.shippedAt" class="text-xs text-slate-500">
            {{ formatDate(shippingSummary.shippedAt) }}
          </text>
        </view>
        <TIcon name="chevron-right" v-bind="{ size: '24rpx', color: ICON_COLOR.muted }" />
      </view>

      <view
        v-if="shippingAddr"
        class="flex gap-4 items-start pt-4 border-t border-t-solid border-t-brand/5"
      >
        <view class="shrink-0 flex items-center justify-center rounded-1.5 w-10 h-10 bg-brand/10">
          <TIcon name="location" v-bind="{ size: '32rpx', color: ICON_COLOR.brand }" />
        </view>
        <view class="flex-1 min-w-0 flex flex-col gap-0.5">
          <view class="flex items-center gap-2">
            <text class="text-sm text-slate-950 font-medium">{{ shippingAddr.name }}</text>
            <text class="text-sm text-slate-950 font-medium">{{ shippingAddr.phone }}</text>
          </view>
          <text class="text-xs text-slate-500 leading-tight">
            {{ shippingAddr.fullAddr }}
          </text>
        </view>
      </view>
    </view>

    <view v-else-if="shippingAddr" class="mx-3 mt-3 rounded-2 bg-white p-4 shadow-card">
      <view class="flex gap-4 items-start">
        <view class="shrink-0 flex items-center justify-center rounded-1.5 w-10 h-10 bg-brand/10">
          <TIcon name="location" v-bind="{ size: '32rpx', color: ICON_COLOR.brand }" />
        </view>
        <view class="flex-1 min-w-0 flex flex-col gap-0.5">
          <view class="flex items-center gap-2">
            <text class="text-sm text-slate-950 font-medium">{{ shippingAddr.name }}</text>
            <text class="text-sm text-slate-950 font-medium">{{ shippingAddr.phone }}</text>
          </view>
          <text class="text-xs text-slate-500 leading-tight">
            {{ shippingAddr.fullAddr }}
          </text>
        </view>
      </view>
    </view>

    <VirtualFulfillmentSection
      v-if="showVirtualFulfillment"
      :paid="order.paymentStatus === 'PAID'"
      :cancelled="order.status === 'CANCELLED'"
      :fulfillments="fulfillments"
      :order-items="order.items"
      :loading="fulfillmentsLoading"
      :error="fulfillmentError"
      @retry="retryFulfillments"
      @copy="onCopyDeliveryContent"
      @download="onOpenDigitalResource"
    />

    <view class="mx-3 mt-3 overflow-hidden rounded-2 bg-white shadow-card">
      <view class="border-b border-b-solid border-b-slate-100 px-4 pb-3 pt-4">
        <text class="text-sm font-medium text-slate-950">{{ $t('order.itemsTitle') }}</text>
      </view>
      <view class="flex flex-col gap-4 p-4">
        <view
          v-for="item in order.items"
          :key="item.productVariantId"
          class="flex gap-4 items-start"
        >
          <view
            class="shrink-0 rounded-1.5 overflow-hidden bg-slate-100 w-20 h-20 border border-solid border-brand/5"
          >
            <image
              v-if="item.itemImageUrl"
              :src="formatImageUrlWithThumbnail(item.itemImageUrl, 'S')"
              mode="aspectFill"
              class="w-20 h-20"
            />
            <view v-else class="flex items-center justify-center w-full h-full">
              <TIcon name="image" v-bind="{ size: '48rpx', color: ICON_COLOR.subtle }" />
            </view>
          </view>

          <view class="flex-1 min-w-0 flex flex-col justify-between min-h-20 py-0.5">
            <view class="flex flex-col gap-1">
              <text class="text-sm text-slate-950 font-medium leading-tight line-clamp-2">
                {{ item.itemTitle }}
              </text>
              <text v-if="getItemSpecText(item)" class="text-xs text-slate-500">
                {{ getItemSpecText(item) }}
              </text>
            </view>
            <view class="flex items-end justify-between">
              <text class="text-base font-semibold text-slate-950">
                {{ formatCurrency(item.unitPrice) }}
              </text>
              <text class="text-xs text-slate-400">x {{ item.quantity }}</text>
            </view>
          </view>
        </view>
      </view>

      <view class="flex flex-col gap-3 border-t border-t-solid border-t-slate-100 px-4 pb-4 pt-4">
        <view class="flex items-center justify-between">
          <text class="text-sm text-slate-500">{{ $t('order.productTotal') }}</text>
          <text class="text-sm text-slate-950">{{
            formatCurrency(amountSummary.subtotalAmount)
          }}</text>
        </view>
        <view class="flex items-center justify-between">
          <text class="text-sm text-slate-500">{{ $t('order.freight') }}</text>
          <text class="text-sm text-slate-950">
            {{
              !orderRequiresShipping
                ? $t('checkout.noShipping')
                : amountSummary.shippingAmount > 0
                  ? formatCurrency(amountSummary.shippingAmount)
                  : $t('checkout.freeShipping')
            }}
          </text>
        </view>
        <view v-if="amountSummary.discountAmount > 0" class="flex items-center justify-between">
          <text class="text-sm text-slate-500">{{ orderDiscountLabel }}</text>
          <text class="text-sm text-brand"
            >-{{ formatCurrency(amountSummary.discountAmount) }}</text
          >
        </view>
        <template v-if="appliedCoupons.length">
          <view
            v-for="(coupon, index) in appliedCoupons"
            :key="coupon.customerCouponId ?? index"
            class="flex items-center justify-between gap-3"
          >
            <text class="text-sm text-slate-500 min-w-0">
              {{ coupon.couponName || $t('order.couponDiscount') }}
            </text>
            <text class="text-sm text-brand shrink-0"
              >-{{ formatCurrency(coupon.discountAmount) }}</text
            >
          </view>
        </template>
        <view
          v-else-if="amountSummary.couponDiscountAmount > 0"
          class="flex items-center justify-between"
        >
          <text class="text-sm text-slate-500">{{ $t('order.couponDiscount') }}</text>
          <text class="text-sm text-brand"
            >-{{ formatCurrency(amountSummary.couponDiscountAmount) }}</text
          >
        </view>
        <view
          class="flex items-center justify-between border-t border-t-solid border-t-slate-100 pt-3"
        >
          <text class="text-sm font-medium text-slate-950">{{ $t('order.total') }}</text>
          <text class="text-xl text-brand font-bold">
            {{ formatCurrency(amountSummary.totalAmount) }}
          </text>
        </view>
      </view>
    </view>

    <view
      v-if="showRefundCard"
      class="mx-3 mt-3 rounded-2 bg-white p-4 shadow-card"
      @tap="onOpenAfterSale"
    >
      <view class="flex items-center justify-between gap-3">
        <text class="text-sm text-slate-950 font-medium">{{ $t('order.refund.title') }}</text>
        <TIcon name="chevron-right" v-bind="{ size: '28rpx', color: ICON_COLOR.muted }" />
      </view>

      <view v-if="latestRefund" class="mt-3 flex items-center justify-between gap-3">
        <view class="min-w-0 flex flex-col gap-1">
          <text class="text-xs text-slate-500">
            {{ $t('refund.requestedAt') }}{{ formatDate(latestRefund.requestedAt) }}
          </text>
          <text class="text-sm font-medium text-slate-950">
            {{ $t('refund.amount') }} {{ formatCurrency(latestRefund.totalAmount) }}
          </text>
        </view>
        <view
          class="shrink-0 rounded-full px-2.5 py-0.5"
          :class="getRefundBadgeClasses(latestRefund.status).bg"
        >
          <text
            class="text-xs font-medium"
            :class="getRefundBadgeClasses(latestRefund.status).text"
          >
            {{ $t(getRefundStatusKey(latestRefund.status)) }}
          </text>
        </view>
      </view>

      <view v-else-if="showRefundAction" class="mt-2 flex flex-col gap-1">
        <text class="text-xs text-slate-500">
          {{
            refundDeadline
              ? $t('order.refund.deadline', { time: formatDate(refundDeadline) })
              : $t('order.refund.eligible')
          }}
        </text>
        <view v-if="refundError" class="flex items-center justify-between gap-2">
          <text class="text-xs text-slate-400">{{ $t('order.refund.loadFailed') }}</text>
          <text class="text-xs text-brand" @tap.stop="retryLoadData">{{ $t('common.retry') }}</text>
        </view>
      </view>
    </view>

    <view class="mx-3 mt-3 rounded-2 bg-white p-4 shadow-card">
      <view class="mb-4 flex items-center">
        <text class="text-sm text-slate-950 font-medium">{{ $t('order.infoTitle') }}</text>
      </view>

      <view class="flex flex-col gap-3">
        <view class="flex items-center">
          <text class="text-xs text-slate-500 shrink-0 w-[160rpx]">{{ $t('order.code') }}</text>
          <text class="text-xs text-slate-950 flex-1 min-w-0 break-all">
            {{ order.orderCode }}
          </text>
          <view
            role="button"
            class="ml-2 flex min-h-[64rpx] shrink-0 items-center justify-center px-2"
            @tap="onCopyOrderCode"
          >
            <text class="text-xs text-brand">{{ $t('common.copy') }}</text>
          </view>
        </view>

        <view class="flex items-center">
          <text class="text-xs text-slate-500 shrink-0 w-20">{{ $t('order.createdAt') }}</text>
          <text class="text-xs text-slate-950 flex-1">{{ formatDate(order.createdAt) }}</text>
        </view>

        <view v-if="order.paidAt" class="flex items-center">
          <text class="text-xs text-slate-500 shrink-0 w-20">{{ $t('order.paidAt') }}</text>
          <text class="text-xs text-slate-950 flex-1">{{ formatDate(order.paidAt) }}</text>
        </view>

        <view v-if="receiptTimes.autoConfirmAt" class="flex items-center">
          <text class="text-xs text-slate-500 shrink-0 w-20">{{ $t('order.autoConfirmAt') }}</text>
          <text class="text-xs text-slate-950 flex-1">
            {{ formatDate(receiptTimes.autoConfirmAt) }}
          </text>
        </view>

        <view v-if="receiptTimes.confirmAt" class="flex items-center">
          <text class="text-xs text-slate-500 shrink-0 w-20">{{ $t('order.confirmAt') }}</text>
          <text class="text-xs text-slate-950 flex-1">
            {{ formatDate(receiptTimes.confirmAt) }}
          </text>
        </view>

        <view v-if="order.customerNotes" class="flex items-start">
          <text class="text-xs text-slate-500 shrink-0 w-20">{{ $t('order.customerNotes') }}</text>
          <text class="text-xs text-slate-950 flex-1 leading-relaxed">
            {{ order.customerNotes }}
          </text>
        </view>
      </view>
    </view>
  </view>

  <view
    v-else-if="loadError"
    class="flex flex-col items-center justify-center min-h-screen bg-bg-page"
  >
    <AppLoadError @retry="retryLoadData" />
  </view>

  <view v-else class="flex flex-col items-center justify-center min-h-screen bg-bg-page">
    <text class="text-sm text-slate-400">{{ $t('order.notFound') }}</text>
  </view>

  <view
    v-if="order && hasBottomActions"
    class="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-end gap-3 px-4 pt-4 bg-white/90 border-t border-t-solid border-t-brand/10 shadow-up backdrop-blur-md pb-safe-sm"
  >
    <view
      v-if="showRefundAction"
      class="px-4 py-2.5 rounded-1.5 border border-solid border-slate-200"
      @tap="onOpenAfterSale"
    >
      <text class="text-sm text-slate-950 font-medium">{{ $t('order.refund.apply') }}</text>
    </view>

    <view
      v-if="showCancelOrder"
      class="px-4 py-2.5 rounded-1.5 border border-solid border-slate-200"
      :class="{ 'opacity-60': cancellationBusy }"
      @tap="onCancelOrder"
    >
      <text class="text-sm text-slate-500 font-medium">
        {{ cancelling ? $t('order.cancelling') : $t('order.cancel') }}
      </text>
    </view>

    <view
      v-if="showPayNow"
      class="px-6 py-2.5 rounded-1.5 bg-brand shadow-brand-btn"
      :class="{ 'opacity-60': cancellationBusy }"
      @tap="onPayNow"
    >
      <text class="text-sm text-white font-medium">{{ $t('order.payNow') }}</text>
    </view>

    <view
      v-if="showViewLogistics"
      class="px-5 py-2.5 rounded-1.5 border border-solid border-brand"
      @tap="onViewLogistics"
    >
      <text class="text-sm text-brand font-medium">{{ $t('order.viewLogistics') }}</text>
    </view>

    <view
      v-if="showConfirmReceive"
      class="px-6 py-2.5 rounded-1.5 bg-brand shadow-brand-btn"
      :class="{ 'opacity-60': confirming }"
      @tap="onConfirmReceive"
    >
      <text class="text-sm text-white font-medium">{{ $t('order.confirmReceive') }}</text>
    </view>

    <view
      v-if="showBuyAgain"
      class="px-5 py-2.5 rounded-1.5 border border-solid border-slate-200"
      :class="{ 'opacity-60': buyingAgain }"
      @tap="!buyingAgain && onBuyAgain()"
    >
      <text class="text-sm text-slate-950 font-medium">
        {{ buyingAgain ? $t('order.buyingAgain') : $t('order.buyAgain') }}
      </text>
    </view>
  </view>
</template>
