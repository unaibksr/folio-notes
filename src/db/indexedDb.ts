import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Folder, Note } from '../types/note';
import {
  ARCHIVE_RETENTION_MS,
  computeWordCountAndReadingTime,
  generateId,
} from '../utils/text';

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
}

const DB_NAME = 'folio-notes-db';
const DB_VERSION = 1;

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
          const folderStore = db.createObjectStore('folders', { keyPath: 'id' });
          folderStore.createIndex('by-updatedAt', 'updatedAt');
        }
      },
    });
  }
  return dbPromise;
}

export async function getAllNotes(includeDeleted = false): Promise<Note[]> {
  const db = await getDb();
  const all = await db.getAll('notes');
  const filtered = includeDeleted ? all : all.filter((n) => !n.deleted);
  return filtered.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export async function getNoteById(id: string): Promise<Note | undefined> {
  const db = await getDb();
  return db.get('notes', id);
}

export async function saveNote(note: Note): Promise<Note> {
  const db = await getDb();
  await db.put('notes', note);
  return note;
}

export async function softDeleteNote(id: string): Promise<Note | undefined> {
  const db = await getDb();
  const existing = await db.get('notes', id);
  if (!existing) return undefined;
  const now = Date.now();
  const updated: Note = {
    ...existing,
    deleted: true,
    deletedAt: now,
    synced: false,
    updatedAt: now,
  };
  await db.put('notes', updated);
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
  const updated: Note = {
    ...existing,
    folderId,
    deleted: false,
    deletedAt: null,
    synced: false,
    updatedAt: Date.now(),
  };
  await db.put('notes', updated);
  return updated;
}

export async function permanentlyDeleteNote(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('notes', id);
}

export async function purgeExpiredArchivedNotes(now = Date.now()): Promise<string[]> {
  const db = await getDb();
  const all = await db.getAll('notes');
  const expiredIds = all
    .filter((n) => n.deleted && now - (n.deletedAt ?? n.updatedAt) >= ARCHIVE_RETENTION_MS)
    .map((n) => n.id);
  if (expiredIds.length === 0) return [];
  const tx = db.transaction('notes', 'readwrite');
  for (const id of expiredIds) {
    await tx.store.delete(id);
  }
  await tx.done;
  return expiredIds;
}

export async function emptyArchive(): Promise<string[]> {
  const db = await getDb();
  const all = await db.getAll('notes');
  const archivedIds = all.filter((n) => n.deleted).map((n) => n.id);
  if (archivedIds.length === 0) return [];
  const tx = db.transaction('notes', 'readwrite');
  for (const id of archivedIds) {
    await tx.store.delete(id);
  }
  await tx.done;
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
  return folder;
}

export async function softDeleteFolder(id: string): Promise<void> {
  const db = await getDb();
  const existing = await db.get('folders', id);
  const now = Date.now();
  if (existing) {
    await db.put('folders', {
      ...existing,
      deleted: true,
      synced: false,
      updatedAt: now,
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
        updatedAt: now,
      });
    }
  }
  await tx.done;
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

let seedPromise: Promise<void> | null = null;

export function seedInitialDataIfEmpty(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const db = await getDb();
      const existingNotes = await db.getAll('notes');
      const existingFolders = await db.getAll('folders');
      if (existingNotes.length > 0 || existingFolders.length > 0) return;

      const now = Date.now();
      const journalId = generateId();
      const researchId = generateId();

      const folders: Folder[] = [
        {
          id: journalId,
          name: 'Journal',
          color: '#c7882a',
          updatedAt: now,
          synced: false,
          deleted: false,
        },
        {
          id: researchId,
          name: 'Research',
          color: '#3b82f6',
          updatedAt: now,
          synced: false,
          deleted: false,
        },
      ];

      const welcomeContent = `
    <p>Welcome to <strong>Folio</strong> — an offline-first, minimalist rich-text workspace designed with the warmth of aged paper and ink.</p>
    <p>Note: Try selecting any text to reveal the floating formatting menu, or press <code>Ctrl/Cmd + K</code> to open the Command Palette.</p>
    <blockquote>"Simplicity is about subtracting the obvious and adding the meaningful."</blockquote>
    <h2>Smart Paste &amp; Typography</h2>
    <p>Paste Markdown with <code>$E = mc^2$</code> inline math or <code>$$\\int_0^\\infty e^{-x^2} dx$$</code> block equations and it converts cleanly to rich HTML.</p>
    <p dir="rtl">اردو اور عربی تحریر کے لیے خودکار دائیں سے بائیں (RTL) سپورٹ موجود ہے۔</p>
    <p>Status: Ready to write offline and sync in the background.</p>
  `.trim();

      const { wordCount, readingTime } = computeWordCountAndReadingTime(welcomeContent);

      const welcomeNote: Note = {
        id: generateId(),
        title: 'Welcome to Folio',
        content: welcomeContent,
        folderId: journalId,
        pinned: true,
        tags: ['welcome', 'guide'],
        wordCount,
        readingTime,
        updatedAt: now,
        synced: false,
        deleted: false,
      };

      for (const f of folders) {
        await db.put('folders', f);
      }
      await db.put('notes', welcomeNote);
    })();
  }
  return seedPromise;
}
