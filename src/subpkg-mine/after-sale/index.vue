<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import AppLoadError from '@/components/common/AppLoadError.vue';
import { orderApi } from '@/api/modules/order';
import { guardCurrentPageAccess } from '@/helpers/auth';
import { ICON_COLOR } from '@/helpers/icon';
import { getOrderStatusInfo } from '@/helpers/order';
import { getOrderAmountSummary } from '@/helpers/order-amounts';
import { formatImageUrlWithThumbnail } from '@/helpers/image';
import {
  canRequestOrderRefund,
  getRefundBadgeClasses,
  getRefundDeadline,
  getRefundStatusKey,
  sortRefundsNewestFirst,
} from '@/helpers/refund';
import { usePagePullRefresh } from '@/hooks/usePullRefresh';
import { sendRequest } from '@/hooks/useRequest';
import { formatCurrency, formatDate } from '@/utils/format';
import type { OrderResponse, RefundUcResponse } from '@halo-dev/api-client';

const { t } = useI18n();
const orderCode = ref('');
const order = ref<OrderResponse | null>(null);
const refunds = ref<RefundUcResponse[]>([]);
const loading = ref(true);
const loadError = ref(false);
const submitting = ref(false);
const reason = ref('');
const hasLoadedOnce = ref(false);

const statusInfo = computed(() => (order.value ? getOrderStatusInfo(order.value) : null));
const canApply = computed(() => canRequestOrderRefund(order.value));
const deadline = computed(() => getRefundDeadline(order.value));
const amountSummary = computed(() => getOrderAmountSummary(order.value));
const displayItems = computed(() => (order.value?.items ?? []).slice(0, 2));
const extraItemCount = computed(() => Math.max((order.value?.items?.length ?? 0) - 2, 0));
const isRequested = computed(() => order.value?.refundStatus === 'REQUESTED');
const trimmedReasonLength = computed(() => reason.value.trim().length);

async function loadData() {
  if (!guardCurrentPageAccess()) {
    loading.value = false;
    return;
  }
  if (!orderCode.value) {
    loading.value = false;
    return;
  }
  loading.value = !hasLoadedOnce.value;
  loadError.value = false;
  try {
    const [orderData, refundData] = await Promise.all([
      sendRequest(orderApi.getOrder(orderCode.value)),
      sendRequest(orderApi.getOrderRefunds(orderCode.value)),
    ]);
    order.value = orderData;
    refunds.value = sortRefundsNewestFirst(refundData ?? []);
    hasLoadedOnce.value = true;
  } catch {
    if (!hasLoadedOnce.value) {
      loadError.value = true;
    }
  } finally {
    loading.value = false;
  }
}

onLoad((options) => {
  if (!guardCurrentPageAccess()) {
    loading.value = false;
    return;
  }
  orderCode.value = options?.orderCode?.trim() ?? '';
  uni.setNavigationBarTitle({ title: t('afterSale.title') });
  void loadData();
});

usePagePullRefresh(loadData);

function copyOrderCode() {
  if (!orderCode.value) {
    return;
  }
  uni.setClipboardData({
    data: orderCode.value,
    success: () => uni.showToast({ title: t('order.copied'), icon: 'success' }),
  });
}

function copyRefundCode(refundCode?: string) {
  if (!refundCode) {
    return;
  }
  uni.setClipboardData({
    data: refundCode,
    success: () => uni.showToast({ title: t('order.copied'), icon: 'success' }),
  });
}

function confirmSubmit() {
  return new Promise<boolean>((resolve) => {
    uni.showModal({
      title: t('afterSale.confirmTitle'),
      content: t('afterSale.confirmContent'),
      confirmText: t('afterSale.submit'),
      cancelText: t('common.cancel'),
      success: (result) => resolve(!!result.confirm),
      fail: () => resolve(false),
    });
  });
}

async function submitRefund() {
  if (submitting.value || !canApply.value) {
    return;
  }
  if (trimmedReasonLength.value > 500) {
    uni.showToast({ title: t('afterSale.reasonTooLong'), icon: 'none' });
    return;
  }
  if (!(await confirmSubmit())) {
    return;
  }
  submitting.value = true;
  try {
    const trimmed = reason.value.trim();
    await sendRequest(
      orderApi.requestOrderRefund(orderCode.value, trimmed ? { reason: trimmed } : {}),
    );
    reason.value = '';
    uni.showToast({ title: t('afterSale.submitSuccess'), icon: 'success' });
  } catch {
    // The shared request layer already shows the failure toast.
  } finally {
    submitting.value = false;
  }
  await loadData();
}
</script>

