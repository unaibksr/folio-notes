import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  FileText,
  Folder as FolderIcon,
  GraduationCap,
  Layers,
  X,
} from 'lucide-react';
import type {
  Folder,
  Note,
  SubjectFilter,
  WorkspaceScope,
} from '../../types/note';
import { computeSubjectSummary } from '../../utils/subjects';

interface StartupFolderPromptProps {
  folders: Folder[];
  notes: Note[];
  currentScope: WorkspaceScope | null;
  currentSubject: SubjectFilter;
  canDismiss: boolean;
  onSelectScope: (scope: WorkspaceScope, subject?: SubjectFilter) => void;
  onClose?: () => void;
}

export const StartupFolderPrompt: React.FC<StartupFolderPromptProps> = ({
  folders,
  notes,
  currentScope,
  currentSubject,
  canDismiss,
  onSelectScope,
  onClose,
}) => {
  const [pendingFolderId, setPendingFolderId] = useState<string | null>(null);
  const isTeacherSelected = currentScope?.kind === 'teacher';

  const selectedFolder = useMemo(
    () =>
      pendingFolderId
        ? (folders.find((f) => f.id === pendingFolderId) ?? null)
        : null,
    [folders, pendingFolderId]
  );

  const folderNotes = useMemo(
    () =>
      selectedFolder
        ? notes.filter((n) => n.folderId === selectedFolder.id)
        : [],
    [notes, selectedFolder]
  );

  const subjectSummary = useMemo(
    () => computeSubjectSummary(folderNotes),
    [folderNotes]
  );

  const isViewingCurrentFolder =
    selectedFolder !== null &&
    currentScope?.kind === 'folder' &&
    currentScope.folderId === selectedFolder.id;

  const formatNoteCount = (count: number) =>
    `${count} ${count === 1 ? 'note' : 'notes'}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={canDismiss ? onClose : undefined}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--border-color)] folio-modal-surface p-6 shadow-2xl flex flex-col max-h-[85dvh]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="startup-folder-prompt-title"
      >
        {selectedFolder ? (
          <>
            <div className="flex items-start justify-between gap-3 mb-5 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setPendingFolderId(null)}
                  className="w-10 h-10 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]/80 hover:bg-[var(--bg-tertiary)] flex items-center justify-center shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  aria-label="Back to workspace selection"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h2
                    id="startup-folder-prompt-title"
                    className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    Which Subject notes to open?
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                    Select a subject for{' '}
                    <span className="font-semibold text-[var(--text-secondary)]">
                      {selectedFolder.name}
                    </span>
                  </p>
                </div>
              </div>
              {canDismiss && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] cursor-pointer shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="space-y-2.5 overflow-y-auto pr-0.5">
              {/* All Subjects */}
              <button
                type="button"
                onClick={() =>
                  onSelectScope(
                    { kind: 'folder', folderId: selectedFolder.id },
                    'all'
                  )
                }
                className={`w-full flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  isViewingCurrentFolder && currentSubject === 'all'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-soft)]'
                    : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70 hover:bg-[var(--bg-tertiary)]/80 hover:border-[var(--accent)]/50'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/25 flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5 text-[var(--accent-strong)]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      All Subjects
                    </span>
                    {isViewingCurrentFolder && currentSubject === 'all' && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-white shrink-0">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {formatNoteCount(folderNotes.length)} in {selectedFolder.name}
                  </p>
                </div>
              </button>

              {subjectSummary.hasSubjects && (
                <div className="pt-1 space-y-2">
                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Subjects
                  </div>
                  {subjectSummary.subjects.map((subj) => {
                    const isSelected =
                      isViewingCurrentFolder && currentSubject === subj.name;
                    return (
                      <button
                        key={subj.name}
                        type="button"
                        onClick={() =>
                          onSelectScope(
                            { kind: 'folder', folderId: selectedFolder.id },
                            subj.name
                          )
                        }
                        className={`w-full flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-soft)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70 hover:bg-[var(--bg-tertiary)]/80 hover:border-[var(--accent)]/50'
                        }`}
                      >
                        <div
                          className="w-10 h-10 rounded-xl border border-[var(--border-color)] flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: `${selectedFolder.color}18`,
                          }}
                        >
                          <BookOpen
                            className="w-5 h-5"
                            style={{ color: selectedFolder.color }}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {subj.name}
                            </span>
                            {isSelected && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-white shrink-0">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5">
                            {formatNoteCount(subj.count)}
                          </p>
                        </div>
                      </button>
                    );
                  })}

                  {subjectSummary.unassignedCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectScope(
                          { kind: 'folder', folderId: selectedFolder.id },
                          'none'
                        )
                      }
                      className={`w-full flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        isViewingCurrentFolder && currentSubject === 'none'
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-soft)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70 hover:bg-[var(--bg-tertiary)]/80 hover:border-[var(--accent)]/50'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl border border-[var(--border-color)] bg-[var(--bg-tertiary)]/70 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-[var(--text-muted)]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--text-primary)]">
                            No Subject
                          </span>
                          {isViewingCurrentFolder &&
                            currentSubject === 'none' && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-white shrink-0">
                                Active
                              </span>
                            )}
                        </div>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          {formatNoteCount(subjectSummary.unassignedCount)}
                        </p>
                      </div>
                    </button>
                  )}
                </div>
              )}

              {folderNotes.length === 0 && (
                <div className="p-3.5 rounded-xl border border-dashed border-[var(--border-color)] text-center text-xs text-[var(--text-muted)]">
                  No notes published in {selectedFolder.name} yet.
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3 mb-5 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5 text-[var(--accent-strong)]" />
                </div>
                <div>
                  <h2
                    id="startup-folder-prompt-title"
                    className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    Select Workspace
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Choose a view-only class folder or open Sir Unaib
                  </p>
                </div>
              </div>
              {canDismiss && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="space-y-2.5 overflow-y-auto pr-0.5">
              {/* Teacher (Full Access — One Click) */}
              <button
                type="button"
                onClick={() => onSelectScope({ kind: 'teacher' })}
                className={`w-full flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  isTeacherSelected
                    ? 'border-[#15803D] bg-[#FEF08A] ring-2 ring-[#16A34A]/35 shadow-sm'
                    : 'border-[#16A34A]/45 bg-[#FEF9C3] hover:bg-[#FEF08A] hover:border-[#15803D]/70 shadow-xs'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-[#DCFCE7] border border-[#16A34A]/35 flex items-center justify-center shrink-0">
                  <GraduationCap className="w-5 h-5 text-[#15803D]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#14532D]">
                      Sir Unaib
                    </span>
                    {isTeacherSelected && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#15803D] text-[#FEF9C3]">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-[#166534] mt-0.5">
                    Access and edit all folders and all notes
                  </p>
                </div>
              </button>

              {/* Dynamic Folder List (View-Only) */}
              <div className="pt-1 space-y-2">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Class Folders (View Only)
                </div>
                {folders.length === 0 ? (
                  <div className="p-3.5 rounded-xl border border-dashed border-[var(--border-color)] text-center text-xs text-[var(--text-muted)]">
                    No folders published yet. Open Sir Unaib to create folders and notes.
                  </div>
                ) : (
                  folders.map((folder) => {
                    const isSelected =
                      currentScope?.kind === 'folder' &&
                      currentScope.folderId === folder.id;
                    return (
                      <button
                        key={folder.id}
                        type="button"
                        onClick={() => setPendingFolderId(folder.id)}
                        className={`w-full flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-soft)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70 hover:bg-[var(--bg-tertiary)]/80 hover:border-[var(--accent)]/50'
                        }`}
                      >
                        <div
                          className="w-10 h-10 rounded-xl border border-[var(--border-color)] flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${folder.color}18` }}
                        >
                          <FolderIcon
                            className="w-5 h-5"
                            style={{ color: folder.color }}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {folder.name}
                            </span>
                            {isSelected && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-white shrink-0">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                            View notes in {folder.name} only
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
