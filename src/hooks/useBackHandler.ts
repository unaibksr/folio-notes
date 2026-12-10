import { useEffect, useId, useRef } from 'react';

interface BackEntry {
  id: string;
  onBack: () => void;
}

const backStack: BackEntry[] = [];
let listenerAttached = false;
let pendingGoBack = 0;
let microtaskScheduled = false;
let ignoreNextPopstate = 0;

function handlePopState() {
  if (ignoreNextPopstate > 0) {
    ignoreNextPopstate -= 1;
    return;
  }
  const top = backStack.pop();
  if (top) {
    top.onBack();
  }
}

function ensureListener() {
  if (!listenerAttached && typeof window !== 'undefined') {
    window.addEventListener('popstate', handlePopState);
    listenerAttached = true;
  }
}

function scheduleHistoryBack() {
  pendingGoBack += 1;
  if (microtaskScheduled) return;
  microtaskScheduled = true;
  queueMicrotask(() => {
    microtaskScheduled = false;
    if (pendingGoBack > 0 && typeof window !== 'undefined') {
      const delta = pendingGoBack;
      pendingGoBack = 0;
      ignoreNextPopstate += 1;
      window.history.go(-delta);
    }
  });
}

function removeFromStack(id: string): boolean {
  const idx = backStack.findIndex((entry) => entry.id === id);
  if (idx === -1) return false;
  backStack.splice(idx, 1);
  return true;
}

/**
 * Registers an active UI layer (screen, fullscreen view, modal, or drawer)
 * with the browser History API so pressing the phone's Back button or
 * using the system edge-swipe-back gesture returns to the previous screen.
 */
export function useBackHandler(active: boolean, onBack: () => void): void {
  const id = useId();
  const onBackRef = useRef(onBack);

  useEffect(() => {
    onBackRef.current = onBack;
  });

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    ensureListener();
    backStack.push({
      id,
      onBack: () => onBackRef.current(),
    });
    window.history.pushState({ folioBackId: id }, '');

    return () => {
      // If still on stack, the layer was closed programmatically (not via popstate),
      // so pop its history entry to keep browser history aligned.
      if (removeFromStack(id)) {
        scheduleHistoryBack();
      }
    };
  }, [active, id]);
}
