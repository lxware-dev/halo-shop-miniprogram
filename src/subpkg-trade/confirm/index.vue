<script setup lang="ts">
import { ref, computed } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import { useAppConfig } from '@/config';
import { checkoutApi } from '@/api/modules/checkout';
import { couponApi } from '@/api/modules/coupon';
import { guardCurrentPageAccess, navigateToPage } from '@/helpers/auth';
import {
  buildCouponSelection,
  getAppliedCouponIds,
  getAvailableCoupons,
  getCheckoutProblemMessageKey,
  getRejectedCouponViews,
} from '@/helpers/coupon';
import { ICON_COLOR } from '@/helpers/icon';
import { addressApi } from '@/api/modules/address';
import { useUserStore } from '@/store';
import { sendRequest, useQuery } from '@/hooks/useRequest';
import {
  formatPrice,
  formatCurrency,
  formatDate,
  maskPhone,
  joinName,
  joinAddress,
} from '@/utils/format';
import { getSpecText } from '@/helpers/order';
import { getShippingMethodText } from '@/helpers/checkout';
import type {
  CheckoutContextResponse,
  CheckoutItemResponse,
  CouponRejection,
  CouponResponse,
  CustomerCouponResponse,
  MpCheckoutSubmitRequest,
  PrepareCheckoutRequest,
  UserAddressUpsertRequest,
  UserAddressResponse,
} from '@halo-dev/api-client';
import { formatImageUrlWithThumbnail } from '@/helpers/image';

// From cart: items=[{ cartItemId, quantity }]
// From buy now: variantId=10&quantity=2
interface CheckoutPrepareItemPayload {
  cartItemId?: number;
  productVariantId?: number;
  quantity: number;
}

const loading = ref(true);
const submitting = ref(false);
const { t } = useI18n();
const userStore = useUserStore();
const { currencySymbol } = useAppConfig().business;
const context = ref<CheckoutContextResponse | null>(null);
const selectedAddress = ref<UserAddressResponse | null>(null);
const localAddresses = ref<UserAddressResponse[]>([]);
const contextAddress = ref<UserAddressUpsertRequest | null>(null);
const basePreparePayload = ref<PrepareCheckoutRequest | null>(null);
const remark = ref('');
const hasInitialized = ref(false);
const selectedCouponIds = ref<number[]>([]);
const appliedDiscountCode = ref('');
const rejectedCoupons = ref<CouponRejection[]>([]);

const couponSheetVisible = ref(false);
const draftCouponIds = ref<number[]>([]);
const draftDiscountCode = ref('');
const myCoupons = ref<CustomerCouponResponse[]>([]);
const claimableCoupons = ref<CouponResponse[]>([]);
const couponsLoading = ref(false);
const couponsLoaded = ref(false);
const myCouponsError = ref(false);
const claimableCouponsError = ref(false);
const claimingCouponId = ref<number | null>(null);
let couponsLoadToken = 0;
const { run: runAddressesQuery } = useQuery<UserAddressResponse[], Record<string, never>>(
  () => addressApi.getAddresses(),
  {
    immediate: false,
  },
);
const { loading: syncingContext, run: runPrepareCheckout } = useQuery<
  CheckoutContextResponse,
  PrepareCheckoutRequest
>((payload) => checkoutApi.prepareCheckout(payload), {
  immediate: false,
});

function parseCheckoutItems(raw?: string): CheckoutPrepareItemPayload[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(decodeURIComponent(raw));
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((item) => ({
        cartItemId:
          item?.cartItemId == null || item.cartItemId === '' ? undefined : Number(item.cartItemId),
        productVariantId: Number(item?.productVariantId),
        quantity: Number(item?.quantity ?? 1),
      }))
      .filter(
        (item) =>
          ((Number.isInteger(item.cartItemId) && (item.cartItemId ?? 0) > 0) ||
            (Number.isInteger(item.productVariantId) && (item.productVariantId ?? 0) > 0)) &&
          Number.isInteger(item.quantity) &&
          item.quantity > 0,
      );
  } catch {
    return [];
  }
}

onLoad(async (options) => {
  if (!guardCurrentPageAccess()) {
    loading.value = false;
    hasInitialized.value = true;
    return;
  }

  let createPayload: PrepareCheckoutRequest | null = null;

  if (options?.variantId) {
    createPayload = {
      source: 'BUY_NOW',
      items: [
        {
          productVariantId: Number(options.variantId),
          quantity: Number(options.quantity ?? 1),
        },
      ],
    };
  } else if (options?.items) {
    const checkoutItems = parseCheckoutItems(options.items);
    createPayload = {
      source: 'CART',
      items: checkoutItems,
    };
  }

  if (!createPayload || !createPayload.items?.length) {
    uni.showToast({ title: t('checkout.invalidParams'), icon: 'none' });
    loading.value = false;
    hasInitialized.value = true;
    return;
  }

  basePreparePayload.value = createPayload;

  try {
    await loadAddresses();
    await refreshCheckoutContext(selectedAddress.value?.id);
  } catch {
    uni.showToast({ title: t('checkout.initFailed'), icon: 'none' });
  } finally {
    loading.value = false;
    hasInitialized.value = true;
  }
});

