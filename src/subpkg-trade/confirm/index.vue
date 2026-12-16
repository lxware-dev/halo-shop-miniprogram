<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import TIcon from '@tdesign/uniapp/icon/icon.vue';
import AppEmpty from '@/components/common/AppEmpty.vue';
import { useAppConfig } from '@/config';
import { guardCurrentPageAccess, navigateToPage } from '@/helpers/auth';
import { ICON_COLOR } from '@/helpers/icon';
import { formatPrice, formatCurrency, maskPhone, joinName, joinAddress } from '@/utils/format';
import { getSpecText } from '@/helpers/order';
import type {
  CartItemResponse,
  PrepareCheckoutRequest,
  UserAddressResponse,
} from '@halo-dev/api-client';
import { productApi } from '@/api/modules/product';
import { cartApi } from '@/api/modules/cart';
import { sendRequest } from '@/hooks/useRequest';
import { useCartStore } from '@/store';
import { formatImageUrlWithThumbnail } from '@/helpers/image';
import { useCheckout, CheckoutNotReadyError } from '@/composables/useCheckout';
import {
  getCheckoutBusinessDetail,
  resolveCheckoutItemIssue,
  toCheckoutPreviewItem,
} from '@/helpers/checkout';
import type {
  CheckoutItemIssue,
  CheckoutPreviewItem,
  CheckoutProductMeta,
  CheckoutVariantMeta,
} from '@/helpers/checkout';

// From cart: items=[{ cartItemId, quantity }]
// From buy now: variantId=10&quantity=2(&productId=20)
interface CheckoutPrepareItemPayload {
  cartItemId?: number;
  productVariantId?: number;
  quantity: number;
}

interface DisplayItemEntry {
  item: CheckoutPreviewItem;
  issue: CheckoutItemIssue | null;
}

const loading = ref(true);
const { t } = useI18n();
const { currencySymbol } = useAppConfig().business;
const cartStore = useCartStore();
const remark = ref('');
const hasInitialized = ref(false);
const invalidParams = ref(false);
const fallbackItems = ref<CheckoutPreviewItem[]>([]);
let lastCreatePayload: PrepareCheckoutRequest | null = null;
let lastBuyNowProductId: number | undefined;
const {
  context,
  selectedAddress,
  syncing: syncingContext,
  verified: pricingVerified,
  failed: pricingFailed,
  failureDetail: pricingFailureDetail,
  submitting,
  uncertain: submissionUncertain,
  completedOrder,
  accountChanged,
  locked: checkoutLocked,
  isShippingRequired,
  initialize,
  refresh: refreshCheckoutContext,
  syncAddress,
  selectAddress,
  submit,
} = useCheckout();
const contextAddress = computed(() => context.value?.userAddress);

watch(accountChanged, (changed) => {
  if (changed) {
    fallbackItems.value = [];
  }
});

function parsePositiveId(value: unknown) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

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
        cartItemId: parsePositiveId(item?.cartItemId),
        productVariantId: parsePositiveId(item?.productVariantId),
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

function buildCartPreviewItems(
  requestedItems: CheckoutPrepareItemPayload[],
  sourceItems: CartItemResponse[],
): CheckoutPreviewItem[] {
  const itemById = new Map<number, CartItemResponse>();
  for (const cartItem of sourceItems) {
    if (typeof cartItem.id === 'number') {
      itemById.set(cartItem.id, cartItem);
    }
  }
  return requestedItems.map((requested, index) => {
    const matched =
      typeof requested.cartItemId === 'number' ? itemById.get(requested.cartItemId) : undefined;
    return {
      key: `fallback-cart-${requested.cartItemId ?? index}-${index}`,
      product: matched?.product as CheckoutProductMeta | undefined,
      productVariant: matched?.productVariant as CheckoutVariantMeta | undefined,
      price: matched?.productVariant?.price,
      quantity: requested.quantity,
    };
  });
}

