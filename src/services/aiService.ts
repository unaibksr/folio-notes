import {
  isSupabaseConfigured,
  supabase,
  supabaseAnonKey,
  supabaseUrl,
} from './supabaseClient';

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface AiNoteContext {
  title: string;
  topic?: string;
  content: string;
  selectedText?: string;
}

export type AiErrorCode = 'MISSING_API_KEY' | 'API_ERROR';

export class AiError extends Error {
  code: AiErrorCode;

  constructor(code: AiErrorCode, message: string) {
    super(message);
    this.name = 'AiError';
    this.code = code;
  }
}

const GEMINI_API_KEY_STORAGE = 'folio-gemini-api-key';
const GROQ_API_KEY_STORAGE = 'folio-groq-api-key';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GROQ_TRANSCRIPTION_ENDPOINT =
  'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
const GROQ_TRANSCRIPTION_TIMEOUT_MS = 25_000;
const FREE_AI_ENDPOINT =
  'https://devtoolbox-api.devtoolbox-api.workers.dev/ai/generate';
const MAX_NOTE_CHARS_ONLINE = 24000;
const MAX_FREE_AI_TOTAL_CHARS = 8000;
const EDGE_FUNCTION_TIMEOUT_MS = 15_000;
const GEMINI_TIMEOUT_MS = 35_000;
const FREE_AI_TIMEOUT_MS = 25_000;
const STREAM_IDLE_TIMEOUT_MS = 20_000;
const EDGE_FUNCTION_COOLDOWN_MS = 5 * 60_000;
const FREE_AI_MAX_ATTEMPTS = 2;
const FREE_AI_STREAM_WORDS_PER_CHUNK = 3;
const FREE_AI_STREAM_INTERVAL_MS = 18;

let edgeFunctionCooldownUntil = 0;

export function resetAiServiceState(): void {
  edgeFunctionCooldownUntil = 0;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function createLinkedController(
  userSignal?: AbortSignal,
  timeoutMs?: number
): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const onUserAbort = () => {
    controller.abort();
  };

  if (userSignal) {
    if (userSignal.aborted) {
      controller.abort();
    } else {
      userSignal.addEventListener('abort', onUserAbort, { once: true });
    }
  }

  if (timeoutMs && timeoutMs > 0 && !controller.signal.aborted) {
    timerId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timerId !== undefined) clearTimeout(timerId);
      userSignal?.removeEventListener('abort', onUserAbort);
    },
  };
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function getStoredGeminiApiKey(): string {
  try {
    return (sessionStorage.getItem(GEMINI_API_KEY_STORAGE) ||
      localStorage.getItem(GEMINI_API_KEY_STORAGE) ||
      '').trim();
  } catch {
    return '';
  }
}

