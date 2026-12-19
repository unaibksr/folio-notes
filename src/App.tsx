import React, {
  Suspense,
  lazy,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  Clock,
  Cloud,
  CloudOff,
  Folder as FolderIcon,
  FolderPlus,
  GraduationCap,
  Maximize2,
  Moon,
  PanelLeftOpen,
  Pin,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sun,
  Tag,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  FolderFilter,
  MobileTab,
  SubjectFilter,
  ThemeMode,
  WorkspaceScope,
} from './types/note';
import {
  computeSubjectSummary,
  filterNotesBySubject,
  getKnownSubjects,
  groupNotesBySubject,
} from './utils/subjects';
import {
  formatArchiveRemaining,
  formatRelativeTime,
  stripHtml,
} from './utils/text';
import { Sidebar } from './components/Sidebar/Sidebar';
import type { RobotHelperHandle } from './components/AI/RobotHelper';
import { useAppearance } from './hooks/useAppearance';
import { useBackHandler } from './hooks/useBackHandler';
import { useFolders } from './hooks/useFolders';
import { useNotes } from './hooks/useNotes';
import { useSync } from './hooks/useSync';
import {
  RichTextEditor,
  type RichTextEditorHandle,
} from './components/Editor/RichTextEditor';
import { FolderModal } from './components/Folders/FolderModal';
import { StartupFolderPrompt } from './components/Folders/StartupFolderPrompt';
import { FolderGrid } from './components/Mobile/FolderGrid';
import { BottomNav } from './components/Mobile/BottomNav';
import { NoteCard } from './components/Notes/NoteCard';
import { SubjectFilterBar } from './components/Notes/SubjectFilterBar';
import { SubjectSelector } from './components/Notes/SubjectSelector';
import {
  ConfirmDialog,
  type ConfirmDialogConfig,
} from './components/Common/ConfirmDialog';
import {
  FontSizeControls,
} from './components/Common/FontSizeControls';

const LazyRobotHelper = lazy(() =>
  import('./components/AI/RobotHelper').then((m) => ({
    default: m.RobotHelper,
  }))
);

const LazyCommandPalette = lazy(() =>
  import('./components/CommandPalette/CommandPalette').then((m) => ({
    default: m.CommandPalette,
  }))
);

const WORKSPACE_SCOPE_STORAGE_KEY = 'folio-workspace-scope';
const WORKSPACE_SUBJECT_STORAGE_KEY = 'folio-workspace-subject';

function loadInitialWorkspaceScope(): WorkspaceScope | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(WORKSPACE_SCOPE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      'kind' in parsed &&
      parsed.kind === 'teacher'
    ) {
      return { kind: 'teacher' };
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      'kind' in parsed &&
      parsed.kind === 'folder' &&
      'folderId' in parsed &&
      typeof parsed.folderId === 'string' &&
      parsed.folderId.trim().length > 0
    ) {
      return { kind: 'folder', folderId: parsed.folderId };
    }
    return null;
  } catch {
    return null;
  }
}

function loadInitialSubject(): SubjectFilter {
  if (typeof window === 'undefined') return 'all';
  try {
    const saved = window.sessionStorage.getItem(WORKSPACE_SUBJECT_STORAGE_KEY);
    return saved && saved.length > 0 ? saved : 'all';
  } catch {
    return 'all';
  }
}

