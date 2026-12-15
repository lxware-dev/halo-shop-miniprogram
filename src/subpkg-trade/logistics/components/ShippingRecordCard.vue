<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import type { FulfillmentLabelResponse, FulfillmentUcResponse } from '@halo-dev/api-client';
import type { ShippingRecord } from '@/helpers/fulfillment';
import { getShippingLabelStatusKey, getTrackingUrl } from '@/helpers/fulfillment';
import { getSpecText } from '@/helpers/order';
import { formatImageUrlWithThumbnail } from '@/helpers/image';
import { ICON_COLOR } from '@/helpers/icon';
import { formatDate } from '@/utils/format';

const props = defineProps<{
  record: ShippingRecord;
  number: number;
}>();
const emit = defineEmits<{
  copyTrackingNumber: [trackingNumber: string];
  openTrackingUrl: [label: FulfillmentLabelResponse];
}>();
const { t } = useI18n();

const FULFILLMENT_BADGE_CLASSES: Record<
  NonNullable<FulfillmentUcResponse['status']>,
  { bg: string; text: string }
> = {
  PENDING: { bg: 'bg-orange-100', text: 'text-orange-700' },
  READY: { bg: 'bg-orange-100', text: 'text-orange-700' },
  PROCESSING: { bg: 'bg-orange-100', text: 'text-orange-700' },
  SHIPPED: { bg: 'bg-blue-100', text: 'text-blue-700' },
  COMPLETED: { bg: 'bg-emerald-100', text: 'text-emerald-700' },
  FAILED: { bg: 'bg-red-100', text: 'text-brand' },
  CANCELLED: { bg: 'bg-red-100', text: 'text-brand' },
};

const LABEL_STATUS_TEXT_CLASSES: Record<NonNullable<FulfillmentLabelResponse['status']>, string> = {
  PENDING: 'text-orange-700',
  SHIPPED: 'text-blue-700',
  DELIVERED: 'text-emerald-700',
  CANCELED: 'text-brand',
};

const recordBadgeClass = computed(() => {
  const status = props.record.status;
  if (!status || !(status in FULFILLMENT_BADGE_CLASSES)) {
    return { bg: 'bg-slate-100', text: 'text-slate-500' };
  }
  return FULFILLMENT_BADGE_CLASSES[status];
});

function getLabelStatusTextClass(status?: FulfillmentLabelResponse['status']): string {
  if (!status || !(status in LABEL_STATUS_TEXT_CLASSES)) {
    return 'text-slate-500';
  }
  return LABEL_STATUS_TEXT_CLASSES[status];
}
</script>

