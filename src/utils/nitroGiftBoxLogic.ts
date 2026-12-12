import type { UserMyPrizeRecord, UserMyPrizeStatus } from '../types/nitroFeatures';

export type GiftBoxAvailabilityStatus = 'AVAILABLE' | 'USED' | 'EXPIRED';

export interface GiftBoxStatusMeta {
  codeStatus: GiftBoxAvailabilityStatus;
  labelAr: string;
  hintAr: string;
  canCopyNormally: boolean;
}

/**
 * Resolves the customer-facing availability state of a saved prize gift in «صندوق الهدايا».
 */
export function resolveGiftBoxStatus(
  gift: Pick<UserMyPrizeRecord, 'status' | 'expiresAtMillis'>,
  nowMillis: number = Date.now()
): GiftBoxStatusMeta {
  if (
    typeof gift.expiresAtMillis === 'number' &&
    gift.expiresAtMillis > 0 &&
    nowMillis >= gift.expiresAtMillis
  ) {
    return {
      codeStatus: 'EXPIRED',
      labelAr: 'منتهي الصلاحية',
      hintAr:
        'انتهت صلاحية هذا الكود، يمكنك نسخه للمراجعة لكن قد لا يعمل عند تسجيل الدخول في الشبكة.',
      canCopyNormally: false,
    };
  }

  if (gift.status === 'REDEEMED') {
    return {
      codeStatus: 'USED',
      labelAr: 'تم التفعيل / مستخدم',
      hintAr:
        'تم تسجيل تفعيل هذا الكود مسبقاً. إذا قمت باستخدامه في الشبكة فلن يعمل مرة أخرى.',
      canCopyNormally: false,
    };
  }

  return {
    codeStatus: 'AVAILABLE',
    labelAr: 'متاح للاستخدام',
    hintAr: 'هذا الكود متاح وجاهز للاستخدام في تسجيل الدخول بشبكة نيترو.',
    canCopyNormally: true,
  };
}

/**
 * Deduplicates saved gifts per customer by cardId / prizeDeliveryId / normalized prizeCode,
 * strictly enforcing UID isolation when targetUid is supplied.
 */
export function dedupeCustomerGifts(
  records: ReadonlyArray<UserMyPrizeRecord>,
  targetUid?: string
): UserMyPrizeRecord[] {
  const byKey = new Map<string, UserMyPrizeRecord>();

  for (const item of records) {
    if (!item || !item.prizeCode?.trim()) continue;
    if (targetUid && item.uid !== targetUid) continue;

    const dedupeKey =
      item.cardId?.trim() ||
      item.prizeDeliveryId?.trim() ||
      `${item.uid}:${item.prizeCode.trim().toUpperCase()}`;

    const prev = byKey.get(dedupeKey);
    if (!prev) {
      byKey.set(dedupeKey, { ...item });
      continue;
    }

    const mergedStatus: UserMyPrizeStatus =
      prev.status === 'REDEEMED' || item.status === 'REDEEMED'
        ? 'REDEEMED'
        : prev.status === 'ACKNOWLEDGED' || item.status === 'ACKNOWLEDGED'
        ? 'ACKNOWLEDGED'
        : 'DELIVERED';

    const isHidden = Boolean(prev.hiddenByCustomer || item.hiddenByCustomer);
    const hiddenAtMillis = isHidden
      ? Math.max(prev.hiddenAtMillis ?? 0, item.hiddenAtMillis ?? 0) || Date.now()
      : null;

    byKey.set(dedupeKey, {
      ...prev,
      ...item,
      status: mergedStatus,
      awardedAtMillis: Math.min(prev.awardedAtMillis, item.awardedAtMillis),
      deliveredAtMillis: Math.max(prev.deliveredAtMillis, item.deliveredAtMillis),
      acknowledgedAtMillis:
        prev.acknowledgedAtMillis && item.acknowledgedAtMillis
          ? Math.min(prev.acknowledgedAtMillis, item.acknowledgedAtMillis)
          : prev.acknowledgedAtMillis ?? item.acknowledgedAtMillis ?? null,
      fulfilledFromBackorder: Boolean(
        prev.fulfilledFromBackorder || item.fulfilledFromBackorder
      ),
      hiddenByCustomer: isHidden,
      hiddenAtMillis,
    });
  }

  return Array.from(byKey.values()).sort(
    (a, b) => (b.awardedAtMillis || b.deliveredAtMillis) - (a.awardedAtMillis || a.deliveredAtMillis)
  );
}

/**
 * Returns only non-deleted gifts visible in the customer's «صندوق الهدايا».
 */
export function filterVisibleCustomerGifts(
  records: ReadonlyArray<UserMyPrizeRecord>,
  targetUid?: string
): UserMyPrizeRecord[] {
  return dedupeCustomerGifts(records, targetUid).filter(
    (item) => item.hiddenByCustomer !== true
  );
}

/**
 * Returns the live counter of saved, non-deleted gifts in «صندوق الهدايا».
 */
export function countVisibleCustomerGifts(
  records: ReadonlyArray<UserMyPrizeRecord>,
  targetUid?: string
): number {
  return filterVisibleCustomerGifts(records, targetUid).length;
}

/**
 * Soft-deletes a gift strictly from the customer's «صندوق الهدايا» without
 * destroying the underlying record, voucher stock allocation, or Admin winner logs.
 */
export function softDeleteCustomerGiftInList(params: {
  records: ReadonlyArray<UserMyPrizeRecord>;
  uid: string;
  prizeDeliveryId: string;
  nowMillis?: number;
}): {
  updatedRecord: UserMyPrizeRecord | null;
  nextRecords: UserMyPrizeRecord[];
} {
  const now = params.nowMillis ?? Date.now();
  let updatedRecord: UserMyPrizeRecord | null = null;

  const nextRecords = params.records.map((item) => {
    if (item.uid === params.uid && item.prizeDeliveryId === params.prizeDeliveryId) {
      updatedRecord = {
        ...item,
        hiddenByCustomer: true,
        hiddenAtMillis: item.hiddenAtMillis ?? now,
      };
      return updatedRecord;
    }
    return item;
  });

  return {
    updatedRecord,
    nextRecords,
  };
}

export const GIFT_BOX_SOFT_DELETE_NOTICE_AR =
  'سيتم إخفاء هذه الهدية من صندوق الهدايا في حسابك فقط، ولن يتم إلغاء كود الجائزة الأصلي أو حذفه من سجلات الفائزين لدى الإدارة.';
