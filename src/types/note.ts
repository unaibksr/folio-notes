export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'unconfigured';

export interface Note {
  id: string;
  title: string;
  content: string; // HTML
  folderId: string | null;
  pinned: boolean;
  tags: string[];
  wordCount: number;
  readingTime: number; // minutes
  updatedAt: number; // epoch ms
  synced: boolean;
  deleted: boolean;
  deletedAt?: number | null; // epoch ms when moved to archive
}

export interface Folder {
  id: string;
  name: string;
  color: string;
  updatedAt: number; // epoch ms
  synced: boolean;
  deleted: boolean;
  deletedAt?: number | null; // epoch ms when moved to archive
}

export type FolderFilter = 'all' | 'unfiled' | 'archive' | string;

export type MobileTab = 'notes' | 'folders' | 'search';

export type ThemeMode = 'light' | 'parchment' | 'silver' | 'forest' | 'dark';

export type WorkspaceScope =
  | { kind: 'teacher' }
  | { kind: 'folder'; folderId: string };