async function hydrateFallbackPreview(
  payload: PrepareCheckoutRequest,
  buyNowProductId?: number,
): Promise<void> {
  if (accountChanged.value || context.value) {
    return;
  }

  if (payload.source === 'CART') {
    const requestedItems = (payload.items ?? []).map((item) => ({
      cartItemId: item.cartItemId,
      productVariantId: item.productVariantId,
      quantity: item.quantity ?? 1,
    }));
    const latestCart = await sendRequest(cartApi.getCartItems()).catch(() => null);
    if (accountChanged.value || context.value) {
      return;
    }
    const sourceItems = latestCart ?? cartStore.items ?? [];
    fallbackItems.value = buildCartPreviewItems(requestedItems, sourceItems);
    return;
  }

  const buyNowItem = payload.items?.[0];
  const variantId = buyNowItem?.productVariantId;
  const quantity = buyNowItem?.quantity ?? 1;
  if (!variantId) {
    return;
  }

  if (buyNowProductId) {
    const product = await sendRequest(
      productApi.getProduct(buyNowProductId, {
        includeVariants: true,
        includeContent: false,
        includeImages: true,
      }),
    ).catch(() => null);
    if (accountChanged.value || context.value) {
      return;
    }
    if (product) {
      const matchedVariant = product.productVariants?.find((variant) => variant.id === variantId);
      fallbackItems.value = [
        {
          key: `fallback-buy-${variantId}`,
          product: product as CheckoutProductMeta,
          productVariant: matchedVariant as CheckoutVariantMeta | undefined,
          price: matchedVariant?.price,
          quantity,
        },
      ];
      return;
    }
  }

  const cachedCartItem = (cartStore.items ?? []).find(
    (item) => item.productVariantId === variantId || item.productVariant?.id === variantId,
  );
  if (cachedCartItem) {
    fallbackItems.value = [
      {
        key: `fallback-buy-${variantId}`,
        product: cachedCartItem.product as CheckoutProductMeta | undefined,
        productVariant: cachedCartItem.productVariant as CheckoutVariantMeta | undefined,
        price: cachedCartItem.productVariant?.price,
        quantity,
      },
    ];
    return;
  }

  fallbackItems.value = [
    {
      key: `fallback-buy-${variantId}`,
      quantity,
    },
  ];
}

