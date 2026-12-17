import { useCallback, useEffect, useRef, useState } from 'react';
import {
  purgeExpiredArchivedNotes,
  seedInitialDataIfEmpty,
  subscribeCrossTabDbChanges,
} from '../db/indexedDb';
import {
  deleteRemoteNotes,
  subscribeToRealtimeSync,
  syncWithSupabase,
} from '../services/syncService';
import type { Folder, Note, SyncStatus } from '../types/note';

interface UseSyncParams {
  flushPendingSave: () => Promise<boolean>;
  reloadFromDb: () => Promise<{
    loadedNotes: Note[];
    loadedArchived: Note[];
    loadedFolders: Folder[];
  }>;
  notesRef: React.RefObject<Note[]>;
  activeNoteIdRef: React.RefObject<string | null>;
  onInitialNotesLoaded?: (loadedNotes: Note[]) => void;
}

export function useSync({
  flushPendingSave,
  reloadFromDb,
  notesRef,
  activeNoteIdRef,
  onInitialNotesLoaded,
}: UseSyncParams) {
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncTimeoutRef = useRef<number | null>(null);
  const onInitialNotesLoadedRef = useRef(onInitialNotesLoaded);

  useEffect(() => {
    onInitialNotesLoadedRef.current = onInitialNotesLoaded;
  }, [onInitialNotesLoaded]);

  const triggerSync = useCallback(
    async (options?: { silent?: boolean }) => {
      await flushPendingSave();
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
        return;
      }
      if (!options?.silent) {
        setSyncStatus('syncing');
      }
      const result = await syncWithSupabase();
      if (result.status === 'error') {
        setSyncError(result.error || 'Sync failed');
      } else {
        setSyncError(null);
      }
      setSyncStatus(result.status);
      if (result.status === 'synced') {
        await reloadFromDb();
      }
    },
    [flushPendingSave, reloadFromDb]
  );

  const handleManualSync = useCallback(() => {
    void triggerSync();
  }, [triggerSync]);

  const scheduleBackgroundSync = useCallback(
    (delayMs = 600) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
      } else {
        setSyncStatus((prev) => (prev === 'syncing' ? prev : 'pending'));
      }
      if (syncTimeoutRef.current) {
        window.clearTimeout(syncTimeoutRef.current);
      }
      syncTimeoutRef.current = window.setTimeout(() => {
        syncTimeoutRef.current = null;
        void triggerSync();
      }, delayMs);
    },
    [triggerSync]
  );

  const flushAndSyncSoon = useCallback(() => {
    void (async () => {
      const hadPending = await flushPendingSave();
      const currentId = activeNoteIdRef.current;
      const currentNote = currentId
        ? notesRef.current.find((n) => n.id === currentId)
        : undefined;
      if (hadPending || (currentNote && !currentNote.synced)) {
        scheduleBackgroundSync(80);
      }
    })();
  }, [flushPendingSave, scheduleBackgroundSync, activeNoteIdRef, notesRef]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      await seedInitialDataIfEmpty();
      const expiredIds = await purgeExpiredArchivedNotes();
      if (expiredIds.length > 0) {
        void deleteRemoteNotes(expiredIds);
      }
      const { loadedNotes } = await reloadFromDb();
      if (mounted && loadedNotes.length > 0) {
        onInitialNotesLoadedRef.current?.(loadedNotes);
      }
      if (mounted) {
        void triggerSync();
      }
    })();

    const unsubscribeRealtime = subscribeToRealtimeSync(() => {
      if (!mounted) return;
      setSyncError(null);
      setSyncStatus('synced');
      void reloadFromDb();
    });

    const unsubscribeCrossTab = subscribeCrossTabDbChanges(() => {
      if (!mounted) return;
      void reloadFromDb();
    });

    const purgeInterval = window.setInterval(() => {
      void (async () => {
        const expiredIds = await purgeExpiredArchivedNotes();
        if (expiredIds.length > 0) {
          void deleteRemoteNotes(expiredIds);
          await reloadFromDb();
        }
      })();
    }, 60 * 60 * 1000);

    const heartbeatInterval = window.setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        void triggerSync({ silent: true });
      }
    }, 30 * 1000);

    const handleOnline = () => {
      void triggerSync();
    };
    const handleOffline = () => setSyncStatus('offline');
    const handleFocus = () => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void triggerSync({ silent: true });
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void (async () => {
          await flushPendingSave();
          if (typeof navigator === 'undefined' || navigator.onLine) {
            void syncWithSupabase();
          }
        })();
      } else if (document.visibilityState === 'visible') {
        void triggerSync({ silent: true });
      }
    };
    const handlePageHide = () => {
      void (async () => {
        await flushPendingSave();
        if (typeof navigator === 'undefined' || navigator.onLine) {
          void syncWithSupabase();
        }
      })();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      mounted = false;
      if (syncTimeoutRef.current) {
        window.clearTimeout(syncTimeoutRef.current);
      }
      unsubscribeRealtime();
      unsubscribeCrossTab();
      window.clearInterval(purgeInterval);
      window.clearInterval(heartbeatInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      void flushPendingSave();
    };
  }, [reloadFromDb, triggerSync, flushPendingSave]);

  return {
    syncStatus,
    syncError,
    triggerSync,
    handleManualSync,
    scheduleBackgroundSync,
    flushAndSyncSoon,
  };
}
