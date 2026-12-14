import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  applyRemoteFolders,
  applyRemoteNotes,
  clearPendingRemoteNoteDeletes,
  getAllFolders,
  getAllNotes,
  getFolderById,
  getNoteById,
  getPendingRemoteNoteDeletes,
  getUnsyncedFolders,
  getUnsyncedNotes,
  markFoldersSyncedIfUnchanged,
  markNotesSyncedIfUnchanged,
  nextMonotonicTimestamp,
  purgeExpiredArchivedNotes,
  queuePendingRemoteNoteDeletes,
  reconcileMissingRemoteFolders,
  reconcileMissingRemoteNotes,
  removeRemotelyDeletedFolderById,
  removeRemotelyDeletedNoteById,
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
  deleted_at?: number | null;
}

interface RemoteNoteMeta {
  id: string;
  updated_at: number;
  deleted: boolean;
  deleted_at?: number | null;
}

interface RemoteNote extends RemoteNoteMeta {
  title: string;
  content: string;
  folder_id: string | null;
  subject?: string | null;
  pinned: boolean;
  tags: string[] | null;
  word_count: number;
  reading_time: number;
}

export interface SyncResult {
  status: 'synced' | 'offline' | 'unconfigured' | 'error';
  changed?: boolean;
  error?: string;
}

const PAGE_SIZE = 1000;
const FETCH_CHUNK_SIZE = 50;
const PUSH_NOTE_CHUNK_SIZE = 25;
const PUSH_FOLDER_CHUNK_SIZE = 100;

// Incremental delta sync state & periodic full reconciliation cadence (10 minutes)
const DELTA_CURSOR_OVERLAP_MS = 5_000;
const FULL_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;
const SYNC_CURSOR_STORAGE_KEY = 'folio-sync-delta-cursors';

let supportsDeletedAtColumn = true;
let supportsSubjectColumn = true;
let activeSyncPromise: Promise<SyncResult> | null = null;
let rerunAfterActive = false;
let lastFullReconcileAt = 0;

interface SyncCursors {
  foldersSince: number;
  notesSince: number;
}

function loadSyncCursors(): SyncCursors {
  if (typeof window === 'undefined') {
    return { foldersSince: 0, notesSince: 0 };
  }
  try {
    const raw = window.localStorage.getItem(SYNC_CURSOR_STORAGE_KEY);
    if (!raw) return { foldersSince: 0, notesSince: 0 };
    const parsed = JSON.parse(raw) as Partial<SyncCursors>;
    return {
      foldersSince:
        typeof parsed.foldersSince === 'number' && Number.isFinite(parsed.foldersSince)
          ? parsed.foldersSince
          : 0,
      notesSince:
        typeof parsed.notesSince === 'number' && Number.isFinite(parsed.notesSince)
          ? parsed.notesSince
          : 0,
    };
  } catch {
    return { foldersSince: 0, notesSince: 0 };
  }
}

function saveSyncCursors(cursors: SyncCursors): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      SYNC_CURSOR_STORAGE_KEY,
      JSON.stringify(cursors)
    );
  } catch {
    // Ignore storage errors
  }
}

export function resetSyncStateForTests(): void {
  supportsDeletedAtColumn = true;
  supportsSubjectColumn = true;
  activeSyncPromise = null;
  rerunAfterActive = false;
  lastFullReconcileAt = 0;
  saveSyncCursors({ foldersSince: 0, notesSince: 0 });
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function isMissingDeletedAtError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  const msg = String((err as { message?: string }).message || '');
  return (code === '42703' || code === 'PGRST204') && msg.includes('deleted_at');
}

function isMissingSubjectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  const msg = String((err as { message?: string }).message || '');
  return (code === '42703' || code === 'PGRST204') && msg.includes('subject');
}

function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message)
        : String(err);
  return /Failed to fetch|NetworkError|Load failed|fetch failed|ERR_INTERNET_DISCONNECTED/i.test(
    msg
  );
}

function formatSyncError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return 'Sync failed';
}

function toNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function mapRemoteFolder(rf: RemoteFolder) {
  const updatedAt = toNumber(rf.updated_at);
  const deletedAtRaw =
    rf.deleted_at !== undefined && rf.deleted_at !== null
      ? toNumber(rf.deleted_at, updatedAt)
      : null;
  return {
    id: rf.id,
    name: rf.name ?? 'Untitled',
    color: rf.color || '#c7882a',
    updatedAt,
    deleted: Boolean(rf.deleted),
    deletedAt: rf.deleted ? (deletedAtRaw ?? updatedAt) : null,
  };
}

function mapRemoteNote(
  rn: RemoteNote,
  activeRemoteFolderIds?: Set<string>
): Omit<Note, 'synced'> {
  const updatedAt = toNumber(rn.updated_at);
  const deleted = Boolean(rn.deleted);
  const deletedAtRaw =
    rn.deleted_at !== undefined && rn.deleted_at !== null
      ? toNumber(rn.deleted_at, updatedAt)
      : null;
  let folderId = rn.folder_id ?? null;
  if (
    folderId &&
    !deleted &&
    activeRemoteFolderIds &&
    !activeRemoteFolderIds.has(folderId)
  ) {
    folderId = null;
  }
  return {
    id: rn.id,
    title: rn.title ?? '',
    content: rn.content ?? '',
    folderId,
    subject:
      typeof rn.subject === 'string' && rn.subject.trim()
        ? rn.subject.trim()
        : null,
    pinned: Boolean(rn.pinned),
    tags: Array.isArray(rn.tags) ? rn.tags : [],
    wordCount: toNumber(rn.word_count, 0),
    readingTime: toNumber(rn.reading_time, 0),
    updatedAt,
    deleted,
    deletedAt: deleted ? (deletedAtRaw ?? updatedAt) : null,
  };
}

