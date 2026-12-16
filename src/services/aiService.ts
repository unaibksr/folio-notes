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
const GEMINI_MODEL = 'gemini-2.5-flash';
const FREE_AI_ENDPOINT =
  'https://devtoolbox-api.devtoolbox-api.workers.dev/ai/generate';
const MAX_NOTE_CHARS_ONLINE = 24000;
const MAX_FREE_AI_TOTAL_CHARS = 8000;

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
  onToken?: (accumulated: string) => void
): Promise<string> {
  if (!response.body) {
    throw new AiError('API_ERROR', 'Streaming response body is unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  while (true) {
    const { done, value } = await reader.read();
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

  const trailing = buffer.trim();
  if (trailing.startsWith('data:')) {
    const payload = trailing.slice(5).trim();
    if (payload && payload !== '[DONE]') {
      try {
        const parsed: unknown = JSON.parse(payload);
        const delta = extractDelta(parsed);
        if (delta) {
          accumulated += delta;
          onToken?.(accumulated);
        }
      } catch {
        // Ignore trailing parse errors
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

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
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

  const reply = await readSseStream(
    response,
    (parsed) => {
      const p = parsed as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return (
        p?.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? '')
          .join('') ?? ''
      );
    },
    onToken
  );

  if (!reply) {
    throw new AiError('API_ERROR', 'Gemini returned an empty response.');
  }
  return reply;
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
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${bearerToken}`,
    },
    signal,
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

async function callFreeAiDirect(
  prompt: string,
  messages: AiMessage[],
  noteContext: AiNoteContext,
  onToken?: (accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const formattedPrompt = formatFreeAiPrompt(noteContext, messages, prompt);

  const response = await fetch(FREE_AI_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ prompt: formattedPrompt }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const rawMessage = String(data?.error?.message || data?.error || '');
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

  const data = (await response.json().catch(() => ({}))) as {
    response?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const reply = String(
    data?.response ?? data?.choices?.[0]?.message?.content ?? ''
  ).trim();
  if (!reply) {
    throw new AiError('API_ERROR', 'Free AI returned an empty response.');
  }
  onToken?.(reply);
  return reply;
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

  // 2. Try Supabase Edge Function with live SSE streaming
  if (isSupabaseConfigured && supabase) {
    try {
      return await callEdgeFunctionStreaming(
        prompt,
        messages,
        noteContext,
        onToken,
        signal
      );
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        throw err;
      }
      // Fall back to direct free AI endpoint if Edge Function isn't deployed
    }
  }

  // 3. Direct free no-key AI fallback
  return callFreeAiDirect(prompt, messages, noteContext, onToken, signal);
}
