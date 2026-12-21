import { useEffect, useState, type RefObject } from 'react';

export interface LivingPlayStateInput {
  inView: boolean;
  pageVisible: boolean;
  prefersReducedMotion: boolean;
}

export interface LivingPlayState {
  isActive: boolean;
  isPaused: boolean;
  prefersReducedMotion: boolean;
}

export function computeLivingPlayState(
  input: LivingPlayStateInput
): LivingPlayState {
  const isActive =
    input.inView && input.pageVisible && !input.prefersReducedMotion;
  return {
    isActive,
    isPaused: !isActive,
    prefersReducedMotion: input.prefersReducedMotion,
  };
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function readPageVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
}

/**
 * Pauses living card animations automatically whenever the card scrolls out of
 * the viewport (`IntersectionObserver`), the tab/WebView moves to background
 * (`visibilitychange`), or the user prefers reduced motion.
 */
export function useInViewPause(
  targetRef: RefObject<HTMLElement | null>
): LivingPlayState {
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState<boolean>(readPageVisible);
  const [prefersReducedMotion, setPrefersReducedMotion] =
    useState<boolean>(readReducedMotion);

  useEffect(() => {
    const el = targetRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInView(entry.isIntersecting);
        }
      },
      { threshold: 0.04 }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [targetRef]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      setPageVisible(readPageVisible());
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      setPrefersReducedMotion(mq.matches);
    };
    setPrefersReducedMotion(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return computeLivingPlayState({
    inView,
    pageVisible,
    prefersReducedMotion,
  });
}