async function fetchRemoteFolders(sinceUpdatedAt = 0): Promise<RemoteFolder[]> {
  if (!supabase) return [];
  const rows: RemoteFolder[] = [];
  let from = 0;

  while (true) {
    const cols = supportsDeletedAtColumn
      ? 'id,name,color,updated_at,deleted,deleted_at'
      : 'id,name,color,updated_at,deleted';
    let query = supabase.from('folders').select(cols);
    if (sinceUpdatedAt > 0) {
      query = query.gte('updated_at', sinceUpdatedAt);
    }
    const { data, error } = await query
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      if (supportsDeletedAtColumn && isMissingDeletedAtError(error)) {
        supportsDeletedAtColumn = false;
        continue;
      }
      throw error;
    }

    const batch = (data || []) as unknown as RemoteFolder[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

async function fetchRemoteNoteMeta(
  sinceUpdatedAt = 0
): Promise<RemoteNoteMeta[]> {
  if (!supabase) return [];
  const rows: RemoteNoteMeta[] = [];
  let from = 0;

  while (true) {
    const cols = supportsDeletedAtColumn
      ? 'id,updated_at,deleted,deleted_at'
      : 'id,updated_at,deleted';
    let query = supabase.from('notes').select(cols);
    if (sinceUpdatedAt > 0) {
      query = query.gte('updated_at', sinceUpdatedAt);
    }
    const { data, error } = await query
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      if (supportsDeletedAtColumn && isMissingDeletedAtError(error)) {
        supportsDeletedAtColumn = false;
        continue;
      }
      throw error;
    }

    const batch = (data || []) as unknown as RemoteNoteMeta[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

async function fetchRemoteNotesByIds(ids: string[]): Promise<RemoteNote[]> {
  if (!supabase || ids.length === 0) return [];
  const results: RemoteNote[] = [];

  for (const chunk of chunkArray(ids, FETCH_CHUNK_SIZE)) {
    const cols = [
      'id',
      'title',
      'content',
      'folder_id',
      ...(supportsSubjectColumn ? ['subject'] : []),
      'pinned',
      'tags',
      'word_count',
      'reading_time',
      'updated_at',
      'deleted',
      ...(supportsDeletedAtColumn ? ['deleted_at'] : []),
    ].join(',');
    const { data, error } = await supabase
      .from('notes')
      .select(cols)
      .in('id', chunk);

    if (error) {
      if (supportsDeletedAtColumn && isMissingDeletedAtError(error)) {
        supportsDeletedAtColumn = false;
        return fetchRemoteNotesByIds(ids);
      }
      if (supportsSubjectColumn && isMissingSubjectError(error)) {
        supportsSubjectColumn = false;
        return fetchRemoteNotesByIds(ids);
      }
      throw error;
    }

    results.push(...((data || []) as unknown as RemoteNote[]));
  }

  return results;
}

async function upsertFoldersRemote(
  folders: Folder[]
): Promise<void> {
  if (!supabase || folders.length === 0) return;

  for (const chunk of chunkArray(folders, PUSH_FOLDER_CHUNK_SIZE)) {
    const buildPayload = () =>
      chunk.map((f) => {
        const base: RemoteFolder = {
          id: f.id,
          name: f.name,
          color: f.color,
          updated_at: f.updatedAt,
          deleted: f.deleted,
        };
        if (supportsDeletedAtColumn) {
          base.deleted_at = f.deleted ? (f.deletedAt ?? f.updatedAt) : null;
        }
        return base;
      });

    let { error } = await supabase
      .from('folders')
      .upsert(buildPayload(), { onConflict: 'id' });
    if (error && supportsDeletedAtColumn && isMissingDeletedAtError(error)) {
      supportsDeletedAtColumn = false;
      ({ error } = await supabase
        .from('folders')
        .upsert(buildPayload(), { onConflict: 'id' }));
    }
    if (error) throw error;

    await markFoldersSyncedIfUnchanged(
      chunk.map((f) => ({ id: f.id, updatedAt: f.updatedAt }))
    );
  }
}

async function upsertSingleNoteRemote(
  note: Note,
  safeFolderId: string | null
): Promise<void> {
  if (!supabase) return;
  const buildRow = (): RemoteNote => {
    const row: RemoteNote = {
      id: note.id,
      title: note.title,
      content: note.content,
      folder_id: safeFolderId,
      pinned: note.pinned,
      tags: note.tags,
      word_count: note.wordCount,
      reading_time: note.readingTime,
      updated_at: note.updatedAt,
      deleted: note.deleted,
    };
    if (supportsSubjectColumn) {
      row.subject = note.subject ?? null;
    }
    if (supportsDeletedAtColumn) {
      row.deleted_at = note.deleted ? (note.deletedAt ?? note.updatedAt) : null;
    }
    return row;
  };

  let { error } = await supabase
    .from('notes')
    .upsert(buildRow(), { onConflict: 'id' });
  if (error && supportsDeletedAtColumn && isMissingDeletedAtError(error)) {
    supportsDeletedAtColumn = false;
    ({ error } = await supabase
      .from('notes')
      .upsert(buildRow(), { onConflict: 'id' }));
  }
  if (error && supportsSubjectColumn && isMissingSubjectError(error)) {
    supportsSubjectColumn = false;
    ({ error } = await supabase
      .from('notes')
      .upsert(buildRow(), { onConflict: 'id' }));
  }
  if (error) throw error;

  await markNotesSyncedIfUnchanged([
    { id: note.id, updatedAt: note.updatedAt },
  ]);
}

async function upsertNotesBatchRemote(
  items: Array<{ note: Note; safeFolderId: string | null }>
): Promise<void> {
  if (!supabase || items.length === 0) return;

  for (const chunk of chunkArray(items, PUSH_NOTE_CHUNK_SIZE)) {
    const buildPayload = () =>
      chunk.map(({ note, safeFolderId }) => {
        const row: RemoteNote = {
          id: note.id,
          title: note.title,
          content: note.content,
          folder_id: safeFolderId,
          pinned: note.pinned,
          tags: note.tags,
          word_count: note.wordCount,
          reading_time: note.readingTime,
          updated_at: note.updatedAt,
          deleted: note.deleted,
        };
        if (supportsSubjectColumn) {
          row.subject = note.subject ?? null;
        }
        if (supportsDeletedAtColumn) {
          row.deleted_at = note.deleted
            ? (note.deletedAt ?? note.updatedAt)
            : null;
        }
        return row;
      });

    let { error } = await supabase
      .from('notes')
      .upsert(buildPayload(), { onConflict: 'id' });
    if (error && supportsDeletedAtColumn && isMissingDeletedAtError(error)) {
      supportsDeletedAtColumn = false;
      ({ error } = await supabase
        .from('notes')
        .upsert(buildPayload(), { onConflict: 'id' }));
    }
    if (error && supportsSubjectColumn && isMissingSubjectError(error)) {
      supportsSubjectColumn = false;
      ({ error } = await supabase
        .from('notes')
        .upsert(buildPayload(), { onConflict: 'id' }));
    }

    if (error) {
      // Fallback to individual upserts so a single bad row never blocks other notes
      let firstErr: unknown = null;
      for (const item of chunk) {
        try {
          await upsertSingleNoteRemote(item.note, item.safeFolderId);
        } catch (singleErr) {
          if (!firstErr) firstErr = singleErr;
        }
      }
      if (firstErr) throw firstErr;
      continue;
    }

    await markNotesSyncedIfUnchanged(
      chunk.map(({ note }) => ({ id: note.id, updatedAt: note.updatedAt }))
    );
  }
}

export async function deleteRemoteNotes(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  queuePendingRemoteNoteDeletes(ids);
  if (!isSupabaseConfigured || !supabase) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  for (const chunk of chunkArray(ids, 100)) {
    try {
      const { error } = await supabase.from('notes').delete().in('id', chunk);
      if (!error) {
        clearPendingRemoteNoteDeletes(chunk);
      }
    } catch {
      // Queued IDs remain in pending storage and will be retried on next sync
    }
  }
}

async function performSyncOnce(): Promise<SyncResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { status: 'unconfigured' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'offline' };
  }

  let localChanged = false;
  const now = Date.now();
  const canWriteRemote = true;

  // Check whether to run a full ID reconciliation vs an incremental delta query
  const localNotesBeforePull = await getAllNotes(true);
  const localFoldersBeforePull = await getAllFolders(true);
  const savedCursors = loadSyncCursors();

  const shouldFullReconcile =
    lastFullReconcileAt === 0 ||
    now - lastFullReconcileAt >= FULL_RECONCILE_INTERVAL_MS ||
    (localNotesBeforePull.length === 0 && localFoldersBeforePull.length === 0);

  const folderSince = shouldFullReconcile
    ? 0
    : Math.max(0, savedCursors.foldersSince - DELTA_CURSOR_OVERLAP_MS);
  const noteSince = shouldFullReconcile
    ? 0
    : Math.max(0, savedCursors.notesSince - DELTA_CURSOR_OVERLAP_MS);

  // 0. If authenticated teacher, purge expired archived notes and flush pending remote deletes
  if (canWriteRemote) {
    const expiredLocalIds = await purgeExpiredArchivedNotes(now);
    if (expiredLocalIds.length > 0) {
      localChanged = true;
    }

    const pendingDeleteIds = getPendingRemoteNoteDeletes();
    if (pendingDeleteIds.length > 0) {
      for (const chunk of chunkArray(pendingDeleteIds, 100)) {
        const { error } = await supabase
          .from('notes')
          .delete()
          .in('id', chunk);
        if (error) throw error;
        clearPendingRemoteNoteDeletes(chunk);
      }
    }
  }

  // 1. Pull remote folders (full on boot/periodic, delta otherwise)
  const remoteFolders = await fetchRemoteFolders(folderSince);
  const mappedRemoteFolders = remoteFolders.map(mapRemoteFolder);
  let maxFolderCursor = savedCursors.foldersSince;
  for (const rf of mappedRemoteFolders) {
    if (rf.updatedAt > maxFolderCursor) maxFolderCursor = rf.updatedAt;
  }

  if (shouldFullReconcile) {
    const fullFolderIdSet = new Set(mappedRemoteFolders.map((f) => f.id));
    if (await reconcileMissingRemoteFolders(fullFolderIdSet)) {
      localChanged = true;
    }
  }

  if (await applyRemoteFolders(mappedRemoteFolders)) {
    localChanged = true;
  }

  // Build authoritative folder sets from updated local DB + pulled folders
  const allFoldersAfterPull = await getAllFolders(true);
  const folderLookup = new Map(allFoldersAfterPull.map((f) => [f.id, f]));

  // Push unsynced local folders only if teacher mode is unlocked
  if (canWriteRemote) {
    const unsyncedFolders = await getUnsyncedFolders();
    const foldersToPush = unsyncedFolders.filter((lf) => {
      const rf = mappedRemoteFolders.find((r) => r.id === lf.id);
      return !rf || lf.updatedAt >= rf.updatedAt;
    });
    if (foldersToPush.length > 0) {
      await upsertFoldersRemote(foldersToPush);
      for (const f of foldersToPush) {
        folderLookup.set(f.id, { ...f, synced: true });
        if (f.updatedAt > maxFolderCursor) maxFolderCursor = f.updatedAt;
      }
    }
  }

  const allKnownFolderIds = new Set<string>(folderLookup.keys());
  const activeFolderIds = new Set<string>();
  for (const [id, folder] of folderLookup) {
    if (!folder.deleted) activeFolderIds.add(id);
  }

  // 2. Pull remote note metadata (full on boot/periodic, delta otherwise)
  const remoteNoteMetaList = await fetchRemoteNoteMeta(noteSince);
  const pendingDeleteSet = canWriteRemote
    ? new Set(getPendingRemoteNoteDeletes())
    : new Set<string>();
  const expiredRemoteIds: string[] = [];
  const remoteMetaMap = new Map<string, RemoteNoteMeta>();
  let maxNoteCursor = savedCursors.notesSince;

  for (const meta of remoteNoteMetaList) {
    if (pendingDeleteSet.has(meta.id)) continue;
    const updatedAt = toNumber(meta.updated_at);
    if (updatedAt > maxNoteCursor) maxNoteCursor = updatedAt;
    const deletedAt =
      meta.deleted_at !== undefined && meta.deleted_at !== null
        ? toNumber(meta.deleted_at, updatedAt)
        : updatedAt;
    if (meta.deleted && now - deletedAt >= ARCHIVE_RETENTION_MS) {
      if (canWriteRemote) {
        expiredRemoteIds.push(meta.id);
      }
      continue;
    }
    remoteMetaMap.set(meta.id, {
      ...meta,
      updated_at: updatedAt,
      deleted: Boolean(meta.deleted),
      deleted_at: meta.deleted ? deletedAt : null,
    });
  }

  if (canWriteRemote && expiredRemoteIds.length > 0) {
    for (const chunk of chunkArray(expiredRemoteIds, 100)) {
      await supabase.from('notes').delete().in('id', chunk);
    }
  }

  if (shouldFullReconcile) {
    if (await reconcileMissingRemoteNotes(new Set(remoteMetaMap.keys()))) {
      localChanged = true;
    }
    lastFullReconcileAt = now;
  }

  const freshLocalNotes = await getAllNotes(true);
  const localNoteMap = new Map<string, Note>(
    freshLocalNotes.map((n) => [n.id, n])
  );

  const idsToFetch: string[] = [];
  for (const [id, meta] of remoteMetaMap) {
    const local = localNoteMap.get(id);
    if (!local || meta.updated_at > local.updatedAt) {
      idsToFetch.push(id);
    }
  }

  if (idsToFetch.length > 0) {
    const fetchedRemoteNotes = await fetchRemoteNotesByIds(idsToFetch);
    const mappedNotes = fetchedRemoteNotes.map((rn) =>
      mapRemoteNote(rn, activeFolderIds)
    );
    if (await applyRemoteNotes(mappedNotes)) {
      localChanged = true;
    }
  }

  // 3. Push unsynced local notes only when teacher mode is unlocked
  if (canWriteRemote) {
    const unsyncedNotes = await getUnsyncedNotes();
    const notesToPush: Array<{ note: Note; safeFolderId: string | null }> = [];

    for (const note of unsyncedNotes) {
      const remoteMeta = remoteMetaMap.get(note.id);
      if (remoteMeta && remoteMeta.updated_at > note.updatedAt) {
        continue;
      }

      let safeFolderId = note.folderId;
      if (safeFolderId) {
        if (!allKnownFolderIds.has(safeFolderId)) {
          const localFolder = await getFolderById(safeFolderId);
          if (localFolder && !localFolder.deleted) {
            await upsertFoldersRemote([localFolder]);
            allKnownFolderIds.add(safeFolderId);
            activeFolderIds.add(safeFolderId);
          } else {
            safeFolderId = null;
            const fixedNote: Note = {
              ...note,
              folderId: null,
              updatedAt: nextMonotonicTimestamp(note.updatedAt),
              synced: false,
            };
            await saveNote(fixedNote);
            notesToPush.push({ note: fixedNote, safeFolderId: null });
            localChanged = true;
            continue;
          }
        } else if (!activeFolderIds.has(safeFolderId) && !note.deleted) {
          safeFolderId = null;
          const fixedNote: Note = {
            ...note,
            folderId: null,
            updatedAt: nextMonotonicTimestamp(note.updatedAt),
            synced: false,
          };
          await saveNote(fixedNote);
          notesToPush.push({ note: fixedNote, safeFolderId: null });
          localChanged = true;
          continue;
        }
      }

      notesToPush.push({ note, safeFolderId });
      if (note.updatedAt > maxNoteCursor) maxNoteCursor = note.updatedAt;
    }

    if (notesToPush.length > 0) {
      await upsertNotesBatchRemote(notesToPush);
    }
  }

  saveSyncCursors({
    foldersSince: maxFolderCursor,
    notesSince: maxNoteCursor,
  });

  return { status: 'synced', changed: localChanged };
}

async function performSyncWithRetry(): Promise<SyncResult> {
  try {
    return await performSyncOnce();
  } catch (firstErr) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { status: 'offline' };
    }
    if (isNetworkError(firstErr)) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { status: 'offline' };
      }
      try {
        return await performSyncOnce();
      } catch (retryErr) {
        if (
          isNetworkError(retryErr) &&
          typeof navigator !== 'undefined' &&
          !navigator.onLine
        ) {
          return { status: 'offline' };
        }
        return { status: 'error', error: formatSyncError(retryErr) };
      }
    }
    return { status: 'error', error: formatSyncError(firstErr) };
  }
}

