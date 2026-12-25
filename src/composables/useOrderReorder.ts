import { computed, readonly, shallowRef } from 'vue';
import type { OrderResponse } from '@halo-dev/api-client';
import { useI18n } from 'vue-i18n';
import { orderApi } from '@/api/modules/order';
import { getCurrentPageUrl } from '@/helpers/auth';
import { getReorderResultView } from '@/helpers/reorder';
import { useAuth } from '@/hooks/useAuth';
import { useCart } from '@/hooks/useCart';
import { sendRequest } from '@/hooks/useRequest';

export function useOrderReorder() {
  const { t } = useI18n();
  const { requireAuth } = useAuth();
  const { fetchCart, goToCart } = useCart();
  const pendingOrderCode = shallowRef<string | null>(null);
  const busy = computed(() => pendingOrderCode.value !== null);

  function showSkippedResult(addedCount: number, content: string) {
    uni.showModal({
      title: t(addedCount > 0 ? 'order.reorder.partialTitle' : 'order.reorder.allSkippedTitle'),
      content,
      showCancel: addedCount > 0,
      cancelText: t('common.cancel'),
      confirmText: t(addedCount > 0 ? 'order.reorder.goToCart' : 'common.confirm'),
      confirmColor: '#ee2b2b',
      success: (result) => {
        if (result.confirm && addedCount > 0) {
          goToCart();
        }
      },
    });
  }

  async function reorder(order: OrderResponse) {
    const code = order.orderCode;
    if (!order.items?.length) {
      uni.showToast({ title: t('order.emptyItemsToast'), icon: 'none' });
      return;
    }
    if (!code || busy.value) {
      return;
    }
    if (!requireAuth({ redirectUrl: getCurrentPageUrl() })) {
      return;
    }

    pendingOrderCode.value = code;
    try {
      const result = await sendRequest(orderApi.reorderOrder(code));
      const view = getReorderResultView(result, order.items);

      if (view.addedCount > 0) {
        try {
          await fetchCart();
        } catch {
          // The server already added the items; keep the reorder result visible.
        }
      }

      if (view.skipped.length > 0) {
        const lines = view.skipped.map((item) =>
          t('order.reorder.skippedItem', {
            title: item.title || t('order.reorder.unknownItem'),
            reason: t(item.reasonKey),
          }),
        );
        showSkippedResult(view.addedCount, lines.join('\n'));
        return;
      }

      if (view.addedCount > 0) {
        uni.showToast({ title: t('order.addedToCart'), icon: 'success', duration: 1500 });
        goToCart();
        return;
      }

      uni.showToast({ title: t('order.reorder.failed'), icon: 'none' });
    } catch {
      uni.showToast({ title: t('order.reorder.failed'), icon: 'none' });
    } finally {
      pendingOrderCode.value = null;
    }
  }

  return {
    pendingOrderCode: readonly(pendingOrderCode),
    busy,
    reorder,
  };
}
