import React from 'react';
import { FileText, Folder, Plus, Search } from 'lucide-react';
import type { MobileTab } from '../../types/note';

interface BottomNavProps {
  activeTab: MobileTab;
  onChangeTab: (tab: MobileTab) => void;
  onNewNote: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onChangeTab,
  onNewNote,
}) => {
  const itemClass = (tab: MobileTab) =>
    `flex flex-col items-center justify-center gap-0.5 flex-1 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
      activeTab === tab
        ? 'text-[var(--accent-strong)]'
        : 'text-[var(--text-muted)]'
    }`;

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 min-h-[56px] select-none border-t border-[var(--border-color)] bg-[var(--bg-primary)]/95 backdrop-blur-md flex items-center px-2 pb-[env(safe-area-inset-bottom)]">
      <button
        type="button"
        onClick={() => onChangeTab('notes')}
        className={itemClass('notes')}
      >
        <FileText className="w-5 h-5" />
        <span>Notes</span>
      </button>

      <button
        type="button"
        onClick={() => onChangeTab('folders')}
        className={itemClass('folders')}
      >
        <Folder className="w-5 h-5" />
        <span>Folders</span>
      </button>

      <div className="flex-1 flex justify-center">
        <button
          type="button"
          onClick={onNewNote}
          className="w-11 h-11 -mt-4 rounded-full bg-[var(--accent)] text-white shadow-lg flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
          title="New Note"
        >
          <Plus className="w-5 h-5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onChangeTab('search')}
        className={itemClass('search')}
      >
        <Search className="w-5 h-5" />
        <span>Search</span>
      </button>
    </nav>
  );
};