export async function syncWithSupabase(): Promise<SyncResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { status: 'unconfigured' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'offline' };
  }

  if (activeSyncPromise) {
    rerunAfterActive = true;
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    let anyChanged = false;
    let lastResult: SyncResult = { status: 'synced', changed: false };
    do {
      rerunAfterActive = false;
      lastResult = await performSyncWithRetry();
      if (lastResult.changed) anyChanged = true;
      if (lastResult.status !== 'synced') break;
    } while (rerunAfterActive);

    return {
      ...lastResult,
      changed: anyChanged || Boolean(lastResult.changed),
    };
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}

async function pullSingleRealtimeNote(
  noteId: string,
  hintFolderId?: string | null
): Promise<boolean> {
  if (!supabase) return false;

  if (hintFolderId) {
    const existingFolder = await getFolderById(hintFolderId);
    if (!existingFolder) {
      const cols = supportsDeletedAtColumn
        ? 'id,name,color,updated_at,deleted,deleted_at'
        : 'id,name,color,updated_at,deleted';
      const { data: folderData } = await supabase
        .from('folders')
        .select(cols)
        .eq('id', hintFolderId)
        .maybeSingle();
      if (folderData) {
        await applyRemoteFolders([
          mapRemoteFolder(folderData as unknown as RemoteFolder),
        ]);
      }
    }
  }

  const fetched = await fetchRemoteNotesByIds([noteId]);
  if (fetched.length === 0) return false;

  const localFolders = await getAllFolders(false);
  const activeFolderIds = new Set(localFolders.map((f) => f.id));
  return applyRemoteNotes(
    fetched.map((rn) => mapRemoteNote(rn, activeFolderIds))
  );
}

