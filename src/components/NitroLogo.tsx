import { useEffect, useId, useState } from 'react';

export const NITRO_LOGO_IMAGE_SRC =
  './assets/aistudio/file_00000000eda88208a53da0b849b17b5b_5365780e.png';

let cachedTransparentLogoUrl: string | null = null;
let transparentLogoPromise: Promise<string> | null = null;

function buildTransparentLogoDataUrl(): Promise<string> {
  if (cachedTransparentLogoUrl) {
    return Promise.resolve(cachedTransparentLogoUrl);
  }
  if (transparentLogoPromise) {
    return transparentLogoPromise;
  }

  transparentLogoPromise = new Promise((resolve, reject) => {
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
          reject(new Error('Invalid logo dimensions'));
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
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;

          if (maxC <= 18) {
            data[i + 3] = 0;
            continue;
          }

          // Smooth ramp from subtle glow (18..105) to opaque core (>=105)
          const norm = Math.min(1, (maxC - 18) / 88);
          const alphaNorm = Math.pow(norm, 0.78);
          const alpha = Math.round(alphaNorm * 255);

          // Un-premultiply against black background so neon colors remain crisp without dark fringes
          const inv = 1 / Math.max(0.22, maxC / 255);
          const boost = maxC < 160 ? 0.65 + 0.35 * inv : 1;
          let pr = Math.min(255, Math.round(r * boost));
          let pg = Math.min(255, Math.round(g * boost));
          let pb = Math.min(255, Math.round(b * boost));

          // Remap cyan / turquoise / aqua inner strokes & NITRO wordmark into Luminous Purple (#8B5CF6 / #C084FC / #D8B4FE)
          const pMax = Math.max(pr, pg, pb);
          const pMin = Math.min(pr, pg, pb);
          if (pMax > 24 && pb > pr + 8 && pg >= pr) {
            const cyanDelta = Math.min(pg, pb) - pr;
            const cyanWeight = Math.min(1, Math.max(0, cyanDelta / Math.max(32, pMax * 0.48)));
            const skyWeight =
              Math.min(1, Math.max(0, (pb - pr) / Math.max(44, pMax * 0.62))) *
              (pg > pr + 6 ? 0.92 : 0.45);
            const t = Math.max(cyanWeight, skyWeight);
            if (t > 0.04) {
              const lum = pMax / 255;
              const whiteness = pMin / pMax;
              const sat = 1 - whiteness;
              const targetR = Math.min(255, Math.round((176 * sat + 255 * whiteness) * lum));
              const targetG = Math.min(255, Math.round((112 * sat + 255 * whiteness) * lum));
              const targetB = Math.min(255, Math.round((252 * sat + 255 * whiteness) * lum));
              pr = Math.round(pr + (targetR - pr) * t);
              pg = Math.round(pg + (targetG - pg) * t);
              pb = Math.round(pb + (targetB - pb) * t);
            }
          }

          data[i] = pr;
          data[i + 1] = pg;
          data[i + 2] = pb;
          data[i + 3] = alpha;
        }

        ctx.putImageData(imageData, 0, 0);
        const url = canvas.toDataURL('image/png');
        cachedTransparentLogoUrl = url;
        resolve(url);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Failed to load logo image'));
    img.src = NITRO_LOGO_IMAGE_SRC;
  });

  return transparentLogoPromise;
}

interface NitroLogoProps {
  siteName: string;
  logoDataUrl: string | null;
  variant?: 'hero' | 'header' | 'footer';
}

interface NitroCyberSvgProps {
  idPrefix?: string;
  className?: string;
  ariaLabel?: string;
}

interface NitroVideoLogoProps {
  idPrefix?: string;
  className?: string;
  fallbackClassName?: string;
  ariaLabel?: string;
}

const CLIP_MASK_PATH =
  'M615 499l-108 0l-5 4l-12 52l0 13l111-1l15-63zM466 439l-25-15l-29-8l-33-1l-32 6l-36 18l-25 24l-16 28l-9 30l-5 0l-4-8l-19-15l-14-5l-27-3l0-5l2-2l12-1l44 1l13-4l6-20l7-37l-131-1l-15 2l-4 8l-24 112l28 15l26-8l15 2l8 7l0 10l-6 7l-13 0l-22-6l-17-9l-5 0l-15 6l-23 57l0 5l32 13l28 6l27 0l17-3l24-10l26-17l14-15l10-20l5 0l5 18l15 23l17 13l16 7l20 4l29 0l22-4l21-8l18-11l11-14l20-105l-90 0l-9 8l-10 44l-5 0l-2-7l0-20l3-15l9-19l9-10l10-5l22 0l8 2l26 13l8-3zM858 637l6 8l182 0l4-11l11-57l-12-8l-85-2l0-9l4-7l78 0l2-2l13-70l-18-4l-59 0l-2-2l2-14l3-3l90 0l3-3l0-7l5-16l4 1l-3 22l10 3l41 1l1 9l-35 169l14 10l82-1l39-187l55-1l2-2l12-55l1-16l-206-1l-3 3l-3 10l-4-1l1-10l-2-2l-181 1l-51 242zM1096 396l-3 21l-2 4l-4-1l4-24zM676 383l-54 257l1 5l80 0l20-96l6 0l38 95l64 1l3-5l50-240l2-17l-82-1l-5 11l-13 69l-3 5l-5-3l-26-69l-7-13zM843 129l-7 18l-39 190l89 0l4-9l12-63l4-8l13 0l2 2l3 12l27 66l111 0l-5-18l-23-56l1-6l20-3l4-4l25-117l-2-7l-81 0l-11 7l-4 6l-3 19l-7 23l-56-1l10-51l-3-3l-75 0zM640 127l-85 0l-39 178l-5 32l84 1l5-2l42-196l0-10zM9 143l23 8l24-1l0 3l-10 8l-29 18l16 15l18 10l19 6l1 5l-9 10l-15 27l-11 37l-1 30l6 29l22 0l17-14l12-6l12 0l12 5l13 10l23 13l23 7l23 1l22-2l15-4l20-9l15-11l65 0l12-2l14-62l6 2l24 57l5 5l87 0l9-2l43-206l4-10l167 1l-22 112l-22 98l0 6l2 1l85-1l44-209l4-8l435 0l4 2l-1 15l-27 123l-3 4l-36 0l-2-2l13-70l14-59l-1-6l-83-1l-17 12l-25 116l-1 22l2 12l6 19l7 11l18 14l15 5l162 1l19-1l2-2l44-206l0-24l-5-22l-12-20l-8-8l-15-8l-24-7l-817 0l-3 4l-22 104l-5 14l-4-1l-45-105l-13-15l-51-1l-12-11l-25-14l-19-5l-30-2l-38 10l-36 18l-2 6l10 23l-1 7l-30-8l-23-2l-26 4l-30 13l-17 12l-17 19l-10 19zM91 280l12 1l16-4l9 0l20 16l3 4l-1 4l-7-1l-17-8l-36-6zM116 237l1-4l17-15l5 1l2 4l19 5l49 2l20 9l19 15l3 8l-11 4l-26 0l-59-26l-17-3zM150 173l1-4l59 0l23 6l-1 5l-27 2l-25 8l-6-1l2-6l-4-5l-10-4zM102 175l11-11l9 1l10 5l16 1l-1 4l-24 4l-18 1zM120 104l23-1l34 9l0 3l-39 20l-4-1l1-15l-2-3l-13-6zM204 65l22-11l13-3l5 1l0 4l-17 18l1 5l11 8l30 13l8 8l0 7l-30-8l-40 0l3-10l0-14z';

