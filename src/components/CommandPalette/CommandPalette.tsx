import React, { useMemo, useState } from 'react';
import {
  Archive,
  Contrast,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Layers,
  Leaf,
  Moon,
  Plus,
  ScrollText,
  Search,
  Sun,
  RefreshCw,
} from 'lucide-react';
import type { Folder, FolderFilter, Note, ThemeMode } from '../../types/note';
import { stripHtml } from '../../utils/text';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  folders: Folder[];
  theme: ThemeMode;
  onSelectNote: (id: string) => void;
  onSelectFolderFilter: (filter: FolderFilter) => void;
  onCreateNote: () => void;
  onCreateFolder: () => void;
  onSelectTheme: (theme: ThemeMode) => void;
  onTriggerSync: () => void;
  isRestrictedScope?: boolean;
}

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Folders' | 'Notes';
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

const CommandPaletteInner: React.FC<Omit<CommandPaletteProps, 'isOpen'>> = ({
  onClose,
  notes,
  folders,
  theme,
  onSelectNote,
  onSelectFolderFilter,
  onCreateNote,
  onCreateFolder,
  onSelectTheme,
  onTriggerSync,
  isRestrictedScope = false,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    const actions: PaletteItem[] = [
      ...(!isRestrictedScope
        ? [
            {
              id: 'action-new-note',
              group: 'Actions' as const,
              label: 'Create New Note',
              sublabel: 'Start a fresh note (Alt+N)',
              icon: <Plus className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onCreateNote();
                onClose();
              },
            },
            {
              id: 'action-new-folder',
              group: 'Actions' as const,
              label: 'Create New Folder',
              sublabel: 'Organize notes into a color-coded folder',
              icon: <FolderPlus className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onClose();
                onCreateFolder();
              },
            },
          ]
        : []),
      ...(theme !== 'light'
        ? [
            {
              id: 'action-theme-light',
              group: 'Actions' as const,
              label: 'Switch to Editorial Light Theme',
              sublabel: 'Warm alabaster daylight view',
              icon: <Sun className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onSelectTheme('light');
                onClose();
              },
            },
          ]
        : []),
      ...(theme !== 'parchment'
        ? [
            {
              id: 'action-theme-parchment',
              group: 'Actions' as const,
              label: 'Switch to Warm Parchment Theme',
              sublabel: 'Aged yellowish book paper with espresso & terracotta ink',
              icon: <ScrollText className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onSelectTheme('parchment');
                onClose();
              },
            },
          ]
        : []),
      ...(theme !== 'silver'
        ? [
            {
              id: 'action-theme-silver',
              group: 'Actions' as const,
              label: 'Switch to Silver Gray Theme',
              sublabel: 'Cool metallic silver-gray UI with steel-blue accents',
              icon: <Contrast className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onSelectTheme('silver');
                onClose();
              },
            },
          ]
        : []),
      ...(theme !== 'forest'
        ? [
            {
              id: 'action-theme-forest',
              group: 'Actions' as const,
              label: 'Switch to Botanical Dark Theme',
              sublabel: 'Soft charcoal-pine night canvas with sage accents',
              icon: <Leaf className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onSelectTheme('forest');
                onClose();
              },
            },
          ]
        : []),
      ...(theme !== 'dark'
        ? [
            {
              id: 'action-theme-dark',
              group: 'Actions' as const,
              label: 'Switch to AMOLED Dark Theme',
              sublabel: 'True pitch-black #000000 OLED view',
              icon: <Moon className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onSelectTheme('dark');
                onClose();
              },
            },
          ]
        : []),
      {
        id: 'action-sync',
        group: 'Actions',
        label: 'Sync Notes Now',
        sublabel: 'Push offline edits & pull remote updates',
        icon: <RefreshCw className="w-4 h-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          onTriggerSync();
          onClose();
        },
      },
    ];

    for (const act of actions) {
      if (!q || act.label.toLowerCase().includes(q) || (act.sublabel || '').toLowerCase().includes(q)) {
        list.push(act);
      }
    }

    const folderItems: PaletteItem[] = [
      ...(!isRestrictedScope
        ? [
            {
              id: 'folder-all',
              group: 'Folders' as const,
              label: 'Filter: All Notes',
              icon: <Layers className="w-4 h-4 text-[var(--accent-strong)]" />,
              onSelect: () => {
                onSelectFolderFilter('all');
                onClose();
              },
            },
            {
              id: 'folder-unfiled',
              group: 'Folders' as const,
              label: 'Filter: Unfiled Notes',
              icon: <FolderIcon className="w-4 h-4 text-[var(--text-muted)]" />,
              onSelect: () => {
                onSelectFolderFilter('unfiled');
                onClose();
              },
            },
            {
              id: 'folder-archive',
              group: 'Folders' as const,
              label: 'Filter: Archive (Deleted Notes)',
              icon: <Archive className="w-4 h-4 text-[var(--text-muted)]" />,
              onSelect: () => {
                onSelectFolderFilter('archive');
                onClose();
              },
            },
          ]
        : []),
      ...folders.map((f) => ({
        id: `folder-${f.id}`,
        group: 'Folders' as const,
        label: `Folder: ${f.name}`,
        icon: <FolderIcon className="w-4 h-4" style={{ color: f.color }} />,
        onSelect: () => {
          onSelectFolderFilter(f.id);
          onClose();
        },
      })),
    ];

    for (const fi of folderItems) {
      if (!q || fi.label.toLowerCase().includes(q)) {
        list.push(fi);
      }
    }

    for (const n of notes) {
      const title = n.title || 'Untitled Note';
      const plain = stripHtml(n.content);
      if (
        !q ||
        title.toLowerCase().includes(q) ||
        plain.toLowerCase().includes(q)
      ) {
        list.push({
          id: `note-${n.id}`,
          group: 'Notes',
          label: title,
          sublabel: plain.slice(0, 70) || 'Empty note',
          icon: <FileText className="w-4 h-4 text-[var(--text-muted)]" />,
          onSelect: () => {
            onSelectNote(n.id);
            onClose();
          },
        });
      }
    }

    return list.slice(0, 25);
  }, [
    query,
    notes,
    folders,
    theme,
    onCreateNote,
    onCreateFolder,
    onSelectTheme,
    onTriggerSync,
    onSelectFolderFilter,
    onSelectNote,
    onClose,
    isRestrictedScope,
  ]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) =>
        items.length ? (i - 1 + items.length) % items.length : 0
      );
    } else if (e.key === 'Enter' && items[selectedIndex]) {
      e.preventDefault();
      items[selectedIndex].onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[13vh] bg-black/65 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[var(--border-color)] folio-modal-surface overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-[var(--border-color)]">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search notes, folders, or commands…"
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <kbd className="text-[10px] font-medium px-1.5 py-0.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              No matching notes or commands.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onSelect}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                  idx === selectedIndex
                    ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{item.label}</div>
                  {item.sublabel && (
                    <div className="text-xs text-[var(--text-muted)] truncate">
                      {item.sublabel}
                    </div>
                  )}
                </div>
                <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)] shrink-0">
                  {item.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  ...props
}) => {
  if (!isOpen) return null;
  return <CommandPaletteInner {...props} />;
};
