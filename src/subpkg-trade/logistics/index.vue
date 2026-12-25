<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import AppContactButton from '@/components/common/AppContactButton.vue';
import AppLoadError from '@/components/common/AppLoadError.vue';
import { useAppConfig } from '@/config';
import { guardCurrentPageAccess } from '@/helpers/auth';
import {
  getLogisticsBadgeClasses,
  getLogisticsStatusKey,
  getUnmatchedShipments,
} from '@/helpers/fulfillment';
import { ICON_COLOR } from '@/helpers/icon';
import { openLinkTarget } from '@/helpers/link';
import { usePagePullRefresh } from '@/hooks/usePullRefresh';
import { useShippingRecords } from '@/hooks/useShippingRecords';
import { formatDate } from '@/utils/format';
import ShipmentTrackingCard from './components/ShipmentTrackingCard.vue';
import ShippingRecordCard from './components/ShippingRecordCard.vue';

const { contactServiceEnabled } = useAppConfig().business;
const { t } = useI18n();
const orderCode = shallowRef('');
const { data: pageData, loading, error, run } = useShippingRecords();

const records = computed(() => pageData.value?.records ?? []);
const logistics = computed(() => pageData.value?.logistics ?? null);
const shipments = computed(() => logistics.value?.shipments ?? []);
const unmatchedShipments = computed(() => getUnmatchedShipments(records.value, shipments.value));
const hasContent = computed(() => records.value.length > 0 || shipments.value.length > 0);
const aggregateStatusKey = computed(() => getLogisticsStatusKey(logistics.value?.status));
const aggregateBadgeClasses = computed(() => getLogisticsBadgeClasses(logistics.value?.status));
const hasPartialError = computed(() =>
  Boolean(pageData.value?.recordsError || pageData.value?.logisticsError),
);

async function loadRecords() {
  if (!guardCurrentPageAccess() || !orderCode.value || loading.value) {
    return;
  }
  try {
    await run(orderCode.value);
  } catch {
    // The query keeps the error for the inline retry state.
  }
}

onLoad((options) => {
  if (!guardCurrentPageAccess()) {
    return;
  }
  orderCode.value = options?.orderCode?.trim() ?? '';
  uni.setNavigationBarTitle({ title: t('logistics.title') });
  void loadRecords();
});

usePagePullRefresh(loadRecords);

function copyText(value: string) {
  uni.setClipboardData({
    data: value,
    success: () => uni.showToast({ title: t('logistics.copied'), icon: 'none' }),
    fail: () => uni.showToast({ title: t('order.actionFailed'), icon: 'none' }),
  });
}

function copyOrderCode() {
  if (!orderCode.value) {
    return;
  }
  copyText(orderCode.value);
}

function copyTrackingNumber(trackingNumber: string) {
  copyText(trackingNumber);
}

function openTrackingUrl(url: string) {
  openLinkTarget(url, { copyMessage: t('logistics.trackingUrlCopied') });
}
</script>

