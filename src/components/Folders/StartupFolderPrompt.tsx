import React from 'react';
import { BookOpen, Folder as FolderIcon, GraduationCap, X } from 'lucide-react';
import type { Folder, WorkspaceScope } from '../../types/note';

interface StartupFolderPromptProps {
  folders: Folder[];
  currentScope: WorkspaceScope | null;
  canDismiss: boolean;
  onSelectScope: (scope: WorkspaceScope) => void;
  onClose?: () => void;
}

export const StartupFolderPrompt: React.FC<StartupFolderPromptProps> = ({
  folders,
  currentScope,
  canDismiss,
  onSelectScope,
  onClose,
}) => {
  const isTeacherSelected = currentScope?.kind === 'teacher';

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
                Select Folder
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Choose whose workspace you want to open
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
          {/* Teacher (Full Access) */}
          <button
            type="button"
            onClick={() => onSelectScope({ kind: 'teacher' })}
            className={`w-full flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
              isTeacherSelected
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-soft)]'
                : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70 hover:bg-[var(--bg-tertiary)]/80 hover:border-[var(--accent)]/50'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-color)] flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5 text-[var(--accent-strong)]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Teacher
                </span>
                {isTeacherSelected && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-white">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Access and edit all folders and all notes
              </p>
            </div>
          </button>

          {/* Dynamic Folder List (View-Only) */}
          {folders.length > 0 && (
            <div className="pt-1 space-y-2">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Folders (View Only)
              </div>
              {folders.map((folder) => {
                const isSelected =
                  currentScope?.kind === 'folder' && currentScope.folderId === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => onSelectScope({ kind: 'folder', folderId: folder.id })}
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
                      <FolderIcon className="w-5 h-5" style={{ color: folder.color }} />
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
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