export function setStoredGeminiApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    // Prefer sessionStorage so personal API keys do not linger indefinitely on shared browsers
    localStorage.removeItem(GEMINI_API_KEY_STORAGE);
    if (trimmed) {
      sessionStorage.setItem(GEMINI_API_KEY_STORAGE, trimmed);
    } else {
      sessionStorage.removeItem(GEMINI_API_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

export function getStoredGroqApiKey(): string {
  try {
    const stored = (
      sessionStorage.getItem(GROQ_API_KEY_STORAGE) ||
      localStorage.getItem(GROQ_API_KEY_STORAGE) ||
      ''
    ).trim();
    if (stored) return stored;
  } catch {
    // ignore storage errors
  }
  const envKey = (
    import.meta.env?.VITE_GROQ_API_KEY as string | undefined
  )?.trim();
  return envKey || '';
}

export function setStoredGroqApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    localStorage.removeItem(GROQ_API_KEY_STORAGE);
    if (trimmed) {
      sessionStorage.setItem(GROQ_API_KEY_STORAGE, trimmed);
    } else {
      sessionStorage.removeItem(GROQ_API_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

function buildSystemInstruction(
  noteContext: AiNoteContext,
  maxChars: number
): string {
  const title = noteContext.title.trim() || 'Untitled Note';
  const topic = noteContext.topic?.trim() || 'General';
  const selectedText = (noteContext.selectedText || '').trim();
  const raw = noteContext.content.trim();
  const content =
    raw.length > maxChars
      ? `${raw.slice(0, maxChars)}\n\n[Note truncated for length]`
      : raw;

  const lines = [
    'You are Folio AI, a friendly, easy-to-understand study and writing assistant embedded inside a minimalist notes app.',
    'Always explain things clearly using simple, everyday vocabulary at CEFR A1 to B2 level. Avoid complex, obscure, or overly academic words.',
    'If the note contains a difficult or technical term, explain it in plain, simple words with a short everyday example.',
    'Keep sentences short and easy to follow, using simple bullet points when helpful.',
    'Do not wrap plain numbers (such as 5 or 10) in $...$ LaTeX delimiters. Write plain numbers normally, and only use $...$ or $$...$$ for actual mathematical expressions, equations, fractions, or symbols.',
    "Help the user understand the note's topic, clarify concepts, summarize, create quizzes/flashcards, or answer questions about the note's text.",
    'Stay grounded in the note when the user asks about it, and clearly expand with helpful background knowledge when asked about the topic.',
    'If the note is written in Urdu or Arabic, respond naturally in simple, easy-to-understand wording in the same language unless the user asks in English.',
    '',
    `Note Title: ${title}`,
    `Folder / Topic: ${topic}`,
  ];

  if (selectedText) {
    lines.push(
      `Highlighted Selection:\n"""\n${selectedText.slice(0, 3000)}\n"""`
    );
  }

  lines.push(
    content
      ? `Note Content:\n"""\n${content}\n"""`
      : 'Note Content: (empty note)'
  );

  return lines.join('\n');
}

function buildFreeAiMessages(
  noteContext: AiNoteContext,
  messages: AiMessage[],
  prompt: string
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const safePrompt =
    prompt.length > 2500 ? `${prompt.slice(0, 2500)}…` : prompt;

  const recentHistory: Array<{ role: 'user' | 'assistant'; content: string }> =
    [];
  let historyChars = 0;
  for (let i = messages.length - 1; i >= 0 && recentHistory.length < 6; i--) {
    const m = messages[i];
    const text =
      m.content.length > 1000 ? `${m.content.slice(0, 1000)}…` : m.content;
    if (historyChars + text.length > 3000) break;
    recentHistory.unshift({ role: m.role, content: text });
    historyChars += text.length;
  }

  const baseSystemLen = buildSystemInstruction(
    { ...noteContext, content: '' },
    0
  ).length;
  const remainingForNote = Math.max(
    1000,
    MAX_FREE_AI_TOTAL_CHARS - baseSystemLen - historyChars - safePrompt.length
  );

  return [
    {
      role: 'system',
      content: buildSystemInstruction(noteContext, remainingForNote),
    },
    ...recentHistory,
    { role: 'user', content: safePrompt },
  ];
}

async function readSseStream(
  response: Response,
  extractDelta: (parsed: unknown) => string,
  onToken?: (accumulated: string) => void,
  idleTimeoutMs = STREAM_IDLE_TIMEOUT_MS
): Promise<string> {
  if (!response.body) {
    throw new AiError('API_ERROR', 'Streaming response body is unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  const readChunk = async () => {
    if (!idleTimeoutMs || idleTimeoutMs <= 0) {
      return reader.read();
    }
    let timerId: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timerId = setTimeout(() => {
            void reader.cancel().catch(() => {});
            reject(
              new AiError(
                'API_ERROR',
                'AI stream stalled without sending data. Please try again.'
              )
            );
          }, idleTimeoutMs);
        }),
      ]);
    } finally {
      if (timerId !== undefined) clearTimeout(timerId);
    }
  };

  while (true) {
    const { done, value } = await readChunk();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;

      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;

      try {
        const parsed = JSON.parse(payload) as { error?: string };
        if (parsed && typeof parsed === 'object' && parsed.error) {
          throw new AiError('API_ERROR', String(parsed.error));
        }
        const delta = extractDelta(parsed);
        if (delta) {
          accumulated += delta;
          onToken?.(accumulated);
        }
      } catch (err) {
        if (err instanceof AiError) throw err;
        // Ignore malformed or partial SSE JSON frames
      }
    }
  }

  buffer += decoder.decode();
  const trailingLines = buffer.split(/\r?\n/);
  for (const rawLine of trailingLines) {
    const trailing = rawLine.trim();
    if (trailing.startsWith('data:')) {
      const payload = trailing.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        try {
          const parsed = JSON.parse(payload) as { error?: string };
          if (parsed && typeof parsed === 'object' && parsed.error) {
            throw new AiError('API_ERROR', String(parsed.error));
          }
          const delta = extractDelta(parsed);
          if (delta) {
            accumulated += delta;
            onToken?.(accumulated);
          }
        } catch (err) {
          if (err instanceof AiError) throw err;
          // Ignore trailing parse errors
        }
      }
    }
  }

  return accumulated.trim();
}

