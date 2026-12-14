import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Plus, X } from 'lucide-react';

interface SubjectSelectorProps {
  value: string | null | undefined;
  subjects: string[];
  readOnly: boolean;
  disabled?: boolean;
  onChange: (subject: string | null) => void;
}

const NEW_SUBJECT_SENTINEL = '__new_subject__';

export const SubjectSelector: React.FC<SubjectSelectorProps> = ({
  value,
  subjects,
  readOnly,
  disabled = false,
  onChange,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAdding) {
      inputRef.current?.focus();
    }
  }, [isAdding]);

  const currentSubject = value?.trim() || '';

  const commitNewSubject = () => {
    const trimmed = draft.trim();
    if (trimmed) {
      onChange(trimmed);
    }
    setIsAdding(false);
    setDraft('');
  };

  if (readOnly) {
    if (!currentSubject) return null;
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)]/80 text-xs text-[var(--text-secondary)] min-w-0"
        title={`Subject: ${currentSubject}`}
      >
        <BookOpen className="w-3.5 h-3.5 text-[var(--accent-strong)] shrink-0" />
        <span className="font-medium max-w-[140px] sm:max-w-[200px] truncate">
          {currentSubject}
        </span>
      </div>
    );
  }

  if (isAdding) {
    return (
      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[var(--accent)] bg-[var(--bg-elevated)] text-xs min-w-0 max-w-full">
        <BookOpen className="w-3.5 h-3.5 text-[var(--accent-strong)] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitNewSubject();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setIsAdding(false);
              setDraft('');
            }
          }}
          placeholder="Subject name…"
          className="bg-transparent text-sm md:text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none min-w-[100px] w-28 sm:w-36"
        />
        <button
          type="button"
          onClick={commitNewSubject}
          className="p-1 sm:p-0.5 rounded text-emerald-600 dark:text-emerald-400 hover:bg-[var(--bg-tertiary)] cursor-pointer shrink-0"
          title="Save subject"
        >
          <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setIsAdding(false);
            setDraft('');
          }}
          className="p-1 sm:p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] cursor-pointer shrink-0"
          title="Cancel"
        >
          <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
        </button>
      </div>
    );
  }

  const options = Array.from(
    new Set(
      [...subjects, ...(currentSubject ? [currentSubject] : [])]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)]/80 hover:bg-[var(--bg-tertiary)]/70 transition-colors text-xs text-[var(--text-muted)] min-w-0">
      <BookOpen
        className={`w-3.5 h-3.5 shrink-0 ${
          currentSubject ? 'text-[var(--accent-strong)]' : ''
        }`}
      />
      <select
        value={currentSubject}
        disabled={disabled}
        aria-label="Subject"
        onChange={(e) => {
          const next = e.target.value;
          if (next === NEW_SUBJECT_SENTINEL) {
            setIsAdding(true);
            setDraft('');
            return;
          }
          onChange(next || null);
        }}
        className="bg-transparent text-xs font-medium text-[var(--text-secondary)] outline-none cursor-pointer disabled:cursor-default disabled:opacity-70 max-w-[115px] sm:max-w-[180px] truncate"
      >
        <option
          value=""
          className="bg-[var(--bg-elevated)] text-[var(--text-primary)]"
        >
          No Subject
        </option>
        {options.map((subj) => (
          <option
            key={subj}
            value={subj}
            className="bg-[var(--bg-elevated)] text-[var(--text-primary)]"
          >
            {subj}
          </option>
        ))}
        <option
          value={NEW_SUBJECT_SENTINEL}
          className="bg-[var(--bg-elevated)] text-[var(--accent-strong)] font-medium"
        >
          + New Subject…
        </option>
      </select>
      {!disabled && !currentSubject && options.length === 0 && (
        <button
          type="button"
          onClick={() => setIsAdding(true)}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent-strong)] hover:underline cursor-pointer shrink-0"
          title="Add a subject"
        >
          <Plus className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};
