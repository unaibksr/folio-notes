import { isSupabaseConfigured, supabase } from './supabaseClient';
import {
  generateOfflineReply,
  isOfflineModelDownloaded,
  type OfflineDownloadProgress,
} from './offlineAiService';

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
}

export type AiMode = 'offline' | 'online';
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
const AI_MODE_STORAGE = 'folio-ai-mode';
const GEMINI_MODEL = 'gemini-2.5-flash';
const FREE_AI_ENDPOINT = 'https://text.pollinations.ai/openai';
const FREE_AI_MODEL = 'openai-fast';
const MAX_NOTE_CHARS_ONLINE = 24000;
const MAX_NOTE_CHARS_OFFLINE = 4000;
const MAX_FREE_AI_TOTAL_CHARS = 14000;

export function getAiMode(): AiMode {
  try {
    const saved = localStorage.getItem(AI_MODE_STORAGE);
    if (saved === 'offline' || saved === 'online') return saved;
  } catch {
    // ignore
  }
  return isOfflineModelDownloaded() ? 'offline' : 'offline';
}

export function setAiMode(mode: AiMode): void {
  try {
    localStorage.setItem(AI_MODE_STORAGE, mode);
  } catch {
    // ignore
  }
}

export function getStoredGeminiApiKey(): string {
  try {
    return (localStorage.getItem(GEMINI_API_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredGeminiApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) {
      localStorage.setItem(GEMINI_API_KEY_STORAGE, trimmed);
    } else {
      localStorage.removeItem(GEMINI_API_KEY_STORAGE);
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
  const raw = noteContext.content.trim();
  const content =
    raw.length > maxChars
      ? `${raw.slice(0, maxChars)}\n\n[Note truncated for length]`
      : raw;

  return [
    'You are Folio AI, a friendly, easy-to-understand study and writing assistant embedded inside a minimalist notes app.',
    'Always explain things clearly using simple, everyday vocabulary at CEFR A1 to B2 level. Avoid complex, obscure, or overly academic words.',
    'If the note contains a difficult or technical term, explain it in plain, simple words with a short everyday example.',
    'Keep sentences short and easy to follow, using simple bullet points when helpful.',
    "Help the user understand the note's topic, clarify concepts, summarize, or answer questions about the note's text.",
    'Stay grounded in the note when the user asks about it, and clearly expand with helpful background knowledge when asked about the topic.',
    'If the note is written in Urdu or Arabic, respond naturally in simple, easy-to-understand wording in the same language unless the user asks in English.',
    '',
    `Note Title: ${title}`,
    `Folder / Topic: ${topic}`,
    content ? `Note Content:\n"""\n${content}\n"""` : 'Note Content: (empty note)',
  ].join('\n');
}

function buildFreeAiMessages(
  noteContext: AiNoteContext,
  messages: AiMessage[],
  prompt: string
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const safePrompt =
    prompt.length > 2500 ? `${prompt.slice(0, 2500)}…` : prompt;

  // Keep up to last 6 turns within a 3,000-char budget for history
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

async function callGeminiDirect(
  apiKey: string,
  prompt: string,
  messages: AiMessage[],
  noteContext: AiNoteContext
): Promise<string> {
  const history = messages.slice(-12).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            { text: buildSystemInstruction(noteContext, MAX_NOTE_CHARS_ONLINE) },
          ],
        },
        contents: [
          ...history,
          { role: 'user', parts: [{ text: prompt }] },
        ],
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 1500,
        },
      }),
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data?.error?.message || `Gemini request failed (${response.status})`;
    throw new AiError('API_ERROR', message);
  }

  const reply =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? '')
      .join('')
      .trim() || '';

  if (!reply) {
    throw new AiError('API_ERROR', 'Gemini returned an empty response.');
  }
  return reply;
}

async function callFreeAiDirect(
  prompt: string,
  messages: AiMessage[],
  noteContext: AiNoteContext
): Promise<string> {
  const chatMessages = buildFreeAiMessages(noteContext, messages, prompt);

  const response = await fetch(FREE_AI_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: FREE_AI_MODEL,
      messages: chatMessages,
      temperature: 0.5,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data?.error?.message || `Free AI request failed (${response.status})`;
    throw new AiError('API_ERROR', message);
  }

  const reply = String(data?.choices?.[0]?.message?.content ?? '').trim();
  if (!reply) {
    throw new AiError('API_ERROR', 'Free AI returned an empty response.');
  }
  return reply;
}

export async function askNoteAi(params: {
  prompt: string;
  messages: AiMessage[];
  noteContext: AiNoteContext;
  mode?: AiMode;
  onOfflineProgress?: (progress: OfflineDownloadProgress) => void;
}): Promise<string> {
  const { prompt, messages, noteContext, mode = getAiMode(), onOfflineProgress } =
    params;

  if (mode === 'offline') {
    const chatMessages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string;
    }> = [
      {
        role: 'system',
        content: buildSystemInstruction(noteContext, MAX_NOTE_CHARS_OFFLINE),
      },
      ...messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      })),
      { role: 'user', content: prompt },
    ];

    const reply = await generateOfflineReply(chatMessages, onOfflineProgress);
    if (!reply) {
      throw new AiError('API_ERROR', 'Offline AI returned an empty response.');
    }
    return reply;
  }

  const localKey = getStoredGeminiApiKey();

  // 1. Prefer user's explicit in-app Gemini key if provided
  if (localKey) {
    return callGeminiDirect(localKey, prompt, messages, noteContext);
  }

  // 2. Try Supabase Edge Function (uses Gemini if configured, otherwise free AI)
  if (isSupabaseConfigured && supabase) {
    try {
      const history = messages.slice(-12).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const { data, error } = await supabase.functions.invoke('ai-helper', {
        body: {
          prompt,
          messages: history,
          noteContext,
        },
      });

      if (!error && data?.reply) {
        return String(data.reply);
      }
    } catch {
      // Fall back to direct free AI endpoint below
    }
  }

  // 3. Direct free no-key AI fallback
  return callFreeAiDirect(prompt, messages, noteContext);
}
