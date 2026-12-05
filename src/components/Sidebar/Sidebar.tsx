import React from 'react';
import {
  Archive,
  Cloud,
  CloudOff,
  FolderPlus,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Folder, FolderFilter, Note, SyncStatus } from '../../types/note';
import { NoteCard } from '../Notes/NoteCard';

interface SidebarProps {
  notes: Note[];
  folders: Folder[];
  archivedCount: number;
  activeNoteId: string | null;
  activeFilter: FolderFilter;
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
  onSearchChange: (q: string) => void;
  onCollapse: () => void;
  onOpenCommandPalette: () => void;
  onCreateFolder: () => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (id: string) => void;
  onTriggerSync: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  notes,
  folders,
  archivedCount,
  activeNoteId,
  activeFilter,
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
  onSearchChange,
  onCollapse,
  onOpenCommandPalette,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onTriggerSync,
}) => {
  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const isArchiveView = activeFilter === 'archive';
  const pinnedNotes = isArchiveView ? [] : notes.filter((n) => n.pinned);
  const unpinnedNotes = isArchiveView ? notes : notes.filter((n) => !n.pinned);
  const shortcutLabel =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
      ? '⌘K'
      : 'Ctrl+K';

  const renderSyncIcon = () => {
    if (syncStatus === 'syncing') {
      return <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent-strong)]" />;
    }
    if (syncStatus === 'offline') {
      return <CloudOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />;
    }
    return (
      <Cloud
        className={`w-3.5 h-3.5 ${
          syncStatus === 'synced'
            ? 'text-emerald-700 dark:text-emerald-400'
            : syncStatus === 'error'
              ? 'text-red-600 dark:text-red-400'
              : 'text-[var(--text-muted)]'
        }`}
      />
    );
  };

  return (
    <aside className="w-72 lg:w-80 shrink-0 h-full flex flex-col border-r border-[var(--border-color)] bg-[var(--bg-secondary)]/80 shadow-[inset_-12px_0_18px_-14px_rgba(120,88,44,0.18)]">
      {/* Header */}
      <div className="px-4 py-3 flex items-center justify-between border-b border-[var(--border-color)]">
        <div className="flex items-center gap-2">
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
            className="p-1 rounded-md hover:bg-[var(--bg-tertiary)] cursor-pointer"
          >
            {renderSyncIcon()}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onCreateNote}
            title="New Note"
            className="p-1.5 rounded-lg bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onCollapse}
            title="Collapse Sidebar"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] cursor-pointer hidden md:inline-flex"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="px-3 pt-3 pb-2">
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] focus-within:border-[var(--accent)]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search notes…"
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
              className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
              title={`Command Palette (${shortcutLabel})`}
            >
              {shortcutLabel}
            </button>
          )}
        </div>
      </div>

      {/* Folder Filter Bar */}
      <div className="px-3 pb-2.5 border-b border-[var(--border-color)]">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onChangeFilter('all')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
              activeFilter === 'all'
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-tertiary)]/70 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => onChangeFilter('unfiled')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
              activeFilter === 'unfiled'
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-tertiary)]/70 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
            }`}
          >
            Unfiled
          </button>
          {folders.map((folder) => {
            const isSel = activeFilter === folder.id;
            return (
              <div
                key={folder.id}
                className={`group flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                  isSel
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-tertiary)]/70 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                }`}
                onClick={() => onChangeFilter(folder.id)}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: isSel ? '#ffffff' : folder.color }}
                />
                <span>{folder.name}</span>
                {isSel && (
                  <span className="flex items-center gap-0.5 ml-1">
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
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] shrink-0 cursor-pointer"
            title="New Folder"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeFilter('archive')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${
              activeFilter === 'archive'
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-tertiary)]/70 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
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
                    : 'bg-[var(--bg-primary)] text-[var(--text-muted)]'
                }`}
              >
                {archivedCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Note List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {isArchiveView && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--bg-tertiary)]/60 border border-[var(--border-color)]/70 text-[11px] text-[var(--text-muted)]">
            <span>Deleted after 7 days</span>
            {notes.length > 0 && (
              <button
                type="button"
                onClick={onEmptyArchive}
                className="font-medium text-red-600 dark:text-red-400 hover:underline shrink-0 cursor-pointer"
              >
                Empty
              </button>
            )}
          </div>
        )}

        {notes.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            {searchQuery
              ? 'No notes match your search.'
              : isArchiveView
                ? 'Archive is empty.'
                : 'No notes in this view yet.'}
          </div>
        ) : (
          <>
            {pinnedNotes.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
              <div className="space-y-2">
                {pinnedNotes.length > 0 && (
                  <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Notes
                  </div>
                )}
                <div className="space-y-2">
                  {unpinnedNotes.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      folder={note.folderId ? folderMap.get(note.folderId) : undefined}
                      isActive={note.id === activeNoteId}
                      isArchived={isArchiveView}
                      searchQuery={searchQuery}
                      onSelect={onSelectNote}
                      onTogglePin={onTogglePin}
                      onRestore={(id) => onRestoreNote(id)}
                      onDelete={isArchiveView ? onPermanentDeleteNote : onDeleteNote}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
