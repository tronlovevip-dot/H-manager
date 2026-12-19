/**
 * Pure MikroTik RouterOS HTTP CHAP + PAP Protocol Utilities.
 *
 * Implements RouterOS octal/hex unescaping for `$(chap-id)` and `$(chap-challenge)`,
 * RFC 1321 byte-accurate MD5 hashing (`MD5(chapIdBytes + passwordUtf8 + chapChallengeBytes)`),
 * HTML/JS challenge extraction, and NITRO `domain` speed + updates-blocker formatting.
 */

import {
  GOOGLE_UPDATES_ACTIVE_VALUE,
  GOOGLE_UPDATES_STOPPED_VALUE,
} from '../config/hotspotConfig';

export interface MikrotikChapChallenge {
  chapId: string;
  chapChallenge: string;
  loginActionUrl?: string;
}

const ROUTER_PLACEHOLDER_RE = /^\$\([^)]+\)$/;

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K: Uint32Array = (() => {
  const table = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }
  return table;
})();

function leftRotate32(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

/**
 * Pure RFC 1321 MD5 digest over arbitrary raw bytes (matches Node crypto MD5 & RouterOS md5.js).
 */
export function md5HexFromBytes(input: Uint8Array): string {
  const originalByteLen = input.length;
  const paddedLen = (((originalByteLen + 8) >> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLen);
  buffer.set(input);
  buffer[originalByteLen] = 0x80;

  const view = new DataView(buffer.buffer);
  const bitLenLow = (originalByteLen * 8) >>> 0;
  const bitLenHigh = Math.floor((originalByteLen * 8) / 0x100000000) >>> 0;
  view.setUint32(paddedLen - 8, bitLenLow, true);
  view.setUint32(paddedLen - 4, bitLenHigh, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const words = new Uint32Array(16);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      words[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }

      const sum = (F + A + MD5_K[i] + words[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + leftRotate32(sum, MD5_SHIFTS[i])) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const outBytes = new Uint8Array(16);
  const outView = new DataView(outBytes.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);

  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += outBytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Decodes RouterOS octal (`\342`, `\012`) and hex (`\xFF`) escape sequences into raw bytes.
 * RouterOS Hotspot templates inject `$(chap-id)` and `$(chap-challenge)` as JS-escaped octal byte literals.
 */
export function unescapeMikrotikOctal(raw: string): Uint8Array {
  const bytes: number[] = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      // Octal escape: \000 .. \377 (1 to 3 octal digits)
      if (next >= '0' && next <= '7') {
        let oct = next;
        let step = 2;
        if (i + 2 < raw.length && raw[i + 2] >= '0' && raw[i + 2] <= '7') {
          oct += raw[i + 2];
          step = 3;
          if (i + 3 < raw.length && raw[i + 3] >= '0' && raw[i + 3] <= '7') {
            oct += raw[i + 3];
            step = 4;
          }
        }
        bytes.push(parseInt(oct, 8) & 0xff);
        i += step;
        continue;
      }
      // Hex escape: \xHH
      if ((next === 'x' || next === 'X') && i + 3 < raw.length) {
        const hexPart = raw.slice(i + 2, i + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hexPart)) {
          bytes.push(parseInt(hexPart, 16) & 0xff);
          i += 4;
          continue;
        }
      }
      // Standard single-char escapes
      if (next === '\\') {
        bytes.push(0x5c);
        i += 2;
        continue;
      }
      if (next === '\'') {
        bytes.push(0x27);
        i += 2;
        continue;
      }
      if (next === '"') {
        bytes.push(0x22);
        i += 2;
        continue;
      }
      if (next === 'n') {
        bytes.push(0x0a);
        i += 2;
        continue;
      }
      if (next === 'r') {
        bytes.push(0x0d);
        i += 2;
        continue;
      }
      if (next === 't') {
        bytes.push(0x09);
        i += 2;
        continue;
      }
    }

    // Raw single byte (Latin-1 code point)
    bytes.push(raw.charCodeAt(i) & 0xff);
    i += 1;
  }
  return new Uint8Array(bytes);
}

/**
 * Computes RouterOS HTTP CHAP password hash:
 * `hexMD5(chapIdBytes + utf8(password) + chapChallengeBytes)`
 */
export function computeMikrotikChapResponse(
  chapId: string,
  password: string,
  chapChallenge: string
): string {
  const idBytes = unescapeMikrotikOctal(chapId);
  const passBytes = new TextEncoder().encode(password);
  const challengeBytes = unescapeMikrotikOctal(chapChallenge);

  const combined = new Uint8Array(
    idBytes.length + passBytes.length + challengeBytes.length
  );
  combined.set(idBytes, 0);
  combined.set(passBytes, idBytes.length);
  combined.set(challengeBytes, idBytes.length + passBytes.length);

  return md5HexFromBytes(combined);
}

function isRealRouterToken(value: string | undefined | null): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (ROUTER_PLACEHOLDER_RE.test(trimmed)) return false;
  if (trimmed.includes('$(')) return false;
  return true;
}

/**
 * Extracts HTTP CHAP `chap-id`, `chap-challenge`, and optional form `action` URL
 * from RouterOS `login.html` responses.
 */
export function extractMikrotikChapChallenge(
  htmlBody: string
): MikrotikChapChallenge | null {
  const body = (htmlBody || '').trim();
  if (!body) return null;

  let chapId: string | undefined;
  let chapChallenge: string | undefined;

  // 1) Standard RouterOS inline script: hexMD5('$(chap-id)' + document.login.password.value + '$(chap-challenge)')
  const hexMd5Match = body.match(
    /hexMD5\s*\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1\s*\+\s*[^+]+?\+\s*(['"])((?:\\.|(?!\3)[^\\])*)\3\s*\)/i
  );
  if (hexMd5Match && isRealRouterToken(hexMd5Match[2]) && isRealRouterToken(hexMd5Match[4])) {
    chapId = hexMd5Match[2];
    chapChallenge = hexMd5Match[4];
  }

  // 2) Hidden input fields or JS variable assignments
  if (!chapId || !chapChallenge) {
    const idInput =
      body.match(/name\s*=\s*["']?chap[-_]id["']?[^>]*value\s*=\s*["']([^"']+)["']/i)?.[1] ??
      body.match(/value\s*=\s*["']([^"']+)["'][^>]*name\s*=\s*["']?chap[-_]id["']?/i)?.[1] ??
      body.match(/(?:chap[-_]?id|chapId)\s*[:=]\s*["']((?:\\.|[^"'\\])+)["']/i)?.[1];

    const challengeInput =
      body.match(/name\s*=\s*["']?chap[-_]challenge["']?[^>]*value\s*=\s*["']([^"']+)["']/i)?.[1] ??
      body.match(/value\s*=\s*["']([^"']+)["'][^>]*name\s*=\s*["']?chap[-_]challenge["']?/i)?.[1] ??
      body.match(/(?:chap[-_]?challenge|chapChallenge)\s*[:=]\s*["']((?:\\.|[^"'\\])+)["']/i)?.[1];

    if (isRealRouterToken(idInput) && isRealRouterToken(challengeInput)) {
      chapId = idInput;
      chapChallenge = challengeInput;
    }
  }

  if (!isRealRouterToken(chapId) || !isRealRouterToken(chapChallenge)) {
    return null;
  }

  // Optional form action URL (link-login-only)
  const formActionMatch = body.match(
    /<form[^>]*name\s*=\s*["']?(?:sendin|login)["']?[^>]*action\s*=\s*["']([^"']+)["']/i
  ) ?? body.match(
    /<form[^>]*action\s*=\s*["']([^"']*\/login[^"']*)["']/i
  );
  const rawAction = formActionMatch?.[1]?.trim();
  const loginActionUrl =
    rawAction && isRealRouterToken(rawAction) && /^https?:\/\//i.test(rawAction)
      ? rawAction
      : undefined;

  return {
    chapId,
    chapChallenge,
    ...(loginActionUrl ? { loginActionUrl } : {}),
  };
}

/**
 * Formats NITRO's MikroTik `domain` field preserving speed profile and optional
 * Google Updates Blocker toggle (`<speed>|*yes**` or `<speed>|*no**`).
 */
export function buildMikrotikDomainParam(
  speedValue: string,
  blockGoogleUpdates?: boolean
): string {
  const cleanSpeed = (speedValue || '').trim();
  if (blockGoogleUpdates === undefined) {
    return cleanSpeed;
  }
  if (cleanSpeed.includes('|*')) {
    return cleanSpeed;
  }
  const blockerFlag = blockGoogleUpdates
    ? GOOGLE_UPDATES_STOPPED_VALUE
    : GOOGLE_UPDATES_ACTIVE_VALUE;
  if (!cleanSpeed) {
    return blockGoogleUpdates ? `|${blockerFlag}` : '';
  }
  return `${cleanSpeed}|${blockerFlag}`;
}
