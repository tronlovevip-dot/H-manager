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
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 dark:bg-[#050712]/84 backdrop-blur-md p-0 sm:p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.4 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className="w-full sm:max-w-md rounded-t-[26px] sm:rounded-[26px] hud-glass-panel p-5 space-y-4 safe-area-bottom max-h-[92dvh] overflow-y-auto"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px hud-top-hairline"
            />
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto sm:hidden" />

            <div className="flex items-center justify-between gap-3 pb-3 border-b border-indigo-500/15 dark:border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-xl bg-violet-500/16 dark:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#C084FC]/45 flex items-center justify-center text-violet-600 dark:text-[#E9D5FF]">
                  <QrCode className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                    ماسح كرت الواي فاي
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-[#9CA8C7]">
                    مسح مدمج عبر الكاميرا أو الصورة لتعبئة الكرت تلقائياً
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                aria-label="إغلاق الماسح"
                onClick={onClose}
                className="min-w-[44px] min-h-[44px] rounded-xl hud-action-tile flex items-center justify-center text-slate-700 dark:text-[#E9D5FF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </motion.button>
            </div>

            <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-[#040610] border border-[#A855F7]/40 shadow-[inset_0_0_24px_rgba(124,58,237,0.22)] flex items-center justify-center">
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className={`w-full h-full object-cover ${
                  cameraState === 'active' ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative w-44 h-44">
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[#C084FC] rounded-tr-xl" />
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[#60A5FA] rounded-tl-xl" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[#60A5FA] rounded-br-xl" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[#C084FC] rounded-bl-xl" />
                  <span className="animate-qr-laser absolute inset-x-2 top-1/2 h-[2px] rounded-full bg-[#C084FC] shadow-[0_0_12px_rgba(192,132,252,0.85)]" />
                </div>
              </div>

              {cameraState !== 'active' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 gap-2.5 bg-[#060814]/88">
                  <Camera className="w-8 h-8 text-[#C4B5FD]" />
                  <p className="text-xs font-semibold text-slate-200 leading-relaxed">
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
                  placeholder="أو الصق رابط QR / رقم الكرت هنا"
                  className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl hud-input-chassis text-right text-[16px] font-bold text-slate-900 dark:text-white focus:outline-none"
                />
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={handleApplyManualPayload}
                  className="min-h-[48px] px-4 rounded-xl hud-cta-primary text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تعبئة</span>
                </motion.button>
              </div>

              {errorText && (
                <p className="text-xs font-bold text-rose-500 text-center">
                  {errorText}
                </p>
              )}

              <div>
                <label className="w-full min-h-[48px] px-3 rounded-xl hud-action-tile flex items-center justify-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                  <ImageUp className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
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
