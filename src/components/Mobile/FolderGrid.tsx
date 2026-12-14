import React from 'react';
import {
  Archive,
  BookOpen,
  Folder as FolderIcon,
  FolderPlus,
  GraduationCap,
  Inbox,
  Layers,
  Pencil,
  Trash2,
} from 'lucide-react';
import type {
  Folder,
  FolderFilter,
  Note,
  SubjectFilter,
} from '../../types/note';
import type { SubjectSummary } from '../../utils/subjects';

interface FolderGridProps {
  folders: Folder[];
  notes: Note[];
  archivedCount: number;
  activeFilter: FolderFilter;
  activeSubject?: SubjectFilter;
  subjectSummary?: SubjectSummary;
  scopeLabel?: string;
  onSelectFilter: (filter: FolderFilter) => void;
  onSelectSubject?: (subject: SubjectFilter) => void;
  onCreateFolder: () => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (id: string) => void;
  isRestrictedScope?: boolean;
  onOpenScopePrompt?: () => void;
}

export const FolderGrid: React.FC<FolderGridProps> = ({
  folders,
  notes,
  archivedCount,
  activeFilter,
  activeSubject = 'all',
  subjectSummary,
  scopeLabel,
  onSelectFilter,
  onSelectSubject,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  isRestrictedScope = false,
  onOpenScopePrompt,
}) => {
  const allCount = notes.length;
  const unfiledCount = notes.filter((n) => !n.folderId).length;

  const cardClass = (selected: boolean) =>
    `relative flex flex-col items-start p-4 rounded-2xl border text-left transition-all cursor-pointer ${
      selected
        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
        : 'folio-card-elevated border-[var(--border-color)] hover:border-[var(--accent)]/40'
    }`;

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2
            className="text-lg font-bold text-[var(--text-primary)]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            {isRestrictedScope ? 'Subjects' : 'Folders'}
          </h2>
          {isRestrictedScope && scopeLabel && (
            <p className="text-xs text-[var(--text-muted)]">{scopeLabel}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {onOpenScopePrompt && (
            <button
              type="button"
              onClick={onOpenScopePrompt}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                !isRestrictedScope
                  ? 'bg-[#FEF08A] hover:bg-[#FDE047] text-[#14532D] border-[#16A34A]/45 shadow-xs'
                  : 'border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
              }`}
            >
              {!isRestrictedScope ? (
                <>
                  <GraduationCap className="w-3.5 h-3.5 text-[#15803D]" />
                  <span>Sir Unaib</span>
                </>
              ) : (
                'Switch'
              )}
            </button>
          )}
          {!isRestrictedScope && (
            <button
              type="button"
              onClick={onCreateFolder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[var(--accent)] text-white shadow-xs cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              New Folder
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {isRestrictedScope ? (
          <>
            <button
              type="button"
              onClick={() => onSelectSubject?.('all')}
              className={cardClass(activeSubject === 'all')}
            >
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center mb-2.5">
                <Layers className="w-4 h-4 text-[var(--accent-strong)]" />
              </div>
              <span className="font-semibold text-sm text-[var(--text-primary)]">
                All Subjects
              </span>
              <span className="text-xs text-[var(--text-muted)] mt-0.5">
                {allCount} {allCount === 1 ? 'note' : 'notes'}
              </span>
            </button>

            {subjectSummary?.subjects.map((subj) => (
              <button
                key={subj.name}
                type="button"
                onClick={() => onSelectSubject?.(subj.name)}
                className={cardClass(activeSubject === subj.name)}
              >
                <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center mb-2.5">
                  <BookOpen className="w-4 h-4 text-[var(--accent-strong)]" />
                </div>
                <span className="font-semibold text-sm text-[var(--text-primary)] line-clamp-1">
                  {subj.name}
                </span>
                <span className="text-xs text-[var(--text-muted)] mt-0.5">
                  {subj.count} {subj.count === 1 ? 'note' : 'notes'}
                </span>
              </button>
            ))}

            {(subjectSummary?.unassignedCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => onSelectSubject?.('none')}
                className={cardClass(activeSubject === 'none')}
              >
                <div className="w-8 h-8 rounded-xl bg-[var(--bg-tertiary)] flex items-center justify-center mb-2.5">
                  <Inbox className="w-4 h-4 text-[var(--text-secondary)]" />
                </div>
                <span className="font-semibold text-sm text-[var(--text-primary)]">
                  No Subject
                </span>
                <span className="text-xs text-[var(--text-muted)] mt-0.5">
                  {subjectSummary?.unassignedCount}{' '}
                  {subjectSummary?.unassignedCount === 1 ? 'note' : 'notes'}
                </span>
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onSelectFilter('all')}
              className={cardClass(activeFilter === 'all')}
            >
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center mb-2.5">
                <Layers className="w-4 h-4 text-[var(--accent-strong)]" />
              </div>
              <span className="font-semibold text-sm text-[var(--text-primary)]">All Notes</span>
              <span className="text-xs text-[var(--text-muted)] mt-0.5">{allCount} notes</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectFilter('unfiled')}
              className={cardClass(activeFilter === 'unfiled')}
            >
              <div className="w-8 h-8 rounded-xl bg-[var(--bg-tertiary)] flex items-center justify-center mb-2.5">
                <Inbox className="w-4 h-4 text-[var(--text-secondary)]" />
              </div>
              <span className="font-semibold text-sm text-[var(--text-primary)]">Unfiled</span>
              <span className="text-xs text-[var(--text-muted)] mt-0.5">{unfiledCount} notes</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectFilter('archive')}
              className={cardClass(activeFilter === 'archive')}
            >
              <div className="w-8 h-8 rounded-xl bg-[var(--bg-tertiary)] flex items-center justify-center mb-2.5">
                <Archive className="w-4 h-4 text-[var(--text-secondary)]" />
              </div>
              <span className="font-semibold text-sm text-[var(--text-primary)]">Archive</span>
              <span className="text-xs text-[var(--text-muted)] mt-0.5">{archivedCount} notes</span>
            </button>

            {folders.map((folder) => {
              const count = notes.filter((n) => n.folderId === folder.id).length;
              const isSelected = activeFilter === folder.id;
              return (
                <div
                  key={folder.id}
                  onClick={() => onSelectFilter(folder.id)}
                  className={cardClass(isSelected)}
                >
                  <div className="flex items-center justify-between w-full mb-2.5">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: `${folder.color}20` }}
                    >
                      <FolderIcon
                        className="w-4 h-4"
                        style={{ color: folder.color }}
                      />
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditFolder(folder);
                        }}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"
                        title="Rename folder"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFolder(folder.id);
                        }}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10"
                        title="Delete folder"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <span className="font-semibold text-sm text-[var(--text-primary)] line-clamp-1">
                    {folder.name}
                  </span>
                  <span className="text-xs text-[var(--text-muted)] mt-0.5">{count} notes</span>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
};
