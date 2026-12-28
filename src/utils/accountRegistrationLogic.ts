import type {
  AuthSessionState,
  DeviceRegistryRecord,
} from '../types/nitroFeatures';
import {
  validateEmail,
  validateFullName,
  validatePassword,
  validateYemenMobile,
  type AuthFieldValidation,
} from './nitroFeaturesLogic';

export type AccountRegistrationField = 'fullName' | 'phone' | 'email' | 'password';

export interface AccountRegistrationValidationResult {
  valid: boolean;
  error: string | null;
  field: AccountRegistrationField | null;
  normalized: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
  };
}

export interface GoogleProfileCompletionValidationResult {
  valid: boolean;
  error: string | null;
  field: Exclude<AccountRegistrationField, 'password'> | null;
  normalized: {
    fullName: string;
    phone: string;
    email: string;
  };
}

const RESERVED_PLACEHOLDER_EMAIL_DOMAINS = ['@nitro.local'];

/**
 * Validates an email address for account registration or Google profile completion.
 * Rejects reserved internal placeholder domains (e.g. @nitro.local) that would trap
 * the account in an incomplete profile loop.
 */
export function validateRegistrationEmail(raw: string): AuthFieldValidation {
  const base = validateEmail(raw);
  if (!base.valid) {
    return base;
  }
  if (
    RESERVED_PLACEHOLDER_EMAIL_DOMAINS.some((suffix) =>
      base.normalized.endsWith(suffix)
    )
  ) {
    return {
      valid: false,
      normalized: base.normalized,
      error: 'يرجى إدخال بريد إلكتروني حقيقي وليس بريداً مؤقتاً أو وهمياً.',
    };
  }
  return base;
}

/**
 * Validates all fields required for creating a new email/password account in a single
 * deterministic pass so both UI and service enforce identical rules.
 */
export function validateAccountRegistrationInput(params: {
  fullName: string;
  phone: string;
  email: string;
  password: string;
}): AccountRegistrationValidationResult {
  const nameCheck = validateFullName(params.fullName);
  const phoneCheck = validateYemenMobile(params.phone);
  const emailCheck = validateRegistrationEmail(params.email);
  const passCheck = validatePassword(params.password);

  const normalized = {
    fullName: nameCheck.normalized,
    phone: phoneCheck.normalized,
    email: emailCheck.normalized,
    password: passCheck.normalized,
  };

  if (!nameCheck.valid) {
    return {
      valid: false,
      error: nameCheck.error ?? 'الاسم غير صالح',
      field: 'fullName',
      normalized,
    };
  }
  if (!phoneCheck.valid) {
    return {
      valid: false,
      error: phoneCheck.error ?? 'رقم الهاتف غير صالح',
      field: 'phone',
      normalized,
    };
  }
  if (!emailCheck.valid) {
    return {
      valid: false,
      error: emailCheck.error ?? 'البريد الإلكتروني غير صالح',
      field: 'email',
      normalized,
    };
  }
  if (!passCheck.valid) {
    return {
      valid: false,
      error: passCheck.error ?? 'كلمة المرور ضعيفة',
      field: 'password',
      normalized,
    };
  }

  return {
    valid: true,
    error: null,
    field: null,
    normalized,
  };
}

/**
 * Validates fields required to complete a newly signed-in Google account profile.
 */
export function validateGoogleProfileCompletionInput(params: {
  fullName: string;
  phone: string;
  email: string;
}): GoogleProfileCompletionValidationResult {
  const nameCheck = validateFullName(params.fullName);
  const phoneCheck = validateYemenMobile(params.phone);
  const emailCheck = validateRegistrationEmail(params.email);

  const normalized = {
    fullName: nameCheck.normalized,
    phone: phoneCheck.normalized,
    email: emailCheck.normalized,
  };

  if (!nameCheck.valid) {
    return {
      valid: false,
      error: nameCheck.error ?? 'الاسم غير صالح',
      field: 'fullName',
      normalized,
    };
  }
  if (!phoneCheck.valid) {
    return {
      valid: false,
      error: phoneCheck.error ?? 'رقم الهاتف غير صالح',
      field: 'phone',
      normalized,
    };
  }
  if (!emailCheck.valid) {
    return {
      valid: false,
      error: emailCheck.error ?? 'يرجى إدخال بريد إلكتروني حقيقي وصالح.',
      field: 'email',
      normalized,
    };
  }

  return {
    valid: true,
    error: null,
    field: null,
    normalized,
  };
}

/**
 * Determines whether the signup/profile-completion batch should write `device_registry/{deviceHash}`.
 * Avoids violating Firestore rules on retry when the device is already ACTIVE for the exact same UID.
 */
export function shouldWriteDeviceRegistryOnSignup(
  registry: DeviceRegistryRecord | null,
  uid: string
): boolean {
  const cleanUid = uid.trim();
  if (!cleanUid) return false;
  if (!registry) return true;
  if (registry.status === 'RELEASED') return true;
  const activeUid = registry.activeUid?.trim() ?? '';
  if (!activeUid) return true;
  // Already ACTIVE for this same UID (partial retry) or locked to another UID -> do not overwrite
  return false;
}

/**
 * Determines whether a `uniqueness_index` document should be created in the write batch.
 * Skips redundant overwrites when the doc already exists and belongs to the current user.
 */
export function shouldWriteUniquenessIndexEntry(params: {
  exists: boolean;
  ownerUid?: string | null;
  currentUid: string;
}): boolean {
  if (!params.currentUid.trim()) return false;
  if (!params.exists) return true;
  return false;
}

/**
 * Account profile editing and password changes require a verified account with a persisted
 * profile document; exposing them while unverified or before Google profile completion
 * causes Firestore PERMISSION_DENIED or NOT_FOUND errors.
 */
export function canManageVerifiedAccountDetails(
  authState: AuthSessionState,
  needsProfileCompletion: boolean
): boolean {
  return authState === 'verified' && !needsProfileCompletion;
}