onShow(() => {
  if (!guardCurrentPageAccess()) {
    return;
  }
  if (!hasInitialized.value || loading.value || !basePreparePayload.value) {
    return;
  }
  syncLatestSelectedAddress().catch(() => {
    // ignore
  });
});

const items = computed<CheckoutItemResponse[]>(() => context.value?.items ?? []);

const totalQuantity = computed(() =>
  items.value.reduce((sum, item) => sum + (item.quantity ?? 0), 0),
);

const saleTotalAmount = computed(() => context.value?.calculateResult?.saleTotalAmount ?? 0);

const shippingFee = computed(() => context.value?.calculateResult?.shippingFeeAmount ?? 0);

const totalDiscountAmount = computed(
  () => context.value?.calculateResult?.totalDiscountAmount ?? 0,
);
const discountAmount = computed(() => context.value?.calculateResult?.discountAmount ?? 0);
const couponDiscountAmount = computed(
  () => context.value?.calculateResult?.couponDiscountAmount ?? 0,
);
const totalSavings = computed(
  () => totalDiscountAmount.value + discountAmount.value + couponDiscountAmount.value,
);
const appliedOffersAmount = computed(() => discountAmount.value + couponDiscountAmount.value);
const appliedDiscountName = computed(() => context.value?.calculateResult?.discountName ?? '');
const rejectedCouponViews = computed(() => getRejectedCouponViews(rejectedCoupons.value));
const availableCoupons = computed(() => getAvailableCoupons(myCoupons.value));
const draftAppliedDiscountName = computed(() => {
  const draftCode = draftDiscountCode.value.trim().toUpperCase();
  if (draftCode && draftCode === appliedDiscountCode.value.toUpperCase()) {
    return appliedDiscountName.value;
  }
  return '';
});

const payableAmount = computed(() => context.value?.calculateResult?.payableAmount ?? 0);
const isShippingRequired = computed(() => context.value?.isShippingRequired !== false);
const shippingPending = computed(() => context.value?.calculateResult?.shippingPending === true);
const shippingDetails = computed(() => context.value?.calculateResult?.shippingDetails ?? []);
const shippingMethodText = computed(() => getShippingMethodText(shippingDetails.value));

const addressDisplayName = computed(() => {
  if (selectedAddress.value) {
    return joinName(selectedAddress.value.lastName, selectedAddress.value.firstName);
  }
  if (!contextAddress.value) {
    return '';
  }
  return joinName(contextAddress.value.lastName, contextAddress.value.firstName);
});

const addressDisplayPhone = computed(() =>
  maskPhone(selectedAddress.value?.contactPhone ?? contextAddress.value?.contactPhone ?? ''),
);

const addressDisplayText = computed(() => {
  if (selectedAddress.value) {
    const { province, city, district, streetAddress } = selectedAddress.value;
    return joinAddress(province, city, district, streetAddress);
  }
  if (!contextAddress.value) {
    return '';
  }
  const { streetAddress } = contextAddress.value;
  return streetAddress ?? '';
});

const hasAddress = computed(() => {
  if (!isShippingRequired.value) {
    return true;
  }
  return Boolean(selectedAddress.value || contextAddress.value);
});

async function loadAddresses() {
  try {
    const addresses = await runAddressesQuery({});
    if (addresses?.length) {
      localAddresses.value = addresses;
      selectedAddress.value = addresses.find((a) => a.isDefault) ?? addresses[0];
      return;
    }
    localAddresses.value = [];
  } catch {
    // ignore
    localAddresses.value = [];
  }
}

function syncAddressByContext(ctx: CheckoutContextResponse) {
  contextAddress.value = ctx.userAddress ?? null;
  if (!ctx.selectedAddressId) {
    selectedAddress.value = null;
    return;
  }
  const matched = localAddresses.value.find((addr) => addr.id === ctx.selectedAddressId);
  if (matched) {
    selectedAddress.value = matched;
    return;
  }
  selectedAddress.value = null;
}