<template>
  <view class="bg-white rounded-2 p-4 shadow-card">
    <view class="flex items-center justify-between gap-3">
      <text class="text-sm font-semibold text-slate-950">
        {{ t('logistics.recordTitle', { number }) }}
      </text>
      <view class="shrink-0 rounded-full px-2.5 py-0.5" :class="recordBadgeClass.bg">
        <text class="text-xs font-medium" :class="recordBadgeClass.text">
          {{ t(record.statusKey) }}
        </text>
      </view>
    </view>
    <view v-if="record.completedAt" class="mt-1.5 text-xs text-slate-400">
      {{ t('logistics.completedAt') }} {{ formatDate(record.completedAt) }}
    </view>

    <view
      v-if="record.items.length"
      class="flex flex-col gap-3 mt-3.5 pb-3.5 border-0 border-b border-solid border-slate-100"
    >
      <view
        v-for="(item, index) in record.items"
        :key="`${item.orderItem?.productVariantId ?? index}-${index}`"
        class="flex items-center gap-3"
      >
        <view class="w-14 h-14 rounded-1.5 bg-slate-100 overflow-hidden shrink-0">
          <image
            v-if="item.orderItem?.itemImageUrl"
            :src="formatImageUrlWithThumbnail(item.orderItem.itemImageUrl, 'S')"
            class="w-full h-full"
            mode="aspectFill"
          />
          <view v-else class="w-full h-full flex items-center justify-center">
            <TIcon name="image" v-bind="{ size: '36rpx', color: ICON_COLOR.subtle }" />
          </view>
        </view>
        <view class="flex-1 min-w-0">
          <text class="text-sm text-slate-950 line-clamp-2 leading-snug">
            {{ item.orderItem?.itemTitle || t('logistics.unknownItem') }}
          </text>
          <text
            v-if="getSpecText(item.orderItem?.productVariantSnapshot?.specValues)"
            class="block text-xs text-slate-400 mt-1"
          >
            {{ getSpecText(item.orderItem?.productVariantSnapshot?.specValues) }}
          </text>
        </view>
        <text class="text-xs text-slate-500 shrink-0">× {{ item.quantity ?? '—' }}</text>
      </view>
    </view>

    <view class="mt-3.5">
      <text v-if="!record.labels.length" class="block text-xs text-slate-400">
        {{ t('logistics.noLabels') }}
      </text>
      <view v-else class="flex flex-col gap-3.5">
        <view
          v-for="(label, index) in record.labels"
          :key="`${label.trackingNumber ?? ''}-${index}`"
          class="flex flex-col gap-2"
          :class="index > 0 ? 'pt-3.5 border-0 border-t border-dashed border-slate-100' : ''"
        >
          <view class="flex items-start justify-between gap-3">
            <text class="text-xs text-slate-500 shrink-0">{{ t('logistics.carrierLabel') }}</text>
            <text class="text-xs font-medium text-slate-950 text-right break-all">
              {{ label.carrier || t('logistics.unknownCarrier') }}
            </text>
          </view>

          <view class="flex items-start justify-between gap-3">
            <text class="text-xs text-slate-500 shrink-0">
              {{ t('logistics.trackingNumberLabel') }}
            </text>
            <view class="flex items-center justify-end gap-2 min-w-0 flex-1">
              <text class="font-mono text-xs text-slate-800 text-right break-all">
                {{ label.trackingNumber || t('logistics.noTrackingNumber') }}
              </text>
              <view
                v-if="label.trackingNumber"
                class="shrink-0 pl-1"
                @tap="emit('copyTrackingNumber', label.trackingNumber)"
              >
                <text class="text-xs font-medium text-brand">{{ t('common.copy') }}</text>
              </view>
            </view>
          </view>

          <view class="flex items-center justify-between gap-3">
            <text class="text-xs text-slate-500 shrink-0">
              {{ t('logistics.labelStatusLabel') }}
            </text>
            <text class="text-xs font-medium" :class="getLabelStatusTextClass(label.status)">
              {{ t(getShippingLabelStatusKey(label.status)) }}
            </text>
          </view>

          <view v-if="label.shippedAt" class="flex items-center justify-between gap-3">
            <text class="text-xs text-slate-500 shrink-0">{{ t('logistics.shippedAt') }}</text>
            <text class="text-xs text-slate-600">{{ formatDate(label.shippedAt) }}</text>
          </view>

          <view v-if="label.deliveredAt" class="flex items-center justify-between gap-3">
            <text class="text-xs text-slate-500 shrink-0">{{ t('logistics.deliveredAt') }}</text>
            <text class="text-xs text-slate-600">{{ formatDate(label.deliveredAt) }}</text>
          </view>

          <view v-if="label.canceledAt" class="flex items-center justify-between gap-3">
            <text class="text-xs text-slate-500 shrink-0">{{ t('logistics.canceledAt') }}</text>
            <text class="text-xs text-slate-600">{{ formatDate(label.canceledAt) }}</text>
          </view>

          <view
            v-if="getTrackingUrl(label)"
            class="flex items-center justify-end gap-0.5 pt-2 mt-1 border-0 border-t border-solid border-slate-100"
            @tap="emit('openTrackingUrl', label)"
          >
            <text class="text-xs font-medium text-brand">
              {{ t('logistics.openTrackingUrl') }}
            </text>
            <TIcon name="chevron-right" v-bind="{ size: '28rpx', color: ICON_COLOR.brand }" />
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
