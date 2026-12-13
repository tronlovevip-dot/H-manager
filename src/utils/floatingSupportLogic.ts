export interface FloatingPosition {
  x: number;
  y: number;
}

export const FLOATING_SUPPORT_BUTTON_SIZE = 54;
export const FLOATING_SUPPORT_EDGE_MARGIN = 10;
export const FLOATING_SUPPORT_TOP_MARGIN = 70;
export const FLOATING_SUPPORT_BOTTOM_CLEARANCE = 96;
export const FLOATING_SUPPORT_DRAG_THRESHOLD_PX = 6;

export function getDefaultFloatingSupportPosition(
  viewportWidth: number,
  viewportHeight: number
): FloatingPosition {
  return clampFloatingSupportPosition(
    {
      x: FLOATING_SUPPORT_EDGE_MARGIN,
      y: Math.round(viewportHeight * 0.54),
    },
    viewportWidth,
    viewportHeight
  );
}

export interface SafeAreaInsets {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

export function clampFloatingSupportPosition(
  pos: FloatingPosition,
  viewportWidth: number,
  viewportHeight: number,
  buttonSize = FLOATING_SUPPORT_BUTTON_SIZE,
  safeInsets?: SafeAreaInsets
): FloatingPosition {
  const safeWidth = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 390;
  const safeHeight = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 844;
  const insetTop = Math.max(0, Number(safeInsets?.top ?? 0) || 0);
  const insetBottom = Math.max(0, Number(safeInsets?.bottom ?? 0) || 0);
  const insetLeft = Math.max(0, Number(safeInsets?.left ?? 0) || 0);
  const insetRight = Math.max(0, Number(safeInsets?.right ?? 0) || 0);

  const minX = FLOATING_SUPPORT_EDGE_MARGIN + insetLeft;
  const maxX = Math.max(minX, safeWidth - buttonSize - FLOATING_SUPPORT_EDGE_MARGIN - insetRight);
  const minY = FLOATING_SUPPORT_TOP_MARGIN + insetTop;
  const maxY = Math.max(minY, safeHeight - buttonSize - FLOATING_SUPPORT_BOTTOM_CLEARANCE - insetBottom);

  const clampedX = Math.min(maxX, Math.max(minX, Math.round(pos.x)));
  const clampedY = Math.min(maxY, Math.max(minY, Math.round(pos.y)));

  return { x: clampedX, y: clampedY };
}

export function isDragMovementBeyondThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx = FLOATING_SUPPORT_DRAG_THRESHOLD_PX
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) > thresholdPx;
}