async function syncLatestSelectedAddress() {
  await loadAddresses();
  if (!isShippingRequired.value) {
    return;
  }
  const preferredAddressId =
    selectedAddress.value?.id ??
    context.value?.selectedAddressId ??
    localAddresses.value.find((addr) => addr.isDefault)?.id;
  const latestSelectedAddress =
    (preferredAddressId != null
      ? localAddresses.value.find((addr) => addr.id === preferredAddressId)
      : null) ??
    localAddresses.value.find((addr) => addr.isDefault) ??
    localAddresses.value[0] ??
    null;
  selectedAddress.value = latestSelectedAddress;
  await refreshCheckoutContext(latestSelectedAddress?.id);
}

interface CheckoutSelectionOverride {
  couponIds?: number[];
  discountCode?: string;
}

async function refreshCheckoutContext(
  selectedAddressId?: number,
  selection?: CheckoutSelectionOverride,
) {
  if (!basePreparePayload.value) {
    return null;
  }
  const couponSelection = buildCouponSelection(
    selection?.couponIds ?? selectedCouponIds.value,
    selection?.discountCode ?? appliedDiscountCode.value,
  );
  const payload: PrepareCheckoutRequest = {
    ...basePreparePayload.value,
    selectedAddressId,
    ...couponSelection,
  };
  const ctx = await runPrepareCheckout(payload);
  if (!ctx) {
    return null;
  }
  context.value = ctx;
  selectedCouponIds.value = getAppliedCouponIds(ctx.calculateResult);
  appliedDiscountCode.value = ctx.calculateResult?.discountCode?.trim() ?? '';
  rejectedCoupons.value = ctx.calculateResult?.rejectedCoupons ?? [];
  if (selection) {
    draftCouponIds.value = [...selectedCouponIds.value];
    draftDiscountCode.value = appliedDiscountCode.value;
  }
  syncAddressByContext(ctx);
  return ctx;
}

function goSelectAddress() {
  if (!isShippingRequired.value) {
    return;
  }
  const pages = getCurrentPages();
  const currentPage = pages.at(-1) as any;

  navigateToPage('/subpkg-mine/address-list/index?mode=select');

  if (currentPage) {
    currentPage.onAddressSelected = (address: UserAddressResponse) => {
      applySelectedAddress(address).catch((error) => {
        const key = getCheckoutProblemMessageKey(error);
        uni.showToast({ title: t(key ?? 'checkout.updateAddressFailed'), icon: 'none' });
      });
    };
  }
}

async function applySelectedAddress(address: UserAddressResponse) {
  selectedAddress.value = address;
  await refreshCheckoutContext(address.id);
}

async function loadCoupons(force = false) {
  if (
    (couponsLoading.value && !force) ||
    (!force && couponsLoaded.value) ||
    !userStore.isLoggedIn
  ) {
    return;
  }
  const token = ++couponsLoadToken;
  couponsLoading.value = true;
  try {
    const [mineResult, claimableResult] = await Promise.allSettled([
      sendRequest(couponApi.getMyCoupons()),
      sendRequest(couponApi.getClaimableCoupons()),
    ]);
    if (token !== couponsLoadToken) {
      return;
    }
    if (mineResult.status === 'fulfilled') {
      myCoupons.value = mineResult.value ?? [];
      myCouponsError.value = false;
    } else {
      myCouponsError.value = true;
    }
    if (claimableResult.status === 'fulfilled') {
      claimableCoupons.value = claimableResult.value ?? [];
      claimableCouponsError.value = false;
    } else {
      claimableCouponsError.value = true;
    }
    couponsLoaded.value = true;
  } finally {
    if (token === couponsLoadToken) {
      couponsLoading.value = false;
    }
  }
}

function openCouponSheet() {
  if (syncingContext.value) {
    return;
  }
  draftCouponIds.value = [...selectedCouponIds.value];
  draftDiscountCode.value = appliedDiscountCode.value;
  couponSheetVisible.value = true;
  void loadCoupons(true);
}

function closeCouponSheet() {
  couponSheetVisible.value = false;
}

function toggleDraftCoupon(couponId?: number) {
  if (couponId == null) {
    return;
  }
  if (draftCouponIds.value.includes(couponId)) {
    draftCouponIds.value = draftCouponIds.value.filter((id) => id !== couponId);
    return;
  }
  draftCouponIds.value = [...draftCouponIds.value, couponId];
}

function isDraftCouponSelected(couponId?: number) {
  return couponId != null && draftCouponIds.value.includes(couponId);
}

function clearDraftCouponSelection() {
  draftCouponIds.value = [];
  draftDiscountCode.value = '';
}

function couponValueText(coupon: CouponResponse | CustomerCouponResponse) {
  if (coupon.calculationType === 'PERCENTAGE') {
    return t('checkout.coupon.percentValue', { value: coupon.discountValue ?? 0 });
  }
  return t('checkout.coupon.amountValue', {
    amount: formatCurrency(coupon.discountValue ?? 0),
  });
}

