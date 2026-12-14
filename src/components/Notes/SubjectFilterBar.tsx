import React from 'react';
import { BookOpen } from 'lucide-react';
import type { SubjectFilter } from '../../types/note';
import type { SubjectSummary } from '../../utils/subjects';

interface SubjectFilterBarProps {
  summary: SubjectSummary;
  activeSubject: SubjectFilter;
  totalCount: number;
  onChangeSubject: (subject: SubjectFilter) => void;
}

export const SubjectFilterBar: React.FC<SubjectFilterBarProps> = ({
  summary,
  activeSubject,
  totalCount,
  onChangeSubject,
}) => {
  if (!summary.hasSubjects) return null;

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
      <BookOpen className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mr-0.5" />
      <button
        type="button"
        onClick={() => onChangeSubject('all')}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 transition-colors cursor-pointer ${
          activeSubject === 'all'
            ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] border border-[var(--accent)]/40'
            : 'bg-[var(--bg-tertiary)]/60 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] border border-transparent'
        }`}
      >
        <span>All Subjects</span>
        <span className="text-[10px] opacity-75">{totalCount}</span>
      </button>

      {summary.subjects.map((subj) => {
        const isSelected = activeSubject === subj.name;
        return (
          <button
            key={subj.name}
            type="button"
            onClick={() =>
              onChangeSubject(isSelected ? 'all' : subj.name)
            }
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 transition-colors cursor-pointer ${
              isSelected
                ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] border border-[var(--accent)]/40'
                : 'bg-[var(--bg-tertiary)]/60 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] border border-transparent'
            }`}
          >
            <span className="max-w-[110px] truncate">{subj.name}</span>
            <span className="text-[10px] opacity-75">{subj.count}</span>
          </button>
        );
      })}

      {summary.unassignedCount > 0 && (
        <button
          type="button"
          onClick={() =>
            onChangeSubject(activeSubject === 'none' ? 'all' : 'none')
          }
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 transition-colors cursor-pointer ${
            activeSubject === 'none'
              ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] border border-[var(--accent)]/40'
              : 'bg-[var(--bg-tertiary)]/60 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] border border-transparent'
          }`}
        >
          <span>No Subject</span>
          <span className="text-[10px] opacity-75">{summary.unassignedCount}</span>
        </button>
      )}
    </div>
  );
};
