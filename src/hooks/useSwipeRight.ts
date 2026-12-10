import { useRef } from 'react';
import type React from 'react';

interface UseSwipeRightOptions {
  enabled?: boolean;
  onSwipeRight: () => void;
  threshold?: number;
  maxDurationMs?: number;
}

function isInsideScrollableOrInteractive(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      'input, textarea, select, [data-no-swipe], .folio-image-handle'
    )
  ) {
    return true;
  }
  let el: Element | null = target;
  while (el) {
    if (el.scrollWidth > el.clientWidth + 2 && el.scrollLeft > 0) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function useSwipeRight({
  enabled = true,
  onSwipeRight,
  threshold = 72,
  maxDurationMs = 650,
}: UseSwipeRightOptions) {
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const cancelledRef = useRef(false);

  const onTouchStart = (e: React.TouchEvent) => {
    if (!enabled || e.touches.length !== 1) {
      startXRef.current = null;
      return;
    }
    if (isInsideScrollableOrInteractive(e.target)) {
      startXRef.current = null;
      return;
    }
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    startTimeRef.current = Date.now();
    cancelledRef.current = false;
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (
      !enabled ||
      cancelledRef.current ||
      startXRef.current === null ||
      startYRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;
    if (dx < -10 || (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx))) {
      cancelledRef.current = true;
    }
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (
      !enabled ||
      cancelledRef.current ||
      startXRef.current === null ||
      startYRef.current === null
    ) {
      startXRef.current = null;
      startYRef.current = null;
      cancelledRef.current = false;
      return;
    }
    const elapsed = Date.now() - startTimeRef.current;
    const touch = e.changedTouches[0];
    if (touch && elapsed <= maxDurationMs) {
      const dx = touch.clientX - startXRef.current;
      const dy = touch.clientY - startYRef.current;
      if (dx >= threshold && dx > Math.abs(dy) * 1.5) {
        onSwipeRight();
      }
    }
    startXRef.current = null;
    startYRef.current = null;
    cancelledRef.current = false;
  };

  return { onTouchStart, onTouchMove, onTouchEnd };
}