function couponConditionText(coupon: CouponResponse | CustomerCouponResponse) {
  const parts: string[] = [];
  if ((coupon.minOrderAmount ?? 0) > 0) {
    parts.push(t('checkout.coupon.minOrder', { amount: formatCurrency(coupon.minOrderAmount) }));
  }
  if (coupon.calculationType === 'PERCENTAGE' && (coupon.maxDiscountAmount ?? 0) > 0) {
    parts.push(
      t('checkout.coupon.maxDiscount', { amount: formatCurrency(coupon.maxDiscountAmount) }),
    );
  }
  if ('expiresAt' in coupon && coupon.expiresAt) {
    parts.push(
      t('checkout.coupon.expiresAt', { date: formatDate(coupon.expiresAt, 'YYYY-MM-DD') }),
    );
  } else if ('endsAt' in coupon && coupon.endsAt) {
    parts.push(t('checkout.coupon.claimEndsAt', { date: formatDate(coupon.endsAt, 'YYYY-MM-DD') }));
  }
  if ('validDays' in coupon && (coupon.validDays ?? 0) > 0) {
    parts.push(t('checkout.coupon.validDays', { days: coupon.validDays }));
  }
  return parts.join(' · ');
}

async function applyCouponSelection(
  couponIds: number[] = draftCouponIds.value,
  discountCode: string = draftDiscountCode.value,
) {
  if (syncingContext.value || !context.value) {
    return;
  }
  const addressId = selectedAddress.value?.id ?? context.value.selectedAddressId;
  const requestedCode = discountCode.trim();
  try {
    const ctx = await refreshCheckoutContext(addressId, { couponIds, discountCode: requestedCode });
    couponSheetVisible.value = false;
    if (requestedCode && !ctx?.calculateResult?.discountCode) {
      uni.showToast({ title: t('checkout.discountError.noDiscount'), icon: 'none' });
    }
  } catch (error) {
    const key = getCheckoutProblemMessageKey(error);
    uni.showToast({ title: t(key ?? 'checkout.coupon.applyFailed'), icon: 'none' });
  }
}

async function onClaimCoupon(coupon: CouponResponse) {
  if (coupon.id == null || claimingCouponId.value != null || !userStore.isLoggedIn) {
    return;
  }
  claimingCouponId.value = coupon.id;
  try {
    const claimedId = await sendRequest(couponApi.claimCoupon(coupon.id));
    uni.showToast({ title: t('checkout.coupon.claimed'), icon: 'success' });
    await loadCoupons(true);
    const nextId =
      typeof claimedId === 'number'
        ? claimedId
        : myCoupons.value.find(
            (item) =>
              item.couponId === coupon.id &&
              item.status === 'AVAILABLE' &&
              (item.id == null || !draftCouponIds.value.includes(item.id)),
          )?.id;
    if (typeof nextId === 'number' && !draftCouponIds.value.includes(nextId)) {
      draftCouponIds.value = [...draftCouponIds.value, nextId];
    }
  } catch (error) {
    const key = getCheckoutProblemMessageKey(error);
    uni.showToast({ title: t(key ?? 'checkout.coupon.claimFailed'), icon: 'none' });
  } finally {
    claimingCouponId.value = null;
  }
}

function getItemSpecText(item: CheckoutItemResponse): string {
  return getSpecText(item.productVariant?.specValues);
}

function buildSubmitItems(source: MpCheckoutSubmitRequest['source']) {
  if (source === 'CART') {
    return (basePreparePayload.value?.items ?? [])
      .map((item, index) => ({
        cartItemId: item.cartItemId,
        quantity: item.quantity ?? items.value[index]?.quantity ?? 1,
      }))
      .filter(
        (item): item is { cartItemId: number; quantity: number } =>
          typeof item.cartItemId === 'number' &&
          Number.isInteger(item.quantity) &&
          item.quantity > 0,
      );
  }

  return items.value
    .map((item) => ({
      productVariantId: item.productVariant?.id,
      quantity: item.quantity ?? 1,
    }))
    .filter(
      (item): item is { productVariantId: number; quantity: number } =>
        typeof item.productVariantId === 'number',
    );
}

