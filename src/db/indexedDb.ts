import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Folder,
  Note,
  PersistedAiChat,
  PersistedAiMessage,
} from '../types/note';
import { ARCHIVE_RETENTION_MS, generateId, stripHtml } from '../utils/text';

interface FolioDB extends DBSchema {
  notes: {
    key: string;
    value: Note;
    indexes: {
      'by-updatedAt': number;
      'by-folderId': string;
    };
  };
  folders: {
    key: string;
    value: Folder;
    indexes: {
      'by-updatedAt': number;
    };
  };
  aiChats: {
    key: string;
    value: PersistedAiChat;
  };
}

const DB_NAME = 'folio-notes-db';
const DB_VERSION = 2;
const PENDING_REMOTE_DELETES_KEY = 'folio-pending-remote-note-deletes';
const BROADCAST_CHANNEL_NAME = 'folio-local-db-sync';

const TAB_ID = generateId();
const memoryPendingDeletes = new Set<string>();
const localChangeListeners = new Set<() => void>();

let broadcastChannel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    broadcastChannel.onmessage = (event: MessageEvent<{ tabId?: string }>) => {
      if (event.data?.tabId === TAB_ID) return;
      for (const listener of localChangeListeners) {
        listener();
      }
    };
  } catch {
    broadcastChannel = null;
  }
}

