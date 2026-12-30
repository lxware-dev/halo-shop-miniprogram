import type {
  FulfillmentItemResponse,
  FulfillmentLabelResponse,
  FulfillmentUcResponse,
  OrderLogisticsResponse,
  ShipmentTrackingResponse,
} from '@halo-dev/api-client';

const HTTP_TRACKING_URL_REGEXP = /^https?:\/\/\S+$/i;

const FULFILLMENT_STATUS_KEYS: Record<NonNullable<FulfillmentUcResponse['status']>, string> = {
  PENDING: 'logistics.fulfillmentStatus.pending',
  READY: 'logistics.fulfillmentStatus.ready',
  PROCESSING: 'logistics.fulfillmentStatus.processing',
  SHIPPED: 'logistics.fulfillmentStatus.shipped',
  COMPLETED: 'logistics.fulfillmentStatus.completed',
  FAILED: 'logistics.fulfillmentStatus.failed',
  CANCELLED: 'logistics.fulfillmentStatus.cancelled',
};

const LABEL_STATUS_KEYS: Record<NonNullable<FulfillmentLabelResponse['status']>, string> = {
  PENDING: 'logistics.labelStatus.pending',
  SHIPPED: 'logistics.labelStatus.shipped',
  DELIVERED: 'logistics.labelStatus.delivered',
  CANCELED: 'logistics.labelStatus.canceled',
};

const LOGISTICS_STATUS_KEYS: Record<NonNullable<ShipmentTrackingResponse['status']>, string> = {
  PENDING: 'logistics.trackingStatus.pending',
  PICKED_UP: 'logistics.trackingStatus.pickedUp',
  IN_TRANSIT: 'logistics.trackingStatus.inTransit',
  DELIVERED: 'logistics.trackingStatus.delivered',
  EXCEPTION: 'logistics.trackingStatus.exception',
};

export type LogisticsStatusTone = 'warning' | 'info' | 'success' | 'danger' | 'neutral';

const LOGISTICS_STATUS_TONES: Record<
  NonNullable<ShipmentTrackingResponse['status']>,
  LogisticsStatusTone
> = {
  PENDING: 'warning',
  PICKED_UP: 'info',
  IN_TRANSIT: 'info',
  DELIVERED: 'success',
  EXCEPTION: 'danger',
};

const LOGISTICS_TONE_BADGE_CLASSES: Record<LogisticsStatusTone, { bg: string; text: string }> = {
  warning: { bg: 'bg-orange-100', text: 'text-orange-700' },
  info: { bg: 'bg-blue-100', text: 'text-blue-700' },
  success: { bg: 'bg-emerald-100', text: 'text-emerald-700' },
  danger: { bg: 'bg-red-100', text: 'text-brand' },
  neutral: { bg: 'bg-slate-100', text: 'text-slate-500' },
};

const LOGISTICS_TONE_DOT_CLASSES: Record<LogisticsStatusTone, string> = {
  warning: 'bg-orange-400',
  info: 'bg-blue-500',
  success: 'bg-emerald-500',
  danger: 'bg-brand',
  neutral: 'bg-slate-300',
};

export interface ShippingRecord {
  key: string;
  status?: FulfillmentUcResponse['status'];
  statusKey: string;
  completedAt?: string;
  items: FulfillmentItemResponse[];
  labels: FulfillmentLabelResponse[];
}

export interface ShippingPageData {
  records: ShippingRecord[];
  logistics: OrderLogisticsResponse | null;
  recordsError: boolean;
  logisticsError: boolean;
}

export function getFulfillmentStatusKey(status?: string): string {
  return (
    FULFILLMENT_STATUS_KEYS[status as keyof typeof FULFILLMENT_STATUS_KEYS] ?? 'logistics.unknown'
  );
}

export function getShippingLabelStatusKey(status?: string): string {
  return LABEL_STATUS_KEYS[status as keyof typeof LABEL_STATUS_KEYS] ?? 'logistics.unknown';
}

export function getLogisticsStatusKey(status?: string | null): string {
  return LOGISTICS_STATUS_KEYS[status as keyof typeof LOGISTICS_STATUS_KEYS] ?? 'logistics.unknown';
}

