import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  ImageUp,
  QrCode,
  X,
} from 'lucide-react';
import { AndroidBridge } from '../../utils/androidBridge';
import { parseVoucherFromQrPayload } from '../../utils/hotspotLogic';

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

interface QRScannerModalProps {
  open: boolean;
  onClose: () => void;
  onVoucherDetected: (voucherCode: string) => void;
}

function decodeQrWithJsQr(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number
): string | null {
  if (srcWidth <= 0 || srcHeight <= 0) return null;
  const maxDim = 720;
  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  ctx.drawImage(source, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return decoded?.data ?? null;
}

export function QRScannerModal({
  open,
  onClose,
  onVoucherDetected,
}: QRScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'fallback'>('starting');
  const [cameraMessage, setCameraMessage] = useState('جاري تشغيل كاميرا المسح الضوئي...');
  const [manualPayload, setManualPayload] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let timeoutId = 0;
    let detector: BarcodeDetectorLike | null = null;

    setErrorText(null);
    setManualPayload('');
    setCameraState('starting');
    setCameraMessage('جاري تشغيل الكاميرا الخلفية...');

    const BarcodeDetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;

    if (BarcodeDetectorCtor) {
      try {
        detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
      } catch {
        detector = null;
      }
    }

    async function startCamera() {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setCameraState('fallback');
          setCameraMessage('الكاميرا المباشرة غير متاحة هنا، يمكنك رفع صورة QR أو إدخال الكرت يدوياً.');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        setCameraState('active');
        setCameraMessage('وجّه الكاميرا نحو رمز QR الموجود على الكرت');

        const scanFrame = async () => {
          if (cancelled || !videoRef.current) return;
          const video = videoRef.current;
          if (video.readyState >= 2) {
            let detectedRaw: string | null = null;

            if (detector) {
              try {
                const results = await detector.detect(video);
                detectedRaw = results[0]?.rawValue ?? null;
              } catch {
                detectedRaw = null;
              }
            }

            if (!detectedRaw && video.videoWidth > 0 && video.videoHeight > 0) {
              try {
                if (!canvasRef.current) {
                  canvasRef.current = document.createElement('canvas');
                }
                const ctx = canvasRef.current.getContext('2d', {
                  willReadFrequently: true,
                });
                if (ctx) {
                  detectedRaw = decodeQrWithJsQr(
                    canvasRef.current,
                    ctx,
                    video,
                    video.videoWidth,
                    video.videoHeight
                  );
                }
              } catch {
                detectedRaw = null;
              }
            }

            if (detectedRaw) {
              const parsed = parseVoucherFromQrPayload(detectedRaw);
              if (parsed) {
                AndroidBridge.haptic('success');
                onVoucherDetected(parsed);
                onClose();
                return;
              }
            }
          }

          rafId = window.requestAnimationFrame(() => {
            timeoutId = window.setTimeout(() => {
              void scanFrame();
            }, 240);
          });
        };

        void scanFrame();
      } catch {
        if (!cancelled) {
          setCameraState('fallback');
          setCameraMessage('تعذر الوصول إلى الكاميرا (تأكد من منح الإذن)، استخدم المسح عبر صورة أو الإدخال اليدوي.');
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timeoutId) window.clearTimeout(timeoutId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [open, onClose, onVoucherDetected]);

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorText(null);

    const BarcodeDetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;

    let rawCode: string | null = null;

    if (BarcodeDetectorCtor && typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        try {
          const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
          const codes = await detector.detect(bitmap);
          rawCode = codes[0]?.rawValue ?? null;
        } finally {
          bitmap.close?.();
        }
      } catch {
        rawCode = null;
      }
    }

    if (!rawCode) {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('invalid_image'));
          el.src = objectUrl;
        });
        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }
        const ctx = canvasRef.current.getContext('2d', {
          willReadFrequently: true,
        });
        if (ctx) {
          rawCode = decodeQrWithJsQr(
            canvasRef.current,
            ctx,
            img,
            img.naturalWidth || img.width,
            img.naturalHeight || img.height
          );
        }
      } catch {
        setErrorText('تعذر قراءة الصورة، يمكنك إدخال الرمز أو الرقم يدوياً أدناه.');
        AndroidBridge.haptic('error');
        return;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }

    const parsed = rawCode ? parseVoucherFromQrPayload(rawCode) : null;
    if (parsed) {
      AndroidBridge.haptic('success');
      onVoucherDetected(parsed);
      onClose();
      return;
    }

    setErrorText('لم يتم العثور على رمز QR صالح داخل الصورة، يمكنك إدخال الكرت يدوياً.');
    AndroidBridge.haptic('error');
  }

  function handleApplyManualPayload() {
    const parsed = parseVoucherFromQrPayload(manualPayload);
    if (!parsed) {
      AndroidBridge.haptic('error');
      setErrorText('يرجى إدخال رمز كرت صالح (4 خانات فأكثر من الأرقام أو الحروف الإنجليزية).');
      return;
    }
    AndroidBridge.haptic('success');
    onVoucherDetected(parsed);
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="ماسح كرت الواي فاي QR"
          data-testid="qr-scanner-modal"
          data-noir-scope="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-[#040509]/84 backdrop-blur-md nitro-safe-modal p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ scale: 0.96, y: 14, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 14, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className="relative w-full max-w-md rounded-[26px] nn-modal-surface glass-tier-2 glass-specular-edge glass-accent-cyan p-4 sm:p-5 space-y-4 max-h-[92dvh] overflow-y-auto"
          >
            <span aria-hidden="true" className="nn-hairline-top-cyan" />

            <div className="flex items-start justify-between gap-2.5 pb-3 border-b border-slate-200/75 dark:border-white/[0.08]">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="w-10 h-10 shrink-0 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/30 dark:border-[#C084FC]/38 flex items-center justify-center text-purple-700 dark:text-[#C084FC]">
                  <QrCode className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <span className="nn-eyebrow text-[9px] text-amber-700 dark:text-[#D4B274] block leading-tight">
                    OPTICAL VOUCHER SCANNER
                  </span>
                  <h2 className="text-[15px] sm:text-lg font-black text-slate-900 dark:text-[#F4F6FA] leading-snug">
                    ماسح كرت الواي فاي
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-[#9AA5BC] leading-snug">
                    مسح بالكاميرا أو صورة لتعبئة الكرت
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                aria-label="إغلاق الماسح"
                onClick={onClose}
                className="w-10 h-10 shrink-0 rounded-xl nn-header-chip flex items-center justify-center text-slate-700 dark:text-[#D9E0EC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            <div
              className={`relative aspect-[4/3] w-full rounded-2xl overflow-hidden flex items-center justify-center border ${
                cameraState === 'active'
                  ? 'bg-[#05070E] border-purple-500/35 dark:border-[#C084FC]/30 shadow-[inset_0_0_24px_rgba(192,132,252,0.16)]'
                  : 'bg-[#E6ECF4] dark:bg-[#151822] border-slate-200/90 dark:border-white/[0.06] shadow-[inset_4px_4px_10px_rgba(163,177,198,0.45),inset_-4px_-4px_10px_rgba(255,255,255,0.92)] dark:shadow-[inset_4px_4px_10px_rgba(5,6,11,0.88),inset_-2px_-2px_6px_rgba(255,255,255,0.03)]'
              }`}
            >
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className={`w-full h-full object-cover ${
                  cameraState === 'active' ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <div className="relative w-40 h-40 sm:w-44 sm:h-44 glass-corner-bracket-glint">
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-[2.5px] border-r-[2.5px] border-violet-600 dark:border-[#C084FC] rounded-tr-xl" />
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-[2.5px] border-l-[2.5px] border-amber-600/80 dark:border-[#D4AF37] rounded-tl-xl" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[2.5px] border-r-[2.5px] border-amber-600/80 dark:border-[#D4AF37] rounded-br-xl" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[2.5px] border-l-[2.5px] border-violet-600 dark:border-[#C084FC] rounded-bl-xl" />
                  <span className="animate-qr-laser absolute inset-x-2 top-1/2 h-[1.5px] rounded-full bg-violet-600 dark:bg-[#C084FC] shadow-[0_0_8px_rgba(124,58,237,0.45)] dark:shadow-[0_0_12px_rgba(192,132,252,0.85)]" />
                </div>
              </div>

              {cameraState !== 'active' && (
                <div className="absolute inset-0 z-0 flex flex-col items-center justify-center text-center px-6 gap-2.5">
                  <span className="w-12 h-12 rounded-2xl bg-[#EEF2F8] dark:bg-[#1E2230] border border-white/80 dark:border-white/[0.06] shadow-[-3px_-3px_8px_rgba(255,255,255,0.9),3px_3px_8px_rgba(163,177,198,0.35)] dark:shadow-none flex items-center justify-center">
                    <Camera className="w-6 h-6 text-violet-700 dark:text-[#C084FC]" strokeWidth={1.75} />
                  </span>
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200 leading-relaxed max-w-[260px]">
                    {cameraMessage}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-stretch gap-2">
                <input
                  type="text"
                  dir={manualPayload ? 'ltr' : 'rtl'}
                  value={manualPayload}
                  onChange={(e) => {
                    setManualPayload(e.target.value);
                    setErrorText(null);
                  }}
                  placeholder="رابط QR أو رقم الكرت"
                  className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl nn-input-shell text-right text-[16px] font-bold text-slate-900 dark:text-white placeholder:text-slate-500/90 dark:placeholder:text-slate-400/75 focus:outline-none"
                />
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={handleApplyManualPayload}
                  className="min-h-[48px] px-4 rounded-xl hud-cta-primary text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-[0_6px_14px_-6px_rgba(109,40,217,0.42)]"
                >
                  <CheckCircle2 className="w-4 h-4" strokeWidth={1.85} />
                  <span>تعبئة</span>
                </motion.button>
              </div>

              {errorText && (
                <p className="text-xs font-bold text-rose-500 text-center">
                  {errorText}
                </p>
              )}

              <div>
                <label className="w-full min-h-[48px] px-3 rounded-xl nn-btn-secondary flex items-center justify-center gap-1.5 text-xs font-bold text-slate-800 dark:text-[#E2E8F0] cursor-pointer">
                  <ImageUp className="w-4 h-4 text-amber-600 dark:text-[#D4B274] shrink-0" />
                  <span>مسح من صورة</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