async function callGeminiDirect(
  apiKey: string,
  prompt: string,
  messages: AiMessage[],
  noteContext: AiNoteContext,
  onToken?: (accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const history = messages.slice(-12).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const linked = createLinkedController(signal, GEMINI_TIMEOUT_MS);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: linked.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: buildSystemInstruction(noteContext, MAX_NOTE_CHARS_ONLINE),
              },
            ],
          },
          contents: [...history, { role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 1500,
          },
        }),
      }
    );

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const message =
        data?.error?.message || `Gemini request failed (${response.status})`;
      throw new AiError('API_ERROR', message);
    }

    let lastFinishReason = '';
    const reply = await readSseStream(
      response,
      (parsed) => {
        const p = parsed as {
          candidates?: Array<{
            finishReason?: string;
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const candidate = p?.candidates?.[0];
        if (candidate?.finishReason) {
          lastFinishReason = candidate.finishReason;
        }
        return (
          candidate?.content?.parts
            ?.map((part) => part.text ?? '')
            .join('') ?? ''
        );
      },
      onToken
    );

    if (!reply) {
      if (lastFinishReason === 'SAFETY' || lastFinishReason === 'RECITATION') {
        throw new AiError(
          'API_ERROR',
          'Gemini blocked this response due to safety filters.'
        );
      }
      throw new AiError('API_ERROR', 'Gemini returned an empty response.');
    }
    return reply;
  } catch (err) {
    if (linked.didTimeout() && !signal?.aborted) {
      throw new AiError(
        'API_ERROR',
        'Gemini took too long to respond. Please try again.'
      );
    }
    throw err;
  } finally {
    linked.cleanup();
  }
}

async function callEdgeFunctionStreaming(
  prompt: string,
  messages: AiMessage[],
  noteContext: AiNoteContext,
  onToken?: (accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!supabase || !supabaseUrl || !supabaseAnonKey) {
    throw new AiError('API_ERROR', 'Supabase Edge Function unavailable.');
  }

  const history = messages.slice(-12).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  let bearerToken = supabaseAnonKey;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      bearerToken = session.access_token;
    }
  } catch {
    // Use anon key
  }

  const endpoint = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/ai-helper`;
  const linked = createLinkedController(signal, EDGE_FUNCTION_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${bearerToken}`,
      },
      signal: linked.signal,
      body: JSON.stringify({
        prompt,
        messages: history,
        noteContext,
        stream: true,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new AiError(
        'API_ERROR',
        errData?.message ||
          errData?.error ||
          `Edge Function failed (${response.status})`
      );
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/event-stream')) {
      const reply = await readSseStream(
        response,
        (parsed) => {
          const p = parsed as { delta?: string };
          return typeof p?.delta === 'string' ? p.delta : '';
        },
        onToken
      );
      if (!reply) {
        throw new AiError('API_ERROR', 'Empty streamed reply from Edge Function.');
      }
      return reply;
    }

    const data = (await response.json().catch(() => ({}))) as { reply?: string };
    const reply = String(data?.reply ?? '').trim();
    if (!reply) {
      throw new AiError('API_ERROR', 'Empty reply from Edge Function.');
    }
    onToken?.(reply);
    return reply;
  } catch (err) {
    if (linked.didTimeout() && !signal?.aborted) {
      throw new AiError('API_ERROR', 'Edge Function request timed out.');
    }
    throw err;
  } finally {
    linked.cleanup();
  }
}

