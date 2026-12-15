import type { UserMyPrizeRecord } from '../types/nitroFeatures';
import { resolveGiftBoxStatus } from './nitroGiftBoxLogic';

export type GiftBoxFilterTab = 'ALL' | 'AVAILABLE' | 'ARCHIVE';

export interface GiftBoxFilterSummary {
  allCount: number;
  availableCount: number;
  archiveCount: number;
  filtered: UserMyPrizeRecord[];
}

/**
 * Computes categorized counts and filtered gift items for the Gift Box modal.
 * Keeps AVAILABLE codes cleanly separated from USED / EXPIRED codes.
 */
export function filterGiftBoxByTab(
  visibleGifts: ReadonlyArray<UserMyPrizeRecord>,
  tab: GiftBoxFilterTab
): GiftBoxFilterSummary {
  let availableCount = 0;
  let archiveCount = 0;
  const filtered: UserMyPrizeRecord[] = [];

  for (const gift of visibleGifts) {
    const status = resolveGiftBoxStatus(gift).codeStatus;
    const isAvailable = status === 'AVAILABLE';
    if (isAvailable) {
      availableCount += 1;
    } else {
      archiveCount += 1;
    }

    if (
      tab === 'ALL' ||
      (tab === 'AVAILABLE' && isAvailable) ||
      (tab === 'ARCHIVE' && !isAvailable)
    ) {
      filtered.push(gift);
    }
  }

  return {
    allCount: visibleGifts.length,
    availableCount,
    archiveCount,
    filtered,
  };
}

export type VoucherKeyboardAction =
  | { type: 'digit'; digit: string }
  | { type: 'backspace' }
  | { type: 'clear' }
  | { type: 'submit' }
  | { type: 'ignore' };

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

/**
 * Maps hardware keyboard events on the Voucher Command Deck to clean keypad actions.
 * Supports Latin digits, Arabic-Indic digits, Backspace, Escape/Delete, and Enter,
 * while ignoring modifier shortcuts (Ctrl/Cmd/Alt) and events originating from other form inputs.
 */
export function mapVoucherKeyEventToAction(params: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  targetTagName?: string;
  targetInputId?: string;
  allowLetters?: boolean;
}): VoucherKeyboardAction {
  if (params.ctrlKey || params.metaKey || params.altKey) {
    return { type: 'ignore' };
  }

  const tag = (params.targetTagName || '').toUpperCase();
  const isExternalInput =
    (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') &&
    params.targetInputId !== 'card-code-input';
  if (isExternalInput) {
    return { type: 'ignore' };
  }

  const key = params.key;
  if (/^[0-9]$/.test(key)) {
    return { type: 'digit', digit: key };
  }
  if (params.allowLetters && /^[A-Za-z]$/.test(key)) {
    return { type: 'digit', digit: key };
  }
  if (key in ARABIC_INDIC_MAP) {
    return { type: 'digit', digit: ARABIC_INDIC_MAP[key] };
  }
  if (key === 'Backspace') {
    return { type: 'backspace' };
  }
  if (key === 'Delete' || key === 'Escape') {
    return { type: 'clear' };
  }
  if (key === 'Enter') {
    return { type: 'submit' };
  }

  return { type: 'ignore' };
}
