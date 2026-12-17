import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { ConfirmDialogConfig } from '../components/Common/ConfirmDialog';
import type { RichTextEditorHandle } from '../components/Editor/RichTextEditor';
import {
  emptyArchive,
  getAllFolders,
  getAllNotes,
  getNoteById,
  nextMonotonicTimestamp,
  permanentlyDeleteNote,
  restoreNote,
  saveNote,
  softDeleteNote,
} from '../db/indexedDb';
import { deleteRemoteNotes } from '../services/syncService';
import type {
  Folder,
  FolderFilter,
  Note,
  SubjectFilter,
} from '../types/note';
import {
  computeWordCountAndReadingTime,
  generateId,
  stripHtml,
} from '../utils/text';

interface UseNotesParams {
  initialNoteId: string | null;
  editorHandleRef: React.RefObject<RichTextEditorHandle | null>;
  setConfirmDialog: (config: ConfirmDialogConfig | null) => void;
  setMobileEditorOpen: (open: boolean) => void;
}

export interface NoteMutationContext {
  canEditNotes: boolean;
  activeFilter: FolderFilter;
  setActiveFilter: (filter: FolderFilter) => void;
  effectiveFilter: FolderFilter;
  resolvedActiveSubject: SubjectFilter;
  scheduleBackgroundSync: (delayMs?: number) => void;
}

