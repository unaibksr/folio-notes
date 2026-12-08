export interface OfflineDownloadProgress {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  file?: string;
}

const OFFLINE_DOWNLOADED_KEY = 'folio-offline-ai-downloaded';

let workerInstance: Worker | null = null;
let isModelLoadedInMemory = false;

interface PendingRequest {
  resolve: (value: string) => void;
  reject: (reason: Error) => void;
  onProgress?: (progress: OfflineDownloadProgress) => void;
}

const pending = new Map<string, PendingRequest>();

function nextReqId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function isOfflineModelDownloaded(): boolean {
  try {
    return localStorage.getItem(OFFLINE_DOWNLOADED_KEY) === '1';
  } catch {
    return false;
  }
}

function setOfflineModelDownloaded(downloaded: boolean): void {
  try {
    if (downloaded) {
      localStorage.setItem(OFFLINE_DOWNLOADED_KEY, '1');
    } else {
      localStorage.removeItem(OFFLINE_DOWNLOADED_KEY);
    }
  } catch {
    // ignore
  }
}

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL('./offlineAiWorker.ts', import.meta.url),
      { type: 'module' }
    );

    workerInstance.addEventListener('message', (event) => {
      const data = event.data as {
        id?: string;
        type: 'progress' | 'file-done' | 'ready' | 'result' | 'error';
        percent?: number;
        loaded?: number;
        total?: number;
        file?: string;
        reply?: string;
        error?: string;
      };

      if (data.type === 'progress') {
        for (const req of pending.values()) {
          req.onProgress?.({
            percent: data.percent ?? 0,
            loadedBytes: data.loaded ?? 0,
            totalBytes: data.total ?? 0,
            file: data.file,
          });
        }
        return;
      }

      if (!data.id) return;
      const req = pending.get(data.id);
      if (!req) return;
      pending.delete(data.id);

      if (data.type === 'ready') {
        isModelLoadedInMemory = true;
        setOfflineModelDownloaded(true);
        req.resolve('ready');
      } else if (data.type === 'result') {
        isModelLoadedInMemory = true;
        setOfflineModelDownloaded(true);
        req.resolve(data.reply || '');
      } else if (data.type === 'error') {
        req.reject(new Error(data.error || 'Offline AI failed'));
      }
    });

    workerInstance.addEventListener('error', (err) => {
      for (const [id, req] of pending.entries()) {
        req.reject(new Error(err.message || 'Offline AI worker crashed'));
        pending.delete(id);
      }
      workerInstance = null;
      isModelLoadedInMemory = false;
    });
  }

  return workerInstance;
}

export function isOfflineModelReadyInMemory(): boolean {
  return isModelLoadedInMemory;
}

export function downloadAndInitOfflineModel(
  onProgress?: (progress: OfflineDownloadProgress) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const id = nextReqId();
    pending.set(id, {
      resolve: () => resolve(),
      reject,
      onProgress,
    });
    getWorker().postMessage({ id, type: 'init' });
  });
}

export function generateOfflineReply(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  onProgress?: (progress: OfflineDownloadProgress) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = nextReqId();
    pending.set(id, {
      resolve,
      reject,
      onProgress,
    });
    getWorker().postMessage({ id, type: 'generate', messages });
  });
}

export async function clearOfflineModelCache(): Promise<void> {
  setOfflineModelDownloaded(false);
  isModelLoadedInMemory = false;
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  if (typeof caches !== 'undefined') {
    await caches.delete('transformers-cache');
  }
}