<template>
  <view class="min-h-screen bg-bg-page px-3 pt-3 pb-safe-sm">
    <view class="bg-white rounded-2 p-4 shadow-card mb-3">
      <view class="flex items-center justify-between gap-3">
        <text class="text-sm font-semibold text-slate-950">
          {{ t('logistics.overviewTitle') }}
        </text>
        <view
          v-if="orderCode"
          role="button"
          class="flex items-center justify-center shrink-0 pl-2"
          :class="{ 'opacity-50': loading }"
          @tap="loadRecords"
        >
          <text class="text-xs font-medium text-brand">
            {{ loading ? t('common.loading') : t('logistics.refresh') }}
          </text>
        </view>
      </view>

      <view
        class="mt-3 pt-3 border-0 border-t border-solid border-slate-100 flex items-center justify-between gap-3"
      >
        <view class="min-w-0 flex-1">
          <text class="text-xs text-slate-400">{{ t('order.code') }}</text>
          <text class="block font-mono text-xs text-slate-700 mt-1 break-all">
            {{ orderCode || '—' }}
          </text>
        </view>
        <view
          v-if="orderCode"
          class="shrink-0 rounded-full bg-slate-100 px-3 py-1"
          @tap="copyOrderCode"
        >
          <text class="text-xs text-slate-600">{{ t('common.copy') }}</text>
        </view>
      </view>

      <view
        v-if="logistics && (logistics.status || logistics.updatedAt)"
        class="mt-3 pt-3 border-0 border-t border-solid border-slate-100"
      >
        <view class="flex items-center justify-between gap-3">
          <text class="text-xs text-slate-500">{{ t('logistics.overallStatusLabel') }}</text>
          <view
            v-if="logistics.status"
            class="shrink-0 rounded-full px-2.5 py-0.5"
            :class="aggregateBadgeClasses.bg"
          >
            <text class="text-xs font-medium" :class="aggregateBadgeClasses.text">
              {{ t(aggregateStatusKey) }}
            </text>
          </view>
        </view>
        <view v-if="logistics.updatedAt" class="mt-2 flex items-center justify-between gap-3">
          <text class="text-xs text-slate-500">{{ t('logistics.updatedAt') }}</text>
          <text class="text-xs text-slate-600">{{ formatDate(logistics.updatedAt) }}</text>
        </view>
      </view>

      <view v-if="logistics?.degraded" class="mt-3 rounded-1.5 bg-amber-50 p-3">
        <text class="block text-xs font-medium text-amber-800">
          {{ t('logistics.degradedTitle') }}
        </text>
        <text class="mt-1 block text-[22rpx] leading-relaxed text-amber-700">
          {{ t('logistics.degradedDescription') }}
        </text>
      </view>

      <view
        v-if="pageData && hasPartialError"
        class="mt-3 flex items-center justify-between gap-2 rounded-1.5 bg-slate-50 px-3 py-2"
      >
        <text class="text-[22rpx] text-slate-500">{{ t('logistics.partialLoadFailed') }}</text>
        <text class="shrink-0 text-xs font-medium text-brand" @tap="loadRecords">
          {{ t('common.retry') }}
        </text>
      </view>
    </view>

    <view v-if="loading && !pageData" class="flex justify-center py-20">
      <text class="text-sm text-slate-400">{{ t('common.loading') }}</text>
    </view>
    <AppLoadError v-else-if="error" @retry="loadRecords" />
    <view v-else-if="hasContent" class="flex flex-col gap-3">
      <ShippingRecordCard
        v-for="(record, index) in records"
        :key="record.key"
        :record="record"
        :number="index + 1"
        :shipments="shipments"
        @copy-tracking-number="copyTrackingNumber"
        @open-tracking-url="openTrackingUrl"
      />
      <ShipmentTrackingCard
        v-for="(shipment, index) in unmatchedShipments"
        :key="`shipment-${shipment.labelId ?? shipment.trackingNumber ?? index}`"
        :shipment="shipment"
        :number="records.length + index + 1"
        @copy-tracking-number="copyTrackingNumber"
        @open-tracking-url="openTrackingUrl"
      />
    </view>
    <view
      v-else
      class="bg-white rounded-2 shadow-card flex flex-col items-center justify-center py-16 gap-3"
    >
      <TIcon name="car" v-bind="{ size: '80rpx', color: ICON_COLOR.subtle }" />
      <text class="text-sm text-slate-400">
        {{ orderCode ? t('logistics.empty') : t('logistics.invalidOrder') }}
      </text>
    </view>

    <view v-if="contactServiceEnabled" class="flex justify-center mt-5">
      <AppContactButton>
        <view
          class="inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-5 py-2.5 shadow-card"
        >
          <TIcon name="service" v-bind="{ size: '28rpx', color: ICON_COLOR.default }" />
          <text class="text-xs font-medium text-slate-700">
            {{ t('logistics.contactService') }}
          </text>
        </view>
      </AppContactButton>
    </view>
  </view>
</template>
