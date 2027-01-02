import { useEffect, useState } from 'react';

const recoloredLogoCache = new Map<string, string>();
const recoloredLogoPromises = new Map<string, Promise<string>>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255),
  ];
}

/**
 * Pure pixel remapper: converts cyan / turquoise / aqua / sky hues (140°..266°)
 * seamlessly into Luminous Purple / Lavender (#8B5CF6 / #C084FC / #D8B4FE)
 * while leaving magenta, rose, violet, and neutral pixels untouched.
 */
export function remapCyanPixelToPurple(
  r: number,
  g: number,
  b: number
): [number, number, number] {
  const [h, s, l] = rgbToHsl(r, g, b);
  if (s < 0.08 || l < 0.04) return [r, g, b];
  if (h < 140 || h > 266) return [r, g, b];

  // Smoothly compress [140°..266°] into Luminous Purple [268°..284°] (#A855F7 / #C084FC / #D8B4FE)
  const ratio = (h - 140) / (266 - 140);
  const targetHue = 268 + ratio * 16;
  const targetSat = Math.min(0.95, Math.max(0.80, s * 0.94));
  // Preserve bright specular highlights as crisp #C084FC / #D8B4FE
  const targetLight = l > 0.38 ? Math.min(0.84, l * 1.34) : Math.min(0.72, l * 1.12);
  return hslToRgb(targetHue, targetSat, targetLight);
}

export function buildPurpleRecoloredLogoUrl(src: string): Promise<string> {
  const cached = recoloredLogoCache.get(src);
  if (cached) return Promise.resolve(cached);

  const pending = recoloredLogoPromises.get(src);
  if (pending) return pending;

  const promise = new Promise<string>((resolve, reject) => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') {
      reject(new Error('No DOM environment'));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          reject(new Error('Invalid image dimensions'));
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          reject(new Error('No 2D context'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a <= 4) continue;
          const [nr, ng, nb] = remapCyanPixelToPurple(
            data[i],
            data[i + 1],
            data[i + 2]
          );
          data[i] = nr;
          data[i + 1] = ng;
          data[i + 2] = nb;
        }

        ctx.putImageData(imageData, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        recoloredLogoCache.set(src, dataUrl);
        resolve(dataUrl);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error(`Failed to load logo: ${src}`));
    img.src = src;
  });

  recoloredLogoPromises.set(src, promise);
  return promise;
}

export function usePurpleRecoloredLogoSrc(src: string): string {
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    () => recoloredLogoCache.get(src) ?? src
  );

  useEffect(() => {
    const cached = recoloredLogoCache.get(src);
    if (cached) {
      setResolvedSrc(cached);
      return;
    }
    let active = true;
    buildPurpleRecoloredLogoUrl(src)
      .then((url) => {
        if (active) setResolvedSrc(url);
      })
      .catch(() => {
        // Keep original src fallback
      });
    return () => {
      active = false;
    };
  }, [src]);

  return resolvedSrc;
}
