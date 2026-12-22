import type { CurrencyCode, LangCode } from '../types/store';

export function formatMoney(pkrAmount: number, currency: CurrencyCode = 'PKR'): string {
  const num = Number(pkrAmount || 0);
  if (currency === 'USD') {
    const usd = num / 278;
    return `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `Rs. ${Math.round(num).toLocaleString('en-PK')}`;
}

export function trackAnalyticsEvent(
  eventName: 'view_item' | 'add_to_cart' | 'begin_checkout' | 'purchase',
  payload: Record<string, any>
) {
  try {
    const w = window as any;
    if (typeof w.gtag === 'function') {
      w.gtag('event', eventName, payload);
    }
    if (typeof w.fbq === 'function') {
      const metaMap: Record<string, string> = {
        view_item: 'ViewContent',
        add_to_cart: 'AddToCart',
        begin_checkout: 'InitiateCheckout',
        purchase: 'Purchase',
      };
      const items = Array.isArray(payload.items) ? payload.items : [];
      const contentIds = items
        .map((it: any) => String(it.item_id ?? it.sku ?? it.product_id ?? '').trim())
        .filter(Boolean);
      const contents = items
        .map((it: any) => {
          const id = String(it.item_id ?? it.sku ?? it.product_id ?? '').trim();
          if (!id) return null;
          const entry: Record<string, any> = {
            id,
            quantity: Number(it.quantity || 1),
          };
          if (it.price !== undefined) entry.item_price = Number(it.price);
          return entry;
        })
        .filter(Boolean);
      const numItems = items.reduce((sum: number, it: any) => sum + Number(it.quantity || 1), 0);

      const metaPayload: Record<string, any> = {
        currency: payload.currency || 'PKR',
        value: Number(payload.value || 0),
        content_type: 'product',
      };
      if (contentIds.length > 0) metaPayload.content_ids = contentIds;
      if (contents.length > 0) metaPayload.contents = contents;
      if (items[0]?.item_name) metaPayload.content_name = String(items[0].item_name);
      if (numItems > 0 && (eventName === 'begin_checkout' || eventName === 'purchase')) {
        metaPayload.num_items = numItems;
      }
      if (payload.transaction_id) metaPayload.order_id = String(payload.transaction_id);

      w.fbq('track', metaMap[eventName] || eventName, metaPayload);
    }
  } catch {
    // Analytics non-blocking
  }
}

export const TRANSLATIONS: Record<LangCode, Record<string, string>> = {
  en: {
    searchPlaceholder: 'Search kurtas, linen, footwear, SKU...',
    addToBag: 'Add to Bag',
    buyNow: 'Buy It Now',
    soldOut: 'Sold Out',
    quickView: 'Quick View',
    quickAdd: 'Quick Add',
    freeDelivery: 'Free nationwide delivery on orders above',
    bagTitle: 'Shopping Bag',
    checkout: 'Proceed to Checkout',
    continueShopping: 'Continue Shopping',
    trackOrder: 'Track Order',
    account: 'Account',
    wishlist: 'Wishlist',
    adminPortal: 'Merchant Admin',
    subtotal: 'Subtotal',
    shipping: 'Shipping',
    discount: 'Discount',
    total: 'Total',
  },
  ur: {
    searchPlaceholder: 'کرتا، لینن، جوتے یا کوڈ تلاش کریں...',
    addToBag: 'بیگ میں شامل کریں',
    buyNow: 'ابھی خریدیں',
    soldOut: 'اسٹاک ختم',
    quickView: 'فوری جائزہ',
    quickAdd: 'شامل کریں',
    freeDelivery: 'مفت ڈیلیوری پورے پاکستان میں آرڈرز پر از',
    bagTitle: 'شاپنگ بیگ',
    checkout: 'چیک آؤٹ کریں',
    continueShopping: 'خریداری جاری رکھیں',
    trackOrder: 'آرڈر ٹریک کریں',
    account: 'اکاؤنٹ',
    wishlist: 'پسندیدہ',
    adminPortal: 'ایڈمن پینل',
    subtotal: 'ذیلی کل',
    shipping: 'ڈیلیوری چارجز',
    discount: 'رعایت',
    total: 'کل رقم',
  },
};