const VECTOR_LAYERS: Array<{ fill: string; d: string }> = [
  {
    fill: '#8d723c',
    d: CLIP_MASK_PATH,
  },
  {
    fill: '#5b3a0b',
    d: 'M867 599l-5 13l-2 23l5-1l2-4zM877 577l-5 0l-5 15l9 0zM339 553l-8 2l-1 9l10 0zM254 547l-6 2l-1 24l-8 25l-18 26l10-5l13-13l12-21l4-13l-2-21zM447 535l-5 1l-2 10l2 5l5-2zM888 505l-4 2l-12 59l2 4l7-4l2-6l4-40l3-1l1-10zM359 487l-7 2l-10 9l-10 18l-4 15l0 15l3 3l7-1l6-37zM894 483l-4-1l-2 15l6-1l3-9zM177 484l-2 11l2 2l15-2l-2-13zM254 472l-3 4l1 5l7-1l2-3zM1139 459l1 5l11 2l5-4l-1-6l-13 0zM456 454l-6 2l-20 39l9-8zM898 453l-5 12l4 1l3-1zM269 336l-11 0l-22 15l-20 8l0 3l25-6l22-12zM95 325l-27 3l-19 13l-4 7l18 0l19-15l13-5zM1087 300l-4 5l-8-2l8 15l9-4l1-5zM1031 252l0 4l19-1l0-3zM906 252l-2 3l2 2l11 0l4 3l12 32l3 1l8 27l3-1l3-12l-20-53zM357 250l-4 0l-11 55l2 7l-6 10l-2 13l3 2l8-2l15-72zM154 223l0 3l38 2l0-3zM174 180l-13-5l-14 15l-38 28l-15 15l-20 31l-7 27l18-3l6-9l14 1l14-3l-2-4l-30 4l-6-2l6-11l41-42l35-25l12-13zM120 162l14 7l71-1l21 3l-2-3l-26-6zM70 142l-1-3l-55 3l0 3l13 5l36-2zM795 118l2 2l442 1l12-6l0-3l-453-1zM708 111l-174 0l-2 2l-44 207l-1 17l3 0l3-5l44-209l3-3l166 0zM130 115l-13-4l-9 27l-13 18l-23 19l0 4l21 2l20-18l18-30l3-14zM67 107l1 4l23 0l33-9l19 0l27 7l8-2l-1-3l-54-12l-26 2zM237 82l5 6l20 6l-8-6zM269 43l-18-5l-27 1l-20 6l-12 6l-2 5l14 8l31-13l32-4z',
  },
  {
    fill: '#734e12',
    d: 'M1183 626l-13-9l-6 0l-33 19l1 3l59-1zM694 635l-23-23l-35 23l0 4l58-1zM87 627l39 13l44 1l3-1l-1-4l-8-6l0-3l8 0l1-4l11-8l-9-3l-3 3l-23 5l-11-2l-10 3l-7-6l-17-3l-17 11zM878 638l161 1l1-3l-17-20l-108-8l-24 17l-5 8zM906 621l3-4l6 3l3-4l10 11l1 5l-11-6l-7 1zM295 597l3 32l24 11l13 2l38-2l17-4l27-15l-20-17l-30 14l-44-1zM877 588l-2 4l-9 1l1 36l-6 5l-2-6l-1 10l4 5l4 0zM801 578l-3 1l-24 56l1 4l43-1l2-13l-3-2l-3 3l-2-3l4-2l-4-17l-7-9zM373 578l-8-2l-5 5l1 3l9-1zM882 564l-11 6l-4 19l5-11l4-1l3 5zM447 549l-4 2l-4-3l-12 71l8-8zM357 558l27-1l17-10l0-4l-28-3l-16 14zM337 571l6-8l-2-3l-2 4l-8 0l-1-6l8-5l2 2l-2-10l-1 3l-8-1l-1-7l0 25l4 6zM499 559l1 3l92-2l-14-21l-56 0zM112 542l17 9l23-7l13 0l20 8l13-13l-25-13l-19 0l-22 3l-20 9zM252 519l-10 7l6 25l3-4l7 4l1-22l-3-8zM943 510l2 9l16 25l68-1l2-13l-7-12zM453 507l-8 9l1 2l4-2l2 4l-8 3l-2 18l2-6l5 5l5-25zM189 497l29 8l11-4l0-4l-17-5l-21-2l1 4zM981 477l1 3l70-2l0-2zM1155 465l-17-3l-22 109l-2 26l10-7l0-10l11-18zM150 457l4 6l18 13l27 0l13-7l15 1l14 6l0-3l-19-17zM712 456l10 57l60 49l13 7l-54-79l-15-17l-4-10l-6-7zM324 469l0 5l23 10l21-8l24-1l31 10l-4-28l-20-6l-27-1l-31 8zM457 445l-17 29l10-17l6 1l4-8l-3-1zM1115 446l1 3l22-1l-5-7l-7-2zM1269 422l-25 5l-1 4l-8-3l-20 2l-2 4l19 13l5 0l28-18zM274 422l-11 1l-12 51l1 2l3-4l4 8l6-5l10-46zM1150 422l11 23l12 2l15-8l2-9l-6-2l-8 2l-7-6zM1044 421l-85 5l-3 4l21 18l10 1l57-25zM804 392l-4 2l-11 63l-3 2l-3 15l1 6l4-3l2-21l4-7zM1103 387l-4 1l-2 8l5 10l-9 12l-7 31l4 5l9-1l7-23l0-20l6-15zM915 383l-5 0l-13 60l-1 12l1-2l2 2l1 9l-7 1l-4 23l3-6l4 9l-3 5l-6-1l-2 11l2-1l3 5l0 8l-4 2l-2 14l2 12l31-153zM530 322l3 8l29-1l-19-14l-5 0zM686 319l1 3l18 4l-10-12zM152 310l0 3l13 12l18 4l-2-4zM47 328l2 4l27-13l18 0l25 10l29 19l30 9l32-2l28-13l-1-4l-22 0l-36 9l-26-8l-41-26l-25-6l-26 3l-1 5l-6-1l-4 3zM877 328l-15-19l-12-7l-10 6l-4 7l-14 6l-2 6l-5 0l6 3l45 0l7-4zM970 328l1 3l77-1l-2-5l-36-24l-8 2zM1135 292l-5 1l-24 18l-1 4l18 12l12 1zM326 329l-33-41l-62 13l-1 4l24 25zM176 287l21 38l8 5l20-26l-1-3zM940 280l10 28l-5 15l5 12l9 2l2-3zM400 326l1 4l76 0l-36-51l-6 2zM95 266l0 2l31 1l6-2l14 15l9-6l7 0l-11-8l-11-2l-6-7l-21-1zM82 225l-5 1l-6 9l1 4l8 2l8-10zM1026 211l-3 34l27-1l-20-34zM876 210l24 36l34 0l43-27l-1-3l-50 1zM157 213l0 3l47 4l25 11l22 17l9-5l22-21l-3-4l-73-13l-15 1l-16 6zM98 202l-11 11l1 4l7 3l13-10zM131 190l-16 4l-6 5l3 6l18-9zM22 183l8 2l3 8l7-2l34 14l10 1l7-5l-5-4l-25-7l-15-10zM113 160l6 3l33-2l-31 0l-5-3l1-2zM130 152l0 3l69 1l40 13l14-1l-9-25l-7-3l-45-4zM642 135l-3 0l-39 190l3-2zM844 132l-3 1l-4 10l-37 177l3 8l-5 1l0 8l4 0zM997 130l-10 7l-7 41l6 1l3-3l2-11l-4-7l7-6zM1105 129l-12 9l-24 112l-1 32l4 17l7 13l-4-8l10 0l1-3l7 9l-2 4l-8 3l-3-3l10 12l21 10l16 1l0-3l-17-7l-14-13l-14-32l0-29l26-120zM19 136l46-4l15 3l2-3l-1-3l-18-6l-26-5l-18 14zM1253 111l-7 1l4 3l-17 6l5 6l-8 36l5-3l1-7l8-5l3-9l-3-5l10-4zM1267 92l-5 6l1 9l11-7zM82 85l1 7l22-5l21-1l46 12l8-1l3-4l-6-4l-54-11l-32 2zM808 101l0 3l169 0l4-2l2 2l270 1l0-3l-50-28l-263-1zM944 87l16-1l23 13l-2 2l-29-1l-2-7l-5-2zM758 76l-1-3l-229 1l-2 20l3 11l152-1l3-2l35 2zM239 73l34 21l9-7l0-5l4 0l5-5l-2-4l-5 1l-3 9l-9-3l-2-9zM191 52l-2 6l6 16l-1 16l-8 11l-15 3l7 2l-5 4l15 3l13-3l8-14l-2-18l-9-8l3-7l-7-4zM180 40l1 4l12-1l-2-7l-6 0zM221 30l0 3l21-2l22 3l9 4l5-3l0-3l-6-4l-26-5l-20 3z',
  },
  {
    fill: '#815b16',
    d: 'M1193 637l-3-2l-1 4l-59-2l0 3l5 4l10 1l8-4l36 1zM1159 620l10-3l14 9l-11-13zM870 645l116-1l8-4l5 2l42-3l0-3l-3-2l0 5l-99 0l-20-23l-5 4l-1-4l-5-2l6-5l-14 10l10 8l7-1l12 6l2 6l-48 1l-5-2l8-3l3-7l-13 9zM242 588l-3 7l-5 2l0-6l-37 7l-27 17l8-2l3 3l-12 12l-7-1l9 9l1 4l-3 1l-42-1l-39-13l0-5l-8 5l1 3l13 6l30 9l11-2l5 4l14 1l27-3l37-17l16-21zM1135 562l-11 17l1 9l-11 8l-2-4l-6 28l1 8l-2-2l-1 9l10 8l5-3zM329 567l6 10l16 7l10 0l4-8l-14-4l-8-10l-7 9zM387 555l-11 3l-21-2l-4 3l0 4l27 1zM258 551l2 17l-2 10l3 1l10 31l15 18l17 11l29 8l11-1l2-3l5 5l18-1l28-7l25-13l1-3l-5-4l-28 16l-32 6l-21 0l-34-10l-6-9l-1-25l2-1l-4-8l-1 3l-3-4l4-3l-8-30l-8 2l-2-2l2-5l-6-3l-5 1l-5 6zM108 544l8 2l11 9l10-6l-7 2l-19-12zM169 546l3 6l26 15l8-1l-7-27l-2-1l-13 14zM1041 543l-17-25l7 13l-5 13l-64 0l-10-14l10 15l77 0zM722 513l2 27l3 2l-2-3l3-3l4 4l-4 7l38 95l3 3l15 0l3-5l9-1l-20 0l-2-3l26-58l5 18l5 5l6 17l-5 8l5 2l2-4l2 2l-3 12l-18 2l26-1l1-3l-23-56l-16-23l5 9l-5-1zM362 512l77-1l6-4l4 2l-2 3l6-4l2 2l-1-4l-87 0zM220 506l8 4l14 18l13-8l-4-7l-22-16l0 3zM301 501l17 30l3 0l4-5l4 2l4-14l15-26l13-1l13-6l17 0l9 3l6-5l-13-4l-21 0l-24 9l-23-10l-2-4l-10 10zM199 476l35-1l5 3l-1 2l4 0l1-6l-6-5l3 7l-12-6l-17-1zM444 467l-10 11l-1 7l-7 11l5-1l-2-2zM421 456l-4 1l3 3l3 24l-2 2l-13-5l13 6l4-1l1-8l7-6l-2-10zM1169 425l4 5l10-2l7 3l-2 7l-6 5l22-10l0-3zM1289 449l-14-28l-6 1l-5 7l-28 18l-19-10l18 13zM1171 447l-10-3l-10-17l0-5l3-1l-9 2l-19 14l0 3l6 1l6 6l-21 2l-2-2l2-3l-5 3l1 3l9 0l7 5l11 3l16-1l1 3l-1-5l-15-2l0-3l25 0zM1055 420l-11 1l-7 6l-46 20l-13 2l94 0zM1096 400l-3 18l5-3l4-11zM1100 383l-1 5l6 0l8 8l2-11zM1050 331l-2-4l-1 3l-44 1l32 0l5 5zM956 325l4 8l-1 4l19 0l14-6l-20 0l-1-4l-6 3zM885 333l-14-14l2 7l-8 4l-43 0l-2-2l3-8l-15 12l-5-1l0 5l18 0l0-5l57 0l3 5l4 0zM395 335l9 2l15-6l33-1l-50 0l-2-3l13-17l-15 17zM65 308l-12 3l-4 10l4-6l8 0l0-4zM715 300l-4 0l-18 14l12 11l-6 1l-4-4l-7 0l-1-4l-6 5l3 2l-1 4l-10-1l1 3l67-1zM594 334l-32-34l-6 1l-16 14l22 13l-28 2l-4-5l2-5l-18 14l1 3l12 0l3-6l55 0l6 6zM327 328l-3 2l-69 0l-25-27l1-3l-6 2l-5 8l5-1l-10 26l-5 5l26-2l2 3l-14 9l-15 5l-30 2l-15-3l-21-9l-23-16l-25-10l-20 0l-24 9l-3 4l-1-9l-6 23l4 2l1-4l22-16l24-4l24 9l42 25l20 5l31 0l1-3l26-9l22-15l71 1zM380 300l2 10l5 1l2-7l-4-5zM116 292l1 3l47 29l-6-7l0-3l5 2l-14-11l-6 2l-4-3l3-4zM1085 291l11 24l10 10l21 12l2-3l-21-9l-12-12l1-4l18 15l16 6l150 1l5-4l-43-32l-69 2l-78-15l-6 3l3 10l-2 4zM1135 293l-2 36l-15-5l-13-10l26-21zM82 273l1 4l21-3l3-5l21 1l15 10l34 35l25 16l4-2l-3 1l-10-12l-16-29l3-2l-22-14l1 2l-12 7l-16-16l-4 3l-32-2l12-7l-22 11l0-4zM898 244l7 13l2-5l17-1l-4-2l2-2l10-1zM990 214l0 3l10 4l-1 6l3 4l16 8l5 7l9-1l-10-2l4-31l4-1l2 7l18 25l-6 3l7 0l1-3l-23-36l-4-1l-5 7l-15-3zM160 175l-31 15l3 3l-10 8l-6 1l0-3l-5-1l4-4l-20 6l-15-4l10 4l-7 6l-24-6l-18-9l-8 1l0-5l-6-6l-7 1l18 15l28 12l13 1l13-8l1 3l8-1l6 6l-11 10l-10-6l-7 11l9 5l-9 11l-9-5l-5 8l0 5l6 4l8-2l0 3l-6 4l1 8l7-15l17-22l35-30l11-6l7-7l1-6zM114 162l79-1l34 8l3 4l11-3l16 10l3-2l-9-18l2 4l-2 4l-11 1l-40-13l-48 0l-22-2l0-2l-9 3l-1-2l-4 4l3 3zM93 146l-11-5l-32 36l1 2l7 0l17-12zM339 134l12 87l5 3l8-7l21-10l1-5l-23-35l-12-6l1-10zM12 142l2 2l3-3l21-2l-6-2l11-3l-21 2l-4-2zM1255 127l-2 4l-9 2l3 5l-2 8l-9 6l-3 10l-4 0l-20 99l14 2l3-3l-4-9l1-3l5 0l3-6l7-43l4-8zM796 113l3-2l135-1l-136 0zM532 113l3-2l172 0l3 2l-2-3l-174 0zM158 95l4 1l-3 5l17 2l0-4l7-4l-8 3zM299 83l-5 43l2 2l29-1l8-4l-31-41zM81 84l0 9l10-2l2 5l28-5l-3-1l1-3l6 0l18 6l-9 1l16 3l-7-3l5-3l-21-5l-23 1l-20 5l-2-6l4-5zM1203 75l56 32l7-2l-5-1l5-12l8 7l-4 4l30-18l-1-3l-30-9zM765 74l28 31l390-1l-180 0l-5-2l-14 2l-1-8l-3 2l-9-5l0-3l-15-5l-12 1l5 13l24 1l5 2l-2 2l-167-3l131-28l-21 3zM495 90l34 15l-3-12l0-16l3-3l103-1l-106 0l-31 13zM292 74l-3 0l2 2l-6 6l-4-3l6-5l-1-2l-20-2l4 2l2 9l10 5l-8 8l-15-11l-20-9l1-2l-8 2l-2 4l6 5l5-1l10 4l-7-3l0-4l14 5l2 5l-3 1l7 7l9 3zM198 64l0 7l9 7l-4-14zM284 43l-4-3l4-3l-7-6l1 3l-4 4l-12-3zM259 33l-16-2l-18 2l-3-3l4-3l23-4l-30 1l-31 10l-4 3l7 0l1 6l-10 1l-2-3l2-3l-6 6l0 4l7 2l7-3l0 7l26-13l20-4l16 1z',
  },
  {
    fill: '#916819',
    d: 'M1197 640l-3-2l-6 4l-37-2l-12 5l56-1zM1133 635l-12 7l-3-2l-2 4l19 0l-5-6zM831 641l-7-10l0 8l-38 1l-2 5l44 0zM702 641l-4-2l0-10l-11-7l1-4l-5 0l-10-9l-5 4l3-1l25 26l-2 2l-60-2l2-3l-7 4l-3-7l-3 6l1 6l3 1l73-1zM1057 590l-7-2l-27 27l18 23l-2 2l-39 0l-2 2l-5-2l-7 4l59-1l1-3l-3-1l7-36l5-3zM124 566l3 7l12 3l6 8l19-1l-4-2l1-5l-14 0zM248 554l-4 14l-7 5l4 10l-6 4l-2-4l-6 0l-20-10l-1-7l-5 2l-22-12l2 18l26 1l-14 27l11-6l26-5l4 1l0 6l3 0l7-15zM602 564l-8-4l-10-16l9 16l-2 2l-91 0l-1-2l-8 4l2 3l105 0zM172 551l-3-6l-23 0l-20 10l6 2l14-7zM105 540l2 6l14 6l-4-6l-5 0l-2-5l10-7zM357 526l-3 0l-6 29l1 8l9-10l-3-2zM435 523l-29 22l-12 59l18 11l9 11l6-6l0-12l9-41l-1-3l-3 4l-2-2l3-18l4-5zM724 521l-1 14l-6 10l2 7l3-1l3-11zM599 521l-10 7l1 4l7 0zM611 517l-9 13l0 7l5 5zM328 529l-5-3l-5 4l-18-30l-15 53l-18-10l-4 2l-2 6l-3-6l0 6l4 3l8-7l7 4l-1 6l10-1l1-3l29-16l11 1zM1056 499l-5-5l-26 24l16 24l-3 3l-75 0l-22-35l-21 76l-2 18l23-13l4-8l12-10l5 4l62-1l5-4l-64-2l-3-3l2-14l3-3l78-1l-3-6l10-39l4 0zM1139 453l19 4l6-7l-24 0zM711 448l-3 0l-35 157l17-23l2-10l25-48l6-5l-13-65l4-2zM1106 455l23-1l-17-6l2-2zM463 440l-4-1l-4 5l-34 13l8 4l4 8l-1 4l-7 5l0 7l-3 2l-14-7l-5 1l0 4l23 10l29-49zM252 435l-31 21l12 9l9 12l-1 3l-6-5l-62 2l-25-21l-7 22l-2 19l31-19l6 6l3-2l14 2l2-2l51 0l-2-8zM958 426l-3 0l-3 6l-9 67l8-6l29-44l-25-20zM243 422l0 3l19 2l0-5zM1291 431l-6-1l-10-9l13 24l-1 5l-51 0l-17-11l-7-8l-3 2l-16 83l41-65l5 5l45-1l8-3l-2-1zM850 416l-4 0l-7 8l-38 149l-4-1l9 15l-3-14l47-44l18-91l-2-11zM1076 407l-8 1l-13 11l17 29l-4 2l-1 5l9-1l-6-15l6-4l4-21zM1300 395l-6 5l1 10l-5 7l0 6l3 1l3-4zM527 332l0 5l64-1l-5-5zM663 334l2 3l82-1l0-3l-6-4l-2 2l-64 0l-2-2zM1059 333l-9-5l-7 8l-7-5l-44 0l-10 2l-4 4l80 0zM485 330l-2 4l-10-12l6 10l-61-1l-10 2l-4 4l82 0zM173 311l3 8l11 2l9 7l0 4l9-1l1-3l-3 3zM39 305l-2 19l5 21l6-25l5-9zM755 300l-5 3l-3 11l1 10l4-2zM301 297l23 27l-10-15zM1082 279l5 17l6 3l-2-10l2-8zM105 270l1 3l13 0l16 6l15 12l9 12l9 3l-31-32l-12-5zM1295 335l-21-70l-33 30l44 32l-5 4l-148-1l-16-6l-12-8l-4-7l-4 0l0 5l11 11l15 6l7 6l164 0zM165 248l13 9l17 6l-4-5zM1230 245l-3 3l-5-1l4 12l-4 4l-14-3l1 5l14-1l4-5zM79 250l-7 3l-7-5l0-3l-11 26l-1 13l15 1l5-26l6-4zM920 248l1 3l7 1l10 11l-1 10l23 56l9 0l40-29l-74-53l4-4zM896 242l3 5l-15 74l-4 6l-5-4l5 9l-60-1l0 6l65 0l2-2l14-70l4-7zM1003 231l27 22l2-2l24 1l-6-3l3-2l-2-3l-1 2l-26 0l-5-7zM354 230l-1 17l5 5l5 16l9 7l-2 6l10 21l4-3l5 7l-4 6l-2-1l10 24l8 1l-5-2l2-6l42-50l-82-49zM985 215l0 3l15 11l1-8l-11-7zM142 218l0 4l4 2l41-2l12 4l-1 2l18 3l24 14l21 22l28-3l-3-9l9-6l-2-8l-4-1l-8 4l-4-4l6-21l-3 0l3 2l-20 19l-12 8l-20-16l-20-9l-58-9l7-2l-4-1l1-5zM1031 211l-5-6l-17 4l3 4l7 0l7-7zM232 174l10 2l8 6l10-1l-3-8l1 7l-16-10l-7 0l1 2zM62 152l-14 10l12-4zM352 150l-3 9l6 6l7 1zM148 133l-14 9l8 0zM339 131l-4 1l-45 78l-2 9l65 7l18-11l-8 2l-9 7l-3-4zM97 130l-17-1l2 3l-5 4l-20-3l-25 3l0 2l16 2l24-3l3 3l-14 8l2 2l17-12l0 5l5-2l8 6l-14 16l-21 16l4 0l7-7l4 2l-1 2l11-8l23-28l-8-4zM16 128l-5 7l2 9l6-12zM116 115l-4 4l-8-2l-7 4l0 4l10 3l3 5zM790 103l7 9l2-2l455 1l3 6l1-6l5-4l-7-2l-462 0zM720 103l-4 2l-190-1l6 8l3-2l172 0l3 4l1-4zM188 98l-4-5l-10 8l8 2zM115 90l27 4l15 6l6-1l-2-4l-17-2l-10-5l-16-1zM94 93l-13-1l2-10l-25 11l-11 10l8 4l8-2l4 6l2-5zM242 81l13 8l7-2l-14-8zM291 73l1 3l-21 24l3 3l5-1l6 6l7 17l4 3l-2-7l7-40zM241 63l-6 3l-5 10l10-4zM175 48l14 8l4-7l-6-2l-8 3l-3-5zM248 34l4 4l19 5l-2 4l-13 3l-3 6l37-11l-1-5l-5-4l5 6l-5 2l-18-9z',
  },
  {
    fill: '#ab7e24',
    d: 'M1056 598l-6 4l-7 38l4-1zM101 586l-4 4l-13 35l21-13zM1133 580l-13 62l10-6l-1-9l9-41zM881 574l-13 67l8-4l-1-6l11-55zM972 577l-9 0l-8-4l-10 9l-3 8l18-12zM1040 571l-14 2l-5 4l15 0zM106 567l18 13l17 5l9-1l-6-1l-4-7l-12-3l-7-8zM245 563l-35 10l26 14l5-3l1-6l-4-4l6-5zM642 559l-17 73l3 7l6-3l-1-7l10-44zM399 548l-23 17l2 9l-6 10l5 4l19 1l-5 9l4 5l10-50l-1-3l-2 3zM395 561l5 11l-3 7l-4 1l-6-12zM291 530l-4 4l-17 3l-1 4l-10 0l1 10l6-8l20 13l5-4l-5-1zM500 527l-3 3l-6 34l4 0l7-8l-2-1zM723 519l-6 4l-25 48l-2 10l-5 4l-11 20l-2-2l-3 9l5-2l16 16l7 3l2 12l5-2l-2-8l4-3l16-77l-2 1l-3-6l6-10zM442 517l-8 6l3 19l-6 13l0 14l6-9l7-35zM360 517l-5 6l1 30l4-1l2-8l11-4zM614 505l-4 1l-13 15l2 4l-4 8l-6-4l-10 8l19 27l5-2l4-20l-5-6l1-7l9-11l1-7l-3-3zM1053 504l-3 2l-8 39l4 3l9-38zM1058 486l-9 7l3 5l5 0zM173 478l-6 1l-25 17l-5 0l-6 33l4 0l3-5l38-27l0-15zM249 455l-5 18l2 9l4-1l-2-1l4-9l-5-2zM1236 450l-7 6l-35 60l-2-3l-22 100l7 5l17 22l4 0l40-185zM941 506l39-25l17-1l-17-2l3-19l4-4l80 0l1-5l-89 0l-28 42l-7 7l-2-7zM425 423l13 7l8-1zM216 422l0 3l27 0l0-3zM1301 398l-8 25l-3-3l5-9l-1-10l-6 7l2 2l-2 4l-5-2l-7 8l5 8l11 5l0 9zM1085 394l-3 0l-17 17l10-4l4 5l0 13zM880 392l-5 1l0 8l-5-4l-23 19l11 5l9 9l0 13l-17 85l-30 30l-20 15l28 68l5-3l50-240zM177 320l11 11l10 1l-1-4l-17-11zM160 303l9 10l6 2l-10-12zM523 300l-4 2l-2 16l5-1zM38 294l0 14l6-2l8 5l-4-15zM49 288l2 6l6 0l7-5l2 4l3-1l-5-9l-10 1l-2-3zM498 271l-5 11l-10 7l2 11l-2 4l-8 5l-2 9l-3-1l12 17l5-7zM533 253l-4 1l-4 35l3-1zM52 251l-3 1l-4 10l-1 11zM1054 239l-3 4l2 3l-5 3l9 2l1-12zM614 237l-3 1l-19 84l-4 5l5 6l3 0l3-6l18-87zM356 224l-6 1l-4 25l-13-8l-17 14l4 4l3-3l4 1l11 16l-7-1l2-2l-2-5l-30-4l-7-17l0 4l-9 8l4 6l-2 2l13 0l-8 22l40 47l4-1l17-82l1-20l3-2l11 5l-12-6zM935 246l2 4l71 50l-21-70l-9-11l2-4l-3 1l1 3zM288 215l-2 4l-5 0l3 2l-7 18l3 5l11-4l3 3l-8-23zM876 209l-3 2l-21 89l27 27l3 0l17-81l-23-33zM776 190l-5 8l-22 106l-8 9l0 5l4 4l-1 6l-5-2l5 7l4 0l3-9l-4-3l4-18l3-3l2 2l18-85zM191 190l-11 2l-2 4l-6 0l-1 4l17-5zM900 191l-5-2l-15 2l-5 14l21-9zM781 167l-3 0l-3 18l5-3zM1151 166l-5 9l-14 72l29 20l4-3l1-8l-10-6l-4-8l5-7l2-14l-4-17l1-34zM1300 162l-3 1l-19 94l-7 10l5 0l17 65l4 0l3-27l7-18l0-9l-4-8l2-33l-3-8l1-55zM893 157l-6 2l-4 8l11-5zM1174 146l-8 5l0 4l6 0zM141 142l-8 0l-7 4l-1 6l7 0l-1-2zM414 139l1 10l12 27l3-1l0-7zM81 138l-17 10l-5 10l-13 4l-22 14l0 4l54-33zM290 130l-47 11l17 37l-1 3l-43 2l-7 3l54 0l28-53zM85 129l11 2l5 9l6-1l2-10l-13-6zM169 122l-21 11l-5 8l26-14zM276 103l16 20l-7-16l-5-5zM194 87l-11 5l2 6l6-2z',
  },
  {
    fill: '#8d723c',
    d: 'M1056 599l-9 39l-5 6l-93 1l96 0l3-4zM962 567l2 3l65 3l9-4l-73 0zM108 567l13-2l18 9l13 3l4-2l-16-4l-20-10zM1216 559l-19 82l-3 3l-47 1l50 0l2-2zM1293 452l-10 3l-44 0l-3 3l1 2l3-4l53-1zM403 416l1 3l17 2l-2-3zM511 333l2 5l85 0l2-3l-3 2l-82 0l-2-8zM751 325l-7 12l-78 0l-4-2l0 3l82 0l5-3zM151 295l29 28l-1 2l3 0zM38 294l-2 1l0 29l3 12zM159 244l3 4l6 0l27 14l-2 2l7 0l-31-18zM70 209l3 4l-12 17l13-16zM51 158l-34 22l9 8l-6-7zM417 140l7 21l6 7z',
  },
  {
    fill: '#ba8b25',
    d: 'M378 588l16 16l0-5l-3-2l5-3l0-6zM101 574l-3 0l-20 51l1 3l7-5l12-34l5-1zM208 571l-2 3l-14 1l10 3l-3 7l-10 1l6 14l15-27zM1036 577l21 0l0-3l-10-5l-9 0zM395 560l-8 7l5 13l6-1l2-6zM327 538l-10-2l-28 17l-3 5l19 2l11 6l4-2l-1-18l4-9l2 6zM1142 534l-10 46l7 4l-1-15l7-30zM501 509l-4 18l3 1l0 28l3 0l19-19l-15-25zM945 505l-4-1l0 4l-8 10l2 4l-2 9l-8 2l3-2l0-5l-36 42l-4 1l10-55l-5-4l-12 66l5 1l-1 11l2-7l7 2l5-3l10 4l1 5l-13-3l11 15l2 8l-14 11l-8-2l-1-3l-4 0l-1 3l1-28l-6 38l4-4l2 7l35-24l0-13l20-79l6-5zM505 501l0 4l110 1l-1-6zM283 475l-4 1l-9 17l-8 26l15 12l-17 7l-1-2l1 6l9 0l1-4l4 1l4-5l10 0l3-4l12-35l-3 1zM440 431l16 8l-2-5l2-2l-8-4zM131 428l-4 2l-23 113l10-12l1 4l15-5l15-70l4-4l10-1l-13-1zM259 425l1 3l-11 7l2-1l1 6l-5 23l1 9l5-4l9-41zM154 422l0 3l44 0l0-3zM1081 411l-5 29l2-4l4 2l4-20l-1-5zM676 390l-3 4l0 11l-3 4l-28 135l2 4l-4 6l4 23l-11 59l38-26l38-163l-6-8l-5-16l-5-4l1-4l-4-8l-4-1l-9 5l-1-6l9-5l0-3zM1307 388l-11 10l5-2l-11 51l4 7zM1051 316l1 8l-3 4l12 6l-6-17zM515 315l-1 8l4 5l4-1l-2-1l2-9zM223 310l-19 22l-15 0l5 3l11-1l4 6l3-1zM67 294l-4-5l-9 6l7 2zM674 277l-9 49l7 1l-5 4l-4-1l-1 5l12-8l-3-1l1-13l4-6zM817 272l-9 44l6-2l-3-14l7-6l0-8l-3-2zM526 268l-7 36l3-4l3 3l3-13l-4-3zM260 266l-5-4l-24 7l1 3l7 1zM680 258l-2 0l-3 16l8-9zM609 248l-2 5l-23 19l-12 14l-5-1l0-3l-4 3l-4 14l27 27l5 0zM1166 263l-1-3l-3 6l-7-2l-23-19l-4 3l-36 3l-3 5l-2 24l5 1l3-5l4 2l-5 4l44 9l-1-2zM1127 252l4 2l1 8l-2 11l3 4l-3 7l-1-8l-5-2l1-9l-9-4zM110 242l-19 16l1 9l6-3l-4-2zM350 225l-3 6l-43 31l-10 3l6 1l7-4l24 5l0 8l8-1l-12-17l-7 2l-4-2l7-8l10-5l13 7zM388 204l-19 13l12 0l3-6l6-1zM92 203l-8 3l-19 23l-4-2l-8 13l-10 24l-7 31l11 0l-5-7l10-32l-6 9l3-13l4 2l18-30l7-5l2-6l5 4zM171 196l-13 8l5 2l-2 3l13-9l-4-2zM696 189l-4 5l-12 59l5-2l5-10l2-26l3-5l-2-10l5-2zM218 187l-10-4l-21 7l4 4zM517 184l-1-3l-1 2l-1-3l-3 1l-13 57l-59 37l-12-15l-7 3l-14-10l7-2l4-6l-21 2l-8-3l-10-12l-19-3l-3-3l6-5l-5 2l-2 5l81 46l33 43l5 1l0-6l10-8l0-15l10-7zM143 181l-2-4l-43 5l0 3l3 2l37-4l3 2zM748 151l-3 1l-31 144l-4 5l4-2l10 11l9 3l1 7l9 9l2-8l-4-7l8-9l10-47l-3-1zM703 151l-2 0l-4 23l5-2l-1-6l3-1zM78 143l-27 21l9-5l3 3l12-11zM1192 128l-7 1l-1 6l-11 11l2 2l-3 6l-6-2l-19 18l-1 5l6-9l4 8l-2 2l1 38l4 8l-3 15l-5 8l16 11zM1081 128l-45 40l-8 34l-4 4l6 3l19 31l8 0l2 6l24-113zM927 128l-5 7l-19 12l-2 5l-10 5l3 2l-1 3l-7 5l-4-1l-6 36l5-11l13-2l6 4l7-3l5-8l6-1l10-46zM875 128l0 3l20 0l-4-3zM844 144l6-3l5-9l18-1l0-3l-29 2zM615 128l-59 0l-2 2l-26 131l1-6l3-2l3 3l25-120l3-3l46 0l7-2zM641 127l-9 1l2 6l-4 8l-20 103l7-7zM1339 126l-32 1l-9 31l5 18l-1 54l3 9l-2 32l4 8l-2 15l-5 9l0 21l38-177zM710 127l-4 0l-4 22l5-4zM796 111l-9 11l-2 8l3 6l-2 2l-2-3l-6 30l4 8l-3 10l-3 2l-2-2l-2 15l2-5l2 4l0 13l17-85l3-4zM168 121l1 5l21-8l28-6l30 2l44 15l-15 33l14-32l10-2l-5 0l-7-11l-9-6l3 5l-3 3l-14-6l-29-5l-52 4l-2 4zM118 109l-14 1l-1-2l-17 5l-15-1l8 5l19-2l8 2zM40 95l-4 0l-8 8l-13 22l5 1zM493 87l-5 9l-8 39l42-27l5 1l1 13l-5 2l-10 51l5 4l14-68l-5-6l-33-15zM174 86l11 7l9-6l0-2l-6 3zM764 73l-4 2l-9 56l38-25l5 3zM372 46l43 101l-2-5l2-3l4 4l-37-85zM157 43l5-1l4 4l-4 9l6 19l9-1l-3-21l8-1l-20-10z',
  },
  {
    fill: '#c79b38',
    d: 'M882 624l-4 0l-2 10l7-3zM909 583l-13-4l-3 4l-7-2l-6 38l5 0l1-4l3 7l8-2l14-10l-11-22l8 0l5 4l-1 5l5 1l1-6l-6-3zM182 575l10 18l-3-6l12-3l3-7zM324 537l-3 0l-4 29l-11-6l-15-4l-4 2l4-1l25 10l12-1zM236 536l-18 23l0 5l4 3l-13 5l-2-2l1 3l39-13l-1-3l-3 5l-12-2l-2-4l1-6l6-7zM262 521l-3 6l3 13l16-10l-5-5zM1168 449l-9 5l-17 78l1 17l-4 3l2 6l-3 8l1 17l-9 41l1 8l7 0l33-20l20-96l-15 20l-4 1l5-13l-6-2l12-1l-15-14l5-12l-2-8l-10-2l-1-3l5-10l3-1l2 6l4 0l-6-18l-5-6zM909 437l-15 70l4 11l-10 52l4-1l26-33l15-4l2-6l-2-7l9-12l-5-2zM837 431l-10 10l-38 64l10 60l-1 7l3-1zM1090 396l-5 1l-2 16l3 1zM676 383l-2 8l6 1l5 7l-9 5l0 8l12-6l6 9l-11-23l-6-6l2-2zM808 314l-2 11l7 3l3-3l-4 0l2-11zM1129 251l-13 9l8 6l-1 10l6 2l-1 6l4 2l2-3zM1017 243l5 6l30 76l1-12l-21-55zM116 243l-8 1l-11 12l-3 9zM690 241l-10 13l3 10l-8 14l-1 19l3 8zM83 213l-5 1l0 4l-12 13l9-9l5 1l4-5zM357 224l-1 3l4 3l18 3l9 11l10 4l13-2l2 5l-5 0l-2 3l10 8l8 1l3-3l3 2l-10-15l-5 0l2-3l-11-16l-9-3l-1-3l5-1l-10-14l-7 4l-3 6l-10-1zM1098 198l-3 10l0-10l-3 10l3 6l-2 4l-2-6l-8 39l2 29l4-3l0-20l3-6l-2-4l10-44zM63 182l20 5l18 0l-3-5l-4 2l-23-5zM851 139l-7 3l-29 138l3 13l-7 6l4 13zM1108 128l0 5l3-2l2 2l73 0l0-5l-75 2zM988 183l2 2l5-3l9-44l4-5l64 0l3 2l4-7l-79 0zM852 136l3-3l64 1l0 2l5-2l1-6l-36 1l6 1l-9 2l-13-4l-1 3l-19 2zM632 128l-17 0l1 2l-7 3l21 2l-43 35l-23 115l9 1l12-14l22-18l23-111l4-8zM336 126l-36 3l-12-2l3 6l-29 54l67-54l2-5l4 1l-1 4l1-3l4 0zM526 107l-45 28l-2-5l-39 141l-5 1l6 3l57-36l11-50l4-8l1 2l3-2l-4-10l10-46l6-3l1-9zM790 106l-38 25l-3-2l-4 23l2-1l3 13l6 94l3 0l28-135l8-9l0-4zM718 105l-7 5l-4 12l4 9l-9 20l1 14l-9 26l4 1l-1 6l-5 2l3 6l-3 8l2 9zM1304 85l1 46l3-4l30-1l-8-2l1-4l-3 5l-19 0l-1-3l11-12l8-4l6-14zM168 74l1 4l7 0l-3 7l5 3l12 0l4-3l1-8l-5 1l0-5z',
  },
  {
    fill: '#a99364',
    d: 'M375 587l4 21l-3 6l15-8l2-5zM182 575l-6 0l-12 9l-20 2l8 0l1 6l14 0l-1 8l-17 19l22-5l22-12l1-6zM295 594l29-28l-7 1l-25-10l-5 1zM221 555l-10 15l-4-1l1 3l13-3l1-3l-4-3zM233 536l-6 10l8-10l1 6l-6 7l-1 8l2 4l14 0l2-4l-2-20l-2-2l-3 5l-3-5zM1167 450l-4 4l10 19l-3 3l-1-5l-5 1l-4 11l1 3l7-1l3 3l1 9l-4 9l5 9l8 4l-2 3l-5-3l-4 4l7 2l-5 13l4-1l14-16l2-11l-2 3l-24-59zM338 428l-27 13l-29 31l2 6l16 18l23-26l-2-3l3-6l4 4l-3 3l21-13l-4 0l-20-13l17-11zM1115 389l-12 64l46-33l-28-29l-4 1zM922 384l-4 3l-9 54l5 5l24 61l3 0l13-81l-26-30zM810 384l-4 6l-18 89l-4 8l5 3l0 21l2-10l36-59l9-8l5-14l-28-29zM170 328l9 9l-2 9l14-1l18-6l-4-5l-12 1l-6-4zM89 288l-14 2l-14 7l-12-3l2 15l2 2l8-3l-5-1l4-7l27-6zM262 268l26 16l-1 4l6-3l6-18zM199 266l20 8l2-2l10 2l-2-3l3-3l-14 0l-13-4zM125 239l-15 2l6 3l-17 13l-3 6l15-5l15-1l-9 0l-6-6l11-6zM1236 223l-6 25l8-3zM78 221l-10 7l-16 27l-8 24l0 13l5-2l9-33l21-33zM984 219l19 68l7 14l-2-6l11-41l4-2l-1-4l-32-27zM57 166l-8-1l-20 12l1 3l20 0zM1008 133l-4 4l-9 44l-4 4l-4-2l4 3l14-3l28-14l2 3l1-3l-28-32zM855 133l-4 3l-39 185l2 6l39-29l19-85l5-4l-3-5l10-43l-23-19zM563 133l-3 2l-39 192l31-22l9-10l25-121l6-9l-5 3zM1112 128l-5 9l-15 73l2 25l19-93l4-9l-3 0zM335 125l1 2l-6 1l-2 5l-65 53l20 33l5 1l-2-3l51-90zM1258 117l-16 78l2-4l1 6l-3 4l-2-2l-2 10l3 5l-1 8l4-6l19-90l-1-8zM53 121l16 3l-3-3l2-2l12-2l-12-2l1-4l-5-1l-5 1l5 0l2 3l-7 6zM1337 90l-8 1l3 4l-5 10l-8 4l-11 12l0 4l32 2zM1312 85l-11-2l-7 8l-35 19l-2 5l6-1l3-5l35 16l4 5l0-45zM760 76l-13 7l-30 24l-44 220l40-29zM76 72l-33 18l-4 5l1 3l-17 21l-4 12l19-14l4 1l-1-7l10-13l32-17l-6-1zM280 49l-3 2l4 1l-3 9l7-5l4 9l-5 7l9 2l-1-11l-3-1l-4-12zM463 43l-3 2l-19 80l-2 26l-4 7l1 20l-5 25l8 65l-3 5l4-1l52-185l-5-3z',
  },
  {
    fill: '#dbae47',
    d: 'M506 501l107-1l3 3l0-4zM333 428l-23 12l-21 20l-17 27l-5 17l9-22l12-18l19-19zM1102 383l15 2l173-3zM912 383l171 1l3-2zM804 383l5 2l72-1l4 4l0-6zM71 73l-22 11l-12 11zM461 43l-3 3l-9 49z',
  },
  {
    fill: '#f2c653',
    d: 'M167 591l-5 0l2 3l-13 22l15-15zM142 585l1 7l10 0l0-6zM373 584l-19 1l0 7l12-2l6 2l-21 26l27-5l-2-25zM229 543l-6 6l-5-1l-4 7l-7 1l-4-5l5 20l3 0zM240 526l1 4l-6 2l-2 6l4-2l1 3l5 0zM360 514l6 12l-2-5l2-2l69 2l-1 2l9-7l0-3zM755 510l41 59l3-1l-11-62l-3 3l-20 3zM167 504l-29 20l0 4l19-3l18 1l-5-4zM778 469l8 22l1 13l3-22l-3 7l-3-3l-3-10l3-5zM1212 430l-6 0l-1 3l-39 18l23 62l4-3l16-78zM131 426l6 12l0-6l91 2l-2 6l4 8l-4 4l19-15l-9 5l1-3l-4-5l13-2l1 4l10-7l0-4zM366 419l-6-1l-29 11l7 1l-16 13l19 12l9-1l-2-2l15-23zM160 323l2 6l6 5l-2 9l13 1l0-8l-3-4zM109 290l-19-2l-4 6l-27 6l-7 10l35-4l-5-3l3-8l18 0l6-2zM289 284l-23-15l-7-1l-11 4l4 2l-24 26l59-12zM189 262l2 7l8 3l32 2l-6-2l-8 2l-11-7zM1020 251l-12 48l39 27l4 0l-16-44zM111 253l5 4l23 3l-3-3l0-10l14-4l19 8l-14-7l2-2l-18 0l-4-4l-10 0l0 3l-12 7zM1245 207l-4 13l1-13l-2 0l-4 14l-1 13l3-3l0 13l-8 4l-2 10l-6 7l-15-2l1 3l24-1l7-21zM283 215l-19-28l-57 2l-30 10l-17 12l44-7l75 14zM67 191l34 7l29-9l4-4l-53 2l-12-3zM1107 173l-16 77l38-3l3-5l-4-1zM1039 165l-4 3l-3-2l-2 5l-26 12l-13 3l30 16l1 4l3-1l10-36zM854 134l7 8l-4-8l58 0l1 4l3-2l-1-3zM562 134l2 4l0-4l64 2l-1 2l2-5zM441 129l-11 38l1 7l-4 3l-2-3l6 26l5-21l-1-20l4-5zM201 116l-33 11l-35 22l66-14l-2-11zM101 116l-32 2l-2 6l19 4l15-9zM70 82l-9 3l-2 5l10-3zM153 82l10 4l-1-3l3-2l4 3l-2 2l5-2l-5-11zM71 73l5 0l1 8l30-4l13 1l3-1l-3-5l3-3l7 0l1-4l-32-1zM289 62l-2-5l-7 2l-1-9l-28 9l-5 6l8 5l16-2l16 4zM1273 41l2 4l16 3l21 12l-8 24l34 7l-7-19l-14-16l-15-8zM460 43l18 25l-8-13l-1-11l20 2l8-3l-31-2zM227 11l-39 10l-30 15l1 3l12 7l4-1l2-5l-2-1l34-13l20-4l-4-2z',
  },
  {
    fill: '#d1c19d',
    d: 'M372 590l-7 1l6 1l-23 26l10-6zM957 581l7 3l89 1l4-4l-1-3l-96 0zM100 570l3 10l3-1l28 12l13 23l-2 5l6-2l13-26l-20 1l-2-7l-17-4zM339 581l-11-13l-5-1l-26 27l32-7l3-10zM364 520l9 19l35 3l27-20l0-3zM233 518l2 4l-3 11l-33 5l6 17l10 0l4-7l5 1l12-17l5-1zM505 507l4 7l2-2l76-1l17 2l4-4l-1-3zM166 505l4 18l4 3l2-4l35-18l11 3l-31-9l-17 0zM944 506l4 4l74 6l-44-25l-1-4l72 0l1 4l7-7l-1-3l-76 0zM233 433l4 10l11-8l-1-3zM135 435l13 20l49 0l2-3l-4-2l1-4l7 5l1 4l16 0l9-5l1-4l-4-8l2-5l-3-1l-4 3l-30-3l-55 0zM348 454l26-5l-9-21l3-3l37 0l8-4l-47-2zM922 385l5 9l1-4l153 0l3 2l5-5l0-3zM811 389l6 6l-2-3l2-2l59 3l7-7l-1-2l-62 0l-9 2zM681 385l2 8l19-3l38 2l-26 44l-7 6l50 70l30-4l0-14l-6-15l0-8l-3-1l-1-9l-31-77zM1308 387l-1-3l-15-2l-3 2l-170 1l4 7l8-2l169 4zM153 319l0 5l-8 10l14 7l8 0l1-8l-9-11zM127 300l-15-7l-28 2l-2 9l15 4l11-10l6 3zM136 258l5 4l-2-4l7-9l18 7l11 0l12 11l0 3l-13 15l40 13l16 1l22-24l-1-3l-21 3l-30-3l-8-3l-3-7l-38-19l1-2l-1 2l-3-3l-10-1zM288 224l14 38l46-32l0-4l-59-6zM982 215l24-5l-2-3l2-3l-6 2l-9-5zM994 190l12 6l1 6l11 0l2 2l-3 3l6-2l-1-3zM51 180l0 3l16 8l3-3l-1-4l-7-3zM856 134l0 3l26 24l35-24l-1-3zM628 134l-20 1l6 11l-26 18l-10-8l8 11l4 0l38-30zM1181 133l-64 0l-2 2l-8 42l22 66l3-1l16-75l-30-31l2-2l60 0l3 2zM339 128l50 79l12-5l29-4l-3-21l-16-35l12 29l0 11l5 8l-3 3zM1265 122l-26 121l-7 21l-4 3l-22-3l-3 2l-37-2l-8 8l64-1l46-8l4 2l-4 4l6-5l12-54l-3 1zM198 119l1 16l46 5l-6-17l2-9l-32 1zM40 114l3 4l1-3l7-2l2 3l-3 4l11-3l0-3l-8-3l0-4l-8-2zM119 75l4 3l30 5l9-10l-10 2l-21-10l-4 5l-5-1zM179 53l-4 3l3 16l9 1l3-5l-1-10l-4-5zM1060 64l-1-6l-13-5l-41-5l-12 7l-16 3l-35 15l81 0l-1-3l29-1zM466 42l4 14l19 30l6 0l30-13l44 0l1-3l76-23l18 0l2 3l-5 23l5 0l4-5l20-3l35-12l12 0l20-7l0-2l-10 2l-18-1l-5 8l-9 1l-10-10l-121-1l-2-2zM296 77l6 4l65-38l4 4l-2-6l-55 1l-14 33zM226 10l0 12l21 0l22 4l-6-13z',
  },
  {
    fill: '#f8e56a',
    d: 'M794 123l3-2l434-1l-435 0zM537 123l3-2l166 1l1 2l-2-4l-166 0zM1275 42l26 6l15 8l15 17l6 12l-6-14l-14-16l-27-12zM226 10l-32 8l-28 14l28-13z',
  },
  {
    fill: '#fcf68f',
    d: 'M920 604l1 4l81 5l-43-25l-1-4l6-1l-4-3zM103 581l3-1l25 12l-24 17l-3-3l2 6l42 6l-13-27l-28-12zM297 594l4 4l-1-3l13-4l18-1l-9 12l-6 0l-6 5l11 9l30 1l20-26l-16 1l-3-7l-21-8l0 7l-3 3zM603 514l-1-3l-93 2l0 3l14 22l55 0l18-18l-6-4l8-4zM235 521l-9-11l-13-7l-40 22l9 5l0-4l4 0l21-18l5 1l12 10l-23 18l-11-3l15 4l29-6zM365 427l9 22l47 6l-10-3l3-1l0-7l-7-14l2-2l23 7l13 7l1 4l9-3l-1-4l-8-5l-31-12zM1137 391l78 3l-64 27l53 9l12-1l-2-1l4-3l-1-11l5-7l2-12l5-5zM926 391l2 4l1-4l56 0l57 22l8 5l-2 2l9-2l26-25l-1-3zM815 391l23 28l6-1l30-24l0-3zM739 390l-55 2l9 21l11-3l1-3l6 2l14-14l7-1l2 3l-24 14l-11 11l-4-5l7 15l16-10l1 2l-11 17l-5-7l3 7l4 1l28-45zM711 393l-11 10l-9 2l-3-4l5-7zM98 304l1 5l7-9l16 5l27 20l0 3l-7 4l5 1l7-10l-3-6l-27-18l-9 2l-8-3zM1272 266l-1-3l-49 8l6 4l11 19zM437 252l-11 5l8 12l4 1zM149 250l35 17l2 3l-11 15l12-14l-1-6l-12-10l-9 1zM878 209l47 7l41-1l-2-6l-43-17l-2-2l2-2l68 0l2 5l-8 21l9-13l7 5l4-1l3 4l13-3l0-4l-11-1l-1-5l-19-13l-65 0l-5-3l-9 9l-30 16zM563 135l22 29l8-2l21-15l0-5l-6-8zM250 115l-12 2l7 23l3-1l-4-3l3-18zM1268 110l-4 1l0 11l19 90l3 0l18-84zM140 67l6 6l-2 6l5 1l1-6l4 2l6-2zM666 48l-2-2l-23 2l-72 22l0 3l92 0zM582 41l1 2l121 1l4 2l1 6l2-1l6 6l-48 11l-3 5l98-1l-3-18l3-7l222-1l10 4l-55 22l6 0l62-24l3 3l4-2l19 5l10-1l4 2l-1 6l3 1l4-6l5 6l-10 7l-28 0l-7 2l8 2l128-2l53 2l1-3l73-24l-6-5zM725 51l5-6l18 2l-13 6l-8 1zM365 41l-2 5l-7 4l7-1l-24 74l-3 2l88 68l4 0l-5-12l0-12l-51-120l-4-8zM305 32l-4 2l11 14l-15 28l-4-6l1 5l4 2l17-35zM243 11l19 2l4 5l1 8l15-2l8 2l0-3l-15-8l-16-4z',
  },
  {
    fill: '#fcf5dc',
    d: 'M331 589l-19 2l-13 4l0 3l13 8l11-4l0-3l8-6zM957 584l1 4l31 16l11 9l13 2l12-1l26-27l-1-3zM103 581l2 27l3 1l22-15l-2-5l-21-9zM601 512l-12 3l5 6l-8 0l-1 7l-7 7l5-1l5-9l14-10zM224 517l-9-7l-9-2l-26 20l22 9l20-15zM978 489l46 28l4-1l23-28zM407 429l7 16l-3 8l12 2l23-9l0-4l-32-14zM719 422l-16 9l3 9l4 1zM733 394l-9 1l-14 14l-6-2l-1 3l-9 2l3 9l4 1l10-11l22-12zM1124 394l25 26l5 0l60-25l2-4l-91 0zM927 392l26 34l97-7l-7-6l-57-22zM711 391l-19 3l-4 3l1 7l13-1zM1214 429l62-9l21-23l1-6l-69-1l-5 4l-2 12l-5 7l1 11zM100 305l1 4l16 6l26 17l6-3l-2-7l-34-22l-6-1zM1139 288l1 3l38 6l62-4l-15-22l-65 0zM145 250l-6 10l34 24l3 0l9-11l0-6l-28-15zM392 205l-1 4l33 46l6 3l6-3l-6-55l-7-2zM919 189l9 7l35 13l3 6l16 0l10-25l-2-2zM919 180l3 3l53 0l2-2l-55 1zM1119 135l26 31l5 0l32-29l-1-3zM1009 135l24 31l5 0l28-25l-2-7zM244 135l1 4l33-7l4-5l-24-10l-11 0zM1311 59l-26-11l-14-1l-67 23l0 3l63-1l31 10l7-1zM362 47l-59 32l0 5l32 41l4-1l25-75zM997 47l-234 0l-2 8l3 17l173 1l60-23zM227 10l31 1l16 4l15 8l0 3l-21-1l22 16l4 33l5 2l13-27l-11-16l3-1l12 8l-9-10l-34-17l-23-4z',
  },
  {
    fill: '#ffffff',
    d: 'M436 610l-7 10l-14 11l-37 15l20-5l23-12l13-13zM1062 577l-13 61l-4 7l-181 1l183 0zM341 558l4 8l11 8l16 1l3-4l-1-7l-25 0l-3-7zM106 547l24 12l26-8l-26 7zM727 544l-4 2l-18 93l-4 6l-78 1l81 0l19-94l5-3zM1062 479l-3-1l2 7l-12 60l-4 6l-78 0l-4 16l2 2l53-1l-53-1l1-12l3-3l78 0l3-5zM454 463l-17 28l-8 6l-36-15l-26 1l-13 12l17-12l21 0l38 15l7-5zM887 385l-54 257l-3 3l-62 1l64 0l2-2zM1310 384l-15 70l-58 4l-37 184l-3 3l-83 0l86 0l39-187l57-3zM748 384l31 84l5 2l0-3l-5-3zM1094 384l-3-2l1 10l-12 58l-4 6l-90 0l-5 17l3 2l1-15l3-3l90 0l3-3l2-16l6-8l-3-1l1-3l4-1l-3-11l3-15l6-4l-4-1zM89 281l1 7l7-1l-6-1l1-5l12 1l24-4l23 20l-4 3l-11-4l38 23l-29-32l-14-11zM1042 257l-9 1l29 78l-2 2l-98 1l101-1l-2-11l-26-64l1-5zM918 257l-12 0l-3 3l-14 76l16-76zM126 238l35 5l38 19l15 3l-58-25zM140 222l20 7l40 1l15 3l28 17l8 10l-1 4l3-1l-1-5l-11-12l-24-14l-12-3l-44-1zM147 210l-20 13l-15 15l0 3l9-3l-4-1l1-3l17-15l6 0zM161 200l36-15l-17 5l-5-1l2-6zM211 171l22 5l-1 4l-19 2l31-1l-4-5l-23-6zM98 181l24-2l-18 0l-1-3l11-11l18 6l16 1l-1 3l-14 3l22-4l-4-1l1-3l55-1l-75 0l-19-6l-15 14zM1195 129l-28 125l1 11l37-1l-37-2zM929 130l-10 50l2 2l54-1l-54-1zM1001 127l81 0l2 2l-25 120l-10 7l7-1l5-8l24-119l-2-2zM797 121l-4 6l-43 208l-3 3l-83 1l86-1zM136 119l-8 21l2 3l19-13l-14 4zM107 106l0 3l9-1l18 8l-13-6l0-5l22-1l34 9l-2 4l-19 9l27-11l-1-3l-37-9zM215 108l31 0l32 10l4-1l-9-15l-28-13l24 12l8 8l0 6l-29-8zM239 61l-8 7l-4 10l14 10l-13-13zM381 53l45 107l6 5l1-4l-1-2l-1 3l-3-1zM251 50l-22 3l-26 12l6 17l0 17l-4 10l8-1l-5-1l3-24l-6-17l29-13l10 0l0 4l7-4zM1303 47l22 17l12 20l5 24l0 19l-46 211l3-2l44-206l0-25l-5-22l-12-20l-8-8zM273 14l23 9l22 18l10-1l-9 0l-28-21z',
  },
];

