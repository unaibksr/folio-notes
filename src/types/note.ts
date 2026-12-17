export type SyncStatus =
  | 'idle'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'
  | 'unconfigured';

export interface Note {
  id: string;
  title: string;
  content: string; // HTML
  plainText?: string; // Cached stripped plain text for O(1) search & AI context
  snippet?: string; // Cached 160-char preview snippet for NoteCard & CommandPalette
  folderId: string | null;
  subject?: string | null;
  pinned: boolean;
  tags: string[];
  wordCount: number;
  readingTime: number; // minutes (at 200 WPM)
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

export interface PersistedAiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface PersistedAiChat {
  noteId: string;
  messages: PersistedAiMessage[];
  updatedAt: number;
}

export type FolderFilter = 'all' | 'unfiled' | 'archive' | string;

export type SubjectFilter = 'all' | 'none' | string;

export type MobileTab = 'notes' | 'folders' | 'search';

export type ThemeMode = 'light' | 'dark';

export type WorkspaceScope =
  | { kind: 'teacher' }
  | { kind: 'folder'; folderId: string };
