/**
 * Over-The-Air (OTA) Mandatory Update System — Data Models & Version Contracts.
 *
 * Strict Version Separation Architecture:
 * - `deploymentVersion`: Monotonically increasing integer for web/OTA bundle releases
 *   (1, 2, 3, ...). Every publish and every safe rollback advances this number.
 * - `nativeVersionCode`: Android native APK `BuildConfig.VERSION_CODE` (from
 *   `app/build.gradle.kts`). Never conflated with `deploymentVersion`.
 * - `minNativeVersionCode`: Minimum Android `versionCode` required to safely run
 *   an OTA bundle. If `client.nativeVersionCode < active.minNativeVersionCode`,
 *   the client must perform a native APK upgrade (`apkUrl`) rather than applying
 *   the web ZIP bundle.
 */

export type OtaUpdateStatus = 'pending' | 'published' | 'rejected';

export interface OtaUpdateRecord {
  /** Firestore document ID in `app_updates/{id}`. */
  id: string;
  /** Monotonically increasing OTA web-bundle deployment counter (never reused). */
  deploymentVersion: number;
  /** Human-readable semantic version label (e.g. "1.4.2" or "1.4.2-ota.3"). */
  versionName: string;
  /** HTTPS download URL for the signed/verified OTA ZIP bundle. */
  zipUrl: string;
  /** Lowercase 64-character SHA-256 hex digest of the OTA ZIP bundle. */
  sha256: string;
  /** Minimum native Android `versionCode` compatible with this OTA bundle. */
  minNativeVersionCode: number;
  /** Optional HTTPS URL for a native Android APK upgrade when native code is too old. */
  apkUrl?: string;
  /** Admin release notes / operator comment shown to users or release managers. */
  comment: string;
  /** Whether the client must block usage until this update is installed. */
  mandatory: boolean;
  /** Lifecycle state of this deployment candidate. */
  status: OtaUpdateStatus;
  /** Creation timestamp in Unix epoch milliseconds. */
  createdAt: number;
  /** Last modification timestamp in Unix epoch milliseconds. */
  updatedAt?: number;
  /** Publication timestamp in Unix epoch milliseconds (set when published). */
  publishedAt?: number;
  /** Rejection timestamp in Unix epoch milliseconds (set when rejected). */
  rejectedAt?: number;
  /** If created via safe rollback, references the stable source document ID. */
  rollbackFromId?: string;
  /** If created via safe rollback, records the source release's original deploymentVersion. */
  rollbackFromDeploymentVersion?: number;
  /** UID of the admin or automation actor that registered this record. */
  createdByUid?: string;
}

export interface ActiveOtaUpdateConfig {
  /** Document ID of the currently active document inside `app_updates`. */
  activeUpdateId: string;
  /** Currently active OTA deployment version served to clients. */
  deploymentVersion: number;
  /**
   * Monotonic high-water mark across all historical deployments & rollbacks.
   * Ensures `deploymentVersion` can never collide or regress even if old
   * inactive records are pruned.
   */
  highestDeploymentVersion: number;
  /** Human-readable version label of the active release. */
  versionName: string;
  /** HTTPS URL of the active OTA ZIP bundle. */
  zipUrl: string;
  /** Lowercase 64-character SHA-256 hex digest of the active ZIP bundle. */
  sha256: string;
  /** Minimum native Android `versionCode` required to apply this active bundle. */
  minNativeVersionCode: number;
  /** Optional HTTPS URL for native APK upgrade when `nativeVersionCode < minNativeVersionCode`. */
  apkUrl?: string;
  /** Release notes / comment displayed on the mandatory update prompt. */
  comment: string;
  /** Enforces mandatory blocking update on client startup/resume. */
  mandatory: boolean;
  /** Original creation timestamp of the active release (Unix epoch ms). */
  createdAt: number;
  /** Last update timestamp of `config/active_update` (Unix epoch ms). */
  updatedAt: number;
  /** Present if the active update was created via a safe rollback transaction. */
  rollbackFromId?: string;
  /** Present if the active update was created via a safe rollback transaction. */
  rollbackFromDeploymentVersion?: number;
}

export interface CreatePendingOtaUpdateInput {
  /** Optional explicit document ID (must match `^[a-zA-Z0-9_-]{3,128}$`). */
  id?: string;
  /** Optional explicit deployment version; auto-incremented safely if omitted. */
  deploymentVersion?: number;
  versionName: string;
  zipUrl: string;
  sha256: string;
  minNativeVersionCode: number;
  apkUrl?: string;
  comment: string;
  mandatory: boolean;
}

export interface ApproveOtaUpdateOptions {
  /** Optional updated release comment to persist atomically on publish. */
  comment?: string;
  /** Optional override for the mandatory flag on publish. */
  mandatory?: boolean;
  /** Optional HTTPS APK download URL to attach or clear during publish. */
  apkUrl?: string;
}

export interface RollbackOtaUpdateOptions {
  /** Optional custom operator comment explaining the rollback reason. */
  comment?: string;
  /** Optional override for the mandatory flag (defaults to target release's flag). */
  mandatory?: boolean;
}

/**
 * Runtime version identity reported by a client device.
 * Strictly separates OTA web bundle `deploymentVersion` from Android `nativeVersionCode`.
 */
export interface OtaClientVersionContext {
  /** Current installed OTA web bundle version on the client (`0` if bundled baseline). */
  deploymentVersion: number;
  /** Current installed Android APK `BuildConfig.VERSION_CODE` (e.g. `1`). */
  nativeVersionCode: number;
}

export type OtaClientUpdateDecision =
  | { action: 'UP_TO_DATE'; reason: string }
  | {
      action: 'OTA_WEB_BUNDLE_UPDATE';
      target: ActiveOtaUpdateConfig;
      mandatory: boolean;
    }
  | {
      action: 'NATIVE_APK_UPDATE_REQUIRED';
      target: ActiveOtaUpdateConfig;
      mandatory: boolean;
      hasApkUrl: boolean;
    };

export interface OtaValidationResult {
  valid: boolean;
  errors: string[];
}

export interface OtaActionGuardResult {
  allowed: boolean;
  reason?: string;
}

export interface OtaDemoStorageState {
  updates: OtaUpdateRecord[];
  activeUpdate: ActiveOtaUpdateConfig | null;
}
