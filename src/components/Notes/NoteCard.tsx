import React, { memo, useMemo, useRef, useState } from 'react';
import { BookOpen, Pin, RotateCcw, Trash2 } from 'lucide-react';
import type { Folder, Note } from '../../types/note';
import { formatArchiveRemaining, formatRelativeTime, stripHtml } from '../../utils/text';
import { HighlightText } from '../Common/HighlightText';

interface NoteCardProps {
  note: Note;
  folder?: Folder;
  isActive: boolean;
  isArchived?: boolean;
  readOnly?: boolean;
  searchQuery: string;
  onSelect: (id: string) => void;
  onTogglePin: (id: string, e: React.MouseEvent) => void;
  onRestore?: (id: string, e: React.MouseEvent) => void;
  onDelete: (id: string) => void;
}

export const NoteCard: React.FC<NoteCardProps> = memo(({
  note,
  folder,
  isActive,
  isArchived = false,
  readOnly = false,
  searchQuery,
  onSelect,
  onTogglePin,
  onRestore,
  onDelete,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const swipingRef = useRef(false);
  const verticalScrollRef = useRef(false);

  const plainSnippet = useMemo(() => {
    if (note.snippet !== undefined) {
      return note.snippet.slice(0, 140) || 'Empty note';
    }
    return stripHtml(note.content).slice(0, 140) || 'Empty note';
  }, [note.snippet, note.content]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isArchived || readOnly) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    swipingRef.current = false;
    verticalScrollRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startXRef.current === null || startYRef.current === null || verticalScrollRef.current) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;
    if (!swipingRef.current && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
      verticalScrollRef.current = true;
      setOffsetX(0);
      return;
    }
    if (dx < -12 && Math.abs(dx) > Math.abs(dy)) {
      swipingRef.current = true;
      setOffsetX(Math.max(dx, -110));
    } else if (dx > 0 && offsetX < 0) {
      setOffsetX(Math.min(0, offsetX + dx));
    }
  };

  const handleTouchEnd = () => {
    if (offsetX < -72) {
      onDelete(note.id);
    }
    setOffsetX(0);
    startXRef.current = null;
    startYRef.current = null;
    verticalScrollRef.current = false;
  };

  return (
    <div className="relative overflow-hidden rounded-xl">
      {/* Swipe-left delete backdrop */}
      {offsetX < 0 && (
        <div className="absolute inset-0 bg-red-600/90 flex items-center justify-end pr-5 text-white rounded-xl">
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <Trash2 className="w-4 h-4" />
            <span>Archive</span>
          </div>
        </div>
      )}

      {/* Card foreground */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (!swipingRef.current) onSelect(note.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(note.id);
          }
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: startXRef.current === null ? 'transform 180ms ease' : 'none',
        }}
        className={`group relative w-full text-left p-3.5 rounded-xl border transition-all duration-150 cursor-pointer ${
          isActive
            ? 'folio-card-elevated border-[var(--accent)]/75 before:content-[""] before:absolute before:left-0 before:top-3 before:bottom-3 before:w-[3px] before:rounded-r-full before:bg-[var(--accent)]'
            : 'bg-[var(--bg-elevated)]/60 dark:bg-[var(--bg-elevated)]/85 hover:bg-[var(--bg-elevated)] border-[var(--border-color)]/80 hover:border-[var(--accent)]/35'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <h3
            className={`font-semibold text-sm line-clamp-1 leading-snug ${
              note.title ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] italic font-normal'
            }`}
          >
            <HighlightText
              text={note.title || 'Untitled Note'}
              query={searchQuery}
            />
          </h3>
          {!readOnly ? (
            <div className="flex items-center gap-0.5 shrink-0 -mr-1 -mt-0.5">
              {isArchived ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRestore?.(note.id, e);
                  }}
                  className="p-1.5 sm:p-1 rounded-md text-[var(--text-muted)] opacity-85 sm:opacity-70 sm:group-hover:opacity-100 hover:text-[var(--accent-strong)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer"
                  title="Restore note"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={(e) => onTogglePin(note.id, e)}
                  className={`p-1.5 sm:p-1 rounded-md transition-all cursor-pointer ${
                    note.pinned
                      ? 'text-[var(--accent-strong)] opacity-100'
                      : 'text-[var(--text-muted)] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]'
                  }`}
                  title={note.pinned ? 'Unpin note' : 'Pin note'}
                >
                  <Pin className={`w-3.5 h-3.5 ${note.pinned ? 'fill-current' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(note.id);
                }}
                className="p-1.5 sm:p-1 rounded-md text-[var(--text-muted)] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:text-red-500 hover:bg-red-500/10 transition-all cursor-pointer inline-flex"
                title={isArchived ? 'Delete permanently' : 'Move to Archive'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            note.pinned && (
              <span className="shrink-0 text-[var(--accent-strong)] p-1" title="Pinned">
                <Pin className="w-3.5 h-3.5 fill-current" />
              </span>
            )
          )}
        </div>

        <p className="mt-1 text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
          <HighlightText text={plainSnippet} query={searchQuery} />
        </p>

        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
            {folder && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--bg-tertiary)]/80 text-[var(--text-secondary)] truncate max-w-[105px]">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: folder.color }}
                />
                <span className="truncate font-medium">{folder.name}</span>
              </span>
            )}
            {note.subject && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--accent-soft)]/70 text-[var(--accent-strong)] truncate max-w-[105px]">
                <BookOpen className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate font-medium">
                  <HighlightText text={note.subject} query={searchQuery} />
                </span>
              </span>
            )}
            {note.tags.slice(0, 2).map((tag) => (
              <span
                key={tag}
                className="px-1.5 py-0.5 rounded-md bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-muted)] truncate max-w-[75px]"
              >
                #{tag}
              </span>
            ))}
            {note.wordCount > 0 && <span className="shrink-0">{note.wordCount}w</span>}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!note.synced && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                title="Pending cloud sync"
              />
            )}
            <span>
              {isArchived
                ? formatArchiveRemaining(note.deletedAt ?? note.updatedAt)
                : formatRelativeTime(note.updatedAt)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});
