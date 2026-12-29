export interface BackupVoucherItem {
  id: string;
  code: string;
  label: string;
  createdAtMillis: number;
}

export const BACKUP_VOUCHERS_STORAGE_KEY = 'nitro_backup_vouchers_v1';
export const MAX_BACKUP_VOUCHERS = 10;

export const BACKUP_VOUCHER_LABEL_PRESETS: ReadonlyArray<string> = [
  'للطوارئ',
  'كرت المساء',
  'كرت 100',
  'كرت 200',
  'للسفر',
];

export function normalizeBackupVoucherCode(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '');
}

export function normalizeBackupVoucherLabel(raw: string): string {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  return clean.slice(0, 28) || 'كرت احتياطي';
}

export function validateBackupVoucherCode(raw: string): {
  ok: boolean;
  code: string;
  errorAr?: string;
} {
  const code = normalizeBackupVoucherCode(raw);
  if (!code) {
    return { ok: false, code: '', errorAr: 'أدخل رقم الكرت الاحتياطي أولاً.' };
  }
  if (code.length < 4) {
    return { ok: false, code, errorAr: 'رقم الكرت قصير جداً (4 أحرف أو أرقام على الأقل).' };
  }
  if (code.length > 16) {
    return { ok: false, code, errorAr: 'رقم الكرت طويل جداً (الحد الأقصى 16 حرفاً أو رقماً).' };
  }
  return { ok: true, code };
}

export function loadBackupVouchers(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null
): BackupVoucherItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(BACKUP_VOUCHERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const items: BackupVoucherItem[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const check = validateBackupVoucherCode(String((entry as { code?: unknown }).code ?? ''));
      if (!check.ok || seen.has(check.code.toLowerCase())) continue;
      seen.add(check.code.toLowerCase());
      items.push({
        id:
          typeof (entry as { id?: unknown }).id === 'string' && (entry as { id: string }).id.trim()
            ? (entry as { id: string }).id.trim()
            : `bak-${check.code.toLowerCase()}`,
        code: check.code,
        label: normalizeBackupVoucherLabel(String((entry as { label?: unknown }).label ?? '')),
        createdAtMillis:
          typeof (entry as { createdAtMillis?: unknown }).createdAtMillis === 'number' &&
          Number.isFinite((entry as { createdAtMillis: number }).createdAtMillis)
            ? (entry as { createdAtMillis: number }).createdAtMillis
            : Date.now(),
      });
      if (items.length >= MAX_BACKUP_VOUCHERS) break;
    }
    return items;
  } catch {
    return [];
  }
}

export function saveBackupVouchers(
  items: BackupVoucherItem[],
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    storage.setItem(
      BACKUP_VOUCHERS_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_BACKUP_VOUCHERS))
    );
  } catch {
    // Ignore quota or storage restriction failures cleanly
  }
}

export function addBackupVoucherToList(
  existing: BackupVoucherItem[],
  input: { code: string; label?: string; nowMillis?: number }
): {
  ok: boolean;
  items: BackupVoucherItem[];
  added?: BackupVoucherItem;
  errorAr?: string;
} {
  const check = validateBackupVoucherCode(input.code);
  if (!check.ok) {
    return { ok: false, items: existing, errorAr: check.errorAr };
  }
  const normalizedKey = check.code.toLowerCase();
  const label = normalizeBackupVoucherLabel(input.label ?? '');
  const nowMillis = input.nowMillis ?? Date.now();
  const existingIdx = existing.findIndex((item) => item.code.toLowerCase() === normalizedKey);

  if (existingIdx >= 0) {
    const updated: BackupVoucherItem = {
      ...existing[existingIdx],
      code: check.code,
      label,
      createdAtMillis: nowMillis,
    };
    const next = [updated, ...existing.filter((_, i) => i !== existingIdx)];
    return { ok: true, items: next, added: updated };
  }

  if (existing.length >= MAX_BACKUP_VOUCHERS) {
    return {
      ok: false,
      items: existing,
      errorAr: `الحد الأقصى هو ${MAX_BACKUP_VOUCHERS} كروت احتياطية — احذف كرتاً قديماً أولاً.`,
    };
  }

  const added: BackupVoucherItem = {
    id: `bak-${nowMillis}-${Math.random().toString(36).slice(2, 6)}`,
    code: check.code,
    label,
    createdAtMillis: nowMillis,
  };
  return { ok: true, items: [added, ...existing], added };
}

