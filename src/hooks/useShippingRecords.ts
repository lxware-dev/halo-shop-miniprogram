import { orderApi } from '@/api/modules/order';
import { loadShippingPageData } from '@/helpers/fulfillment';
import type { ShippingPageData } from '@/helpers/fulfillment';
import { sendRequest, useAsyncQuery } from '@/hooks/useRequest';

export function useShippingRecords() {
  return useAsyncQuery<ShippingPageData, string>(
    (orderCode) =>
      loadShippingPageData(
        orderCode,
        (code) => sendRequest(orderApi.getOrderFulfillments(code)),
        (code) => sendRequest(orderApi.getOrderLogistics(code)),
      ),
    { immediate: false },
  );
}
