<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAppConfig } from '@/config';
import type { ContactMessageCard } from '@/helpers/inquiry';

const props = withDefaults(
  defineProps<{
    block?: boolean;
    messageCard?: ContactMessageCard;
  }>(),
  {
    block: false,
    messageCard: undefined,
  },
);

const appConfig = useAppConfig();
const enabled = computed(() => appConfig.business.contactServiceEnabled);
const showMessageCard = computed(() => Boolean(props.messageCard?.title?.trim()));
const { t } = useI18n();
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <button
    v-if="enabled"
    open-type="contact"
    :show-message-card="showMessageCard"
    :send-message-title="messageCard?.title || undefined"
    :send-message-path="messageCard?.path || undefined"
    :send-message-img="messageCard?.imageUrl || undefined"
    class="app-contact-button"
    :class="{ 'app-contact-button--block': block }"
  >
    <slot>
      <text>{{ t('logistics.contactService') }}</text>
    </slot>
  </button>
  <!-- #endif -->
</template>

<style scoped>
.app-contact-button {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background-color: transparent;
  line-height: 1;
}

.app-contact-button--block {
  display: block;
  width: 100%;
}

.app-contact-button::after {
  border: 0;
}
</style>
