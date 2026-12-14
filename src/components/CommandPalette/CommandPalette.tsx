import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Layers,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
} from 'lucide-react';
import type {
  Folder,
  FolderFilter,
  Note,
  SubjectFilter,
  ThemeMode,
} from '../../types/note';
import { getKnownSubjects } from '../../utils/subjects';
import { stripHtml } from '../../utils/text';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  folders: Folder[];
  theme: ThemeMode;
  onSelectNote: (id: string) => void;
  onSelectFolderFilter: (filter: FolderFilter) => void;
  onSelectSubjectFilter?: (subject: SubjectFilter) => void;
  onCreateNote: () => void;
  onCreateFolder: () => void;
  onSelectTheme: (theme: ThemeMode) => void;
  onTriggerSync: () => void;
  isRestrictedScope?: boolean;
}

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Folders' | 'Subjects' | 'Notes';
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
  onSelectSubjectFilter,
  onCreateNote,
  onCreateFolder,
  onSelectTheme,
  onTriggerSync,
  isRestrictedScope = false,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const listContainerRef = useRef<HTMLDivElement>(null);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const qWithoutHash = q.startsWith('#') ? q.slice(1) : q;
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
              icon: (
                <FolderPlus className="w-4 h-4 text-[var(--accent-strong)]" />
              ),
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
      if (
        !q ||
        act.label.toLowerCase().includes(q) ||
        (act.sublabel || '').toLowerCase().includes(q)
      ) {
        list.push(act);
      }
    }

    const filterItems: PaletteItem[] = isRestrictedScope
      ? [
          {
            id: 'subject-all',
            group: 'Subjects',
            label: 'Filter: All Subjects',
            icon: <Layers className="w-4 h-4 text-[var(--accent-strong)]" />,
            onSelect: () => {
              onSelectSubjectFilter?.('all');
              onClose();
            },
          },
          ...getKnownSubjects(notes).map((subj) => ({
            id: `subject-${subj}`,
            group: 'Subjects' as const,
            label: `Subject: ${subj}`,
            icon: <BookOpen className="w-4 h-4 text-[var(--accent-strong)]" />,
            onSelect: () => {
              onSelectSubjectFilter?.(subj);
              onClose();
            },
          })),
        ]
      : [
          {
            id: 'folder-all',
            group: 'Folders',
            label: 'Filter: All Notes',
            icon: <Layers className="w-4 h-4 text-[var(--accent-strong)]" />,
            onSelect: () => {
              onSelectFolderFilter('all');
              onClose();
            },
          },
          {
            id: 'folder-unfiled',
            group: 'Folders',
            label: 'Filter: Unfiled Notes',
            icon: <FolderIcon className="w-4 h-4 text-[var(--text-muted)]" />,
            onSelect: () => {
              onSelectFolderFilter('unfiled');
              onClose();
            },
          },
          {
            id: 'folder-archive',
            group: 'Folders',
            label: 'Filter: Archive (Deleted Notes)',
            icon: <Archive className="w-4 h-4 text-[var(--text-muted)]" />,
            onSelect: () => {
              onSelectFolderFilter('archive');
              onClose();
            },
          },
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

    for (const fi of filterItems) {
      if (!q || fi.label.toLowerCase().includes(q)) {
        list.push(fi);
      }
    }

    for (const n of notes) {
      const title = n.title || 'Untitled Note';
      const plain = n.plainText ?? stripHtml(n.content);
      const subjectMatch =
        Boolean(qWithoutHash) &&
        Boolean(n.subject?.toLowerCase().includes(qWithoutHash));
      const tagMatch =
        Boolean(qWithoutHash) &&
        n.tags.some((t) => t.toLowerCase().includes(qWithoutHash));
      if (
        !q ||
        title.toLowerCase().includes(q) ||
        plain.toLowerCase().includes(q) ||
        subjectMatch ||
        tagMatch
      ) {
        const subjectPrefix = n.subject ? `${n.subject} · ` : '';
        const tagPrefix =
          n.tags.length > 0
            ? `${n.tags.slice(0, 3).map((t) => `#${t}`).join(' ')} · `
            : '';
        const preview = (n.snippet ?? plain).slice(0, 70) || 'Empty note';
        list.push({
          id: `note-${n.id}`,
          group: 'Notes',
          label: title,
          sublabel: `${subjectPrefix}${tagPrefix}${preview}`,
          icon: <FileText className="w-4 h-4 text-[var(--text-muted)]" />,
          onSelect: () => {
            onSelectNote(n.id);
            onClose();
          },
        });
      }
    }

    return list.slice(0, 30);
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
    onSelectSubjectFilter,
    onSelectNote,
    onClose,
    isRestrictedScope,
  ]);

  // Keep highlighted row visible during ArrowUp/ArrowDown keyboard navigation
  useEffect(() => {
    const container = listContainerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-palette-index="${selectedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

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
            placeholder="Search notes, #tags, folders, or commands…"
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <kbd className="text-[10px] font-medium px-1.5 py-0.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div
          ref={listContainerRef}
          className="max-h-80 overflow-y-auto p-2 space-y-0.5"
        >
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              No matching notes, tags, or commands.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                data-palette-index={idx}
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
                  <div className="text-sm font-medium truncate">
                    {item.label}
                  </div>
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