onLoad(async (options) => {
  if (!guardCurrentPageAccess()) {
    loading.value = false;
    hasInitialized.value = true;
    return;
  }

  let createPayload: PrepareCheckoutRequest | null = null;
  let buyNowProductId: number | undefined;

  if (options?.variantId) {
    buyNowProductId = parsePositiveId(options.productId);
    createPayload = {
      source: 'BUY_NOW',
      items: [
        {
          productVariantId: parsePositiveId(options.variantId),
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

  if (
    !createPayload ||
    !createPayload.items?.length ||
    createPayload.items.some(
      (item) =>
        !Number.isSafeInteger(item.quantity) ||
        (item.quantity ?? 0) <= 0 ||
        !(createPayload.source === 'CART' ? item.cartItemId : item.productVariantId),
    )
  ) {
    invalidParams.value = true;
    uni.showToast({ title: t('checkout.invalidParams'), icon: 'none' });
    loading.value = false;
    hasInitialized.value = true;
    return;
  }

  lastCreatePayload = createPayload;
  lastBuyNowProductId = buyNowProductId;

  try {
    const ok = await initialize(createPayload);
    if (!ok && !context.value && !accountChanged.value) {
      await hydrateFallbackPreview(createPayload, buyNowProductId);
    }
  } finally {
    loading.value = false;
    hasInitialized.value = true;
  }
});

async function handleRefreshCheckout() {
  const ok = await refreshCheckoutContext();
  if (!ok && !context.value && lastCreatePayload && !accountChanged.value) {
    await hydrateFallbackPreview(lastCreatePayload, lastBuyNowProductId);
  }
}

async function handleSyncAddress() {
  const ok = await syncAddress();
  if (!ok && !context.value && lastCreatePayload && !accountChanged.value) {
    await hydrateFallbackPreview(lastCreatePayload, lastBuyNowProductId);
  }
}

onShow(() => {
  if (!guardCurrentPageAccess()) {
    return;
  }
  if (!hasInitialized.value || loading.value || syncingContext.value || checkoutLocked.value) {
    return;
  }
  void handleSyncAddress();
});

const displayItems = computed<CheckoutPreviewItem[]>(() => {
  if (context.value?.items?.length) {
    return context.value.items.map(toCheckoutPreviewItem);
  }
  return fallbackItems.value;
});

const displayItemEntries = computed<DisplayItemEntry[]>(() => {
  const showIssues = pricingFailed.value && !checkoutLocked.value;
  return displayItems.value.map((item) => ({
    item,
    issue: showIssues ? resolveCheckoutItemIssue(item) : null,
  }));
});

const explicitIssueEntries = computed(() =>
  displayItemEntries.value.filter((entry) => entry.issue !== null),
);

function getDisplayProductName(item: CheckoutPreviewItem): string {
  return item.product?.title?.trim() || t('checkout.fallbackProductTitle');
}

function formatIssueBanner(entry: DisplayItemEntry): string {
  const issue = entry.issue;
  if (!issue) {
    return t(pricingFailureDetail.value ? 'checkout.businessRejected' : 'checkout.pricingFailed');
  }
  const name = getDisplayProductName(entry.item);
  if (issue.limit !== undefined) {
    return t(`checkout.issueBanner.${issue.code}`, { name, limit: issue.limit });
  }
  return t(`checkout.issueBanner.${issue.code}`, { name });
}

const pricingFailureText = computed(() => {
  if (explicitIssueEntries.value.length > 1) {
    const firstName = getDisplayProductName(explicitIssueEntries.value[0].item);
    return t('checkout.issueBanner.multiple', {
      name: firstName,
      count: explicitIssueEntries.value.length,
    });
  }
  if (explicitIssueEntries.value.length === 1) {
    return formatIssueBanner(explicitIssueEntries.value[0]);
  }
  return t(pricingFailureDetail.value ? 'checkout.businessRejected' : 'checkout.pricingFailed');
});

function isItemHighlighted(entry: DisplayItemEntry): boolean {
  return Boolean(entry.issue);
}

function getItemBadgeText(entry: DisplayItemEntry): string {
  if (!entry.issue) {
    return '';
  }
  return t(`checkout.issueTag.${entry.issue.code}`);
}

function getItemIssueText(entry: DisplayItemEntry): string {
  if (!entry.issue) {
    return '';
  }
  if (entry.issue.limit !== undefined) {
    return t(`checkout.issueItem.${entry.issue.code}`, { limit: entry.issue.limit });
  }
  return t(`checkout.issueItem.${entry.issue.code}`);
}

const showPricingAlert = computed(() => pricingFailed.value && !checkoutLocked.value);
const showCheckoutLayout = computed(
  () =>
    Boolean(context.value) ||
    displayItems.value.length > 0 ||
    Boolean(selectedAddress.value) ||
    showPricingAlert.value,
);
const effectiveShippingRequired = computed(() => {
  if (context.value) {
    return isShippingRequired.value;
  }
  const allNoShipping =
    displayItems.value.length > 0 &&
    displayItems.value.every((item) => item.productVariant?.shippingRequired === false);
  return !allNoShipping;
});
const effectiveHasAddress = computed(
  () => !effectiveShippingRequired.value || Boolean(selectedAddress.value || contextAddress.value),
);
const canDisplayAmounts = computed(() => Boolean(context.value) && pricingVerified.value);

const totalQuantity = computed(() =>
  displayItems.value.reduce((sum, item) => sum + (item.quantity ?? 0), 0),
);

const saleTotalAmount = computed(() => context.value?.calculateResult?.saleTotalAmount ?? 0);

const shippingFee = computed(() => context.value?.calculateResult?.shippingFeeAmount ?? 0);

const totalDiscountAmount = computed(
  () => context.value?.calculateResult?.totalDiscountAmount ?? 0,
);

const payableAmount = computed(() => context.value?.calculateResult?.payableAmount ?? 0);
const shippingDetails = computed(() => context.value?.calculateResult?.shippingDetails ?? []);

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

function goSelectAddress() {
  if (checkoutLocked.value || syncingContext.value || !effectiveShippingRequired.value) {
    return;
  }
  const pages = getCurrentPages();
  const currentPage = pages.at(-1) as any;

  navigateToPage('/subpkg-mine/address-list/index?mode=select');

  if (currentPage) {
    currentPage.onAddressSelected = (address: UserAddressResponse) => {
      void selectAddress(address);
    };
  }
}

function getItemSpecText(item: CheckoutPreviewItem): string {
  return getSpecText(item.productVariant?.specValues);
}

function getItemImageUrl(item: CheckoutPreviewItem): string {
  const raw = item.productVariant?.imageUrl ?? item.product?.coverImageUrl ?? '';
  if (!raw) {
    return '';
  }
  return formatImageUrlWithThumbnail(raw, 'S');
}

function goModifyCheckout() {
  if (checkoutLocked.value) {
    return;
  }
  if (getCurrentPages().length > 1) {
    uni.navigateBack({ fail: () => navigateToPage('/pages/cart/index') });
    return;
  }
  navigateToPage('/pages/cart/index');
}

async function handleSubmit() {
  if (accountChanged.value) {
    navigateToPage('/pages/cart/index');
    return;
  }
  if (completedOrder.value) {
    navigateToPage(
      `/subpkg-trade/order-detail/index?orderCode=${encodeURIComponent(completedOrder.value.orderCode)}`,
    );
    return;
  }
  if (submissionUncertain.value) {
    navigateToPage('/subpkg-trade/order-list/index');
    return;
  }
  if (pricingFailed.value || invalidParams.value) {
    return;
  }
  try {
    const order = await submit(remark.value);
    if (!order) {
      return;
    }
    const orderCode = encodeURIComponent(order.orderCode);
    uni.redirectTo({
      url:
        order.paymentStatus === 'PAID'
          ? `/subpkg-trade/payment-result/index?status=success&orderCode=${orderCode}`
          : `/subpkg-trade/payment/index?orderCode=${orderCode}`,
    });
  } catch (error) {
    if (completedOrder.value || accountChanged.value) {
      return;
    }
    if (error instanceof CheckoutNotReadyError) {
      uni.showToast({ title: t(`checkout.${error.reason}`), icon: 'none' });
      return;
    }
    const message = pricingFailed.value
      ? pricingFailureText.value
      : t(getCheckoutBusinessDetail(error) ? 'checkout.businessRejected' : 'checkout.submitFailed');
    uni.showToast({ title: message, icon: 'none' });
  }
}
</script>

<template>
  <view v-if="loading" class="flex flex-col items-center justify-center min-h-screen bg-bg-page">
    <text class="text-slate-400 text-sm">{{ $t('common.loading') }}</text>
  </view>

  <view
    v-else-if="invalidParams"
    class="flex flex-col items-center justify-center min-h-screen bg-bg-page"
  >
    <AppEmpty
      :text="$t('checkout.invalidParams')"
      :cta-text="$t('checkout.modifyItems')"
      @cta="goModifyCheckout"
    />
  </view>

  <view
    v-else
    class="flex flex-col border-0 border-t-1 border-solid border-gray-100 bg-bg-page min-h-screen"
  >
    <scroll-view
      scroll-y
      class="flex-1"
      :class="showPricingAlert || submissionUncertain || accountChanged ? 'pb-42' : 'pb-30'"
    >
      <view v-if="showCheckoutLayout" class="bg-white">
        <view
          class="flex items-center justify-between px-4"
          :class="effectiveShippingRequired ? 'py-2 min-h-22' : 'py-3 min-h-14'"
          @tap="goSelectAddress"
        >
          <view
            class="flex items-center flex-1 min-w-0"
            :class="effectiveShippingRequired ? 'gap-4' : 'gap-2'"
          >
            <view
              class="flex items-center justify-center rounded-3 shrink-0 bg-brand/10"
              :class="effectiveShippingRequired ? 'w-10 h-10' : 'w-8 h-8'"
            >
              <TIcon name="location" v-bind="{ size: '40rpx', color: ICON_COLOR.brand }" />
            </view>

            <view
              v-if="effectiveShippingRequired && effectiveHasAddress"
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

            <view v-else-if="effectiveShippingRequired" class="flex flex-col gap-1">
              <text class="text-slate-950 text-base font-medium">
                {{ $t('checkout.addAddress') }}
              </text>
              <text class="text-slate-400 text-sm">{{ $t('checkout.addAddressDesc') }}</text>
            </view>

            <view v-else class="flex flex-col gap-1">
              <text class="text-slate-950 text-sm font-medium">
                {{ $t('checkout.noAddressNeeded') }}
              </text>
            </view>
          </view>

          <TIcon
            v-if="effectiveShippingRequired"
            name="chevron-right"
            v-bind="{ size: '48rpx', color: ICON_COLOR.muted }"
          />
        </view>

        <view class="mx-4 border-0 border-b border-dashed border-slate-200" />
      </view>

      <view v-if="displayItemEntries.length" class="bg-white mt-2 px-4 py-4 flex flex-col gap-4">
        <view
          v-for="entry in displayItemEntries"
          :key="entry.item.key"
          :class="
            isItemHighlighted(entry)
              ? 'border-0 border-l-[6rpx] border-solid border-l-amber-500 bg-amber-50/60 rounded-r-2 py-2.5 pr-3 pl-3'
              : ''
          "
        >
          <view class="flex gap-3 items-start">
            <view
              class="shrink-0 rounded-1.5 overflow-hidden bg-slate-100 w-22 h-22 flex items-center justify-center"
              :class="{ 'opacity-80': isItemHighlighted(entry) }"
            >
              <image
                v-if="getItemImageUrl(entry.item)"
                :src="getItemImageUrl(entry.item)"
                mode="aspectFill"
                class="w-full h-full"
              />
              <TIcon v-else name="image" v-bind="{ size: '48rpx', color: ICON_COLOR.subtle }" />
            </view>

            <view class="flex-1 flex flex-col justify-between self-stretch min-w-0">
              <view class="flex flex-col gap-1">
                <view class="flex items-start gap-1.5">
                  <view
                    v-if="isItemHighlighted(entry)"
                    class="shrink-0 mt-0.5 rounded bg-amber-100 px-1.5 py-0.5"
                  >
                    <text class="block text-[20rpx] leading-none font-semibold text-amber-800">
                      {{ getItemBadgeText(entry) }}
                    </text>
                  </view>
                  <text
                    class="text-slate-950 text-sm leading-snug line-clamp-2 flex-1 min-w-0"
                    :class="{ 'font-medium': isItemHighlighted(entry) }"
                  >
                    {{ getDisplayProductName(entry.item) }}
                  </text>
                </view>
                <text v-if="getItemSpecText(entry.item)" class="text-slate-400 text-xs">
                  {{ getItemSpecText(entry.item) }}
                </text>
              </view>

              <view class="flex items-end justify-between">
                <text
                  class="text-base font-bold"
                  :class="isItemHighlighted(entry) ? 'text-slate-500' : 'text-brand'"
                >
                  {{
                    entry.item.price !== undefined
                      ? formatCurrency(entry.item.price, { withSpace: true })
                      : '--'
                  }}
                </text>
                <text
                  class="text-sm"
                  :class="
                    isItemHighlighted(entry) ? 'text-amber-700 font-semibold' : 'text-slate-400'
                  "
                >
                  x {{ entry.item.quantity }}
                </text>
              </view>
            </view>
          </view>

          <view
            v-if="getItemIssueText(entry)"
            class="mt-2 pt-2 border-0 border-t border-solid border-amber-200/70 flex items-center gap-1.5"
          >
            <TIcon name="error-circle" v-bind="{ size: '26rpx', color: '#b45309' }" />
            <text class="text-xs text-amber-800 leading-snug">
              {{ getItemIssueText(entry) }}
            </text>
          </view>
        </view>
      </view>

      <view v-if="showCheckoutLayout" class="bg-white mt-2 px-4">
        <view class="flex items-center justify-between py-4">
          <text class="text-slate-950 text-sm">{{ $t('checkout.productAmount') }}</text>
          <text class="text-sm" :class="canDisplayAmounts ? 'text-slate-950' : 'text-slate-400'">
            {{ canDisplayAmounts ? formatCurrency(saleTotalAmount, { withSpace: true }) : '--' }}
          </text>
        </view>

        <view
          class="flex items-center justify-between py-4 border-0 border-t border-solid border-slate-50"
        >
          <text class="text-slate-950 text-sm">{{ $t('checkout.shippingFee') }}</text>
          <text class="text-sm" :class="canDisplayAmounts ? 'text-slate-950' : 'text-slate-400'">
            {{
              !canDisplayAmounts
                ? '--'
                : !effectiveShippingRequired
                  ? $t('checkout.noShipping')
                  : shippingFee > 0
                    ? formatCurrency(shippingFee, { withSpace: true })
                    : $t('checkout.freeShipping')
            }}
          </text>
        </view>

        <view
          v-if="canDisplayAmounts && shippingDetails.length"
          class="flex items-center justify-between py-4 border-0 border-t border-solid border-slate-50"
        >
          <text class="text-slate-950 text-sm">{{ $t('checkout.shippingMethod') }}</text>
          <text class="text-slate-500 text-sm text-right max-w-60 line-clamp-2">
            {{
              shippingDetails[0].shippingRateName ||
              shippingDetails[0].description ||
              $t('checkout.standardShipping')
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
            :disabled="checkoutLocked || showPricingAlert"
          />
        </view>
      </view>

      <view
        v-if="canDisplayAmounts"
        class="bg-white mt-2 px-4 py-4 flex items-center justify-end gap-2"
      >
        <text class="text-slate-500 text-xs">
          {{ $t('checkout.totalItems', { count: totalQuantity }) }}
        </text>
        <view class="flex items-center">
          <text class="text-slate-950 text-sm">{{ $t('checkout.totalAmount') }}</text>
          <text class="text-brand text-xl font-bold">
            {{ formatCurrency(payableAmount, { withSpace: true }) }}
          </text>
        </view>
      </view>
    </scroll-view>

    <view class="fixed bottom-0 left-0 right-0 z-10">
      <view
        v-if="showPricingAlert"
        class="bg-amber-50 border-0 border-t border-solid border-amber-200 px-4 py-2.5 flex items-center justify-between gap-3"
      >
        <view class="flex items-center gap-1.5 flex-1 min-w-0">
          <TIcon name="error-circle" v-bind="{ size: '30rpx', color: '#b45309' }" />
          <text class="text-xs text-amber-900 leading-snug line-clamp-2 flex-1 min-w-0">
            {{ pricingFailureText }}
          </text>
        </view>
        <view
          role="button"
          class="shrink-0 pl-2"
          :class="{ 'opacity-50': syncingContext }"
          @tap="handleRefreshCheckout"
        >
          <text class="text-xs font-semibold text-amber-800">
            {{ syncingContext ? $t('cart.updating') : $t('checkout.reprice') }}
          </text>
        </view>
      </view>

      <view
        v-else-if="submissionUncertain || accountChanged"
        class="bg-amber-50 border-0 border-t border-solid border-amber-200 px-4 py-2.5"
      >
        <text class="text-xs text-amber-900 leading-relaxed">
          {{ t(accountChanged ? 'checkout.accountChanged' : 'checkout.submitUncertain') }}
        </text>
      </view>

      <view
        class="bg-white border-0 border-t border-solid border-slate-100 px-4 pt-3 pb-safe-sm flex items-center justify-between gap-3"
      >
        <view class="flex flex-col gap-0.5">
          <view class="flex items-baseline gap-0.5">
            <text v-if="canDisplayAmounts" class="text-brand text-sm font-bold">
              {{ currencySymbol }}
            </text>
            <text
              class="text-6 font-bold"
              :class="canDisplayAmounts ? 'text-brand' : 'text-slate-400'"
            >
              {{ canDisplayAmounts ? formatPrice(payableAmount) : '--' }}
            </text>
          </view>
          <text v-if="canDisplayAmounts && totalDiscountAmount > 0" class="text-slate-400 text-2.5">
            {{ $t('checkout.discount', { amount: formatCurrency(totalDiscountAmount) }) }}
          </text>
        </view>

        <view v-if="showPricingAlert" class="flex items-center gap-2.5 shrink-0">
          <view
            class="flex items-center justify-center rounded-2.5 border border-solid border-brand px-4 py-2.5"
            @tap="goModifyCheckout"
          >
            <text class="text-brand text-sm font-semibold">{{ $t('checkout.modifyItems') }}</text>
          </view>
          <view
            class="flex items-center justify-center rounded-2.5 bg-slate-200 px-5 py-2.5"
            @tap="handleSubmit"
          >
            <text class="text-slate-400 text-sm font-semibold">{{ $t('checkout.submit') }}</text>
          </view>
        </view>

        <view
          v-else
          class="flex items-center justify-center rounded-3 px-8 py-3"
          :class="
            submitting || syncingContext || (!pricingVerified && !checkoutLocked)
              ? 'opacity-60 bg-brand'
              : 'bg-brand'
          "
          @tap="handleSubmit"
        >
          <text class="text-white text-base font-medium">
            {{
              accountChanged
                ? $t('checkout.returnCart')
                : completedOrder
                  ? $t('paymentResult.viewOrder')
                  : submissionUncertain
                    ? $t('checkout.reviewOrders')
                    : submitting
                      ? $t('checkout.submitting')
                      : syncingContext
                        ? $t('cart.updating')
                        : $t('checkout.submit')
            }}
          </text>
        </view>
      </view>
    </view>
  </view>
</template>