export function notifyCrossTabDbChanged(): void {
  try {
    broadcastChannel?.postMessage({ tabId: TAB_ID, ts: Date.now() });
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
}

export function subscribeCrossTabDbChanges(listener: () => void): () => void {
  localChangeListeners.add(listener);
  return () => {
    localChangeListeners.delete(listener);
  };
}

export function normalizeSubject(subject: string | null | undefined): string | null {
  if (typeof subject !== 'string') return null;
  const trimmed = subject.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function enrichNoteDerivedText(note: Note): Note {
  const normalizedSubject = normalizeSubject(note.subject);
  if (
    note.plainText !== undefined &&
    note.snippet !== undefined &&
    note.subject === normalizedSubject
  ) {
    return note;
  }
  const plainText = note.plainText ?? stripHtml(note.content);
  const snippet = note.snippet ?? plainText.slice(0, 160);
  return {
    ...note,
    subject: normalizedSubject,
    plainText,
    snippet,
  };
}

function withFreshDerivedText(note: Note): Note {
  const plainText =
    note.plainText !== undefined ? note.plainText : stripHtml(note.content);
  const snippet = plainText.slice(0, 160);
  return {
    ...note,
    subject: normalizeSubject(note.subject),
    plainText,
    snippet,
  };
}

function loadPendingRemoteDeleteSet(): Set<string> {
  const combined = new Set<string>(memoryPendingDeletes);
  if (typeof window === 'undefined') return combined;
  try {
    const raw = window.localStorage.getItem(PENDING_REMOTE_DELETES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string' && id) combined.add(id);
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return combined;
}

function persistPendingRemoteDeleteSet(set: Set<string>): void {
  memoryPendingDeletes.clear();
  for (const id of set) memoryPendingDeletes.add(id);
  if (typeof window === 'undefined') return;
  try {
    if (set.size === 0) {
      window.localStorage.removeItem(PENDING_REMOTE_DELETES_KEY);
    } else {
      window.localStorage.setItem(
        PENDING_REMOTE_DELETES_KEY,
        JSON.stringify(Array.from(set))
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function queuePendingRemoteNoteDeletes(ids: string[]): void {
  if (ids.length === 0) return;
  const set = loadPendingRemoteDeleteSet();
  for (const id of ids) {
    if (id) set.add(id);
  }
  persistPendingRemoteDeleteSet(set);
}

export function getPendingRemoteNoteDeletes(): string[] {
  return Array.from(loadPendingRemoteDeleteSet());
}

export function clearPendingRemoteNoteDeletes(ids: string[]): void {
  if (ids.length === 0) return;
  const set = loadPendingRemoteDeleteSet();
  let changed = false;
  for (const id of ids) {
    if (set.delete(id)) changed = true;
  }
  if (changed) {
    persistPendingRemoteDeleteSet(set);
  }
}

export function nextMonotonicTimestamp(previous?: number): number {
  const now = Date.now();
  return previous !== undefined && now <= previous ? previous + 1 : now;
}

let dbPromise: Promise<IDBPDatabase<FolioDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<FolioDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FolioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('notes')) {
          const noteStore = db.createObjectStore('notes', { keyPath: 'id' });
          noteStore.createIndex('by-updatedAt', 'updatedAt');
          noteStore.createIndex('by-folderId', 'folderId');
        }
        if (!db.objectStoreNames.contains('folders')) {
          const folderStore = db.createObjectStore('folders', {
            keyPath: 'id',
          });
          folderStore.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('aiChats')) {
          db.createObjectStore('aiChats', { keyPath: 'noteId' });
        }
      },
      blocking(_currentVersion, _blockedVersion, event) {
        (event.target as IDBDatabase | null)?.close();
        dbPromise = null;
      },
      terminated() {
        dbPromise = null;
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/** Used by unit tests to reset the cached DB connection between test runs. */
export async function resetDbConnectionForTests(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // ignore
    }
    dbPromise = null;
  }
  memoryPendingDeletes.clear();
}

export async function getAllNotes(includeDeleted = false): Promise<Note[]> {
  const db = await getDb();
  const all = await db.getAll('notes');
  const filtered = (includeDeleted ? all : all.filter((n) => !n.deleted)).map(
    enrichNoteDerivedText
  );
  return filtered.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export async function getNoteById(id: string): Promise<Note | undefined> {
  const db = await getDb();
  const note = await db.get('notes', id);
  return note ? enrichNoteDerivedText(note) : undefined;
}

export async function getFolderById(id: string): Promise<Folder | undefined> {
  const db = await getDb();
  return db.get('folders', id);
}

export async function saveNote(note: Note): Promise<Note> {
  const db = await getDb();
  const normalized = withFreshDerivedText({
    ...note,
    plainText:
      note.plainText !== undefined ? note.plainText : stripHtml(note.content),
  });
  await db.put('notes', normalized);
  if (!normalized.deleted) {
    clearPendingRemoteNoteDeletes([normalized.id]);
  }
  notifyCrossTabDbChanged();
  return normalized;
}

export async function softDeleteNote(id: string): Promise<Note | undefined> {
  const db = await getDb();
  const tx = db.transaction('notes', 'readwrite');
  const existing = await tx.store.get(id);
  if (!existing) {
    await tx.done;
    return undefined;
  }
  const now = nextMonotonicTimestamp(existing.updatedAt);
  const updated: Note = enrichNoteDerivedText({
    ...existing,
    deleted: true,
    deletedAt: now,
    synced: false,
    updatedAt: now,
  });
  await tx.store.put(updated);
  await tx.done;
  notifyCrossTabDbChanged();
  return updated;
}

export async function restoreNote(id: string): Promise<Note | undefined> {
  const db = await getDb();
  const existing = await db.get('notes', id);
  if (!existing) return undefined;
  let folderId = existing.folderId;
  if (folderId) {
    const folder = await db.get('folders', folderId);
    if (!folder || folder.deleted) {
      folderId = null;
    }
  }
  const now = nextMonotonicTimestamp(existing.updatedAt);
  const updated: Note = enrichNoteDerivedText({
    ...existing,
    folderId,
    deleted: false,
    deletedAt: null,
    synced: false,
    updatedAt: now,
  });
  await db.put('notes', updated);
  clearPendingRemoteNoteDeletes([id]);
  notifyCrossTabDbChanged();
  return updated;
}

export async function permanentlyDeleteNote(id: string): Promise<void> {
  const db = await getDb();
  queuePendingRemoteNoteDeletes([id]);
  const tx = db.transaction(['notes', 'aiChats'], 'readwrite');
  await tx.objectStore('notes').delete(id);
  await tx.objectStore('aiChats').delete(id);
  await tx.done;
  notifyCrossTabDbChanged();
}

export async function purgeExpiredArchivedNotes(
  now = Date.now()
): Promise<string[]> {
  const db = await getDb();
  const all = await db.getAll('notes');
  const expiredIds = all
    .filter(
      (n) =>
        n.deleted && now - (n.deletedAt ?? n.updatedAt) >= ARCHIVE_RETENTION_MS
    )
    .map((n) => n.id);
  if (expiredIds.length === 0) return [];
  queuePendingRemoteNoteDeletes(expiredIds);
  const tx = db.transaction(['notes', 'aiChats'], 'readwrite');
  const noteStore = tx.objectStore('notes');
  const chatStore = tx.objectStore('aiChats');
  for (const id of expiredIds) {
    await noteStore.delete(id);
    await chatStore.delete(id);
  }
  await tx.done;
  notifyCrossTabDbChanged();
  return expiredIds;
}

export async function emptyArchive(): Promise<string[]> {
  const db = await getDb();
  const all = await db.getAll('notes');
  const archivedIds = all.filter((n) => n.deleted).map((n) => n.id);
  if (archivedIds.length === 0) return [];
  queuePendingRemoteNoteDeletes(archivedIds);
  const tx = db.transaction(['notes', 'aiChats'], 'readwrite');
  const noteStore = tx.objectStore('notes');
  const chatStore = tx.objectStore('aiChats');
  for (const id of archivedIds) {
    await noteStore.delete(id);
    await chatStore.delete(id);
  }
  await tx.done;
  notifyCrossTabDbChanged();
  return archivedIds;
}

export async function getAllFolders(includeDeleted = false): Promise<Folder[]> {
  const db = await getDb();
  const all = await db.getAll('folders');
  const filtered = includeDeleted ? all : all.filter((f) => !f.deleted);
  return filtered.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveFolder(folder: Folder): Promise<Folder> {
  const db = await getDb();
  await db.put('folders', folder);
  notifyCrossTabDbChanged();
  return folder;
}

export async function softDeleteFolder(id: string): Promise<void> {
  const db = await getDb();
  const existing = await db.get('folders', id);
  const baseNow = nextMonotonicTimestamp(existing?.updatedAt);
  if (existing) {
    await db.put('folders', {
      ...existing,
      deleted: true,
      deletedAt: baseNow,
      synced: false,
      updatedAt: baseNow,
    });
  }
  // Unfile any notes inside this folder
  const notes = await db.getAll('notes');
  const tx = db.transaction('notes', 'readwrite');
  for (const n of notes) {
    if (n.folderId === id && !n.deleted) {
      await tx.store.put({
        ...n,
        folderId: null,
        synced: false,
        updatedAt: nextMonotonicTimestamp(Math.max(baseNow, n.updatedAt)),
      });
    }
  }
  await tx.done;
  notifyCrossTabDbChanged();
}

export async function getUnsyncedNotes(): Promise<Note[]> {
  const db = await getDb();
  const all = await db.getAll('notes');
  return all.filter((n) => !n.synced);
}

export async function getUnsyncedFolders(): Promise<Folder[]> {
  const db = await getDb();
  const all = await db.getAll('folders');
  return all.filter((f) => !f.synced);
}

export async function markFoldersSyncedIfUnchanged(
  items: Array<{ id: string; updatedAt: number }>
): Promise<void> {
  if (items.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('folders', 'readwrite');
  let changed = false;
  for (const item of items) {
    const cur = await tx.store.get(item.id);
    if (cur && !cur.synced && cur.updatedAt === item.updatedAt) {
      await tx.store.put({ ...cur, synced: true });
      changed = true;
    }
  }
  await tx.done;
  if (changed) notifyCrossTabDbChanged();
}

export async function markNotesSyncedIfUnchanged(
  items: Array<{ id: string; updatedAt: number }>
): Promise<void> {
  if (items.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('notes', 'readwrite');
  let changed = false;
  for (const item of items) {
    const cur = await tx.store.get(item.id);
    if (cur && !cur.synced && cur.updatedAt === item.updatedAt) {
      await tx.store.put({ ...cur, synced: true });
      changed = true;
    }
  }
  await tx.done;
  if (changed) notifyCrossTabDbChanged();
}

export async function applyRemoteFolders(
  remoteFolders: Array<{
    id: string;
    name: string;
    color: string;
    updatedAt: number;
    deleted: boolean;
    deletedAt?: number | null;
  }>
): Promise<boolean> {
  if (remoteFolders.length === 0) return false;
  const db = await getDb();
  const tx = db.transaction(['folders', 'notes'], 'readwrite');
  const folderStore = tx.objectStore('folders');
  const noteStore = tx.objectStore('notes');
  let changed = false;
  const newlyDeletedFolderIds = new Set<string>();

  for (const rf of remoteFolders) {
    const cur = await folderStore.get(rf.id);
    if (!cur || rf.updatedAt > cur.updatedAt) {
      await folderStore.put({
        id: rf.id,
        name: rf.name,
        color: rf.color,
        updatedAt: rf.updatedAt,
        deleted: rf.deleted,
        deletedAt: rf.deleted
          ? (rf.deletedAt ?? cur?.deletedAt ?? rf.updatedAt)
          : null,
        synced: true,
      });
      if (rf.deleted) newlyDeletedFolderIds.add(rf.id);
      changed = true;
    } else if (rf.updatedAt === cur.updatedAt && !cur.synced) {
      await folderStore.put({ ...cur, synced: true });
      changed = true;
    }
  }

  // Ensure no active note stays trapped inside a folder that was deleted on another device
  if (newlyDeletedFolderIds.size > 0) {
    const allNotes = await noteStore.getAll();
    for (const n of allNotes) {
      if (n.folderId && newlyDeletedFolderIds.has(n.folderId) && !n.deleted) {
        await noteStore.put({
          ...n,
          folderId: null,
          synced: false,
          updatedAt: nextMonotonicTimestamp(n.updatedAt),
        });
        changed = true;
      }
    }
  }

  await tx.done;
  if (changed) notifyCrossTabDbChanged();
  return changed;
}

export async function applyRemoteNotes(
  remoteNotes: Array<Omit<Note, 'synced'>>
): Promise<boolean> {
  if (remoteNotes.length === 0) return false;
  const pendingDeletes = loadPendingRemoteDeleteSet();
  const db = await getDb();
  const tx = db.transaction('notes', 'readwrite');
  let changed = false;

  for (const rn of remoteNotes) {
    if (pendingDeletes.has(rn.id)) continue;
    const cur = await tx.store.get(rn.id);
    if (!cur || rn.updatedAt > cur.updatedAt) {
      // Conflict safety net: if local note had unsynced offline edits with different content,
      // preserve a "(Conflict Copy)" before applying the newer remote version.
      if (
        cur &&
        !cur.synced &&
        !cur.deleted &&
        !rn.deleted &&
        (cur.content.trim() !== rn.content.trim() ||
          cur.title.trim() !== rn.title.trim()) &&
        cur.content.trim().length > 0
      ) {
        const conflictCopy = withFreshDerivedText({
          ...cur,
          id: generateId(),
          title: `${cur.title.trim() || 'Untitled Note'} (Conflict Copy)`,
          pinned: false,
          synced: false,
          updatedAt: nextMonotonicTimestamp(rn.updatedAt),
        });
        await tx.store.put(conflictCopy);
      }

      const plainText = stripHtml(rn.content);
      await tx.store.put({
        ...rn,
        plainText,
        snippet: plainText.slice(0, 160),
        deletedAt: rn.deleted
          ? (rn.deletedAt ?? cur?.deletedAt ?? rn.updatedAt)
          : null,
        synced: true,
      });
      changed = true;
    } else if (rn.updatedAt === cur.updatedAt && !cur.synced) {
      await tx.store.put({ ...cur, synced: true });
      changed = true;
    }
  }

  await tx.done;
  if (changed) notifyCrossTabDbChanged();
  return changed;
}

export async function reconcileMissingRemoteNotes(
  remoteNoteIds: Set<string>
): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction(['notes', 'aiChats'], 'readwrite');
  const noteStore = tx.objectStore('notes');
  const chatStore = tx.objectStore('aiChats');
  const allLocal = await noteStore.getAll();
  let changed = false;

  for (const local of allLocal) {
    if (local.synced && !remoteNoteIds.has(local.id)) {
      await noteStore.delete(local.id);
      await chatStore.delete(local.id);
      changed = true;
    }
  }

  await tx.done;
  if (changed) notifyCrossTabDbChanged();
  return changed;
}

export async function removeRemotelyDeletedNoteById(
  id: string
): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction(['notes', 'aiChats'], 'readwrite');
  const noteStore = tx.objectStore('notes');
  const chatStore = tx.objectStore('aiChats');
  const cur = await noteStore.get(id);
  if (cur && cur.synced) {
    await noteStore.delete(id);
    await chatStore.delete(id);
    await tx.done;
    notifyCrossTabDbChanged();
    return true;
  }
  await tx.done;
  return false;
}

export async function removeRemotelyDeletedFolderById(
  id: string
): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction(['folders', 'notes'], 'readwrite');
  const folderStore = tx.objectStore('folders');
  const noteStore = tx.objectStore('notes');
  const cur = await folderStore.get(id);
  let changed = false;
  if (cur && cur.synced) {
    await folderStore.delete(id);
    changed = true;
  }
  const allNotes = await noteStore.getAll();
  for (const n of allNotes) {
    if (n.folderId === id) {
      await noteStore.put({
        ...n,
        folderId: null,
        synced: false,
        updatedAt: nextMonotonicTimestamp(n.updatedAt),
      });
      changed = true;
    }
  }
  await tx.done;
  if (changed) notifyCrossTabDbChanged();
  return changed;
}

export async function reconcileMissingRemoteFolders(
  remoteFolderIds: Set<string>
): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction(['folders', 'notes'], 'readwrite');
  const folderStore = tx.objectStore('folders');
  const noteStore = tx.objectStore('notes');
  const allLocalFolders = await folderStore.getAll();
  const removedFolderIds = new Set<string>();
  let changed = false;

  for (const local of allLocalFolders) {
    if (local.synced && !remoteFolderIds.has(local.id)) {
      await folderStore.delete(local.id);
      removedFolderIds.add(local.id);
      changed = true;
    }
  }

  if (removedFolderIds.size > 0) {
    const allNotes = await noteStore.getAll();
    for (const n of allNotes) {
      if (n.folderId && removedFolderIds.has(n.folderId)) {
        await noteStore.put({
          ...n,
          folderId: null,
          synced: false,
          updatedAt: nextMonotonicTimestamp(n.updatedAt),
        });
        changed = true;
      }
    }
  }

  await tx.done;
  if (changed) notifyCrossTabDbChanged();
  return changed;
}

export async function getAiChatHistory(
  noteId: string
): Promise<PersistedAiMessage[]> {
  if (!noteId) return [];
  try {
    const db = await getDb();
    const record = await db.get('aiChats', noteId);
    return record?.messages ?? [];
  } catch {
    return [];
  }
}

export async function saveAiChatHistory(
  noteId: string,
  messages: PersistedAiMessage[]
): Promise<void> {
  if (!noteId) return;
  try {
    const db = await getDb();
    if (messages.length === 0) {
      await db.delete('aiChats', noteId);
      return;
    }
    await db.put('aiChats', {
      noteId,
      messages: messages.slice(-40),
      updatedAt: Date.now(),
    });
  } catch {
    // Non-critical persistence; ignore quota errors
  }
}

export async function clearAiChatHistory(noteId: string): Promise<void> {
  if (!noteId) return;
  try {
    const db = await getDb();
    await db.delete('aiChats', noteId);
  } catch {
    // Ignore errors
  }
}

export async function seedInitialDataIfEmpty(): Promise<void> {
  // Warm up IndexedDB connection safely without ever clearing existing notes/folders.
  await getDb();
}
