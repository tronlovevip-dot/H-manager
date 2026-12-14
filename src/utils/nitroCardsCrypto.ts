import type { NitroSealedCardOutcome } from '../types/nitroFeatures';
import { normalizeVoucherCardKey } from './adSystemLogic';
import { BASIS_POINTS_TOTAL, NITRO_CARDS_PER_ROUND } from './nitroCardsEngine';

const SEALED_CIPHER_PATTERN =
  /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function utf8ToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(b64Url: string): Uint8Array {
  const padded = b64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(b64Url.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function randomHexBytes(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

/**
 * Unbiased CSPRNG integer in [0, BASIS_POINTS_TOTAL - 1] using rejection sampling.
 */
export function csprngBasisPointWebCrypto(): number {
  const maxValid =
    Math.floor(0x1_0000_0000 / BASIS_POINTS_TOTAL) * BASIS_POINTS_TOTAL;
  const word = new Uint32Array(1);
  while (true) {
    globalThis.crypto.getRandomValues(word);
    const v = word[0];
    if (v < maxValid) {
      return v % BASIS_POINTS_TOTAL;
    }
  }
}

/**
 * Computes the canonical 16-char lowercase SHA-256 hex voucher hash matching `serverSha256Hex16`.
 */
export async function sha256Hex16WebCrypto(
  rawVoucher?: string | null
): Promise<string> {
  const canonical = normalizeVoucherCardKey(rawVoucher);
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    utf8ToBytes(canonical) as BufferSource
  );
  return bytesToHex(new Uint8Array(digest)).slice(0, 16);
}

async function deriveDirectRoundAesKey(params: {
  uid: string;
  roundId: string;
  projectId: string;
}): Promise<CryptoKey> {
  const keyMaterialSeed = `${params.projectId}:${params.uid}:${params.roundId}:nitro_cards_direct_v1`;
  const keyBytes = await globalThis.crypto.subtle.digest(
    'SHA-256',
    utf8ToBytes(keyMaterialSeed) as BufferSource
  );
  return globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts all 6 pre-determined scratch card outcomes with Web Crypto AES-256-GCM + AAD,
 * producing the exact `v1.<ivB64Url>.<tagB64Url>.<cipherB64Url>` format required by `firestore.rules`.
 */
export async function sealCardOutcomesWebCrypto(params: {
  uid: string;
  roundId: string;
  projectId: string;
  sealedCards: ReadonlyArray<NitroSealedCardOutcome>;
}): Promise<string> {
  const key = await deriveDirectRoundAesKey({
    uid: params.uid,
    roundId: params.roundId,
    projectId: params.projectId,
  });
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const aad = utf8ToBytes(`${params.uid}:${params.roundId}:nitro_cards_v1`);
  const plaintext = utf8ToBytes(JSON.stringify(params.sealedCards));

  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: aad as BufferSource,
      tagLength: 128,
    },
    key,
    plaintext as BufferSource
  );

  const combined = new Uint8Array(encryptedBuffer);
  if (combined.length <= 16) {
    throw new Error('فشل تشفير حزمة بطائق نيترو.');
  }
  const ciphertext = combined.slice(0, combined.length - 16);
  const authTag = combined.slice(combined.length - 16);

  const sealed = [
    'v1',
    bytesToBase64Url(iv),
    bytesToBase64Url(authTag),
    bytesToBase64Url(ciphertext),
  ].join('.');

  if (!SEALED_CIPHER_PATTERN.test(sealed)) {
    throw new Error('صيغة التشفير الناتجة غير مطابقة لمعايير الأمان.');
  }
  return sealed;
}

/**
 * Decrypts and verifies a `v1.<iv>.<tag>.<cipher>` payload bound to `(uid, roundId, projectId)`.
 */
export async function unsealCardOutcomesWebCrypto(params: {
  uid: string;
  roundId: string;
  projectId: string;
  sealedCipher: string;
}): Promise<NitroSealedCardOutcome[]> {
  const trimmed = (params.sealedCipher || '').trim();
  if (!SEALED_CIPHER_PATTERN.test(trimmed)) {
    throw new Error('حزمة نتائج بطائق نيترو غير صالحة أو تالفة.');
  }
  const parts = trimmed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('حزمة نتائج بطائق نيترو غير صالحة أو تالفة.');
  }

  const iv = base64UrlToBytes(parts[1]);
  const authTag = base64UrlToBytes(parts[2]);
  const ciphertext = base64UrlToBytes(parts[3]);
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error('توقيع حزمة بطائق نيترو غير مكتمل.');
  }

  const combined = new Uint8Array(ciphertext.length + authTag.length);
  combined.set(ciphertext, 0);
  combined.set(authTag, ciphertext.length);

  const key = await deriveDirectRoundAesKey({
    uid: params.uid,
    roundId: params.roundId,
    projectId: params.projectId,
  });
  const aad = utf8ToBytes(`${params.uid}:${params.roundId}:nitro_cards_v1`);

  try {
    const plainBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: aad as BufferSource,
        tagLength: 128,
      },
      key,
      combined as BufferSource
    );
    const parsed = JSON.parse(bytesToUtf8(new Uint8Array(plainBuffer))) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== NITRO_CARDS_PER_ROUND) {
      throw new Error('عدد البطاقات المختومة في الجولة غير مطابق.');
    }
    return parsed as NitroSealedCardOutcome[];
  } catch {
    throw new Error(
      'فشل التحقق التشفيري من نتائج المجموعة (احتمال اختلاف مفتاح التوقيع).'
    );
  }
}