export function useNotes({
  initialNoteId,
  editorHandleRef,
  setConfirmDialog,
  setMobileEditorOpen,
}: UseNotesParams) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [archivedNotes, setArchivedNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(initialNoteId);
  const [undoToast, setUndoToast] = useState<{
    noteId: string;
    title: string;
  } | null>(null);

  const undoTimerRef = useRef<number | null>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  const pendingNoteRef = useRef<Note | null>(null);
  const notesRef = useRef<Note[]>([]);
  const activeNoteIdRef = useRef<string | null>(activeNoteId);
  const mutationContextRef = useRef<NoteMutationContext>({
    canEditNotes: false,
    activeFilter: 'all',
    setActiveFilter: () => {},
    effectiveFilter: 'all',
    resolvedActiveSubject: 'all',
    scheduleBackgroundSync: () => {},
  });

  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  useEffect(() => {
    activeNoteIdRef.current = activeNoteId;
  }, [activeNoteId]);

  const bindMutationContext = useCallback((ctx: NoteMutationContext) => {
    mutationContextRef.current = ctx;
  }, []);

  const flushPendingSave = useCallback(async (): Promise<boolean> => {
    editorHandleRef.current?.flushPendingContent();
    if (saveTimeoutRef.current) {
      window.clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const pending = pendingNoteRef.current;
    if (pending) {
      pendingNoteRef.current = null;
      await saveNote(pending);
      return true;
    }
    return false;
  }, [editorHandleRef]);

  const reloadFromDb = useCallback(async () => {
    const [dbNotes, loadedFolders] = await Promise.all([
      getAllNotes(true),
      getAllFolders(false),
    ]);

    const pending = pendingNoteRef.current;
    let mergedAll = dbNotes;
    if (pending) {
      const dbMatch = dbNotes.find((n) => n.id === pending.id);
      if (dbMatch && dbMatch.updatedAt > pending.updatedAt) {
        pendingNoteRef.current = null;
      } else if (dbMatch) {
        mergedAll = dbNotes.map((n) => (n.id === pending.id ? pending : n));
      } else {
        mergedAll = [pending, ...dbNotes];
      }
    }

    const loadedNotes = mergedAll
      .filter((n) => !n.deleted)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
    const loadedArchived = mergedAll
      .filter((n) => n.deleted)
      .sort(
        (a, b) => (b.deletedAt ?? b.updatedAt) - (a.deletedAt ?? a.updatedAt)
      );

    notesRef.current = loadedNotes;
    setNotes(loadedNotes);
    setArchivedNotes(loadedArchived);
    setFolders(loadedFolders);
    setActiveNoteId((prev) => {
      const next =
        prev && mergedAll.some((n) => n.id === prev)
          ? prev
          : (loadedNotes[0]?.id ?? null);
      activeNoteIdRef.current = next;
      return next;
    });
    return { loadedNotes, loadedArchived, loadedFolders };
  }, []);

  const handleSelectNote = useCallback(
    async (id: string) => {
      const hadPending = await flushPendingSave();
      activeNoteIdRef.current = id;
      setActiveNoteId(id);
      if (hadPending) {
        mutationContextRef.current.scheduleBackgroundSync(80);
      }
    },
    [flushPendingSave]
  );

  const handleCreateNote = useCallback(async () => {
    const {
      canEditNotes,
      activeFilter,
      setActiveFilter,
      effectiveFilter,
      resolvedActiveSubject,
      scheduleBackgroundSync,
    } = mutationContextRef.current;
    if (!canEditNotes) return;
    await flushPendingSave();
    const now = Date.now();
    const folderId: string | null =
      effectiveFilter !== 'all' &&
      effectiveFilter !== 'unfiled' &&
      effectiveFilter !== 'archive' &&
      effectiveFilter !== '__restricted_empty__'
        ? effectiveFilter
        : null;

    const subject: string | null =
      effectiveFilter !== 'archive' &&
      resolvedActiveSubject !== 'all' &&
      resolvedActiveSubject !== 'none'
        ? resolvedActiveSubject
        : null;

    if (activeFilter === 'archive') {
      setActiveFilter('all');
    }
    const newNote: Note = {
      id: generateId(),
      title: '',
      content: '',
      plainText: '',
      snippet: '',
      folderId,
      subject,
      pinned: false,
      tags: [],
      wordCount: 0,
      readingTime: 0,
      updatedAt: now,
      synced: false,
      deleted: false,
    };
    await saveNote(newNote);
    await reloadFromDb();
    activeNoteIdRef.current = newNote.id;
    setActiveNoteId(newNote.id);
    setMobileEditorOpen(true);
    scheduleBackgroundSync(120);
  }, [flushPendingSave, reloadFromDb, setMobileEditorOpen]);

  const handleUpdateActiveNote = useCallback(
    (patch: Partial<Note>, plainText?: string) => {
      const { canEditNotes, scheduleBackgroundSync } = mutationContextRef.current;
      if (!canEditNotes) return;
      const currentId = activeNoteIdRef.current;
      if (!currentId) return;
      const baseNote =
        pendingNoteRef.current?.id === currentId
          ? pendingNoteRef.current
          : notesRef.current.find((n) => n.id === currentId);
      if (!baseNote) return;

      const updatedContent =
        patch.content !== undefined ? patch.content : baseNote.content;
      const computedPlain =
        plainText !== undefined
          ? plainText
          : patch.content !== undefined
            ? stripHtml(updatedContent)
            : (baseNote.plainText ?? stripHtml(baseNote.content));
      const computedSnippet = computedPlain.slice(0, 160);

      const metrics =
        plainText !== undefined || patch.content !== undefined
          ? computeWordCountAndReadingTime(computedPlain, true)
          : {
              wordCount: baseNote.wordCount,
              readingTime: baseNote.readingTime,
            };

      const updated: Note = {
        ...baseNote,
        ...patch,
        ...metrics,
        plainText: computedPlain,
        snippet: computedSnippet,
        updatedAt: nextMonotonicTimestamp(baseNote.updatedAt),
        synced: false,
      };

      setNotes((prev) => {
        const next = prev.map((n) => (n.id === updated.id ? updated : n));
        const sorted = next.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.updatedAt - a.updatedAt;
        });
        notesRef.current = sorted;
        return sorted;
      });

      pendingNoteRef.current = updated;
      if (saveTimeoutRef.current) {
        window.clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = window.setTimeout(() => {
        void flushPendingSave();
      }, 180);

      scheduleBackgroundSync(600);
    },
    [flushPendingSave]
  );

  const handleDeleteNote = useCallback(
    async (id: string) => {
      const { canEditNotes, scheduleBackgroundSync } = mutationContextRef.current;
      if (!canEditNotes) return;
      if (pendingNoteRef.current?.id === id) {
        if (saveTimeoutRef.current) window.clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        pendingNoteRef.current = null;
      } else {
        await flushPendingSave();
      }
      const target = notesRef.current.find((n) => n.id === id);
      await softDeleteNote(id);
      const { loadedNotes } = await reloadFromDb();

      if (activeNoteId === id) {
        setActiveNoteId(loadedNotes[0]?.id ?? null);
        setMobileEditorOpen(false);
      }

      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      setUndoToast({
        noteId: id,
        title: target?.title || 'Untitled Note',
      });
      undoTimerRef.current = window.setTimeout(() => {
        setUndoToast(null);
      }, 5000);

      scheduleBackgroundSync(120);
    },
    [activeNoteId, flushPendingSave, reloadFromDb, setMobileEditorOpen]
  );

  const handleUndoDelete = useCallback(async () => {
    if (!undoToast) return;
    await flushPendingSave();
    await restoreNote(undoToast.noteId);
    await reloadFromDb();
    setActiveNoteId(undoToast.noteId);
    setUndoToast(null);
    mutationContextRef.current.scheduleBackgroundSync(120);
  }, [undoToast, flushPendingSave, reloadFromDb]);

  const handleRestoreNote = useCallback(
    async (id: string) => {
      const { canEditNotes, scheduleBackgroundSync } = mutationContextRef.current;
      if (!canEditNotes) return;
      await flushPendingSave();
      await restoreNote(id);
      await reloadFromDb();
      setActiveNoteId(id);
      if (undoToast?.noteId === id) {
        setUndoToast(null);
      }
      scheduleBackgroundSync(120);
    },
    [flushPendingSave, reloadFromDb, undoToast]
  );

  const executePermanentDeleteNote = useCallback(
    async (id: string) => {
      const { canEditNotes, activeFilter, scheduleBackgroundSync } =
        mutationContextRef.current;
      if (!canEditNotes) return;
      if (pendingNoteRef.current?.id === id) {
        if (saveTimeoutRef.current) window.clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        pendingNoteRef.current = null;
      } else {
        await flushPendingSave();
      }
      await permanentlyDeleteNote(id);
      void deleteRemoteNotes([id]);
      const { loadedNotes, loadedArchived } = await reloadFromDb();
      if (activeNoteId === id) {
        const nextId =
          activeFilter === 'archive'
            ? (loadedArchived[0]?.id ?? null)
            : (loadedNotes[0]?.id ?? null);
        setActiveNoteId(nextId);
        setMobileEditorOpen(false);
      }
      scheduleBackgroundSync(150);
    },
    [activeNoteId, flushPendingSave, reloadFromDb, setMobileEditorOpen]
  );

  const handlePermanentDeleteNote = useCallback(
    (id: string) => {
      if (!mutationContextRef.current.canEditNotes) return;
      const target =
        archivedNotes.find((n) => n.id === id) ||
        notesRef.current.find((n) => n.id === id);
      setConfirmDialog({
        title: 'Delete Note Permanently?',
        description: `"${target?.title || 'Untitled Note'}" will be permanently deleted from this device and cloud storage. This cannot be undone.`,
        confirmLabel: 'Delete Permanently',
        destructive: true,
        onConfirm: () => {
          void executePermanentDeleteNote(id);
        },
      });
    },
    [archivedNotes, executePermanentDeleteNote, setConfirmDialog]
  );

  const executeEmptyArchive = useCallback(async () => {
    const { canEditNotes, scheduleBackgroundSync } = mutationContextRef.current;
    if (!canEditNotes) return;
    await flushPendingSave();
    const deletedIds = await emptyArchive();
    if (deletedIds.length > 0) {
      void deleteRemoteNotes(deletedIds);
    }
    const { loadedNotes } = await reloadFromDb();
    if (activeNoteId && deletedIds.includes(activeNoteId)) {
      setActiveNoteId(loadedNotes[0]?.id ?? null);
      setMobileEditorOpen(false);
    }
    if (deletedIds.length > 0) {
      scheduleBackgroundSync(150);
    }
  }, [activeNoteId, flushPendingSave, reloadFromDb, setMobileEditorOpen]);

  const handleEmptyArchive = useCallback(() => {
    if (!mutationContextRef.current.canEditNotes || archivedNotes.length === 0) {
      return;
    }
    setConfirmDialog({
      title: 'Empty Archive?',
      description: `All ${archivedNotes.length} archived ${
        archivedNotes.length === 1 ? 'note' : 'notes'
      } will be permanently deleted immediately. This cannot be undone.`,
      confirmLabel: 'Empty Archive',
      destructive: true,
      onConfirm: () => {
        void executeEmptyArchive();
      },
    });
  }, [archivedNotes.length, executeEmptyArchive, setConfirmDialog]);

  const handleTogglePin = useCallback(
    async (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      const { canEditNotes, scheduleBackgroundSync } = mutationContextRef.current;
      if (!canEditNotes) return;
      await flushPendingSave();
      const target =
        (await getNoteById(id)) ?? notesRef.current.find((n) => n.id === id);
      if (!target) return;
      await saveNote({
        ...target,
        pinned: !target.pinned,
        updatedAt: nextMonotonicTimestamp(target.updatedAt),
        synced: false,
      });
      await reloadFromDb();
      scheduleBackgroundSync(120);
    },
    [flushPendingSave, reloadFromDb]
  );

  return {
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
  };
}
