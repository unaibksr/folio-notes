import React from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeftRight,
  BookOpen,
  Check,
  Clock,
  Cloud,
  CloudOff,
  FilePlus2,
  FolderPlus,
  GraduationCap,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Folder,
  FolderFilter,
  Note,
  SubjectFilter,
  SyncStatus,
} from '../../types/note';
import {
  groupNotesBySubject,
  type SubjectSummary,
} from '../../utils/subjects';
import { NoteCard } from '../Notes/NoteCard';
import { SubjectFilterBar } from '../Notes/SubjectFilterBar';

interface SidebarProps {
  notes: Note[];
  totalNotesCount: number;
  folderNotesCount: number;
  folders: Folder[];
  archivedCount: number;
  activeNoteId: string | null;
  activeFilter: FolderFilter;
  activeSubject: SubjectFilter;
  subjectSummary: SubjectSummary;
  searchQuery: string;
  syncStatus: SyncStatus;
  syncError?: string | null;
  onSelectNote: (id: string) => void;
  onCreateNote: () => void;
  onDeleteNote: (id: string) => void;
  onRestoreNote: (id: string) => void;
  onPermanentDeleteNote: (id: string) => void;
  onEmptyArchive: () => void;
  onTogglePin: (id: string, e: React.MouseEvent) => void;
  onChangeFilter: (filter: FolderFilter) => void;
  onChangeSubject: (subject: SubjectFilter) => void;
  onSearchChange: (q: string) => void;
  onCollapse: () => void;
  onOpenCommandPalette: () => void;
  onCreateFolder: () => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (id: string) => void;
  onTriggerSync: () => void;
  isRestrictedScope?: boolean;
  scopeLabel?: string;
  onOpenScopePrompt?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  notes,
  totalNotesCount,
  folderNotesCount,
  folders,
  archivedCount,
  activeNoteId,
  activeFilter,
  activeSubject,
  subjectSummary,
  searchQuery,
  syncStatus,
  syncError,
  onSelectNote,
  onCreateNote,
  onDeleteNote,
  onRestoreNote,
  onPermanentDeleteNote,
  onEmptyArchive,
  onTogglePin,
  onChangeFilter,
  onChangeSubject,
  onSearchChange,
  onCollapse,
  onOpenCommandPalette,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onTriggerSync,
  isRestrictedScope = false,
  scopeLabel,
  onOpenScopePrompt,
}) => {
  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const isArchiveView = activeFilter === 'archive';
  const pinnedNotes = isArchiveView ? [] : notes.filter((n) => n.pinned);
  const unpinnedNotes = isArchiveView ? notes : notes.filter((n) => !n.pinned);
  const unpinnedGroups = groupNotesBySubject(
    unpinnedNotes,
    !isArchiveView && activeSubject === 'all'
  );
  const shortcutLabel =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
      ? '⌘K'
      : 'Ctrl+K';

  const renderSyncBadge = () => {
    if (syncStatus === 'syncing') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-strong)]">
          <RefreshCw className="w-3 h-3 animate-spin" />
          <span>Syncing</span>
        </span>
      );
    }
    if (syncStatus === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
          <Clock className="w-3 h-3" />
          <span>Pending</span>
        </span>
      );
    }
    if (syncStatus === 'offline') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
          <CloudOff className="w-3 h-3" />
          <span>Offline</span>
        </span>
      );
    }
    if (syncStatus === 'error') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400">
          <AlertCircle className="w-3 h-3" />
          <span>Retry</span>
        </span>
      );
    }
    if (syncStatus === 'synced') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          <Check className="w-3 h-3" />
          <span>Synced</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
        <Cloud className="w-3 h-3" />
      </span>
    );
  };

  return (
    <aside className="w-72 lg:w-80 shrink-0 h-full flex flex-col border-r border-[var(--border-color)] bg-[var(--bg-secondary)] select-none">
      {/* Header */}
      <div className="px-4 py-3 flex items-center justify-between border-b border-[var(--border-color)]">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Folio
          </span>
          <button
            type="button"
            onClick={onTriggerSync}
            title={
              syncStatus === 'error' && syncError
                ? `Sync error: ${syncError} (click to retry)`
                : `Sync status: ${syncStatus} (click to sync now)`
            }
            className="px-2 py-0.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)]/70 hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
          >
            {renderSyncBadge()}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {!isRestrictedScope && (
            <button
              type="button"
              onClick={onCreateNote}
              title="New Note (Alt+N)"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90 active:scale-[0.98] transition-all shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCollapse}
            title="Collapse Sidebar"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer hidden md:inline-flex"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="px-3 pt-3 pb-2">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-elevated)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)] transition-all">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search notes, tags…"
            className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="text-[10px] font-medium px-1.5 py-0.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
              title={`Command Palette (${shortcutLabel})`}
            >
              {shortcutLabel}
            </button>
          )}
        </div>
      </div>

      {/* Folder Filter Bar (Teacher) / Subject Bar (Student) */}
      {isRestrictedScope ? (
        <div className="px-3 pb-2.5 border-b border-[var(--border-color)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {scopeLabel || 'Student'}
            </span>
            {onOpenScopePrompt && (
              <button
                type="button"
                onClick={onOpenScopePrompt}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-tertiary)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-colors cursor-pointer"
                title={scopeLabel ? `Current view: ${scopeLabel} (click to switch)` : 'Switch student or workspace'}
                aria-label="Switch student or workspace"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>Switch</span>
              </button>
            )}
          </div>
          {subjectSummary.hasSubjects && (
            <SubjectFilterBar
              summary={subjectSummary}
              activeSubject={activeSubject}
              totalCount={folderNotesCount}
              onChangeSubject={onChangeSubject}
            />
          )}
        </div>
      ) : (
        <>
          <div className="px-3 pb-2.5 border-b border-[var(--border-color)] space-y-2">
            {onOpenScopePrompt && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onOpenScopePrompt}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 transition-colors cursor-pointer bg-[#FEF08A] hover:bg-[#FDE047] text-[#14532D] border border-[#16A34A]/45 shadow-xs"
                  title={scopeLabel ? `Current view: ${scopeLabel} (click to switch)` : 'Switch folder view'}
                >
                  <GraduationCap className="w-3 h-3 text-[#15803D]" />
                  <span>Sir Unaib</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenScopePrompt}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-tertiary)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-colors cursor-pointer"
                  title={scopeLabel ? `Current view: ${scopeLabel} (click to switch)` : 'Switch student or workspace'}
                  aria-label="Switch student or workspace"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>Switch</span>
                </button>
              </div>
            )}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => onChangeFilter('all')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                  activeFilter === 'all'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'bg-[var(--bg-tertiary)]/75 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                }`}
              >
                <span>All</span>
                {totalNotesCount > 0 && (
                  <span
                    className={`text-[10px] px-1 rounded-full ${
                      activeFilter === 'all'
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                    }`}
                  >
                    {totalNotesCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onChangeFilter('unfiled')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                  activeFilter === 'unfiled'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'bg-[var(--bg-tertiary)]/75 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                }`}
              >
                Unfiled
              </button>
              {folders.map((folder) => {
                const isSel = activeFilter === folder.id;
                return (
                  <div
                    key={folder.id}
                    className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                      isSel
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'bg-[var(--bg-tertiary)]/75 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                    }`}
                    onClick={() => onChangeFilter(folder.id)}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: isSel ? '#ffffff' : folder.color }}
                    />
                    <span>{folder.name}</span>
                    {isSel && (
                      <span className="flex items-center gap-0.5 ml-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditFolder(folder);
                          }}
                          className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
                          title="Rename folder"
                        >
                          <Pencil className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteFolder(folder.id);
                          }}
                          className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
                          title="Delete folder"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={onCreateFolder}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] shrink-0 transition-colors cursor-pointer"
                title="New Folder"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChangeFilter('archive')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                  activeFilter === 'archive'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'bg-[var(--bg-tertiary)]/75 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                }`}
                title="Archived notes (auto-deleted after 7 days)"
              >
                <Archive className="w-3 h-3" />
                <span>Archive</span>
                {archivedCount > 0 && (
                  <span
                    className={`text-[10px] px-1 rounded-full ${
                      activeFilter === 'archive'
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                    }`}
                  >
                    {archivedCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Subject Filter Bar */}
          {!isArchiveView && subjectSummary.hasSubjects && (
            <div className="px-3 py-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]/70">
              <SubjectFilterBar
                summary={subjectSummary}
                activeSubject={activeSubject}
                totalCount={folderNotesCount}
                onChangeSubject={onChangeSubject}
              />
            </div>
          )}
        </>
      )}

      {/* Note List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {isArchiveView && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-elevated)]/70 border border-[var(--border-color)] text-[11px] text-[var(--text-muted)]">
            <span>Auto-deleted after 7 days</span>
            {notes.length > 0 && (
              <button
                type="button"
                onClick={onEmptyArchive}
                className="font-medium text-red-600 dark:text-red-400 hover:underline shrink-0 cursor-pointer"
              >
                Empty Archive
              </button>
            )}
          </div>
        )}

        {notes.length === 0 ? (
          <div className="py-14 px-4 text-center flex flex-col items-center">
            <div className="w-10 h-10 rounded-2xl bg-[var(--bg-tertiary)]/70 border border-[var(--border-color)] flex items-center justify-center mb-3 text-[var(--text-muted)]">
              {isArchiveView ? (
                <Archive className="w-4 h-4" />
              ) : (
                <FilePlus2 className="w-4 h-4" />
              )}
            </div>
            <p className="text-xs font-medium text-[var(--text-secondary)] mb-1">
              {searchQuery
                ? 'No matching notes'
                : isArchiveView
                  ? 'Archive is empty'
                  : 'No notes yet'}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] max-w-[180px] leading-relaxed">
              {searchQuery
                ? 'Try a different keyword or tag.'
                : isArchiveView
                  ? 'Deleted notes stay here for 7 days.'
                  : isRestrictedScope
                    ? 'No notes in this folder yet.'
                    : 'Create your first note to start writing and syncing.'}
            </p>
            {!searchQuery && !isArchiveView && !isRestrictedScope && (
              <button
                type="button"
                onClick={onCreateNote}
                className="mt-3.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-strong)] text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Note</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {pinnedNotes.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <Pin className="w-3 h-3" />
                  <span>Pinned</span>
                </div>
                <div className="space-y-2">
                  {pinnedNotes.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      folder={note.folderId ? folderMap.get(note.folderId) : undefined}
                      isActive={note.id === activeNoteId}
                      readOnly={isRestrictedScope}
                      searchQuery={searchQuery}
                      onSelect={onSelectNote}
                      onTogglePin={onTogglePin}
                      onDelete={onDeleteNote}
                    />
                  ))}
                </div>
              </div>
            )}

            {unpinnedNotes.length > 0 && (
              <div className="space-y-3">
                {unpinnedGroups.map((group) => (
                  <div key={group.key} className="space-y-2">
                    {group.label ? (
                      <div className="flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <BookOpen className="w-3 h-3 text-[var(--accent-strong)] shrink-0" />
                          <span className="truncate">{group.label}</span>
                        </span>
                        <span className="shrink-0">{group.notes.length}</span>
                      </div>
                    ) : (
                      pinnedNotes.length > 0 && (
                        <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Notes
                        </div>
                      )
                    )}
                    <div className="space-y-2">
                      {group.notes.map((note) => (
                        <NoteCard
                          key={note.id}
                          note={note}
                          folder={note.folderId ? folderMap.get(note.folderId) : undefined}
                          isActive={note.id === activeNoteId}
                          isArchived={isArchiveView}
                          readOnly={isRestrictedScope}
                          searchQuery={searchQuery}
                          onSelect={onSelectNote}
                          onTogglePin={onTogglePin}
                          onRestore={(id) => onRestoreNote(id)}
                          onDelete={isArchiveView ? onPermanentDeleteNote : onDeleteNote}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
