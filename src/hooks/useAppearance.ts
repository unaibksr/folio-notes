import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_STEP,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
} from '../components/Common/FontSizeControls';
import type { ThemeMode } from '../types/note';

const FONT_SCALE_STORAGE_KEY = 'folio-font-scale';
const THEME_STORAGE_KEY = 'folio-theme';
const HIGHLIGHT_COLONS_STORAGE_KEY = 'folio-highlight-colons';
const HIGHLIGHT_QUOTES_STORAGE_KEY = 'folio-highlight-quotes';

export const THEME_ORDER: ThemeMode[] = ['light', 'dark'];

export const THEME_META: Record<
  ThemeMode,
  { label: string; nextLabel: string; metaColor: string }
> = {
  light: {
    label: 'Editorial Light',
    nextLabel: 'AMOLED Dark',
    metaColor: '#FAF8F4',
  },
  dark: {
    label: 'AMOLED Dark',
    nextLabel: 'Editorial Light',
    metaColor: '#000000',
  },
};

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted mobile WebViews
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function loadInitialFontScale(): number {
  if (typeof window === 'undefined') return DEFAULT_FONT_SCALE;
  try {
    const raw = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    const parsed = raw ? Number.parseFloat(raw) : Number.NaN;
    if (!Number.isFinite(parsed)) return DEFAULT_FONT_SCALE;
    return Math.min(
      MAX_FONT_SCALE,
      Math.max(MIN_FONT_SCALE, Math.round(parsed * 10) / 10)
    );
  } catch {
    return DEFAULT_FONT_SCALE;
  }
}

function loadBooleanPreference(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage access errors
  }
  return fallback;
}

function saveBooleanPreference(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage errors
  }
}

export function useAppearance() {
  const [fontScale, setFontScale] = useState<number>(loadInitialFontScale);
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [highlightColons, setHighlightColons] = useState<boolean>(() =>
    loadBooleanPreference(HIGHLIGHT_COLONS_STORAGE_KEY, true)
  );
  const [highlightQuotes, setHighlightQuotes] = useState<boolean>(() =>
    loadBooleanPreference(HIGHLIGHT_QUOTES_STORAGE_KEY, true)
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META[theme].metaColor);
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const isDefault = Math.abs(fontScale - DEFAULT_FONT_SCALE) < 0.001;
    document.documentElement.style.fontSize = isDefault
      ? ''
      : `${Math.round(fontScale * 100)}%`;
    try {
      window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, String(fontScale));
    } catch {
      // Ignore storage quota errors
    }
  }, [fontScale]);

  const handleCycleTheme = useCallback(() => {
    setTheme((prev) => {
      const idx = THEME_ORDER.indexOf(prev);
      return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    });
  }, []);

  const handleDecreaseFontSize = useCallback(() => {
    setFontScale((prev) =>
      Math.max(MIN_FONT_SCALE, Math.round((prev - FONT_SCALE_STEP) * 10) / 10)
    );
  }, []);

  const handleResetFontSize = useCallback(() => {
    setFontScale(DEFAULT_FONT_SCALE);
  }, []);

  const handleIncreaseFontSize = useCallback(() => {
    setFontScale((prev) =>
      Math.min(MAX_FONT_SCALE, Math.round((prev + FONT_SCALE_STEP) * 10) / 10)
    );
  }, []);

  const toggleHighlightColons = useCallback(() => {
    setHighlightColons((prev) => {
      const next = !prev;
      saveBooleanPreference(HIGHLIGHT_COLONS_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const toggleHighlightQuotes = useCallback(() => {
    setHighlightQuotes((prev) => {
      const next = !prev;
      saveBooleanPreference(HIGHLIGHT_QUOTES_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const themeButtonTitle = `Theme: ${THEME_META[theme].label} (click for ${THEME_META[theme].nextLabel})`;

  return {
    theme,
    setTheme,
    themeButtonTitle,
    handleCycleTheme,
    fontScale,
    handleDecreaseFontSize,
    handleResetFontSize,
    handleIncreaseFontSize,
    highlightColons,
    highlightQuotes,
    toggleHighlightColons,
    toggleHighlightQuotes,
  };
}
