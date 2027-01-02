import type { PackageItem, SavedCard, SimulatedSession } from '../types/hotspot';
import type { UsedVoucherRecord } from '../types/nitroFeatures';
import type { BackupVoucherItem } from './backupVouchersLogic';

export const ACCEPTED_PACKAGE_AMOUNTS = [10000, 2500, 1000, 500, 200] as const;
export type KnownPackageAmount = (typeof ACCEPTED_PACKAGE_AMOUNTS)[number];

export interface HotspotStatusPackageFields {
  profile?: string | null;
  packageName?: string | null;
  plan?: string | null;
  comment?: string | null;
  serverInfo?: string | null;
  username?: string | null;
  speedValue?: string | null;
  validity?: string | null;
}

export interface SavedVoucherHistoryLike {
  code?: string | null;
  username?: string | null;
  voucherCode?: string | null;
  packageName?: string | null;
  label?: string | null;
  price?: string | number | null;
  plan?: string | null;
  notes?: string | null;
  comment?: string | null;
}

export interface ResolvePackageTitleInput {
  voucherCode?: string | null;
  statusInfo?: HotspotStatusPackageFields | null;
  session?: Pick<
    SimulatedSession,
    'username' | 'speedValue' | 'validity' | 'initialTotalBytes' | 'remainBytesTotal'
  > | null;
  configPackages?: ReadonlyArray<PackageItem>;
  usedVouchers?: ReadonlyArray<UsedVoucherRecord>;
  savedCards?: ReadonlyArray<SavedCard>;
  backupVouchers?: ReadonlyArray<BackupVoucherItem>;
  historyRecords?: ReadonlyArray<SavedVoucherHistoryLike>;
}

export interface ResolvedPackageTitleResult {
  title: string;
  amount: KnownPackageAmount | null;
  source: 'status' | 'history' | 'fallback';
  displayCode: string | null;
}

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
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

function normalizeDigits(raw: string): string {
  return raw
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGIT_MAP[ch] ?? ch)
    .replace(/[,٬_]/g, '');
}

/**
 * Matches one of [10000, 2500, 1000, 500, 200] using strict numeric boundaries
 * so `10000` is matched before `1000` and `200` never matches `1200` or `2000`.
 */
export function extractKnownPackageAmount(
  raw: string | number | null | undefined
): KnownPackageAmount | null {
  if (raw === null || raw === undefined) return null;
  const text = normalizeDigits(String(raw)).trim();
  if (!text) return null;

  for (const amount of ACCEPTED_PACKAGE_AMOUNTS) {
    const pattern = new RegExp(`(?:^|[^\\d])${amount}(?:$|[^\\d])`);
    if (pattern.test(text)) {
      return amount;
    }
  }
  return null;
}

function formatPackageAmount(amount: KnownPackageAmount): string {
  return `باقة ${amount}`;
}

function normalizeVoucherCode(code: string | null | undefined): string {
  return (code ?? '').trim();
}

function sanitizeCustomPackageLabel(raw: string | null | undefined): string | null {
  const clean = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const lower = clean.toLowerCase();
  if (
    lower === 'unknown' ||
    lower === 'default' ||
    lower === 'غير معروف' ||
    lower === 'غير محدد' ||
    lower === 'كرت' ||
    lower === 'باقة' ||
    lower === '-' ||
    lower === '—'
  ) {
    return null;
  }
  return clean;
}

function matchConfigPackageByAmount(
  session: ResolvePackageTitleInput['session'],
  configPackages?: ReadonlyArray<PackageItem>
): KnownPackageAmount | null {
  if (!session || !configPackages || configPackages.length === 0) return null;
  const validity = normalizeDigits((session.validity ?? '').trim()).toLowerCase();
  if (!validity) return null;

  for (const pkg of configPackages) {
    const pkgTime = normalizeDigits((pkg.time ?? '').trim()).toLowerCase();
    const pkgTitle = normalizeDigits((pkg.title ?? '').trim()).toLowerCase();
    if (pkgTime && validity.includes(pkgTime)) {
      const fromPrice = extractKnownPackageAmount(pkg.price);
      if (fromPrice) return fromPrice;
      const fromTitle = extractKnownPackageAmount(pkg.title);
      if (fromTitle) return fromTitle;
    }
    if (pkgTitle && validity === pkgTitle) {
      const fromPrice = extractKnownPackageAmount(pkg.price);
      if (fromPrice) return fromPrice;
    }
  }
  return null;
}