async function handleSubmit() {
  if (submitting.value) {
    return;
  }
  if (syncingContext.value) {
    uni.showToast({ title: t('checkout.syncing'), icon: 'none' });
    return;
  }
  if (isShippingRequired.value && !hasAddress.value) {
    uni.showToast({ title: t('checkout.selectAddress'), icon: 'none' });
    return;
  }
  if (!context.value) {
    return;
  }
  const submitSource = context.value.source === 'BUY_NOW' ? 'BUY_NOW' : 'CART';
  const submitItems = buildSubmitItems(submitSource);
  if (!submitItems.length) {
    uni.showToast({ title: t('checkout.emptyItems'), icon: 'none' });
    return;
  }

  const submitAddressId = selectedAddress.value?.id ?? context.value.selectedAddressId;
  submitting.value = true;
  try {
    const payload: MpCheckoutSubmitRequest = {
      source: submitSource,
      items: submitItems,
      expectedPayableAmount: payableAmount.value,
      customerNotes: remark.value || undefined,
      ...buildCouponSelection(selectedCouponIds.value, appliedDiscountCode.value),
    };
    if (isShippingRequired.value) {
      payload.selectedAddressId = submitAddressId;
      if (!submitAddressId && context.value.userAddress) {
        payload.userAddress = context.value.userAddress;
      }
    }
    const { order } = await sendRequest(checkoutApi.submitOrder(payload));

    if (!order?.orderCode) {
      uni.showToast({ title: t('checkout.submitMissingOrderCode'), icon: 'none' });
      return;
    }
    uni.redirectTo({
      url: `/subpkg-trade/payment/index?orderCode=${order.orderCode}`,
    });
  } catch (error) {
    const key = getCheckoutProblemMessageKey(error);
    if (!key) {
      uni.showToast({ title: t('checkout.submitFailed'), icon: 'none' });
      return;
    }
    uni.showToast({ title: t(key), icon: 'none' });
    if (key.startsWith('checkout.discountError')) {
      appliedDiscountCode.value = '';
      draftDiscountCode.value = '';
      void refreshCheckoutContext(submitAddressId).catch(() => {});
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <view v-if="loading" class="flex flex-col items-center justify-center min-h-screen bg-bg-page">
    <text class="text-slate-400 text-sm">{{ $t('common.loading') }}</text>
  </view>

  <view
    v-else
    class="flex flex-col border-0 border-t-1 border-solid border-gray-100 bg-bg-page min-h-screen"
  >
    <scroll-view scroll-y class="flex-1 pb-30">
      <view class="bg-white">
        <view
          class="flex items-center justify-between px-4"
          :class="isShippingRequired ? 'py-2 min-h-22' : 'py-3 min-h-14'"
          @tap="goSelectAddress"
        >
          <view
            class="flex items-center flex-1 min-w-0"
            :class="isShippingRequired ? 'gap-4' : 'gap-2'"
          >
            <view
              class="flex items-center justify-center rounded-3 shrink-0 bg-brand/10"
              :class="isShippingRequired ? 'w-10 h-10' : 'w-8 h-8'"
            >
              <TIcon name="location" v-bind="{ size: '40rpx', color: ICON_COLOR.brand }" />
            </view>

            <view
              v-if="isShippingRequired && hasAddress"
              class="flex flex-col gap-1 flex-1 min-w-0"
            >
              <view class="flex items-center gap-2">
                <text class="text-slate-950 text-4 font-medium">
                  {{ addressDisplayName }}
                </text>
                <text class="text-slate-500 text-sm">{{ addressDisplayPhone }}</text>
              </view>
              <text class="text-slate-600 text-sm leading-normal line-clamp-2">
                {{ addressDisplayText }}
              </text>
            </view>

            <view v-else-if="isShippingRequired" class="flex flex-col gap-1">
              <text class="text-slate-950 text-base font-medium">{{
                $t('checkout.addAddress')
              }}</text>
              <text class="text-slate-400 text-sm">{{ $t('checkout.addAddressDesc') }}</text>
            </view>

            <view v-else class="flex flex-col gap-1">
              <text class="text-slate-950 text-sm font-medium">{{
                $t('checkout.noAddressNeeded')
              }}</text>
            </view>
          </view>

          <TIcon
            v-if="isShippingRequired"
            name="chevron-right"
            v-bind="{ size: '48rpx', color: ICON_COLOR.muted }"
          />
        </view>

        <view class="mx-4 border-0 border-b border-dashed border-slate-200" />
      </view>

      <view class="bg-white mt-2 px-4 py-4 flex flex-col gap-4">
        <view v-for="(item, idx) in items" :key="idx" class="flex gap-3 items-start">
          <view class="shrink-0 rounded-1 overflow-hidden bg-slate-100 w-24 h-24">
            <image
              :src="
                formatImageUrlWithThumbnail(
                  item.productVariant?.imageUrl ?? item.product?.coverImageUrl ?? '',
                  'S',
                )
              "
              mode="aspectFill"
              class="w-full h-full"
            />
          </view>

          <view class="flex-1 flex flex-col justify-between self-stretch min-w-0">
            <view class="flex flex-col gap-1">
              <text class="text-slate-950 text-sm leading-snug line-clamp-2">
                {{ item.product?.title }}
              </text>
              <text v-if="getItemSpecText(item)" class="text-slate-400 text-xs">
                {{ getItemSpecText(item) }}
              </text>
            </view>

            <view class="flex items-end justify-between">
              <text class="text-brand text-base font-bold">
                {{ formatCurrency(item.price, { withSpace: true }) }}
              </text>
              <text class="text-slate-400 text-sm">x {{ item.quantity }}</text>
            </view>
          </view>
        </view>
      </view>

      <view class="bg-white mt-2 px-4">
        <view class="flex items-center justify-between py-4">
          <text class="text-slate-950 text-sm">{{ $t('checkout.productAmount') }}</text>
          <text class="text-slate-950 text-sm">
            {{ formatCurrency(saleTotalAmount, { withSpace: true }) }}
          </text>
        </view>

        <view
          class="flex items-center justify-between py-4 border-0 border-t border-solid border-slate-50"
        >
          <text class="text-slate-950 text-sm">{{ $t('checkout.shippingFee') }}</text>
          <text class="text-slate-950 text-sm">
            {{
              !isShippingRequired
                ? $t('checkout.noShipping')
                : shippingPending
                  ? $t('checkout.shippingPending')
                  : shippingFee > 0
                    ? formatCurrency(shippingFee, { withSpace: true })
                    : $t('checkout.freeShipping')
            }}
          </text>
        </view>

        <view
          v-if="isShippingRequired && !shippingPending && shippingDetails.length"
          class="flex items-center justify-between py-4 border-0 border-t border-solid border-slate-50"
        >
          <text class="text-slate-950 text-sm">{{ $t('checkout.shippingMethod') }}</text>
          <text class="text-slate-500 text-sm text-right max-w-60 line-clamp-2">
            {{ shippingMethodText || $t('checkout.standardShipping') }}
          </text>
        </view>

        <view
          class="flex items-center justify-between gap-3 py-4 border-0 border-t border-solid border-slate-50"
          :class="{ 'opacity-60': syncingContext }"
          @tap="openCouponSheet"
        >
          <text class="text-slate-950 text-sm shrink-0">
            {{ $t('checkout.couponsAndDiscount') }}
          </text>
          <view class="flex items-center gap-1 min-w-0">
            <text v-if="appliedOffersAmount > 0" class="text-brand text-sm shrink-0">
              -{{ formatCurrency(appliedOffersAmount, { withSpace: true }) }}
            </text>
            <text v-else class="text-slate-400 text-sm truncate">
              {{ $t('checkout.selectCoupons') }}
            </text>
            <TIcon name="chevron-right" v-bind="{ size: '32rpx', color: ICON_COLOR.muted }" />
          </view>
        </view>

        <view
          v-if="discountAmount > 0"
          class="flex items-center justify-between py-4 border-0 border-t border-solid border-slate-50"
        >
          <text class="text-slate-950 text-sm">
            {{
              appliedDiscountName
                ? $t('checkout.orderDiscountNamed', { name: appliedDiscountName })
                : $t('checkout.orderDiscount')
            }}
          </text>
          <text class="text-brand text-sm"
            >-{{ formatCurrency(discountAmount, { withSpace: true }) }}</text
          >
        </view>

        <view
          v-if="couponDiscountAmount > 0"
          class="flex items-center justify-between py-4 border-0 border-t border-solid border-slate-50"
        >
          <text class="text-slate-950 text-sm">{{ $t('checkout.couponDiscount') }}</text>
          <text class="text-brand text-sm"
            >-{{ formatCurrency(couponDiscountAmount, { withSpace: true }) }}</text
          >
        </view>

        <view v-if="rejectedCouponViews.length" class="mb-4 rounded-1.5 bg-amber-50 p-3">
          <text class="block text-xs font-medium text-amber-800">
            {{ $t('checkout.couponRejection.title') }}
          </text>
          <text
            v-for="item in rejectedCouponViews"
            :key="item.key"
            class="mt-1 block text-[23rpx] leading-relaxed text-amber-700"
          >
            {{
              $t('checkout.couponRejection.item', {
                name: item.couponName || $t('checkout.coupon.unnamed'),
                reason: $t(item.reasonKey),
              })
            }}
          </text>
        </view>

        <view class="flex items-center gap-3 py-4 border-0 border-t border-solid border-slate-50">
          <text class="text-slate-950 text-sm shrink-0">{{ $t('checkout.remark') }}</text>
          <input
            v-model="remark"
            class="flex-1 text-sm text-slate-950"
            :placeholder="$t('checkout.remarkPlaceholder')"
            placeholder-style="color: #cbd5e1"
            :maxlength="200"
          />
        </view>
      </view>

      <view class="bg-white mt-2 px-4 py-4 flex items-center justify-end gap-2">
        <text class="text-slate-500 text-xs">{{
          $t('checkout.totalItems', { count: totalQuantity })
        }}</text>
        <view class="flex items-center">
          <text class="text-slate-950 text-sm">{{ $t('checkout.totalAmount') }}</text>
          <text class="text-brand text-xl font-bold">
            {{ formatCurrency(payableAmount, { withSpace: true }) }}
          </text>
        </view>
      </view>
    </scroll-view>

    <view
      class="fixed bottom-0 left-0 right-0 z-10 bg-white border-0 border-t border-solid border-slate-100 px-4 pt-3 flex items-center justify-between pb-safe"
    >
      <view class="flex flex-col gap-0.5">
        <view class="flex items-baseline gap-0.5">
          <text class="text-brand text-sm font-bold">{{ currencySymbol }}</text>
          <text class="text-brand text-6 font-bold">
            {{ formatPrice(payableAmount) }}
          </text>
        </view>
        <text v-if="totalSavings > 0" class="text-slate-400 text-2.5">
          {{ $t('checkout.discount', { amount: formatCurrency(totalSavings) }) }}
        </text>
      </view>

      <view
        class="flex items-center justify-center rounded-3 px-8 py-3"
        :class="submitting || syncingContext ? 'opacity-60 bg-brand' : 'bg-brand'"
        @tap="handleSubmit"
      >
        <text class="text-white text-base font-medium">
          {{
            submitting
              ? $t('checkout.submitting')
              : syncingContext
                ? $t('cart.updating')
                : $t('checkout.submit')
          }}
        </text>
      </view>
    </view>

    <view v-if="couponSheetVisible" class="fixed inset-0 z-50 flex flex-col justify-end">
      <view class="absolute inset-0 bg-black/40" @tap="closeCouponSheet" />
      <view class="relative bg-white rounded-t-3 flex flex-col" style="max-height: 78vh">
        <view
          class="flex items-center justify-between px-4 py-3 border-0 border-b border-solid border-slate-100"
        >
          <text class="text-base font-semibold text-slate-950">
            {{ $t('checkout.coupon.sheetTitle') }}
          </text>
          <view
            role="button"
            class="flex items-center justify-center w-8 h-8"
            @tap="closeCouponSheet"
          >
            <TIcon name="close" v-bind="{ size: '36rpx', color: ICON_COLOR.muted }" />
          </view>
        </view>

        <scroll-view scroll-y class="flex-1" style="max-height: 58vh">
          <view class="px-4 pt-3 pb-4">
            <view class="flex items-center justify-between">
              <text class="text-xs font-medium text-slate-500">
                {{ $t('checkout.coupon.availableTitle') }}
              </text>
              <text v-if="availableCoupons.length" class="text-[22rpx] text-slate-400">
                {{ availableCoupons.length }}
              </text>
            </view>

            <view v-if="couponsLoading && !couponsLoaded" class="flex justify-center py-6">
              <text class="text-xs text-slate-400">{{ $t('common.loading') }}</text>
            </view>
            <view v-else-if="myCouponsError" class="flex items-center justify-between py-3">
              <text class="text-xs text-slate-400">{{ $t('checkout.coupon.loadFailed') }}</text>
              <text class="text-xs font-medium text-brand" @tap="loadCoupons(true)">
                {{ $t('common.retry') }}
              </text>
            </view>
            <text v-else-if="!availableCoupons.length" class="block py-3 text-xs text-slate-400">
              {{ $t('checkout.coupon.emptyAvailable') }}
            </text>
            <view v-else class="mt-1">
              <view
                v-for="(coupon, index) in availableCoupons"
                :key="coupon.id ?? index"
                class="flex items-center gap-3 py-3"
                :class="index > 0 ? 'border-0 border-t border-solid border-slate-50' : ''"
                @tap="toggleDraftCoupon(coupon.id)"
              >
                <view
                  class="w-5 h-5 rounded-full border border-solid flex items-center justify-center shrink-0"
                  :class="
                    isDraftCouponSelected(coupon.id) ? 'bg-brand border-brand' : 'border-slate-300'
                  "
                >
                  <TIcon
                    v-if="isDraftCouponSelected(coupon.id)"
                    name="check"
                    v-bind="{ size: '24rpx', color: ICON_COLOR.inverse }"
                  />
                </view>
                <view class="flex-1 min-w-0">
                  <view class="flex items-start justify-between gap-3">
                    <text class="text-sm font-medium text-slate-950 flex-1 min-w-0">
                      {{ coupon.couponName || $t('checkout.coupon.unnamed') }}
                    </text>
                    <text class="text-sm font-semibold text-brand shrink-0">
                      {{ couponValueText(coupon) }}
                    </text>
                  </view>
                  <text
                    v-if="coupon.description"
                    class="mt-0.5 block text-xs leading-snug text-slate-500"
                  >
                    {{ coupon.description }}
                  </text>
                  <text
                    v-if="couponConditionText(coupon)"
                    class="mt-0.5 block text-[22rpx] leading-snug text-slate-400"
                  >
                    {{ couponConditionText(coupon) }}
                  </text>
                </view>
              </view>
            </view>
          </view>

          <view class="px-4 pb-4 border-0 border-t border-solid border-slate-100 pt-4">
            <text class="text-xs font-medium text-slate-500">
              {{ $t('checkout.coupon.claimableTitle') }}
            </text>
            <view v-if="couponsLoading && !couponsLoaded" class="flex justify-center py-6">
              <text class="text-xs text-slate-400">{{ $t('common.loading') }}</text>
            </view>
            <view v-else-if="claimableCouponsError" class="flex items-center justify-between py-3">
              <text class="text-xs text-slate-400">{{ $t('checkout.coupon.loadFailed') }}</text>
              <text class="text-xs font-medium text-brand" @tap="loadCoupons(true)">
                {{ $t('common.retry') }}
              </text>
            </view>
            <text v-else-if="!claimableCoupons.length" class="block py-3 text-xs text-slate-400">
              {{ $t('checkout.coupon.emptyClaimable') }}
            </text>
            <view v-else class="mt-1">
              <view
                v-for="(coupon, index) in claimableCoupons"
                :key="coupon.id ?? index"
                class="flex items-center gap-3 py-3"
                :class="index > 0 ? 'border-0 border-t border-solid border-slate-50' : ''"
              >
                <view class="flex-1 min-w-0">
                  <view class="flex items-start justify-between gap-3">
                    <text class="text-sm font-medium text-slate-950 flex-1 min-w-0">
                      {{ coupon.name || $t('checkout.coupon.unnamed') }}
                    </text>
                    <text class="text-sm font-semibold text-brand shrink-0">
                      {{ couponValueText(coupon) }}
                    </text>
                  </view>
                  <text
                    v-if="coupon.description"
                    class="mt-0.5 block text-xs leading-snug text-slate-500"
                  >
                    {{ coupon.description }}
                  </text>
                  <text
                    v-if="couponConditionText(coupon)"
                    class="mt-0.5 block text-[22rpx] leading-snug text-slate-400"
                  >
                    {{ couponConditionText(coupon) }}
                  </text>
                </view>
                <view
                  role="button"
                  class="shrink-0 rounded-full bg-brand/10 px-3 py-1.5"
                  :class="{ 'opacity-60': claimingCouponId === coupon.id }"
                  @tap.stop="onClaimCoupon(coupon)"
                >
                  <text class="text-xs font-medium text-brand">
                    {{
                      claimingCouponId === coupon.id
                        ? $t('checkout.coupon.claiming')
                        : $t('checkout.coupon.claim')
                    }}
                  </text>
                </view>
              </view>
            </view>
          </view>

          <view class="px-4 pt-4 pb-6 border-0 border-t border-solid border-slate-100">
            <text class="text-xs font-medium text-slate-500">
              {{ $t('checkout.coupon.discountCodeTitle') }}
            </text>
            <input
              v-model="draftDiscountCode"
              class="mt-2 h-10 px-3 rounded-full bg-slate-100 text-sm text-slate-950"
              :placeholder="$t('checkout.coupon.discountCodePlaceholder')"
              placeholder-style="color: #94a3b8"
              :maxlength="64"
            />
            <text v-if="draftAppliedDiscountName" class="mt-2 block text-[22rpx] text-emerald-700">
              {{ $t('checkout.coupon.appliedCode', { name: draftAppliedDiscountName }) }}
            </text>
          </view>
        </scroll-view>

        <view
          class="flex items-center gap-3 px-4 py-3 border-0 border-t border-solid border-slate-100 pb-safe"
        >
          <view
            v-if="draftCouponIds.length || draftDiscountCode.trim()"
            role="button"
            class="flex items-center justify-center rounded-full bg-slate-100 px-5 py-2.5"
            @tap="clearDraftCouponSelection"
          >
            <text class="text-sm text-slate-600">{{ $t('checkout.coupon.clear') }}</text>
          </view>
          <view
            role="button"
            class="flex-1 flex items-center justify-center rounded-full bg-brand px-5 py-2.5"
            :class="{ 'opacity-60': syncingContext }"
            @tap="applyCouponSelection()"
          >
            <text class="text-white text-sm font-medium">
              {{ syncingContext ? $t('common.loading') : $t('checkout.coupon.confirm') }}
            </text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