function readUrlDeepLink(): { folderId: string | null; noteId: string | null } {
  if (typeof window === 'undefined') {
    return { folderId: null, noteId: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    return {
      folderId: params.get('folder')?.trim() || null,
      noteId: params.get('note')?.trim() || null,
    };
  } catch {
    return { folderId: null, noteId: null };
  }
}

export function App() {
  const initialDeepLink = useMemo(() => readUrlDeepLink(), []);
  const initialScope = useMemo(() => loadInitialWorkspaceScope(), []);

  const [activeFilter, setActiveFilter] = useState<FolderFilter>('all');
  const [activeSubject, setActiveSubject] = useState<SubjectFilter>(
    loadInitialSubject
  );
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] =
    useState<ConfirmDialogConfig | null>(null);

  const [workspaceScope, setWorkspaceScope] = useState<WorkspaceScope | null>(
    initialScope
  );
  const [scopePromptOpen, setScopePromptOpen] = useState(initialScope === null);

  // Mobile stack navigation
  const [mobileTab, setMobileTab] = useState<MobileTab>('notes');
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');

  const editorHandleRef = useRef<RichTextEditorHandle>(null);
  const robotHelperRef = useRef<RobotHelperHandle>(null);

  const {
    theme,
    setTheme,
    themeButtonTitle,
    handleCycleTheme,
    fontScale,
    handleDecreaseFontSize,
    handleResetFontSize,
    handleIncreaseFontSize,
    highlightColons,
    highlightQuotes,
    toggleHighlightColons,
    toggleHighlightQuotes,
  } = useAppearance();

  const {
    notes,
    archivedNotes,
    folders,
    activeNoteId,
    setActiveNoteId,
    notesRef,
    activeNoteIdRef,
    undoToast,
    setUndoToast,
    bindMutationContext,
    flushPendingSave,
    reloadFromDb,
    handleSelectNote,
    handleCreateNote,
    handleUpdateActiveNote,
    handleDeleteNote,
    handleUndoDelete,
    handleRestoreNote,
    handlePermanentDeleteNote,
    handleEmptyArchive,
    handleTogglePin,
  } = useNotes({
    initialNoteId: initialDeepLink.noteId,
    editorHandleRef,
    setConfirmDialog,
    setMobileEditorOpen,
  });

  const handleInitialNotesLoaded = useCallback(
    (loadedNotes: typeof notes) => {
      if (loadedNotes.length > 0) {
        setActiveNoteId((prev) => prev ?? loadedNotes[0].id);
      }
    },
    [setActiveNoteId]
  );

  const {
    syncStatus,
    syncError,
    handleManualSync,
    scheduleBackgroundSync,
    flushAndSyncSoon,
  } = useSync({
    flushPendingSave,
    reloadFromDb,
    notesRef,
    activeNoteIdRef,
    onInitialNotesLoaded: handleInitialNotesLoaded,
  });

  const renderThemeIcon = (mode: ThemeMode) => {
    if (mode === 'dark') return <Moon className="w-4 h-4" />;
    return <Sun className="w-4 h-4" />;
  };

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('fullscreen-mode', isFullscreen);
    return () => {
      root.classList.remove('fullscreen-mode');
    };
  }, [isFullscreen]);

  const scopedFolder = useMemo(() => {
    if (workspaceScope?.kind !== 'folder') return null;
    return folders.find((f) => f.id === workspaceScope.folderId) ?? null;
  }, [folders, workspaceScope]);

  const isRestrictedScope = workspaceScope?.kind === 'folder';

  const canEditNotes = workspaceScope?.kind === 'teacher';

  const scopeLabel =
    workspaceScope?.kind === 'teacher'
      ? 'Sir Unaib'
      : workspaceScope?.kind === 'folder'
        ? (scopedFolder?.name ?? 'Folder')
        : '';

  const visibleFolders = useMemo(() => {
    if (canEditNotes) return folders;
    if (isRestrictedScope) return scopedFolder ? [scopedFolder] : [];
    return [];
  }, [canEditNotes, isRestrictedScope, folders, scopedFolder]);

  const visibleNotes = useMemo(() => {
    if (canEditNotes) return notes;
    if (isRestrictedScope) {
      return scopedFolder
        ? notes.filter((n) => n.folderId === scopedFolder.id)
        : [];
    }
    return [];
  }, [canEditNotes, isRestrictedScope, notes, scopedFolder]);

  const visibleArchivedNotes = useMemo(() => {
    if (canEditNotes) return archivedNotes;
    if (isRestrictedScope) {
      return scopedFolder
        ? archivedNotes.filter((n) => n.folderId === scopedFolder.id)
        : [];
    }
    return [];
  }, [canEditNotes, isRestrictedScope, archivedNotes, scopedFolder]);

  const effectiveFilter: FolderFilter = isRestrictedScope
    ? (scopedFolder?.id ?? '__restricted_empty__')
    : activeFilter;

  const allKnownSubjects = useMemo(() => getKnownSubjects(notes), [notes]);

  const notesInCurrentFolder = useMemo(() => {
    const source =
      effectiveFilter === 'archive' ? visibleArchivedNotes : visibleNotes;
    return source.filter((n) => {
      if (effectiveFilter === '__restricted_empty__') return false;
      if (effectiveFilter === 'unfiled' && n.folderId !== null) return false;
      if (
        effectiveFilter !== 'all' &&
        effectiveFilter !== 'unfiled' &&
        effectiveFilter !== 'archive' &&
        n.folderId !== effectiveFilter
      ) {
        return false;
      }
      return true;
    });
  }, [visibleNotes, visibleArchivedNotes, effectiveFilter]);

  const subjectSummary = useMemo(
    () =>
      effectiveFilter === 'archive'
        ? { subjects: [], unassignedCount: 0, hasSubjects: false }
        : computeSubjectSummary(notesInCurrentFolder),
    [effectiveFilter, notesInCurrentFolder]
  );

  const resolvedActiveSubject: SubjectFilter = useMemo(() => {
    if (effectiveFilter === 'archive' || activeSubject === 'all') return 'all';
    if (activeSubject === 'none') {
      return subjectSummary.unassignedCount > 0 ? 'none' : 'all';
    }
    return subjectSummary.subjects.some((s) => s.name === activeSubject)
      ? activeSubject
      : 'all';
  }, [effectiveFilter, activeSubject, subjectSummary]);

  useEffect(() => {
    bindMutationContext({
      canEditNotes,
      activeFilter,
      setActiveFilter,
      effectiveFilter,
      resolvedActiveSubject,
      scheduleBackgroundSync,
    });
  }, [
    bindMutationContext,
    canEditNotes,
    activeFilter,
    effectiveFilter,
    resolvedActiveSubject,
    scheduleBackgroundSync,
  ]);

  const folderMap = useMemo(
    () => new Map(folders.map((f) => [f.id, f])),
    [folders]
  );

  const {
    folderModal,
    setFolderModal,
    handleSaveFolder,
    handleDeleteFolder,
  } = useFolders({
    canEditNotes,
    activeFilter,
    setActiveFilter,
    folderMap,
    notesRef,
    flushPendingSave,
    reloadFromDb,
    scheduleBackgroundSync,
    setConfirmDialog,
  });

  useBackHandler(!mobileEditorOpen && mobileTab !== 'notes', () =>
    setMobileTab('notes')
  );
  useBackHandler(
    !mobileEditorOpen &&
      mobileTab === 'notes' &&
      !scopePromptOpen &&
      workspaceScope?.kind !== 'folder' &&
      activeFilter !== 'all',
    () => setActiveFilter('all')
  );
  useBackHandler(mobileEditorOpen, () => setMobileEditorOpen(false));
  useBackHandler(isFullscreen, () => setIsFullscreen(false));
  useBackHandler(isPaletteOpen, () => setIsPaletteOpen(false));
  useBackHandler(folderModal.open, () => setFolderModal({ open: false }));

  // Global shortcuts: Ctrl/Cmd + K for Command Palette, Escape to exit Fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      } else if (
        e.key === 'Escape' &&
        isFullscreen &&
        !isPaletteOpen &&
        !folderModal.open
      ) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, isPaletteOpen, folderModal.open]);

  // Global shortcut: Alt+N for quick New Note
  useEffect(() => {
    const handleNewNoteShortcut = (e: KeyboardEvent) => {
      if (
        canEditNotes &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.key.toLowerCase() === 'n'
      ) {
        e.preventDefault();
        void handleCreateNote();
      }
    };
    window.addEventListener('keydown', handleNewNoteShortcut);
    return () => window.removeEventListener('keydown', handleNewNoteShortcut);
  }, [handleCreateNote, canEditNotes]);

  const filteredNotes = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const qWithoutHash = q.startsWith('#') ? q.slice(1) : q;
    const bySubject =
      effectiveFilter === 'archive'
        ? notesInCurrentFolder
        : filterNotesBySubject(notesInCurrentFolder, resolvedActiveSubject);

    if (!q) return bySubject;
    return bySubject.filter((n) => {
      const titleMatch = n.title.toLowerCase().includes(q);
      const plain = (n.plainText ?? stripHtml(n.content)).toLowerCase();
      const contentMatch = plain.includes(q);
      const subjectMatch =
        Boolean(qWithoutHash) &&
        Boolean(n.subject?.toLowerCase().includes(qWithoutHash));
      const tagMatch =
        Boolean(qWithoutHash) &&
        n.tags.some((t) => t.toLowerCase().includes(qWithoutHash));
      return titleMatch || contentMatch || subjectMatch || tagMatch;
    });
  }, [
    notesInCurrentFolder,
    effectiveFilter,
    resolvedActiveSubject,
    deferredSearchQuery,
  ]);

  const mobileSubjectGroups = useMemo(
    () =>
      groupNotesBySubject(
        filteredNotes,
        effectiveFilter !== 'archive' && resolvedActiveSubject === 'all'
      ),
    [filteredNotes, effectiveFilter, resolvedActiveSubject]
  );

  const activeNote = useMemo(() => {
    const matched =
      visibleNotes.find((n) => n.id === activeNoteId) ||
      (!isRestrictedScope
        ? visibleArchivedNotes.find((n) => n.id === activeNoteId)
        : undefined);
    return matched || visibleNotes[0] || null;
  }, [visibleNotes, visibleArchivedNotes, activeNoteId, isRestrictedScope]);

  const isNoteReadOnly = !canEditNotes || Boolean(activeNote?.deleted);
  const resolvedActiveNoteId = activeNote?.id ?? null;

  useEffect(() => {
    activeNoteIdRef.current = resolvedActiveNoteId;
  }, [resolvedActiveNoteId, activeNoteIdRef]);

  // Keep browser URL query parameters (?folder=...&note=...) synced for shareable deep links
  useEffect(() => {
    if (typeof window === 'undefined' || !workspaceScope) return;
    const params = new URLSearchParams();
    if (workspaceScope.kind === 'folder') {
      params.set('folder', workspaceScope.folderId);
    } else if (activeNote?.folderId) {
      params.set('folder', activeNote.folderId);
    }
    if (resolvedActiveNoteId) {
      params.set('note', resolvedActiveNoteId);
    }
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    const curUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== curUrl) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [workspaceScope, activeNote?.folderId, resolvedActiveNoteId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (workspaceScope) {
        window.sessionStorage.setItem(
          WORKSPACE_SCOPE_STORAGE_KEY,
          JSON.stringify(workspaceScope)
        );
      } else {
        window.sessionStorage.removeItem(WORKSPACE_SCOPE_STORAGE_KEY);
      }
      window.sessionStorage.setItem(WORKSPACE_SUBJECT_STORAGE_KEY, activeSubject);
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [workspaceScope, activeSubject]);

  const handleChangeFilter = useCallback((filter: FolderFilter) => {
    setActiveFilter(filter);
    setActiveSubject('all');
  }, []);

  const handleSelectScope = useCallback(
    async (scope: WorkspaceScope, subject: SubjectFilter = 'all') => {
      await flushPendingSave();
      setWorkspaceScope(scope);
      setScopePromptOpen(false);
      setSearchQuery('');
      setActiveSubject(subject);
      setMobileEditorOpen(false);
      if (scope.kind === 'teacher') {
        setActiveFilter('all');
      } else {
        setMobileTab('notes');
        const folderNotes = notesRef.current.filter(
          (n) => n.folderId === scope.folderId
        );
        const matchingNotes = filterNotesBySubject(folderNotes, subject);
        const nextNoteId = matchingNotes[0]?.id ?? null;
        activeNoteIdRef.current = nextNoteId;
        setActiveNoteId(nextNoteId);
      }
    },
    [flushPendingSave, notesRef, activeNoteIdRef, setActiveNoteId]
  );

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!canEditNotes) return;
    if (
      (e.key === 'Enter' || e.key === ',') &&
      tagInput.trim() &&
      activeNote
    ) {
      e.preventDefault();
      const clean = tagInput.trim().replace(/^[#,]+|,$/g, '').trim();
      if (clean && !activeNote.tags.includes(clean)) {
        handleUpdateActiveNote({ tags: [...activeNote.tags, clean] });
      }
      setTagInput('');
    }
  };

  const handleRemoveTag = (tag: string) => {
    if (!canEditNotes || !activeNote) return;
    handleUpdateActiveNote({
      tags: activeNote.tags.filter((t) => t !== tag),
    });
  };

  return (
    <div className="h-dvh w-full overflow-hidden flex book-paper-bg text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      {!isFullscreen && !sidebarCollapsed && (
        <div className="hidden md:flex h-full no-print">
          <Sidebar
            notes={filteredNotes}
            totalNotesCount={visibleNotes.length}
            folderNotesCount={notesInCurrentFolder.length}
            folders={visibleFolders}
            archivedCount={visibleArchivedNotes.length}
            activeNoteId={resolvedActiveNoteId}
            activeFilter={effectiveFilter}
            activeSubject={resolvedActiveSubject}
            subjectSummary={subjectSummary}
            searchQuery={searchQuery}
            syncStatus={syncStatus}
            syncError={syncError}
            onSelectNote={handleSelectNote}
            onCreateNote={handleCreateNote}
            onDeleteNote={handleDeleteNote}
            onRestoreNote={handleRestoreNote}
            onPermanentDeleteNote={handlePermanentDeleteNote}
            onEmptyArchive={handleEmptyArchive}
            onTogglePin={handleTogglePin}
            onChangeFilter={handleChangeFilter}
            onChangeSubject={setActiveSubject}
            onSearchChange={setSearchQuery}
            onCollapse={() => setSidebarCollapsed(true)}
            onOpenCommandPalette={() => setIsPaletteOpen(true)}
            onCreateFolder={() => setFolderModal({ open: true })}
            onEditFolder={(folder) =>
              setFolderModal({ open: true, editing: folder })
            }
            onDeleteFolder={handleDeleteFolder}
            onTriggerSync={handleManualSync}
            isRestrictedScope={isRestrictedScope || !canEditNotes}
            scopeLabel={scopeLabel}
            onOpenScopePrompt={() => setScopePromptOpen(true)}
          />
        </div>
      )}

      {/* Mobile Stack Navigation (List / Folders / Search) */}
      {!mobileEditorOpen && (
        <div className="flex md:hidden flex-col flex-1 min-w-0 h-full pb-[calc(4.25rem+env(safe-area-inset-bottom))] no-print">
          <header className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]/90 backdrop-blur-md flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className="text-lg font-bold tracking-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Folio
              </span>
              <button
                type="button"
                onClick={handleManualSync}
                title={
                  syncStatus === 'error' && syncError
                    ? `Sync error: ${syncError} (tap to retry)`
                    : `Sync status: ${syncStatus}`
                }
                className="p-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)]/80 hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                {syncStatus === 'syncing' ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent-strong)]" />
                ) : syncStatus === 'pending' ? (
                  <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                ) : syncStatus === 'offline' ? (
                  <CloudOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                ) : (
                  <Cloud
                    className={`w-3.5 h-3.5 ${
                      syncStatus === 'synced'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : syncStatus === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-[var(--text-muted)]'
                    }`}
                  />
                )}
              </button>
              {canEditNotes && (
                <button
                  type="button"
                  onClick={() => setScopePromptOpen(true)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF08A] hover:bg-[#FDE047] text-[#14532D] border border-[#16A34A]/45 text-[11px] font-semibold shadow-xs transition-colors cursor-pointer"
                  title="Current view: Sir Unaib (tap to switch)"
                >
                  <GraduationCap className="w-3 h-3 text-[#15803D]" />
                  <span>Sir Unaib</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <FontSizeControls
                scale={fontScale}
                onDecrease={handleDecreaseFontSize}
                onReset={handleResetFontSize}
                onIncrease={handleIncreaseFontSize}
              />
              <button
                type="button"
                onClick={handleCycleTheme}
                className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                title={themeButtonTitle}
                aria-label={themeButtonTitle}
              >
                {renderThemeIcon(theme)}
              </button>
              <button
                type="button"
                onClick={() => setScopePromptOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title={
                  scopeLabel
                    ? `Current view: ${scopeLabel} (tap to switch)`
                    : 'Switch student or workspace'
                }
                aria-label="Switch student or workspace"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Switch</span>
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto">
            {mobileTab === 'folders' ? (
              <FolderGrid
                folders={visibleFolders}
                notes={visibleNotes}
                archivedCount={visibleArchivedNotes.length}
                activeFilter={effectiveFilter}
                activeSubject={resolvedActiveSubject}
                subjectSummary={subjectSummary}
                scopeLabel={scopeLabel}
                onSelectFilter={(filter) => {
                  handleChangeFilter(filter);
                  setMobileTab('notes');
                }}
                onSelectSubject={(subject) => {
                  setActiveSubject(subject);
                  setMobileTab('notes');
                }}
                onCreateFolder={() => setFolderModal({ open: true })}
                onEditFolder={(folder) =>
                  setFolderModal({ open: true, editing: folder })
                }
                onDeleteFolder={handleDeleteFolder}
                isRestrictedScope={isRestrictedScope || !canEditNotes}
                onOpenScopePrompt={() => setScopePromptOpen(true)}
              />
            ) : (
              <div className="p-3 space-y-3">
                {mobileTab === 'search' && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]">
                    <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    <input
                      type="text"
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search titles, content, #tags…"
                      className="w-full bg-transparent text-base md:text-sm outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="p-1 text-[var(--text-muted)]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}

                {!isRestrictedScope &&
                  canEditNotes &&
                  effectiveFilter !== 'all' &&
                  mobileTab === 'notes' && (
                    <div className="flex items-center justify-between px-1 text-xs text-[var(--text-muted)]">
                      <span>
                        Filtered by:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {effectiveFilter === 'unfiled'
                            ? 'Unfiled'
                            : effectiveFilter === 'archive'
                              ? 'Archive (7-day retention)'
                              : folderMap.get(effectiveFilter)?.name || 'Folder'}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveFilter('all')}
                        className="text-[var(--accent-strong)] font-medium"
                      >
                        Show All
                      </button>
                    </div>
                  )}

                {effectiveFilter !== 'archive' && subjectSummary.hasSubjects && (
                  <SubjectFilterBar
                    summary={subjectSummary}
                    activeSubject={resolvedActiveSubject}
                    totalCount={notesInCurrentFolder.length}
                    onChangeSubject={setActiveSubject}
                  />
                )}

                {filteredNotes.length === 0 ? (
                  <div className="py-16 px-6 text-center flex flex-col items-center">
                    <div className="w-12 h-12 rounded-2xl folio-card-elevated border border-[var(--border-color)] flex items-center justify-center mb-3 text-[var(--accent-strong)]">
                      {activeFilter === 'archive' ? (
                        <Archive className="w-5 h-5 text-[var(--text-muted)]" />
                      ) : (
                        <BookOpen className="w-5 h-5" />
                      )}
                    </div>
                    <p
                      className="text-base font-semibold text-[var(--text-primary)] mb-1"
                      style={{ fontFamily: 'var(--font-serif)' }}
                    >
                      {activeFilter === 'archive'
                        ? 'Archive is empty'
                        : 'Your Folio is ready'}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] max-w-[230px] leading-relaxed mb-4">
                      {activeFilter === 'archive'
                        ? 'Deleted notes remain here for 7 days before permanent removal.'
                        : canEditNotes
                          ? 'Capture rich notes, Markdown, equations, and Urdu/RTL prose synced instantly across devices.'
                          : 'No notes in this folder yet.'}
                    </p>
                    {activeFilter !== 'archive' && canEditNotes && (
                      <button
                        type="button"
                        onClick={handleCreateNote}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium shadow-xs cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Create First Note</span>
                      </button>
                    )}
                  </div>
                ) : (
                  mobileSubjectGroups.map((group) => (
                    <div key={group.key} className="space-y-2">
                      {group.label && (
                        <div className="flex items-center justify-between px-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <BookOpen className="w-3 h-3 text-[var(--accent-strong)]" />
                            <span>{group.label}</span>
                          </span>
                          <span>{group.notes.length}</span>
                        </div>
                      )}
                      {group.notes.map((note) => (
                        <NoteCard
                          key={note.id}
                          note={note}
                          folder={
                            note.folderId
                              ? folderMap.get(note.folderId)
                              : undefined
                          }
                          isActive={note.id === resolvedActiveNoteId}
                          isArchived={activeFilter === 'archive'}
                          readOnly={!canEditNotes}
                          searchQuery={searchQuery}
                          onSelect={(id) => {
                            void handleSelectNote(id);
                            setMobileEditorOpen(true);
                          }}
                          onTogglePin={handleTogglePin}
                          onRestore={(id) => void handleRestoreNote(id)}
                          onDelete={
                            activeFilter === 'archive'
                              ? handlePermanentDeleteNote
                              : handleDeleteNote
                          }
                        />
                      ))}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <BottomNav
            activeTab={mobileTab}
            onChangeTab={setMobileTab}
            onNewNote={handleCreateNote}
            canCreate={canEditNotes}
            isRestrictedScope={isRestrictedScope || !canEditNotes}
          />
        </div>
      )}

      {/* Main Editor Pane */}
      <main
        className={`relative flex-1 flex flex-col min-w-0 h-full ${
          mobileEditorOpen ? 'flex' : 'hidden md:flex'
        }`}
      >
        {activeNote ? (
          <>
            {/* Top Note Header */}
            {!isFullscreen && (
              <div className="px-3 sm:px-6 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-primary)]/85 backdrop-blur-md no-print">
                <div className="flex items-center flex-wrap gap-1.5 sm:gap-2 min-w-0 flex-1">
                  {sidebarCollapsed && (
                    <button
                      type="button"
                      onClick={() => setSidebarCollapsed(false)}
                      className="hidden md:inline-flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                      title="Expand Sidebar"
                    >
                      <PanelLeftOpen className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsFullscreen(false);
                      setMobileEditorOpen(false);
                    }}
                    className="md:hidden p-2 -ml-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
                    title="Back to Notes"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  {/* Folder selector pill */}
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)]/80 hover:bg-[var(--bg-tertiary)]/70 transition-colors text-xs text-[var(--text-muted)] min-w-0">
                    {activeNote.folderId &&
                    folderMap.get(activeNote.folderId) ? (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: folderMap.get(activeNote.folderId)
                            ?.color,
                        }}
                      />
                    ) : (
                      <FolderIcon className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {!canEditNotes ? (
                      <span className="text-xs font-medium text-[var(--text-secondary)] max-w-[150px] sm:max-w-xs truncate">
                        {(activeNote.folderId &&
                          folderMap.get(activeNote.folderId)?.name) ||
                          scopeLabel ||
                          'Unfiled'}
                      </span>
                    ) : (
                      <select
                        value={activeNote.folderId || ''}
                        disabled={activeNote.deleted}
                        aria-label="Student Folder"
                        onChange={(e) =>
                          handleUpdateActiveNote({
                            folderId: e.target.value || null,
                          })
                        }
                        className="bg-transparent text-xs font-medium text-[var(--text-secondary)] outline-none cursor-pointer disabled:cursor-default disabled:opacity-70 max-w-[120px] sm:max-w-xs truncate"
                      >
                        <option
                          value=""
                          className="bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        >
                          Unfiled
                        </option>
                        {folders.map((f) => (
                          <option
                            key={f.id}
                            value={f.id}
                            className="bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          >
                            {f.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Subject selector pill */}
                  <SubjectSelector
                    key={activeNote.id}
                    value={activeNote.subject}
                    subjects={allKnownSubjects}
                    readOnly={!canEditNotes}
                    disabled={activeNote.deleted}
                    onChange={(subject) =>
                      handleUpdateActiveNote({ subject })
                    }
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <FontSizeControls
                    scale={fontScale}
                    onDecrease={handleDecreaseFontSize}
                    onReset={handleResetFontSize}
                    onIncrease={handleIncreaseFontSize}
                  />
                  <button
                    type="button"
                    onClick={handleCycleTheme}
                    className="p-2 md:p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                    title={themeButtonTitle}
                    aria-label={themeButtonTitle}
                  >
                    {renderThemeIcon(theme)}
                  </button>
                  {sidebarCollapsed && (
                    <button
                      type="button"
                      onClick={() => setScopePromptOpen(true)}
                      className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      title={
                        scopeLabel
                          ? `Current view: ${scopeLabel} (click to switch)`
                          : 'Switch student or workspace'
                      }
                      aria-label="Switch student or workspace"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>Switch</span>
                    </button>
                  )}
                  {!canEditNotes ? (
                    <>
                      <span className="px-2 py-0.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-secondary)] text-[11px] font-medium text-[var(--text-muted)]">
                        View only
                      </span>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="p-2 md:p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                        title="Export / Print PDF"
                        aria-label="Export or Print PDF"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsFullscreen((f) => !f)}
                        className="p-2 md:p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                        title="Distraction-free Fullscreen"
                        aria-label="Distraction-free Fullscreen"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    </>
                  ) : activeNote.deleted ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRestoreNote(activeNote.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
                        title="Restore note"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Restore</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePermanentDeleteNote(activeNote.id)}
                        className="p-2 md:p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                        title="Delete permanently"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateActiveNote({ pinned: !activeNote.pinned })
                        }
                        className={`p-2 md:p-1.5 rounded-lg transition-colors cursor-pointer ${
                          activeNote.pinned
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)]'
                        }`}
                        title={activeNote.pinned ? 'Unpin note' : 'Pin note'}
                      >
                        <Pin
                          className={`w-4 h-4 ${
                            activeNote.pinned ? 'fill-current' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteNote(activeNote.id)}
                        className="p-2 md:p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                        title="Move to Archive"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Archive Notice Banner */}
            {!isFullscreen && activeNote.deleted && (
              <div className="px-4 sm:px-6 py-2 border-b border-[var(--border-color)] bg-amber-500/10 text-xs text-[var(--text-secondary)] flex items-center justify-between gap-2 no-print">
                <div className="flex items-center gap-2 min-w-0">
                  <Archive className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                  <span className="truncate">
                    This note is in the Archive ·{' '}
                    <strong>
                      {formatArchiveRemaining(
                        activeNote.deletedAt ?? activeNote.updatedAt
                      )}
                    </strong>{' '}
                    before permanent deletion
                  </span>
                </div>
              </div>
            )}

            {/* Title & Tags (non-fullscreen; print uses RichTextEditor's clean print heading) */}
            {!isFullscreen && (
              <div className="px-4 sm:px-6 pt-4 sm:pt-5 pb-2 max-w-4xl w-full no-print">
                <input
                  type="text"
                  value={activeNote.title}
                  readOnly={isNoteReadOnly}
                  onChange={(e) =>
                    handleUpdateActiveNote({ title: e.target.value })
                  }
                  onBlur={flushAndSyncSoon}
                  placeholder={isNoteReadOnly ? 'Untitled Note' : 'Note title…'}
                  style={{ fontFamily: 'var(--font-serif)' }}
                  className="w-full bg-transparent text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/50 outline-none"
                />

                {(activeNote.tags.length > 0 || !isNoteReadOnly) && (
                  <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                    <Tag className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    {activeNote.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-secondary)]"
                      >
                        #{tag}
                        {!isNoteReadOnly && (
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(tag)}
                            className="hover:text-red-500 cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </span>
                    ))}
                    {!isNoteReadOnly && (
                      <input
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={handleAddTag}
                        placeholder="Add tag…"
                        className="bg-transparent text-sm md:text-xs text-[var(--text-secondary)] placeholder:text-[var(--text-muted)]/60 outline-none min-w-[6rem] flex-1 max-w-[10rem]"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TipTap Rich Text Editor */}
            <RichTextEditor
              ref={editorHandleRef}
              note={activeNote}
              isFullscreen={isFullscreen}
              readOnly={isNoteReadOnly}
              highlightColons={highlightColons}
              highlightQuotes={highlightQuotes}
              onToggleHighlightColons={toggleHighlightColons}
              onToggleHighlightQuotes={toggleHighlightQuotes}
              onToggleFullscreen={() => setIsFullscreen((f) => !f)}
              onChangeContent={(html, plainText) =>
                handleUpdateActiveNote({ content: html }, plainText)
              }
              onBlurFlush={flushAndSyncSoon}
              onAskAiSelection={(selected) =>
                robotHelperRef.current?.askAboutSelection(selected)
              }
            />

            {/* Live Word Count & Standard 200 WPM Reading Time Footer */}
            {!isFullscreen && (
              <footer className="px-4 sm:px-6 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] border-t border-[var(--border-color)] bg-[var(--bg-secondary)]/55 flex items-center justify-between text-[11px] text-[var(--text-muted)] select-none no-print">
                <div className="flex items-center gap-3">
                  <span>{activeNote.wordCount} words</span>
                  <span className="opacity-40">·</span>
                  <span>
                    {activeNote.readingTime > 0
                      ? `${activeNote.readingTime} min read`
                      : '< 1 min read'}
                  </span>
                  <span className="opacity-40">·</span>
                  <span>
                    {activeNote.readingTime > 0
                      ? `${activeNote.readingTime * 3} min comprehension`
                      : '< 3 min comprehension'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span>Updated {formatRelativeTime(activeNote.updatedAt)}</span>
                  <span className="hidden sm:inline-flex items-center gap-1.5">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        syncStatus === 'offline'
                          ? 'bg-zinc-400'
                          : activeNote.synced || !canEditNotes
                            ? 'bg-emerald-500'
                            : syncStatus === 'syncing'
                              ? 'bg-sky-500 animate-pulse'
                              : 'bg-amber-500 animate-pulse'
                      }`}
                    />
                    <span>
                      {syncStatus === 'offline'
                        ? activeNote.synced || !canEditNotes
                          ? 'Offline'
                          : 'Pending (offline)'
                        : activeNote.synced || !canEditNotes
                          ? 'Synced'
                          : syncStatus === 'syncing'
                            ? 'Syncing…'
                            : 'Pending'}
                    </span>
                  </span>
                </div>
              </footer>
            )}

            {/* Bottom-Left Lazy AI Robot Helper */}
            <Suspense fallback={null}>
              <LazyRobotHelper
                ref={robotHelperRef}
                noteId={activeNote.id}
                noteTitle={activeNote.title}
                noteTopic={
                  [
                    activeNote.folderId
                      ? folderMap.get(activeNote.folderId)?.name
                      : null,
                    activeNote.subject?.trim() || null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || undefined
                }
                noteContent={
                  activeNote.plainText ?? stripHtml(activeNote.content)
                }
                isFullscreen={isFullscreen}
                onInsertIntoNote={
                  isNoteReadOnly || isFullscreen
                    ? undefined
                    : (markdown) =>
                        editorHandleRef.current?.insertMarkdown(markdown)
                }
              />
            </Suspense>
          </>
        ) : (
          <div className="flex-1 flex flex-col relative p-6 sm:p-10 no-print">
            <div className="flex items-center justify-between">
              <div>
                {sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(false)}
                    className="hidden md:inline-flex p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                    title="Expand Sidebar"
                  >
                    <PanelLeftOpen className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <FontSizeControls
                  scale={fontScale}
                  onDecrease={handleDecreaseFontSize}
                  onReset={handleResetFontSize}
                  onIncrease={handleIncreaseFontSize}
                />
                <button
                  type="button"
                  onClick={handleCycleTheme}
                  className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                  title={themeButtonTitle}
                  aria-label={themeButtonTitle}
                >
                  {renderThemeIcon(theme)}
                </button>
                {sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() => setScopePromptOpen(true)}
                    className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    title={
                      scopeLabel
                        ? `Current view: ${scopeLabel} (click to switch)`
                        : 'Switch student or workspace'
                    }
                    aria-label="Switch student or workspace"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Switch</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center text-center max-w-md mx-auto">
              <div className="w-14 h-14 rounded-2xl folio-card-elevated border border-[var(--border-color)] flex items-center justify-center mb-5 text-[var(--accent-strong)]">
                <BookOpen className="w-6 h-6" />
              </div>
              <h1
                className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] mb-2.5"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                {canEditNotes ? 'Your Folio is fresh & ready' : 'No notes yet'}
              </h1>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed mb-6">
                {canEditNotes
                  ? 'Write distraction-free with / slash commands, Markdown, KaTeX math, checklists, and RTL/Urdu support—automatically synced in real time across every device.'
                  : 'Notes added to this folder by Sir Unaib will appear here in view-only mode.'}
              </p>
              {canEditNotes && (
                <>
                  <div className="flex items-center justify-center gap-2.5 flex-wrap">
                    <button
                      type="button"
                      onClick={handleCreateNote}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium hover:opacity-90 active:scale-[0.98] transition-all shadow-xs cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Create First Note
                    </button>
                    {!isRestrictedScope && (
                      <button
                        type="button"
                        onClick={() => setFolderModal({ open: true })}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border-color)] folio-card-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/50 text-sm font-medium transition-all cursor-pointer"
                      >
                        <FolderPlus className="w-4 h-4 text-[var(--accent-strong)]" />
                        New Folder
                      </button>
                    )}
                  </div>
                  <div className="mt-7 flex items-center gap-4 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <kbd className="px-1.5 py-0.5 rounded border border-[var(--border-color)] bg-[var(--bg-secondary)] font-mono text-[10px]">
                        Alt+N
                      </kbd>
                      New note
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <kbd className="px-1.5 py-0.5 rounded border border-[var(--border-color)] bg-[var(--bg-secondary)] font-mono text-[10px]">
                        Ctrl+K
                      </kbd>
                      Command palette
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Lazy Command Palette (Ctrl/Cmd + K) */}
      {isPaletteOpen && (
        <Suspense fallback={null}>
          <LazyCommandPalette
            isOpen={isPaletteOpen}
            onClose={() => setIsPaletteOpen(false)}
            notes={visibleNotes}
            folders={visibleFolders}
            theme={theme}
            onSelectNote={(id) => {
              void handleSelectNote(id);
              setMobileEditorOpen(true);
            }}
            onSelectFolderFilter={(filter) => {
              handleChangeFilter(filter);
              setMobileEditorOpen(false);
              setMobileTab('notes');
            }}
            onSelectSubjectFilter={(subject) => {
              setActiveSubject(subject);
              setMobileEditorOpen(false);
              setMobileTab('notes');
            }}
            onCreateNote={handleCreateNote}
            onCreateFolder={() => setFolderModal({ open: true })}
            onSelectTheme={setTheme}
            onTriggerSync={handleManualSync}
            isRestrictedScope={isRestrictedScope || !canEditNotes}
          />
        </Suspense>
      )}

      {/* Startup Workspace Prompt */}
      {(scopePromptOpen || workspaceScope === null) && (
        <StartupFolderPrompt
          folders={folders}
          notes={notes}
          currentScope={workspaceScope}
          currentSubject={resolvedActiveSubject}
          canDismiss={workspaceScope !== null}
          onSelectScope={(scope, subject) =>
            void handleSelectScope(scope, subject)
          }
          onClose={() => setScopePromptOpen(false)}
        />
      )}

      {/* Folder Create / Rename Modal */}
      {folderModal.open && (
        <FolderModal
          title={folderModal.editing ? 'Rename Folder' : 'New Folder'}
          initialName={folderModal.editing?.name}
          initialColor={folderModal.editing?.color}
          onSave={handleSaveFolder}
          onClose={() => setFolderModal({ open: false })}
        />
      )}

      {/* Destructive Action Confirmation Dialog */}
      <ConfirmDialog
        config={confirmDialog}
        onClose={() => setConfirmDialog(null)}
      />

      {/* Undo Delete Toast */}
      {undoToast && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-50 flex items-center justify-between sm:justify-start gap-3 px-4 py-2.5 rounded-xl border border-[var(--border-color)] folio-modal-surface text-xs no-print">
          <span className="text-[var(--text-secondary)]">
            Moved <strong>{undoToast.title}</strong> to Archive
          </span>
          <button
            type="button"
            onClick={() => void handleUndoDelete()}
            className="inline-flex items-center gap-1 font-semibold text-[var(--accent-strong)] hover:underline cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