/**
 * 3-tier package resolution:
 *  1) Live hotspot status fields (`profile`, `packageName`, `plan`, `comment`, `serverInfo`, `validity`)
 *  2) Previously saved voucher record (`usedVouchers`, `backupVouchers`, `historyRecords`, `savedCards`)
 *  3) Safe fallback `"مرحبا بكم"` (never guesses or hardcodes a fake package amount)
 */
export function resolvePackageInfo(
  input: ResolvePackageTitleInput
): ResolvedPackageTitleResult {
  const rawCode = normalizeVoucherCode(
    input.voucherCode || input.session?.username || input.statusInfo?.username
  );
  const displayCode = rawCode.length > 0 ? rawCode : null;
  const normalizedLower = rawCode.toLowerCase();

  // Priority 1: Live hotspot status fields (NEVER parse raw voucher numeric code itself as package price)
  const statusCandidates: Array<string | null | undefined> = [
    input.statusInfo?.profile,
    input.statusInfo?.packageName,
    input.statusInfo?.plan,
    input.statusInfo?.comment,
    input.statusInfo?.serverInfo,
    input.statusInfo?.validity,
    input.session?.validity,
  ];
  for (const candidate of statusCandidates) {
    const amount = extractKnownPackageAmount(candidate);
    if (amount !== null) {
      return {
        title: formatPackageAmount(amount),
        amount,
        source: 'status',
        displayCode,
      };
    }
  }

  const configMatchedAmount = matchConfigPackageByAmount(
    input.session,
    input.configPackages
  );
  if (configMatchedAmount !== null) {
    return {
      title: formatPackageAmount(configMatchedAmount),
      amount: configMatchedAmount,
      source: 'status',
      displayCode,
    };
  }

  // Priority 2: Previously saved voucher record matched strictly by voucher code
  if (normalizedLower) {
    // 2a. Explicit custom history records
    for (const rec of input.historyRecords ?? []) {
      const recCode = normalizeVoucherCode(
        rec.code || rec.voucherCode || rec.username
      ).toLowerCase();
      if (!recCode || recCode !== normalizedLower) continue;

      const fields = [rec.packageName, rec.price, rec.plan, rec.label, rec.comment, rec.notes];
      for (const field of fields) {
        const amount = extractKnownPackageAmount(field);
        if (amount !== null) {
          return {
            title: formatPackageAmount(amount),
            amount,
            source: 'history',
            displayCode,
          };
        }
      }
      const customLabel = sanitizeCustomPackageLabel(rec.packageName || rec.label);
      if (customLabel) {
        return {
          title: customLabel,
          amount: null,
          source: 'history',
          displayCode,
        };
      }
    }

    // 2b. UsedVoucherRecord list persisted by Nitro
    for (const uv of input.usedVouchers ?? []) {
      if (normalizeVoucherCode(uv.voucherCode).toLowerCase() !== normalizedLower) {
        continue;
      }
      const amount = extractKnownPackageAmount(uv.packageName);
      if (amount !== null) {
        return {
          title: formatPackageAmount(amount),
          amount,
          source: 'history',
          displayCode,
        };
      }
      const customLabel = sanitizeCustomPackageLabel(uv.packageName);
      if (customLabel) {
        return {
          title: customLabel,
          amount: null,
          source: 'history',
          displayCode,
        };
      }
    }

    // 2c. Backup vouchers (may have a user-saved label such as "باقة 1000")
    for (const bv of input.backupVouchers ?? []) {
      if (normalizeVoucherCode(bv.code).toLowerCase() !== normalizedLower) {
        continue;
      }
      const amount = extractKnownPackageAmount(bv.label);
      if (amount !== null) {
        return {
          title: formatPackageAmount(amount),
          amount,
          source: 'history',
          displayCode,
        };
      }
    }

    // 2d. SavedCard records (check optional extended metadata if present)
    for (const sc of input.savedCards ?? []) {
      if (normalizeVoucherCode(sc.username).toLowerCase() !== normalizedLower) {
        continue;
      }
      const ext = sc as SavedCard & { packageName?: string; label?: string; price?: string | number };
      const fields = [ext.packageName, ext.price, ext.label];
      for (const field of fields) {
        const amount = extractKnownPackageAmount(field);
        if (amount !== null) {
          return {
            title: formatPackageAmount(amount),
            amount,
            source: 'history',
            displayCode,
          };
        }
      }
    }
  }

  // Priority 3: Safe fallback
  return {
    title: 'مرحبا بكم',
    amount: null,
    source: 'fallback',
    displayCode,
  };
}

export function resolvePackageTitle(input: ResolvePackageTitleInput): string {
  return resolvePackageInfo(input).title;
}