export function getLogisticsStatusTone(status?: string | null): LogisticsStatusTone {
  return LOGISTICS_STATUS_TONES[status as keyof typeof LOGISTICS_STATUS_TONES] ?? 'neutral';
}

export function getLogisticsBadgeClasses(status?: string | null): {
  bg: string;
  text: string;
} {
  return LOGISTICS_TONE_BADGE_CLASSES[getLogisticsStatusTone(status)];
}

export function getLogisticsDotClass(status?: string | null): string {
  return LOGISTICS_TONE_DOT_CLASSES[getLogisticsStatusTone(status)];
}

export function getShippingRecords(
  fulfillments: FulfillmentUcResponse[] | null | undefined,
): ShippingRecord[] {
  return (fulfillments ?? [])
    .filter((fulfillment) => fulfillment.type === 'SHIPPING')
    .map((fulfillment, index) => ({
      key: `shipping-${index}`,
      status: fulfillment.status,
      statusKey: getFulfillmentStatusKey(fulfillment.status),
      completedAt: fulfillment.completedAt,
      // Items belong to the fulfillment. The API does not associate them with individual labels.
      items: fulfillment.items ?? [],
      labels: fulfillment.labels ?? [],
    }));
}

export function findShippingLabel(
  fulfillments: FulfillmentUcResponse[] | null | undefined,
): FulfillmentLabelResponse | undefined {
  return getShippingRecords(fulfillments)
    .flatMap((record) => record.labels)
    .find((label) => label.carrier?.trim() || label.trackingNumber?.trim());
}

export function getTrackingUrl(target: { trackingUrl?: string | null }): string | undefined {
  const value = target.trackingUrl?.trim();
  return value && HTTP_TRACKING_URL_REGEXP.test(value) ? value : undefined;
}

/**
 * Match a tracking response to a fulfillment label by label ID first, falling
 * back to the tracking number when one side omits the label ID.
 */
export function getShipmentForLabel(
  shipments: ShipmentTrackingResponse[] | null | undefined,
  label: FulfillmentLabelResponse,
): ShipmentTrackingResponse | undefined {
  const list = shipments ?? [];
  if (label.id != null) {
    const byId = list.find((shipment) => shipment.labelId === label.id);
    if (byId) {
      return byId;
    }
  }
  const trackingNumber = label.trackingNumber?.trim();
  if (!trackingNumber) {
    return undefined;
  }
  return list.find((shipment) => shipment.trackingNumber?.trim() === trackingNumber);
}

export function getUnmatchedShipments(
  records: ShippingRecord[] | null | undefined,
  shipments: ShipmentTrackingResponse[] | null | undefined,
): ShipmentTrackingResponse[] {
  const labels = (records ?? []).flatMap((record) => record.labels);
  return (shipments ?? []).filter(
    (shipment) => !labels.some((label) => getShipmentForLabel([shipment], label) === shipment),
  );
}

export async function loadShippingRecords(
  orderCode: string,
  request: (orderCode: string) => Promise<FulfillmentUcResponse[]>,
): Promise<ShippingRecord[]> {
  if (!orderCode.trim()) {
    throw new Error('Order code is required');
  }
  return getShippingRecords(await request(orderCode));
}

export async function loadShippingPageData(
  orderCode: string,
  requestFulfillments: (orderCode: string) => Promise<FulfillmentUcResponse[] | null | undefined>,
  requestLogistics: (orderCode: string) => Promise<OrderLogisticsResponse | null | undefined>,
): Promise<ShippingPageData> {
  if (!orderCode.trim()) {
    throw new Error('Order code is required');
  }

  const [fulfillmentsResult, logisticsResult] = await Promise.allSettled([
    requestFulfillments(orderCode),
    requestLogistics(orderCode),
  ]);
  const records =
    fulfillmentsResult.status === 'fulfilled' ? getShippingRecords(fulfillmentsResult.value) : [];
  const logistics = logisticsResult.status === 'fulfilled' ? (logisticsResult.value ?? null) : null;
  const hasLogistics = Boolean(logistics?.shipments?.length || logistics?.status);

  if (fulfillmentsResult.status === 'rejected' && !hasLogistics) {
    throw fulfillmentsResult.reason;
  }

  return {
    records,
    logistics,
    recordsError: fulfillmentsResult.status === 'rejected',
    logisticsError: logisticsResult.status === 'rejected',
  };
}
