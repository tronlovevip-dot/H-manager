import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { MessageSquareText } from 'lucide-react';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  clampFloatingSupportPosition,
  FLOATING_SUPPORT_BUTTON_SIZE,
  getDefaultFloatingSupportPosition,
  isDragMovementBeyondThreshold,
  type FloatingPosition,
  type SafeAreaInsets,
} from '../../utils/floatingSupportLogic';

function readSafeAreaInsets(): SafeAreaInsets {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {};
  }
  const style = window.getComputedStyle(document.documentElement);
  const parsePx = (prop: string) => {
    const val = parseFloat(style.getPropertyValue(prop));
    return Number.isFinite(val) && val > 0 ? val : 0;
  };
  return {
    top: parsePx('--android-safe-top'),
    bottom: parsePx('--android-safe-bottom'),
    left: parsePx('--android-safe-left'),
    right: parsePx('--android-safe-right'),
  };
}

const STORAGE_KEY = 'nitro_floating_support_pos_v1';

interface FloatingSupportButtonProps {
  isActive: boolean;
  unreadCount?: number;
  onToggleChat: () => void;
  onPreloadChat?: () => void;
}

function loadSavedPosition(): FloatingPosition {
  const w = typeof window !== 'undefined' ? window.innerWidth : 390;
  const h = typeof window !== 'undefined' ? window.innerHeight : 844;

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FloatingPosition>;
        if (
          typeof parsed.x === 'number' &&
          Number.isFinite(parsed.x) &&
          typeof parsed.y === 'number' &&
          Number.isFinite(parsed.y)
        ) {
          return clampFloatingSupportPosition(
            { x: parsed.x, y: parsed.y },
            w,
            h,
            FLOATING_SUPPORT_BUTTON_SIZE,
            readSafeAreaInsets()
          );
        }
      }
    } catch {
      // Ignore corrupt storage
    }
  }
  return clampFloatingSupportPosition(
    getDefaultFloatingSupportPosition(w, h),
    w,
    h,
    FLOATING_SUPPORT_BUTTON_SIZE,
    readSafeAreaInsets()
  );
}

function savePosition(pos: FloatingPosition): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage quota errors
  }
}

export function FloatingSupportButton({
  isActive,
  unreadCount = 0,
  onToggleChat,
  onPreloadChat,
}: FloatingSupportButtonProps) {
  const [position, setPosition] = useState<FloatingPosition>(() =>
    loadSavedPosition()
  );
  const [isDragging, setIsDragging] = useState(false);

  const dragSessionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    const handleClamp = () => {
      setPosition((prev) => {
        const next = clampFloatingSupportPosition(
          prev,
          window.innerWidth,
          window.innerHeight,
          FLOATING_SUPPORT_BUTTON_SIZE,
          readSafeAreaInsets()
        );
        savePosition(next);
        return next;
      });
    };
    window.addEventListener('resize', handleClamp);
    window.addEventListener('nitro:safe-area-change', handleClamp);
    return () => {
      window.removeEventListener('resize', handleClamp);
      window.removeEventListener('nitro:safe-area-change', handleClamp);
    };
  }, []);

  function handlePointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    onPreloadChat?.();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    suppressNextClickRef.current = false;
    dragSessionRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore environments without pointer capture
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragSessionRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (
      !drag.moved &&
      isDragMovementBeyondThreshold(
        drag.startClientX,
        drag.startClientY,
        e.clientX,
        e.clientY
      )
    ) {
      drag.moved = true;
      setIsDragging(true);
    }

    if (!drag.moved) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    const clamped = clampFloatingSupportPosition(
      {
        x: drag.originX + dx,
        y: drag.originY + dy,
      },
      window.innerWidth,
      window.innerHeight,
      FLOATING_SUPPORT_BUTTON_SIZE,
      readSafeAreaInsets()
    );
    setPosition(clamped);
  }

  function finishDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragSessionRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const moved = drag.moved;
    dragSessionRef.current = null;
    setIsDragging(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (moved) {
      suppressNextClickRef.current = true;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      const finalPos = clampFloatingSupportPosition(
        {
          x: drag.originX + dx,
          y: drag.originY + dy,
        },
        window.innerWidth,
        window.innerHeight,
        FLOATING_SUPPORT_BUTTON_SIZE,
        readSafeAreaInsets()
      );
      setPosition(finalPos);
      savePosition(finalPos);
      AndroidBridge.haptic('light');
    }
  }

  return (
    <button
      type="button"
      data-testid="floating-support-btn"
      data-dragging={isDragging ? 'true' : 'false'}
      aria-label="الدعم الفني — اضغط للفتح أو اسحب للنقل"
      aria-pressed={isActive}
      title="الدعم الفني (اضغط للفتح أو اسحب للموضع المناسب)"
      onPointerDown={handlePointerDown}
      onMouseEnter={() => onPreloadChat?.()}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={() => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        AndroidBridge.haptic('light');
        onToggleChat();
      }}
      style={{
        width: `${FLOATING_SUPPORT_BUTTON_SIZE}px`,
        height: `${FLOATING_SUPPORT_BUTTON_SIZE}px`,
        WebkitTransform: `translate3d(${position.x}px, ${position.y}px, 0)`,
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
        touchAction: 'none',
      }}
      data-noir-scope="true"
      className={`fixed left-0 top-0 z-40 rounded-[18px] flex flex-col items-center justify-center gap-0.5 select-none transition-all duration-200 cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC] ${
        isDragging ? 'scale-105 shadow-2xl' : 'hover:scale-[1.03]'
      } ${
        isActive
          ? 'bg-gradient-to-br from-[#7C3AED] via-[#A855F7] to-[#7C5CFF] dark:from-[#C084FC] dark:via-[#A855F7] dark:to-[#7C5CFF] border border-white/60 dark:border-white/40 text-white dark:text-[#151822] shadow-[0_14px_30px_-6px_rgba(109,40,217,0.52)] dark:shadow-[0_0_28px_-4px_rgba(192,132,252,0.62)]'
          : 'nn-surface-floating text-purple-700 dark:text-[#C084FC]'
      }`}
    >
      <MessageSquareText
        className="w-[19px] h-[19px] shrink-0"
        strokeWidth={2.1}
      />
      <span className="text-[9.5px] font-black leading-none tracking-tight">
        الدعم
      </span>

      {unreadCount > 0 && (
        <span
          data-testid="floating-support-badge"
          aria-label="رسائل جديدة من الدعم"
          className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D4B274] text-[#151822] text-[9.5px] font-black flex items-center justify-center border border-[#EEF2F8] dark:border-[#1B1E28] shadow-sm tabular-nums"
        >
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  );
}
