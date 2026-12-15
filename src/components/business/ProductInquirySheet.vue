<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import type { ContactInformation } from '@halo-dev/api-client';
import AppContactButton from '@/components/common/AppContactButton.vue';
import AppLoadError from '@/components/common/AppLoadError.vue';
import { useAppConfig } from '@/config';
import { formatImageUrl } from '@/helpers/image';
import { ICON_COLOR } from '@/helpers/icon';
import type { ContactMessageCard } from '@/helpers/inquiry';

const props = defineProps<{
  visible: boolean;
  loading: boolean;
  error: 'loadFailed' | 'unavailable' | 'openFailed' | null;
  contacts: ContactInformation[];
  messageCard?: ContactMessageCard;
}>();
const emit = defineEmits<{
  close: [];
  retry: [];
  select: [contact: ContactInformation];
}>();
const { t } = useI18n();
const appConfig = useAppConfig();

const hasWechatContactService = computed(() => {
  let enabled = false;
  // #ifdef MP-WEIXIN
  enabled = Boolean(appConfig.business.contactServiceEnabled);
  // #endif
  return enabled;
});

const showWechatOnlyState = computed(
  () => !props.loading && props.error === 'unavailable' && hasWechatContactService.value,
);

const showLoadError = computed(() => !props.loading && !!props.error && !showWechatOnlyState.value);

const subtitleText = computed(() =>
  hasWechatContactService.value
    ? t('product.inquiry.subtitleWithService')
    : t('product.inquiry.subtitle'),
);
</script>

<template>
  <view v-if="visible" class="fixed inset-0 z-60 flex flex-col justify-end" @touchmove.stop.prevent>
    <view class="absolute inset-0 bg-slate-950/60" @tap="emit('close')" />
    <view
      class="relative bg-white rounded-t-5 px-4 pt-3 pb-safe-sm max-h-82vh flex flex-col"
      @tap.stop
    >
      <view class="w-9 h-1 rounded-full bg-slate-200 mx-auto mb-3" />

      <view class="relative flex flex-col items-center justify-center mb-4 px-9">
        <text class="text-slate-950 text-base font-bold text-center">
          {{ t('product.inquiry') }}
        </text>
        <text class="text-slate-400 text-xs text-center mt-1">
          {{ subtitleText }}
        </text>
        <view
          class="absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center w-8 h-8 rounded-full bg-slate-100"
          @tap="emit('close')"
        >
          <TIcon name="close" v-bind="{ size: '34rpx', color: ICON_COLOR.default }" />
        </view>
      </view>

      <view v-if="loading" class="flex items-center justify-center py-12">
        <text class="text-slate-400 text-sm">{{ t('common.loading') }}</text>
      </view>

      <AppLoadError
        v-else-if="showLoadError && error"
        :text="t(`product.inquiry.${error}`)"
        @retry="emit('retry')"
      />

      <view
        v-else-if="showWechatOnlyState"
        class="flex flex-col items-center justify-center py-8 px-4 text-center"
      >
        <view class="w-14 h-14 rounded-full bg-emerald-50 flex items-center justify-center mb-3">
          <TIcon name="service" v-bind="{ size: '56rpx', color: '#07c160' }" />
        </view>
        <text class="text-slate-600 text-sm leading-relaxed text-center">
          {{ t('product.inquiry.wechatOnlyTip') }}
        </text>
      </view>

      <scroll-view v-else scroll-y class="flex-1 overflow-auto" @touchmove.stop>
        <view class="flex flex-col gap-3 pb-2">
          <template v-for="(contact, index) in contacts" :key="index">
            <view
              v-if="contact.type === 'IMAGE'"
              class="flex flex-col items-center rounded-3 border border-solid border-slate-100 bg-slate-50/60 px-4 py-5"
              @tap="emit('select', contact)"
            >
              <view
                class="w-44 h-44 rounded-3 bg-white border border-solid border-slate-100 shadow-card p-2.5 flex items-center justify-center"
              >
                <image
                  :src="formatImageUrl(contact.image)"
                  mode="aspectFit"
                  class="w-full h-full"
                />
              </view>
              <text
                v-if="contact.label"
                class="text-slate-950 text-sm font-semibold text-center mt-3"
              >
                {{ contact.label }}
              </text>
              <text
                v-if="contact.help"
                class="text-slate-500 text-xs text-center mt-1 break-all leading-relaxed"
              >
                {{ contact.help }}
              </text>
              <text class="text-slate-400 text-xs text-center mt-1.5">
                {{
                  contact.imageHref?.trim()
                    ? t('product.inquiry.imageLinkHint')
                    : t('product.inquiry.imageHint')
                }}
              </text>
            </view>

            <view
              v-else-if="contact.type === 'LINK'"
              class="flex items-center justify-between gap-3 rounded-3 border border-solid border-slate-100 bg-white px-4 py-3.5"
              @tap="emit('select', contact)"
            >
              <view class="flex flex-col gap-1 flex-1 min-w-0">
                <text class="text-slate-950 text-sm font-semibold">
                  {{ contact.label }}
                </text>
                <text class="text-slate-500 text-xs break-all leading-snug">
                  {{ contact.linkLabel || contact.linkUrl }}
                </text>
                <text v-if="contact.help" class="text-slate-400 text-xs break-all">
                  {{ contact.help }}
                </text>
              </view>
              <view class="shrink-0 rounded-full bg-slate-100 px-3 py-1.5">
                <text class="text-slate-700 text-xs font-medium">
                  {{ t('product.inquiry.openLink') }}
                </text>
              </view>
            </view>
          </template>
        </view>
      </scroll-view>

      <view
        v-if="!loading && hasWechatContactService"
        class="pt-3 mt-2 border-0 border-t border-solid border-slate-100"
      >
        <AppContactButton block :message-card="messageCard" class="block w-full">
          <view
            class="w-full h-11 rounded-full bg-[#07c160] flex items-center justify-center gap-2 shadow-sm"
          >
            <TIcon name="service" v-bind="{ size: '34rpx', color: '#ffffff' }" />
            <text class="text-white text-sm font-semibold">
              {{ t('product.inquiry.contactWechatService') }}
            </text>
          </view>
        </AppContactButton>
      </view>
    </view>
  </view>
</template>
