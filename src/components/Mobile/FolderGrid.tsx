import React from 'react';
import { Archive, Folder as FolderIcon, FolderPlus, Inbox, Layers, Pencil, Trash2 } from 'lucide-react';
import type { Folder, FolderFilter, Note } from '../../types/note';

interface FolderGridProps {
  folders: Folder[];
  notes: Note[];
  archivedCount: number;
  activeFilter: FolderFilter;
  onSelectFilter: (filter: FolderFilter) => void;
  onCreateFolder: () => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (id: string) => void;
}

export const FolderGrid: React.FC<FolderGridProps> = ({
  folders,
  notes,
  archivedCount,
  activeFilter,
  onSelectFilter,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
}) => {
  const allCount = notes.length;
  const unfiledCount = notes.filter((n) => !n.folderId).length;

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Folders</h2>
        <button
          type="button"
          onClick={onCreateFolder}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--accent)] text-white cursor-pointer"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          New Folder
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onSelectFilter('all')}
          className={`flex flex-col items-start p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
            activeFilter === 'all'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
              : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70'
          }`}
        >
          <Layers className="w-5 h-5 text-[var(--accent-strong)] mb-2" />
          <span className="font-semibold text-sm text-[var(--text-primary)]">All Notes</span>
          <span className="text-xs text-[var(--text-muted)] mt-0.5">{allCount} notes</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectFilter('unfiled')}
          className={`flex flex-col items-start p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
            activeFilter === 'unfiled'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
              : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70'
          }`}
        >
          <Inbox className="w-5 h-5 text-[var(--text-muted)] mb-2" />
          <span className="font-semibold text-sm text-[var(--text-primary)]">Unfiled</span>
          <span className="text-xs text-[var(--text-muted)] mt-0.5">{unfiledCount} notes</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectFilter('archive')}
          className={`flex flex-col items-start p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
            activeFilter === 'archive'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
              : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70'
          }`}
        >
          <Archive className="w-5 h-5 text-[var(--text-muted)] mb-2" />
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
              className={`relative flex flex-col items-start p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-color)] bg-[var(--bg-secondary)]/70'
              }`}
            >
              <div className="flex items-center justify-between w-full mb-2">
                <FolderIcon
                  className="w-5 h-5"
                  style={{ color: folder.color }}
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditFolder(folder);
                    }}
                    className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
                    className="p-1 rounded-md text-[var(--text-muted)] hover:text-red-500"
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
      </div>
    </div>
  );
};
