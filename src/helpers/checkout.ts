import type { ShippingFeeDetail } from '@halo-dev/api-client';

/**
 * Halo 2.28 replaces shippingRateName/description with shippingProfileName/shippingZoneName.
 */
export function getShippingMethodText(details: ShippingFeeDetail[] | null | undefined): string {
  const labels: string[] = [];
  for (const detail of details ?? []) {
    const label = [detail.shippingProfileName, detail.shippingZoneName]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(' · ');
    if (label && !labels.includes(label)) {
      labels.push(label);
    }
  }
  return labels.join('；');
}
