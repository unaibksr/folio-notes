import React, { useEffect, useMemo, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { renderKatexHtml } from '../../editor/extensions/MathExtension';
import { getCachedKatex, loadKatex } from '../../utils/katexLoader';

export type DialogMode =
  | { kind: 'link'; initialValue: string }
  | {
      kind: 'mathInline' | 'mathBlock';
      initialValue: string;
      editPos?: number;
      editNodeSize?: number;
    };

interface MathLinkDialogProps {
  mode: DialogMode | null;
  onConfirm: (value: string) => void;
  onRemove?: () => void;
  onClose: () => void;
}

const MathLinkDialogContent: React.FC<{
  mode: DialogMode;
  onConfirm: (value: string) => void;
  onRemove?: () => void;
  onClose: () => void;
}> = ({ mode, onConfirm, onRemove, onClose }) => {
  const [value, setValue] = useState(mode.initialValue);
  const [katexVersion, setKatexVersion] = useState(() =>
    getCachedKatex() ? 1 : 0
  );

  const isMath = mode.kind === 'mathInline' || mode.kind === 'mathBlock';

  useEffect(() => {
    if (!isMath || getCachedKatex()) return;
    let active = true;
    void loadKatex().then(() => {
      if (active) setKatexVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [isMath]);

  const previewHtml = useMemo(() => {
    if (!isMath) return '';
    void katexVersion;
    return renderKatexHtml(value.trim() || '\\text{Preview}', mode.kind === 'mathBlock');
  }, [isMath, mode.kind, value, katexVersion]);

  const title =
    mode.kind === 'link'
      ? 'Insert / Edit Link'
      : mode.kind === 'mathInline'
        ? mode.editPos !== undefined
          ? 'Edit Inline Math'
          : 'Insert Inline Math ($...$)'
        : mode.editPos !== undefined
          ? 'Edit Block Equation'
          : 'Insert Block Equation ($$...$$)';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(value.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--border-color)] folio-modal-surface p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode.kind === 'mathBlock' ? (
            <textarea
              autoFocus
              rows={3}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="e.g. \int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] text-base md:text-sm font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          ) : (
            <input
              type={mode.kind === 'link' ? 'url' : 'text'}
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={
                mode.kind === 'link'
                  ? 'https://example.com'
                  : 'e.g. E = mc^2 or \\frac{a}{b}'
              }
              className={`w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] text-base md:text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)] ${
                isMath ? 'font-mono' : ''
              }`}
            />
          )}

          {isMath && (
            <div className="p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]/60 text-center overflow-x-auto">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Live Preview
              </div>
              <div
                className="text-[var(--text-primary)]"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            {onRemove ? (
              <button
                type="button"
                onClick={onRemove}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-medium bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export const MathLinkDialog: React.FC<MathLinkDialogProps> = ({
  mode,
  onConfirm,
  onRemove,
  onClose,
}) => {
  if (!mode) return null;
  const key = `${mode.kind}:${mode.initialValue}:${'editPos' in mode ? mode.editPos ?? '' : ''}`;
  return (
    <MathLinkDialogContent
      key={key}
      mode={mode}
      onConfirm={onConfirm}
      onRemove={onRemove}
      onClose={onClose}
    />
  );
};
