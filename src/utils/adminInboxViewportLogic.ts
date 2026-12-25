export interface VisualViewportMetrics {
  layoutHeight: number;
  viewportHeight: number;
  viewportOffsetTop: number;
  baselineHeight: number;
  isInputFocused: boolean;
}

export interface AdminChatViewportFrame {
  isKeyboardOpen: boolean;
  keyboardInsetPx: number;
  topPx: number;
  heightPx: number;
  bottomSafeAreaActive: boolean;
}

export const MOBILE_CHAT_BREAKPOINT_PX = 768;
export const KEYBOARD_HEIGHT_DELTA_THRESHOLD_PX = 120;
export const MIN_CHAT_FRAME_HEIGHT_PX = 220;

/**
 * Determines whether a soft/virtual keyboard is likely open based on
 * visualViewport height shrinkage relative to the layout/baseline height.
 */
export function detectSoftKeyboardOpen(metrics: VisualViewportMetrics): {
  isKeyboardOpen: boolean;
  keyboardInsetPx: number;
} {
  const safeLayout = Math.max(0, Math.round(metrics.layoutHeight));
  const safeViewport = Math.max(0, Math.round(metrics.viewportHeight));
  const safeBaseline = Math.max(safeLayout, Math.round(metrics.baselineHeight));

  const deltaFromLayout = Math.max(0, safeLayout - safeViewport);
  const deltaFromBaseline = Math.max(0, safeBaseline - safeViewport);
  const keyboardInsetPx = Math.max(deltaFromLayout, deltaFromBaseline);

  const shrunkSignificantly =
    keyboardInsetPx >= KEYBOARD_HEIGHT_DELTA_THRESHOLD_PX;
  const compactFocusedViewport =
    metrics.isInputFocused && safeViewport > 0 && safeViewport <= 560;

  return {
    isKeyboardOpen: shrunkSignificantly || compactFocusedViewport,
    keyboardInsetPx: shrunkSignificantly ? keyboardInsetPx : 0,
  };
}

/**
 * Computes the exact fixed viewport frame (`topPx`, `heightPx`) for the mobile
 * Admin Support Chat workspace so the header, bottom messages, and composer
 * stay 100% visible above the virtual keyboard on Android WebView & mobile web.
 */
export function computeAdminChatViewportFrame(
  metrics: VisualViewportMetrics
): AdminChatViewportFrame {
  const { isKeyboardOpen, keyboardInsetPx } = detectSoftKeyboardOpen(metrics);
  const rawHeight =
    metrics.viewportHeight > 0 ? metrics.viewportHeight : metrics.layoutHeight;
  const heightPx = Math.max(
    MIN_CHAT_FRAME_HEIGHT_PX,
    Math.round(rawHeight || 0)
  );
  const topPx = Math.max(0, Math.round(metrics.viewportOffsetTop || 0));

  return {
    isKeyboardOpen,
    keyboardInsetPx,
    topPx,
    heightPx,
    bottomSafeAreaActive: !isKeyboardOpen,
  };
}

export interface AutoScrollDecisionInput {
  reason: 'thread-opened' | 'messages-changed' | 'keyboard-opened' | 'viewport-resized';
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  nearBottomThresholdPx?: number;
}

/**
 * Decides whether the chat message list should automatically anchor to the bottom.
 * Always anchors on opening a thread, opening the keyboard, or when the user is
 * already near the bottom of the conversation.
 */
export function shouldAutoScrollChatToBottom(
  input: AutoScrollDecisionInput
): boolean {
  if (input.reason === 'thread-opened' || input.reason === 'keyboard-opened') {
    return true;
  }
  const threshold = input.nearBottomThresholdPx ?? 140;
  const distanceFromBottom = Math.max(
    0,
    input.scrollHeight - (input.scrollTop + input.clientHeight)
  );
  return distanceFromBottom <= threshold;
}

export function isMobileChatViewportWidth(widthPx: number): boolean {
  return widthPx > 0 && widthPx < MOBILE_CHAT_BREAKPOINT_PX;
}
