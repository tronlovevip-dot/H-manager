import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { normalizeVoucherCardKey } from '../src/utils/adSystemLogic';

export interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

export type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export interface RestDocResult {
  exists: boolean;
  updateTime?: string;
  data: Record<string, unknown>;
  rawFieldTypes?: Record<string, string>;
}

export interface RestQueryDocResult {
  docId: string;
  name: string;
  updateTime?: string;
  data: Record<string, unknown>;
}

export interface AuthenticatedCaller {
  uid: string;
  email: string;
  idToken: string;
  isAdminClaim?: boolean;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const raw = readFileSync(
    resolve(process.cwd(), 'firebase-applet-config.json'),
    'utf8'
  );
  cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
  return cachedConfig;
}

export function getAdminAuth() {
  const cfg = getFirebaseConfig();
  const app =
    getApps()[0] ??
    initializeApp({
      projectId: cfg.projectId,
    });
  return getAuth(app);
}

export function getFirestoreBaseUrl(): string {
  const cfg = getFirebaseConfig();
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${dbId}/documents`;
}

export function getFirestoreDocPath(collectionPath: string, docId: string): string {
  const cfg = getFirebaseConfig();
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `projects/${cfg.projectId}/databases/${dbId}/documents/${collectionPath}/${docId}`;
}

export function encodeFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    const values = val
      .filter((item) => item !== undefined)
      .map((item) => encodeFirestoreValue(item));
    return { arrayValue: values.length ? { values } : {} };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: Object.keys(fields).length ? { fields } : {} };
  }
  return { stringValue: String(val) };
}

export function decodeFirestoreValue(
  v: Record<string, unknown> | undefined
): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return String(v.stringValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    const arrObj = v.arrayValue as { values?: Array<Record<string, unknown>> } | undefined;
    const rawValues = Array.isArray(arrObj?.values) ? arrObj.values : [];
    return rawValues.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in v) {
    const mapObj = v.mapValue as
      | { fields?: Record<string, Record<string, unknown>> }
      | undefined;
    return fromFirestoreFields(mapObj?.fields);
  }
  return undefined;
}

export function toFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreRestValue> {
  const out: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = encodeFirestoreValue(v);
    }
  }
  return out;
}

export function fromFirestoreFields(
  fields: Record<string, Record<string, unknown>> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

const FIRESTORE_REST_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = FIRESTORE_REST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) {
      throw Object.assign(
        new Error('انتهت مهلة الاتصال بقاعدة البيانات السحابية. يرجى المحاولة مجدداً.'),
        { status: 504 }
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function getDocRest(
  collectionPath: string,
  docId: string,
  idToken: string,
  transaction?: string
): Promise<RestDocResult> {
  const txQuery = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
  const url = `${getFirestoreBaseUrl()}/${collectionPath}/${encodeURIComponent(docId)}${txQuery}`;
  const res = await fetchWithTimeout(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (res.status === 404) {
    return { exists: false, data: {} };
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore read failed (${res.status}): ${errText}`);
  }
  const json = (await res.json()) as {
    updateTime?: string;
    fields?: Record<string, Record<string, unknown>>;
  };
  const rawFieldTypes: Record<string, string> = {};
  if (json.fields) {
    for (const [k, v] of Object.entries(json.fields)) {
      if (v && typeof v === 'object') {
        const typeKey = Object.keys(v)[0];
        if (typeKey) rawFieldTypes[k] = typeKey;
      }
    }
  }
  return {
    exists: true,
    updateTime: json.updateTime,
    data: fromFirestoreFields(json.fields),
    rawFieldTypes,
  };
}

export async function beginTransactionRest(idToken: string): Promise<string> {
  const url = `${getFirestoreBaseUrl()}:beginTransaction`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      options: { readWrite: {} },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore beginTransaction failed (${res.status}): ${errText}`);
  }
  const json = (await res.json()) as { transaction?: string };
  if (!json.transaction) {
    throw new Error('Firestore beginTransaction returned empty transaction token');
  }
  return json.transaction;
}

export async function rollbackTransactionRest(
  transaction: string,
  idToken: string
): Promise<void> {
  try {
    const url = `${getFirestoreBaseUrl()}:rollback`;
    await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transaction }),
      },
      5_000
    );
  } catch {
    // Best-effort rollback cleanup
  }
}

export async function commitRest(
  writes: Array<Record<string, unknown>>,
  idToken: string,
  transaction?: string
): Promise<{ ok: boolean; status: number; errorText?: string }> {
  const url = `${getFirestoreBaseUrl()}:commit`;
  const payload: Record<string, unknown> = transaction ? { writes, transaction } : { writes };
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      errorText: await res.text(),
    };
  }
  return { ok: true, status: res.status };
}

export async function runQueryRest(
  structuredQuery: Record<string, unknown>,
  idToken: string
): Promise<RestQueryDocResult[]> {
  const url = `${getFirestoreBaseUrl()}:runQuery`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore runQuery failed (${res.status}): ${errText}`);
  }
  const rows = (await res.json()) as Array<{
    document?: {
      name?: string;
      updateTime?: string;
      fields?: Record<string, Record<string, unknown>>;
    };
  }>;
  if (!Array.isArray(rows)) return [];
  const results: RestQueryDocResult[] = [];
  for (const row of rows) {
    if (!row?.document?.name) continue;
    const parts = row.document.name.split('/');
    const docId = parts[parts.length - 1] || '';
    results.push({
      docId,
      name: row.document.name,
      updateTime: row.document.updateTime,
      data: fromFirestoreFields(row.document.fields),
    });
  }
  return results;
}