function formatFreeAiPrompt(
  noteContext: AiNoteContext,
  messages: AiMessage[],
  prompt: string
): string {
  const chatMessages = buildFreeAiMessages(noteContext, messages, prompt);
  const systemMsg = chatMessages.find((m) => m.role === 'system')?.content ?? '';
  const turns = chatMessages
    .filter((m) => m.role !== 'system')
    .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`);

  return [systemMsg, '', ...turns, 'Assistant:'].join('\n');
}

function extractFreeAiReply(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  try {
    const data = JSON.parse(trimmed) as {
      response?: unknown;
      text?: unknown;
      result?: unknown;
      output?: unknown;
      choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
    };
    const candidate =
      data?.response ??
      data?.choices?.[0]?.message?.content ??
      data?.choices?.[0]?.text ??
      data?.text ??
      data?.result ??
      data?.output ??
      '';
    return typeof candidate === 'string' ? candidate.trim() : '';
  } catch {
    // Plain-text fallback (ignore HTML error pages)
    if (/^\s*<!doctype|^\s*<html/i.test(trimmed)) return '';
    return trimmed;
  }
}

async function streamTextProgressively(
  fullText: string,
  onToken?: (accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!onToken) return fullText;
  const tokens = fullText.match(/\S+\s*/g);
  if (!tokens || tokens.length <= FREE_AI_STREAM_WORDS_PER_CHUNK) {
    onToken(fullText);
    return fullText;
  }

  let accumulated = '';
  for (let i = 0; i < tokens.length; i += FREE_AI_STREAM_WORDS_PER_CHUNK) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    accumulated += tokens.slice(i, i + FREE_AI_STREAM_WORDS_PER_CHUNK).join('');
    onToken(accumulated);
    if (i + FREE_AI_STREAM_WORDS_PER_CHUNK < tokens.length) {
      await sleepWithSignal(FREE_AI_STREAM_INTERVAL_MS, signal);
    }
  }
  return fullText;
}

async function callFreeAiOnce(
  formattedPrompt: string,
  onToken?: (accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const linked = createLinkedController(signal, FREE_AI_TIMEOUT_MS);
  try {
    const response = await fetch(FREE_AI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: linked.signal,
      body: JSON.stringify({ prompt: formattedPrompt, stream: true }),
    });

    const contentType = response.headers.get('content-type') || '';

    if (!response.ok) {
      const rawText = await response.text().catch(() => '');
      let rawMessage = '';
      try {
        const data = JSON.parse(rawText) as {
          error?: string | { message?: string };
          message?: string;
        };
        rawMessage = String(
          (typeof data?.error === 'object' ? data.error?.message : data?.error) ||
            data?.message ||
            ''
        );
      } catch {
        // ignore JSON parse error on error body
      }
      if (response.status === 402 || response.status === 429) {
        throw new AiError(
          'API_ERROR',
          'The free AI service is currently rate-limited. Wait a minute and try again, or add a personal Gemini API key in AI Settings.'
        );
      }
      const message =
        rawMessage || `Free AI request failed (${response.status})`;
      throw new AiError('API_ERROR', message);
    }

    if (contentType.includes('text/event-stream')) {
      const sseReply = await readSseStream(
        response,
        (parsed) => {
          const p = parsed as {
            delta?: string;
            response?: string;
            choices?: Array<{ delta?: { content?: string }; text?: string }>;
          };
          return (
            p?.delta ??
            p?.response ??
            p?.choices?.[0]?.delta?.content ??
            p?.choices?.[0]?.text ??
            ''
          );
        },
        onToken
      );
      if (!sseReply) {
        throw new AiError('API_ERROR', 'Free AI returned an empty response.');
      }
      return sseReply;
    }

    const rawText = await response.text().catch(() => '');
    const reply = extractFreeAiReply(rawText);
    if (!reply) {
      throw new AiError('API_ERROR', 'Free AI returned an empty response.');
    }
    return await streamTextProgressively(reply, onToken, signal);
  } catch (err) {
    if (linked.didTimeout() && !signal?.aborted) {
      throw new AiError(
        'API_ERROR',
        'The AI service took too long to respond. Please try again.'
      );
    }
    throw err;
  } finally {
    linked.cleanup();
  }
}

async function callFreeAiDirect(
  prompt: string,
  messages: AiMessage[],
  noteContext: AiNoteContext,
  onToken?: (accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const formattedPrompt = formatFreeAiPrompt(noteContext, messages, prompt);

  let lastError: unknown;
  for (let attempt = 1; attempt <= FREE_AI_MAX_ATTEMPTS; attempt++) {
    try {
      return await callFreeAiOnce(formattedPrompt, onToken, signal);
    } catch (err) {
      lastError = err;
      if (isAbortError(err) && signal?.aborted) {
        throw err;
      }
      const isRateLimited =
        err instanceof AiError && /rate-limited/i.test(err.message);
      if (isRateLimited || attempt >= FREE_AI_MAX_ATTEMPTS) {
        throw err;
      }
      await sleepWithSignal(500 * attempt, signal);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new AiError('API_ERROR', 'Failed to get a response from AI.');
}

export async function askNoteAi(params: {
  prompt: string;
  messages: AiMessage[];
  noteContext: AiNoteContext;
  onToken?: (accumulated: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const { prompt, messages, noteContext, onToken, signal } = params;

  const localKey = getStoredGeminiApiKey();

  // 1. Prefer user's explicit in-session Gemini key if provided
  if (localKey) {
    return callGeminiDirect(
      localKey,
      prompt,
      messages,
      noteContext,
      onToken,
      signal
    );
  }

  // 2. Try Supabase Edge Function with live SSE streaming (unless recently failed)
  if (
    isSupabaseConfigured &&
    supabase &&
    Date.now() >= edgeFunctionCooldownUntil
  ) {
    try {
      return await callEdgeFunctionStreaming(
        prompt,
        messages,
        noteContext,
        onToken,
        signal
      );
    } catch (err) {
      if (isAbortError(err) && signal?.aborted) {
        throw err;
      }
      edgeFunctionCooldownUntil = Date.now() + EDGE_FUNCTION_COOLDOWN_MS;
      // Fall back to direct free AI endpoint if Edge Function fails or isn't deployed
    }
  }

  // 3. Direct free no-key AI fallback
  return callFreeAiDirect(prompt, messages, noteContext, onToken, signal);
}

function getAudioFileExtension(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

async function getSupabaseBearerToken(): Promise<string> {
  if (!supabase || !supabaseAnonKey) return '';
  let bearerToken = supabaseAnonKey;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      bearerToken = session.access_token;
    }
  } catch {
    // Use anon key
  }
  return bearerToken;
}

export async function transcribeAudioWithGroq(params: {
  audioBlob: Blob;
  signal?: AbortSignal;
}): Promise<string> {
  const { audioBlob, signal } = params;
  if (!audioBlob || audioBlob.size === 0) {
    throw new AiError('API_ERROR', 'Recorded audio is empty.');
  }

  const ext = getAudioFileExtension(audioBlob.type || 'audio/webm');
  const fileName = `voice.${ext}`;
  const localGroqKey = getStoredGroqApiKey();

  if (localGroqKey) {
    const formData = new FormData();
    formData.append('file', audioBlob, fileName);
    formData.append('model', GROQ_WHISPER_MODEL);
    formData.append('response_format', 'json');

    const linked = createLinkedController(signal, GROQ_TRANSCRIPTION_TIMEOUT_MS);
    try {
      const response = await fetch(GROQ_TRANSCRIPTION_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${localGroqKey}`,
        },
        signal: linked.signal,
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const message = String(
          data?.error?.message ||
            data?.message ||
            `Groq transcription failed (${response.status})`
        );
        if (response.status === 401 || response.status === 403) {
          throw new AiError(
            'MISSING_API_KEY',
            'Your Groq API key is invalid or expired. Please update it in AI Settings.'
          );
        }
        if (response.status === 429) {
          throw new AiError(
            'API_ERROR',
            'Groq voice transcription is rate-limited. Wait a moment and try again.'
          );
        }
        throw new AiError('API_ERROR', message);
      }

      const data = (await response.json().catch(() => ({}))) as {
        text?: unknown;
      };
      const transcript =
        typeof data?.text === 'string' ? data.text.trim() : '';
      if (!transcript) {
        throw new AiError(
          'API_ERROR',
          'No speech was detected in the recording.'
        );
      }
      return transcript;
    } catch (err) {
      if (linked.didTimeout() && !signal?.aborted) {
        throw new AiError(
          'API_ERROR',
          'Voice transcription timed out. Please try again.'
        );
      }
      throw err;
    } finally {
      linked.cleanup();
    }
  }

  if (isSupabaseConfigured && supabase && supabaseUrl && supabaseAnonKey) {
    const formData = new FormData();
    formData.append('file', audioBlob, fileName);

    const bearerToken = await getSupabaseBearerToken();
    const endpoint = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/ai-helper`;
    const linked = createLinkedController(signal, GROQ_TRANSCRIPTION_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${bearerToken}`,
        },
        signal: linked.signal,
        body: formData,
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        if (
          errData?.error === 'MISSING_GROQ_KEY' ||
          response.status === 404 ||
          response.status === 502
        ) {
          throw new AiError(
            'MISSING_API_KEY',
            'Add a Groq API key in AI Settings to use voice-to-text.'
          );
        }
        throw new AiError(
          'API_ERROR',
          errData?.message ||
            errData?.error ||
            `Voice transcription failed (${response.status})`
        );
      }

      const data = (await response.json().catch(() => ({}))) as {
        text?: unknown;
      };
      const transcript =
        typeof data?.text === 'string' ? data.text.trim() : '';
      if (!transcript) {
        throw new AiError(
          'API_ERROR',
          'No speech was detected in the recording.'
        );
      }
      return transcript;
    } catch (err) {
      if (linked.didTimeout() && !signal?.aborted) {
        throw new AiError(
          'API_ERROR',
          'Voice transcription timed out. Please try again.'
        );
      }
      throw err;
    } finally {
      linked.cleanup();
    }
  }

  throw new AiError(
    'MISSING_API_KEY',
    'Add a Groq API key in AI Settings to use voice-to-text.'
  );
}
