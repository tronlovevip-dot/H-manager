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
