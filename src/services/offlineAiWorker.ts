import { env, pipeline, type TextGenerationPipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';

let generatorPromise: Promise<TextGenerationPipeline> | null = null;

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
      const adapter = await gpu?.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fallback to wasm
  }
  return 'wasm';
}

async function getGenerator(): Promise<TextGenerationPipeline> {
  if (!generatorPromise) {
    generatorPromise = (async () => {
      const device = await detectDevice();
      const fileProgress = new Map<string, { loaded: number; total: number }>();

      const pipe = await pipeline('text-generation', MODEL_ID, {
        dtype: 'q4',
        device,
        progress_callback: (info: {
          status?: string;
          file?: string;
          loaded?: number;
          total?: number;
          progress?: number;
        }) => {
          if (info.status === 'progress' && info.file) {
            fileProgress.set(info.file, {
              loaded: info.loaded ?? 0,
              total: info.total ?? 0,
            });
            let totalLoaded = 0;
            let totalSize = 0;
            for (const entry of fileProgress.values()) {
              totalLoaded += entry.loaded;
              totalSize += entry.total;
            }
            const percent =
              totalSize > 0
                ? Math.min(99, Math.round((totalLoaded / totalSize) * 100))
                : Math.round(info.progress ?? 0);

            self.postMessage({
              type: 'progress',
              percent,
              file: info.file,
              loaded: totalLoaded,
              total: totalSize,
            });
          } else if (info.status === 'done' && info.file) {
            self.postMessage({
              type: 'file-done',
              file: info.file,
            });
          }
        },
      });

      return pipe;
    })().catch((err) => {
      generatorPromise = null;
      throw err;
    });
  }

  return generatorPromise;
}

interface WorkerRequest {
  id: string;
  type: 'init' | 'generate';
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, messages } = event.data;

  try {
    const generator = await getGenerator();

    if (type === 'init') {
      self.postMessage({ id, type: 'ready' });
      return;
    }

    if (type === 'generate') {
      const output = await generator(messages ?? [], {
        max_new_tokens: 512,
        temperature: 0.4,
        do_sample: true,
        return_full_text: false,
      });

      const first = Array.isArray(output) ? output[0] : output;
      const generated = (first as { generated_text?: unknown })?.generated_text;

      let reply = '';
      if (typeof generated === 'string') {
        reply = generated.trim();
      } else if (Array.isArray(generated)) {
        const last = generated[generated.length - 1] as { content?: string } | undefined;
        reply = String(last?.content ?? '').trim();
      }

      self.postMessage({ id, type: 'result', reply });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Offline AI error';
    self.postMessage({ id, type: 'error', error: message });
  }
});
