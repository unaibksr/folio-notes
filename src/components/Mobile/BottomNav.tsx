import React from 'react';
import { BookOpen, FileText, Folder, Plus, Search } from 'lucide-react';
import type { MobileTab } from '../../types/note';

interface BottomNavProps {
  activeTab: MobileTab;
  onChangeTab: (tab: MobileTab) => void;
  onNewNote: () => void;
  canCreate?: boolean;
  isRestrictedScope?: boolean;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onChangeTab,
  onNewNote,
  canCreate = true,
  isRestrictedScope = false,
}) => {
  const itemClass = (tab: MobileTab) =>
    `flex flex-col items-center justify-center gap-0.5 flex-1 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
      activeTab === tab
        ? 'text-[var(--accent-strong)]'
        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
    }`;

  const pillClass = (tab: MobileTab) =>
    `px-3 py-0.5 rounded-full transition-colors ${
      activeTab === tab ? 'bg-[var(--accent-soft)]' : ''
    }`;

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 min-h-[58px] select-none border-t border-[var(--border-color)] bg-[var(--bg-secondary)]/92 backdrop-blur-xl flex items-center px-2 pb-[env(safe-area-inset-bottom)]">
      <button
        type="button"
        onClick={() => onChangeTab('notes')}
        className={itemClass('notes')}
      >
        <span className={pillClass('notes')}>
          <FileText className="w-4.5 h-4.5" />
        </span>
        <span>Notes</span>
      </button>

      <button
        type="button"
        onClick={() => onChangeTab('folders')}
        className={itemClass('folders')}
      >
        <span className={pillClass('folders')}>
          {isRestrictedScope ? (
            <BookOpen className="w-4.5 h-4.5" />
          ) : (
            <Folder className="w-4.5 h-4.5" />
          )}
        </span>
        <span>{isRestrictedScope ? 'Subjects' : 'Folders'}</span>
      </button>

      {canCreate && (
        <div className="flex-1 flex justify-center">
          <button
            type="button"
            onClick={onNewNote}
            className="w-11 h-11 -mt-4 rounded-full bg-[var(--accent)] text-white shadow-lg flex items-center justify-center active:scale-95 transition-transform cursor-pointer ring-4 ring-[var(--bg-primary)]"
            title="New Note"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => onChangeTab('search')}
        className={itemClass('search')}
      >
        <span className={pillClass('search')}>
          <Search className="w-4.5 h-4.5" />
        </span>
        <span>Search</span>
      </button>
    </nav>
  );
};