export function subscribeToRealtimeSync(
  onRemoteApplied: () => void
): () => void {
  if (!isSupabaseConfigured || !supabase) {
    return () => {};
  }

  let disposed = false;
  let channel: RealtimeChannel | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let wasDisconnected = false;

  const scheduleFallbackSync = () => {
    if (disposed) return;
    if (fallbackSyncTimer) clearTimeout(fallbackSyncTimer);
    fallbackSyncTimer = setTimeout(() => {
      fallbackSyncTimer = null;
      if (disposed) return;
      void syncWithSupabase().then((res) => {
        if (!disposed && res.status === 'synced' && res.changed) {
          onRemoteApplied();
        }
      });
    }, 250);
  };

  const cleanupChannel = () => {
    if (channel && supabase) {
      const ch = channel;
      channel = null;
      void supabase.removeChannel(ch);
    }
  };

  const connect = () => {
    if (disposed || !supabase) return;
    cleanupChannel();

    channel = supabase
      .channel(`folio-sync-${Math.random().toString(36).slice(2, 9)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'folders' },
        (payload) => {
          if (disposed) return;
          void (async () => {
            try {
              if (payload.eventType === 'DELETE') {
                const oldId = (payload.old as { id?: string } | null)?.id;
                if (oldId && (await removeRemotelyDeletedFolderById(oldId))) {
                  onRemoteApplied();
                }
                return;
              }

              const rf = payload.new as Partial<RemoteFolder> | null;
              if (!rf?.id) return;
              const incomingUpdatedAt = toNumber(rf.updated_at);
              const local = await getFolderById(rf.id);
              if (local && local.updatedAt >= incomingUpdatedAt) {
                return;
              }

              const changed = await applyRemoteFolders([
                mapRemoteFolder(rf as RemoteFolder),
              ]);
              if (changed && !disposed) {
                onRemoteApplied();
              }
            } catch {
              scheduleFallbackSync();
            }
          })();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notes' },
        (payload) => {
          if (disposed) return;
          void (async () => {
            try {
              if (payload.eventType === 'DELETE') {
                const oldId = (payload.old as { id?: string } | null)?.id;
                if (oldId && (await removeRemotelyDeletedNoteById(oldId))) {
                  onRemoteApplied();
                }
                return;
              }

              const rn = payload.new as Partial<RemoteNote> | null;
              if (!rn?.id) return;
              const incomingUpdatedAt = toNumber(rn.updated_at);
              const local = await getNoteById(rn.id);
              if (local && local.updatedAt >= incomingUpdatedAt) {
                return;
              }

              const changed = await pullSingleRealtimeNote(
                rn.id,
                rn.folder_id
              );
              if (changed && !disposed) {
                onRemoteApplied();
              }
            } catch {
              scheduleFallbackSync();
            }
          })();
        }
      )
      .subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          if (wasDisconnected) {
            wasDisconnected = false;
            scheduleFallbackSync();
          }
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          wasDisconnected = true;
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (
              !disposed &&
              (typeof navigator === 'undefined' || navigator.onLine)
            ) {
              connect();
            }
          }, 2500);
        }
      });
  };

  connect();

  const handleOnline = () => {
    if (disposed) return;
    wasDisconnected = true;
    connect();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
  }

  return () => {
    disposed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (fallbackSyncTimer) clearTimeout(fallbackSyncTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline);
    }
    cleanupChannel();
  };
}
