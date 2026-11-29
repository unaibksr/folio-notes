import {
  getAllFolders,
  getAllNotes,
  getDb,
  getUnsyncedFolders,
  getUnsyncedNotes,
  purgeExpiredArchivedNotes,
  saveFolder,
  saveNote,
} from '../db/indexedDb';
import type { Folder, Note } from '../types/note';
import { ARCHIVE_RETENTION_MS } from '../utils/text';
import { isSupabaseConfigured, supabase } from './supabaseClient';

interface RemoteFolder {
  id: string;
  name: string;
  color: string;
  updated_at: number;
  deleted: boolean;
}

interface RemoteNote {
  id: string;
  title: string;
  content: string;
  folder_id: string | null;
  pinned: boolean;
  tags: string[];
  word_count: number;
  reading_time: number;
  updated_at: number;
  deleted: boolean;
}

export interface SyncResult {
  status: 'synced' | 'offline' | 'unconfigured' | 'error';
  error?: string;
}

export async function deleteRemoteNotes(ids: string[]): Promise<void> {
  if (!isSupabaseConfigured || !supabase || ids.length === 0) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await supabase.from('notes').delete().in('id', ids);
  } catch {
    // Best-effort remote cleanup; local deletion already completed
  }
}

export async function syncWithSupabase(): Promise<SyncResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { status: 'unconfigured' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'offline' };
  }

  try {
    // 0. Purge expired archived notes locally and remotely before syncing
    const expiredLocalIds = await purgeExpiredArchivedNotes();
    if (expiredLocalIds.length > 0) {
      await supabase.from('notes').delete().in('id', expiredLocalIds);
    }

    // 1. Push unsynced folders first (notes reference folder_id)
    const unsyncedFolders = await getUnsyncedFolders();
    if (unsyncedFolders.length > 0) {
      const payload: RemoteFolder[] = unsyncedFolders.map((f) => ({
        id: f.id,
        name: f.name,
        color: f.color,
        updated_at: f.updatedAt,
        deleted: f.deleted,
      }));
      const { error } = await supabase.from('folders').upsert(payload, { onConflict: 'id' });
      if (error) throw error;

      for (const f of unsyncedFolders) {
        await saveFolder({ ...f, synced: true });
      }
    }

    // 2. Push unsynced notes
    const unsyncedNotes = await getUnsyncedNotes();
    if (unsyncedNotes.length > 0) {
      const payload: RemoteNote[] = unsyncedNotes.map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
        folder_id: n.folderId,
        pinned: n.pinned,
        tags: n.tags,
        word_count: n.wordCount,
        reading_time: n.readingTime,
        updated_at: n.updatedAt,
        deleted: n.deleted,
      }));
      const { error } = await supabase.from('notes').upsert(payload, { onConflict: 'id' });
      if (error) throw error;

      for (const n of unsyncedNotes) {
        await saveNote({ ...n, synced: true });
      }
    }

    // 3. Pull remote folders and resolve conflicts by updatedAt
    const { data: remoteFolders, error: pullFoldersErr } = await supabase
      .from('folders')
      .select('id,name,color,updated_at,deleted');
    if (pullFoldersErr) throw pullFoldersErr;

    const db = await getDb();
    const localFolders = await getAllFolders(true);
    const localFolderMap = new Map<string, Folder>(localFolders.map((f) => [f.id, f]));

    for (const rf of (remoteFolders || []) as RemoteFolder[]) {
      const local = localFolderMap.get(rf.id);
      if (!local || rf.updated_at > local.updatedAt) {
        await db.put('folders', {
          id: rf.id,
          name: rf.name,
          color: rf.color,
          updatedAt: rf.updated_at,
          deleted: rf.deleted,
          synced: true,
        });
      }
    }

    // 4. Pull remote notes and resolve conflicts by updatedAt
    const { data: remoteNotes, error: pullNotesErr } = await supabase
      .from('notes')
      .select('id,title,content,folder_id,pinned,tags,word_count,reading_time,updated_at,deleted');
    if (pullNotesErr) throw pullNotesErr;

    const localNotes = await getAllNotes(true);
    const localNoteMap = new Map<string, Note>(localNotes.map((n) => [n.id, n]));
    const now = Date.now();
    const expiredRemoteIds: string[] = [];

    for (const rn of (remoteNotes || []) as RemoteNote[]) {
      if (rn.deleted && now - rn.updated_at >= ARCHIVE_RETENTION_MS) {
        expiredRemoteIds.push(rn.id);
        continue;
      }
      const local = localNoteMap.get(rn.id);
      if (!local || rn.updated_at > local.updatedAt) {
        await db.put('notes', {
          id: rn.id,
          title: rn.title,
          content: rn.content,
          folderId: rn.folder_id,
          pinned: rn.pinned,
          tags: rn.tags || [],
          wordCount: rn.word_count,
          readingTime: rn.reading_time,
          updatedAt: rn.updated_at,
          deleted: rn.deleted,
          deletedAt: rn.deleted ? (local?.deletedAt ?? rn.updated_at) : null,
          synced: true,
        });
      }
    }

    if (expiredRemoteIds.length > 0) {
      await supabase.from('notes').delete().in('id', expiredRemoteIds);
    }

    return { status: 'synced' };
  } catch (err) {
    return {
      status: 'error',
      error: err instanceof Error ? err.message : 'Sync failed',
    };
  }
}
