import type {
  ActiveOtaUpdateConfig,
  CreatePendingOtaUpdateInput,
  OtaActionGuardResult,
  OtaClientUpdateDecision,
  OtaClientVersionContext,
  OtaUpdateRecord,
  OtaUpdateStatus,
  OtaValidationResult,
  RollbackOtaUpdateOptions,
} from '../types/ota';

export const OTA_MAX_COMMENT_LENGTH = 500;
export const OTA_MAX_URL_LENGTH = 2048;
export const OTA_MAX_VERSION_NAME_LENGTH = 64;
export const OTA_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;
export const OTA_SHA256_REGEX = /^[0-9a-f]{64}$/;
export const OTA_HTTPS_URL_REGEX = /^https:\/\/[^\s]+$/i;

/**
 * Hard guard: Local Demo Mode is NEVER permitted in production builds (`import.meta.env.PROD`).
 */
export function isOtaLocalDemoModeAllowed(
  isProd: boolean,
  demoModeRequested: boolean
): boolean {
  if (isProd) {
    return false;
  }
  return Boolean(demoModeRequested);
}

export function normalizeSha256(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeOptionalUrl(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function isValidOtaStatus(status: unknown): status is OtaUpdateStatus {
  return status === 'pending' || status === 'published' || status === 'rejected';
}

export function validateOtaUpdatePayload(
  input: Pick<
    CreatePendingOtaUpdateInput,
    | 'deploymentVersion'
    | 'versionName'
    | 'zipUrl'
    | 'sha256'
    | 'minNativeVersionCode'
    | 'apkUrl'
    | 'comment'
    | 'mandatory'
  > & { id?: string }
): OtaValidationResult {
  const errors: string[] = [];

  if (input.id !== undefined && !OTA_DOC_ID_REGEX.test(input.id.trim())) {
    errors.push('معرّف التحديث غير صالح (يسمح بالأحرف الإنجليزية والأرقام و _ و - فقط).');
  }

  if (input.deploymentVersion !== undefined) {
    if (
      !Number.isInteger(input.deploymentVersion) ||
      input.deploymentVersion < 1 ||
      input.deploymentVersion > 1_000_000_000
    ) {
      errors.push('رقم نشر الويب (deploymentVersion) يجب أن يكون عدداً صحيحاً موجباً.');
    }
  }

  const versionName = typeof input.versionName === 'string' ? input.versionName.trim() : '';
  if (versionName.length < 1 || versionName.length > OTA_MAX_VERSION_NAME_LENGTH) {
    errors.push(`اسم الإصدار (versionName) مطلوب وبحد أقصى ${OTA_MAX_VERSION_NAME_LENGTH} حرفاً.`);
  }

  const zipUrl = typeof input.zipUrl === 'string' ? input.zipUrl.trim() : '';
  if (
    zipUrl.length < 10 ||
    zipUrl.length > OTA_MAX_URL_LENGTH ||
    !OTA_HTTPS_URL_REGEX.test(zipUrl)
  ) {
    errors.push('رابط حزمة التحديث (zipUrl) يجب أن يكون رابط HTTPS صالحاً.');
  }

  const sha256 = typeof input.sha256 === 'string' ? normalizeSha256(input.sha256) : '';
  if (!OTA_SHA256_REGEX.test(sha256)) {
    errors.push('بصمة التحقق (sha256) يجب أن تتكون من 64 محرفاً سداسي عشري.');
  }

  if (
    !Number.isInteger(input.minNativeVersionCode) ||
    input.minNativeVersionCode < 1 ||
    input.minNativeVersionCode > 1_000_000_000
  ) {
    errors.push('الحد الأدنى لإصدار الأندرويد (minNativeVersionCode) يجب أن يكون عدداً صحيحاً موجباً.');
  }

  const apkUrl = normalizeOptionalUrl(input.apkUrl);
  if (
    apkUrl !== undefined &&
    (apkUrl.length > OTA_MAX_URL_LENGTH || !OTA_HTTPS_URL_REGEX.test(apkUrl))
  ) {
    errors.push('رابط ملف APK الاختياري (apkUrl) يجب أن يكون رابط HTTPS صالحاً.');
  }

  const comment = typeof input.comment === 'string' ? input.comment.trim() : '';
  if (comment.length > OTA_MAX_COMMENT_LENGTH) {
    errors.push(`التعليق يتجاوز الحد الأقصى المسموح (${OTA_MAX_COMMENT_LENGTH} حرفاً).`);
  }

  if (typeof input.mandatory !== 'boolean') {
    errors.push('حقل التحديث الإجباري (mandatory) يجب أن يكون قيمة منطقية.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function validateOtaComment(comment: string): OtaValidationResult {
  const errors: string[] = [];
  if (typeof comment !== 'string') {
    errors.push('نص التعليق غير صالح.');
  } else {
    const trimmed = comment.trim();
    if (trimmed.length === 0) {
      errors.push('لا يمكن حفظ تعليق فارغ للتحديث النشط.');
    } else if (trimmed.length > OTA_MAX_COMMENT_LENGTH) {
      errors.push(`التعليق يتجاوز الحد الأقصى (${OTA_MAX_COMMENT_LENGTH} حرفاً).`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Computes the strictly next monotonic `deploymentVersion` higher than all
 * known deployment records and the active configuration's high-water mark.
 */
export function computeNextDeploymentVersion(
  records: ReadonlyArray<Pick<OtaUpdateRecord, 'deploymentVersion'>>,
  activeConfig?: Pick<
    ActiveOtaUpdateConfig,
    'deploymentVersion' | 'highestDeploymentVersion'
  > | null
): number {
  let maxVersion = 0;

  for (const record of records) {
    if (
      Number.isInteger(record.deploymentVersion) &&
      record.deploymentVersion > maxVersion
    ) {
      maxVersion = record.deploymentVersion;
    }
  }

  if (activeConfig) {
    if (
      Number.isInteger(activeConfig.deploymentVersion) &&
      activeConfig.deploymentVersion > maxVersion
    ) {
      maxVersion = activeConfig.deploymentVersion;
    }
    if (
      Number.isInteger(activeConfig.highestDeploymentVersion) &&
      activeConfig.highestDeploymentVersion > maxVersion
    ) {
      maxVersion = activeConfig.highestDeploymentVersion;
    }
  }

  return maxVersion + 1;
}

export function buildDefaultRollbackComment(
  stableTarget: Pick<OtaUpdateRecord, 'deploymentVersion' | 'versionName'>
): string {
  return `تراجع آمن إلى النسخة المستقرة ${stableTarget.versionName} (النشر #${stableTarget.deploymentVersion})`;
}

export function generateOtaUpdateDocId(
  deploymentVersion: number,
  prefix: 'ota' | 'rb',
  nowMillis: number,
  randomSuffix: string
): string {
  const cleanSuffix = randomSuffix.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || '0000';
  return `${prefix}_v${deploymentVersion}_${nowMillis}_${cleanSuffix}`;
}

export function canApproveAndPublishOtaUpdate(
  target: OtaUpdateRecord | null | undefined
): OtaActionGuardResult {
  if (!target) {
    return { allowed: false, reason: 'سجل التحديث المطلوب غير موجود.' };
  }
  if (target.status === 'rejected') {
    return {
      allowed: false,
      reason: 'لا يمكن نشر تحديث مرفوض مسبقاً. يرجى إنشاء إصدار جديد.',
    };
  }
  if (target.status === 'published') {
    return {
      allowed: false,
      reason:
        'هذا التحديث منشور مسبقاً. لإعادة تفعيل نسخة مستقرة سابقة استخدم التراجع الآمن (Rollback) لإنشاء رقم نشر أعلى.',
    };
  }
  const validation = validateOtaUpdatePayload(target);
  if (!validation.valid) {
    return { allowed: false, reason: validation.errors[0] };
  }
  return { allowed: true };
}

export function canRollbackToOtaUpdate(
  stableTarget: OtaUpdateRecord | null | undefined,
  activeConfig: ActiveOtaUpdateConfig | null | undefined
): OtaActionGuardResult {
  if (!stableTarget) {
    return { allowed: false, reason: 'النسخة المستقرة المستهدفة للتراجع غير موجودة.' };
  }
  if (stableTarget.status === 'rejected') {
    return {
      allowed: false,
      reason: 'لا يمكن التراجع إلى نسخة مرفوضة (rejected).',
    };
  }
  if (stableTarget.status !== 'published') {
    return {
      allowed: false,
      reason: 'يُسمح بالتراجع الآمن فقط إلى نسخة منشورة ومستقرة مسبقاً.',
    };
  }
  if (activeConfig && activeConfig.activeUpdateId === stableTarget.id) {
    return {
      allowed: false,
      reason: 'هذه النسخة هي التحديث النشط حالياً بالفعل.',
    };
  }
  const validation = validateOtaUpdatePayload(stableTarget);
  if (!validation.valid) {
    return { allowed: false, reason: validation.errors[0] };
  }
  return { allowed: true };
}

export function canRejectOtaUpdate(
  target: OtaUpdateRecord | null | undefined,
  activeConfig?: ActiveOtaUpdateConfig | null
): OtaActionGuardResult {
  if (!target) {
    return { allowed: false, reason: 'سجل التحديث المطلوب رفضه غير موجود.' };
  }
  if (activeConfig && activeConfig.activeUpdateId === target.id) {
    return { allowed: false, reason: 'لا يمكن رفض التحديث النشط حالياً.' };
  }
  if (target.status !== 'pending') {
    return {
      allowed: false,
      reason: 'يمكن رفض التحديثات التي حالتها معلّقة (pending) فقط.',
    };
  }
  return { allowed: true };
}

export function canDeleteOtaUpdate(
  updateId: string,
  activeConfig: ActiveOtaUpdateConfig | null | undefined
): OtaActionGuardResult {
  if (!updateId || !OTA_DOC_ID_REGEX.test(updateId)) {
    return { allowed: false, reason: 'معرّف التحديث غير صالح.' };
  }
  if (activeConfig && activeConfig.activeUpdateId === updateId) {
    return {
      allowed: false,
      reason: 'ممنوع حذف التحديث النشط حالياً. انشر أو تراجع إلى نسخة أخرى أولاً.',
    };
  }
  return { allowed: true };
}

/**
 * Builds the new `OtaUpdateRecord` and `ActiveOtaUpdateConfig` for an atomic Safe Rollback.
 * Guarantees:
 * - Never mutates or reactivates the old document's `deploymentVersion`.
 * - Assigns `nextDeploymentVersion` strictly higher than all prior deployments.
 * - Preserves the exact `zipUrl`, `sha256`, `minNativeVersionCode`, `apkUrl`, and `versionName`
 *   of the stable version.
 */
export function buildSafeRollbackArtifacts(params: {
  newId: string;
  stableTarget: OtaUpdateRecord;
  nextDeploymentVersion: number;
  nowMillis: number;
  options?: RollbackOtaUpdateOptions;
  actorUid?: string;
}): {
  newRecord: OtaUpdateRecord;
  nextActiveConfig: ActiveOtaUpdateConfig;
} {
  const { newId, stableTarget, nextDeploymentVersion, nowMillis, options, actorUid } =
    params;

  if (!Number.isInteger(nextDeploymentVersion) || nextDeploymentVersion <= stableTarget.deploymentVersion) {
    throw new Error(
      'رقم نشر التراجع الآمن يجب أن يكون أعلى تماماً من رقم النسخة المستقرة المستهدفة.'
    );
  }

  const customComment =
    typeof options?.comment === 'string' && options.comment.trim().length > 0
      ? options.comment.trim()
      : buildDefaultRollbackComment(stableTarget);

  if (customComment.length > OTA_MAX_COMMENT_LENGTH) {
    throw new Error(`تعليق التراجع يتجاوز الحد الأقصى (${OTA_MAX_COMMENT_LENGTH} حرفاً).`);
  }

  const mandatory =
    typeof options?.mandatory === 'boolean' ? options.mandatory : stableTarget.mandatory;
  const apkUrl = normalizeOptionalUrl(stableTarget.apkUrl);
  const sha256 = normalizeSha256(stableTarget.sha256);

  const newRecord: OtaUpdateRecord = {
    id: newId,
    deploymentVersion: nextDeploymentVersion,
    versionName: stableTarget.versionName.trim(),
    zipUrl: stableTarget.zipUrl.trim(),
    sha256,
    minNativeVersionCode: stableTarget.minNativeVersionCode,
    ...(apkUrl ? { apkUrl } : {}),
    comment: customComment,
    mandatory,
    status: 'published',
    createdAt: nowMillis,
    updatedAt: nowMillis,
    publishedAt: nowMillis,
    rollbackFromId: stableTarget.id,
    rollbackFromDeploymentVersion: stableTarget.deploymentVersion,
    ...(actorUid ? { createdByUid: actorUid } : {}),
  };

  const nextActiveConfig: ActiveOtaUpdateConfig = {
    activeUpdateId: newRecord.id,
    deploymentVersion: newRecord.deploymentVersion,
    highestDeploymentVersion: newRecord.deploymentVersion,
    versionName: newRecord.versionName,
    zipUrl: newRecord.zipUrl,
    sha256: newRecord.sha256,
    minNativeVersionCode: newRecord.minNativeVersionCode,
    ...(apkUrl ? { apkUrl } : {}),
    comment: newRecord.comment,
    mandatory: newRecord.mandatory,
    createdAt: nowMillis,
    updatedAt: nowMillis,
    rollbackFromId: stableTarget.id,
    rollbackFromDeploymentVersion: stableTarget.deploymentVersion,
  };

  return { newRecord, nextActiveConfig };
}

/**
 * Evaluates what action a client device should take given its separated
 * `deploymentVersion` and `nativeVersionCode` against `config/active_update`.
 */
export function evaluateOtaClientDecision(
  client: OtaClientVersionContext,
  activeConfig: ActiveOtaUpdateConfig | null | undefined
): OtaClientUpdateDecision {
  if (!activeConfig) {
    return { action: 'UP_TO_DATE', reason: 'NO_ACTIVE_RELEASE' };
  }

  if (client.nativeVersionCode < activeConfig.minNativeVersionCode) {
    return {
      action: 'NATIVE_APK_UPDATE_REQUIRED',
      target: activeConfig,
      mandatory: activeConfig.mandatory,
      hasApkUrl: Boolean(normalizeOptionalUrl(activeConfig.apkUrl)),
    };
  }

  if (activeConfig.deploymentVersion > client.deploymentVersion) {
    return {
      action: 'OTA_WEB_BUNDLE_UPDATE',
      target: activeConfig,
      mandatory: activeConfig.mandatory,
    };
  }

  return { action: 'UP_TO_DATE', reason: 'ALREADY_ON_LATEST_DEPLOYMENT' };
}

export function sortOtaUpdatesNewestFirst(
  records: ReadonlyArray<OtaUpdateRecord>
): OtaUpdateRecord[] {
  return [...records].sort((a, b) => {
    if (b.deploymentVersion !== a.deploymentVersion) {
      return b.deploymentVersion - a.deploymentVersion;
    }
    return b.createdAt - a.createdAt;
  });
}

export interface MandatoryUpdateGatePolicyInput {
  hasAutomatedOtaEngine: boolean;
  hasNativeAndroidHostBridge: boolean;
  decision: OtaClientUpdateDecision;
  activeApkUrl?: string | null;
}

export interface MandatoryUpdateGatePolicy {
  canCheckForUpdates: boolean;
  shouldRunBootGuard: boolean;
  isGateVisible: boolean;
  mode: 'hidden' | 'apk_external' | 'ota_auto' | 'apk_missing_notice';
  hasHttpsApkUrl: boolean;
}

/**
 * Pure runtime policy separating plain Web (never blocked) from:
 * - NativeUpdater / Capacitor hosts (automated OTA ZIP + external APK upgrades)
 * - Current AndroidBridge WebView host (displays mandatory updates immediately,
 *   opening HTTPS `apkUrl` externally instead of failing on missing `NativeUpdater`)
 */
export function resolveMandatoryUpdateGatePolicy(
  input: MandatoryUpdateGatePolicyInput
): MandatoryUpdateGatePolicy {
  const canCheckForUpdates =
    input.hasAutomatedOtaEngine || input.hasNativeAndroidHostBridge;
  const shouldRunBootGuard = input.hasAutomatedOtaEngine;
  const normalizedApkUrl = normalizeOptionalUrl(input.activeApkUrl);
  const hasHttpsApkUrl = Boolean(
    normalizedApkUrl && OTA_HTTPS_URL_REGEX.test(normalizedApkUrl)
  );

  if (!canCheckForUpdates) {
    return {
      canCheckForUpdates: false,
      shouldRunBootGuard: false,
      isGateVisible: false,
      mode: 'hidden',
      hasHttpsApkUrl,
    };
  }

  if (input.decision.action === 'UP_TO_DATE' || !input.decision.mandatory) {
    return {
      canCheckForUpdates,
      shouldRunBootGuard,
      isGateVisible: false,
      mode: 'hidden',
      hasHttpsApkUrl,
    };
  }

  if (input.decision.action === 'NATIVE_APK_UPDATE_REQUIRED') {
    if (!hasHttpsApkUrl) {
      return {
        canCheckForUpdates,
        shouldRunBootGuard,
        isGateVisible: false,
        mode: 'hidden',
        hasHttpsApkUrl: false,
      };
    }
    return {
      canCheckForUpdates,
      shouldRunBootGuard,
      isGateVisible: true,
      mode: 'apk_external',
      hasHttpsApkUrl: true,
    };
  }

  if (input.hasAutomatedOtaEngine) {
    return {
      canCheckForUpdates,
      shouldRunBootGuard,
      isGateVisible: true,
      mode: 'ota_auto',
      hasHttpsApkUrl,
    };
  }

  if (!hasHttpsApkUrl) {
    return {
      canCheckForUpdates,
      shouldRunBootGuard,
      isGateVisible: false,
      mode: 'hidden',
      hasHttpsApkUrl: false,
    };
  }

  return {
    canCheckForUpdates,
    shouldRunBootGuard,
    isGateVisible: true,
    mode: 'apk_external',
    hasHttpsApkUrl: true,
  };
}
