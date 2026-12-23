import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useInViewPause } from './useInViewPause';

export type OpticalAccent = 'balance' | 'cards' | 'matches';

export interface LivingInteractionState {
  isHovered: boolean;
  isPressed: boolean;
  tapPulseKey: number;
  isPulsing: boolean;
}

export interface OpticalSceneContext extends LivingInteractionState {
  isPaused: boolean;
  prefersReducedMotion: boolean;
}

/**
 * Tracks hover, press, and a brief specular pulse without blocking
 * vertical scrolling (`touch-action` stays natural) or button clicks in Android WebView.
 */
export function useLivingCardInteraction() {
  const [isHovered, setIsHovered] = useState(false);
  const [isPressed, setIsPressed] = useState(false);
  const [tapPulseKey, setTapPulseKey] = useState(0);
  const [isPulsing, setIsPulsing] = useState(false);
  const pulseTimerRef = useRef<number | null>(null);

  const triggerPulse = useCallback(() => {
    setTapPulseKey((k) => k + 1);
    setIsPulsing(true);
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => {
      pulseTimerRef.current = null;
      setIsPulsing(false);
    }, 680);
  }, []);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const bindCardPointerHandlers = {
    onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') {
        setIsHovered(true);
      }
    },
    onPointerLeave: () => {
      setIsHovered(false);
      setIsPressed(false);
    },
    onPointerDown: () => {
      setIsPressed(true);
      triggerPulse();
    },
    onPointerUp: () => {
      setIsPressed(false);
    },
    onPointerCancel: () => {
      setIsPressed(false);
    },
  };

  return {
    isHovered,
    isPressed,
    tapPulseKey,
    isPulsing,
    triggerPulse,
    bindCardPointerHandlers,
  };
}

export interface NitroLivingLayerProps {
  containerRef: RefObject<HTMLElement | null>;
  accent: OpticalAccent;
  interaction: LivingInteractionState;
  sceneTestId?: string;
  children?: (ctx: OpticalSceneContext) => ReactNode;
}

/**
 * Unified Architectural Glass Optical Layer.
 * Sits strictly at `z-0`, `pointer-events: none`, clipped to parent radius.
 * Provides consistent top-edge prismatic sheen, ambient corner aura, and GPU-only
 * tap ripple across all Rewards Hub cards on both Web & Android WebView.
 */
export function NitroLivingLayer({
  containerRef,
  accent,
  interaction,
  sceneTestId,
  children,
}: NitroLivingLayerProps) {
  const { isPaused, prefersReducedMotion } = useInViewPause(containerRef);
  const excited = interaction.isHovered || interaction.isPressed || interaction.isPulsing;

  return (
    <div
      aria-hidden="true"
      data-testid={sceneTestId}
      data-optical-accent={accent}
      data-living-paused={isPaused ? 'true' : 'false'}
      data-living-reduced={prefersReducedMotion ? 'true' : 'false'}
      className={`nitro-optical-layer nitro-optical-${accent} ${
        excited ? 'nitro-optical-excited' : ''
      } ${isPaused ? 'nitro-optical-paused' : ''} ${
        prefersReducedMotion ? 'nitro-optical-reduced' : ''
      } pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit] select-none`}
    >
      {/* Unified ambient gradient drift anchored to the open left negative space */}
      <span className="nitro-optical-aurora" />

      {/* Unified hairline specular beam gliding across the top glass edge */}
      <span className="nitro-optical-edge-sheen" />

      {/* Subtle micro-dot architectural grid masked strictly to the left corner */}
      <span className="nitro-optical-grid" />

      {/* Interactive crisp ripple ring radiating from the optical emblem on tap */}
      {interaction.tapPulseKey > 0 && (
        <span
          key={interaction.tapPulseKey}
          className="nitro-optical-tap-ripple"
        />
      )}

      {/* Optional card-specific precision geometric emblem */}
      {children?.({
        isPaused,
        prefersReducedMotion,
        isHovered: interaction.isHovered,
        isPressed: interaction.isPressed,
        tapPulseKey: interaction.tapPulseKey,
        isPulsing: interaction.isPulsing,
      })}
    </div>
  );
}
