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

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256FallbackBytes(input: Uint8Array): Uint8Array {
  const bitLen = input.length * 8;
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const msg = new Uint8Array(paddedLen);
  msg.set(input);
  msg[input.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x1_0000_0000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function hasWebCryptoSubtle(): boolean {
  return Boolean(
    typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      globalThis.crypto.subtle
  );
}

function fillRandomBytesSafe(buf: Uint8Array<ArrayBuffer>): void {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(buf);
    return;
  }
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = Math.floor(Math.random() * 256);
  }
}

export function randomHexBytes(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  fillRandomBytesSafe(buf);
  return bytesToHex(buf);
}

/**
 * Unbiased CSPRNG integer in [0, BASIS_POINTS_TOTAL - 1] using rejection sampling.
 */
export function csprngBasisPointWebCrypto(): number {
  const maxValid =
    Math.floor(0x1_0000_0000 / BASIS_POINTS_TOTAL) * BASIS_POINTS_TOTAL;
  const word = new Uint32Array(1);
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    while (true) {
      globalThis.crypto.getRandomValues(word);
      const v = word[0];
      if (v < maxValid) {
        return v % BASIS_POINTS_TOTAL;
      }
    }
  }
  return Math.floor(Math.random() * BASIS_POINTS_TOTAL);
}

/**
 * Computes the canonical 16-char lowercase SHA-256 hex voucher hash matching `serverSha256Hex16`.
 */
export async function sha256Hex16WebCrypto(
  rawVoucher?: string | null
): Promise<string> {
  const canonical = normalizeVoucherCardKey(rawVoucher);
  const input = utf8ToBytes(canonical);
  if (hasWebCryptoSubtle()) {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      input as BufferSource
    );
    return bytesToHex(new Uint8Array(digest)).slice(0, 16);
  }
  return bytesToHex(sha256FallbackBytes(input)).slice(0, 16);
}

function deriveFallbackKeyBytes(params: {
  uid: string;
  roundId: string;
  projectId: string;
}): Uint8Array {
  const seed = `${params.projectId}:${params.uid}:${params.roundId}:nitro_cards_direct_v1`;
  return sha256FallbackBytes(utf8ToBytes(seed));
}

function xorSha256Keystream(
  data: Uint8Array,
  keyBytes: Uint8Array,
  iv: Uint8Array
): Uint8Array {
  const out = new Uint8Array(data.length);
  const counterBytes = new Uint8Array(4);
  const counterView = new DataView(counterBytes.buffer);
  let blockIndex = 0;
  for (let offset = 0; offset < data.length; offset += 32) {
    counterView.setUint32(0, blockIndex, false);
    const block = sha256FallbackBytes(concatBytes(keyBytes, iv, counterBytes));
    const end = Math.min(data.length, offset + 32);
    for (let i = offset; i < end; i += 1) {
      out[i] = data[i] ^ block[i - offset];
    }
    blockIndex += 1;
  }
  return out;
}

function computeFallbackAuthTag16(
  keyBytes: Uint8Array,
  iv: Uint8Array,
  aad: Uint8Array,
  ciphertext: Uint8Array
): Uint8Array {
  const tagSeed = utf8ToBytes('nitro_fallback_mac_v1:');
  return sha256FallbackBytes(
    concatBytes(tagSeed, keyBytes, iv, aad, ciphertext)
  ).slice(0, 16);
}

function constantTimeEquals(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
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
 * Encrypts all 6 pre-determined scratch card outcomes with Web Crypto AES-256-GCM + AAD
 * (falling back cleanly to authenticated SHA-256 stream encryption in non-HTTPS LAN contexts),
 * producing the exact `v1.<ivB64Url>.<tagB64Url>.<cipherB64Url>` format required by `firestore.rules`.
 */
export async function sealCardOutcomesWebCrypto(params: {
  uid: string;
  roundId: string;
  projectId: string;
  sealedCards: ReadonlyArray<NitroSealedCardOutcome>;
}): Promise<string> {
  const iv = new Uint8Array(12);
  fillRandomBytesSafe(iv);
  const aad = utf8ToBytes(`${params.uid}:${params.roundId}:nitro_cards_v1`);
  const plaintext = utf8ToBytes(JSON.stringify(params.sealedCards));

  let ciphertext: Uint8Array;
  let authTag: Uint8Array;

  if (hasWebCryptoSubtle()) {
    const key = await deriveDirectRoundAesKey({
      uid: params.uid,
      roundId: params.roundId,
      projectId: params.projectId,
    });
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
    ciphertext = combined.slice(0, combined.length - 16);
    authTag = combined.slice(combined.length - 16);
  } else {
    const keyBytes = deriveFallbackKeyBytes({
      uid: params.uid,
      roundId: params.roundId,
      projectId: params.projectId,
    });
    ciphertext = xorSha256Keystream(plaintext, keyBytes, iv);
    authTag = computeFallbackAuthTag16(keyBytes, iv, aad, ciphertext);
  }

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

  const aad = utf8ToBytes(`${params.uid}:${params.roundId}:nitro_cards_v1`);

  if (hasWebCryptoSubtle()) {
    try {
      const combined = new Uint8Array(ciphertext.length + authTag.length);
      combined.set(ciphertext, 0);
      combined.set(authTag, ciphertext.length);

      const key = await deriveDirectRoundAesKey({
        uid: params.uid,
        roundId: params.roundId,
        projectId: params.projectId,
      });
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
      const parsed = JSON.parse(
        bytesToUtf8(new Uint8Array(plainBuffer))
      ) as unknown;
      if (!Array.isArray(parsed) || parsed.length !== NITRO_CARDS_PER_ROUND) {
        throw new Error('عدد البطاقات المختومة في الجولة غير مطابق.');
      }
      return parsed as NitroSealedCardOutcome[];
    } catch {
      // Fall through to verify whether the round was sealed in a non-HTTPS fallback context
    }
  }

  const keyBytes = deriveFallbackKeyBytes({
    uid: params.uid,
    roundId: params.roundId,
    projectId: params.projectId,
  });
  const expectedTag = computeFallbackAuthTag16(keyBytes, iv, aad, ciphertext);
  if (!constantTimeEquals(authTag, expectedTag)) {
    throw new Error(
      'فشل التحقق التشفيري من نتائج المجموعة (احتمال اختلاف مفتاح التوقيع).'
    );
  }
  try {
    const plainBytes = xorSha256Keystream(ciphertext, keyBytes, iv);
    const parsed = JSON.parse(bytesToUtf8(plainBytes)) as unknown;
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
