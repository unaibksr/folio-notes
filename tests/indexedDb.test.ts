import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyRemoteFolders,
  applyRemoteNotes,
  clearAiChatHistory,
  getAiChatHistory,
  getAllFolders,
  getAllNotes,
  getDb,
  purgeExpiredArchivedNotes,
  resetDbConnectionForTests,
  restoreNote,
  saveAiChatHistory,
  saveFolder,
  saveNote,
  softDeleteFolder,
  softDeleteNote,
} from '../src/db/indexedDb';
import { ARCHIVE_RETENTION_MS } from '../src/utils/text';

describe('IndexedDB storage, conflict safety net & AI chat persistence', () => {
  beforeEach(async () => {
    await resetDbConnectionForTests();
    const db = await getDb();
    const tx = db.transaction(['notes', 'folders', 'aiChats'], 'readwrite');
    await tx.objectStore('notes').clear();
    await tx.objectStore('folders').clear();
    await tx.objectStore('aiChats').clear();
    await tx.done;
  });

  it('precomputes plainText and snippet when saving notes', async () => {
    await saveNote({
      id: 'n1',
      title: 'Physics Lecture',
      content: '<h2> Kinematics </h2><p>Velocity &amp; acceleration notes.</p>',
      folderId: null,
      pinned: false,
      tags: ['physics'],
      wordCount: 5,
      readingTime: 1,
      updatedAt: 1000,
      synced: false,
      deleted: false,
    });

    const notes = await getAllNotes();
    expect(notes).toHaveLength(1);
    expect(notes[0].plainText).toBe(
      'Kinematics Velocity & acceleration notes.'
    );
    expect(notes[0].snippet).toBe('Kinematics Velocity & acceleration notes.');
  });

  it('preserves an offline (Conflict Copy) when a newer remote edit overwrites unsynced local work', async () => {
    await saveNote({
      id: 'shared-note',
      title: 'Chapter 3',
      content: '<p>My offline unsynced paragraph</p>',
      folderId: null,
      pinned: false,
      tags: ['study'],
      wordCount: 4,
      readingTime: 1,
      updatedAt: 2000,
      synced: false,
      deleted: false,
    });

    const changed = await applyRemoteNotes([
      {
        id: 'shared-note',
        title: 'Chapter 3',
        content: '<p>Newer edit from another device</p>',
        folderId: null,
        pinned: false,
        tags: ['study'],
        wordCount: 5,
        readingTime: 1,
        updatedAt: 3000,
        deleted: false,
        deletedAt: null,
      },
    ]);

    expect(changed).toBe(true);
    const all = await getAllNotes();
    expect(all).toHaveLength(2);

    const canonical = all.find((n) => n.id === 'shared-note');
    const conflict = all.find((n) => n.id !== 'shared-note');

    expect(canonical?.plainText).toBe('Newer edit from another device');
    expect(canonical?.synced).toBe(true);
    expect(conflict?.title).toBe('Chapter 3 (Conflict Copy)');
    expect(conflict?.plainText).toBe('My offline unsynced paragraph');
    expect(conflict?.synced).toBe(false);
  });

  it('unfiles active notes when their folder is deleted locally or remotely, and handles restore cleanly', async () => {
    await saveFolder({
      id: 'f1',
      name: 'Biology',
      color: '#059669',
      updatedAt: 1000,
      synced: true,
      deleted: false,
    });

    await saveNote({
      id: 'n-bio',
      title: 'Cell Division',
      content: '<p>Mitosis and meiosis</p>',
      folderId: 'f1',
      pinned: false,
      tags: [],
      wordCount: 3,
      readingTime: 1,
      updatedAt: 1100,
      synced: true,
      deleted: false,
    });

    await softDeleteFolder('f1');
    expect(await getAllFolders()).toHaveLength(0);
    const afterFolderDelete = await getAllNotes();
    expect(afterFolderDelete[0].folderId).toBeNull();

    // Soft-delete and restore note
    await softDeleteNote('n-bio');
    expect(await getAllNotes(false)).toHaveLength(0);
    await restoreNote('n-bio');
    expect(await getAllNotes(false)).toHaveLength(1);

    // Remote folder deletion also unfiles notes
    await applyRemoteFolders([
      {
        id: 'f2',
        name: 'Chemistry',
        color: '#3b82f6',
        updatedAt: 5000,
        deleted: false,
      },
    ]);
    await saveNote({
      ...afterFolderDelete[0],
      id: 'n-chem',
      folderId: 'f2',
      updatedAt: 5100,
    });
    await applyRemoteFolders([
      {
        id: 'f2',
        name: 'Chemistry',
        color: '#3b82f6',
        updatedAt: 6000,
        deleted: true,
        deletedAt: 6000,
      },
    ]);
    const chemNote = (await getAllNotes()).find((n) => n.id === 'n-chem');
    expect(chemNote?.folderId).toBeNull();
  });

  it('purges expired archived notes after 7 days and cleans up persisted AI chat history', async () => {
    const baseTime = 1_000_000;
    await saveNote({
      id: 'expired-note',
      title: 'Old Draft',
      content: '<p>Expired</p>',
      folderId: null,
      pinned: false,
      tags: [],
      wordCount: 1,
      readingTime: 1,
      updatedAt: baseTime,
      synced: true,
      deleted: true,
      deletedAt: baseTime,
    });

    await saveAiChatHistory('expired-note', [
      { id: 'm1', role: 'user', content: 'Summarize', timestamp: baseTime },
      { id: 'm2', role: 'assistant', content: 'Summary!', timestamp: baseTime + 1 },
    ]);
    expect(await getAiChatHistory('expired-note')).toHaveLength(2);

    const purged = await purgeExpiredArchivedNotes(
      baseTime + ARCHIVE_RETENTION_MS + 100
    );
    expect(purged).toEqual(['expired-note']);
    expect(await getAllNotes(true)).toHaveLength(0);
    expect(await getAiChatHistory('expired-note')).toHaveLength(0);

    // Direct save/clear AI chat test
    await saveAiChatHistory('active-note', [
      { id: 'm3', role: 'user', content: 'Quiz me', timestamp: baseTime },
    ]);
    expect(await getAiChatHistory('active-note')).toHaveLength(1);
    await clearAiChatHistory('active-note');
    expect(await getAiChatHistory('active-note')).toHaveLength(0);
  });
});
