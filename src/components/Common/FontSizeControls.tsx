import React from 'react';

export const DEFAULT_FONT_SCALE = 1;
export const MIN_FONT_SCALE = 0.7;
export const MAX_FONT_SCALE = 1.6;
export const FONT_SCALE_STEP = 0.1;

interface FontSizeControlsProps {
  scale: number;
  onDecrease: () => void;
  onReset: () => void;
  onIncrease: () => void;
}

export const FontSizeControls: React.FC<FontSizeControlsProps> = ({
  scale,
  onDecrease,
  onReset,
  onIncrease,
}) => {
  const isDefault = Math.abs(scale - DEFAULT_FONT_SCALE) < 0.001;
  const atMin = scale <= MIN_FONT_SCALE + 0.001;
  const atMax = scale >= MAX_FONT_SCALE - 0.001;

  const btnBase =
    'px-1.5 py-1 text-[11px] font-semibold leading-none rounded-md transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed';

  return (
    <div
      className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)]/70"
      role="group"
      aria-label="Font size controls"
    >
      <button
        type="button"
        onClick={onDecrease}
        disabled={atMin}
        title="Decrease text size"
        className={`${btnBase} text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]`}
      >
        -s
      </button>
      <button
        type="button"
        onClick={onReset}
        title={`Reset to default size (${Math.round(scale * 100)}%)`}
        className={`${btnBase} ${
          isDefault
            ? 'bg-[var(--accent)] text-white'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
        }`}
      >
        N
      </button>
      <button
        type="button"
        onClick={onIncrease}
        disabled={atMax}
        title="Increase text size"
        className={`${btnBase} text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]`}
      >
        +s
      </button>
    </div>
  );
};
