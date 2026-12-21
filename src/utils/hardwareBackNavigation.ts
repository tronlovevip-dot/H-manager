import { useEffect, useRef } from 'react';
import { AndroidBridge } from './androidBridge';

export const BACK_PRIORITY_ROUTE = 10;
export const BACK_PRIORITY_SUBVIEW = 50;
export const BACK_PRIORITY_MODAL = 100;

export type HardwareBackCallback = () => boolean | void;

interface BackHandlerEntry {
  id: number;
  priority: number;
  seq: number;
  callback: HardwareBackCallback;
}

const BLOCKING_GATE_SELECTORS = [
  '[data-testid="mandatory-update-gate"]',
  '[data-testid="mandatory-fullscreen-ad-modal"]',
  '[data-testid="nitro-network-guard-gate"]',
] as const;

let nextId = 1;
let nextSeq = 1;
const registry = new Map<number, BackHandlerEntry>();
let listenersAttached = false;
let browserSentinelPushed = false;

export function isBlockingBackGateVisible(
  root: ParentNode | null = typeof document !== 'undefined' ? document : null
): boolean {
  if (!root) return false;
  return BLOCKING_GATE_SELECTORS.some((selector) => Boolean(root.querySelector(selector)));
}

function getOrderedHandlers(): BackHandlerEntry[] {
  return Array.from(registry.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.seq - a.seq;
  });
}

function ensureBrowserHistorySentinel(): void {
  if (typeof window === 'undefined' || AndroidBridge.isNativeAndroid()) return;
  if (browserSentinelPushed || registry.size === 0) return;
  try {
    window.history.pushState({ __nitroBackSentinel: true }, '');
    browserSentinelPushed = true;
  } catch {
    // Ignore history API errors in restricted sandboxed iframes
  }
}

/**
 * Executes the highest-priority registered back handler.
 * Returns `true` if the back action was consumed (or blocked by a mandatory gate),
 * and `false` if no handler claimed it (allowing the OS/browser to exit normally).
 */
export function dispatchHardwareBackNavigation(): boolean {
  if (isBlockingBackGateVisible()) {
    return true;
  }

  const ordered = getOrderedHandlers();
  for (const entry of ordered) {
    const result = entry.callback();
    if (result !== false) {
      return true;
    }
  }
  return false;
}

function handleAndroidBackEvent(event: Event): void {
  const consumed = dispatchHardwareBackNavigation();
  if (consumed && event.cancelable) {
    event.preventDefault();
  }
}

function handleBrowserPopState(): void {
  if (AndroidBridge.isNativeAndroid()) return;
  browserSentinelPushed = false;

  const consumed = dispatchHardwareBackNavigation();
  if (consumed) {
    queueMicrotask(() => {
      if (registry.size > 0 || isBlockingBackGateVisible()) {
        ensureBrowserHistorySentinel();
      }
    });
  }
}

function attachGlobalListenersIfNeeded(): void {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;
  window.addEventListener('nitro:android-back', handleAndroidBackEvent);
  window.addEventListener('popstate', handleBrowserPopState);
}

export function registerHardwareBackHandler(
  callback: HardwareBackCallback,
  priority: number = BACK_PRIORITY_ROUTE
): () => void {
  attachGlobalListenersIfNeeded();
  const id = nextId++;
  const seq = nextSeq++;
  registry.set(id, { id, priority, seq, callback });
  ensureBrowserHistorySentinel();

  return () => {
    registry.delete(id);
  };
}

/**
 * React hook that registers a phone hardware/gesture Back handler while `active` is true.
 * Higher `priority` runs first; within the same priority, the most recently mounted handler runs first (LIFO).
 */
export function useHardwareBackHandler(
  active: boolean,
  onBack: HardwareBackCallback,
  priority: number = BACK_PRIORITY_ROUTE
): void {
  const callbackRef = useRef<HardwareBackCallback>(onBack);
  callbackRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    return registerHardwareBackHandler(() => callbackRef.current(), priority);
  }, [active, priority]);
}

/** Test-only helper to reset in-memory registry state between test cases. */
export function __resetHardwareBackRegistryForTests(): void {
  registry.clear();
  browserSentinelPushed = false;
  nextId = 1;
  nextSeq = 1;
}