export function serverSha256Hex16(rawVoucher?: string | null): string {
  const canonical = normalizeVoucherCardKey(rawVoucher);
  return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

export async function readJsonBody(
  req: IncomingMessage,
  maxBytes = 64 * 1024
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw Object.assign(new Error('حجم الطلب كبير جداً.'), { status: 413 });
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw Object.assign(new Error('صيغة JSON غير صالحة.'), { status: 400 });
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (typeof (err as { status?: number })?.status === 'number') {
      throw err;
    }
    throw Object.assign(new Error('تعذر قراءة بيانات الطلب (JSON غير صالح).'), {
      status: 400,
    });
  }
}

const ANDROID_WEBVIEW_ORIGIN = 'https://appassets.androidplatform.net';

export function applyNitroApiCors(
  req: IncomingMessage,
  res: ServerResponse
): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (origin === ANDROID_WEBVIEW_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ANDROID_WEBVIEW_ORIGIN);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS' && (req.url || '').startsWith('/api/')) {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: Record<string, unknown>
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function authenticateCaller(
  req: IncomingMessage
): Promise<AuthenticatedCaller> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match ? match[1].trim() : '';
  if (!idToken) {
    throw Object.assign(new Error('مطلوب تسجيل الدخول أولاً.'), { status: 401 });
  }
  const decoded = await getAdminAuth().verifyIdToken(idToken);
  if (!decoded.email_verified) {
    throw Object.assign(new Error('يجب تأكيد البريد الإلكتروني أولاً.'), {
      status: 403,
    });
  }
  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '',
    idToken,
    isAdminClaim: decoded.admin === true || decoded.role === 'admin',
  };
}

export async function authenticateCallerOptional(
  req: IncomingMessage
): Promise<AuthenticatedCaller | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.trim()) return null;
  try {
    return await authenticateCaller(req);
  } catch {
    return null;
  }
}

const VERIFIED_MT_OPERATOR_EMAIL = 'strangerperson621@gmail.com';

export async function isVerifiedAdminCaller(
  caller: AuthenticatedCaller
): Promise<boolean> {
  if (caller.isAdminClaim) return true;
  if (caller.email && caller.email.toLowerCase() === VERIFIED_MT_OPERATOR_EMAIL) {
    return true;
  }
  try {
    const adminDoc = await getDocRest('admins', caller.uid, caller.idToken);
    return adminDoc.exists;
  } catch {
    return false;
  }
}

export function sanitizeArabicServerError(
  err: unknown,
  fallbackAr: string
): string {
  if (!(err instanceof Error)) return fallbackAr;
  const msg = err.message.trim();
  if (!msg) return fallbackAr;
  if (/https?:\/\/|googleapis\.com|identitytoolkit|permission_denied/i.test(msg)) {
    return fallbackAr;
  }
  if (/[\u0600-\u06FF]/.test(msg)) {
    return msg;
  }
  return fallbackAr;
}

export function extractClientIpKey(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

// ====================== IN-MEMORY SLIDING WINDOW RATE LIMITER ======================

const MAX_RATE_BUCKETS = 2000;

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(params: {
    key: string;
    limit: number;
    windowMs: number;
    nowMs?: number;
  }): RateLimitCheckResult {
    const now = params.nowMs ?? Date.now();
    const cutoff = now - params.windowMs;
    const existing = this.buckets.get(params.key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= params.limit) {
      const oldestActive = active[0] ?? now;
      const retryAfterMs = Math.max(1000, oldestActive + params.windowMs - now);
      this.buckets.set(params.key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(now);
    this.buckets.set(params.key, active);
    this.pruneIfNeeded(now, params.windowMs);

    return {
      allowed: true,
      remaining: Math.max(0, params.limit - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private pruneIfNeeded(now: number, windowMs: number): void {
    if (this.buckets.size <= MAX_RATE_BUCKETS) return;
    const cutoff = now - windowMs;
    for (const [key, timestamps] of this.buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, fresh);
      }
      if (this.buckets.size <= MAX_RATE_BUCKETS * 0.75) {
        break;
      }
    }
  }
}

export const sharedApiRateLimiter = new SlidingWindowRateLimiter();

export function enforceApiRateLimit(params: {
  bucket: string;
  identityKey: string;
  limit: number;
  windowMs: number;
}): void {
  const res = sharedApiRateLimiter.check({
    key: `${params.bucket}:${params.identityKey}`,
    limit: params.limit,
    windowMs: params.windowMs,
  });
  if (!res.allowed) {
    throw Object.assign(
      new Error(
        `تم إرسال طلبات متكررة بسرعة عالية. يرجى الانتظار ${res.retryAfterSeconds} ثانية والمحاولة مجدداً.`
      ),
      { status: 429, retryAfterSeconds: res.retryAfterSeconds }
    );
  }
}