export function removeBackupVoucherFromList(
  existing: BackupVoucherItem[],
  codeOrId: string
): BackupVoucherItem[] {
  const needle = String(codeOrId || '').trim().toLowerCase();
  if (!needle) return existing;
  return existing.filter(
    (item) => item.id.toLowerCase() !== needle && item.code.toLowerCase() !== needle
  );
}

export function getPrimaryBackupVoucher(
  items: BackupVoucherItem[],
  activeVoucherCode?: string | null
): BackupVoucherItem | null {
  const activeKey = String(activeVoucherCode || '').trim().toLowerCase();
  return (
    items.find((item) => !activeKey || item.code.toLowerCase() !== activeKey) ?? null
  );
}

export interface BackupAutomationPrefs {
  autoFailoverEnabled: boolean;
  autoDowngradeSpeedAt20Percent: boolean;
  failoverCountdownSeconds: number;
}

export const BACKUP_AUTOMATION_STORAGE_KEY = 'nitro_backup_automation_v1';

export const DEFAULT_BACKUP_AUTOMATION_PREFS: BackupAutomationPrefs = {
  autoFailoverEnabled: false,
  autoDowngradeSpeedAt20Percent: true,
  failoverCountdownSeconds: 5,
};

export function loadBackupAutomationPrefs(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null
): BackupAutomationPrefs {
  if (!storage) return { ...DEFAULT_BACKUP_AUTOMATION_PREFS };
  try {
    const raw = storage.getItem(BACKUP_AUTOMATION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BACKUP_AUTOMATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<BackupAutomationPrefs>;
    const seconds =
      typeof parsed.failoverCountdownSeconds === 'number' &&
      Number.isFinite(parsed.failoverCountdownSeconds)
        ? Math.min(15, Math.max(3, Math.round(parsed.failoverCountdownSeconds)))
        : DEFAULT_BACKUP_AUTOMATION_PREFS.failoverCountdownSeconds;
    return {
      autoFailoverEnabled: Boolean(parsed.autoFailoverEnabled),
      autoDowngradeSpeedAt20Percent:
        parsed.autoDowngradeSpeedAt20Percent === undefined
          ? true
          : Boolean(parsed.autoDowngradeSpeedAt20Percent),
      failoverCountdownSeconds: seconds,
    };
  } catch {
    return { ...DEFAULT_BACKUP_AUTOMATION_PREFS };
  }
}

export function saveBackupAutomationPrefs(
  prefs: BackupAutomationPrefs,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null
): void {
  if (!storage) return;
  try {
    storage.setItem(BACKUP_AUTOMATION_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export interface GiftVoucherCandidateLike {
  id?: string;
  voucherCode?: string;
  prizeCode?: string;
  title?: string;
  prizeTitle?: string;
  status?: string;
}

export interface BackupFailoverCandidate {
  source: 'backup' | 'gift';
  code: string;
  label: string;
}

export function resolveAutoFailoverCandidate(input: {
  backupVouchers: BackupVoucherItem[];
  activeVoucherCode?: string | null;
  availableGifts?: GiftVoucherCandidateLike[] | null;
  dismissedForCode?: string | null;
}): BackupFailoverCandidate | null {
  const activeKey = String(input.activeVoucherCode || '').trim().toLowerCase();
  const dismissedKey = String(input.dismissedForCode || '').trim().toLowerCase();
  if (activeKey && dismissedKey && activeKey === dismissedKey) {
    return null;
  }

  const primaryBackup = getPrimaryBackupVoucher(
    input.backupVouchers,
    input.activeVoucherCode
  );
  if (primaryBackup) {
    return {
      source: 'backup',
      code: primaryBackup.code,
      label: primaryBackup.label,
    };
  }

  if (Array.isArray(input.availableGifts)) {
    for (const gift of input.availableGifts) {
      if (!gift) continue;
      const status = String(gift.status ?? '').toUpperCase();
      if (status === 'USED' || status === 'EXPIRED' || status === 'REVOKED') {
        continue;
      }
      const rawCode = String(gift.prizeCode || gift.voucherCode || '').trim();
      const check = validateBackupVoucherCode(rawCode);
      if (!check.ok) continue;
      if (activeKey && check.code.toLowerCase() === activeKey) continue;
      return {
        source: 'gift',
        code: check.code,
        label: normalizeBackupVoucherLabel(
          String(gift.prizeTitle || gift.title || 'هدية صندوق الهدايا')
        ),
      };
    }
  }

  return null;
}

export type AutoFailoverTriggerMode = 'none' | 'low_balance_prompt' | 'auto_countdown';

export function resolveAutoFailoverTriggerMode(input: {
  isLoggedIn: boolean;
  hasFiniteQuota: boolean;
  remainBytesTotal: number;
  effectiveUsedBytes: number;
  remainPercentage: number;
  autoFailoverEnabled: boolean;
  candidate: BackupFailoverCandidate | null;
}): AutoFailoverTriggerMode {
  if (!input.isLoggedIn || !input.hasFiniteQuota || !input.candidate) {
    return 'none';
  }
  const exhausted = input.remainBytesTotal <= 0 && input.effectiveUsedBytes > 0;
  if (exhausted && input.autoFailoverEnabled) {
    return 'auto_countdown';
  }
  if (exhausted || input.remainPercentage <= 10) {
    return 'low_balance_prompt';
  }
  return 'none';
}

export interface SpeedOptionLike {
  name: string;
  value: string;
  visible: boolean;
}

export interface SmartSpeedDowngradeRecommendation {
  recommendedSpeedValue: string;
  recommendedSpeedLabel: string;
  currentSpeedLabel: string;
  reasonAr: string;
}

function parseDownloadRateKbps(speedValue: string): number {
  const raw = String(speedValue || '').trim();
  if (!raw) return Number.POSITIVE_INFINITY; // Manager / VIP unlimited speed
  const parts = raw.split('/');
  const dlRaw = (parts[parts.length - 1] || raw).trim().toLowerCase();
  const match = dlRaw.match(/^(\d+(?:\.\d+)?)\s*([km]?)/);
  if (!match) return Number.POSITIVE_INFINITY;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return Number.POSITIVE_INFINITY;
  const unit = match[2];
  if (unit === 'm') return num * 1024;
  if (unit === 'k') return num;
  return num;
}

export function resolveSmartSpeedDowngradeRecommendation(input: {
  currentSpeedValue: string;
  speedOptions: SpeedOptionLike[];
  remainPercent: number;
  hasFiniteQuota: boolean;
  enabled?: boolean;
}): SmartSpeedDowngradeRecommendation | null {
  if (input.enabled === false) return null;
  if (!input.hasFiniteQuota) return null;
  if (input.remainPercent <= 0 || input.remainPercent > 20) return null;

  const visible = input.speedOptions.filter((opt) => opt.visible);
  if (visible.length < 2) return null;

  const currentRate = parseDownloadRateKbps(input.currentSpeedValue);
  const currentOpt = visible.find((opt) => opt.value === input.currentSpeedValue);

  const slowerOptions = visible
    .map((opt) => ({
      opt,
      rate: parseDownloadRateKbps(opt.value),
    }))
    .filter((entry) => entry.opt.value !== input.currentSpeedValue && entry.rate < currentRate)
    .sort((a, b) => a.rate - b.rate);

  if (slowerOptions.length === 0) return null;

  const target = slowerOptions[0].opt;
  const shortTarget = target.name.split('/').pop()?.trim() || target.name;
  const shortCurrent =
    currentOpt?.name.split('/').pop()?.trim() ||
    currentOpt?.name ||
    input.currentSpeedValue ||
    'السرعة الفائقة';

  return {
    recommendedSpeedValue: target.value,
    recommendedSpeedLabel: shortTarget,
    currentSpeedLabel: shortCurrent,
    reasonAr: `تبقّى ${Math.max(1, Math.round(input.remainPercent))}% من رصيدك — خفض السرعة إلى «${shortTarget}» يطيل عمر الكرت بفعالية.`,
  };
}

export function mergeLocalAndCloudBackupVouchers(
  local: BackupVoucherItem[],
  cloud: BackupVoucherItem[]
): BackupVoucherItem[] {
  const byCode = new Map<string, BackupVoucherItem>();
  for (const item of [...cloud, ...local]) {
    const check = validateBackupVoucherCode(item.code);
    if (!check.ok) continue;
    const key = check.code.toLowerCase();
    const existing = byCode.get(key);
    if (!existing || item.createdAtMillis >= existing.createdAtMillis) {
      byCode.set(key, {
        ...item,
        code: check.code,
        label: normalizeBackupVoucherLabel(item.label),
      });
    }
  }
  return Array.from(byCode.values())
    .sort((a, b) => b.createdAtMillis - a.createdAtMillis)
    .slice(0, MAX_BACKUP_VOUCHERS);
}