// Keep final bright gold highlight (#fcf5dc) matching user SVG while fixing the white inner highlights properly
const RAW_LOGO_PATHS: Array<{ fill: string; d: string }> = [
  ...VECTOR_LAYERS.slice(0, -1),
  {
    fill: '#fcf5dc',
    d: VECTOR_LAYERS[VECTOR_LAYERS.length - 1].d,
  },
];

export const NITRO_CYBER_SVG_MARKUP = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1351 657" width="1351" height="657" preserveAspectRatio="xMidYMid meet" class="nitro-cyber-svg"><defs><clipPath id="c"><path d="${CLIP_MASK_PATH}" fill-rule="evenodd"/></clipPath></defs><g clip-path="url(#c)">${RAW_LOGO_PATHS.map(
  (layer) => `<path d="${layer.d}" fill="${layer.fill}" fill-rule="evenodd"/>`
).join('')}</g></svg>`;

export function NitroCyberSvg({
  idPrefix = 'nitro-',
  className = 'w-full h-auto block',
  ariaLabel = 'NiTRO 5G-NET',
}: NitroCyberSvgProps) {
  const clipId = `${idPrefix}c`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1351 657"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={ariaLabel}
      className={className}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={CLIP_MASK_PATH} fillRule="evenodd" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {RAW_LOGO_PATHS.map((layer, idx) => (
          <path key={idx} d={layer.d} fill={layer.fill} fillRule="evenodd" />
        ))}
      </g>
    </svg>
  );
}

export function NitroVideoLogo({
  idPrefix = 'nitro-image-',
  className = 'w-full h-full object-contain',
  fallbackClassName = 'w-full h-auto block',
  ariaLabel = 'NiTRO 5G-NET',
}: NitroVideoLogoProps) {
  const [processedSrc, setProcessedSrc] = useState<string | null>(
    () => cachedTransparentLogoUrl
  );
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!cachedTransparentLogoUrl) {
      buildTransparentLogoDataUrl()
        .then((url) => {
          if (active) setProcessedSrc(url);
        })
        .catch(() => {
          // Keep direct image src fallback if canvas processing fails
        });
    }
    return () => {
      active = false;
    };
  }, []);

  if (imageFailed) {
    return (
      <NitroCyberSvg
        idPrefix={idPrefix}
        ariaLabel={ariaLabel}
        className={fallbackClassName}
      />
    );
  }

  return (
    <img
      src={processedSrc ?? NITRO_LOGO_IMAGE_SRC}
      alt={ariaLabel}
      draggable={false}
      onError={() => setImageFailed(true)}
      className={`block bg-transparent pointer-events-none select-none drop-shadow-[0_2px_12px_rgba(168,85,247,0.38)] ${
        processedSrc ? '' : 'dark:mix-blend-screen'
      } ${className}`}
    />
  );
}

export function NitroLogo({
  siteName,
  logoDataUrl,
  variant = 'hero',
}: NitroLogoProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const uniquePrefix = `nitro-${reactId}-`;
  const isHeader = variant === 'header';
  const isFooter = variant === 'footer';

  if (logoDataUrl) {
    return (
      <div
        className={
          isFooter
            ? 'relative w-[150px] min-[380px]:w-[164px] sm:w-[220px] h-[58px] sm:h-[64px] shrink-0 flex items-center justify-center bg-transparent'
            : isHeader
            ? 'relative w-[124px] min-[380px]:w-[144px] sm:w-[168px] h-11 sm:h-12 shrink-0 flex items-center justify-center bg-transparent'
            : 'relative w-full max-w-[290px] sm:max-w-[350px] aspect-video mx-auto flex items-center justify-center bg-transparent'
        }
      >
        <img
          src={logoDataUrl}
          alt={siteName || 'NiTRO 5G-NET'}
          referrerPolicy="no-referrer"
          className={
            isFooter
              ? 'h-[58px] sm:h-[64px] w-auto object-contain bg-transparent'
              : isHeader
              ? 'h-11 sm:h-12 w-auto object-contain bg-transparent'
              : 'w-44 h-28 object-contain bg-transparent'
          }
        />
      </div>
    );
  }

  return (
    <div
      className={
        isFooter
          ? 'relative w-[150px] min-[380px]:w-[164px] sm:w-[224px] h-[58px] sm:h-[64px] shrink-0 bg-transparent flex items-center justify-center'
          : isHeader
          ? 'relative w-[126px] min-[380px]:w-[148px] sm:w-[174px] h-11 sm:h-12 shrink-0 bg-transparent flex items-center justify-center'
          : 'relative w-full max-w-[300px] sm:max-w-[360px] aspect-video mx-auto bg-transparent flex items-center justify-center'
      }
    >
      <NitroVideoLogo
        idPrefix={uniquePrefix}
        ariaLabel={siteName || 'NiTRO 5G-NET'}
        className="w-full h-full object-contain"
        fallbackClassName={
          isFooter || isHeader
            ? 'w-full h-auto block px-0.5'
            : 'w-full h-auto block px-2'
        }
      />
    </div>
  );
}