<template>
  <view v-if="loading" class="flex items-center justify-center min-h-screen bg-bg-page">
    <text class="text-sm text-slate-400">{{ $t('common.loading') }}</text>
  </view>

  <view v-else-if="loadError" class="flex items-center justify-center min-h-screen bg-bg-page">
    <AppLoadError @retry="loadData" />
  </view>

  <view v-else-if="!order" class="flex items-center justify-center min-h-screen bg-bg-page">
    <text class="text-sm text-slate-400">
      {{ orderCode ? $t('order.notFound') : $t('afterSale.missingOrder') }}
    </text>
  </view>

  <view v-else class="min-h-screen bg-bg-page px-3 pt-3 pb-safe">
    <view class="rounded-2 bg-white p-4 shadow-card">
      <view class="flex items-center justify-between gap-3">
        <text class="text-sm font-medium text-slate-950">{{ $t('afterSale.orderTitle') }}</text>
        <view
          v-if="statusInfo"
          class="shrink-0 rounded-full px-2.5 py-0.5"
          :class="statusInfo.bgClass"
        >
          <text class="text-xs font-medium" :class="statusInfo.textClass">
            {{ statusInfo.label }}
          </text>
        </view>
      </view>

      <view
        class="mt-3 flex items-center justify-between gap-3 border-0 border-t border-solid border-t-slate-100 pt-3"
      >
        <view class="min-w-0 flex-1">
          <text class="block text-xs text-slate-400">{{ $t('order.code') }}</text>
          <text class="mt-1 block break-all font-mono text-xs text-slate-700">
            {{ order.orderCode }}
          </text>
        </view>
        <view
          role="button"
          class="shrink-0 rounded-full bg-slate-100 px-3 py-1"
          @tap="copyOrderCode"
        >
          <text class="text-xs text-slate-600">{{ $t('common.copy') }}</text>
        </view>
      </view>

      <view
        v-if="displayItems.length"
        class="mt-3 flex flex-col gap-3 border-0 border-t border-solid border-t-slate-100 pt-3"
      >
        <view
          v-for="(item, index) in displayItems"
          :key="`${item.productVariantId ?? index}-${index}`"
          class="flex items-center gap-3"
        >
          <view class="h-12 w-12 shrink-0 overflow-hidden rounded-1.5 bg-slate-100">
            <image
              v-if="item.itemImageUrl"
              :src="formatImageUrlWithThumbnail(item.itemImageUrl, 'S')"
              mode="aspectFill"
              class="h-full w-full"
            />
            <view v-else class="flex h-full w-full items-center justify-center">
              <TIcon name="image" v-bind="{ size: '32rpx', color: ICON_COLOR.subtle }" />
            </view>
          </view>
          <view class="min-w-0 flex-1">
            <text class="block text-xs text-slate-950 leading-snug line-clamp-2">
              {{ item.itemTitle }}
            </text>
            <text class="mt-1 block text-xs text-slate-400">× {{ item.quantity ?? 1 }}</text>
          </view>
        </view>
        <text v-if="extraItemCount > 0" class="text-xs text-slate-400">
          {{ $t('afterSale.otherItems', { count: extraItemCount }) }}
        </text>
      </view>

      <view
        class="mt-3 flex items-center justify-between border-0 border-t border-solid border-t-slate-100 pt-3"
      >
        <text class="text-xs text-slate-500">{{ $t('order.total') }}</text>
        <text class="text-base font-bold text-brand">
          {{ formatCurrency(amountSummary.totalAmount) }}
        </text>
      </view>
    </view>

    <view class="mt-3 rounded-2 bg-white p-4 shadow-card">
      <text class="text-sm font-medium text-slate-950">{{ $t('afterSale.applyTitle') }}</text>

      <template v-if="canApply">
        <text class="mt-2 block text-xs leading-relaxed text-slate-500">
          {{
            deadline
              ? $t('afterSale.deadline', { time: formatDate(deadline) })
              : $t('afterSale.canApply')
          }}
        </text>

        <text class="mt-3 block text-xs font-medium text-slate-700">
          {{ $t('afterSale.reasonLabel') }}
        </text>
        <view class="mt-2 rounded-2 bg-slate-50 p-3">
          <textarea
            v-model="reason"
            :maxlength="500"
            :placeholder="$t('afterSale.reasonPlaceholder')"
            placeholder-style="color: #94a3b8; font-size: 26rpx"
            class="h-28 w-full bg-transparent text-sm leading-relaxed text-slate-950"
          />
          <text class="mt-1 block text-right text-xs text-slate-400">
            {{ trimmedReasonLength }}/500
          </text>
        </view>

        <view
          class="mt-4 flex h-12 items-center justify-center rounded-full bg-brand"
          :class="{ 'opacity-60': submitting }"
          @tap="submitRefund"
        >
          <text class="text-base font-medium text-white">
            {{ submitting ? $t('afterSale.submitting') : $t('afterSale.submit') }}
          </text>
        </view>
      </template>
      <text v-else-if="isRequested" class="mt-2 block text-xs leading-relaxed text-slate-500">
        {{ $t('afterSale.requestedNotice') }}
      </text>
      <text v-else class="mt-2 block text-xs leading-relaxed text-slate-500">
        {{ $t('afterSale.notEligible') }}
      </text>
    </view>

    <view class="mt-3 rounded-2 bg-white p-4 shadow-card">
      <text class="text-sm font-medium text-slate-950">{{ $t('afterSale.recordsTitle') }}</text>

      <view v-if="refunds.length" class="mt-3 flex flex-col gap-4">
        <view
          v-for="(refund, index) in refunds"
          :key="refund.refundCode ?? index"
          :class="index > 0 ? 'border-0 border-t border-solid border-t-slate-100 pt-3' : ''"
        >
          <view class="flex items-center justify-between gap-3">
            <text class="text-sm font-medium text-slate-950">
              {{ $t('refund.amount') }} {{ formatCurrency(refund.totalAmount) }}
            </text>
            <view
              class="shrink-0 rounded-full px-2.5 py-0.5"
              :class="getRefundBadgeClasses(refund.status).bg"
            >
              <text class="text-xs font-medium" :class="getRefundBadgeClasses(refund.status).text">
                {{ $t(getRefundStatusKey(refund.status)) }}
              </text>
            </view>
          </view>

          <view class="mt-2 flex flex-col gap-1.5">
            <view v-if="refund.refundCode" class="flex items-center justify-between gap-3">
              <text class="shrink-0 text-xs text-slate-400">{{ $t('refund.code') }}</text>
              <view
                class="flex min-w-0 items-center gap-2"
                @tap="copyRefundCode(refund.refundCode)"
              >
                <text class="break-all font-mono text-xs text-slate-600">
                  {{ refund.refundCode }}
                </text>
                <text class="shrink-0 text-xs text-brand">{{ $t('common.copy') }}</text>
              </view>
            </view>
            <view v-if="refund.requestedAt" class="flex items-center justify-between gap-3">
              <text class="text-xs text-slate-400">{{ $t('refund.requestedAt') }}</text>
              <text class="text-xs text-slate-600">{{ formatDate(refund.requestedAt) }}</text>
            </view>
            <view v-if="refund.completedAt" class="flex items-center justify-between gap-3">
              <text class="text-xs text-slate-400">{{ $t('refund.completedAt') }}</text>
              <text class="text-xs text-slate-600">{{ formatDate(refund.completedAt) }}</text>
            </view>
            <view v-if="refund.reason" class="flex items-start justify-between gap-3">
              <text class="shrink-0 text-xs text-slate-400">{{ $t('refund.reason') }}</text>
              <text class="text-right text-xs leading-relaxed text-slate-600">
                {{ refund.reason }}
              </text>
            </view>
            <view v-if="refund.adminNotes" class="flex items-start justify-between gap-3">
              <text class="shrink-0 text-xs text-slate-400">{{ $t('refund.adminNotes') }}</text>
              <text class="text-right text-xs leading-relaxed text-slate-600">
                {{ refund.adminNotes }}
              </text>
            </view>
          </view>
        </view>
      </view>
      <text v-else class="mt-2 block text-xs text-slate-400">
        {{ $t('afterSale.noRecords') }}
      </text>
    </view>
  </view>
</template>
