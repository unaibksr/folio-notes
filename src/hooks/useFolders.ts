import { useCallback, useState } from 'react';
import type { ConfirmDialogConfig } from '../components/Common/ConfirmDialog';
import {
  nextMonotonicTimestamp,
  saveFolder,
  softDeleteFolder,
} from '../db/indexedDb';
import type { Folder, FolderFilter, Note } from '../types/note';
import { generateId } from '../utils/text';

interface UseFoldersParams {
  canEditNotes: boolean;
  activeFilter: FolderFilter;
  setActiveFilter: (filter: FolderFilter) => void;
  folderMap: Map<string, Folder>;
  notesRef: React.RefObject<Note[]>;
  flushPendingSave: () => Promise<boolean>;
  reloadFromDb: () => Promise<unknown>;
  scheduleBackgroundSync: (delayMs?: number) => void;
  setConfirmDialog: (config: ConfirmDialogConfig | null) => void;
}

export function useFolders({
  canEditNotes,
  activeFilter,
  setActiveFilter,
  folderMap,
  notesRef,
  flushPendingSave,
  reloadFromDb,
  scheduleBackgroundSync,
  setConfirmDialog,
}: UseFoldersParams) {
  const [folderModal, setFolderModal] = useState<{
    open: boolean;
    editing?: Folder;
  }>({ open: false });

  const handleSaveFolder = useCallback(
    async (name: string, color: string) => {
      if (!canEditNotes) return;
      await flushPendingSave();
      if (folderModal.editing) {
        await saveFolder({
          ...folderModal.editing,
          name,
          color,
          updatedAt: nextMonotonicTimestamp(folderModal.editing.updatedAt),
          synced: false,
        });
      } else {
        await saveFolder({
          id: generateId(),
          name,
          color,
          updatedAt: Date.now(),
          synced: false,
          deleted: false,
        });
      }
      setFolderModal({ open: false });
      await reloadFromDb();
      scheduleBackgroundSync(120);
    },
    [
      canEditNotes,
      flushPendingSave,
      folderModal.editing,
      reloadFromDb,
      scheduleBackgroundSync,
    ]
  );

  const executeDeleteFolder = useCallback(
    async (id: string) => {
      if (!canEditNotes) return;
      await flushPendingSave();
      await softDeleteFolder(id);
      if (activeFilter === id) setActiveFilter('all');
      await reloadFromDb();
      scheduleBackgroundSync(120);
    },
    [
      activeFilter,
      setActiveFilter,
      canEditNotes,
      flushPendingSave,
      reloadFromDb,
      scheduleBackgroundSync,
    ]
  );

  const handleDeleteFolder = useCallback(
    (id: string) => {
      if (!canEditNotes) return;
      const folder = folderMap.get(id);
      const count = notesRef.current.filter((n) => n.folderId === id).length;
      setConfirmDialog({
        title: `Delete Folder "${folder?.name || 'Folder'}"?`,
        description:
          count > 0
            ? `The folder will be removed, and its ${count} ${
                count === 1 ? 'note' : 'notes'
              } will be safely kept in Unfiled.`
            : 'This empty folder will be removed.',
        confirmLabel: 'Delete Folder',
        destructive: true,
        onConfirm: () => {
          void executeDeleteFolder(id);
        },
      });
    },
    [canEditNotes, folderMap, notesRef, setConfirmDialog, executeDeleteFolder]
  );

  return {
    folderModal,
    setFolderModal,
    handleSaveFolder,
    handleDeleteFolder,
  };
}
