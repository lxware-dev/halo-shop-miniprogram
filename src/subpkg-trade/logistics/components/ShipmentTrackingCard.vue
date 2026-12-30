<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import type { ShipmentTrackingResponse, TrackingEventResponse } from '@halo-dev/api-client';
import {
  getLogisticsBadgeClasses,
  getLogisticsDotClass,
  getLogisticsStatusKey,
  getTrackingUrl,
} from '@/helpers/fulfillment';
import { ICON_COLOR } from '@/helpers/icon';
import { formatDate } from '@/utils/format';

const props = defineProps<{
  shipment: ShipmentTrackingResponse;
  number?: number;
}>();
const emit = defineEmits<{
  copyTrackingNumber: [trackingNumber: string];
  openTrackingUrl: [url: string];
}>();
const { t } = useI18n();

const badgeClasses = computed(() => getLogisticsBadgeClasses(props.shipment.status));
const events = computed(() => props.shipment.events ?? []);

function getEventKey(event: TrackingEventResponse, index: number) {
  return `${event.occurredAt ?? ''}-${event.status ?? ''}-${index}`;
}

function onCopyTrackingNumber() {
  const trackingNumber = props.shipment.trackingNumber?.trim();
  if (trackingNumber) {
    emit('copyTrackingNumber', trackingNumber);
  }
}

function onOpenTrackingUrl() {
  const url = getTrackingUrl(props.shipment);
  if (url) {
    emit('openTrackingUrl', url);
  }
}
</script>

<template>
  <view class="bg-white rounded-2 p-4 shadow-card">
    <view class="flex items-center justify-between gap-3">
      <text class="text-sm font-semibold text-slate-950">
        {{
          number ? t('logistics.shipmentTitle', { number }) : t('logistics.trackingDetailsTitle')
        }}
      </text>
      <view class="shrink-0 rounded-full px-2.5 py-0.5" :class="badgeClasses.bg">
        <text class="text-xs font-medium" :class="badgeClasses.text">
          {{ t(getLogisticsStatusKey(shipment.status)) }}
        </text>
      </view>
    </view>

    <view class="mt-3 flex flex-col gap-2">
      <view class="flex items-start justify-between gap-3">
        <text class="text-xs text-slate-500 shrink-0">{{ t('logistics.carrierLabel') }}</text>
        <text class="text-xs font-medium text-slate-950 text-right break-all">
          {{ shipment.carrier || t('logistics.unknownCarrier') }}
        </text>
      </view>

      <view class="flex items-start justify-between gap-3">
        <text class="text-xs text-slate-500 shrink-0">
          {{ t('logistics.trackingNumberLabel') }}
        </text>
        <view class="flex items-center justify-end gap-2 min-w-0 flex-1">
          <text class="font-mono text-xs text-slate-800 text-right break-all">
            {{ shipment.trackingNumber || t('logistics.noTrackingNumber') }}
          </text>
          <view
            v-if="shipment.trackingNumber"
            class="shrink-0 pl-1"
            @tap.stop="onCopyTrackingNumber"
          >
            <text class="text-xs font-medium text-brand">{{ t('common.copy') }}</text>
          </view>
        </view>
      </view>

      <view v-if="shipment.eventAt" class="flex items-center justify-between gap-3">
        <text class="text-xs text-slate-500 shrink-0">{{ t('logistics.eventAt') }}</text>
        <text class="text-xs text-slate-600">{{ formatDate(shipment.eventAt) }}</text>
      </view>

      <view v-if="shipment.deliveredAt" class="flex items-center justify-between gap-3">
        <text class="text-xs text-slate-500 shrink-0">{{ t('logistics.deliveredAt') }}</text>
        <text class="text-xs text-slate-600">{{ formatDate(shipment.deliveredAt) }}</text>
      </view>
    </view>

    <view
      v-if="getTrackingUrl(shipment)"
      class="flex items-center justify-end gap-0.5 pt-2 mt-1 border-0 border-t border-solid border-slate-100"
      @tap="onOpenTrackingUrl"
    >
      <text class="text-xs font-medium text-brand">
        {{ t('logistics.openTrackingUrl') }}
      </text>
      <TIcon name="chevron-right" v-bind="{ size: '28rpx', color: ICON_COLOR.brand }" />
    </view>

    <view class="mt-4 border-t border-t-solid border-t-slate-100 pt-3.5">
      <text class="block text-xs font-medium text-slate-500">
        {{ t('logistics.trackingEventsTitle') }}
      </text>
      <text v-if="!events.length" class="mt-2 block text-xs text-slate-400">
        {{ t('logistics.noEvents') }}
      </text>
      <view v-else class="mt-3 flex flex-col">
        <view
          v-for="(event, index) in events"
          :key="getEventKey(event, index)"
          class="relative flex gap-3 pb-3.5 last:pb-0"
        >
          <view
            v-if="index < events.length - 1"
            class="absolute bottom-0 left-[7rpx] top-[22rpx] w-[1rpx] bg-slate-200"
          />
          <view
            class="relative z-1 mt-1.5 h-2 w-2 shrink-0 rounded-full"
            :class="getLogisticsDotClass(event.status)"
          />
          <view class="min-w-0 flex-1">
            <view class="flex items-center justify-between gap-2">
              <text class="text-xs font-medium text-slate-800">
                {{ t(getLogisticsStatusKey(event.status)) }}
              </text>
              <text v-if="event.occurredAt" class="text-[22rpx] text-slate-400">
                {{ formatDate(event.occurredAt) }}
              </text>
            </view>
            <text
              v-if="event.description"
              class="mt-0.5 block text-xs leading-relaxed text-slate-700"
            >
              {{ event.description }}
            </text>
            <text v-if="event.location" class="mt-0.5 block text-[22rpx] text-slate-400">
              {{ event.location }}
            </text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
